import { execFile } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { promisify } from 'node:util';
import type { Track } from '../types/music';
import { extractPaletteFromTrack } from '../utils/coverArt';
import {
  cleanSoundCloudArtist,
  cleanSoundCloudTitle,
  extractPrimaryArtist,
  hasNonStudioStopWords,
  isGenericStockTrack,
  scoreSoundCloudCandidate,
  transliterateToLatin,
} from '../utils/playbackMath';
import { verifyAudioChunkReachable } from './innertubeService';
import {
  downloadUrlToCacheViaYtDlp,
  getAudioCacheDir,
  getCachedAudioEntry,
  getYtDlpDiagnostics,
  makeTrackHash,
  registerExternalAudioCacheFile,
} from './ytdlpService';

const execFileAsync = promisify(execFile);

const CLIENT_ID_TTL_MS = 6 * 60 * 60 * 1000;
const TRACK_META_TTL_MS = 60 * 60 * 1000;
const SC_BUNDLE_REGEX = /https:\/\/a-v2\.sndcdn\.com\/assets\/[^"'\s]+\.js/g;
const CLIENT_ID_REGEX = /client_id\s*:\s*"([a-zA-Z0-9]{20,40})"/;
const MIN_VALID_AUDIO_BYTES = 10 * 1024;
const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

let cachedClientId: { id: string; fetchedAt: number } | null = null;
let inflightClientIdPromise: Promise<string | null> | null = null;

interface SoundCloudTranscoding {
  url?: string;
  preset?: string;
  duration?: number;
  snipped?: boolean;
  format?: {
    protocol?: string;
    mime_type?: string;
  };
}

interface SoundCloudTrackRaw {
  id?: number;
  title?: string;
  permalink_url?: string;
  duration?: number; // milliseconds
  full_duration?: number; // milliseconds
  policy?: string;
  streamable?: boolean;
  artwork_url?: string;
  user?: {
    username?: string;
    full_name?: string;
    avatar_url?: string;
  };
  media?: {
    transcodings?: SoundCloudTranscoding[];
  };
}

export interface SoundCloudMatch {
  soundcloudId: string;
  title: string;
  artist: string;
  duration: number;
  coverUrl?: string;
  audioUrl: string;
  cacheTrackKey?: string;
}

export type SoundCloudResolvedStream =
  | { kind: 'cache'; trackKey: string }
  | { kind: 'proxy'; url: string };

const scTrackMetaCache = new Map<
  string,
  { item: SoundCloudTrackRaw; artist: string; title: string; durSec: number; fetchedAt: number }
>();

const scResolvedStreamCache = new Map<
  string,
  { resolved: SoundCloudResolvedStream; fetchedAt: number }
>();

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

export function isSafeSoundCloudMediaUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    if (isPrivateOrLoopbackHost(parsed.hostname)) return false;
    return true;
  } catch {
    return false;
  }
}

async function fetchSoundCloudClientId(forceRefresh = false): Promise<string | null> {
  if (!forceRefresh && cachedClientId && Date.now() - cachedClientId.fetchedAt < CLIENT_ID_TTL_MS) {
    return cachedClientId.id;
  }
  if (inflightClientIdPromise) {
    return inflightClientIdPromise;
  }

  inflightClientIdPromise = (async () => {
    try {
      const homeRes = await fetch('https://soundcloud.com', {
        headers: { 'User-Agent': BROWSER_UA },
        signal: AbortSignal.timeout(5000),
      });
      if (!homeRes.ok) return null;
      const html = await homeRes.text();
      const scriptUrls = Array.from(new Set(html.match(SC_BUNDLE_REGEX) || [])).slice(-5).reverse();

      for (const scriptUrl of scriptUrls) {
        try {
          const jsRes = await fetch(scriptUrl, {
            signal: AbortSignal.timeout(4500),
          });
          if (!jsRes.ok) continue;
          const jsText = await jsRes.text();
          const match = jsText.match(CLIENT_ID_REGEX);
          if (match?.[1]) {
            cachedClientId = { id: match[1], fetchedAt: Date.now() };
            return match[1];
          }
        } catch {
          // try next asset bundle
        }
      }
      return null;
    } catch {
      return null;
    } finally {
      inflightClientIdPromise = null;
    }
  })();

  return inflightClientIdPromise;
}

