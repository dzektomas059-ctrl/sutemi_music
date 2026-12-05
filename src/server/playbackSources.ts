import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import type { Request, Response } from 'express';
import { cleanTrackFilename, parseId3v2Tags } from '../utils/audioMetadata';
import { extractPaletteFromTrack } from '../utils/coverArt';
import {
  isGoogleVideoUrl,
  isRussianTasteDominant,
  isTrackReadyForInstantPlayback,
  normalizeTrackKey,
  parseIso8601Duration,
  parseYouTubeVideoId,
  prioritizeReadyWaveTracks,
  scoreAudiusOriginalCandidate,
  scoreTrackMatch,
  shouldResolveFallbackImmediately,
} from '../utils/playbackMath';
import { extractPrimaryArtist } from '../utils/playbackMath';
import { stripGenericArtistPlaceholder } from '../utils/trackMatcher';
import {
  YTDLP_INSTALL_HINT,
  clearDiskAudioCache,
  detectBinaries,
  getAudioCacheStats,
  getCachedAudioEntry,
  getLastYtDlpError,
  getYtDlpDiagnostics,
  initYtDlpAndCache,
  resolveDirectStreamUrlWithYtDlp,
  searchAndCacheSoundCloudViaYtDlp,
  searchStudioCandidatesWithYtDlp,
  setAudioCacheMaxMb,
  streamCachedAudioFile,
  updateYtDlpBinary,
} from './ytdlpService';
import {
  getInnertube,
  getLastYoutubeError,
  getPoTokenProviderUrl,
  getRegisteredProxyStream,
  isInnertubeReady,
  isYouTubeBotBlocked,
  refreshRegisteredStream,
  registerProxyStream,
  resetInnertubeSession,
  resolveDirectStreamViaInnertube,
  searchYouTubeMusicSongs,
  setPoTokenProviderUrl,
  verifyAudioChunkReachable,
  type RegisteredStream,
} from './innertubeService';
import {
  findBestSoundCloudMatch,
  getSoundCloudRelatedTracks,
  resolveSoundCloudTrackStreamById,
  searchSoundCloudTracks,
  searchSoundCloudTracksByArtist,
  streamLiveSoundCloudHlsWithTee,
  warmSoundCloudTrackCacheById,
} from './soundcloudService';
import {
  findBestJioSaavnMatch,
  searchJioSaavnTracks,
  searchJioSaavnTracksByArtist,
} from './jiosaavnService';
import { findBestHiFiMatch } from './hifiProvider';
import { findBestYandexMusicMatch } from './yandexMusicProvider';
import { scheduleLookaheadPrefetch } from './prefetchManager';
import {
  APP_DATA_DIR,
  clearYoutubeCookiesTxt,
  getEffectiveBrowserCookiesSource,
  getEffectiveHifiInstances,
  getEffectiveInvidiousInstances,
  getEffectivePipedInstances,
  getEffectiveSpotifyCredentials,
  getEffectiveYandexMusicToken,
  getYoutubeCookiesFilePath,
  instanceCircuitBreaker,
  loadSourcesConfigSync,
  probeConfiguredInstances,
  saveSourcesConfig,
  saveYoutubeCookiesTxt,
} from './providersConfig';
import {
  cleanupStalePartFiles,
  clearRamHeadBuffers,
  isSafePublicMediaUrl,
  prefetchUpstreamHeadToRam,
  streamUpstreamWithTeeProxy,
} from './streamProxy';
import type {
  BrowserCookiesSource,
  ProviderDiagnosticEntry,
  ResolvedPlaybackSource,
  SourcesStatus,
  Track,
  YouTubeCandidate,
} from '../types/music';

const YT_CACHE_FILE = path.join(APP_DATA_DIR, 'youtube-cache.json');

interface YouTubeCacheEntry {
  trackKey: string;
  videoId: string;
  title: string;
  channelTitle: string;
  durationSec: number;
  candidates: YouTubeCandidate[];
  updatedAt: number;
  manualOverride?: boolean;
}

interface IndexedLocalFile {
  id: string;
  filePath: string;
  mimeType: string;
  sizeBytes: number;
  track: Track;
}

const AUDIO_EXTENSIONS: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.flac': 'audio/flac',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/opus',
};

const FORBIDDEN_ROOTS = [
  '/etc',
  '/proc',
  '/sys',
  '/dev',
  '/bin',
  '/sbin',
  '/usr',
  '/boot',
  '/root',
];

let ytCache: Record<string, YouTubeCacheEntry> = {};
const localLibraryById = new Map<string, IndexedLocalFile>();
let localLibraryTracks: Track[] = [];
let cachedAudiusHost: { host: string; fetchedAt: number } | null = null;
const RESOLVED_TRACK_MEMO_TTL_MS = 10 * 60 * 1000;
const RESOLVED_TRACK_MEMO_MAX = 150;
const resolvedTrackMemo = new Map<string, { res: UnifiedPlaybackResolution; cachedAt: number }>();

interface StreamTrackMeta {
  artist: string;
  title: string;
  ytTitle?: string;
  durationSec?: number;
  videoId?: string;
  source?: string;
  bitrateKbps?: number;
  codec?: string;
}

const streamTrackMetaMap = new Map<string, StreamTrackMeta>();

export function bindStreamTrackMetadata(streamId: string, meta: StreamTrackMeta): void {
  if (!streamId) return;
  streamTrackMetaMap.set(streamId, meta);
  if (streamTrackMetaMap.size > 500) {
    const firstKey = streamTrackMetaMap.keys().next().value;
    if (firstKey) streamTrackMetaMap.delete(firstKey);
  }
}

function getEffectiveLocalMusicDir(): string {
  const cfg = loadSourcesConfigSync();
  return (cfg.localMusicDir || cfg.localFolderPath || '').trim();
}

function getEffectiveNavidromeUser(): string {
  const cfg = loadSourcesConfigSync();
  return (cfg.navidromeUser || cfg.navidromeUsername || '').trim();
}

function getEffectiveAudioCacheMaxMb(): number {
  const cfg = loadSourcesConfigSync();
  const raw = cfg.audioCacheMaxMb ?? cfg.cacheLimitMb ?? 1536;
  return typeof raw === 'number' && raw >= 256 && raw <= 8192 ? Math.round(raw) : 1536;
}

function getEffectivePoTokenUrl(): string {
  const cfg = loadSourcesConfigSync();
  return (cfg.poTokenUrl || cfg.youtubePoTokenUrl || getPoTokenProviderUrl() || '').trim();
}

export async function initPlaybackSources(): Promise<void> {
  try {
    await fsp.mkdir(APP_DATA_DIR, { recursive: true });
    const cfg = loadSourcesConfigSync();
    const poToken = (cfg.poTokenUrl || cfg.youtubePoTokenUrl || '').trim();
    if (poToken) {
      setPoTokenProviderUrl(poToken);
    }

    await initYtDlpAndCache(getEffectiveAudioCacheMaxMb());
    await cleanupStalePartFiles();
    void getInnertube().catch(() => undefined);

    if (fs.existsSync(YT_CACHE_FILE)) {
      const rawYt = await fsp.readFile(YT_CACHE_FILE, 'utf8');
      ytCache = JSON.parse(rawYt) as Record<string, YouTubeCacheEntry>;
    }

    const localDir = getEffectiveLocalMusicDir();
    if (localDir) {
      await scanLocalMusicDirectory(localDir).catch(() => undefined);
    }
  } catch {
    // non-fatal initialization error
  }
}

async function persistYtCache(): Promise<void> {
  await fsp.mkdir(APP_DATA_DIR, { recursive: true });
  const tmp = `${YT_CACHE_FILE}.${process.pid}.${Date.now()}.tmp`;
  await fsp.writeFile(tmp, JSON.stringify(ytCache, null, 2), 'utf8');
  await fsp.rename(tmp, YT_CACHE_FILE);
}

export function getEffectiveYoutubeApiKey(): { key: string; source: 'env' | 'ui' | 'none' } {
  const envKey = (process.env.YOUTUBE_API_KEY || '').trim();
  if (envKey) return { key: envKey, source: 'env' };
  const uiKey = (loadSourcesConfigSync().youtubeApiKey || '').trim();
  if (uiKey) return { key: uiKey, source: 'ui' };
  return { key: '', source: 'none' };
}

export function getSourcesStatus(): SourcesStatus {
  const cfg = loadSourcesConfigSync();
  const yt = getEffectiveYoutubeApiKey();
  const cacheStats = getAudioCacheStats();
  const spotify = getEffectiveSpotifyCredentials();
  const yandexToken = getEffectiveYandexMusicToken();

  return {
    localMusicDir: getEffectiveLocalMusicDir(),
    localIndexedCount: localLibraryTracks.length,
    navidromeUrl: (cfg.navidromeUrl || '').trim(),
    navidromeUser: getEffectiveNavidromeUser(),
    navidromeHasPassword: Boolean(cfg.navidromePassword),
    youtubeConfigured: Boolean(yt.key),
    youtubeKeySource: yt.source,
    youtubeCacheCount: Object.keys(ytCache).length,
    ytdlpInstalled: cacheStats.diagnostics.ytdlpInstalled,
    ytdlpVersion: cacheStats.diagnostics.ytdlpVersion,
    ffmpegInstalled: cacheStats.diagnostics.ffmpegInstalled,
    ffmpegVersion: cacheStats.diagnostics.ffmpegVersion,
    jsRuntime: cacheStats.diagnostics.jsRuntime,
    jsRuntimeVersion: cacheStats.diagnostics.jsRuntimeVersion,
    audioCacheCount: cacheStats.count,
    audioCacheBytes: cacheStats.bytes,
    audioCacheMaxMb: cacheStats.maxMb,
    installHint: YTDLP_INSTALL_HINT,
    innertubeReady: isInnertubeReady(),
    youtubeError: getLastYoutubeError() || undefined,
    lastYtDlpError: getLastYtDlpError() || undefined,
    poTokenUrl: getEffectivePoTokenUrl() || undefined,
    youtubeHasCookies: Boolean(getYoutubeCookiesFilePath()),
    cookiesFromBrowser: getEffectiveBrowserCookiesSource(),
    youtubeBotBlocked: isYouTubeBotBlocked(),
    yandexMusicConfigured: Boolean(yandexToken),
    spotifyConfigured: Boolean(spotify.clientId && spotify.clientSecret),
    hifiInstances: getEffectiveHifiInstances(),
    pipedInstances: getEffectivePipedInstances(),
    invidiousInstances: getEffectiveInvidiousInstances(),
    circuitBreakers: instanceCircuitBreaker.listOpen(),
  };
}

