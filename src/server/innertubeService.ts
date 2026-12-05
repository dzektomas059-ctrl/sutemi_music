import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { Innertube, Log, Platform, UniversalCache } from 'youtubei.js';
import type { Track, YouTubeCandidate } from '../types/music';
import { extractPaletteFromTrack } from '../utils/coverArt';
import {
  ClientBreaker,
  isGoogleVideoUrl,
  isNonMusicNoiseTrack,
  parseNetscapeCookies,
  scoreYouTubeStudioCandidate,
  upgradeArtworkUrl,
} from '../utils/playbackMath';
import {
  generateSearchQueries,
  scoreCandidateMatch,
  stripGenericArtistPlaceholder,
} from '../utils/trackMatcher';
import {
  APP_DATA_DIR,
  getEffectiveInvidiousInstances,
  getEffectivePipedInstances,
  getYoutubeCookiesFilePath,
  instanceCircuitBreaker,
} from './providersConfig';
import { getYtDlpDiagnostics } from './ytdlpService';

Log.setLevel(Log.Level.NONE);

// Required by youtubei.js v18+ in Node.js to decipher player n/sig parameters
try {
  Platform.shim.eval = async (data, env) => {
    const fnBody = data.output || '';
    if (fnBody.includes('return process(')) {
      return new Function(fnBody)();
    }
    const properties: string[] = [];
    if (env.n) properties.push(`n: exportedVars.nFunction(${JSON.stringify(env.n)})`);
    if (env.sig) properties.push(`sig: exportedVars.sigFunction(${JSON.stringify(env.sig)})`);
    if (properties.length === 0) {
      return new Function(fnBody)();
    }
    const code = `${fnBody}\nreturn { ${properties.join(', ')} };`;
    return new Function(code)();
  };
} catch {
  // ignore if Platform.shim is sealed
}

export interface RegisteredStream {
  streamId: string;
  upstreamUrl: string;
  mimeType: string;
  userAgent: string;
  referer?: string;
  origin?: string;
  createdAt: number;
  videoId?: string;
  durationSec?: number;
  boundedRange?: boolean;
  client?: string;
  bitrateKbps?: number;
  codec?: string;
}

const DATA_DIR = APP_DATA_DIR;
const STREAM_TTL_MS = 3.5 * 60 * 60 * 1000;
const MAX_REGISTERED_STREAMS = 400;
const streamRegistry = new Map<string, RegisteredStream>();
const videoStreamCache = new Map<string, RegisteredStream>();

type InnerTubeClientType = Exclude<
  NonNullable<Parameters<Innertube['getBasicInfo']>[1]>['client'],
  undefined
>;

interface ClientConfig {
  client: string;
  userAgent: string;
  referer?: string;
  origin?: string;
}

const CLIENT_ORDER: ClientConfig[] = [
  {
    client: 'ANDROID_VR',
    userAgent:
      'com.google.android.apps.youtube.vr.oculus/1.56.21 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip',
  },
  {
    client: 'IOS',
    userAgent: 'com.google.ios.youtube/19.29.1 (iPhone16,2; U; CPU iOS 17_5_1 like Mac OS X)',
  },
  {
    client: 'TV_EMBEDDED',
    userAgent: 'Mozilla/5.0 (ChromiumStylePlatform) Cobalt/Version',
    referer: 'https://www.youtube.com/tv',
    origin: 'https://www.youtube.com',
  },
  {
    client: 'WEB_EMBEDDED',
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    referer: 'https://www.youtube.com/',
    origin: 'https://www.youtube.com',
  },
  {
    client: 'YTMUSIC',
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    referer: 'https://music.youtube.com/',
    origin: 'https://music.youtube.com',
  },
  {
    client: 'TV',
    userAgent: 'Mozilla/5.0 (ChromiumStylePlatform) Cobalt/Version',
    referer: 'https://www.youtube.com/tv',
    origin: 'https://www.youtube.com',
  },
  {
    client: 'ANDROID',
    userAgent: 'com.google.android.youtube/19.29.37 (Linux; U; Android 14; en_US) gzip',
  },
];

const clientBreaker = new ClientBreaker(12_000, 25_000);

let innertubePromise: Promise<Innertube | null> | null = null;
let innertubeCreatedAt = 0;
let innertubeReadyFlag = false;
let lastYoutubeError = '';
let configuredPoTokenUrl = (process.env.YOUTUBE_POT_URL || '').trim();
let cachedCookieState: { mtimeKey: string; cookieHeader: string; sapisid: string } | null = null;
let cachedPoToken: { token: string; visitorData?: string; expiresAt: number; url: string } | null = null;

export function setPoTokenProviderUrl(url: string): void {
  const clean = url.trim();
  if (clean !== configuredPoTokenUrl) {
    configuredPoTokenUrl = clean;
    cachedPoToken = null;
  }
}

export function getPoTokenProviderUrl(): string {
  return configuredPoTokenUrl;
}

export function resetInnertubeSession(): void {
  innertubePromise = null;
  innertubeReadyFlag = false;
  cachedCookieState = null;
  clientBreaker.resetAll();
}

export function computeSapisidHash(
  sapisid: string,
  origin = 'https://www.youtube.com',
  timestampSec = Math.floor(Date.now() / 1000)
): string {
  const clean = sapisid.trim();
  if (!clean) return '';
  const digest = crypto
    .createHash('sha1')
    .update(`${timestampSec} ${clean} ${origin}`)
    .digest('hex');
  return `SAPISIDHASH ${timestampSec}_${digest}`;
}

