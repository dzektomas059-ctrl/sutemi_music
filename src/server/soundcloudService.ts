import type { Request, Response } from 'express';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import type { Track } from '../types/music';
import { extractPaletteFromTrack } from '../utils/coverArt';
import {
  cleanSoundCloudArtist,
  cleanSoundCloudTitle,
  extractPrimaryArtist,
  hasNonStudioStopWords,
  isGenericStockTrack,
  parseHlsMediaPlaylist,
  scoreSoundCloudCandidate,
  transliterateToLatin,
} from '../utils/playbackMath';
import { generateSearchQueries, scoreCandidateMatch } from '../utils/trackMatcher';
import { verifyAudioChunkReachable } from './innertubeService';
import { APP_DATA_DIR } from './providersConfig';
import { spawnTrackedStream, runTrackedProcess } from './processManager';
import {
  getAudioCacheDir,
  getCachedAudioEntry,
  getYtDlpDiagnostics,
  makeTrackHash,
  registerExternalAudioCacheFile,
} from './ytdlpService';
import { streamDiskFileWithRange } from './streamProxy';

const CLIENT_ID_FILE = path.join(APP_DATA_DIR, 'sc-client-id.json');
const CLIENT_ID_TTL_MS = 12 * 60 * 60 * 1000;
const TRACK_META_TTL_MS = 60 * 60 * 1000;
const SC_BUNDLE_REGEX = /https:\/\/a-v2\.sndcdn\.com\/assets\/[^"'\s]+\.js/g;
const CLIENT_ID_REGEX = /client_id\s*:\s*"([a-zA-Z0-9]{20,40})"/;
const MIN_VALID_AUDIO_BYTES = 10 * 1024;
const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

let cachedClientId: { id: string; fetchedAt: number } | null = null;
let inflightClientIdPromise: Promise<string | null> | null = null;
const inflightHlsCacheJobs = new Map<string, Promise<boolean>>();

interface SoundCloudTranscoding {
  url?: string;
  preset?: string;
  duration?: number; // ms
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
  bitrateKbps?: number;
  codec?: string;
}

export type SoundCloudResolvedStream =
  | { kind: 'cache'; trackKey: string }
  | { kind: 'proxy'; url: string }
  | {
      kind: 'hls-live';
      m3u8Url: string;
      artist: string;
      title: string;
      durSec: number;
      displayTitle: string;
      isMp4?: boolean;
    };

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

export function isSoundCloudGoPlusSnippet(item: SoundCloudTrackRaw): boolean {
  if (item.policy === 'SNIP' || item.policy === 'BLOCK') return true;
  const durMs = Number(item.duration || 0);
  const fullDurMs = Number(item.full_duration || 0);
  if (durMs > 0 && durMs <= 35_000 && fullDurMs > 60_000) return true;

  const transcodings = item.media?.transcodings || [];
  if (transcodings.length > 0) {
    const allSnippedOrShort = transcodings.every((tr) => {
      if (tr.snipped) return true;
      const trDurMs = Number(tr.duration || 0);
      if (trDurMs > 0 && trDurMs <= 35_000 && (fullDurMs > 60_000 || durMs > 60_000)) return true;
      return false;
    });
    if (allSnippedOrShort) return true;
  }
  return false;
}

function loadClientIdFromDiskSync(): { id: string; fetchedAt: number } | null {
  try {
    if (!fs.existsSync(CLIENT_ID_FILE)) return null;
    const parsed = JSON.parse(fs.readFileSync(CLIENT_ID_FILE, 'utf8')) as { id?: string; fetchedAt?: number };
    if (parsed.id && parsed.fetchedAt && Date.now() - parsed.fetchedAt < CLIENT_ID_TTL_MS) {
      return { id: parsed.id, fetchedAt: parsed.fetchedAt };
    }
  } catch {
    // ignore corrupt client_id cache
  }
  return null;
}

async function saveClientIdToDisk(id: string, fetchedAt: number): Promise<void> {
  try {
    await fsp.mkdir(APP_DATA_DIR, { recursive: true });
    const tmp = `${CLIENT_ID_FILE}.${process.pid}.${Date.now()}.tmp`;
    await fsp.writeFile(tmp, JSON.stringify({ id, fetchedAt }), 'utf8');
    await fsp.rename(tmp, CLIENT_ID_FILE);
  } catch {
    // non-fatal
  }
}

async function fetchSoundCloudClientId(forceRefresh = false): Promise<string | null> {
  if (!forceRefresh) {
    if (cachedClientId && Date.now() - cachedClientId.fetchedAt < CLIENT_ID_TTL_MS) {
      return cachedClientId.id;
    }
    const diskId = loadClientIdFromDiskSync();
    if (diskId) {
      cachedClientId = diskId;
      return diskId.id;
    }
  }
  if (inflightClientIdPromise) {
    return inflightClientIdPromise;
  }

  inflightClientIdPromise = (async () => {
    try {
      const homeRes = await fetch('https://soundcloud.com', {
        headers: { 'User-Agent': BROWSER_UA },
        signal: AbortSignal.timeout(4500),
      });
      if (!homeRes.ok) return null;
      const html = await homeRes.text();
      const scriptUrls = Array.from(new Set(html.match(SC_BUNDLE_REGEX) || [])).slice(-5).reverse();

      for (const scriptUrl of scriptUrls) {
        try {
          const jsRes = await fetch(scriptUrl, {
            signal: AbortSignal.timeout(4000),
          });
          if (!jsRes.ok) continue;
          const jsText = await jsRes.text();
          const match = jsText.match(CLIENT_ID_REGEX);
          if (match?.[1]) {
            const now = Date.now();
            cachedClientId = { id: match[1], fetchedAt: now };
            void saveClientIdToDisk(match[1], now);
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
  const fullDurMs = Number(item.full_duration || item.duration || 0);
  const transcodings = (item.media?.transcodings || []).filter((tr) => {
    if (tr.snipped || !tr.url || !tr.url.startsWith('https://api-v2.soundcloud.com/')) return false;
    const trDurMs = Number(tr.duration || 0);
    if (trDurMs > 0 && trDurMs <= 35_000 && fullDurMs > 60_000) return false;
    return true;
  });

  const progressive =
    transcodings.find(
      (tr) => tr.format?.protocol === 'progressive' && tr.format?.mime_type === 'audio/mpeg'
    ) || transcodings.find((tr) => tr.format?.protocol === 'progressive');

  const hlsOptions = transcodings
    .filter((tr) => tr.format?.protocol === 'hls' && tr.format?.mime_type !== 'audio/mpegurl')
    .sort((a, b) => {
      const rank = (tr: SoundCloudTranscoding) => {
        if (tr.format?.mime_type === 'audio/mpeg') return 4; // fastest copy stream
        if (tr.preset === 'aac_160k') return 3;
        if (tr.format?.mime_type?.includes('audio/mp4')) return 2;
        return 1;
      };
      return rank(b) - rank(a);
    });

  return { progressive, hlsOptions };
}

function isNativelyPlayableHlsTranscoding(tr: SoundCloudTranscoding): boolean {
  const mime = (tr.format?.mime_type || '').toLowerCase();
  const preset = (tr.preset || '').toLowerCase();
  return (
    mime.includes('audio/mpeg') ||
    mime.includes('audio/mp4') ||
    preset.includes('mp3') ||
    preset.includes('aac')
  );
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

async function cacheSoundCloudHlsFastToDisk(params: {
  key: string;
  m3u8Url: string;
  artist: string;
  title: string;
  durationSec: number;
  displayTitle: string;
}): Promise<boolean> {
  const { key, m3u8Url, artist, title, durationSec, displayTitle } = params;
  if (getCachedAudioEntry(artist, title)) return true;

  const existingJob = inflightHlsCacheJobs.get(key);
  if (existingJob) return existingJob;

  const job = (async (): Promise<boolean> => {
    const cacheDir = getAudioCacheDir();
    await fsp.mkdir(cacheDir, { recursive: true }).catch(() => undefined);

    const tmpRawPath = path.resolve(cacheDir, `${key}.hls.${process.pid}.${Date.now()}.raw`);
    let partOutPath = '';
    try {
      const plRes = await fetch(m3u8Url, {
        headers: { 'User-Agent': BROWSER_UA },
        signal: AbortSignal.timeout(6000),
      });
      if (!plRes.ok) return false;
      const playlistText = await plRes.text();
      const parsedPlaylist = parseHlsMediaPlaylist(playlistText, m3u8Url);
      const { mapUri, segmentUrls: segUrls, kind: playlistKind } = parsedPlaylist;

      if (playlistKind === 'empty' || segUrls.length === 0 || segUrls.length > 700) return false;
      if (mapUri && !isSafeSoundCloudMediaUrl(mapUri)) return false;
      if (!segUrls.every((u) => isSafeSoundCloudMediaUrl(u))) return false;

      const diag = getYtDlpDiagnostics();
      if (playlistKind === 'ts' && !diag.ffmpegInstalled) {
        return false;
      }

      let initBuf = Buffer.alloc(0);
      if (mapUri) {
        const initRes = await fetch(mapUri, {
          headers: { 'User-Agent': BROWSER_UA },
          signal: AbortSignal.timeout(6000),
        });
        if (!initRes.ok) return false;
        initBuf = Buffer.from(await initRes.arrayBuffer());
      }

      const segBufs = new Array<Buffer>(segUrls.length);
      let cursor = 0;
      let dlFailed = false;
      const fetchSegmentWithRetry = async (url: string): Promise<Buffer | null> => {
        for (let attempt = 0; attempt < 2; attempt += 1) {
          try {
            const r = await fetch(url, {
              headers: { 'User-Agent': BROWSER_UA },
              signal: AbortSignal.timeout(8000),
            });
            if (r.ok) {
              const buf = Buffer.from(await r.arrayBuffer());
              if (buf.byteLength > 0) return buf;
            }
          } catch {
            // retry once
          }
          if (attempt === 0) {
            await new Promise((resolve) => setTimeout(resolve, 150));
          }
        }
        return null;
      };

      const workers = Array.from({ length: Math.min(16, segUrls.length) }, async () => {
        while (!dlFailed) {
          const idx = cursor++;
          if (idx >= segUrls.length) break;
          const buf = await fetchSegmentWithRetry(segUrls[idx]);
          if (!buf) {
            dlFailed = true;
            break;
          }
          segBufs[idx] = buf;
        }
      });
      await Promise.all(workers);

      if (dlFailed || segBufs.some((b) => !b || b.byteLength === 0)) {
        return false;
      }

      const combined = initBuf.byteLength > 0 ? Buffer.concat([initBuf, ...segBufs]) : Buffer.concat(segBufs);
      if (combined.byteLength <= MIN_VALID_AUDIO_BYTES) return false;

      if (playlistKind === 'fmp4') {
        const fileName = `${key}.m4a`;
        const finalPath = path.resolve(cacheDir, fileName);
        partOutPath = path.resolve(cacheDir, `${key}.${process.pid}.${Date.now()}.part.m4a`);
        if (!finalPath.startsWith(cacheDir + path.sep) || !partOutPath.startsWith(cacheDir + path.sep)) {
          return false;
        }

        let wroteFaststart = false;
        if (diag.ffmpegInstalled) {
          await fsp.writeFile(tmpRawPath, combined);
          const remux = await runTrackedProcess(
            'ffmpeg',
            [
              '-y',
              '-loglevel',
              'error',
              '-f',
              'mp4',
              '-i',
              tmpRawPath,
              '-vn',
              '-c:a',
              'copy',
              '-movflags',
              '+faststart',
              '-f',
              'mp4',
              partOutPath,
            ],
            { timeoutMs: 12000 }
          );
          const stat = remux.exitCode === 0 ? await fsp.stat(partOutPath).catch(() => null) : null;
          if (stat && stat.size > MIN_VALID_AUDIO_BYTES) {
            await fsp.rename(partOutPath, finalPath);
            partOutPath = '';
            await registerExternalAudioCacheFile({
              artist,
              title,
              fileName,
              ytTitle: displayTitle,
              mimeType: 'audio/mp4',
              sizeBytes: stat.size,
              durationSec,
            });
            wroteFaststart = true;
          }
        }

        if (!wroteFaststart) {
          // Pure Node fallback (works cleanly without ffmpeg because init.mp4 + .m4s is a valid fragmented MP4)
          await fsp.writeFile(partOutPath, combined);
          await fsp.rename(partOutPath, finalPath);
          partOutPath = '';
          await registerExternalAudioCacheFile({
            artist,
            title,
            fileName,
            ytTitle: displayTitle,
            mimeType: 'audio/mp4',
            sizeBytes: combined.byteLength,
            durationSec,
          });
        }
        return true;
      }

      if (playlistKind === 'mp3') {
        const fileName = `${key}.mp3`;
        const finalPath = path.resolve(cacheDir, fileName);
        partOutPath = path.resolve(cacheDir, `${key}.${process.pid}.${Date.now()}.part.mp3`);
        if (!finalPath.startsWith(cacheDir + path.sep) || !partOutPath.startsWith(cacheDir + path.sep)) {
          return false;
        }
        await fsp.writeFile(partOutPath, combined);
        await fsp.rename(partOutPath, finalPath);
        partOutPath = '';
        await registerExternalAudioCacheFile({
          artist,
          title,
          fileName,
          ytTitle: displayTitle,
          mimeType: 'audio/mpeg',
          sizeBytes: combined.byteLength,
          durationSec,
        });
        return true;
      }

      await fsp.writeFile(tmpRawPath, combined);
      const fileName = `${key}.mp3`;
      const finalPath = path.resolve(cacheDir, fileName);
      partOutPath = path.resolve(cacheDir, `${key}.${process.pid}.${Date.now()}.part.mp3`);
      if (!finalPath.startsWith(cacheDir + path.sep) || !partOutPath.startsWith(cacheDir + path.sep)) {
        return false;
      }
      const transcode = await runTrackedProcess(
        'ffmpeg',
        ['-y', '-loglevel', 'error', '-i', tmpRawPath, '-vn', '-c:a', 'libmp3lame', '-b:a', '192k', '-f', 'mp3', partOutPath],
        { timeoutMs: 15000 }
      );
      if (transcode.exitCode !== 0) return false;
      const stat = await fsp.stat(partOutPath).catch(() => null);
      if (!stat || stat.size <= MIN_VALID_AUDIO_BYTES) return false;
      await fsp.rename(partOutPath, finalPath);
      partOutPath = '';
      await registerExternalAudioCacheFile({
        artist,
        title,
        fileName,
        ytTitle: displayTitle,
        mimeType: 'audio/mpeg',
        sizeBytes: stat.size,
        durationSec,
      });
      return true;
    } catch {
      return false;
    } finally {
      await fsp.rm(tmpRawPath, { force: true }).catch(() => undefined);
      if (partOutPath) {
        await fsp.rm(partOutPath, { force: true }).catch(() => undefined);
      }
      inflightHlsCacheJobs.delete(key);
    }
  })();

  inflightHlsCacheJobs.set(key, job);
  return job;
}

/**
 * Serves SoundCloud HLS tracks as fully HTTP 206 Range-seekable faststart M4A/MP3 files
 * (via fast parallel segment caching within ~0.6-2.5s), with instant `?start=<sec>`
 * live ffmpeg pipe fallback if the full file cache exceeds the grace window.
 */
export async function streamLiveSoundCloudHlsWithTee(params: {
  req: Request;
  res: Response;
  m3u8Url: string;
  artist: string;
  title: string;
  durationSec: number;
  displayTitle: string;
  startSec?: number;
}): Promise<void> {
  const { req, res, m3u8Url, artist, title, durationSec, displayTitle } = params;
  const startSec = Math.max(0, Math.floor(params.startSec || 0));
  if (!isSafeSoundCloudMediaUrl(m3u8Url)) {
    res.status(403).end();
    return;
  }

  const diag = getYtDlpDiagnostics();
  const key = makeTrackHash(artist, title);
  const serveIfCached = (): boolean => {
    const existing = getCachedAudioEntry(artist, title);
    if (!existing) return false;
    const cacheDir = getAudioCacheDir();
    const cachedFile = path.resolve(cacheDir, existing.fileName);
    if (!cachedFile.startsWith(cacheDir + path.sep) || !fs.existsSync(cachedFile)) {
      return false;
    }
    if (startSec <= 0 || !diag.ffmpegInstalled) {
      streamDiskFileWithRange(req, res, cachedFile, existing.mimeType);
      return true;
    }
    // Offset request (`?start=sec`): pipe exact seek point from disk so client clock stays exact
    const offsetAbort = new AbortController();
    const child = spawnTrackedStream(
      'ffmpeg',
      [
        '-loglevel',
        'error',
        '-ss',
        String(startSec),
        '-i',
        cachedFile,
        '-vn',
        '-f',
        'mp3',
        '-c:a',
        existing.fileName.endsWith('.mp3') ? 'copy' : 'libmp3lame',
        ...(existing.fileName.endsWith('.mp3') ? [] : ['-b:a', '192k']),
        'pipe:1',
      ],
      { signal: offsetAbort.signal }
    );
    res.status(200);
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Accept-Ranges', 'none');
    res.setHeader('Cache-Control', 'no-store');
    const cleanUp = () => {
      if (!res.writableFinished) offsetAbort.abort();
    };
    req.on('aborted', cleanUp);
    res.on('close', cleanUp);
    child.stdout?.pipe(res, { end: true });
    return true;
  };

  if (serveIfCached()) return;

  // Assemble fMP4/MP3 HLS tracks to seekable disk cache in parallel (~0.5-2.5s), no ffmpeg required
  const cacheJob = cacheSoundCloudHlsFastToDisk({
    key,
    m3u8Url,
    artist,
    title,
    durationSec,
    displayTitle,
  });

  if (startSec <= 0 || !diag.ffmpegInstalled) {
    const reqRange = String(req.headers.range || '');
    const rangeMatch = /bytes=(\d+)-/.exec(reqRange);
    const rangeStartByte = rangeMatch ? Number(rangeMatch[1]) : 0;
    const graceMs = !diag.ffmpegInstalled ? 18000 : rangeStartByte > 0 ? 12000 : 3200;

    let graceTimer: ReturnType<typeof setTimeout> | undefined;
    const readyQuickly = await Promise.race([
      cacheJob,
      new Promise<boolean>((resolve) => {
        graceTimer = setTimeout(() => resolve(false), graceMs);
      }),
    ]).finally(() => {
      if (graceTimer) clearTimeout(graceTimer);
    });

    if (req.destroyed || res.writableEnded) return;
    if (readyQuickly && serveIfCached()) {
      return;
    }
    if (!diag.ffmpegInstalled) {
      res.status(502).send('Unable to assemble SoundCloud HLS stream');
      return;
    }
  }

  const abortCtrl = new AbortController();
  let clientAborted = false;
  let streamEndedCleanly = false;
  let sentHeaders = false;

  const ffmpegArgs = [
    '-loglevel',
    'error',
    '-reconnect',
    '1',
    '-reconnect_streamed',
    '1',
    '-reconnect_delay_max',
    '2',
    '-i',
    m3u8Url,
    ...(startSec > 0 ? ['-ss', String(startSec)] : []),
    '-vn',
    '-f',
    'mp3',
    '-c:a',
    'libmp3lame',
    '-b:a',
    '192k',
    'pipe:1',
  ];

  const ffmpegChild = spawnTrackedStream('ffmpeg', ffmpegArgs, { signal: abortCtrl.signal });

  const cleanupOnAbort = () => {
    if (clientAborted || streamEndedCleanly || res.writableFinished) return;
    clientAborted = true;
    abortCtrl.abort();
  };

  req.on('aborted', cleanupOnAbort);
  res.on('close', () => {
    if (!res.writableFinished && !streamEndedCleanly) {
      cleanupOnAbort();
    }
  });

  ffmpegChild.stdout?.on('data', (chunk: Buffer) => {
    if (clientAborted || res.writableFinished) return;
    if (!sentHeaders) {
      sentHeaders = true;
      res.status(200);
      res.setHeader('Content-Type', 'audio/mpeg');
      res.setHeader('Accept-Ranges', 'none');
      res.setHeader('Cache-Control', 'no-store');
    }
    res.write(chunk);
  });

  let finalizedEmptyOrEnd = false;
  const finalizeEmptyOrEnd = async () => {
    if (finalizedEmptyOrEnd) return;
    finalizedEmptyOrEnd = true;
    streamEndedCleanly = true;
    if (sentHeaders) {
      if (!res.writableFinished) res.end();
      return;
    }
    if (clientAborted || req.destroyed || res.writableEnded) return;
    const ok = await cacheJob.catch(() => false);
    if (req.destroyed || res.writableEnded) return;
    if (ok && serveIfCached()) return;
    res.status(502).send('SoundCloud HLS stream empty');
  };

  ffmpegChild.stdout?.once('end', () => {
    void finalizeEmptyOrEnd();
  });
  ffmpegChild.once('error', () => {
    void finalizeEmptyOrEnd();
  });
}

async function searchSoundCloudRaw(
  query: string,
  limit = 25,
  signal?: AbortSignal
): Promise<{ clientId: string; items: SoundCloudTrackRaw[] } | null> {
  const cleanQuery = query.replace(/\s+/g, ' ').trim();
  if (!cleanQuery || signal?.aborted) return null;

  let clientId = await fetchSoundCloudClientId(false);
  if (!clientId || signal?.aborted) return null;

  const runSearch = async (cid: string): Promise<{ status: number; items: SoundCloudTrackRaw[] }> => {
    const url = `https://api-v2.soundcloud.com/search/tracks?q=${encodeURIComponent(
      cleanQuery
    )}&client_id=${encodeURIComponent(cid)}&limit=${limit}&offset=0`;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 3800);
    const onParent = () => ctrl.abort();
    signal?.addEventListener('abort', onParent, { once: true });
    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': BROWSER_UA,
          Accept: 'application/json',
        },
        signal: ctrl.signal,
      });
      if (!res.ok) return { status: res.status, items: [] };
      const json = (await res.json()) as { collection?: SoundCloudTrackRaw[] };
      return { status: res.status, items: json.collection || [] };
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onParent);
    }
  };

  let res = await runSearch(clientId).catch(() => ({
    status: 0,
    items: [] as SoundCloudTrackRaw[],
  }));

  if ((res.status === 401 || res.status === 403) && !signal?.aborted) {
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
      signal: AbortSignal.timeout(4000),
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
  signal?: AbortSignal;
}): Promise<SoundCloudResolvedStream | null> {
  const { item, artist, title, durSec, clientId, signal } = params;
  if (isSoundCloudGoPlusSnippet(item)) return null;

  const diag = getYtDlpDiagnostics();
  const { progressive, hlsOptions } = extractTranscodings(item);

  // 1) Try direct progressive MP3 stream first (zero disk write, instant HTTP Range 206 via proxy)
  if (progressive?.url && !signal?.aborted) {
    try {
      const resolveUrl = `${progressive.url}${
        progressive.url.includes('?') ? '&' : '?'
      }client_id=${encodeURIComponent(clientId)}`;
      const res = await fetch(resolveUrl, {
        headers: { 'User-Agent': BROWSER_UA },
        signal: AbortSignal.timeout(3500),
      });
      if (res.ok) {
        const data = (await res.json()) as { url?: string };
        if (data.url && isSafeSoundCloudMediaUrl(data.url)) {
          const check = await verifyAudioChunkReachable(data.url, undefined, signal);
          if (check.ok) {
            return { kind: 'proxy', url: data.url };
          }
        }
      }
    } catch {
      // continue to HLS fallback
    }
  }

  // 2) HLS (.m3u8) -> Seekable faststart M4A/MP3 cache / pipe via /api/soundcloud/stream/:id
  const eligibleHls = diag.ffmpegInstalled
    ? hlsOptions
    : hlsOptions.filter(isNativelyPlayableHlsTranscoding);
  const candidateHls = eligibleHls.length > 0 ? eligibleHls : hlsOptions;

  if (candidateHls.length > 0 && !signal?.aborted) {
    for (const hls of candidateHls.slice(0, 2)) {
      if (!hls.url) continue;
      try {
        const resolveUrl = `${hls.url}${
          hls.url.includes('?') ? '&' : '?'
        }client_id=${encodeURIComponent(clientId)}`;
        const res = await fetch(resolveUrl, {
          headers: { 'User-Agent': BROWSER_UA },
          signal: AbortSignal.timeout(3500),
        });
        if (!res.ok) continue;
        const data = (await res.json()) as { url?: string };
        if (data?.url && isSafeSoundCloudMediaUrl(data.url)) {
          const isMp4 =
            Boolean(hls.format?.mime_type?.includes('audio/mp4')) ||
            Boolean(hls.preset?.includes('aac'));
          return {
            kind: 'hls-live',
            m3u8Url: data.url,
            artist,
            title,
            durSec,
            displayTitle: item.title || `${artist} — ${title}`,
            isMp4,
          };
        }
      } catch {
        // try next HLS option
      }
    }
  }

  return null;
}

function normalizeRawSoundCloudItem(
  item: SoundCloudTrackRaw,
  allowAllHls: boolean,
  overrideArtist?: string
): Track | null {
  if (!item.id || !item.title || item.streamable === false) return null;
  if (isSoundCloudGoPlusSnippet(item)) return null;

  const durSec = Math.round((item.duration || 0) / 1000);
  if (durSec <= 45 || durSec > 720) return null;

  const { progressive, hlsOptions } = extractTranscodings(item);
  const hasPlayableHls = allowAllHls
    ? hlsOptions.length > 0
    : hlsOptions.some(isNativelyPlayableHlsTranscoding);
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
    soundcloudPermalink: item.permalink_url,
    palette: extractPaletteFromTrack(parsed.title, finalArtist),
  };
}

export async function searchSoundCloudTracks(
  query: string,
  limit = 12,
  signal?: AbortSignal
): Promise<Track[]> {
  const searchRes = await searchSoundCloudRaw(query, 25, signal);
  if (!searchRes) return [];

  const diag = getYtDlpDiagnostics();
  const tracks: Track[] = [];

  for (const item of searchRes.items) {
    if (!item.title || hasNonStudioStopWords(item.title, query)) continue;
    const normalized = normalizeRawSoundCloudItem(item, diag.ffmpegInstalled);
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
  const tracks: Track[] = [];
  const seenIds = new Set<string>();

  const results = await Promise.all(queries.map((q) => searchSoundCloudRaw(q, 25)));
  for (const searchRes of results) {
    if (!searchRes) continue;
    for (const item of searchRes.items) {
      if (!item.id || !item.title || item.streamable === false) continue;
      if (isSoundCloudGoPlusSnippet(item)) continue;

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

      const normalized = normalizeRawSoundCloudItem(item, diag.ffmpegInstalled, normalizedArtist);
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
    if (isSoundCloudGoPlusSnippet(item)) continue;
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

  if (!bestSeedItem && cleanTitle) {
    const artistOnlySearch = await searchSoundCloudRaw(cleanArtist, 25);
    for (const item of artistOnlySearch?.items || []) {
      if (!item.id || !item.title || item.streamable === false) continue;
      if (isSoundCloudGoPlusSnippet(item)) continue;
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
  const out: Track[] = [];
  const seenIds = new Set<string>();

  for (const item of relRes.items) {
    if (!item.id || !item.title) continue;
    const idStr = String(item.id);
    if (seenIds.has(idStr) || idStr === String(bestSeedItem.id)) continue;
    if (hasNonStudioStopWords(item.title, '')) continue;

    const normalized = normalizeRawSoundCloudItem(item, diag.ffmpegInstalled);
    if (!normalized) continue;

    seenIds.add(idStr);
    out.push(normalized);
    if (out.length >= limit) break;
  }

  return out;
}

export function invalidateSoundCloudStreamCache(id: string): void {
  scResolvedStreamCache.delete(id);
}

export async function resolveSoundCloudTrackStreamById(
  id: string
): Promise<SoundCloudResolvedStream | null> {
  if (!/^\d{1,20}$/.test(id)) return null;

  const cachedStream = scResolvedStreamCache.get(id);
  if (cachedStream && Date.now() - cachedStream.fetchedAt < 10 * 60 * 1000) {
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
          signal: AbortSignal.timeout(4500),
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
    if (isSoundCloudGoPlusSnippet(infoRes.item)) return null;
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

export async function warmSoundCloudTrackCacheById(id: string): Promise<boolean> {
  const resolved = await resolveSoundCloudTrackStreamById(id);
  if (!resolved) return false;
  if (resolved.kind === 'cache') return true;
  if (resolved.kind === 'hls-live') {
    const key = makeTrackHash(resolved.artist, resolved.title);
    return cacheSoundCloudHlsFastToDisk({
      key,
      m3u8Url: resolved.m3u8Url,
      artist: resolved.artist,
      title: resolved.title,
      durationSec: resolved.durSec,
      displayTitle: resolved.displayTitle,
    });
  }
  return true;
}

export async function findBestSoundCloudMatch(
  artist: string,
  title: string,
  expectedDurationSec = 0,
  signal?: AbortSignal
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
      bitrateKbps: 192,
      codec: existingCached.mimeType.includes('mp4') ? 'AAC' : 'MP3',
    };
  }

  const queries = generateSearchQueries({ artist, title }).slice(0, 3);
  if (queries.length === 0) return null;

  const diag = getYtDlpDiagnostics();

  // Run up to 3 normalized queries in parallel
  const searchResults = await Promise.all(
    queries.map((q) => searchSoundCloudRaw(q, 25, signal))
  );

  const scored: {
    item: SoundCloudTrackRaw;
    clientId: string;
    score: number;
    durSec: number;
  }[] = [];
  const seenIds = new Set<string>();

  for (const res of searchResults) {
    if (!res || res.items.length === 0) continue;
    for (const item of res.items) {
      if (!item.id || !item.title || item.streamable === false) continue;
      if (isSoundCloudGoPlusSnippet(item)) continue;
      const idStr = String(item.id);
      if (seenIds.has(idStr)) continue;
      seenIds.add(idStr);

      const durSec = Math.round((item.duration || 0) / 1000);
      if (durSec <= 45) continue;

      const { progressive, hlsOptions } = extractTranscodings(item);
      const hasPlayableHls = diag.ffmpegInstalled
        ? hlsOptions.length > 0
        : hlsOptions.some(isNativelyPlayableHlsTranscoding);
      if (!progressive && !hasPlayableHls) {
        continue;
      }

      const candUploader = item.user?.username || item.user?.full_name || '';
      const legacyScore = scoreSoundCloudCandidate({
        targetArtist: artist,
        targetTitle: title,
        expectedDurationSec,
        candidateTitle: item.title,
        candidateUploader: candUploader,
        candidateDurationSec: durSec,
      });
      const newMatch = scoreCandidateMatch({
        title: item.title,
        artistOrChannel: candUploader,
        durationSec: durSec,
        targetArtist: artist,
        targetTitle: title,
        targetDurationSec: expectedDurationSec,
      });
      const combinedScore = Math.max(legacyScore, newMatch.rejected ? -100 : newMatch.score);
      if (combinedScore >= 45 && !newMatch.rejectReason?.startsWith('unwanted_')) {
        scored.push({ item, clientId: res.clientId, score: combinedScore, durSec });
      }
    }
  }

  if (scored.length === 0 || signal?.aborted) return null;
  scored.sort((a, b) => b.score - a.score);

  for (const candidate of scored.slice(0, 3)) {
    if (signal?.aborted) return null;
    const rawArt = candidate.item.artwork_url || candidate.item.user?.avatar_url || '';
    const coverUrl = rawArt ? rawArt.replace('-large', '-t500x500') : undefined;
    const candArtist = candidate.item.user?.username || artist;
    const idStr = String(candidate.item.id);

    scTrackMetaCache.set(idStr, {
      item: candidate.item,
      artist,
      title,
      durSec: candidate.durSec,
      fetchedAt: Date.now(),
    });

    const resolved = await resolveStreamFromRawItem({
      item: candidate.item,
      artist,
      title,
      durSec: candidate.durSec,
      clientId: candidate.clientId,
      signal,
    });

    if (resolved?.kind === 'proxy') {
      return {
        soundcloudId: idStr,
        title: candidate.item.title || title,
        artist: candArtist,
        duration: candidate.durSec,
        coverUrl,
        audioUrl: `/api/audio-proxy?url=${encodeURIComponent(resolved.url)}`,
        bitrateKbps: 128,
        codec: 'MP3',
      };
    }
    if (resolved?.kind === 'hls-live') {
      scResolvedStreamCache.set(idStr, { resolved, fetchedAt: Date.now() });
      return {
        soundcloudId: idStr,
        title: candidate.item.title || title,
        artist: candArtist,
        duration: candidate.durSec,
        coverUrl,
        audioUrl: `/api/soundcloud/stream/${idStr}`,
        bitrateKbps: 192,
        codec: resolved.isMp4 ? 'AAC HLS' : 'MP3 HLS',
      };
    }
    if (resolved?.kind === 'cache') {
      return {
        soundcloudId: idStr,
        title: candidate.item.title || title,
        artist: candArtist,
        duration: candidate.durSec,
        coverUrl,
        audioUrl: `/api/audio/stream/${resolved.trackKey}`,
        cacheTrackKey: resolved.trackKey,
        bitrateKbps: 192,
        codec: 'MP3',
      };
    }
  }

  return null;
}