export function isPrivateOrLoopbackHost(hostname: string): boolean {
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
    if (
      lower === '::1' ||
      lower === '::' ||
      lower.startsWith('fe80:') ||
      lower.startsWith('fc') ||
      lower.startsWith('fd')
    ) {
      return true;
    }
    return false;
  }
  return false;
}

export function isSafeExternalAudioUrl(rawUrl: string): boolean {
  return isSafePublicMediaUrl(rawUrl);
}

export function isSafeNavidromeUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (host === '169.254.169.254' || host === 'metadata.google.internal') return false;
    return true;
  } catch {
    return false;
  }
}

export async function updateSourcesConfig(payload: {
  localMusicDir?: string;
  navidromeUrl?: string;
  navidromeUser?: string;
  navidromePassword?: string;
  youtubeApiKey?: string;
  clearYoutubeKey?: boolean;
  audioCacheMaxMb?: number;
  poTokenUrl?: string;
  cookiesTxtContent?: string;
  clearYoutubeCookies?: boolean;
  cookiesFromBrowser?: BrowserCookiesSource;
  yandexMusicToken?: string;
  clearYandexMusicToken?: boolean;
  spotifyClientId?: string;
  spotifyClientSecret?: string;
  clearSpotifyCredentials?: boolean;
  hifiInstances?: string[];
  pipedInstances?: string[];
  invidiousInstances?: string[];
}): Promise<{ status: SourcesStatus; error?: string }> {
  const prev = loadSourcesConfigSync();
  const patch: Parameters<typeof saveSourcesConfig>[0] = {};

  if (typeof payload.localMusicDir === 'string') {
    const trimmedDir = payload.localMusicDir.trim();
    if (!trimmedDir) {
      patch.localMusicDir = '';
      patch.localFolderPath = '';
      localLibraryById.clear();
      localLibraryTracks = [];
    } else {
      const scanErr = await scanLocalMusicDirectory(trimmedDir);
      if (scanErr) {
        return { status: getSourcesStatus(), error: scanErr };
      }
      const resolved = path.resolve(trimmedDir);
      patch.localMusicDir = resolved;
      patch.localFolderPath = resolved;
    }
  }

  if (typeof payload.navidromeUrl === 'string') {
    const trimmedUrl = payload.navidromeUrl.trim().replace(/\/+$/, '');
    if (trimmedUrl && !isSafeNavidromeUrl(trimmedUrl)) {
      return { status: getSourcesStatus(), error: 'Некорректный URL Navidrome/Subsonic' };
    }
    patch.navidromeUrl = trimmedUrl;
  }

  if (typeof payload.navidromeUser === 'string') {
    const cleanUser = payload.navidromeUser.trim();
    patch.navidromeUser = cleanUser;
    patch.navidromeUsername = cleanUser;
  }

  if (typeof payload.navidromePassword === 'string' && payload.navidromePassword.length > 0) {
    patch.navidromePassword = payload.navidromePassword;
  }

  if (payload.clearYoutubeKey) {
    patch.youtubeApiKey = '';
  } else if (typeof payload.youtubeApiKey === 'string' && payload.youtubeApiKey.trim()) {
    patch.youtubeApiKey = payload.youtubeApiKey.trim();
  }

  if (
    typeof payload.audioCacheMaxMb === 'number' &&
    payload.audioCacheMaxMb >= 256 &&
    payload.audioCacheMaxMb <= 8192
  ) {
    const maxMb = Math.round(payload.audioCacheMaxMb);
    patch.audioCacheMaxMb = maxMb;
    patch.cacheLimitMb = maxMb;
    setAudioCacheMaxMb(maxMb);
  }

  if (typeof payload.poTokenUrl === 'string') {
    const cleanPot = payload.poTokenUrl.trim();
    if (cleanPot && !isSafeNavidromeUrl(cleanPot)) {
      return { status: getSourcesStatus(), error: 'Некорректный URL PO-Token сервера' };
    }
    patch.poTokenUrl = cleanPot;
    patch.youtubePoTokenUrl = cleanPot;
    setPoTokenProviderUrl(cleanPot);
  }

  if (payload.clearYoutubeCookies) {
    await clearYoutubeCookiesTxt();
    resetInnertubeSession();
  } else if (typeof payload.cookiesTxtContent === 'string' && payload.cookiesTxtContent.trim()) {
    try {
      await saveYoutubeCookiesTxt(payload.cookiesTxtContent);
      resetInnertubeSession();
    } catch (err) {
      return {
        status: getSourcesStatus(),
        error: err instanceof Error ? err.message : 'Не удалось сохранить cookies.txt',
      };
    }
  }

  if (payload.cookiesFromBrowser !== undefined) {
    patch.cookiesFromBrowser = payload.cookiesFromBrowser;
  }

  if (payload.clearYandexMusicToken) {
    patch.yandexMusicToken = '';
  } else if (typeof payload.yandexMusicToken === 'string' && payload.yandexMusicToken.trim()) {
    patch.yandexMusicToken = payload.yandexMusicToken.trim();
  }

  if (payload.clearSpotifyCredentials) {
    patch.spotifyClientId = '';
    patch.spotifyClientSecret = '';
  } else {
    if (typeof payload.spotifyClientId === 'string' && payload.spotifyClientId.trim()) {
      patch.spotifyClientId = payload.spotifyClientId.trim();
    }
    if (typeof payload.spotifyClientSecret === 'string' && payload.spotifyClientSecret.trim()) {
      patch.spotifyClientSecret = payload.spotifyClientSecret.trim();
    }
  }

  if (Array.isArray(payload.hifiInstances)) {
    patch.hifiInstances = payload.hifiInstances;
    instanceCircuitBreaker.resetAll();
  }
  if (Array.isArray(payload.pipedInstances)) {
    patch.pipedInstances = payload.pipedInstances;
    instanceCircuitBreaker.resetAll();
  }
  if (Array.isArray(payload.invidiousInstances)) {
    patch.invidiousInstances = payload.invidiousInstances;
    instanceCircuitBreaker.resetAll();
  }

  await saveSourcesConfig({ ...prev, ...patch });
  return { status: getSourcesStatus() };
}

function isAllowedLocalDirectory(resolvedDir: string): boolean {
  if (resolvedDir === '/' || resolvedDir.length < 2) return false;
  return !FORBIDDEN_ROOTS.some(
    (root) => resolvedDir === root || resolvedDir.startsWith(`${root}${path.sep}`)
  );
}

export async function scanLocalMusicDirectory(rawDir: string): Promise<string | null> {
  const resolvedDir = path.resolve(rawDir.trim());
  if (!isAllowedLocalDirectory(resolvedDir)) {
    return 'Указанная системная папка недоступна для сканирования';
  }

  let stat: fs.Stats;
  try {
    stat = await fsp.stat(resolvedDir);
  } catch {
    return 'Папка не найдена на сервере';
  }
  if (!stat.isDirectory()) {
    return 'Указанный путь не является директорией';
  }

  const nextMap = new Map<string, IndexedLocalFile>();
  const nextTracks: Track[] = [];
  const maxFiles = 2000;

  async function walk(dir: string, depth: number): Promise<void> {
    if (depth > 5 || nextTracks.length >= maxFiles) return;
    let entries: fs.Dirent[];
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (nextTracks.length >= maxFiles) break;
      if (entry.name.startsWith('.')) continue;

      const fullPath = path.resolve(dir, entry.name);
      if (!fullPath.startsWith(resolvedDir + path.sep)) continue;

      if (entry.isDirectory()) {
        await walk(fullPath, depth + 1);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        const mimeType = AUDIO_EXTENSIONS[ext];
        if (!mimeType) continue;

        try {
          const fstat = await fsp.stat(fullPath);
          const fh = await fsp.open(fullPath, 'r');
          const headerBuf = Buffer.alloc(Math.min(16384, fstat.size));
          await fh.read(headerBuf, 0, headerBuf.length, 0);
          await fh.close();

          const arrayBuf = headerBuf.buffer.slice(
            headerBuf.byteOffset,
            headerBuf.byteOffset + headerBuf.byteLength
          );
          const tags = parseId3v2Tags(arrayBuf);
          const fallbackMeta = cleanTrackFilename(entry.name);
          const title = tags.title || fallbackMeta.title;
          const artist = tags.artist || fallbackMeta.artist;
          const id = `srv-loc-${crypto.createHash('sha1').update(fullPath).digest('hex').slice(0, 14)}`;
          const estDuration = Math.max(30, Math.round(fstat.size / 24000));

          const track: Track = {
            id,
            title,
            artist,
            album: tags.album || 'Локальная папка',
            duration: estDuration,
            coverUrl: '',
            audioUrl: `/api/local-library/stream/${id}`,
            source: 'local',
            resolvedSource: 'local',
            localServerId: id,
            year: tags.year ? Number(tags.year) : undefined,
            palette: extractPaletteFromTrack(title, artist),
          };

          nextMap.set(id, {
            id,
            filePath: fullPath,
            mimeType,
            sizeBytes: fstat.size,
            track,
          });
          nextTracks.push(track);
        } catch {
          // skip unreadable audio file
        }
      }
    }
  }

  await walk(resolvedDir, 0);
  localLibraryById.clear();
  for (const [k, v] of nextMap.entries()) {
    localLibraryById.set(k, v);
  }
  localLibraryTracks = nextTracks;
  return null;
}

export function getIndexedLocalTracks(): Track[] {
  return localLibraryTracks;
}

export function findLocalServerMatch(artist: string, title: string): Track | null {
  let bestScore = 0;
  let bestTrack: Track | null = null;
  for (const t of localLibraryTracks) {
    const score = scoreTrackMatch(artist, title, t.artist, t.title, t.duration);
    if (score >= 65 && score > bestScore) {
      bestScore = score;
      bestTrack = t;
    }
  }
  return bestTrack;
}