function loadYouTubeCookieInfo(): { cookieHeader: string; sapisid: string } {
  const envRaw = (process.env.YOUTUBE_COOKIE || '').trim();
  const managedCookiePath = getYoutubeCookiesFilePath();
  const candidates = [
    ...(managedCookiePath ? [managedCookiePath] : []),
    path.join(DATA_DIR, 'cookies.txt'),
    path.join(process.cwd(), 'cookies.txt'),
  ];

  let chosenFile = '';
  let fileMtime = 0;
  for (const file of candidates) {
    try {
      if (fs.existsSync(file)) {
        const st = fs.statSync(file);
        if (st.isFile() && st.size > 0) {
          chosenFile = file;
          fileMtime = st.mtimeMs;
          break;
        }
      }
    } catch {
      // ignore missing file
    }
  }

  const mtimeKey = `${envRaw.slice(0, 32)}::${chosenFile}::${fileMtime}`;
  if (cachedCookieState && cachedCookieState.mtimeKey === mtimeKey) {
    return {
      cookieHeader: cachedCookieState.cookieHeader,
      sapisid: cachedCookieState.sapisid,
    };
  }

  let cookieHeader = '';
  let sapisid = '';

  if (chosenFile) {
    try {
      const rawFile = fs.readFileSync(chosenFile, 'utf8');
      const parsed = parseNetscapeCookies(rawFile);
      cookieHeader = parsed.cookieHeader;
      sapisid = parsed.sapisid;
    } catch {
      // ignore read failure
    }
  }

  if (!cookieHeader && envRaw) {
    if (envRaw.includes('\t')) {
      const parsed = parseNetscapeCookies(envRaw);
      cookieHeader = parsed.cookieHeader;
      sapisid = parsed.sapisid;
    } else {
      cookieHeader = envRaw;
      const parts = envRaw.split(';');
      for (const part of parts) {
        const eqIdx = part.indexOf('=');
        if (eqIdx <= 0) continue;
        const name = part.slice(0, eqIdx).trim();
        const val = part.slice(eqIdx + 1).trim();
        if (name === 'SAPISID' || name === '__Secure-3PAPISID') {
          sapisid = val;
        }
      }
    }
  }

  cachedCookieState = { mtimeKey, cookieHeader, sapisid };
  return { cookieHeader, sapisid };
}

export async function fetchOptionalPoToken(): Promise<{ token: string; visitorData?: string } | null> {
  const providerUrl = configuredPoTokenUrl.trim();
  if (!providerUrl || !isValidUpstreamStreamUrl(providerUrl)) return null;

  const now = Date.now();
  if (cachedPoToken && cachedPoToken.url === providerUrl && now < cachedPoToken.expiresAt) {
    return { token: cachedPoToken.token, visitorData: cachedPoToken.visitorData };
  }

  try {
    const res = await fetch(providerUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
      signal: AbortSignal.timeout(1500),
    }).catch(async () =>
      fetch(providerUrl, { method: 'GET', signal: AbortSignal.timeout(1500) })
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      poToken?: string;
      po_token?: string;
      token?: string;
      visitorData?: string;
      visitor_data?: string;
    };
    const token = (data.poToken || data.po_token || data.token || '').trim();
    if (!token) return null;
    const visitorData = (data.visitorData || data.visitor_data || '').trim() || undefined;
    cachedPoToken = {
      token,
      visitorData,
      expiresAt: now + 10 * 60 * 1000,
      url: providerUrl,
    };
    return { token, visitorData };
  } catch {
    return null;
  }
}

export function isYouTubeBotBlocked(): boolean {
  const now = Date.now();
  return CLIENT_ORDER.every((cfg) => clientBreaker.isOpen(cfg.client, now));
}

export function resetClientBreakers(): void {
  clientBreaker.resetAll();
}

export function getLastYoutubeError(): string {
  return lastYoutubeError;
}

export function setLastYoutubeError(reason: string): void {
  lastYoutubeError = reason.slice(0, 180);
}

function formatYoutubeFailure(status?: string, rawReason?: string): string {
  const combined = `${status || ''} ${rawReason || ''}`.trim();
  const lower = combined.toLowerCase();
  if (
    lower.includes('login_required') ||
    lower.includes('sign in') ||
    lower.includes('bot') ||
    lower.includes('confirm you’re not')
  ) {
    return 'Bot check / Sign in (загрузите cookies.txt в Настройках для облачного IP)';
  }
  if (lower.includes('403') || lower.includes('forbidden')) {
    return 'YouTube отклонил поток (HTTP 403)';
  }
  if (lower.includes('unplayable') || lower.includes('unavailable')) {
    return rawReason ? `YouTube: ${rawReason}` : 'Видео недоступно на YouTube';
  }
  if (lower.includes('timeout') || lower.includes('aborted')) {
    return 'Таймаут ответа YouTube';
  }
  return rawReason ? `YouTube: ${rawReason}` : status ? `YouTube: ${status}` : 'YouTube поток недоступен';
}

function isPrivateOrLoopbackHost(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    lower === 'localhost' ||
    lower.endsWith('.local') ||
    lower === 'metadata.google.internal'
  ) {
    return true;
  }
  const ipVer = net.isIP(lower);
  if (ipVer === 4) {
    const parts = lower.split('.').map(Number);
    if (parts[0] === 127 || parts[0] === 10 || parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    return false;
  }
  if (ipVer === 6) {
    return (
      lower === '::1' ||
      lower === '::' ||
      lower.startsWith('fe80:') ||
      lower.startsWith('fc') ||
      lower.startsWith('fd')
    );
  }
  return false;
}

export function isValidUpstreamStreamUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    if (isPrivateOrLoopbackHost(parsed.hostname)) return false;
    return true;
  } catch {
    return false;
  }
}