function extractTranscodings(item: SoundCloudTrackRaw): {
  progressive?: SoundCloudTranscoding;
  hlsOptions: SoundCloudTranscoding[];
} {
  const transcodings = (item.media?.transcodings || []).filter(
    (tr) => !tr.snipped && tr.url && tr.url.startsWith('https://api-v2.soundcloud.com/')
  );

  const progressive =
    transcodings.find(
      (tr) => tr.format?.protocol === 'progressive' && tr.format?.mime_type === 'audio/mpeg'
    ) || transcodings.find((tr) => tr.format?.protocol === 'progressive');

  // Rank HLS transcodings: prefer aac_160k (audio/mp4) or audio/mpeg, avoid audio/mpegurl (abr_sq)
  const hlsOptions = transcodings
    .filter((tr) => tr.format?.protocol === 'hls' && tr.format?.mime_type !== 'audio/mpegurl')
    .sort((a, b) => {
      const rank = (tr: SoundCloudTranscoding) => {
        if (tr.preset === 'aac_160k') return 4;
        if (tr.format?.mime_type?.includes('audio/mp4')) return 3;
        if (tr.format?.mime_type === 'audio/mpeg') return 2;
        return 1;
      };
      return rank(b) - rank(a);
    });

  return { progressive, hlsOptions };
}

function parseArtistAndTitle(item: SoundCloudTrackRaw): { artist: string; title: string } {
  const rawTitle = (item.title || 'Без названия').trim();
  const uploader = (item.user?.username || item.user?.full_name || 'SoundCloud').trim();
  const dashSplit = rawTitle.split(/\s+[-–—]\s+/);
  if (dashSplit.length >= 2 && dashSplit[0].trim().length >= 2 && dashSplit.slice(1).join(' - ').trim().length >= 1) {
    return {
      artist: dashSplit[0].trim(),
      title: dashSplit.slice(1).join(' - ').trim(),
    };
  }
  return {
    artist: uploader,
    title: rawTitle,
  };
}

async function cacheSoundCloudHlsViaFfmpeg(params: {
  artist: string;
  title: string;
  m3u8Url: string;
  sourceMime?: string;
  durationSec: number;
  displayTitle: string;
}): Promise<{ key: string; durationSec: number } | null> {
  const diag = getYtDlpDiagnostics();
  if (!diag.ffmpegInstalled) return null;
  if (!isSafeSoundCloudMediaUrl(params.m3u8Url)) return null;

  const mimeLower = (params.sourceMime || '').toLowerCase();
  const isMpeg = mimeLower.includes('mpeg');
  const isAacMp4 = !isMpeg && (mimeLower.includes('mp4') || mimeLower.includes('aac'));
  const ext = isAacMp4 ? 'm4a' : 'mp3';
  const outMime = isAacMp4 ? 'audio/mp4' : 'audio/mpeg';
  const key = makeTrackHash(params.artist, params.title);
  const fileName = `${key}.${ext}`;
  const cacheDir = getAudioCacheDir();
  const outPath = path.resolve(cacheDir, fileName);
  if (!outPath.startsWith(cacheDir + path.sep)) return null;

  const primaryFfmpegArgs = isAacMp4
    ? ['-y', '-loglevel', 'error', '-i', params.m3u8Url, '-vn', '-c:a', 'copy', '-movflags', '+faststart', outPath]
    : ['-y', '-loglevel', 'error', '-i', params.m3u8Url, '-vn', '-f', 'mp3', '-c:a', 'copy', outPath];

  try {
    await fsp.mkdir(cacheDir, { recursive: true });
    let converted = false;
    try {
      await execFileAsync('ffmpeg', primaryFfmpegArgs, {
        timeout: 30000,
        windowsHide: true,
      });
      converted = fs.existsSync(outPath) && (await fsp.stat(outPath)).size > MIN_VALID_AUDIO_BYTES;
    } catch {
      converted = false;
    }

    if (!converted && !isAacMp4) {
      await fsp.unlink(outPath).catch(() => undefined);
      await execFileAsync(
        'ffmpeg',
        ['-y', '-loglevel', 'error', '-i', params.m3u8Url, '-vn', '-f', 'mp3', '-c:a', 'libmp3lame', '-b:a', '192k', outPath],
        {
          timeout: 30000,
          windowsHide: true,
        }
      );
    }

    if (!fs.existsSync(outPath)) return null;
    const stat = await fsp.stat(outPath);
    if (stat.size <= MIN_VALID_AUDIO_BYTES) {
      await fsp.unlink(outPath).catch(() => undefined);
      return null;
    }

    const entry = await registerExternalAudioCacheFile({
      artist: params.artist,
      title: params.title,
      fileName,
      ytTitle: params.displayTitle,
      mimeType: outMime,
      sizeBytes: stat.size,
      durationSec: params.durationSec,
    });
    if (!entry) return null;
    return { key: entry.key, durationSec: entry.durationSec };
  } catch {
    await fsp.unlink(outPath).catch(() => undefined);
    return null;
  }
}