export function streamLocalAudioFile(id: string, req: Request, res: Response): void {
  const entry = localLibraryById.get(id);
  const rawBase = getEffectiveLocalMusicDir();
  const baseDir = rawBase ? path.resolve(rawBase) : '';
  if (!entry || !baseDir || !entry.filePath.startsWith(baseDir + path.sep)) {
    res.status(404).send('Local audio file not found');
    return;
  }

  let stat: fs.Stats;
  try {
    stat = fs.statSync(entry.filePath);
  } catch {
    res.status(404).send('File missing on disk');
    return;
  }

  const total = stat.size;
  const rangeHeader = req.headers.range;
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Type', entry.mimeType);
  res.setHeader('Cache-Control', 'no-store');

  if (rangeHeader) {
    const match = /^bytes=(\d+)-(\d*)$/i.exec(rangeHeader.trim());
    const start = match ? Math.min(Number.parseInt(match[1], 10) || 0, Math.max(0, total - 1)) : 0;
    const endRaw = match?.[2] ? Number.parseInt(match[2], 10) : total - 1;
    const end = Math.min(Number.isFinite(endRaw) && endRaw >= start ? endRaw : total - 1, total - 1);
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
    res.setHeader('Content-Length', String(end - start + 1));
    const stream = fs.createReadStream(entry.filePath, { start, end });
    stream.on('error', () => {
      if (!res.headersSent) res.status(500).end();
    });
    res.on('close', () => stream.destroy());
    stream.pipe(res);
    return;
  }

  res.status(200);
  res.setHeader('Content-Length', String(total));
  const stream = fs.createReadStream(entry.filePath);
  stream.on('error', () => {
    if (!res.headersSent) res.status(500).end();
  });
  res.on('close', () => stream.destroy());
  stream.pipe(res);
}

// ---------- Navidrome / Subsonic API ----------

function buildSubsonicParams(): URLSearchParams | null {
  const cfg = loadSourcesConfigSync();
  const navUrl = (cfg.navidromeUrl || '').trim();
  const navUser = getEffectiveNavidromeUser();
  const navPass = cfg.navidromePassword || '';
  if (!navUrl || !navUser || !navPass) {
    return null;
  }
  const salt = crypto.randomBytes(6).toString('hex');
  const token = crypto
    .createHash('md5')
    .update(navPass + salt)
    .digest('hex');
  return new URLSearchParams({
    u: navUser,
    t: token,
    s: salt,
    v: '1.16.1',
    c: 'SutemiMusicLocalClient',
    f: 'json',
  });
}

export async function findNavidromeMatch(artist: string, title: string): Promise<Track | null> {
  const cfg = loadSourcesConfigSync();
  const navUrl = (cfg.navidromeUrl || '').trim();
  const params = buildSubsonicParams();
  if (!params || !isSafeNavidromeUrl(navUrl)) return null;

  params.set('query', `${artist} ${title}`.trim());
  params.set('songCount', '10');
  params.set('albumCount', '0');
  params.set('artistCount', '0');

  try {
    const res = await fetch(`${navUrl}/rest/search3.view?${params.toString()}`, {
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      'subsonic-response'?: {
        status?: string;
        searchResult3?: {
          song?: {
            id: string;
            title: string;
            artist?: string;
            album?: string;
            duration?: number;
            year?: number;
          }[];
        };
      };
    };

    const songs = data['subsonic-response']?.searchResult3?.song || [];
    let bestScore = 0;
    let bestSong: (typeof songs)[number] | null = null;

    for (const s of songs) {
      const sc = scoreTrackMatch(artist, title, s.artist || '', s.title || '', s.duration);
      if (sc >= 60 && sc > bestScore) {
        bestScore = sc;
        bestSong = s;
      }
    }

    if (!bestSong) return null;
    return {
      id: `nav-${bestSong.id}`,
      title: bestSong.title,
      artist: bestSong.artist || artist,
      album: bestSong.album,
      duration: bestSong.duration || 180,
      coverUrl: '',
      audioUrl: `/api/navidrome/stream/${encodeURIComponent(bestSong.id)}`,
      source: 'navidrome',
      resolvedSource: 'navidrome',
      navidromeId: bestSong.id,
      year: bestSong.year,
      palette: extractPaletteFromTrack(bestSong.title, bestSong.artist || artist),
    };
  } catch {
    return null;
  }
}

function buildStreamCacheKey(url: string, meta?: StreamTrackMeta, streamEntry?: RegisteredStream): string {
  if (meta?.artist && meta?.title) {
    return `trk:${normalizeTrackKey(meta.artist, meta.title)}`;
  }
  if (streamEntry?.videoId) {
    return `yt:${streamEntry.videoId}`;
  }
  return `url:${crypto.createHash('sha1').update(url).digest('hex').slice(0, 16)}`;
}

export async function proxyStreamWithRange(
  upstreamUrl: string,
  req: Request,
  res: Response,
  extraHeaders?: {
    userAgent?: string;
    referer?: string;
    origin?: string;
    fallbackMime?: string;
    boundedRange?: boolean;
    streamEntry?: RegisteredStream;
    metadata?: StreamTrackMeta;
  }
): Promise<void> {
  const streamEntry = extraHeaders?.streamEntry;
  const meta =
    extraHeaders?.metadata ||
    (streamEntry ? streamTrackMetaMap.get(streamEntry.streamId) : undefined);

  const cacheKey = buildStreamCacheKey(upstreamUrl, meta, streamEntry);
  await streamUpstreamWithTeeProxy(req, res, {
    cacheKey,
    upstreamUrl,
    mimeType: extraHeaders?.fallbackMime || streamEntry?.mimeType || 'audio/mp4',
    userAgent: extraHeaders?.userAgent || streamEntry?.userAgent,
    referer: extraHeaders?.referer || streamEntry?.referer,
    origin: extraHeaders?.origin || streamEntry?.origin,
    boundedRange: extraHeaders?.boundedRange ?? (streamEntry?.boundedRange || isGoogleVideoUrl(upstreamUrl)),
    metadata:
      meta?.artist && meta?.title
        ? {
            artist: meta.artist,
            title: meta.title,
            ytTitle: meta.ytTitle,
            durationSec: meta.durationSec || streamEntry?.durationSec || 180,
            videoId: meta.videoId || streamEntry?.videoId,
            source: meta.source || (streamEntry?.videoId ? 'youtube' : 'proxy'),
            bitrateKbps: meta.bitrateKbps ?? streamEntry?.bitrateKbps,
            codec: meta.codec ?? streamEntry?.codec,
          }
        : undefined,
    onUpstreamRefresh: streamEntry?.videoId
      ? async () => {
          const fresh = await refreshRegisteredStream(streamEntry);
          if (!fresh) return null;
          if (meta) bindStreamTrackMetadata(fresh.streamId, meta);
          return {
            cacheKey,
            upstreamUrl: fresh.upstreamUrl,
            mimeType: fresh.mimeType,
            userAgent: fresh.userAgent,
            referer: fresh.referer,
            origin: fresh.origin,
            boundedRange: fresh.boundedRange,
            metadata:
              meta?.artist && meta?.title
                ? {
                    artist: meta.artist,
                    title: meta.title,
                    ytTitle: meta.ytTitle,
                    durationSec: meta.durationSec || fresh.durationSec || 180,
                    videoId: fresh.videoId,
                    source: meta.source || 'youtube',
                    bitrateKbps: fresh.bitrateKbps,
                    codec: fresh.codec,
                  }
                : undefined,
          };
        }
      : undefined,
  });
}

export async function streamNavidromeSong(
  songId: string,
  req: Request,
  res: Response
): Promise<void> {
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(songId)) {
    res.status(400).send('Invalid Navidrome song ID');
    return;
  }
  const cfg = loadSourcesConfigSync();
  const navUrl = (cfg.navidromeUrl || '').trim();
  const params = buildSubsonicParams();
  if (!params || !isSafeNavidromeUrl(navUrl)) {
    res.status(400).send('Navidrome not configured');
    return;
  }
  params.set('id', songId);
  const url = `${navUrl}/rest/stream.view?${params.toString()}`;
  await proxyStreamWithRange(url, req, res);
}

// ---------- Audius API ----------

interface AudiusTrackRaw {
  id: string;
  title: string;
  duration: number;
  genre?: string;
  artwork?: { '150x150'?: string; '480x480'?: string; '1000x1000'?: string };
  user?: { id?: string; name?: string; handle?: string };
  is_streamable?: boolean;
}

export async function getAudiusDiscoveryHost(): Promise<string> {
  if (cachedAudiusHost && Date.now() - cachedAudiusHost.fetchedAt < 10 * 60 * 1000) {
    return cachedAudiusHost.host;
  }
  try {
    const res = await fetch('https://api.audius.co', { signal: AbortSignal.timeout(3500) });
    if (res.ok) {
      const json = (await res.json()) as { data?: string[] };
      const picked = json.data?.find((u) => isSafeExternalAudioUrl(u));
      if (picked) {
        const clean = picked.replace(/\/+$/, '');
        cachedAudiusHost = { host: clean, fetchedAt: Date.now() };
        return clean;
      }
    }
  } catch {
    // fallback below
  }
  return 'https://discoveryprovider.audius.co';
}

export async function searchAudiusTracks(
  query: string,
  limit = 15,
  signal?: AbortSignal
): Promise<Track[]> {
  if (!query.trim() || signal?.aborted) return [];
  const host = await getAudiusDiscoveryHost();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 3600);
  const onParent = () => ctrl.abort();
  signal?.addEventListener('abort', onParent, { once: true });

  try {
    const url = `${host}/v1/tracks/search?query=${encodeURIComponent(query)}&limit=${limit}&app_name=SutemiMusicLocalClient`;
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) return [];
    const data = (await res.json()) as { data?: AudiusTrackRaw[] };
    return (data.data || [])
      .filter((t) => t.id && t.title && t.is_streamable !== false && t.duration > 35)
      .map((raw) => {
        const artist = raw.user?.name || raw.user?.handle || 'Audius Artist';
        const streamUrl = `${host}/v1/tracks/${encodeURIComponent(raw.id)}/stream?app_name=SutemiMusicLocalClient`;
        return {
          id: `aud-${raw.id}`,
          title: raw.title,
          artist,
          artistId: raw.user?.id ? `aud-art-${raw.user.id}` : undefined,
          duration: raw.duration,
          coverUrl:
            raw.artwork?.['480x480'] ||
            raw.artwork?.['1000x1000'] ||
            raw.artwork?.['150x150'] ||
            '',
          audioUrl: streamUrl,
          source: 'audius',
          resolvedSource: 'audius',
          audiusId: raw.id,
          genre: raw.genre,
          palette: extractPaletteFromTrack(raw.title, artist),
        } satisfies Track;
      });
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onParent);
  }
}