export function isInnertubeReady(): boolean {
  return innertubeReadyFlag;
}

export async function getInnertube(): Promise<Innertube | null> {
  // Refresh player decipher session if older than 2.5 hours
  if (innertubePromise && innertubeCreatedAt > 0 && Date.now() - innertubeCreatedAt > 2.5 * 60 * 60 * 1000) {
    innertubePromise = null;
  }

  if (!innertubePromise) {
    const { cookieHeader } = loadYouTubeCookieInfo();
    const cookie = cookieHeader || undefined;
    innertubeCreatedAt = Date.now();
    innertubePromise = (async () => {
      try {
        const instance = await Innertube.create({
          cache: new UniversalCache(false),
          generate_session_locally: true,
          retrieve_player: true,
          cookie,
        });
        innertubeReadyFlag = true;
        return instance;
      } catch (err) {
        setLastYoutubeError(err instanceof Error ? `Innertube init: ${err.message}` : 'Innertube init failed');
        try {
          const fallback = await Innertube.create({
            generate_session_locally: true,
            retrieve_player: false,
            cookie,
          });
          innertubeReadyFlag = true;
          return fallback;
        } catch {
          innertubePromise = null;
          innertubeReadyFlag = false;
          return null;
        }
      }
    })();
  }
  return innertubePromise;
}

export function registerProxyStream(params: {
  upstreamUrl: string;
  mimeType?: string;
  userAgent?: string;
  referer?: string;
  origin?: string;
  videoId?: string;
  durationSec?: number;
  boundedRange?: boolean;
  client?: string;
  bitrateKbps?: number;
  codec?: string;
}): RegisteredStream | null {
  if (!isValidUpstreamStreamUrl(params.upstreamUrl)) return null;

  const now = Date.now();
  if (streamRegistry.size >= MAX_REGISTERED_STREAMS) {
    for (const [k, v] of streamRegistry.entries()) {
      if (now - v.createdAt > STREAM_TTL_MS || streamRegistry.size >= MAX_REGISTERED_STREAMS) {
        streamRegistry.delete(k);
        if (streamRegistry.size < MAX_REGISTERED_STREAMS * 0.8) break;
      }
    }
  }

  const streamId = crypto.randomBytes(12).toString('hex');
  const entry: RegisteredStream = {
    streamId,
    upstreamUrl: params.upstreamUrl,
    mimeType: params.mimeType || 'audio/mp4',
    userAgent:
      params.userAgent ||
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    referer: params.referer,
    origin: params.origin,
    createdAt: now,
    videoId: params.videoId,
    durationSec: params.durationSec,
    boundedRange: params.boundedRange ?? isGoogleVideoUrl(params.upstreamUrl),
    client: params.client,
    bitrateKbps: params.bitrateKbps,
    codec: params.codec,
  };

  streamRegistry.set(streamId, entry);
  if (params.videoId) {
    videoStreamCache.set(params.videoId, entry);
  }
  return entry;
}

export function getRegisteredProxyStream(streamId: string): RegisteredStream | null {
  if (!/^[a-f0-9]{16,40}$/i.test(streamId)) return null;
  const entry = streamRegistry.get(streamId);
  if (!entry) return null;
  if (Date.now() - entry.createdAt > STREAM_TTL_MS) {
    streamRegistry.delete(streamId);
    return null;
  }
  return entry;
}

export function invalidateRegisteredProxyStream(streamId: string): void {
  const entry = streamRegistry.get(streamId);
  if (entry?.videoId) {
    const cached = videoStreamCache.get(entry.videoId);
    if (cached?.streamId === streamId) {
      videoStreamCache.delete(entry.videoId);
    }
  }
  streamRegistry.delete(streamId);
}

