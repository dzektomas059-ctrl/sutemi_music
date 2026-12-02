import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import type { Request, Response } from 'express';
import { cleanTrackFilename, parseId3v2Tags } from '../utils/audioMetadata';
import { extractPaletteFromTrack } from '../utils/coverArt';
import {
  BOUNDED_RANGE_CHUNK_SIZE,
  artistMatchesTargetLoose,
  computeBoundedUpstreamChunkRange,
  isGoogleVideoUrl,
  isRussianTasteDominant,
  isTrackReadyForInstantPlayback,
  normalizeTrackKey,
  parseContentRangeHeader,
  parseHttpRangeHeader,
  parseIso8601Duration,
  parseRequestedRangeWindow,
  parseYouTubeVideoId,
  pickFastPlaybackWinner,
  prioritizeReadyWaveTracks,
  scoreAudiusOriginalCandidate,
  scoreSoundCloudCandidate,
  scoreTrackMatch,
} from '../utils/playbackMath';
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
  triggerBackgroundCacheViaYtDlp,
  writeBufferToDiskAudioCache,
} from './ytdlpService';
import {
  getInnertube,
  getLastYoutubeError,
  isInnertubeReady,
  isYouTubeBotBlocked,
  refreshRegisteredStream,
  registerProxyStream,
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
} from './soundcloudService';
import {
  findBestJioSaavnMatch,
  searchJioSaavnTracks,
  searchJioSaavnTracksByArtist,
} from './jiosaavnService';
import { extractPrimaryArtist } from '../utils/playbackMath';
import type { SourcesStatus, Track, YouTubeCandidate } from '../types/music';

const DATA_DIR = process.env.APP_DATA_DIR || path.resolve(process.cwd(), '.data');
const CONFIG_FILE = path.join(DATA_DIR, 'sources-config.json');
const YT_CACHE_FILE = path.join(DATA_DIR, 'youtube-cache.json');

interface SourcesConfig {
  localMusicDir: string;
  navidromeUrl: string;
  navidromeUser: string;
  navidromePassword: string;
  youtubeApiKey: string;
  audioCacheMaxMb: number;
  poTokenUrl: string;
}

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

let configState: SourcesConfig = {
  localMusicDir: '',
  navidromeUrl: '',
  navidromeUser: '',
  navidromePassword: '',
  youtubeApiKey: '',
  audioCacheMaxMb: 1536,
  poTokenUrl: '',
};

let ytCache: Record<string, YouTubeCacheEntry> = {};
const localLibraryById = new Map<string, IndexedLocalFile>();
let localLibraryTracks: Track[] = [];
let cachedAudiusHost: { host: string; fetchedAt: number } | null = null;

async function ensureDataDir() {
  await fsp.mkdir(DATA_DIR, { recursive: true });
}

export async function initPlaybackSources(): Promise<void> {
  try {
    await ensureDataDir();
    if (fs.existsSync(CONFIG_FILE)) {
      const raw = await fsp.readFile(CONFIG_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Partial<SourcesConfig>;
      configState = {
        localMusicDir: String(parsed.localMusicDir || ''),
        navidromeUrl: String(parsed.navidromeUrl || ''),
        navidromeUser: String(parsed.navidromeUser || ''),
        navidromePassword: String(parsed.navidromePassword || ''),
        youtubeApiKey: String(parsed.youtubeApiKey || ''),
        audioCacheMaxMb:
          typeof parsed.audioCacheMaxMb === 'number' && parsed.audioCacheMaxMb >= 256
            ? parsed.audioCacheMaxMb
            : 1536,
        poTokenUrl: String(parsed.poTokenUrl || ''),
      };
    }
    if (configState.poTokenUrl) {
      setPoTokenProviderUrl(configState.poTokenUrl);
    }
    await initYtDlpAndCache(configState.audioCacheMaxMb);
    void getInnertube().catch(() => undefined);
    if (fs.existsSync(YT_CACHE_FILE)) {
      const rawYt = await fsp.readFile(YT_CACHE_FILE, 'utf8');
      ytCache = JSON.parse(rawYt) as Record<string, YouTubeCacheEntry>;
    }
    if (configState.localMusicDir) {
      await scanLocalMusicDirectory(configState.localMusicDir).catch(() => undefined);
    }
  } catch {
    // non-fatal initialization error
  }
}

async function persistConfig(): Promise<void> {
  await ensureDataDir();
  await fsp.writeFile(CONFIG_FILE, JSON.stringify(configState, null, 2), 'utf8');
}

async function persistYtCache(): Promise<void> {
  await ensureDataDir();
  await fsp.writeFile(YT_CACHE_FILE, JSON.stringify(ytCache, null, 2), 'utf8');
}

export function getEffectiveYoutubeApiKey(): { key: string; source: 'env' | 'ui' | 'none' } {
  const envKey = (process.env.YOUTUBE_API_KEY || '').trim();
  if (envKey) return { key: envKey, source: 'env' };
  const uiKey = configState.youtubeApiKey.trim();
  if (uiKey) return { key: uiKey, source: 'ui' };
  return { key: '', source: 'none' };
}

export function getSourcesStatus(): SourcesStatus {
  const yt = getEffectiveYoutubeApiKey();
  const cacheStats = getAudioCacheStats();
  return {
    localMusicDir: configState.localMusicDir,
    localIndexedCount: localLibraryTracks.length,
    navidromeUrl: configState.navidromeUrl,
    navidromeUser: configState.navidromeUser,
    navidromeHasPassword: Boolean(configState.navidromePassword),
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
    poTokenUrl: configState.poTokenUrl || undefined,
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
    if (lower === '::1' || lower === '::' || lower.startsWith('fe80:') || lower.startsWith('fc') || lower.startsWith('fd')) {
      return true;
    }
    return false;
  }
  return false;
}

export function isSafeExternalAudioUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    if (isPrivateOrLoopbackHost(parsed.hostname)) return false;
    return true;
  } catch {
    return false;
  }
}