export async function findBestAudiusMatch(
  artist: string,
  title: string,
  expectedDuration = 0,
  signal?: AbortSignal
): Promise<Track | null> {
  const candidates = await searchAudiusTracks(`${artist} ${title}`, 8, signal);
  const ranked: { track: Track; score: number }[] = [];

  for (const c of candidates) {
    const score = scoreAudiusOriginalCandidate({
      targetArtist: artist,
      targetTitle: title,
      expectedDurationSec: expectedDuration,
      candidateTitle: c.title,
      candidateArtist: c.artist,
      candidateDurationSec: c.duration,
    });
    if (score >= 85) {
      ranked.push({ track: c, score });
    }
  }

  ranked.sort((a, b) => b.score - a.score);
  for (const item of ranked.slice(0, 2)) {
    if (signal?.aborted) return null;
    const check = await verifyAudioChunkReachable(
      item.track.audioUrl,
      { userAgent: 'SutemiMusicLocalClient/1.0' },
      signal
    ).catch(() => ({ ok: false, status: 0 }));
    if (check.ok) {
      return item.track;
    }
  }
  return null;
}

export async function findBestPreviewMatch(
  artist: string,
  title: string,
  signal?: AbortSignal
): Promise<{ previewUrl: string; coverUrl?: string } | null> {
  const query = `${artist} ${title}`.replace(/\s+/g, ' ').trim();
  if (!query || signal?.aborted) return null;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 3500);
  const onParent = () => ctrl.abort();
  signal?.addEventListener('abort', onParent, { once: true });

  try {
    const encoded = encodeURIComponent(query);
    const [dzRes, itRes] = await Promise.all([
      fetch(`https://api.deezer.com/search/track?q=${encoded}&limit=8`, {
        signal: ctrl.signal,
      })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null) as Promise<{
        data?: {
          title?: string;
          duration?: number;
          preview?: string;
          artist?: { name?: string };
          album?: { cover_xl?: string; cover_medium?: string };
        }[];
      } | null>,
      fetch(`https://itunes.apple.com/search?term=${encoded}&country=ru&media=music&entity=song&limit=8`, {
        signal: ctrl.signal,
      })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null) as Promise<{
        results?: {
          trackName?: string;
          artistName?: string;
          previewUrl?: string;
          artworkUrl100?: string;
          trackTimeMillis?: number;
        }[];
      } | null>,
    ]);

    let bestScore = 0;
    let bestMatch: { previewUrl: string; coverUrl?: string } | null = null;

    for (const raw of dzRes?.data || []) {
      if (!raw.preview || !isSafeExternalAudioUrl(raw.preview)) continue;
      const score = scoreTrackMatch(
        artist,
        title,
        raw.artist?.name || artist,
        raw.title || title,
        raw.duration
      );
      if (score >= 45 && score > bestScore) {
        bestScore = score;
        bestMatch = {
          previewUrl: raw.preview,
          coverUrl: raw.album?.cover_xl || raw.album?.cover_medium,
        };
      }
    }

    for (const raw of itRes?.results || []) {
      if (!raw.previewUrl || !isSafeExternalAudioUrl(raw.previewUrl)) continue;
      if (raw.previewUrl.toLowerCase().includes('.m4v')) continue;
      const dur = raw.trackTimeMillis ? Math.round(raw.trackTimeMillis / 1000) : 30;
      const score = scoreTrackMatch(
        artist,
        title,
        raw.artistName || artist,
        raw.trackName || title,
        dur
      );
      if (score >= 45 && score > bestScore) {
        bestScore = score;
        bestMatch = {
          previewUrl: raw.previewUrl,
          coverUrl: raw.artworkUrl100 ? raw.artworkUrl100.replace('100x100bb', '600x600bb') : undefined,
        };
      }
    }

    return bestMatch;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onParent);
  }
}

// ---------- YouTube Data API v3 + Persistent Disk Cache ----------

export async function resolveYouTubeForTrack(
  artist: string,
  title: string,
  forceRefresh = false
): Promise<YouTubeCacheEntry | null> {
  const trackKey = normalizeTrackKey(artist, title);
  if (!forceRefresh && ytCache[trackKey]?.videoId) {
    return ytCache[trackKey];
  }

  const { key } = getEffectiveYoutubeApiKey();
  if (!key) {
    return ytCache[trackKey] || null;
  }

  try {
    const q = `${artist} - ${title} audio`;
    const searchUrl = `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&videoCategoryId=10&maxResults=5&q=${encodeURIComponent(
      q
    )}&key=${encodeURIComponent(key)}`;

    const searchRes = await fetch(searchUrl, { signal: AbortSignal.timeout(5000) });
    if (!searchRes.ok) {
      return ytCache[trackKey] || null;
    }

    const searchData = (await searchRes.json()) as {
      items?: {
        id?: { videoId?: string };
        snippet?: {
          title?: string;
          channelTitle?: string;
          thumbnails?: { high?: { url?: string }; medium?: { url?: string } };
        };
      }[];
    };

    const items = (searchData.items || []).filter((it) => Boolean(it.id?.videoId));
    if (items.length === 0) return null;

    const ids = items.map((it) => it.id!.videoId!).join(',');
    const detailsUrl = `https://www.googleapis.com/youtube/v3/videos?part=contentDetails,snippet&id=${encodeURIComponent(
      ids
    )}&key=${encodeURIComponent(key)}`;

    const detailsRes = await fetch(detailsUrl, { signal: AbortSignal.timeout(4500) });
    const detailsMap = new Map<string, number>();

    if (detailsRes.ok) {
      const detailsData = (await detailsRes.json()) as {
        items?: { id?: string; contentDetails?: { duration?: string } }[];
      };
      for (const vid of detailsData.items || []) {
        if (vid.id && vid.contentDetails?.duration) {
          detailsMap.set(vid.id, parseIso8601Duration(vid.contentDetails.duration));
        }
      }
    }

    const candidates: YouTubeCandidate[] = items.map((it) => {
      const vid = it.id!.videoId!;
      return {
        videoId: vid,
        title: it.snippet?.title || `${artist} — ${title}`,
        channelTitle: it.snippet?.channelTitle || 'YouTube',
        durationSec: detailsMap.get(vid) || 210,
        thumbnailUrl:
          it.snippet?.thumbnails?.high?.url || it.snippet?.thumbnails?.medium?.url,
      };
    });

    const primary = candidates[0];
    const entry: YouTubeCacheEntry = {
      trackKey,
      videoId: primary.videoId,
      title: primary.title,
      channelTitle: primary.channelTitle,
      durationSec: primary.durationSec,
      candidates,
      updatedAt: Date.now(),
    };

    ytCache[trackKey] = entry;
    await persistYtCache();
    return entry;
  } catch {
    return ytCache[trackKey] || null;
  }
}