export async function searchYouTubeMusicSongs(
  artist: string,
  title: string,
  expectedDurationSec = 0,
  signal?: AbortSignal
): Promise<YouTubeCandidate[]> {
  const yt = await getInnertube();
  if (!yt || signal?.aborted) return [];

  const queries = generateSearchQueries({ artist, title });
  const primaryQuery = queries[0] || `${artist} ${title}`.replace(/\s+/g, ' ').trim();
  if (!primaryQuery) return [];

  const scored: { candidate: YouTubeCandidate; score: number }[] = [];
  const seenIds = new Set<string>();

  const pushCandidate = (
    videoId: string | undefined,
    candTitle: string | undefined,
    candChannel: string | undefined,
    durationSec: number,
    thumb?: string,
    isSongShelf = false
  ) => {
    if (!videoId || !candTitle || seenIds.has(videoId)) return;
    if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) return;
    seenIds.add(videoId);

    const legacyScore = scoreYouTubeStudioCandidate({
      targetArtist: artist,
      targetTitle: title,
      expectedDurationSec,
      candidateTitle: candTitle,
      candidateChannel: candChannel || artist,
      candidateDurationSec: durationSec,
    });
    const newMatch = scoreCandidateMatch({
      title: candTitle,
      artistOrChannel: candChannel || artist,
      durationSec,
      targetArtist: artist,
      targetTitle: title,
      targetDurationSec: expectedDurationSec,
      isOfficialTopic: (candChannel || '').toLowerCase().endsWith('- topic'),
    });

    const combinedScore = Math.max(legacyScore, newMatch.rejected ? -100 : newMatch.score) + (isSongShelf ? 12 : 0);
    if (combinedScore >= 35 && !newMatch.rejectReason?.startsWith('unwanted_')) {
      scored.push({
        score: combinedScore,
        candidate: {
          videoId,
          title: candTitle,
          channelTitle: candChannel || 'YouTube Music',
          durationSec: durationSec || (expectedDurationSec > 35 ? expectedDurationSec : 210),
          score: combinedScore,
          thumbnailUrl: thumb ? upgradeArtworkUrl(thumb) : undefined,
        },
      });
    }
  };

  try {
    const musicRes = await withTimeout(
      yt.music.search(primaryQuery, { type: 'song' }),
      2600,
      'ytm.search.songs'
    );
    const shelves = [musicRes.songs, ...(musicRes.contents || [])].filter(Boolean);
    for (const shelf of shelves) {
      const items = (shelf as { contents?: unknown[] })?.contents || [];
      for (const rawItem of items) {
        const item = rawItem as {
          id?: string;
          title?: string;
          duration?: { seconds?: number };
          artists?: { name?: string }[];
          author?: { name?: string };
          thumbnails?: { url?: string }[];
        };
        const artistsText =
          item.artists?.map((a) => a.name).filter(Boolean).join(', ') ||
          item.author?.name ||
          'YouTube Music';
        const thumbUrl = item.thumbnails?.[item.thumbnails.length - 1]?.url || item.thumbnails?.[0]?.url;
        pushCandidate(
          item.id,
          item.title,
          artistsText,
          item.duration?.seconds || 0,
          thumbUrl,
          true
        );
      }
    }
  } catch {
    // continue to regular YouTube search fallback
  }

  // Always check regular YouTube videos if YTM songs has fewer than 2 strong candidates
  if (!signal?.aborted && scored.length < 2) {
    const fallbackQuery = queries[2] || queries[0] || `${artist} - ${title} audio`;
    try {
      const ytSearch = await withTimeout(
        yt.search(`${fallbackQuery} audio`, { type: 'video' }),
        2600,
        'yt.search.video'
      );
      for (const rawItem of ytSearch.videos || []) {
        const item = rawItem as {
          id?: string;
          title?: { text?: string; toString?: () => string };
          author?: { name?: string };
          duration?: { seconds?: number };
          thumbnails?: { url?: string }[];
        };
        const titleStr = item.title?.text || item.title?.toString?.() || '';
        const thumbUrl = item.thumbnails?.[item.thumbnails.length - 1]?.url || item.thumbnails?.[0]?.url;
        pushCandidate(
          item.id,
          titleStr,
          item.author?.name,
          item.duration?.seconds || 0,
          thumbUrl,
          false
        );
      }
    } catch {
      // ignore search failure
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, 6).map((s) => s.candidate);
}

interface MusicShelfItemLike {
  id?: string;
  video_id?: string;
  title?: string | { text?: string; toString?: () => string };
  duration?: { seconds?: number };
  artists?: { name?: string }[];
  author?: string | { name?: string };
  subtitle?: { text?: string; runs?: { text?: string }[] };
  flex_columns?: { title?: { text?: string; runs?: { text?: string }[] } }[];
  album?: { name?: string };
  thumbnails?: { url?: string }[];
  thumbnail?: { url?: string }[];
}