export function isSafeNavidromeUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    // Allow user self-hosted LAN Navidrome, block cloud metadata endpoints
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
}): Promise<{ status: SourcesStatus; error?: string }> {
  if (typeof payload.localMusicDir === 'string') {
    const trimmedDir = payload.localMusicDir.trim();
    if (!trimmedDir) {
      configState.localMusicDir = '';
      localLibraryById.clear();
      localLibraryTracks = [];
    } else {
      const scanErr = await scanLocalMusicDirectory(trimmedDir);
      if (scanErr) {
        return { status: getSourcesStatus(), error: scanErr };
      }
      configState.localMusicDir = path.resolve(trimmedDir);
    }
  }

  if (typeof payload.navidromeUrl === 'string') {
    const trimmedUrl = payload.navidromeUrl.trim().replace(/\/+$/, '');
    if (trimmedUrl && !isSafeNavidromeUrl(trimmedUrl)) {
      return { status: getSourcesStatus(), error: 'Некорректный URL Navidrome/Subsonic' };
    }
    configState.navidromeUrl = trimmedUrl;
  }

  if (typeof payload.navidromeUser === 'string') {
    configState.navidromeUser = payload.navidromeUser.trim();
  }

  if (typeof payload.navidromePassword === 'string' && payload.navidromePassword.length > 0) {
    configState.navidromePassword = payload.navidromePassword;
  }

  if (payload.clearYoutubeKey) {
    configState.youtubeApiKey = '';
  } else if (typeof payload.youtubeApiKey === 'string' && payload.youtubeApiKey.trim()) {
    configState.youtubeApiKey = payload.youtubeApiKey.trim();
  }

  if (
    typeof payload.audioCacheMaxMb === 'number' &&
    payload.audioCacheMaxMb >= 256 &&
    payload.audioCacheMaxMb <= 8192
  ) {
    configState.audioCacheMaxMb = Math.round(payload.audioCacheMaxMb);
    setAudioCacheMaxMb(configState.audioCacheMaxMb);
  }

  if (typeof payload.poTokenUrl === 'string') {
    const cleanPot = payload.poTokenUrl.trim();
    if (cleanPot && !isSafeNavidromeUrl(cleanPot)) {
      return { status: getSourcesStatus(), error: 'Некорректный URL PO-Token сервера' };
    }
    configState.poTokenUrl = cleanPot;
    setPoTokenProviderUrl(cleanPot);
  }

  await persistConfig();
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

          // Estimate MP3/audio duration conservatively from file size if unknown (~192kbps = 24KB/s)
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
  const baseDir = configState.localMusicDir ? path.resolve(configState.localMusicDir) : '';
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
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Type', entry.mimeType);
  res.setHeader('Cache-Control', 'no-store');

  if (rangeHeader) {
    const parsed = parseHttpRangeHeader(rangeHeader, total);
    if (!parsed) {
      res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
      return;
    }
    const { start, end } = parsed;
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
  if (!configState.navidromeUrl || !configState.navidromeUser || !configState.navidromePassword) {
    return null;
  }
  const salt = crypto.randomBytes(6).toString('hex');
  const token = crypto
    .createHash('md5')
    .update(configState.navidromePassword + salt)
    .digest('hex');
  return new URLSearchParams({
    u: configState.navidromeUser,
    t: token,
    s: salt,
    v: '1.16.1',
    c: 'SutemiMusicLocalClient',
    f: 'json',
  });
}

export async function findNavidromeMatch(artist: string, title: string): Promise<Track | null> {
  const params = buildSubsonicParams();
  if (!params || !isSafeNavidromeUrl(configState.navidromeUrl)) return null;

  params.set('query', `${artist} ${title}`.trim());
  params.set('songCount', '10');
  params.set('albumCount', '0');
  params.set('artistCount', '0');

  try {
    const res = await fetch(`${configState.navidromeUrl}/rest/search3.view?${params.toString()}`, {
      signal: AbortSignal.timeout(4500),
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

async function pipeReadableBody(
  body: ReadableStream<Uint8Array>,
  res: Response,
  isClientClosed: () => boolean,
  maxBytes?: number
): Promise<number> {
  const reader = body.getReader();
  let written = 0;
  try {
    while (!isClientClosed()) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;

      let slice = value;
      if (typeof maxBytes === 'number' && written + slice.byteLength > maxBytes) {
        const remaining = Math.max(0, maxBytes - written);
        if (remaining === 0) break;
        slice = slice.subarray(0, remaining);
      }

      const ok = res.write(Buffer.from(slice));
      written += slice.byteLength;

      if (!ok && !isClientClosed()) {
        await new Promise<void>((resolve) => {
          const onDrain = () => {
            res.off('drain', onDrain);
            res.off('close', onDrain);
            resolve();
          };
          res.once('drain', onDrain);
          res.once('close', onDrain);
        });
      }

      if (typeof maxBytes === 'number' && written >= maxBytes) {
        await reader.cancel().catch(() => undefined);
        break;
      }
    }
  } finally {
    if (isClientClosed()) {
      await reader.cancel().catch(() => undefined);
    }
  }
  return written;
}

const CHUNK_CACHE_BLOCK_SIZE = 256 * 1024; // 256 KB aligned range blocks
const MAX_RAM_CHUNK_CACHE_BYTES = 32 * 1024 * 1024; // 32 MB LRU RAM budget

interface StreamTrackMeta {
  artist: string;
  title: string;
  ytTitle?: string;
  durationSec?: number;
  videoId?: string;
}

interface RamStreamCacheEntry {
  key: string;
  totalSize: number | null;
  mimeType: string;
  blocks: Map<number, Buffer>;
  bytesStored: number;
  lastAccess: number;
  committedToDisk?: boolean;
  meta?: StreamTrackMeta;
}

const ramChunkCache = new Map<string, RamStreamCacheEntry>();
let totalRamCacheBytes = 0;
const streamTrackMetaMap = new Map<string, StreamTrackMeta>();
const inflightHeadPrefetch = new Map<string, Promise<{ warmed: boolean; resolvedSource: string }>>();

export function bindStreamTrackMetadata(streamId: string, meta: StreamTrackMeta): void {
  if (!streamId) return;
  streamTrackMetaMap.set(streamId, meta);
  if (streamTrackMetaMap.size > 500) {
    const firstKey = streamTrackMetaMap.keys().next().value;
    if (firstKey) streamTrackMetaMap.delete(firstKey);
  }
}

function evictRamChunkCacheIfNeeded(): void {
  if (totalRamCacheBytes <= MAX_RAM_CHUNK_CACHE_BYTES) return;
  const sorted = Array.from(ramChunkCache.values()).sort((a, b) => a.lastAccess - b.lastAccess);
  for (const entry of sorted) {
    if (totalRamCacheBytes <= MAX_RAM_CHUNK_CACHE_BYTES * 0.75) break;
    totalRamCacheBytes = Math.max(0, totalRamCacheBytes - entry.bytesStored);
    ramChunkCache.delete(entry.key);
  }
}

function getOrCreateRamEntry(
  cacheKey: string,
  mimeType: string,
  meta?: StreamTrackMeta
): RamStreamCacheEntry {
  let entry = ramChunkCache.get(cacheKey);
  if (!entry) {
    entry = {
      key: cacheKey,
      totalSize: null,
      mimeType,
      blocks: new Map(),
      bytesStored: 0,
      lastAccess: Date.now(),
      meta,
    };
    ramChunkCache.set(cacheKey, entry);
  } else {
    entry.lastAccess = Date.now();
    if (meta && !entry.meta) entry.meta = meta;
  }
  return entry;
}

function storeChunkBufferIntoRamBlocks(
  entry: RamStreamCacheEntry,
  rangeStart: number,
  chunkBuf: Buffer
): void {
  if (!chunkBuf.byteLength) return;
  let offset = 0;
  while (offset < chunkBuf.byteLength) {
    const absPos = rangeStart + offset;
    const blockIdx = Math.floor(absPos / CHUNK_CACHE_BLOCK_SIZE);
    const blockOffset = absPos % CHUNK_CACHE_BLOCK_SIZE;
    const sliceLen = Math.min(CHUNK_CACHE_BLOCK_SIZE - blockOffset, chunkBuf.byteLength - offset);
    if (blockOffset === 0 && !entry.blocks.has(blockIdx)) {
      const expectedBlockLen =
        entry.totalSize !== null
          ? Math.min(CHUNK_CACHE_BLOCK_SIZE, Math.max(0, entry.totalSize - blockIdx * CHUNK_CACHE_BLOCK_SIZE))
          : CHUNK_CACHE_BLOCK_SIZE;
      if (sliceLen === expectedBlockLen || sliceLen === CHUNK_CACHE_BLOCK_SIZE) {
        const copy = Buffer.from(chunkBuf.subarray(offset, offset + sliceLen));
        entry.blocks.set(blockIdx, copy);
        entry.bytesStored += copy.byteLength;
        totalRamCacheBytes += copy.byteLength;
      }
    }
    offset += sliceLen;
  }
  evictRamChunkCacheIfNeeded();

  // If entire track is now in RAM and <= 25 MB, commit asynchronously to persistent disk LRU cache
  if (
    !entry.committedToDisk &&
    entry.meta &&
    entry.totalSize !== null &&
    entry.totalSize > 10 * 1024 &&
    entry.totalSize <= 25 * 1024 * 1024
  ) {
    const expectedBlocks = Math.ceil(entry.totalSize / CHUNK_CACHE_BLOCK_SIZE);
    if (entry.blocks.size >= expectedBlocks) {
      let complete = true;
      const parts: Buffer[] = [];
      for (let i = 0; i < expectedBlocks; i += 1) {
        const blk = entry.blocks.get(i);
        if (!blk) {
          complete = false;
          break;
        }
        parts.push(blk);
      }
      if (complete) {
        entry.committedToDisk = true;
        const fullBuffer = Buffer.concat(parts);
        const meta = entry.meta;
        void writeBufferToDiskAudioCache({
          artist: meta.artist,
          title: meta.title,
          videoId: meta.videoId,
          ytTitle: meta.ytTitle,
          mimeType: entry.mimeType,
          durationSec: meta.durationSec || 210,
          buffer: fullBuffer,
        }).catch(() => undefined);
      }
    }
  }
}

function readBufferedBytesFromRam(
  entry: RamStreamCacheEntry,
  start: number,
  maxEnd: number
): Buffer | null {
  const blockIdx = Math.floor(start / CHUNK_CACHE_BLOCK_SIZE);
  const block = entry.blocks.get(blockIdx);
  if (!block) return null;
  const inBlockOffset = start % CHUNK_CACHE_BLOCK_SIZE;
  if (inBlockOffset >= block.byteLength) return null;
  const available = block.byteLength - inBlockOffset;
  const needed = maxEnd - start + 1;
  const take = Math.min(available, needed);
  entry.lastAccess = Date.now();
  return block.subarray(inBlockOffset, inBlockOffset + take);
}

async function fetchUpstreamChunkBytes(
  url: string,
  start: number,
  end: number,
  headersIn: { userAgent?: string; referer?: string; origin?: string },
  activeControllers: Set<AbortController>,
  timeoutMs = 12000
): Promise<{
  status: number;
  ok: boolean;
  contentType: string;
  contentRange: string | null;
  contentLength: string | null;
  buffer: Buffer;
}> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  activeControllers.add(ctrl);
  try {
    const headers: Record<string, string> = {
      'User-Agent':
        headersIn.userAgent ||
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      Range: `bytes=${start}-${end}`,
    };
    if (headersIn.referer) headers.Referer = headersIn.referer;
    if (headersIn.origin) headers.Origin = headersIn.origin;

    const response = await fetch(url, { headers, signal: ctrl.signal });
    if (!response.ok && response.status !== 206) {
      await response.body?.cancel().catch(() => undefined);
      return {
        status: response.status,
        ok: false,
        contentType: response.headers.get('content-type') || '',
        contentRange: response.headers.get('content-range'),
        contentLength: response.headers.get('content-length'),
        buffer: Buffer.alloc(0),
      };
    }

    const arrayBuf = await response.arrayBuffer();
    return {
      status: response.status,
      ok: true,
      contentType: response.headers.get('content-type') || 'audio/mp4',
      contentRange: response.headers.get('content-range'),
      contentLength: response.headers.get('content-length'),
      buffer: Buffer.from(arrayBuf),
    };
  } finally {
    clearTimeout(timer);
    activeControllers.delete(ctrl);
  }
}

async function writeChunkToResponse(
  res: Response,
  chunk: Buffer,
  isClientClosed: () => boolean
): Promise<boolean> {
  if (isClientClosed() || res.writableEnded || chunk.byteLength === 0) return false;
  const ok = res.write(chunk);
  if (!ok && !isClientClosed()) {
    await new Promise<void>((resolve) => {
      const onDrain = () => {
        res.off('drain', onDrain);
        res.off('close', onDrain);
        resolve();
      };
      res.once('drain', onDrain);
      res.once('close', onDrain);
    });
  }
  return true;
}

async function proxyBoundedRangeStream(
  upstreamUrl: string,
  req: Request,
  res: Response,
  extraHeaders?: {
    userAgent?: string;
    referer?: string;
    origin?: string;
    fallbackMime?: string;
    streamEntry?: RegisteredStream;
  }
): Promise<void> {
  const activeControllers = new Set<AbortController>();
  let clientClosed = false;
  const onClose = () => {
    clientClosed = true;
    for (const ctrl of activeControllers) {
      ctrl.abort();
    }
  };
  req.on('close', onClose);

  let activeUrl = upstreamUrl;
  let activeHdrs = {
    userAgent: extraHeaders?.userAgent,
    referer: extraHeaders?.referer,
    origin: extraHeaders?.origin,
  };
  let activeStreamEntry = extraHeaders?.streamEntry;
  let refreshedMidStream = false;

  const cacheKey = activeStreamEntry?.videoId
    ? `yt:${activeStreamEntry.videoId}:${extraHeaders?.fallbackMime || 'audio/mp4'}`
    : `url:${upstreamUrl}`;
  const trackMeta = activeStreamEntry
    ? streamTrackMetaMap.get(activeStreamEntry.streamId)
    : undefined;
  const ramEntry = getOrCreateRamEntry(
    cacheKey,
    extraHeaders?.fallbackMime || 'audio/mp4',
    trackMeta
  );

  const fetchChunkWithHotRefresh = async (start: number, end: number) => {
    const attempt = await fetchUpstreamChunkBytes(
      activeUrl,
      start,
      end,
      activeHdrs,
      activeControllers
    );
    if (
      !attempt.ok &&
      (attempt.status === 403 || attempt.status === 410 || attempt.status === 0) &&
      activeStreamEntry?.videoId &&
      !refreshedMidStream &&
      !clientClosed
    ) {
      refreshedMidStream = true;
      const fresh = await refreshRegisteredStream(activeStreamEntry);
      if (fresh) {
        activeStreamEntry = fresh;
        activeUrl = fresh.upstreamUrl;
        activeHdrs = {
          userAgent: fresh.userAgent,
          referer: fresh.referer,
          origin: fresh.origin,
        };
        if (trackMeta) {
          bindStreamTrackMetadata(fresh.streamId, trackMeta);
        }
        return fetchUpstreamChunkBytes(activeUrl, start, end, activeHdrs, activeControllers);
      }
    }
    return attempt;
  };

  try {
    const reqRange = parseRequestedRangeWindow(req.headers.range);
    let reqStart = reqRange.start;
    let reqEnd = reqRange.end;
    let totalSize: number | null = ramEntry.totalSize;

    if (reqRange.suffixLength && reqRange.suffixLength > 0 && totalSize === null) {
      const probe = await fetchChunkWithHotRefresh(0, CHUNK_CACHE_BLOCK_SIZE - 1);
      const parsedProbe = parseContentRangeHeader(probe.contentRange);
      if (!probe.ok) {
        res.status(probe.status || 502).send('Upstream audio error');
        return;
      }
      if (parsedProbe?.total) {
        totalSize = parsedProbe.total;
        ramEntry.totalSize = totalSize;
      }
      storeChunkBufferIntoRamBlocks(ramEntry, 0, probe.buffer);
    }

    if (reqRange.suffixLength && reqRange.suffixLength > 0 && totalSize !== null) {
      reqStart = Math.max(0, totalSize - reqRange.suffixLength);
      reqEnd = totalSize - 1;
    }

    // Check if the initial block is already in RAM cache!
    const alignedStart = Math.floor(reqStart / CHUNK_CACHE_BLOCK_SIZE) * CHUNK_CACHE_BLOCK_SIZE;
    let initialRamHit = readBufferedBytesFromRam(
      ramEntry,
      reqStart,
      typeof reqEnd === 'number' ? reqEnd : reqStart + CHUNK_CACHE_BLOCK_SIZE - 1
    );

    let firstBuffer: Buffer = Buffer.alloc(0);
    let firstContentType = ramEntry.mimeType;

    if (initialRamHit && totalSize !== null) {
      firstBuffer = initialRamHit;
    } else {
      const fetchWindowEnd = Math.min(
        typeof reqEnd === 'number' ? reqEnd : alignedStart + BOUNDED_RANGE_CHUNK_SIZE - 1,
        alignedStart + BOUNDED_RANGE_CHUNK_SIZE - 1
      );
      const firstChunk = await fetchChunkWithHotRefresh(
        alignedStart,
        Math.max(alignedStart + CHUNK_CACHE_BLOCK_SIZE - 1, fetchWindowEnd)
      );
      if (!firstChunk.ok) {
        res.status(firstChunk.status || 502).send('Upstream audio error');
        return;
      }
      firstContentType = firstChunk.contentType || ramEntry.mimeType;
      ramEntry.mimeType = firstContentType;
      const parsedCR = parseContentRangeHeader(firstChunk.contentRange);
      if (parsedCR?.total) {
        totalSize = parsedCR.total;
        ramEntry.totalSize = totalSize;
      } else if (totalSize === null && firstChunk.contentLength) {
        const cl = Number(firstChunk.contentLength);
        if (cl > 0) {
          totalSize = alignedStart + cl;
          ramEntry.totalSize = totalSize;
        }
      }
      storeChunkBufferIntoRamBlocks(ramEntry, alignedStart, firstChunk.buffer);
      const sliceOffset = Math.max(0, reqStart - alignedStart);
      firstBuffer = firstChunk.buffer.subarray(sliceOffset);
    }

    if (totalSize !== null && reqStart >= totalSize) {
      res.status(416).setHeader('Content-Range', `bytes */${totalSize}`).end();
      return;
    }

    const clientEnd =
      totalSize !== null
        ? typeof reqEnd === 'number'
          ? Math.min(reqEnd, totalSize - 1)
          : totalSize - 1
        : reqStart + Math.max(0, firstBuffer.byteLength - 1);

    const totalToSend = Math.max(0, clientEnd - reqStart + 1);
    if (firstBuffer.byteLength > totalToSend) {
      firstBuffer = firstBuffer.subarray(0, totalToSend);
    }

    if (reqRange.isRangeRequest) {
      res.status(206);
      if (totalSize !== null) {
        res.setHeader('Content-Range', `bytes ${reqStart}-${clientEnd}/${totalSize}`);
      } else {
        res.setHeader('Content-Range', `bytes ${reqStart}-${clientEnd}/*`);
      }
    } else {
      res.status(200);
    }

    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Content-Type', firstContentType || extraHeaders?.fallbackMime || 'audio/mp4');
    if (totalSize !== null) {
      res.setHeader('Content-Length', String(totalToSend));
    }
    res.setHeader('Accept-Ranges', 'bytes');

    let bytesSent = 0;
    if (firstBuffer.byteLength > 0) {
      await writeChunkToResponse(res, firstBuffer, () => clientClosed);
      bytesSent += firstBuffer.byteLength;
    }

    while (!clientClosed && reqStart + bytesSent <= clientEnd) {
      const cursor = reqStart + bytesSent;
      const ramSlice = readBufferedBytesFromRam(ramEntry, cursor, clientEnd);
      if (ramSlice && ramSlice.byteLength > 0) {
        await writeChunkToResponse(res, ramSlice, () => clientClosed);
        bytesSent += ramSlice.byteLength;
        continue;
      }

      const blockStart = Math.floor(cursor / CHUNK_CACHE_BLOCK_SIZE) * CHUNK_CACHE_BLOCK_SIZE;
      const nextRange = computeBoundedUpstreamChunkRange(
        blockStart,
        Math.max(clientEnd, blockStart + BOUNDED_RANGE_CHUNK_SIZE - 1),
        totalSize ?? undefined,
        BOUNDED_RANGE_CHUNK_SIZE
      );
      if (nextRange.start > clientEnd) break;

      let nextRes;
      try {
        nextRes = await fetchChunkWithHotRefresh(nextRange.start, nextRange.end);
      } catch {
        break;
      }
      if (!nextRes.ok || nextRes.buffer.byteLength === 0) break;

      storeChunkBufferIntoRamBlocks(ramEntry, nextRange.start, nextRes.buffer);
      const offsetInNext = Math.max(0, cursor - nextRange.start);
      const maxRemaining = clientEnd - cursor + 1;
      const toSend = nextRes.buffer.subarray(offsetInNext, offsetInNext + maxRemaining);
      if (toSend.byteLength <= 0) break;

      await writeChunkToResponse(res, toSend, () => clientClosed);
      bytesSent += toSend.byteLength;
    }

    if (!res.writableEnded) res.end();
  } catch {
    if (!res.headersSent) {
      res.status(502).send('Audio proxy failed');
    } else if (!res.writableEnded) {
      res.end();
    }
  } finally {
    req.off('close', onClose);
  }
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
  }
): Promise<void> {
  if (extraHeaders?.boundedRange || isGoogleVideoUrl(upstreamUrl)) {
    await proxyBoundedRangeStream(upstreamUrl, req, res, extraHeaders);
    return;
  }

  const connectController = new AbortController();
  const connectTimer = setTimeout(() => connectController.abort(), 14000);

  let clientClosed = false;
  const onClose = () => {
    clientClosed = true;
    connectController.abort();
  };
  req.on('close', onClose);

  try {
    const headers: Record<string, string> = {
      'User-Agent': extraHeaders?.userAgent || 'SutemiMusicLocalClient/1.0',
    };
    if (extraHeaders?.referer) headers.Referer = extraHeaders.referer;
    if (extraHeaders?.origin) headers.Origin = extraHeaders.origin;
    if (req.headers.range) {
      headers.Range = req.headers.range;
    }

    const upstream = await fetch(upstreamUrl, {
      headers,
      signal: connectController.signal,
    });
    clearTimeout(connectTimer);

    if (!upstream.ok && upstream.status !== 206) {
      req.off('close', onClose);
      res.status(upstream.status).send('Upstream audio error');
      return;
    }

    res.status(upstream.status);
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader(
      'Content-Type',
      upstream.headers.get('content-type') || extraHeaders?.fallbackMime || 'audio/mpeg'
    );
    const contentLength = upstream.headers.get('content-length');
    if (contentLength) res.setHeader('Content-Length', contentLength);
    const contentRange = upstream.headers.get('content-range');
    if (contentRange) res.setHeader('Content-Range', contentRange);
    res.setHeader('Accept-Ranges', upstream.headers.get('accept-ranges') || 'bytes');

    if (upstream.body) {
      await pipeReadableBody(upstream.body, res, () => clientClosed);
    }
    if (!res.writableEnded) res.end();
  } catch {
    clearTimeout(connectTimer);
    if (!res.headersSent) {
      res.status(502).send('Audio proxy failed');
    } else if (!res.writableEnded) {
      res.end();
    }
  } finally {
    req.off('close', onClose);
  }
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
  const params = buildSubsonicParams();
  if (!params || !isSafeNavidromeUrl(configState.navidromeUrl)) {
    res.status(400).send('Navidrome not configured');
    return;
  }
  params.set('id', songId);
  const url = `${configState.navidromeUrl}/rest/stream.view?${params.toString()}`;
  await proxyStreamWithRange(url, req, res);
}

// ---------- Audius API (Full Open MP3 Streams, Keyless) ----------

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
    const res = await fetch('https://api.audius.co', { signal: AbortSignal.timeout(4000) });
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

export async function searchAudiusTracks(query: string, limit = 15): Promise<Track[]> {
  if (!query.trim()) return [];
  const host = await getAudiusDiscoveryHost();
  try {
    const url = `${host}/v1/tracks/search?query=${encodeURIComponent(query)}&limit=${limit}&app_name=SutemiMusicLocalClient`;
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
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
  }
}

export async function findBestAudiusMatch(
  artist: string,
  title: string,
  expectedDuration = 0
): Promise<Track | null> {
  const candidates = await searchAudiusTracks(`${artist} ${title}`, 8);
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
    const check = await verifyAudioChunkReachable(item.track.audioUrl, {
      userAgent: 'SutemiMusicLocalClient/1.0',
    }).catch(() => ({ ok: false, status: 0 }));
    if (check.ok) {
      return item.track;
    }
  }
  return null;
}

export async function findBestPreviewMatch(
  artist: string,
  title: string
): Promise<{ previewUrl: string; coverUrl?: string } | null> {
  const query = `${artist} ${title}`.replace(/\s+/g, ' ').trim();
  if (!query) return null;

  const encoded = encodeURIComponent(query);
  const [dzRes, itRes] = await Promise.all([
    fetch(`https://api.deezer.com/search/track?q=${encoded}&limit=8`, {
      signal: AbortSignal.timeout(4500),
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
      signal: AbortSignal.timeout(4500),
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

    const searchRes = await fetch(searchUrl, { signal: AbortSignal.timeout(5500) });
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

    const detailsRes = await fetch(detailsUrl, { signal: AbortSignal.timeout(5000) });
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

  let resolvedTitle = customTitle || existing?.candidates?.find((c) => c.videoId === videoId)?.title || `${artist} — ${title}`;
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
  resolvedSource:
    | 'local'
    | 'cache'
    | 'navidrome'
    | 'audius'
    | 'soundcloud'
    | 'jiosaavn'
    | 'youtube'
    | 'preview'
    | 'none';
  audioUrl: string;
  duration: number;
  coverUrl?: string;
  youtubeVideoId?: string;
  youtubeTitle?: string;
  youtubeCandidates?: YouTubeCandidate[];
  audiusId?: string;
  soundcloudId?: string;
  jiosaavnId?: string;
  localServerId?: string;
  navidromeId?: string;
  cacheTrackKey?: string;
  fallbackReason?: string;
  error?: string;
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
  excludeSources?: string[];
  preferredSource?:
    | 'auto'
    | 'local'
    | 'cache'
    | 'navidrome'
    | 'audius'
    | 'soundcloud'
    | 'jiosaavn'
    | 'youtube'
    | 'preview';
}): Promise<UnifiedPlaybackResolution> {
  const {
    artist,
    title,
    previewUrl = '',
    preferredDuration = 30,
    allowYoutube = true,
    youtubeVideoId: explicitYoutubeVideoId = '',
    excludeSources = [],
    preferredSource = 'auto',
  } = params;
  const excluded = new Set(excludeSources.map((s) => s.toLowerCase().trim()).filter(Boolean));
  const diag = getYtDlpDiagnostics();
  let youtubeFailureReason = '';

  // Priority 1A: Local Server Folder (instant)
  if (!excluded.has('local') && (preferredSource === 'auto' || preferredSource === 'local')) {
    const localHit = findLocalServerMatch(artist, title);
    if (localHit) {
      return {
        resolvedSource: 'local',
        audioUrl: localHit.audioUrl,
        duration: preferredDuration > 45 ? preferredDuration : localHit.duration,
        localServerId: localHit.localServerId,
      };
    }
  }

  // Priority 1B: Server LRU Disk Audio Cache (instant)
  if (
    !excluded.has('cache') &&
    (preferredSource === 'auto' || preferredSource === 'local' || preferredSource === 'cache')
  ) {
    const cachedHit = getCachedAudioEntry(artist, title);
    if (cachedHit) {
      return {
        resolvedSource: 'cache',
        audioUrl: `/api/audio/stream/${cachedHit.key}`,
        duration: cachedHit.durationSec > 30 ? cachedHit.durationSec : preferredDuration,
        youtubeVideoId: cachedHit.videoId,
        youtubeTitle: cachedHit.ytTitle,
        cacheTrackKey: cachedHit.key,
      };
    }
  }

  // Priority 1C: Optional Personal Navidrome / Subsonic
  if (!excluded.has('navidrome') && (preferredSource === 'auto' || preferredSource === 'navidrome')) {
    const navHit = await findNavidromeMatch(artist, title);
    if (navHit) {
      return {
        resolvedSource: 'navidrome',
        audioUrl: navHit.audioUrl,
        duration: navHit.duration > 30 ? navHit.duration : preferredDuration,
        navidromeId: navHit.navidromeId,
      };
    }
  }

  // Branch A: YouTube Music (yt-dlp cache -> yt-dlp bounded stream -> youtubei.js bounded stream)
  const shouldTryYoutube =
    allowYoutube &&
    !excluded.has('youtube') &&
    (preferredSource === 'auto' || preferredSource === 'youtube') &&
    !(preferredSource === 'auto' && isYouTubeBotBlocked());

  const runYoutubeBranch = async (): Promise<UnifiedPlaybackResolution | null> => {
    if (!shouldTryYoutube) {
      if (!allowYoutube && preferredSource === 'auto') {
        youtubeFailureReason = 'YouTube-источник отключён в настройках';
      } else if (isYouTubeBotBlocked()) {
        youtubeFailureReason =
          getLastYoutubeError() ||
          'Bot check / Sign in (YouTube требует подтверждение для облачного IP)';
      }
      return null;
    }

    const trackKey = normalizeTrackKey(artist, title);
    const existingYt = ytCache[trackKey];
    const cleanExplicitVid = parseYouTubeVideoId(explicitYoutubeVideoId) || '';

    let candidates: YouTubeCandidate[] = existingYt?.candidates || [];
    let primaryVideoId = cleanExplicitVid || existingYt?.videoId;
    let primaryTitle = existingYt?.title || `${artist} — ${title}`;
    let primaryDuration = existingYt?.durationSec || preferredDuration;

    if (!primaryVideoId) {
      let ytMusicCandidates = await searchYouTubeMusicSongs(artist, title, preferredDuration);
      if (ytMusicCandidates.length === 0) {
        ytMusicCandidates = await searchStudioCandidatesWithYtDlp(artist, title, preferredDuration);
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
      } else {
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

    // 2A. Built-in Node.js youtubei.js direct stream (staggered parallel clients + MP4/AAC itag 140)
    // Start playback immediately via bounded-range + RAM cache instead of blocking on disk download
    if (!excluded.has('innertube') && !excluded.has('youtube-proxy')) {
      for (const vid of candidateIds) {
        const reg = await resolveDirectStreamViaInnertube(vid);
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
          });
          triggerBackgroundCacheViaYtDlp({
            artist,
            title,
            expectedDurationSec: preferredDuration,
            explicitVideoId: vid,
          });
          return {
            resolvedSource: 'youtube',
            audioUrl: `/api/audio/proxy-stream/${reg.streamId}`,
            duration: resolvedDur,
            youtubeVideoId: vid,
            youtubeTitle: matchedCand?.title || primaryTitle,
            youtubeCandidates: candidates,
          };
        }
      }
    }

    // 2B. Fast yt-dlp --dump-single-json fallback (never blocking full file download before start)
    if (diag.ytdlpInstalled && !excluded.has('youtube-proxy')) {
      const fastYtDlp = await resolveDirectStreamUrlWithYtDlp({
        artist,
        title,
        expectedDurationSec: preferredDuration,
        explicitVideoId: primaryVideoId,
      });
      if (fastYtDlp) {
        const reachable = await verifyAudioChunkReachable(fastYtDlp.directUrl, fastYtDlp.httpHeaders);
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
          });
          if (reg) {
            bindStreamTrackMetadata(reg.streamId, {
              artist,
              title,
              ytTitle: fastYtDlp.ytTitle,
              durationSec: fastYtDlp.durationSec,
              videoId: fastYtDlp.videoId,
            });
            triggerBackgroundCacheViaYtDlp({
              artist,
              title,
              expectedDurationSec: preferredDuration,
              explicitVideoId: fastYtDlp.videoId,
            });
            return {
              resolvedSource: 'youtube',
              audioUrl: `/api/audio/proxy-stream/${reg.streamId}`,
              duration: fastYtDlp.durationSec > 35 ? fastYtDlp.durationSec : preferredDuration,
              youtubeVideoId: fastYtDlp.videoId,
              youtubeTitle: fastYtDlp.ytTitle,
              youtubeCandidates: candidates,
            };
          }
        }
      }
    }

    youtubeFailureReason =
      getLastYoutubeError() ||
      getLastYtDlpError() ||
      (candidateIds.length === 0 ? 'Трек не найден на YouTube Music' : 'YouTube поток недоступен');
    return null;
  };

  // Branch B: SoundCloud Full Stream (Progressive MP3 + HLS ffmpeg + yt-dlp scsearch5 fallback)
  const shouldTrySoundCloud =
    !excluded.has('soundcloud') && (preferredSource === 'auto' || preferredSource === 'soundcloud');

  const runSoundCloudBranch = async (): Promise<UnifiedPlaybackResolution | null> => {
    if (!shouldTrySoundCloud) return null;
    const scHit = await findBestSoundCloudMatch(artist, title, preferredDuration);
    const minScDur = preferredDuration > 0 && preferredDuration <= 60 ? 35 : 60;
    if (scHit && (scHit.duration > minScDur || preferredSource === 'soundcloud')) {
      return {
        resolvedSource: 'soundcloud',
        audioUrl: scHit.audioUrl,
        duration: scHit.duration,
        coverUrl: scHit.coverUrl,
        soundcloudId: scHit.soundcloudId,
        cacheTrackKey: scHit.cacheTrackKey,
      };
    }

    if (diag.ytdlpInstalled) {
      const scYt = await searchAndCacheSoundCloudViaYtDlp(artist, title, preferredDuration);
      if (scYt && (scYt.durationSec > minScDur || preferredSource === 'soundcloud')) {
        return {
          resolvedSource: 'soundcloud',
          audioUrl: `/api/audio/stream/${scYt.key}`,
          duration: scYt.durationSec > 35 ? scYt.durationSec : preferredDuration,
          soundcloudId: scYt.key,
          cacheTrackKey: scYt.key,
        };
      }
    }
    return null;
  };

  // Branch C: JioSaavn 320kbps AAC/MP4 Stream
  const shouldTryJioSaavn =
    !excluded.has('jiosaavn') && (preferredSource === 'auto' || preferredSource === 'jiosaavn');

  const runJioSaavnBranch = async (): Promise<UnifiedPlaybackResolution | null> => {
    if (!shouldTryJioSaavn) return null;
    const jsHit = await findBestJioSaavnMatch(artist, title, preferredDuration);
    if (!jsHit) return null;
    return {
      resolvedSource: 'jiosaavn',
      audioUrl: jsHit.audioUrl,
      duration: jsHit.duration,
      coverUrl: jsHit.coverUrl,
      jiosaavnId: jsHit.jiosaavnId,
    };
  };

  // Branch D: Audius Open Full MP3 Stream (only >= 85 authentic originals, never remixes/edits)
  const shouldTryAudius =
    !excluded.has('audius') && (preferredSource === 'auto' || preferredSource === 'audius');

  const runAudiusBranch = async (): Promise<UnifiedPlaybackResolution | null> => {
    if (!shouldTryAudius) return null;
    const audiusHit = await findBestAudiusMatch(artist, title, preferredDuration);
    if (!audiusHit) return null;
    return {
      resolvedSource: 'audius',
      audioUrl: audiusHit.audioUrl,
      duration: audiusHit.duration,
      coverUrl: audiusHit.coverUrl || undefined,
      audiusId: audiusHit.audiusId,
    };
  };

  // Launch YouTube alongside fast full-track fallbacks (JioSaavn / SoundCloud) using a bounded
  // grace race so a slow/blocked YouTube upstream never holds up SoundCloud/JioSaavn for 9.5s.
  const ytPromise = shouldTryYoutube
    ? withProviderTimeout(runYoutubeBranch(), 9500)
    : runYoutubeBranch().then(() => null);
  const jsPromise = shouldTryJioSaavn
    ? withProviderTimeout(runJioSaavnBranch(), 3500)
    : Promise.resolve(null);
  const scPromise = shouldTrySoundCloud
    ? withProviderTimeout(runSoundCloudBranch(), 3800)
    : Promise.resolve(null);
  const audPromise = shouldTryAudius
    ? withProviderTimeout(runAudiusBranch(), 3200)
    : Promise.resolve(null);

  const winner = await pickFastPlaybackWinner({
    ytPromise,
    fastFallbacks:
      preferredSource === 'youtube' ? [] : [jsPromise, scPromise],
    audiusPromise: preferredSource === 'youtube' ? Promise.resolve(null) : audPromise,
    ytGraceMs: 2600,
  });

  if (winner) {
    return {
      ...winner,
      fallbackReason:
        winner.resolvedSource === 'youtube' ? undefined : youtubeFailureReason || undefined,
    };
  }

  // Priority 3: Existing or dynamically searched Deezer / iTunes 30s audio stream (never synthetic beep)
  if (!excluded.has('preview')) {
    if (previewUrl && isSafeExternalAudioUrl(previewUrl) && !previewUrl.toLowerCase().includes('.m4v')) {
      return {
        resolvedSource: 'preview',
        audioUrl: previewUrl,
        duration: 30,
        fallbackReason: youtubeFailureReason || undefined,
      };
    }

    const foundPreview = await findBestPreviewMatch(artist, title);
    if (foundPreview) {
      return {
        resolvedSource: 'preview',
        audioUrl: foundPreview.previewUrl,
        duration: 30,
        coverUrl: foundPreview.coverUrl,
        fallbackReason: youtubeFailureReason || undefined,
      };
    }
  }

  return {
    resolvedSource: 'none',
    audioUrl: '',
    duration: 0,
    fallbackReason: youtubeFailureReason || undefined,
    error: `Не удалось найти рабочий аудиопоток для «${title}»`,
  };
}