export async function setManualYouTubeOverride(
  artist: string,
  title: string,
  videoId: string,
  customTitle?: string
): Promise<YouTubeCacheEntry> {
  const trackKey = normalizeTrackKey(artist, title);
  const existing = ytCache[trackKey];

  let resolvedTitle =
    customTitle || existing?.candidates?.find((c) => c.videoId === videoId)?.title || `${artist} — ${title}`;
  let channelTitle = existing?.candidates?.find((c) => c.videoId === videoId)?.channelTitle || 'YouTube';
  let durationSec = existing?.candidates?.find((c) => c.videoId === videoId)?.durationSec || 0;

  const { key } = getEffectiveYoutubeApiKey();
  if (key && durationSec === 0) {
    try {
      const url = `https://www.googleapis.com/youtube/v3/videos?part=contentDetails,snippet&id=${encodeURIComponent(
        videoId
      )}&key=${encodeURIComponent(key)}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
      if (res.ok) {
        const json = (await res.json()) as {
          items?: {
            snippet?: { title?: string; channelTitle?: string };
            contentDetails?: { duration?: string };
          }[];
        };
        const vid = json.items?.[0];
        if (vid?.snippet?.title) resolvedTitle = vid.snippet.title;
        if (vid?.snippet?.channelTitle) channelTitle = vid.snippet.channelTitle;
        if (vid?.contentDetails?.duration) {
          durationSec = parseIso8601Duration(vid.contentDetails.duration);
        }
      }
    } catch {
      // keep fallback metadata
    }
  }

  const prevCandidates = existing?.candidates || [];
  const mergedCandidates: YouTubeCandidate[] = [
    { videoId, title: resolvedTitle, channelTitle, durationSec },
    ...prevCandidates.filter((c) => c.videoId !== videoId),
  ].slice(0, 6);

  const entry: YouTubeCacheEntry = {
    trackKey,
    videoId,
    title: resolvedTitle,
    channelTitle,
    durationSec,
    candidates: mergedCandidates,
    updatedAt: Date.now(),
    manualOverride: true,
  };

  ytCache[trackKey] = entry;
  await persistYtCache();
  return entry;
}

export function getCachedYouTubeEntry(artist: string, title: string): YouTubeCacheEntry | null {
  return ytCache[normalizeTrackKey(artist, title)] || null;
}

export interface UnifiedPlaybackResolution {
  resolvedSource: ResolvedPlaybackSource;
  audioUrl: string;
  duration: number;
  coverUrl?: string;
  youtubeVideoId?: string;
  youtubeTitle?: string;
  youtubeCandidates?: YouTubeCandidate[];
  audiusId?: string;
  soundcloudId?: string;
  jiosaavnId?: string;
  hifiId?: string;
  yandexId?: string;
  localServerId?: string;
  navidromeId?: string;
  cacheTrackKey?: string;
  bitrateKbps?: number;
  codec?: string;
  resolvedLatencyMs?: number;
  providerDiagnostics?: ProviderDiagnosticEntry[];
  fallbackReason?: string;
  error?: string;
}

function withAbortableTimeout<T>(
  factory: (signal: AbortSignal) => Promise<T | null>,
  ms: number,
  parentSignal?: AbortSignal
): Promise<T | null> {
  if (parentSignal?.aborted) return Promise.resolve(null);
  const ctrl = new AbortController();
  const onParent = () => ctrl.abort();
  parentSignal?.addEventListener('abort', onParent, { once: true });
  let timer: ReturnType<typeof setTimeout> | undefined;

  return Promise.race([
    factory(ctrl.signal).catch(() => null),
    new Promise<null>((resolve) => {
      timer = setTimeout(() => {
        ctrl.abort();
        resolve(null);
      }, ms);
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
    parentSignal?.removeEventListener('abort', onParent);
  });
}

function withProviderTimeout<T>(promise: Promise<T | null>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise.catch(() => null),
    new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), ms);
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

export async function resolveUnifiedPlaybackTrack(params: {
  artist: string;
  title: string;
  previewUrl?: string;
  preferredDuration?: number;
  allowYoutube?: boolean;
  youtubeVideoId?: string;
  isrc?: string;
  yandexId?: string;
  enablePreviewFallback?: boolean;
  preferredQuality?: 'lossless' | 'high' | 'standard';
  excludeSources?: string[];
  preferredSource?:
    | 'auto'
    | 'local'
    | 'cache'
    | 'navidrome'
    | 'hifi'
    | 'yandex'
    | 'audius'
    | 'soundcloud'
    | 'jiosaavn'
    | 'youtube'
    | 'preview';
  signal?: AbortSignal;
}): Promise<UnifiedPlaybackResolution> {
  const startedAt = Date.now();
  const cleanIdentity = stripGenericArtistPlaceholder(params.artist, params.title);
  const artist = cleanIdentity.artist || params.artist;
  const title = cleanIdentity.title || params.title;
  const {
    previewUrl = '',
    preferredDuration = 30,
    allowYoutube = true,
    youtubeVideoId: explicitYoutubeVideoId = '',
    isrc,
    yandexId,
    enablePreviewFallback = true,
    preferredQuality = 'high',
    excludeSources = [],
    preferredSource = 'auto',
    signal,
  } = params;

  const excluded = new Set(excludeSources.map((s) => s.toLowerCase().trim()).filter(Boolean));
  const diag = getYtDlpDiagnostics();
  const providerDiagnostics: ProviderDiagnosticEntry[] = [];
  let youtubeFailureReason = '';

  const recordDiag = (
    provider: string,
    status: ProviderDiagnosticEntry['status'],
    t0: number,
    reason?: string
  ) => {
    providerDiagnostics.push({
      provider,
      status,
      latencyMs: Math.max(1, Date.now() - t0),
      reason,
    });
  };

  // Tier 0: Local Server Folder (0ms)
  if (!excluded.has('local') && (preferredSource === 'auto' || preferredSource === 'local')) {
    const t0 = Date.now();
    const localHit = findLocalServerMatch(artist, title);
    if (localHit) {
      recordDiag('local', 'ok', t0);
      return {
        resolvedSource: 'local',
        audioUrl: localHit.audioUrl,
        duration: preferredDuration > 45 ? preferredDuration : localHit.duration,
        localServerId: localHit.localServerId,
        codec: 'LOCAL',
        bitrateKbps: 320,
        resolvedLatencyMs: Date.now() - startedAt,
        providerDiagnostics,
      };
    }
  }

  // Tier 0: Server Disk Cache (0ms)
  if (
    !excluded.has('cache') &&
    (preferredSource === 'auto' || preferredSource === 'local' || preferredSource === 'cache')
  ) {
    const t0 = Date.now();
    const cachedHit = getCachedAudioEntry(artist, title);
    if (cachedHit) {
      recordDiag('cache', 'ok', t0);
      const ext = path.extname(cachedHit.fileName).toLowerCase();
      const codec =
        ext === '.flac' ? 'FLAC' : ext === '.webm' ? 'OPUS' : ext === '.mp3' ? 'MP3' : 'AAC';
      return {
        resolvedSource: 'cache',
        audioUrl: `/api/audio/stream/${cachedHit.key}`,
        duration: cachedHit.durationSec > 30 ? cachedHit.durationSec : preferredDuration,
        youtubeVideoId: cachedHit.videoId || undefined,
        youtubeTitle: cachedHit.ytTitle,
        cacheTrackKey: cachedHit.key,
        codec,
        bitrateKbps: codec === 'FLAC' ? 1411 : 192,
        resolvedLatencyMs: Date.now() - startedAt,
        providerDiagnostics,
      };
    }
  }

  // Check fast in-memory resolution memo (repeat track clicks / rapid switching < 1ms)
  const memoKey = normalizeTrackKey(artist, title);
  if (memoKey && (excluded.size > 0 || preferredSource !== 'auto')) {
    resolvedTrackMemo.delete(memoKey);
  } else if (memoKey && excluded.size === 0 && preferredSource === 'auto') {
    const memo = resolvedTrackMemo.get(memoKey);
    if (memo && Date.now() - memo.cachedAt < RESOLVED_TRACK_MEMO_TTL_MS) {
      const validProxy =
        !memo.res.audioUrl.startsWith('/api/audio/proxy-stream/') ||
        Boolean(getRegisteredProxyStream(memo.res.audioUrl.replace('/api/audio/proxy-stream/', '').trim()));
      if (validProxy) {
        return {
          ...memo.res,
          resolvedLatencyMs: 1,
        };
      }
      resolvedTrackMemo.delete(memoKey);
    }
  }

  // Tier 0: Personal Navidrome / Subsonic
  if (!excluded.has('navidrome') && (preferredSource === 'auto' || preferredSource === 'navidrome')) {
    const t0 = Date.now();
    const navHit = await findNavidromeMatch(artist, title);
    if (navHit) {
      recordDiag('navidrome', 'ok', t0);
      return {
        resolvedSource: 'navidrome',
        audioUrl: navHit.audioUrl,
        duration: navHit.duration > 30 ? navHit.duration : preferredDuration,
        navidromeId: navHit.navidromeId,
        codec: 'SUBSONIC',
        bitrateKbps: 320,
        resolvedLatencyMs: Date.now() - startedAt,
        providerDiagnostics,
      };
    }
  }

  const raceCtrl = new AbortController();
  const onCallerAbort = () => raceCtrl.abort();
  signal?.addEventListener('abort', onCallerAbort, { once: true });

  try {
    // 1) HiFi Lossless Mirrors (Tidal lossless / AAC 320, keyless)
    const shouldTryHifi =
      !excluded.has('hifi') && (preferredSource === 'auto' || preferredSource === 'hifi');

    const runHiFiBranch = async (branchSignal: AbortSignal): Promise<UnifiedPlaybackResolution | null> => {
      if (!shouldTryHifi) return null;
      const t0 = Date.now();
      const hit = await findBestHiFiMatch({
        artist,
        title,
        duration: preferredDuration,
        isrc,
        quality: preferredQuality,
        signal: branchSignal,
      });
      if (!hit) {
        recordDiag('hifi', branchSignal.aborted ? 'skip' : 'fail', t0, 'Не найдено или таймаут зеркал');
        return null;
      }

      const reg = registerProxyStream({
        upstreamUrl: hit.audioUrl,
        mimeType: hit.mimeType,
        boundedRange: false,
        durationSec: hit.duration,
        client: 'HIFI',
        bitrateKbps: hit.bitrateKbps,
        codec: hit.codec,
      });
      if (!reg) {
        recordDiag('hifi', 'fail', t0, 'Ошибка регистрации потока');
        return null;
      }

      bindStreamTrackMetadata(reg.streamId, {
        artist,
        title,
        durationSec: hit.duration,
        source: 'hifi',
        bitrateKbps: hit.bitrateKbps,
        codec: hit.codec,
      });
      recordDiag('hifi', 'ok', t0);
      return {
        resolvedSource: 'hifi',
        audioUrl: `/api/audio/proxy-stream/${reg.streamId}`,
        duration: hit.duration > 35 ? hit.duration : preferredDuration,
        coverUrl: hit.coverUrl,
        hifiId: hit.hifiId,
        bitrateKbps: hit.bitrateKbps,
        codec: hit.codec,
      };
    };

    // 2) Yandex Music (OAuth token when configured)
    const hasYandexToken = Boolean(getEffectiveYandexMusicToken());
    const shouldTryYandex =
      hasYandexToken &&
      !excluded.has('yandex') &&
      (preferredSource === 'auto' || preferredSource === 'yandex');

    const runYandexBranch = async (
      branchSignal: AbortSignal
    ): Promise<UnifiedPlaybackResolution | null> => {
      if (!shouldTryYandex) return null;
      const t0 = Date.now();
      const hit = await findBestYandexMusicMatch({
        artist,
        title,
        duration: preferredDuration,
        yandexId,
        signal: branchSignal,
      });
      if (!hit) {
        recordDiag('yandex', branchSignal.aborted ? 'skip' : 'fail', t0, 'Не найдено в Яндекс Музыке');
        return null;
      }

      const reg = registerProxyStream({
        upstreamUrl: hit.audioUrl,
        mimeType: hit.mimeType,
        boundedRange: false,
        durationSec: hit.duration,
        client: 'YANDEX',
        bitrateKbps: hit.bitrateKbps,
        codec: hit.codec,
      });
      if (!reg) {
        recordDiag('yandex', 'fail', t0, 'Небезопасный URL потока');
        return null;
      }

      bindStreamTrackMetadata(reg.streamId, {
        artist,
        title,
        durationSec: hit.duration,
        source: 'yandex',
        bitrateKbps: hit.bitrateKbps,
        codec: hit.codec,
      });
      recordDiag('yandex', 'ok', t0);
      return {
        resolvedSource: 'yandex',
        audioUrl: `/api/audio/proxy-stream/${reg.streamId}`,
        duration: hit.duration > 35 ? hit.duration : preferredDuration,
        coverUrl: hit.coverUrl,
        yandexId: hit.yandexId,
        bitrateKbps: hit.bitrateKbps,
        codec: hit.codec,
      };
    };

    // 3) YouTube (youtubei.js clients + Piped/Invidious + fast yt-dlp stream URL without double download)
    const shouldTryYoutube =
      allowYoutube &&
      !excluded.has('youtube') &&
      (preferredSource === 'auto' || preferredSource === 'youtube');

    const runYoutubeBranch = async (
      branchSignal: AbortSignal
    ): Promise<UnifiedPlaybackResolution | null> => {
      const t0 = Date.now();
      if (!shouldTryYoutube) {
        if (!allowYoutube && preferredSource === 'auto') {
          youtubeFailureReason = 'YouTube отключён в настройках';
          recordDiag('youtube', 'skip', t0, youtubeFailureReason);
        }
        return null;
      }

      if (preferredSource === 'auto' && isYouTubeBotBlocked() && !diag.ytdlpInstalled) {
        youtubeFailureReason =
          getLastYoutubeError() ||
          'Bot check / Sign in (загрузите cookies.txt в Настройках для облачного IP)';
        recordDiag('youtube', 'skip', t0, youtubeFailureReason);
        return null;
      }

      const trackKey = normalizeTrackKey(artist, title);
      const existingYt = ytCache[trackKey];
      const cleanExplicitVid = parseYouTubeVideoId(explicitYoutubeVideoId) || '';

      let candidates: YouTubeCandidate[] = existingYt?.candidates || [];
      let primaryVideoId = cleanExplicitVid || existingYt?.videoId;
      let primaryTitle = existingYt?.title || `${artist} — ${title}`;
      let primaryDuration = existingYt?.durationSec || preferredDuration;

      if (!primaryVideoId && !branchSignal.aborted) {
        let ytMusicCandidates = await searchYouTubeMusicSongs(
          artist,
          title,
          preferredDuration,
          branchSignal
        );
        if (ytMusicCandidates.length === 0 && diag.ytdlpInstalled && !branchSignal.aborted) {
          ytMusicCandidates = await searchStudioCandidatesWithYtDlp(
            artist,
            title,
            preferredDuration,
            branchSignal
          );
        }
        if (ytMusicCandidates.length > 0) {
          candidates = ytMusicCandidates;
          primaryVideoId = candidates[0].videoId;
          primaryTitle = candidates[0].title;
          primaryDuration = candidates[0].durationSec || preferredDuration;

          ytCache[trackKey] = {
            trackKey,
            videoId: primaryVideoId,
            title: primaryTitle,
            channelTitle: candidates[0].channelTitle,
            durationSec: primaryDuration,
            candidates,
            updatedAt: Date.now(),
          };
          void persistYtCache().catch(() => undefined);
        } else if (!branchSignal.aborted) {
          const apiYt = await resolveYouTubeForTrack(artist, title);
          if (apiYt?.videoId) {
            primaryVideoId = apiYt.videoId;
            primaryTitle = apiYt.title;
            primaryDuration = apiYt.durationSec || preferredDuration;
            candidates = apiYt.candidates;
          }
        }
      }

      const candidateIds = Array.from(
        new Set([cleanExplicitVid, primaryVideoId, ...candidates.map((c) => c.videoId)].filter(Boolean))
      ).slice(0, 2) as string[];

      // 3A. Built-in youtubei.js + Piped/Invidious fallback
      if (!excluded.has('innertube') && !excluded.has('youtube-proxy') && !branchSignal.aborted) {
        for (const vid of candidateIds) {
          if (branchSignal.aborted) break;
          const reg = await resolveDirectStreamViaInnertube(vid, { signal: branchSignal });
          if (reg) {
            const matchedCand = candidates.find((c) => c.videoId === vid);
            const resolvedDur =
              (reg.durationSec && reg.durationSec > 35 ? reg.durationSec : 0) ||
              (matchedCand?.durationSec && matchedCand.durationSec > 35 ? matchedCand.durationSec : 0) ||
              (primaryDuration > 35 ? primaryDuration : 210);
            bindStreamTrackMetadata(reg.streamId, {
              artist,
              title,
              ytTitle: matchedCand?.title || primaryTitle,
              durationSec: resolvedDur,
              videoId: vid,
              source: 'youtube',
              bitrateKbps: reg.bitrateKbps || 128,
              codec: reg.codec || 'AAC',
            });
            recordDiag('youtube', 'ok', t0, reg.client ? `client: ${reg.client}` : undefined);
            return {
              resolvedSource: 'youtube',
              audioUrl: `/api/audio/proxy-stream/${reg.streamId}`,
              duration: resolvedDur,
              youtubeVideoId: vid,
              youtubeTitle: matchedCand?.title || primaryTitle,
              youtubeCandidates: candidates,
              bitrateKbps: reg.bitrateKbps || 128,
              codec: reg.codec || 'AAC',
            };
          }
        }
      }

      // 3B. Fast yt-dlp --dump-single-json (streams directly via Tee proxy — no double download!)
      if (diag.ytdlpInstalled && !excluded.has('youtube-proxy') && !branchSignal.aborted) {
        const fastYtDlp = await resolveDirectStreamUrlWithYtDlp({
          artist,
          title,
          expectedDurationSec: preferredDuration,
          explicitVideoId: primaryVideoId,
          signal: branchSignal,
        });
        if (fastYtDlp && !branchSignal.aborted) {
          const reachable = await verifyAudioChunkReachable(
            fastYtDlp.directUrl,
            fastYtDlp.httpHeaders,
            branchSignal
          );
          if (reachable.ok) {
            const reg = registerProxyStream({
              upstreamUrl: fastYtDlp.directUrl,
              mimeType: fastYtDlp.mimeType,
              userAgent: fastYtDlp.httpHeaders?.userAgent,
              referer: fastYtDlp.httpHeaders?.referer,
              origin: fastYtDlp.httpHeaders?.origin,
              videoId: fastYtDlp.videoId,
              durationSec: fastYtDlp.durationSec,
              boundedRange: fastYtDlp.boundedRange,
              client: 'YTDLP',
              bitrateKbps: fastYtDlp.bitrateKbps,
              codec: fastYtDlp.codec,
            });
            if (reg) {
              bindStreamTrackMetadata(reg.streamId, {
                artist,
                title,
                ytTitle: fastYtDlp.ytTitle,
                durationSec: fastYtDlp.durationSec,
                videoId: fastYtDlp.videoId,
                source: 'youtube',
                bitrateKbps: fastYtDlp.bitrateKbps,
                codec: fastYtDlp.codec,
              });
              recordDiag('youtube', 'ok', t0, 'yt-dlp direct');
              return {
                resolvedSource: 'youtube',
                audioUrl: `/api/audio/proxy-stream/${reg.streamId}`,
                duration: fastYtDlp.durationSec > 35 ? fastYtDlp.durationSec : preferredDuration,
                youtubeVideoId: fastYtDlp.videoId,
                youtubeTitle: fastYtDlp.ytTitle,
                youtubeCandidates: candidates,
                bitrateKbps: fastYtDlp.bitrateKbps || 128,
                codec: fastYtDlp.codec || 'AAC',
              };
            }
          }
        }
      }

      youtubeFailureReason =
        getLastYoutubeError() ||
        getLastYtDlpError() ||
        (candidateIds.length === 0 ? 'Трек не найден на YouTube Music' : 'YouTube поток недоступен');
      recordDiag('youtube', branchSignal.aborted ? 'skip' : 'fail', t0, youtubeFailureReason);
      return null;
    };

    // 4) SoundCloud (Direct progressive proxy or zero-wait live HLS pipe + yt-dlp scsearch5)
    const shouldTrySoundCloud =
      !excluded.has('soundcloud') && (preferredSource === 'auto' || preferredSource === 'soundcloud');

    const runSoundCloudBranch = async (
      branchSignal: AbortSignal
    ): Promise<UnifiedPlaybackResolution | null> => {
      if (!shouldTrySoundCloud) return null;
      const t0 = Date.now();
      const scHit = await findBestSoundCloudMatch(artist, title, preferredDuration, branchSignal);
      const minScDur = preferredDuration > 0 && preferredDuration <= 60 ? 35 : 45;
      if (scHit && (scHit.duration > minScDur || preferredSource === 'soundcloud')) {
        // Wrap direct SoundCloud proxy URLs via Tee stream cache when possible
        let finalAudioUrl = scHit.audioUrl;
        if (scHit.audioUrl.startsWith('/api/audio-proxy?url=')) {
          try {
            const rawUpstream = decodeURIComponent(scHit.audioUrl.replace('/api/audio-proxy?url=', ''));
            const reg = registerProxyStream({
              upstreamUrl: rawUpstream,
              mimeType: 'audio/mpeg',
              boundedRange: false,
              durationSec: scHit.duration,
              client: 'SOUNDCLOUD',
              bitrateKbps: scHit.bitrateKbps || 128,
              codec: scHit.codec || 'MP3',
            });
            if (reg) {
              bindStreamTrackMetadata(reg.streamId, {
                artist,
                title,
                durationSec: scHit.duration,
                source: 'soundcloud',
                bitrateKbps: scHit.bitrateKbps || 128,
                codec: scHit.codec || 'MP3',
              });
              finalAudioUrl = `/api/audio/proxy-stream/${reg.streamId}`;
            }
          } catch {
            // keep /api/audio-proxy fallback
          }
        }
        recordDiag('soundcloud', 'ok', t0);
        return {
          resolvedSource: 'soundcloud',
          audioUrl: finalAudioUrl,
          duration: scHit.duration,
          coverUrl: scHit.coverUrl,
          soundcloudId: scHit.soundcloudId,
          cacheTrackKey: scHit.cacheTrackKey,
          bitrateKbps: scHit.bitrateKbps || 128,
          codec: scHit.codec || 'MP3',
        };
      }

      if (diag.ytdlpInstalled && !branchSignal.aborted) {
        const scYt = await searchAndCacheSoundCloudViaYtDlp(artist, title, preferredDuration);
        if (scYt && (scYt.durationSec > minScDur || preferredSource === 'soundcloud')) {
          recordDiag('soundcloud', 'ok', t0, 'yt-dlp scsearch');
          return {
            resolvedSource: 'soundcloud',
            audioUrl: `/api/audio/stream/${scYt.key}`,
            duration: scYt.durationSec > 35 ? scYt.durationSec : preferredDuration,
            soundcloudId: scYt.key,
            cacheTrackKey: scYt.key,
            bitrateKbps: 192,
            codec: 'MP3',
          };
        }
      }

      recordDiag('soundcloud', branchSignal.aborted ? 'skip' : 'fail', t0, 'Не найдено или Go+ 30с');
      return null;
    };

    // 5) JioSaavn 320kbps AAC/MP4 (fast for Western/Global tracks)
    const shouldTryJioSaavn =
      !excluded.has('jiosaavn') && (preferredSource === 'auto' || preferredSource === 'jiosaavn');

    const runJioSaavnBranch = async (
      branchSignal: AbortSignal
    ): Promise<UnifiedPlaybackResolution | null> => {
      if (!shouldTryJioSaavn) return null;
      const t0 = Date.now();
      const jsHit = await findBestJioSaavnMatch(artist, title, preferredDuration, branchSignal);
      if (!jsHit) {
        recordDiag('jiosaavn', branchSignal.aborted ? 'skip' : 'fail', t0, 'Нет совпадения');
        return null;
      }

      let rawJsUpstream = jsHit.audioUrl;
      if (rawJsUpstream.startsWith('/api/audio-proxy?url=')) {
        try {
          rawJsUpstream = decodeURIComponent(rawJsUpstream.replace('/api/audio-proxy?url=', ''));
        } catch {
          rawJsUpstream = jsHit.audioUrl;
        }
      }

      const reg = registerProxyStream({
        upstreamUrl: rawJsUpstream,
        mimeType: 'audio/mp4',
        boundedRange: false,
        durationSec: jsHit.duration,
        client: 'JIOSAAVN',
        bitrateKbps: 320,
        codec: 'AAC',
      });
      if (reg) {
        bindStreamTrackMetadata(reg.streamId, {
          artist,
          title,
          durationSec: jsHit.duration,
          source: 'jiosaavn',
          bitrateKbps: 320,
          codec: 'AAC',
        });
      }

      recordDiag('jiosaavn', 'ok', t0);
      return {
        resolvedSource: 'jiosaavn',
        audioUrl: reg ? `/api/audio/proxy-stream/${reg.streamId}` : jsHit.audioUrl,
        duration: jsHit.duration,
        coverUrl: jsHit.coverUrl,
        jiosaavnId: jsHit.jiosaavnId,
        bitrateKbps: 320,
        codec: 'AAC',
      };
    };

    // 6) Audius Open Full MP3 originals (>= 85 score only)
    const shouldTryAudius =
      !excluded.has('audius') && (preferredSource === 'auto' || preferredSource === 'audius');

    const runAudiusBranch = async (
      branchSignal: AbortSignal
    ): Promise<UnifiedPlaybackResolution | null> => {
      if (!shouldTryAudius) return null;
      const t0 = Date.now();
      const audiusHit = await findBestAudiusMatch(artist, title, preferredDuration, branchSignal);
      if (!audiusHit) {
        recordDiag('audius', branchSignal.aborted ? 'skip' : 'fail', t0, 'Нет оригинала');
        return null;
      }
      recordDiag('audius', 'ok', t0);
      return {
        resolvedSource: 'audius',
        audioUrl: audiusHit.audioUrl,
        duration: audiusHit.duration,
        coverUrl: audiusHit.coverUrl || undefined,
        audiusId: audiusHit.audiusId,
        bitrateKbps: 320,
        codec: 'MP3',
      };
    };

    let winner: UnifiedPlaybackResolution | null = null;

    if (preferredSource !== 'auto') {
      const explicitMap: Record<string, () => Promise<UnifiedPlaybackResolution | null>> = {
        hifi: () => withAbortableTimeout(runHiFiBranch, 6500, raceCtrl.signal),
        yandex: () => withAbortableTimeout(runYandexBranch, 5500, raceCtrl.signal),
        youtube: () => withAbortableTimeout(runYoutubeBranch, 9500, raceCtrl.signal),
        soundcloud: () => withAbortableTimeout(runSoundCloudBranch, 6500, raceCtrl.signal),
        jiosaavn: () => withAbortableTimeout(runJioSaavnBranch, 4500, raceCtrl.signal),
        audius: () => withAbortableTimeout(runAudiusBranch, 4500, raceCtrl.signal),
      };
      if (explicitMap[preferredSource]) {
        winner = await explicitMap[preferredSource]();
      }
    } else {
      // Tiered concurrent race: launch all eligible providers in parallel, prefer highest-quality official tiers,
      // cancel slower losing branches via AbortController as soon as winner is locked.
      const hifiPromise = shouldTryHifi
        ? withAbortableTimeout(runHiFiBranch, 2400, raceCtrl.signal)
        : Promise.resolve(null);
      const yandexPromise = shouldTryYandex
        ? withAbortableTimeout(runYandexBranch, 2800, raceCtrl.signal)
        : Promise.resolve(null);
      const ytPromise = shouldTryYoutube
        ? withAbortableTimeout(runYoutubeBranch, 4200, raceCtrl.signal)
        : Promise.resolve(null);
      const jsPromise = shouldTryJioSaavn
        ? withAbortableTimeout(runJioSaavnBranch, 3000, raceCtrl.signal)
        : Promise.resolve(null);
      const scPromise = shouldTrySoundCloud
        ? withAbortableTimeout(runSoundCloudBranch, 4500, raceCtrl.signal)
        : Promise.resolve(null);
      const audPromise = shouldTryAudius
        ? withAbortableTimeout(runAudiusBranch, 2800, raceCtrl.signal)
        : Promise.resolve(null);

      // Priority 1 sub-race: Official high-quality sources (HiFi lossless / Yandex / YouTube) get a tight head start
      const primaryResults = {
        hifi: null as UnifiedPlaybackResolution | null,
        yandex: null as UnifiedPlaybackResolution | null,
        youtube: null as UnifiedPlaybackResolution | null,
        jiosaavn: null as UnifiedPlaybackResolution | null,
        soundcloud: null as UnifiedPlaybackResolution | null,
        audius: null as UnifiedPlaybackResolution | null,
      };
      const branchSettled = {
        hifi: !shouldTryHifi,
        yandex: !shouldTryYandex,
        youtube: !shouldTryYoutube,
      };

      let resolvedCount = 0;
      const totalBranches = 6;

      winner = await new Promise<UnifiedPlaybackResolution | null>((resolve) => {
        let settled = false;
        let graceTimer: ReturnType<typeof setTimeout> | undefined;

        const finishWith = (res: UnifiedPlaybackResolution | null) => {
          if (settled) return;
          settled = true;
          if (graceTimer) clearTimeout(graceTimer);
          raceCtrl.abort();
          resolve(res);
        };

        const pickBestAvailable = (): UnifiedPlaybackResolution | null =>
          primaryResults.hifi ||
          primaryResults.yandex ||
          primaryResults.youtube ||
          primaryResults.jiosaavn ||
          primaryResults.soundcloud ||
          primaryResults.audius;

        const onBranchSettled = (
          key: keyof typeof primaryResults,
          val: UnifiedPlaybackResolution | null
        ) => {
          resolvedCount += 1;
          if (key === 'hifi' || key === 'yandex' || key === 'youtube') {
            branchSettled[key] = true;
          }
          if (val) primaryResults[key] = val;
          if (settled) return;

          // Immediate win if lossless HiFi returns!
          if (key === 'hifi' && val) {
            finishWith(val);
            return;
          }
          if (key === 'yandex' && val && primaryResults.hifi === null) {
            if (branchSettled.hifi) {
              finishWith(val);
              return;
            }
            setTimeout(() => {
              finishWith(primaryResults.hifi || val);
            }, 300);
            return;
          }

          if (resolvedCount >= totalBranches) {
            finishWith(pickBestAvailable());
            return;
          }

          if (key === 'youtube' && val) {
            if (branchSettled.hifi && branchSettled.yandex) {
              finishWith(val);
              return;
            }
            setTimeout(() => {
              finishWith(primaryResults.hifi || primaryResults.yandex || val);
            }, 350);
            return;
          }

          // If all higher-priority official branches settled null while a fast fallback is waiting, resolve at 0ms!
          if (
            (primaryResults.jiosaavn || primaryResults.soundcloud) &&
            shouldResolveFallbackImmediately(branchSettled)
          ) {
            finishWith(pickBestAvailable());
            return;
          }

          // If SoundCloud/JioSaavn arrives fast while higher branches are still running, wait max 450ms
          if ((key === 'jiosaavn' || key === 'soundcloud') && val && !graceTimer) {
            graceTimer = setTimeout(() => {
              finishWith(pickBestAvailable());
            }, 450);
          }
        };

        void hifiPromise.then((v) => onBranchSettled('hifi', v));
        void yandexPromise.then((v) => onBranchSettled('yandex', v));
        void ytPromise.then((v) => onBranchSettled('youtube', v));
        void jsPromise.then((v) => onBranchSettled('jiosaavn', v));
        void scPromise.then((v) => onBranchSettled('soundcloud', v));
        void audPromise.then((v) => onBranchSettled('audius', v));
      });
    }

    if (winner) {
      const finalWinner: UnifiedPlaybackResolution = {
        ...winner,
        resolvedLatencyMs: Date.now() - startedAt,
        providerDiagnostics,
        fallbackReason:
          winner.resolvedSource === 'youtube' || winner.resolvedSource === 'hifi' || winner.resolvedSource === 'yandex'
            ? undefined
            : youtubeFailureReason || undefined,
      };
      if (memoKey && excluded.size === 0 && preferredSource === 'auto') {
        if (resolvedTrackMemo.size >= RESOLVED_TRACK_MEMO_MAX) {
          const oldest = resolvedTrackMemo.keys().next().value;
          if (oldest) resolvedTrackMemo.delete(oldest);
        }
        resolvedTrackMemo.set(memoKey, { res: finalWinner, cachedAt: Date.now() });
      }
      return finalWinner;
    }

    // Priority 3: Optional Deezer/iTunes 30s preview fallback (only if allowed)
    const allowPreview =
      preferredSource === 'preview' || (preferredSource === 'auto' && enablePreviewFallback);

    if (allowPreview && !excluded.has('preview') && !signal?.aborted) {
      const t0 = Date.now();
      if (previewUrl && isSafeExternalAudioUrl(previewUrl) && !previewUrl.toLowerCase().includes('.m4v')) {
        recordDiag('preview', 'ok', t0, 'Deezer/iTunes 30с превью');
        return {
          resolvedSource: 'preview',
          audioUrl: previewUrl,
          duration: 30,
          codec: 'MP3 30s',
          bitrateKbps: 128,
          resolvedLatencyMs: Date.now() - startedAt,
          providerDiagnostics,
          fallbackReason: youtubeFailureReason || undefined,
        };
      }

      const foundPreview = await findBestPreviewMatch(artist, title, signal);
      if (foundPreview) {
        recordDiag('preview', 'ok', t0, 'Динамическое 30с превью');
        return {
          resolvedSource: 'preview',
          audioUrl: foundPreview.previewUrl,
          duration: 30,
          coverUrl: foundPreview.coverUrl,
          codec: 'MP3 30s',
          bitrateKbps: 128,
          resolvedLatencyMs: Date.now() - startedAt,
          providerDiagnostics,
          fallbackReason: youtubeFailureReason || undefined,
        };
      }
      recordDiag('preview', 'fail', t0, 'Превью недоступно');
    }

    return {
      resolvedSource: 'none',
      audioUrl: '',
      duration: 0,
      resolvedLatencyMs: Date.now() - startedAt,
      providerDiagnostics,
      fallbackReason: youtubeFailureReason || undefined,
      error: `Не удалось найти полный аудиопоток для «${title}»`,
    };
  } finally {
    signal?.removeEventListener('abort', onCallerAbort);
  }
}

function isTrackAlreadyFullReady(t: Track): boolean {
  return isTrackReadyForInstantPlayback(t);
}

export async function prebuildFullWaveTracks(
  tracks: Track[],
  targetFullCount = 6,
  options?: { preserveOrder?: boolean; targetArtist?: string; cacheOnly?: boolean }
): Promise<Track[]> {
  if (tracks.length === 0) return [];

  const diag = getYtDlpDiagnostics();
  const youtubeUnavailable = !diag.ytdlpInstalled && isYouTubeBotBlocked();

  const upgraded: Track[] = tracks.map((t) => {
    const cached = getCachedAudioEntry(t.artist, t.title);
    if (cached && cached.durationSec > 45) {
      return {
        ...t,
        resolvedSource: 'cache',
        audioUrl: `/api/audio/stream/${cached.key}`,
        duration: cached.durationSec,
        cacheTrackKey: cached.key,
        youtubeVideoId: cached.videoId || t.youtubeVideoId,
        youtubeTitle: cached.ytTitle || t.youtubeTitle,
      };
    }
    return t;
  });

  const existingFullCount = upgraded.filter(isTrackAlreadyFullReady).length;
  const desiredReady = Math.min(Math.max(1, targetFullCount), 6);

  if (!options?.cacheOnly && existingFullCount < desiredReady && (youtubeUnavailable || !diag.ytdlpInstalled)) {
    const targetKey = options?.targetArtist ? extractPrimaryArtist(options.targetArtist) : '';
    const unresolvedIndices: number[] = [];
    const maxPrebuild = Math.min(4, Math.max(2, desiredReady - existingFullCount));

    if (targetKey) {
      for (let i = 0; i < upgraded.length && unresolvedIndices.length < maxPrebuild; i += 1) {
        if (!isTrackAlreadyFullReady(upgraded[i]) && extractPrimaryArtist(upgraded[i].artist) === targetKey) {
          unresolvedIndices.push(i);
        }
      }
    }
    for (let i = 0; i < upgraded.length && unresolvedIndices.length < maxPrebuild; i += 1) {
      if (!isTrackAlreadyFullReady(upgraded[i]) && !unresolvedIndices.includes(i)) {
        unresolvedIndices.push(i);
      }
    }

    if (unresolvedIndices.length > 0) {
      const skipJioSaavn = isRussianTasteDominant(upgraded.slice(0, 8));
      await withProviderTimeout(
        Promise.all(
          unresolvedIndices.map(async (idx) => {
            const item = upgraded[idx];
            const cleanItem = stripGenericArtistPlaceholder(item.artist, item.title);
            const qArtist = cleanItem.artist || item.artist;
            const qTitle = cleanItem.title || item.title;
            const [jsHit, scHit] = await Promise.all([
              skipJioSaavn
                ? Promise.resolve(null)
                : withProviderTimeout(findBestJioSaavnMatch(qArtist, qTitle, item.duration), 1200),
              withProviderTimeout(findBestSoundCloudMatch(qArtist, qTitle, item.duration), 1300),
            ]);
            const chosen =
              jsHit
                ? {
                    resolvedSource: 'jiosaavn' as const,
                    audioUrl: jsHit.audioUrl,
                    duration: jsHit.duration > 50 ? jsHit.duration : item.duration,
                    jiosaavnId: jsHit.jiosaavnId,
                    coverUrl: item.coverUrl || jsHit.coverUrl || '',
                  }
                : scHit && scHit.duration > 45
                ? {
                    resolvedSource: 'soundcloud' as const,
                    audioUrl: scHit.audioUrl,
                    duration: scHit.duration,
                    soundcloudId: scHit.soundcloudId,
                    cacheTrackKey: scHit.cacheTrackKey,
                    coverUrl: item.coverUrl || scHit.coverUrl || '',
                  }
                : null;

            if (chosen) {
              upgraded[idx] = { ...item, ...chosen };
            }
          })
        ),
        1400
      );
    }
  }

  if (options?.preserveOrder) {
    return prioritizeReadyWaveTracks(upgraded.slice(0, 35), options?.targetArtist);
  }

  const targetKey = options?.targetArtist ? extractPrimaryArtist(options.targetArtist) : '';
  if (targetKey) {
    const targetTracks = upgraded.filter((t) => extractPrimaryArtist(t.artist) === targetKey);
    const otherTracks = upgraded.filter((t) => extractPrimaryArtist(t.artist) !== targetKey);
    const fullTarget = targetTracks.filter(isTrackAlreadyFullReady);
    const restTarget = targetTracks.filter((t) => !isTrackAlreadyFullReady(t));
    const head = [...fullTarget, ...restTarget].slice(0, 2);
    const tailTarget = [...fullTarget, ...restTarget].slice(2);
    const fullOthers = otherTracks.filter(isTrackAlreadyFullReady);
    const restOthers = otherTracks.filter((t) => !isTrackAlreadyFullReady(t));
    return prioritizeReadyWaveTracks(
      [...head, ...fullOthers, ...tailTarget, ...restOthers].slice(0, 35),
      options?.targetArtist
    );
  }

  const fullTracks = upgraded.filter(isTrackAlreadyFullReady);
  const restTracks = upgraded.filter((t) => !isTrackAlreadyFullReady(t));
  return [...fullTracks, ...restTracks].slice(0, 35);
}

export async function prefetchAudioHead(params: {
  artist: string;
  title: string;
  previewUrl?: string;
  duration?: number;
  allowYoutube?: boolean;
  youtubeVideoId?: string;
  isrc?: string;
  keepTrackKeys?: string[];
}): Promise<{ warmed: boolean; resolvedSource: string }> {
  return scheduleLookaheadPrefetch(
    params,
    async (item, signal) => {
      const existingCached = getCachedAudioEntry(item.artist, item.title);
      if (existingCached) {
        return { warmed: true, resolvedSource: 'cache' };
      }

      const resolved = await resolveUnifiedPlaybackTrack({
        artist: item.artist,
        title: item.title,
        previewUrl: item.previewUrl || '',
        preferredDuration: typeof item.duration === 'number' ? item.duration : 180,
        allowYoutube: item.allowYoutube !== false,
        youtubeVideoId: item.youtubeVideoId,
        isrc: item.isrc,
        preferredSource: 'auto',
        enablePreviewFallback: false,
        signal,
      });

      if (resolved.resolvedSource === 'cache' || resolved.resolvedSource === 'local') {
        return { warmed: true, resolvedSource: resolved.resolvedSource };
      }

      if (resolved.audioUrl.startsWith('/api/audio/proxy-stream/') && !signal.aborted) {
        const streamId = resolved.audioUrl.replace('/api/audio/proxy-stream/', '').trim();
        const entry = getRegisteredProxyStream(streamId);
        if (entry) {
          const meta = streamTrackMetaMap.get(streamId);
          const cacheKey = buildStreamCacheKey(entry.upstreamUrl, meta, entry);
          const warmed = await prefetchUpstreamHeadToRam(
            {
              cacheKey,
              upstreamUrl: entry.upstreamUrl,
              mimeType: entry.mimeType || 'audio/mp4',
              userAgent: entry.userAgent,
              referer: entry.referer,
              origin: entry.origin,
              boundedRange: entry.boundedRange,
            },
            512 * 1024,
            signal
          );
          if (warmed) {
            return { warmed: true, resolvedSource: resolved.resolvedSource };
          }
        }
      }

      if (resolved.audioUrl.startsWith('/api/soundcloud/stream/') && !signal.aborted) {
        const scId = resolved.audioUrl.replace('/api/soundcloud/stream/', '').split('?')[0].trim();
        if (/^\d{1,20}$/.test(scId)) {
          const warmed = await warmSoundCloudTrackCacheById(scId);
          if (warmed) {
            return { warmed: true, resolvedSource: resolved.resolvedSource };
          }
        }
      }

      return { warmed: resolved.resolvedSource !== 'none', resolvedSource: resolved.resolvedSource };
    },
    { keepTrackKeys: params.keepTrackKeys }
  );
}

export async function clearAllAudioCache(): Promise<{ cleared: number }> {
  resolvedTrackMemo.clear();
  clearRamHeadBuffers();
  return clearDiskAudioCache();
}

export {
  clearDiskAudioCache,
  detectBinaries,
  getSoundCloudRelatedTracks,
  getYtDlpDiagnostics,
  isYouTubeBotBlocked,
  probeConfiguredInstances,
  resolveSoundCloudTrackStreamById,
  searchJioSaavnTracks,
  searchJioSaavnTracksByArtist,
  searchSoundCloudTracks,
  searchSoundCloudTracksByArtist,
  streamCachedAudioFile,
  streamLiveSoundCloudHlsWithTee,
  updateYtDlpBinary,
};