function normalizeYtMusicItem(raw: MusicShelfItemLike): Track | null {
  const videoId = (raw.id || raw.video_id || '').trim();
  if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) return null;

  const rawTitle =
    typeof raw.title === 'string'
      ? raw.title
      : raw.title?.text || raw.title?.toString?.() || '';
  const initialTitle = rawTitle.trim();
  if (!initialTitle) return null;

  const authorText =
    typeof raw.author === 'string' ? raw.author : raw.author?.name || '';
  let flexArtist = '';
  const flexCol1 = raw.flex_columns?.[1]?.title;
  if (flexCol1) {
    const rawFlex = flexCol1.runs?.[0]?.text || flexCol1.text || '';
    const cleanedFlex = rawFlex.split('•')[0].trim();
    if (cleanedFlex && !/^(song|трек|видео|video|\d+:\d+)/i.test(cleanedFlex)) {
      flexArtist = cleanedFlex;
    }
  }
  const subtitleArtist =
    raw.subtitle?.runs?.[0]?.text?.split('•')[0]?.trim() ||
    raw.subtitle?.text?.split('•')[0]?.trim() ||
    '';
  const rawArtist =
    raw.artists?.map((a) => a.name).filter(Boolean).join(', ') ||
    authorText ||
    flexArtist ||
    subtitleArtist ||
    '';
  const resolvedIdentity = stripGenericArtistPlaceholder(rawArtist, initialTitle);
  const title = resolvedIdentity.title || initialTitle;
  const artist = resolvedIdentity.artist || 'Исполнитель';

  const explicitDuration = Boolean(raw.duration?.seconds && raw.duration.seconds > 0);
  if (
    isNonMusicNoiseTrack({
      title,
      duration: raw.duration?.seconds || 0,
      explicitDuration,
    })
  ) {
    return null;
  }

  const duration =
    raw.duration?.seconds && raw.duration.seconds > 15 ? raw.duration.seconds : 195;

  const thumbs = raw.thumbnails || raw.thumbnail || [];
  const rawCover = thumbs[thumbs.length - 1]?.url || thumbs[0]?.url || '';
  const coverUrl = rawCover
    ? upgradeArtworkUrl(rawCover)
    : `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

  return {
    id: `ytm-${videoId}`,
    title,
    artist,
    album: raw.album?.name,
    duration,
    coverUrl,
    audioUrl: '',
    source: 'youtube',
    youtubeVideoId: videoId,
    palette: extractPaletteFromTrack(title, artist),
  };
}

export async function searchYouTubeMusicCatalog(
  query: string,
  limit = 16,
  signal?: AbortSignal
): Promise<Track[]> {
  const clean = query.trim();
  if (!clean || signal?.aborted) return [];
  const yt = await getInnertube();
  if (!yt || signal?.aborted) return [];

  const out: Track[] = [];
  const seen = new Set<string>();

  try {
    const res = await withTimeout(
      yt.music.search(clean, { type: 'song' }),
      2800,
      'ytm.search'
    );
    const shelves = [res.songs, ...(res.contents || [])].filter(Boolean);
    for (const shelf of shelves) {
      const items = (shelf as { contents?: MusicShelfItemLike[] })?.contents || [];
      for (const item of items) {
        const track = normalizeYtMusicItem(item);
        if (!track || seen.has(track.id)) continue;
        seen.add(track.id);
        out.push(track);
        if (out.length >= limit) return out;
      }
    }
  } catch {
    // ignore and try general YT fallback if empty
  }

  if (out.length === 0 && !signal?.aborted) {
    try {
      const ytRes = await withTimeout(yt.search(clean, { type: 'video' }), 2500, 'yt.search');
      for (const v of ytRes.videos || []) {
        const item = v as MusicShelfItemLike;
        const track = normalizeYtMusicItem(item);
        if (!track || seen.has(track.id)) continue;
        seen.add(track.id);
        out.push(track);
        if (out.length >= limit) break;
      }
    } catch {
      // ignore
    }
  }

  return out;
}

export async function getYouTubeMusicRadioTracks(
  seedInput: string,
  limit = 20
): Promise<Track[]> {
  const yt = await getInnertube();
  if (!yt) return [];

  let seedVideoId = /^[A-Za-z0-9_-]{11}$/.test(seedInput.trim())
    ? seedInput.trim()
    : '';

  if (!seedVideoId) {
    const firstHits = await searchYouTubeMusicCatalog(seedInput, 3);
    seedVideoId = firstHits[0]?.youtubeVideoId || '';
  }

  if (!seedVideoId) return [];

  const collected: Track[] = [];
  const seen = new Set<string>();

  const collectFromList = (items: unknown[]) => {
    for (const raw of items) {
      const track = normalizeYtMusicItem(raw as MusicShelfItemLike);
      if (!track || seen.has(track.id)) continue;
      seen.add(track.id);
      collected.push(track);
      if (collected.length >= limit) break;
    }
  };

  try {
    const upNext = await withTimeout(
      yt.music.getUpNext(seedVideoId, true),
      4000,
      'ytm.getUpNext'
    );
    collectFromList((upNext as { contents?: unknown[] })?.contents || []);
  } catch {
    // try playlist radio fallback below
  }

  if (collected.length < Math.min(8, limit)) {
    try {
      const radioPl = await withTimeout(
        yt.music.getPlaylist(`RDAMVM${seedVideoId}`),
        4000,
        'ytm.getRadioPlaylist'
      );
      collectFromList((radioPl as { items?: unknown[]; contents?: unknown[] })?.items || []);
      if (collected.length < limit) {
        collectFromList((radioPl as { contents?: unknown[] })?.contents || []);
      }
    } catch {
      // ignore fallback error
    }
  }

  return collected.slice(0, limit);
}

export async function getYouTubeMusicCharts(limit = 24): Promise<Track[]> {
  const yt = await getInnertube();
  if (!yt) return [];

  try {
    const explore = await withTimeout(yt.music.getExplore(), 4000, 'ytm.getExplore');
    const out: Track[] = [];
    const seen = new Set<string>();
    const sections = (explore as { sections?: { contents?: MusicShelfItemLike[] }[] })?.sections || [];
    for (const sec of sections) {
      for (const item of sec.contents || []) {
        const track = normalizeYtMusicItem(item);
        if (!track || seen.has(track.id)) continue;
        seen.add(track.id);
        out.push(track);
        if (out.length >= limit) return out;
      }
    }
    return out;
  } catch {
    return [];
  }
}

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timeout`)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Single fast reachability check (Range 0-16383) — eliminates the duplicate
 * mid-file probe that previously doubled latency and tripped googlevideo rate limits.
 */
export async function verifyAudioChunkReachable(
  url: string,
  headersIn?: { userAgent?: string; referer?: string; origin?: string },
  signal?: AbortSignal
): Promise<{ ok: boolean; status: number }> {
  const headers: Record<string, string> = {
    'User-Agent':
      headersIn?.userAgent ||
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    Range: 'bytes=0-16383',
  };
  if (headersIn?.referer) headers.Referer = headersIn.referer;
  if (headersIn?.origin) headers.Origin = headersIn.origin;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 2400);
  const onParentAbort = () => ctrl.abort();
  signal?.addEventListener('abort', onParentAbort, { once: true });

  try {
    const res = await fetch(url, {
      method: 'GET',
      headers,
      signal: ctrl.signal,
    });
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    const isMediaContent =
      contentType.startsWith('audio/') ||
      contentType.startsWith('video/mp4') ||
      contentType.startsWith('video/webm') ||
      contentType.includes('application/octet-stream') ||
      contentType === '';

    let byteCount = 0;
    if ((res.ok || res.status === 206) && isMediaContent && res.body) {
      const reader = res.body.getReader();
      try {
        const chunk = await reader.read();
        byteCount = chunk.value ? chunk.value.byteLength : 0;
      } finally {
        await reader.cancel().catch(() => undefined);
      }
    } else {
      await res.body?.cancel().catch(() => undefined);
    }

    const firstOk = (res.ok || res.status === 206) && isMediaContent && byteCount > 0;
    return { ok: firstOk, status: res.status };
  } catch {
    return { ok: false, status: 0 };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onParentAbort);
  }
}

function appendPoTokenIfMissing(rawUrl: string, poToken?: string): string {
  if (!poToken) return rawUrl;
  try {
    const parsed = new URL(rawUrl);
    if (!parsed.searchParams.get('pot')) {
      parsed.searchParams.set('pot', poToken);
    }
    return parsed.toString();
  } catch {
    return rawUrl;
  }
}