function isTrackAlreadyFullReady(t: Track): boolean {
  return isTrackReadyForInstantPlayback(t);
}

/**
 * Upgrades wave candidates with disk cache + a single fast parallel SoundCloud/JioSaavn batch
 * so the first tracks in a wave play instantly without delaying the /api/music/wave response.
 */
export async function prebuildFullWaveTracks(
  tracks: Track[],
  targetFullCount = 2,
  options?: { preserveOrder?: boolean; targetArtist?: string }
): Promise<Track[]> {
  if (tracks.length === 0) return [];

  // Step 1: Instantly upgrade any track present in disk audio cache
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
  const desiredReady = Math.min(Math.max(1, targetFullCount), 2);
  const targetKey = options?.targetArtist ? extractPrimaryArtist(options.targetArtist) : '';

  // Step 2: Resolve only top 2 unresolved tracks (prioritizing target artist) with a tight 1350ms budget
  const tasks: Promise<void>[] = [];
  if (existingFullCount < desiredReady) {
    const unresolvedIndices: number[] = [];

    if (targetKey) {
      for (let i = 0; i < upgraded.length && unresolvedIndices.length < 2; i += 1) {
        if (!isTrackAlreadyFullReady(upgraded[i]) && extractPrimaryArtist(upgraded[i].artist) === targetKey) {
          unresolvedIndices.push(i);
        }
      }
    }
    for (let i = 0; i < upgraded.length && unresolvedIndices.length < 2; i += 1) {
      if (!isTrackAlreadyFullReady(upgraded[i]) && !unresolvedIndices.includes(i)) {
        unresolvedIndices.push(i);
      }
    }

    if (unresolvedIndices.length > 0) {
      const skipJioSaavn = isRussianTasteDominant(upgraded.slice(0, 8));
      tasks.push(
        ...unresolvedIndices.map(async (idx) => {
          const item = upgraded[idx];
          const [jsHit, scHit] = await Promise.all([
            skipJioSaavn
              ? Promise.resolve(null)
              : withProviderTimeout(findBestJioSaavnMatch(item.artist, item.title, item.duration), 1200),
            withProviderTimeout(findBestSoundCloudMatch(item.artist, item.title, item.duration), 1300),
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
              : scHit && scHit.duration > 50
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
      );
    }
  }

  // Also pre-warm SoundCloud stream URL for the very first ready SoundCloud track in parallel
  // so <audio> starts immediately instead of waiting on /api/soundcloud/stream/:id
  const firstReadySc =
    (targetKey
      ? upgraded.find(
          (t) =>
            isTrackAlreadyFullReady(t) &&
            artistMatchesTargetLoose(t.artist, options?.targetArtist || '') &&
            t.source === 'soundcloud' &&
            t.soundcloudId &&
            t.audioUrl.startsWith('/api/soundcloud/stream/')
        )
      : undefined) ||
    upgraded.find(
      (t) =>
        isTrackAlreadyFullReady(t) &&
        t.source === 'soundcloud' &&
        t.soundcloudId &&
        t.audioUrl.startsWith('/api/soundcloud/stream/')
    );

  if (firstReadySc?.soundcloudId) {
    tasks.push(
      withProviderTimeout(resolveSoundCloudTrackStreamById(firstReadySc.soundcloudId), 950).then(() => undefined)
    );
  }

  if (tasks.length > 0) {
    await withProviderTimeout(Promise.all(tasks), 1350);
  }

  if (options?.preserveOrder) {
    return prioritizeReadyWaveTracks(upgraded.slice(0, 35), options?.targetArtist);
  }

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
}): Promise<{ warmed: boolean; resolvedSource: string }> {
  const key = normalizeTrackKey(params.artist, params.title);
  if (!key) return { warmed: false, resolvedSource: 'none' };

  const existingCached = getCachedAudioEntry(params.artist, params.title);
  if (existingCached) {
    return { warmed: true, resolvedSource: 'cache' };
  }

  const existingInflight = inflightHeadPrefetch.get(key);
  if (existingInflight) return existingInflight;

  const task = (async () => {
    try {
      const resolved = await resolveUnifiedPlaybackTrack({
        artist: params.artist,
        title: params.title,
        previewUrl: params.previewUrl || '',
        preferredDuration: typeof params.duration === 'number' ? params.duration : 180,
        allowYoutube: params.allowYoutube !== false,
        youtubeVideoId: params.youtubeVideoId,
        preferredSource: 'auto',
      });

      if (resolved.resolvedSource === 'cache' || resolved.resolvedSource === 'local') {
        return { warmed: true, resolvedSource: resolved.resolvedSource };
      }

      if (resolved.resolvedSource === 'soundcloud' && resolved.soundcloudId && /^\d{1,20}$/.test(resolved.soundcloudId)) {
        await withProviderTimeout(resolveSoundCloudTrackStreamById(resolved.soundcloudId), 1500);
        return { warmed: true, resolvedSource: 'soundcloud' };
      }

      if (resolved.audioUrl.startsWith('/api/audio/proxy-stream/')) {
        const streamId = resolved.audioUrl.replace('/api/audio/proxy-stream/', '').trim();
        const { getRegisteredProxyStream } = await import('./innertubeService');
        const entry = getRegisteredProxyStream(streamId);
        if (entry) {
          const cacheKey = entry.videoId
            ? `yt:${entry.videoId}:${entry.mimeType || 'audio/mp4'}`
            : `url:${entry.upstreamUrl}`;
          const ramEntry = getOrCreateRamEntry(
            cacheKey,
            entry.mimeType || 'audio/mp4',
            streamTrackMetaMap.get(streamId)
          );
          if (!ramEntry.blocks.has(0)) {
            const controllers = new Set<AbortController>();
            const chunk = await fetchUpstreamChunkBytes(
              entry.upstreamUrl,
              0,
              CHUNK_CACHE_BLOCK_SIZE - 1,
              {
                userAgent: entry.userAgent,
                referer: entry.referer,
                origin: entry.origin,
              },
              controllers,
              6000
            );
            if (chunk.ok && chunk.buffer.byteLength > 0) {
              const parsedCR = parseContentRangeHeader(chunk.contentRange);
              if (parsedCR?.total) ramEntry.totalSize = parsedCR.total;
              storeChunkBufferIntoRamBlocks(ramEntry, 0, chunk.buffer);
              return { warmed: true, resolvedSource: resolved.resolvedSource };
            }
          } else {
            return { warmed: true, resolvedSource: resolved.resolvedSource };
          }
        }
      }

      return { warmed: resolved.resolvedSource !== 'none', resolvedSource: resolved.resolvedSource };
    } catch {
      return { warmed: false, resolvedSource: 'none' };
    } finally {
      inflightHeadPrefetch.delete(key);
    }
  })();

  inflightHeadPrefetch.set(key, task);
  return task;
}

export {
  clearDiskAudioCache,
  detectBinaries,
  getSoundCloudRelatedTracks,
  getYtDlpDiagnostics,
  isYouTubeBotBlocked,
  resolveSoundCloudTrackStreamById,
  searchJioSaavnTracks,
  searchJioSaavnTracksByArtist,
  searchSoundCloudTracks,
  searchSoundCloudTracksByArtist,
  streamCachedAudioFile,
};