async function searchSoundCloudRaw(
  query: string,
  limit = 25
): Promise<{ clientId: string; items: SoundCloudTrackRaw[] } | null> {
  const cleanQuery = query.replace(/\s+/g, ' ').trim();
  if (!cleanQuery) return null;

  let clientId = await fetchSoundCloudClientId(false);
  if (!clientId) return null;

  const runSearch = async (cid: string): Promise<{ status: number; items: SoundCloudTrackRaw[] }> => {
    const url = `https://api-v2.soundcloud.com/search/tracks?q=${encodeURIComponent(
      cleanQuery
    )}&client_id=${encodeURIComponent(cid)}&limit=${limit}&offset=0`;
    const res = await fetch(url, {
      headers: {
        'User-Agent': BROWSER_UA,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return { status: res.status, items: [] };
    const json = (await res.json()) as { collection?: SoundCloudTrackRaw[] };
    return { status: res.status, items: json.collection || [] };
  };

  let res = await runSearch(clientId).catch(() => ({
    status: 0,
    items: [] as SoundCloudTrackRaw[],
  }));

  if (res.status === 401 || res.status === 403) {
    cachedClientId = null;
    clientId = await fetchSoundCloudClientId(true);
    if (!clientId) return null;
    res = await runSearch(clientId).catch(() => ({
      status: 0,
      items: [] as SoundCloudTrackRaw[],
    }));
  }

  return { clientId, items: res.items };
}

async function fetchSoundCloudRelatedRaw(
  trackId: string,
  limit = 20
): Promise<{ clientId: string; items: SoundCloudTrackRaw[] } | null> {
  if (!/^\d{1,20}$/.test(trackId)) return null;
  let clientId = await fetchSoundCloudClientId(false);
  if (!clientId) return null;

  const runRelated = async (cid: string): Promise<{ status: number; items: SoundCloudTrackRaw[] }> => {
    const url = `https://api-v2.soundcloud.com/tracks/${encodeURIComponent(
      trackId
    )}/related?client_id=${encodeURIComponent(cid)}&limit=${Math.min(30, Math.max(5, limit))}`;
    const res = await fetch(url, {
      headers: {
        'User-Agent': BROWSER_UA,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return { status: res.status, items: [] };
    const json = (await res.json()) as { collection?: SoundCloudTrackRaw[] };
    return { status: res.status, items: json.collection || [] };
  };

  let res = await runRelated(clientId).catch(() => ({
    status: 0,
    items: [] as SoundCloudTrackRaw[],
  }));

  if (res.status === 401 || res.status === 403) {
    cachedClientId = null;
    clientId = await fetchSoundCloudClientId(true);
    if (!clientId) return null;
    res = await runRelated(clientId).catch(() => ({
      status: 0,
      items: [] as SoundCloudTrackRaw[],
    }));
  }

  return { clientId, items: res.items };
}

async function resolveStreamFromRawItem(params: {
  item: SoundCloudTrackRaw;
  artist: string;
  title: string;
  durSec: number;
  clientId: string;
}): Promise<SoundCloudResolvedStream | null> {
  const { item, artist, title, durSec, clientId } = params;
  const diag = getYtDlpDiagnostics();
  const { progressive, hlsOptions } = extractTranscodings(item);

  // 1) Try direct progressive MP3 stream first (zero disk write, Range 206 via proxy)
  if (progressive?.url) {
    try {
      const resolveUrl = `${progressive.url}${
        progressive.url.includes('?') ? '&' : '?'
      }client_id=${encodeURIComponent(clientId)}`;
      const res = await fetch(resolveUrl, {
        headers: { 'User-Agent': BROWSER_UA },
        signal: AbortSignal.timeout(4500),
      });
      if (res.ok) {
        const data = (await res.json()) as { url?: string };
        if (data.url && isSafeSoundCloudMediaUrl(data.url)) {
          const check = await verifyAudioChunkReachable(data.url);
          if (check.ok) {
            return { kind: 'proxy', url: data.url };
          }
        }
      }
    } catch {
      // continue to HLS fallback
    }
  }

  // 2) Try HLS (.m3u8) transcodings -> ffmpeg disk cache OR yt-dlp permalink download
  if (hlsOptions.length > 0 && (diag.ffmpegInstalled || diag.ytdlpInstalled)) {
    for (const hls of hlsOptions) {
      if (!hls.url) continue;
      try {
        const resolveUrl = `${hls.url}${
          hls.url.includes('?') ? '&' : '?'
        }client_id=${encodeURIComponent(clientId)}`;
        const res = await fetch(resolveUrl, {
          headers: { 'User-Agent': BROWSER_UA },
          signal: AbortSignal.timeout(4500),
        });
        if (!res.ok) continue;
        const data = (await res.json()) as { url?: string };
        if (!data.url || !isSafeSoundCloudMediaUrl(data.url)) continue;

        const ffmpegCached = await cacheSoundCloudHlsViaFfmpeg({
          artist,
          title,
          m3u8Url: data.url,
          sourceMime: hls.format?.mime_type,
          durationSec: durSec,
          displayTitle: item.title || `${artist} — ${title}`,
        });
        if (ffmpegCached) {
          return { kind: 'cache', trackKey: ffmpegCached.key };
        }
      } catch {
        // try next HLS option
      }
    }

    if (diag.ytdlpInstalled && item.permalink_url) {
      const cachedViaYtDlp = await downloadUrlToCacheViaYtDlp({
        artist,
        title,
        sourceUrl: item.permalink_url,
        durationSec: durSec,
        displayTitle: item.title || `${artist} — ${title}`,
      });
      if (cachedViaYtDlp) {
        return { kind: 'cache', trackKey: cachedViaYtDlp.key };
      }
    }
  }

  return null;
}

function normalizeRawSoundCloudItem(
  item: SoundCloudTrackRaw,
  hasFfmpegOrYtDlp: boolean,
  overrideArtist?: string
): Track | null {
  if (!item.id || !item.title || item.streamable === false) return null;
  if (item.policy === 'SNIP' || item.policy === 'BLOCK') return null;

  const durSec = Math.round((item.duration || 0) / 1000);
  if (durSec <= 45 || durSec > 720) return null;

  const { progressive, hlsOptions } = extractTranscodings(item);
  const hasPlayableHls = hlsOptions.length > 0 && hasFfmpegOrYtDlp;
  if (!progressive && !hasPlayableHls) return null;

  const parsed = parseArtistAndTitle(item);
  const finalArtist = overrideArtist || parsed.artist;
  const candidateTrack = {
    artist: finalArtist,
    title: parsed.title,
    duration: durSec,
  };
  if (isGenericStockTrack(candidateTrack)) return null;

  const idStr = String(item.id);
  const rawArt = item.artwork_url || item.user?.avatar_url || '';
  const coverUrl = rawArt ? rawArt.replace('-large', '-t500x500') : '';

  scTrackMetaCache.set(idStr, {
    item,
    artist: finalArtist,
    title: parsed.title,
    durSec,
    fetchedAt: Date.now(),
  });

  return {
    id: `sc-${idStr}`,
    title: parsed.title,
    artist: finalArtist,
    duration: durSec,
    coverUrl,
    audioUrl: `/api/soundcloud/stream/${idStr}`,
    source: 'soundcloud',
    resolvedSource: 'soundcloud',
    soundcloudId: idStr,
    palette: extractPaletteFromTrack(parsed.title, finalArtist),
  };
}

export async function searchSoundCloudTracks(query: string, limit = 12): Promise<Track[]> {
  const searchRes = await searchSoundCloudRaw(query, 25);
  if (!searchRes) return [];

  const diag = getYtDlpDiagnostics();
  const hasHlsTool = diag.ffmpegInstalled || diag.ytdlpInstalled;
  const tracks: Track[] = [];

  for (const item of searchRes.items) {
    if (!item.title || hasNonStudioStopWords(item.title, query)) continue;
    const normalized = normalizeRawSoundCloudItem(item, hasHlsTool);
    if (!normalized) continue;
    tracks.push(normalized);
    if (tracks.length >= limit) break;
  }

  return tracks;
}

function itemMatchesArtistText(item: SoundCloudTrackRaw, cleanArtist: string): boolean {
  const artistLower = cleanArtist.toLowerCase();
  const artistLat = transliterateToLatin(artistLower);
  const uploader = (item.user?.username || item.user?.full_name || '').toLowerCase();
  const titleLower = (item.title || '').toLowerCase();
  const parsed = parseArtistAndTitle(item);
  const parsedArtistLower = parsed.artist.toLowerCase();
  const normTarget = extractPrimaryArtist(cleanArtist);

  return (
    titleLower.includes(artistLower) ||
    transliterateToLatin(titleLower).includes(artistLat) ||
    parsedArtistLower.includes(artistLower) ||
    transliterateToLatin(parsedArtistLower).includes(artistLat) ||
    uploader.includes(artistLower) ||
    transliterateToLatin(uploader).includes(artistLat) ||
    (normTarget.length >= 2 && extractPrimaryArtist(parsed.artist) === normTarget)
  );
}

export async function searchSoundCloudTracksByArtist(
  artistName: string,
  limit = 12
): Promise<Track[]> {
  const cleanArtist = cleanSoundCloudArtist(artistName);
  if (!cleanArtist) return [];

  const artistLower = cleanArtist.toLowerCase();
  const artistLat = transliterateToLatin(artistLower);
  const queries = Array.from(
    new Set([cleanArtist, artistLat !== artistLower ? artistLat : ''].filter(Boolean))
  );

  const diag = getYtDlpDiagnostics();
  const hasHlsTool = diag.ffmpegInstalled || diag.ytdlpInstalled;
  const tracks: Track[] = [];
  const seenIds = new Set<string>();

  for (const query of queries) {
    const searchRes = await searchSoundCloudRaw(query, 25);
    if (!searchRes) continue;

    for (const item of searchRes.items) {
      if (!item.id || !item.title || item.streamable === false) continue;
      if (item.policy === 'SNIP' || item.policy === 'BLOCK') continue;

      const idStr = String(item.id);
      if (seenIds.has(idStr)) continue;

      const durSec = Math.round((item.duration || 0) / 1000);
      if (durSec <= 50 || durSec > 720) continue;
      if (hasNonStudioStopWords(item.title, cleanArtist)) continue;
      if (!itemMatchesArtistText(item, cleanArtist)) continue;

      const parsed = parseArtistAndTitle(item);
      const parsedArtistLower = parsed.artist.toLowerCase();
      const normalizedArtist =
        parsedArtistLower.includes(artistLower) ||
        transliterateToLatin(parsedArtistLower).includes(artistLat)
          ? parsed.artist
          : cleanArtist;

      const normalized = normalizeRawSoundCloudItem(item, hasHlsTool, normalizedArtist);
      if (!normalized) continue;

      seenIds.add(idStr);
      tracks.push(normalized);

      if (tracks.length >= limit) return tracks;
    }
  }

  return tracks;
}

export async function getSoundCloudRelatedTracks(
  artist: string,
  title = '',
  limit = 20
): Promise<Track[]> {
  const cleanArtist = cleanSoundCloudArtist(artist);
  const cleanTitle = title ? cleanSoundCloudTitle(title) : '';
  if (!cleanArtist) return [];

  const query = cleanTitle ? `${cleanArtist} ${cleanTitle}` : cleanArtist;
  const seedSearch = await searchSoundCloudRaw(query, 25);
  if (!seedSearch || seedSearch.items.length === 0) return [];

  let bestSeedItem: SoundCloudTrackRaw | null = null;
  let bestSeedScore = 0;

  for (const item of seedSearch.items) {
    if (!item.id || !item.title || item.streamable === false) continue;
    if (item.policy === 'SNIP' || item.policy === 'BLOCK') continue;
    const durSec = Math.round((item.duration || 0) / 1000);
    if (durSec <= 50 || durSec > 720) continue;
    if (hasNonStudioStopWords(item.title, `${cleanArtist} ${cleanTitle}`)) continue;
    if (!itemMatchesArtistText(item, cleanArtist)) continue;

    if (cleanTitle) {
      const score = scoreSoundCloudCandidate({
        targetArtist: cleanArtist,
        targetTitle: cleanTitle,
        candidateTitle: item.title,
        candidateUploader: item.user?.username || item.user?.full_name || '',
        candidateDurationSec: durSec,
      });
      if (score >= 60 && score > bestSeedScore) {
        bestSeedScore = score;
        bestSeedItem = item;
      }
    } else {
      bestSeedItem = item;
      bestSeedScore = 80;
      break;
    }
  }

  // Fallback to artist-only SoundCloud search for seed track if title query had noisy results
  if (!bestSeedItem && cleanTitle) {
    const artistOnlySearch = await searchSoundCloudRaw(cleanArtist, 25);
    for (const item of artistOnlySearch?.items || []) {
      if (!item.id || !item.title || item.streamable === false) continue;
      if (item.policy === 'SNIP' || item.policy === 'BLOCK') continue;
      const durSec = Math.round((item.duration || 0) / 1000);
      if (durSec <= 50 || durSec > 720) continue;
      if (hasNonStudioStopWords(item.title, cleanArtist)) continue;
      if (!itemMatchesArtistText(item, cleanArtist)) continue;
      bestSeedItem = item;
      break;
    }
  }

  if (!bestSeedItem?.id) return [];

  const relRes = await fetchSoundCloudRelatedRaw(String(bestSeedItem.id), Math.min(25, limit + 6));
  if (!relRes || relRes.items.length === 0) return [];

  const diag = getYtDlpDiagnostics();
  const hasHlsTool = diag.ffmpegInstalled || diag.ytdlpInstalled;
  const out: Track[] = [];
  const seenIds = new Set<string>();

  for (const item of relRes.items) {
    if (!item.id || !item.title) continue;
    const idStr = String(item.id);
    if (seenIds.has(idStr) || idStr === String(bestSeedItem.id)) continue;
    if (hasNonStudioStopWords(item.title, '')) continue;

    const normalized = normalizeRawSoundCloudItem(item, hasHlsTool);
    if (!normalized) continue;

    seenIds.add(idStr);
    out.push(normalized);
    if (out.length >= limit) break;
  }

  return out;
}

export async function resolveSoundCloudTrackStreamById(
  id: string
): Promise<SoundCloudResolvedStream | null> {
  if (!/^\d{1,20}$/.test(id)) return null;

  const cachedStream = scResolvedStreamCache.get(id);
  if (cachedStream && Date.now() - cachedStream.fetchedAt < 25 * 60 * 1000) {
    return cachedStream.resolved;
  }

  let clientId = await fetchSoundCloudClientId(false);
  if (!clientId) return null;

  let meta = scTrackMetaCache.get(id);
  if (!meta || Date.now() - meta.fetchedAt > TRACK_META_TTL_MS) {
    const fetchTrackInfo = async (cid: string): Promise<{ status: number; item: SoundCloudTrackRaw | null }> => {
      const res = await fetch(
        `https://api-v2.soundcloud.com/tracks/${encodeURIComponent(id)}?client_id=${encodeURIComponent(cid)}`,
        {
          headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json' },
          signal: AbortSignal.timeout(5000),
        }
      );
      if (!res.ok) return { status: res.status, item: null };
      const item = (await res.json()) as SoundCloudTrackRaw;
      return { status: res.status, item };
    };

    let infoRes = await fetchTrackInfo(clientId).catch(() => ({ status: 0, item: null }));
    if (infoRes.status === 401 || infoRes.status === 403) {
      cachedClientId = null;
      clientId = await fetchSoundCloudClientId(true);
      if (!clientId) return null;
      infoRes = await fetchTrackInfo(clientId).catch(() => ({ status: 0, item: null }));
    }

    if (!infoRes.item || !infoRes.item.id || infoRes.item.streamable === false) {
      return null;
    }
    const durSec = Math.round((infoRes.item.duration || 0) / 1000);
    if (durSec <= 45) return null;

    const parsed = parseArtistAndTitle(infoRes.item);
    meta = {
      item: infoRes.item,
      artist: parsed.artist,
      title: parsed.title,
      durSec,
      fetchedAt: Date.now(),
    };
    scTrackMetaCache.set(id, meta);
  }

  const existingDisk = getCachedAudioEntry(meta.artist, meta.title);
  if (existingDisk) {
    const resolved: SoundCloudResolvedStream = { kind: 'cache', trackKey: existingDisk.key };
    scResolvedStreamCache.set(id, { resolved, fetchedAt: Date.now() });
    return resolved;
  }

  const resolved = await resolveStreamFromRawItem({
    item: meta.item,
    artist: meta.artist,
    title: meta.title,
    durSec: meta.durSec,
    clientId,
  });

  if (resolved) {
    scResolvedStreamCache.set(id, { resolved, fetchedAt: Date.now() });
  }
  return resolved;
}

export async function findBestSoundCloudMatch(
  artist: string,
  title: string,
  expectedDurationSec = 0
): Promise<SoundCloudMatch | null> {
  const existingCached = getCachedAudioEntry(artist, title);
  if (existingCached) {
    return {
      soundcloudId: existingCached.key,
      title: existingCached.title,
      artist: existingCached.artist,
      duration: existingCached.durationSec,
      audioUrl: `/api/audio/stream/${existingCached.key}`,
      cacheTrackKey: existingCached.key,
    };
  }

  const mainArtist = cleanSoundCloudArtist(artist) || artist;
  const cleanTitle = cleanSoundCloudTitle(title) || title;

  const spaceQuery = `${mainArtist} ${cleanTitle}`.replace(/\s+/g, ' ').trim();
  const reversedQuery = `${cleanTitle} ${mainArtist}`.replace(/\s+/g, ' ').trim();
  const translitQuery = `${transliterateToLatin(mainArtist)} ${transliterateToLatin(cleanTitle)}`
    .replace(/\s+/g, ' ')
    .trim();
  if (!spaceQuery) return null;

  const queries = Array.from(new Set([spaceQuery, reversedQuery, translitQuery].filter(Boolean)));
  const diag = getYtDlpDiagnostics();

  for (const query of queries) {
    const searchResult = await searchSoundCloudRaw(query, 25);
    if (!searchResult || searchResult.items.length === 0) continue;

    const scored: {
      item: SoundCloudTrackRaw;
      score: number;
      durSec: number;
    }[] = [];

    for (const item of searchResult.items) {
      if (!item.id || !item.title || item.streamable === false) continue;
      if (item.policy === 'SNIP' || item.policy === 'BLOCK') continue;

      const durSec = Math.round((item.duration || 0) / 1000);
      if (durSec <= 45) continue;

      const { progressive, hlsOptions } = extractTranscodings(item);
      if (!progressive && !(hlsOptions.length > 0 && (diag.ffmpegInstalled || diag.ytdlpInstalled))) {
        continue;
      }

      const candUploader = item.user?.username || item.user?.full_name || '';
      const score = scoreSoundCloudCandidate({
        targetArtist: artist,
        targetTitle: title,
        expectedDurationSec,
        candidateTitle: item.title,
        candidateUploader: candUploader,
        candidateDurationSec: durSec,
      });

      if (score >= 55) {
        scored.push({ item, score, durSec });
      }
    }

    if (scored.length === 0) continue;

    scored.sort((a, b) => b.score - a.score);

    for (const candidate of scored.slice(0, 3)) {
      const rawArt = candidate.item.artwork_url || candidate.item.user?.avatar_url || '';
      const coverUrl = rawArt ? rawArt.replace('-large', '-t500x500') : undefined;
      const candArtist = candidate.item.user?.username || artist;

      const resolved = await resolveStreamFromRawItem({
        item: candidate.item,
        artist,
        title,
        durSec: candidate.durSec,
        clientId: searchResult.clientId,
      });

      if (resolved?.kind === 'proxy') {
        return {
          soundcloudId: String(candidate.item.id),
          title: candidate.item.title || title,
          artist: candArtist,
          duration: candidate.durSec,
          coverUrl,
          audioUrl: `/api/audio-proxy?url=${encodeURIComponent(resolved.url)}`,
        };
      }
      if (resolved?.kind === 'cache') {
        return {
          soundcloudId: String(candidate.item.id),
          title: candidate.item.title || title,
          artist: candArtist,
          duration: candidate.durSec,
          coverUrl,
          audioUrl: `/api/audio/stream/${resolved.trackKey}`,
          cacheTrackKey: resolved.trackKey,
        };
      }
    }
  }

  return null;
}