async function resolveWithSingleClient(
  yt: Innertube,
  videoId: string,
  cfg: ClientConfig,
  poToken: string | undefined,
  excludedUrls: Set<string>,
  signal?: AbortSignal
): Promise<{ stream: RegisteredStream | null; errorReason?: string; failureKind?: 'bot_or_403' | 'network' | 'unplayable' }> {
  if (signal?.aborted) {
    return { stream: null, errorReason: 'Aborted', failureKind: 'network' };
  }
  if (clientBreaker.isOpen(cfg.client)) {
    return {
      stream: null,
      errorReason: `${cfg.client} cooldown`,
      failureKind: 'bot_or_403',
    };
  }

  try {
    const info = await withTimeout(
      yt.getBasicInfo(videoId, {
        client: cfg.client as InnerTubeClientType,
        ...(poToken ? { po_token: poToken } : {}),
      }),
      3200,
      `InnerTube ${cfg.client}`
    );

    if (signal?.aborted) {
      return { stream: null, errorReason: 'Aborted', failureKind: 'network' };
    }

    const status = info.playability_status?.status;
    const reason = info.playability_status?.reason;
    const combinedLower = `${status || ''} ${reason || ''}`.toLowerCase();

    if (status === 'LOGIN_REQUIRED' || combinedLower.includes('bot') || combinedLower.includes('sign in')) {
      clientBreaker.recordFailure(cfg.client, 'bot_or_403');
      return {
        stream: null,
        errorReason: formatYoutubeFailure(status, reason),
        failureKind: 'bot_or_403',
      };
    }

    if (
      status === 'UNPLAYABLE' ||
      status === 'ERROR' ||
      combinedLower.includes('unavailable') ||
      combinedLower.includes('unplayable')
    ) {
      // Only break this specific client temporarily rather than permanently poisoning all clients
      clientBreaker.recordFailure(cfg.client, 'unplayable');
      return {
        stream: null,
        errorReason: formatYoutubeFailure(status, reason),
        failureKind: 'unplayable',
      };
    }

    const streamingData = info.streaming_data;
    if (!streamingData) {
      clientBreaker.recordFailure(cfg.client, 'unplayable');
      return {
        stream: null,
        errorReason: formatYoutubeFailure(status, reason || 'нет streaming_data'),
        failureKind: 'unplayable',
      };
    }

    const audioFormats = (streamingData.adaptive_formats || []).filter(
      (f) => f.has_audio && !f.has_video && !f.drm_families?.length
    );

    const mp4AudioFormats = audioFormats
      .filter((f) => (f.mime_type || '').toLowerCase().includes('audio/mp4') || f.itag === 140)
      .sort((a, b) => {
        if (a.itag === 140 && b.itag !== 140) return -1;
        if (b.itag === 140 && a.itag !== 140) return 1;
        return (b.bitrate || 0) - (a.bitrate || 0);
      });

    const webmAudioFormats = audioFormats
      .filter((f) => !(f.mime_type || '').toLowerCase().includes('audio/mp4') && f.itag !== 140)
      .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));

    let chosen: (typeof audioFormats)[number] | null = mp4AudioFormats[0] || null;
    if (!chosen) {
      try {
        chosen = info.chooseFormat({
          type: 'audio',
          quality: 'best',
          format: 'mp4',
        });
      } catch {
        chosen = null;
      }
    }

    if (!chosen || chosen.drm_families?.length) {
      chosen = mp4AudioFormats[0] || webmAudioFormats[0] || null;
    }
    if (!chosen) {
      return {
        stream: null,
        errorReason: 'Нет подходящего аудиоформата',
        failureKind: 'unplayable',
      };
    }

    let directUrl = chosen.url || '';
    if (!directUrl) {
      directUrl = await withTimeout(chosen.decipher(yt.session.player), 2200, 'decipher');
    }
    directUrl = appendPoTokenIfMissing(directUrl, poToken);

    if (!directUrl || !isValidUpstreamStreamUrl(directUrl) || directUrl.includes('sabr=1') || excludedUrls.has(directUrl)) {
      return {
        stream: null,
        errorReason: 'Формат требует неподдерживаемых параметров SABR',
        failureKind: 'unplayable',
      };
    }

    const check = await verifyAudioChunkReachable(
      directUrl,
      {
        userAgent: cfg.userAgent,
        referer: cfg.referer,
        origin: cfg.origin,
      },
      signal
    );
    if (!check.ok) {
      if (check.status === 403 || check.status === 429) {
        clientBreaker.recordFailure(cfg.client, 'bot_or_403');
      } else if (check.status === 0) {
        clientBreaker.recordFailure(cfg.client, 'network');
      }
      return {
        stream: null,
        errorReason:
          check.status === 403
            ? 'YouTube отклонил поток (HTTP 403)'
            : `Поток недоступен (${check.status || 'network'})`,
        failureKind: check.status === 403 ? 'bot_or_403' : 'network',
      };
    }

    const mimeBase = (chosen.mime_type || 'audio/mp4').split(';')[0].trim();
    const durationSec = chosen.approx_duration_ms
      ? Math.round(chosen.approx_duration_ms / 1000)
      : info.basic_info?.duration || 0;
    const bitrateKbps = chosen.bitrate ? Math.round(chosen.bitrate / 1000) : 128;
    const codec = mimeBase.includes('webm') ? 'OPUS' : 'AAC';

    const registered = registerProxyStream({
      upstreamUrl: directUrl,
      mimeType: mimeBase,
      userAgent: cfg.userAgent,
      referer: cfg.referer,
      origin: cfg.origin,
      videoId,
      durationSec,
      boundedRange: isGoogleVideoUrl(directUrl),
      client: cfg.client,
      bitrateKbps,
      codec,
    });

    if (registered) {
      clientBreaker.recordSuccess(cfg.client);
      return { stream: registered };
    }
    return {
      stream: null,
      errorReason: 'Не удалось зарегистрировать поток',
      failureKind: 'network',
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const lower = msg.toLowerCase();
    if (lower.includes('decipher') || lower.includes('signature') || lower.includes('eval')) {
      innertubePromise = null; // Force fresh player decipher next call
    }
    const kind: 'bot_or_403' | 'network' | 'unplayable' =
      lower.includes('unavailable') || lower.includes('unplayable')
        ? 'unplayable'
        : lower.includes('403') || lower.includes('login') || lower.includes('bot')
        ? 'bot_or_403'
        : 'network';
    clientBreaker.recordFailure(cfg.client, kind);
    return {
      stream: null,
      errorReason: formatYoutubeFailure(undefined, msg),
      failureKind: kind,
    };
  }
}

async function resolveViaPipedOrInvidious(
  videoId: string,
  excludedUrls: Set<string>,
  signal?: AbortSignal
): Promise<RegisteredStream | null> {
  const pipedInstances = getEffectivePipedInstances().filter((u) => !instanceCircuitBreaker.isOpen(u));
  const invidiousInstances = getEffectiveInvidiousInstances().filter((u) => !instanceCircuitBreaker.isOpen(u));

  const tryPiped = async (base: string): Promise<RegisteredStream | null> => {
    if (signal?.aborted) return null;
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 2400);
      const onParent = () => ctrl.abort();
      signal?.addEventListener('abort', onParent, { once: true });
      let res: globalThis.Response;
      try {
        res = await fetch(`${base}/streams/${encodeURIComponent(videoId)}`, {
          signal: ctrl.signal,
        });
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onParent);
      }
      if (!res.ok) {
        instanceCircuitBreaker.recordFailure(base, `HTTP ${res.status}`);
        return null;
      }
      const json = (await res.json()) as {
        duration?: number;
        audioStreams?: { url?: string; mimeType?: string; bitrate?: number }[];
      };
      const audioStreams = (json.audioStreams || [])
        .filter((s) => s.url && isValidUpstreamStreamUrl(s.url) && !excludedUrls.has(s.url))
        .sort((a, b) => {
          const aMp4 = (a.mimeType || '').includes('mp4') ? 1 : 0;
          const bMp4 = (b.mimeType || '').includes('mp4') ? 1 : 0;
          if (aMp4 !== bMp4) return bMp4 - aMp4;
          return (b.bitrate || 0) - (a.bitrate || 0);
        });
      for (const candidate of audioStreams.slice(0, 2)) {
        if (!candidate.url) continue;
        const ok = await verifyAudioChunkReachable(candidate.url, undefined, signal);
        if (ok.ok) {
          instanceCircuitBreaker.recordSuccess(base);
          const mime = (candidate.mimeType || 'audio/mp4').split(';')[0].trim();
          return registerProxyStream({
            upstreamUrl: candidate.url,
            mimeType: mime,
            videoId,
            durationSec: json.duration || 0,
            boundedRange: isGoogleVideoUrl(candidate.url),
            client: 'PIPED',
            bitrateKbps: candidate.bitrate ? Math.round(candidate.bitrate / 1000) : 128,
            codec: mime.includes('webm') ? 'OPUS' : 'AAC',
          });
        }
      }
      return null;
    } catch {
      if (!signal?.aborted) instanceCircuitBreaker.recordFailure(base, 'Timeout/Network');
      return null;
    }
  };

  const tryInvidious = async (base: string): Promise<RegisteredStream | null> => {
    if (signal?.aborted) return null;
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 2400);
      const onParent = () => ctrl.abort();
      signal?.addEventListener('abort', onParent, { once: true });
      let res: globalThis.Response;
      try {
        res = await fetch(`${base}/api/v1/videos/${encodeURIComponent(videoId)}`, {
          signal: ctrl.signal,
        });
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onParent);
      }
      if (!res.ok) {
        instanceCircuitBreaker.recordFailure(base, `HTTP ${res.status}`);
        return null;
      }
      const json = (await res.json()) as {
        lengthSeconds?: number;
        adaptiveFormats?: { url?: string; type?: string; bitrate?: string }[];
      };
      const formats = (json.adaptiveFormats || [])
        .filter(
          (f) =>
            f.url &&
            (f.type || '').startsWith('audio/') &&
            isValidUpstreamStreamUrl(f.url) &&
            !excludedUrls.has(f.url)
        )
        .sort((a, b) => Number(b.bitrate || 0) - Number(a.bitrate || 0));
      for (const candidate of formats.slice(0, 2)) {
        if (!candidate.url) continue;
        const ok = await verifyAudioChunkReachable(candidate.url, undefined, signal);
        if (ok.ok) {
          instanceCircuitBreaker.recordSuccess(base);
          const mime = (candidate.type || 'audio/mp4').split(';')[0].trim();
          return registerProxyStream({
            upstreamUrl: candidate.url,
            mimeType: mime,
            videoId,
            durationSec: json.lengthSeconds || 0,
            boundedRange: isGoogleVideoUrl(candidate.url),
            client: 'INVIDIOUS',
            bitrateKbps: candidate.bitrate ? Math.round(Number(candidate.bitrate) / 1000) : 128,
            codec: mime.includes('webm') ? 'OPUS' : 'AAC',
          });
        }
      }
      return null;
    } catch {
      if (!signal?.aborted) instanceCircuitBreaker.recordFailure(base, 'Timeout/Network');
      return null;
    }
  };

  const tasks = [
    ...pipedInstances.slice(0, 3).map((base) => tryPiped(base)),
    ...invidiousInstances.slice(0, 2).map((base) => tryInvidious(base)),
  ];

  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    new Promise<RegisteredStream | null>((resolve) => {
      let pending = tasks.length;
      let done = false;
      if (pending === 0) {
        resolve(null);
        return;
      }
      for (const task of tasks) {
        void task
          .then((stream) => {
            pending -= 1;
            if (!done && stream) {
              done = true;
              resolve(stream);
            } else if (!done && pending <= 0) {
              done = true;
              resolve(null);
            }
          })
          .catch(() => {
            pending -= 1;
            if (!done && pending <= 0) {
              done = true;
              resolve(null);
            }
          });
      }
    }),
    new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), 2600);
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

export async function resolveDirectStreamViaInnertube(
  videoId: string,
  options?: { excludeUrls?: string[]; signal?: AbortSignal }
): Promise<RegisteredStream | null> {
  if (!/^[A-Za-z0-9_-]{11}$/.test(videoId) || options?.signal?.aborted) return null;

  const excludedUrls = new Set(options?.excludeUrls || []);
  const cached = videoStreamCache.get(videoId);
  if (
    cached &&
    Date.now() - cached.createdAt < STREAM_TTL_MS &&
    streamRegistry.has(cached.streamId) &&
    !excludedUrls.has(cached.upstreamUrl)
  ) {
    lastYoutubeError = '';
    return cached;
  }

  const yt = await getInnertube();
  if (!yt || options?.signal?.aborted) {
    setLastYoutubeError('Не удалось инициализировать youtubei.js');
    return null;
  }

  const potResult = await fetchOptionalPoToken();
  const poToken = potResult?.token;

  const availableClients = CLIENT_ORDER.filter((cfg) => !clientBreaker.isOpen(cfg.client));
  const clientsToTry =
    availableClients.length > 0 ? availableClients : CLIENT_ORDER.slice(0, 3);

  const primaryWave = clientsToTry.slice(0, 3);
  const secondaryWave = clientsToTry.slice(3);

  const raceWave = async (wave: ClientConfig[]): Promise<{ winner: RegisteredStream | null; lastReason: string; sawBot: boolean }> => {
    if (wave.length === 0 || options?.signal?.aborted) return { winner: null, lastReason: '', sawBot: false };
    let lastReason = '';
    let botReason = '';
    return new Promise((resolve) => {
      let pending = wave.length;
      let resolved = false;
      for (const cfg of wave) {
        void resolveWithSingleClient(yt, videoId, cfg, poToken, excludedUrls, options?.signal).then((outcome) => {
          pending -= 1;
          if (!resolved && outcome.stream) {
            resolved = true;
            resolve({ winner: outcome.stream, lastReason: '', sawBot: false });
            return;
          }
          if (outcome.failureKind === 'bot_or_403' && outcome.errorReason) {
            botReason = outcome.errorReason;
          }
          if (outcome.errorReason) lastReason = outcome.errorReason;
          if (!resolved && pending <= 0) {
            resolve({ winner: null, lastReason: botReason || lastReason, sawBot: Boolean(botReason) });
          }
        });
      }
    });
  };

  let lastReason = '';
  let winner: RegisteredStream | null = null;

  if (secondaryWave.length === 0) {
    const first = await raceWave(primaryWave);
    winner = first.winner;
    lastReason = first.lastReason;
  } else {
    const primaryPromise = raceWave(primaryWave);
    const earlyCheck = await Promise.race([
      primaryPromise.then((res) => ({ kind: 'done' as const, res })),
      new Promise<{ kind: 'stagger' }>((r) => setTimeout(() => r({ kind: 'stagger' }), 350)),
    ]);

    if (earlyCheck.kind === 'done' && earlyCheck.res.winner) {
      winner = earlyCheck.res.winner;
    } else if (!options?.signal?.aborted) {
      const secondaryPromise = raceWave(secondaryWave);
      const [r1, r2] = await Promise.all([
        primaryPromise.then((res) => {
          if (res.winner && !winner) winner = res.winner;
          return res;
        }),
        secondaryPromise.then((res) => {
          if (res.winner && !winner) winner = res.winner;
          return res;
        }),
      ]);
      lastReason = r1.sawBot ? r1.lastReason : r2.sawBot ? r2.lastReason : r2.lastReason || r1.lastReason;
    }
  }

  if (winner) {
    lastYoutubeError = '';
    return winner;
  }

  // Piped / Invidious keyless fallback
  if (!options?.signal?.aborted) {
    const externalFallback = await resolveViaPipedOrInvidious(videoId, excludedUrls, options?.signal);
    if (externalFallback) {
      lastYoutubeError = '';
      return externalFallback;
    }
  }

  const diag = getYtDlpDiagnostics();
  if (!lastReason && !diag.ytdlpInstalled) {
    lastReason = 'YouTube поток недоступен';
  }
  setLastYoutubeError(lastReason || 'YouTube поток недоступен');
  return null;
}

export async function refreshRegisteredStream(
  failedEntry: RegisteredStream
): Promise<RegisteredStream | null> {
  if (!failedEntry.videoId) return null;
  invalidateRegisteredProxyStream(failedEntry.streamId);
  return resolveDirectStreamViaInnertube(failedEntry.videoId, {
    excludeUrls: [failedEntry.upstreamUrl],
  });
}

export async function getRegisteredStreamWithFallback(
  streamId: string
): Promise<RegisteredStream | null> {
  return getRegisteredProxyStream(streamId);
}
