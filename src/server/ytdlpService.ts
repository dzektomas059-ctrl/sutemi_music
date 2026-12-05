import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import type { Request, Response } from 'express';
import {
  computeLruEvictions,
  isGoogleVideoUrl,
  normalizeTrackKey,
  parseHttpRangeHeader,
  scoreSoundCloudCandidate,
  scoreYouTubeStudioCandidate,
} from '../utils/playbackMath';
import { generateSearchQueries, scoreCandidateMatch } from '../utils/trackMatcher';
import type { YouTubeCandidate } from '../types/music';
import {
  APP_DATA_DIR,
  getEffectiveBrowserCookiesSource,
  getYoutubeCookiesFilePath,
} from './providersConfig';
import { runTrackedProcess } from './processManager';

const DATA_DIR = APP_DATA_DIR;
const CACHE_DIR = path.join(DATA_DIR, 'audio-cache');
const CACHE_INDEX_FILE = path.join(CACHE_DIR, 'index.json');
const MIN_VALID_AUDIO_BYTES = 10 * 1024; // > 10 KB sanity check

const DEFAULT_MAX_CACHE_MB = 1536; // 1.5 GB default LRU disk cache
export const YTDLP_INSTALL_HINT = 'winget install yt-dlp Gyan.FFmpeg DenoLand.Deno';

export interface CachedAudioEntry {
  key: string; // 16-char sha1 hash of normalized artist::title
  trackKey: string;
  artist: string;
  title: string;
  videoId: string;
  ytTitle: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  durationSec: number;
  createdAt: number;
  lastAccessedAt: number;
}

export interface BinaryDiagnostics {
  ytdlpInstalled: boolean;
  ytdlpVersion: string;
  ffmpegInstalled: boolean;
  ffmpegVersion: string;
  jsRuntime: 'node' | 'deno' | 'none';
  jsRuntimeVersion: string;
  checkedAt: number;
}

const MIME_BY_EXT: Record<string, string> = {
  '.m4a': 'audio/mp4',
  '.mp4': 'audio/mp4',
  '.mp3': 'audio/mpeg',
  '.webm': 'audio/webm',
  '.opus': 'audio/ogg',
  '.ogg': 'audio/ogg',
  '.aac': 'audio/aac',
  '.wav': 'audio/wav',
  '.flac': 'audio/flac',
};

let diagnostics: BinaryDiagnostics = {
  ytdlpInstalled: false,
  ytdlpVersion: '',
  ffmpegInstalled: false,
  ffmpegVersion: '',
  jsRuntime: 'none',
  jsRuntimeVersion: '',
  checkedAt: 0,
};

let cacheIndex: Record<string, CachedAudioEntry> = {};
let cacheMaxMb = DEFAULT_MAX_CACHE_MB;
const inFlightResolutions = new Map<string, Promise<CachedAudioEntry | null>>();
let persistTimer: NodeJS.Timeout | null = null;
let lastYtDlpError = '';

const YTDLP_STREAM_CACHE_TTL_MS = 4 * 60 * 60 * 1000;
interface YtDlpDirectStreamInfo {
  directUrl: string;
  videoId: string;
  ytTitle: string;
  durationSec: number;
  mimeType: string;
  boundedRange: boolean;
  bitrateKbps?: number;
  codec?: string;
  httpHeaders?: { userAgent?: string; referer?: string; origin?: string };
}
const ytdlpDirectStreamCache = new Map<string, { data: YtDlpDirectStreamInfo; cachedAt: number }>();
const ytdlpDirectInFlight = new Map<string, Promise<YtDlpDirectStreamInfo | null>>();

export function getLastYtDlpError(): string {
  return lastYtDlpError;
}

export function getYtDlpDiagnostics(): BinaryDiagnostics {
  return diagnostics;
}

export function getAudioCacheDir(): string {
  return CACHE_DIR;
}

export function makeTrackHash(artist: string, title: string): string {
  const norm = normalizeTrackKey(artist, title);
  return crypto.createHash('sha1').update(norm).digest('hex').slice(0, 16);
}

function isPrivateHost(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (lower === 'localhost' || lower.endsWith('.local') || lower === 'metadata.google.internal') {
    return true;
  }
  const ipVer = net.isIP(lower);
  if (ipVer === 4) {
    const p = lower.split('.').map(Number);
    if (p[0] === 127 || p[0] === 10 || p[0] === 0) return true;
    if (p[0] === 169 && p[1] === 254) return true;
    if (p[0] === 172 && p[1] >= 16 && p[1] <= 31) return true;
    if (p[0] === 192 && p[1] === 168) return true;
  } else if (ipVer === 6) {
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

function isSafeHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    if (isPrivateHost(parsed.hostname)) return false;
    return true;
  } catch {
    return false;
  }
}

async function runQuickVersion(bin: string, args: string[]): Promise<string | null> {
  try {
    const res = await runTrackedProcess(bin, args, { timeoutMs: 3500 });
    if (res.exitCode !== 0 && !res.stdout.trim()) return null;
    const firstLine = res.stdout.split(/\r?\n/)[0]?.trim() || '';
    return firstLine || 'ok';
  } catch {
    return null;
  }
}

export async function detectBinaries(): Promise<BinaryDiagnostics> {
  const [ytdlpVer, ffmpegVer, denoVer, nodeVer] = await Promise.all([
    runQuickVersion('yt-dlp', ['--version']),
    runQuickVersion('ffmpeg', ['-version']),
    runQuickVersion('deno', ['--version']),
    runQuickVersion('node', ['--version']),
  ]);

  let jsRuntime: 'node' | 'deno' | 'none' = 'none';
  let jsRuntimeVersion = '';
  if (denoVer) {
    jsRuntime = 'deno';
    jsRuntimeVersion = denoVer.replace(/^deno\s+/i, '');
  } else if (nodeVer) {
    jsRuntime = 'node';
    jsRuntimeVersion = nodeVer;
  }

  diagnostics = {
    ytdlpInstalled: Boolean(ytdlpVer),
    ytdlpVersion: ytdlpVer || '',
    ffmpegInstalled: Boolean(ffmpegVer),
    ffmpegVersion: ffmpegVer ? ffmpegVer.split(' ').slice(0, 3).join(' ') : '',
    jsRuntime,
    jsRuntimeVersion,
    checkedAt: Date.now(),
  };
  return diagnostics;
}

export async function updateYtDlpBinary(): Promise<{
  ok: boolean;
  version: string;
  message: string;
}> {
  if (!diagnostics.ytdlpInstalled) {
    await detectBinaries();
    if (!diagnostics.ytdlpInstalled) {
      return {
        ok: false,
        version: '',
        message: `yt-dlp не найден. Установите командой: ${YTDLP_INSTALL_HINT}`,
      };
    }
  }
  try {
    const res = await runTrackedProcess('yt-dlp', ['-U'], { timeoutMs: 25000 });
    await detectBinaries();
    const out = `${res.stdout} ${res.stderr}`.trim();
    if (res.exitCode === 0) {
      return {
        ok: true,
        version: diagnostics.ytdlpVersion,
        message: out.includes('up to date')
          ? `yt-dlp актуален (${diagnostics.ytdlpVersion})`
          : `yt-dlp обновлён до ${diagnostics.ytdlpVersion}`,
      };
    }
    return {
      ok: false,
      version: diagnostics.ytdlpVersion,
      message: out.slice(0, 180) || 'Не удалось обновить yt-dlp',
    };
  } catch (err) {
    return {
      ok: false,
      version: diagnostics.ytdlpVersion,
      message: err instanceof Error ? err.message : 'Ошибка обновления yt-dlp',
    };
  }
}

export async function initYtDlpAndCache(maxMb?: number): Promise<void> {
  if (typeof maxMb === 'number' && maxMb >= 256 && maxMb <= 8192) {
    cacheMaxMb = maxMb;
  }
  await fsp.mkdir(CACHE_DIR, { recursive: true });
  if (fs.existsSync(CACHE_INDEX_FILE)) {
    try {
      const raw = await fsp.readFile(CACHE_INDEX_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Record<string, CachedAudioEntry>;
      const valid: Record<string, CachedAudioEntry> = {};
      for (const [k, entry] of Object.entries(parsed)) {
        const filePath = path.join(CACHE_DIR, entry.fileName);
        if (entry.fileName && fs.existsSync(filePath)) {
          const stat = fs.statSync(filePath);
          if (stat.size > MIN_VALID_AUDIO_BYTES) {
            valid[k] = entry;
          }
        }
      }
      cacheIndex = valid;
    } catch {
      cacheIndex = {};
    }
  }
  await enforceLruLimit();
  await detectBinaries();
}

export function setAudioCacheMaxMb(maxMb: number): void {
  if (Number.isFinite(maxMb) && maxMb >= 256 && maxMb <= 8192) {
    cacheMaxMb = Math.round(maxMb);
    void enforceLruLimit();
  }
}

export function getAudioCacheStats(): {
  count: number;
  bytes: number;
  maxMb: number;
  diagnostics: BinaryDiagnostics;
} {
  let bytes = 0;
  const entries = Object.values(cacheIndex);
  for (const e of entries) bytes += e.sizeBytes;
  return {
    count: entries.length,
    bytes,
    maxMb: cacheMaxMb,
    diagnostics,
  };
}

async function persistCacheIndex(): Promise<void> {
  await fsp.mkdir(CACHE_DIR, { recursive: true });
  const tmpFile = `${CACHE_INDEX_FILE}.${process.pid}.${Date.now()}.tmp`;
  await fsp.writeFile(tmpFile, JSON.stringify(cacheIndex, null, 2), 'utf8');
  await fsp.rename(tmpFile, CACHE_INDEX_FILE);
}

function schedulePersistCacheIndex(): void {
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    void persistCacheIndex().catch(() => undefined);
  }, 500);
}

async function enforceLruLimit(): Promise<void> {
  const maxBytes = cacheMaxMb * 1024 * 1024;
  const entries = Object.values(cacheIndex);
  const { keep, evict } = computeLruEvictions(entries, maxBytes);
  if (evict.length === 0) return;

  const nextIndex: Record<string, CachedAudioEntry> = {};
  for (const item of keep) {
    nextIndex[item.key] = item;
  }
  cacheIndex = nextIndex;

  for (const item of evict) {
    const filePath = path.resolve(CACHE_DIR, item.fileName);
    if (filePath.startsWith(CACHE_DIR + path.sep)) {
      await fsp.unlink(filePath).catch(() => undefined);
    }
  }
  await persistCacheIndex().catch(() => undefined);
}

export async function clearDiskAudioCache(): Promise<{ cleared: number }> {
  const entries = Object.values(cacheIndex);
  cacheIndex = {};
  ytdlpDirectStreamCache.clear();
  for (const item of entries) {
    const filePath = path.resolve(CACHE_DIR, item.fileName);
    if (filePath.startsWith(CACHE_DIR + path.sep)) {
      await fsp.unlink(filePath).catch(() => undefined);
    }
  }
  await persistCacheIndex().catch(() => undefined);
  return { cleared: entries.length };
}

export function getCachedAudioEntry(artist: string, title: string): CachedAudioEntry | null {
  const key = makeTrackHash(artist, title);
  const entry = cacheIndex[key];
  if (!entry) return null;
  const filePath = path.resolve(CACHE_DIR, entry.fileName);
  if (!filePath.startsWith(CACHE_DIR + path.sep) || !fs.existsSync(filePath)) {
    delete cacheIndex[key];
    schedulePersistCacheIndex();
    return null;
  }
  try {
    const stat = fs.statSync(filePath);
    if (stat.size <= MIN_VALID_AUDIO_BYTES) {
      fs.unlinkSync(filePath);
      delete cacheIndex[key];
      schedulePersistCacheIndex();
      return null;
    }
  } catch {
    return null;
  }
  entry.lastAccessedAt = Date.now();
  schedulePersistCacheIndex();
  return entry;
}

export async function registerExternalAudioCacheFile(params: {
  artist: string;
  title: string;
  fileName: string;
  videoId?: string;
  ytTitle?: string;
  mimeType: string;
  sizeBytes: number;
  durationSec: number;
}): Promise<CachedAudioEntry | null> {
  if (params.sizeBytes <= MIN_VALID_AUDIO_BYTES) return null;
  const fullPath = path.resolve(CACHE_DIR, params.fileName);
  if (!fullPath.startsWith(CACHE_DIR + path.sep) || !fs.existsSync(fullPath)) {
    return null;
  }
  const key = makeTrackHash(params.artist, params.title);
  const entry: CachedAudioEntry = {
    key,
    trackKey: normalizeTrackKey(params.artist, params.title),
    artist: params.artist,
    title: params.title,
    videoId: params.videoId || '',
    ytTitle: params.ytTitle || `${params.artist} — ${params.title}`,
    fileName: params.fileName,
    mimeType: params.mimeType,
    sizeBytes: params.sizeBytes,
    durationSec: params.durationSec,
    createdAt: Date.now(),
    lastAccessedAt: Date.now(),
  };
  cacheIndex[key] = entry;
  await enforceLruLimit();
  await persistCacheIndex();
  return entry;
}

const EXT_BY_MIME: Record<string, string> = {
  'audio/mp4': '.m4a',
  'audio/mpeg': '.mp3',
  'audio/webm': '.webm',
  'audio/ogg': '.ogg',
  'audio/aac': '.aac',
  'audio/wav': '.wav',
  'audio/flac': '.flac',
};

export async function writeBufferToDiskAudioCache(params: {
  artist: string;
  title: string;
  videoId?: string;
  ytTitle?: string;
  mimeType: string;
  durationSec: number;
  buffer: Buffer;
}): Promise<CachedAudioEntry | null> {
  if (!params.buffer || params.buffer.byteLength <= MIN_VALID_AUDIO_BYTES) return null;
  const cleanMime = (params.mimeType || 'audio/mp4').split(';')[0].trim().toLowerCase();
  const ext = EXT_BY_MIME[cleanMime] || '.m4a';
  const key = makeTrackHash(params.artist, params.title);
  if (cacheIndex[key]) {
    return getCachedAudioEntry(params.artist, params.title);
  }
  await fsp.mkdir(CACHE_DIR, { recursive: true });
  const fileName = `${key}${ext}`;
  const fullPath = path.resolve(CACHE_DIR, fileName);
  const tmpPath = `${fullPath}.${process.pid}.${Date.now()}.tmp`;
  await fsp.writeFile(tmpPath, params.buffer);
  await fsp.rename(tmpPath, fullPath);
  return registerExternalAudioCacheFile({
    artist: params.artist,
    title: params.title,
    fileName,
    videoId: params.videoId,
    ytTitle: params.ytTitle,
    mimeType: cleanMime,
    sizeBytes: params.buffer.byteLength,
    durationSec: params.durationSec,
  });
}

export function streamCachedAudioFile(trackKeyHash: string, req: Request, res: Response): void {
  if (!/^[a-f0-9]{16,40}$/i.test(trackKeyHash)) {
    res.status(400).send('Invalid track cache key');
    return;
  }
  const entry = cacheIndex[trackKeyHash];
  if (!entry) {
    res.status(404).send('Cached audio not found');
    return;
  }
  const filePath = path.resolve(CACHE_DIR, entry.fileName);
  if (!filePath.startsWith(CACHE_DIR + path.sep)) {
    res.status(403).send('Forbidden');
    return;
  }

  let stat: fs.Stats;
  try {
    stat = fs.statSync(filePath);
  } catch {
    delete cacheIndex[trackKeyHash];
    schedulePersistCacheIndex();
    res.status(404).send('Audio file missing');
    return;
  }

  entry.lastAccessedAt = Date.now();
  schedulePersistCacheIndex();

  const total = stat.size;
  const rangeHeader = req.headers.range;
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Type', entry.mimeType || 'audio/mp4');
  res.setHeader('Cache-Control', 'public, max-age=86400');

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
    const stream = fs.createReadStream(filePath, { start, end });
    stream.on('error', () => {
      if (!res.headersSent) res.status(500).end();
    });
    res.on('close', () => stream.destroy());
    stream.pipe(res);
    return;
  }

  res.status(200);
  res.setHeader('Content-Length', String(total));
  const stream = fs.createReadStream(filePath);
  stream.on('error', () => {
    if (!res.headersSent) res.status(500).end();
  });
  res.on('close', () => stream.destroy());
  stream.pipe(res);
}

function buildYtDlpBaseFlags(options?: { includeRemoteEjs?: boolean; poToken?: string }): string[] {
  const flags: string[] = ['--force-ipv4', '--socket-timeout', '6'];

  if (diagnostics.jsRuntime === 'deno') {
    flags.push('--js-runtimes', 'deno');
  } else if (diagnostics.jsRuntime === 'node') {
    flags.push('--js-runtimes', 'node');
  }

  if (options?.includeRemoteEjs && diagnostics.jsRuntime !== 'none') {
    flags.push('--remote-components', 'ejs:github');
  }

  const cookiePath = getYoutubeCookiesFilePath();
  if (cookiePath) {
    flags.push('--cookies', cookiePath);
  } else {
    const browser = getEffectiveBrowserCookiesSource();
    if (browser) {
      flags.push('--cookies-from-browser', browser);
    }
  }

  if (options?.poToken) {
    const safeToken = options.poToken.replace(/[^A-Za-z0-9._-]/g, '');
    if (safeToken) {
      flags.push('--extractor-args', `youtube:player_client=web_safari,mweb;po_token=web+${safeToken}`);
    }
  }

  return flags;
}

function classifyYtDlpFailure(rawText: string): string {
  const lower = rawText.toLowerCase();
  if (lower.includes('sign in') || lower.includes('bot') || lower.includes('cookies')) {
    return 'Bot check / Sign in (загрузите cookies.txt или выберите браузер в Настройках)';
  }
  if (lower.includes('age') || lower.includes('explicit')) {
    return 'Возрастное ограничение YouTube (нужны cookies)';
  }
  if (lower.includes('403')) {
    return 'YouTube отклонил поток (HTTP 403)';
  }
  if (lower.includes('timeout') || lower.includes('timed out')) {
    return 'Таймаут yt-dlp';
  }
  return 'yt-dlp не смог получить поток';
}

async function execYtDlpSingleShot(
  argsWithoutBase: string[],
  timeoutMs: number,
  options?: { signal?: AbortSignal; poToken?: string }
): Promise<string> {
  const firstArgs = [...buildYtDlpBaseFlags({ poToken: options?.poToken }), ...argsWithoutBase];
  const res = await runTrackedProcess('yt-dlp', firstArgs, {
    timeoutMs,
    maxBufferBytes: 12 * 1024 * 1024,
    signal: options?.signal,
  });

  if (res.exitCode === 0 && res.stdout.trim()) {
    lastYtDlpError = '';
    return res.stdout;
  }

  // Only retry once with --remote-components ejs:github if failure actually indicates challenge/ejs
  const errLower = (res.stderr || '').toLowerCase();
  if (
    !options?.signal?.aborted &&
    diagnostics.jsRuntime !== 'none' &&
    (errLower.includes('ejs') || errLower.includes('challenge') || errLower.includes('nsig'))
  ) {
    const retryArgs = [
      ...buildYtDlpBaseFlags({ includeRemoteEjs: true, poToken: options?.poToken }),
      ...argsWithoutBase,
    ];
    const retryRes = await runTrackedProcess('yt-dlp', retryArgs, {
      timeoutMs,
      maxBufferBytes: 12 * 1024 * 1024,
      signal: options?.signal,
    });
    if (retryRes.exitCode === 0 && retryRes.stdout.trim()) {
      lastYtDlpError = '';
      return retryRes.stdout;
    }
    lastYtDlpError = classifyYtDlpFailure(retryRes.stderr || res.stderr || 'yt-dlp error');
    throw new Error(lastYtDlpError);
  }

  lastYtDlpError = classifyYtDlpFailure(res.stderr || 'yt-dlp error');
  throw new Error(lastYtDlpError);
}

interface YtDlpJsonItem {
  id?: string;
  title?: string;
  channel?: string;
  uploader?: string;
  duration?: number;
  webpage_url?: string;
  thumbnail?: string;
  url?: string;
  ext?: string;
  abr?: number;
  acodec?: string;
  http_headers?: Record<string, string>;
}

export async function searchStudioCandidatesWithYtDlp(
  artist: string,
  title: string,
  expectedDurationSec = 0,
  signal?: AbortSignal
): Promise<YouTubeCandidate[]> {
  if (!diagnostics.ytdlpInstalled || signal?.aborted) return [];

  const queries = generateSearchQueries({ artist, title });
  const query = queries[0] || `${artist} - ${title} official audio`;
  try {
    const stdout = await execYtDlpSingleShot(
      [
        '--dump-json',
        '--skip-download',
        '--no-playlist',
        '--no-warnings',
        '--ignore-errors',
        `ytsearch5:${query}`,
      ],
      9500,
      { signal }
    );

    const parsed: { candidate: YouTubeCandidate; score: number }[] = [];
    for (const line of stdout.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('{')) continue;
      try {
        const raw = JSON.parse(trimmed) as YtDlpJsonItem;
        if (!raw.id || !raw.title) continue;
        const channelTitle = raw.channel || raw.uploader || 'YouTube Music';
        const durationSec = typeof raw.duration === 'number' ? Math.round(raw.duration) : 0;
        const legacyScore = scoreYouTubeStudioCandidate({
          targetArtist: artist,
          targetTitle: title,
          expectedDurationSec,
          candidateTitle: raw.title,
          candidateChannel: channelTitle,
          candidateDurationSec: durationSec,
        });
        const newMatch = scoreCandidateMatch({
          title: raw.title,
          artistOrChannel: channelTitle,
          durationSec,
          targetArtist: artist,
          targetTitle: title,
          targetDurationSec: expectedDurationSec,
          isOfficialTopic: channelTitle.toLowerCase().endsWith('- topic'),
        });
        const bestScore = Math.max(legacyScore, newMatch.rejected ? -100 : newMatch.score);
        if (bestScore >= 38 && !newMatch.rejectReason?.startsWith('unwanted_')) {
          parsed.push({
            score: bestScore,
            candidate: {
              videoId: raw.id,
              title: raw.title,
              channelTitle,
              durationSec: durationSec || expectedDurationSec || 210,
              score: bestScore,
              thumbnailUrl: raw.thumbnail,
            },
          });
        }
      } catch {
        // skip malformed json line
      }
    }

    parsed.sort((a, b) => b.score - a.score);
    return parsed.map((p) => p.candidate);
  } catch {
    return [];
  }
}

export async function downloadAndCacheViaYtDlp(params: {
  artist: string;
  title: string;
  expectedDurationSec?: number;
  explicitVideoId?: string;
}): Promise<CachedAudioEntry | null> {
  if (!diagnostics.ytdlpInstalled) return null;

  const { artist, title, expectedDurationSec = 0, explicitVideoId } = params;
  const key = makeTrackHash(artist, title);

  const existing = cacheIndex[key];
  if (existing && (!explicitVideoId || existing.videoId === explicitVideoId)) {
    const fullPath = path.resolve(CACHE_DIR, existing.fileName);
    if (fs.existsSync(fullPath)) {
      const stat = fs.statSync(fullPath);
      if (stat.size > MIN_VALID_AUDIO_BYTES) {
        existing.lastAccessedAt = Date.now();
        schedulePersistCacheIndex();
        return existing;
      }
    }
  }

  const inflightKey = explicitVideoId ? `${key}:${explicitVideoId}` : key;
  const inflight = inFlightResolutions.get(inflightKey);
  if (inflight) return inflight;

  const task = (async (): Promise<CachedAudioEntry | null> => {
    try {
      await fsp.mkdir(CACHE_DIR, { recursive: true });

      let targetVideoId = explicitVideoId;
      let targetTitle = `${artist} — ${title}`;
      let targetDuration = expectedDurationSec > 45 ? expectedDurationSec : 210;

      if (!targetVideoId) {
        const candidates = await searchStudioCandidatesWithYtDlp(
          artist,
          title,
          expectedDurationSec
        );
        if (candidates.length === 0) return null;
        targetVideoId = candidates[0].videoId;
        targetTitle = candidates[0].title;
        targetDuration = candidates[0].durationSec || targetDuration;
      }

      if (!/^[A-Za-z0-9_-]{11}$/.test(targetVideoId)) return null;

      if (cacheIndex[key]) {
        const oldPath = path.resolve(CACHE_DIR, cacheIndex[key].fileName);
        await fsp.unlink(oldPath).catch(() => undefined);
      }

      const outputTemplate = path.join(CACHE_DIR, `${key}.%(ext)s`);
      const watchUrl = `https://www.youtube.com/watch?v=${targetVideoId}`;

      await execYtDlpSingleShot(
        [
          '-f',
          'bestaudio[ext=m4a]/bestaudio[ext=webm]/bestaudio',
          '--no-playlist',
          '--no-part',
          '--no-warnings',
          '-o',
          outputTemplate,
          watchUrl,
        ],
        35000
      );

      const files = await fsp.readdir(CACHE_DIR);
      const matchedFile = files.find((f) => f.startsWith(`${key}.`) && !f.endsWith('.part'));
      if (!matchedFile) return null;

      const fullPath = path.resolve(CACHE_DIR, matchedFile);
      const stat = await fsp.stat(fullPath);
      const ext = path.extname(matchedFile).toLowerCase();
      const mimeType = MIME_BY_EXT[ext];

      if (!mimeType || stat.size <= MIN_VALID_AUDIO_BYTES) {
        await fsp.unlink(fullPath).catch(() => undefined);
        return null;
      }

      const entry: CachedAudioEntry = {
        key,
        trackKey: normalizeTrackKey(artist, title),
        artist,
        title,
        videoId: targetVideoId,
        ytTitle: targetTitle,
        fileName: matchedFile,
        mimeType,
        sizeBytes: stat.size,
        durationSec: targetDuration,
        createdAt: Date.now(),
        lastAccessedAt: Date.now(),
      };

      cacheIndex[key] = entry;
      await enforceLruLimit();
      await persistCacheIndex();
      return entry;
    } catch {
      return null;
    } finally {
      inFlightResolutions.delete(inflightKey);
    }
  })();

  inFlightResolutions.set(inflightKey, task);
  return task;
}

export async function downloadUrlToCacheViaYtDlp(params: {
  artist: string;
  title: string;
  sourceUrl: string;
  durationSec?: number;
  displayTitle?: string;
}): Promise<CachedAudioEntry | null> {
  if (!diagnostics.ytdlpInstalled) return null;
  if (!isSafeHttpUrl(params.sourceUrl)) return null;

  const { artist, title, sourceUrl, durationSec = 180, displayTitle } = params;
  const key = makeTrackHash(artist, title);
  const inflightKey = `url:${key}`;
  const inflight = inFlightResolutions.get(inflightKey);
  if (inflight) return inflight;

  const task = (async (): Promise<CachedAudioEntry | null> => {
    try {
      await fsp.mkdir(CACHE_DIR, { recursive: true });
      if (cacheIndex[key]) {
        const oldPath = path.resolve(CACHE_DIR, cacheIndex[key].fileName);
        await fsp.unlink(oldPath).catch(() => undefined);
      }

      const outputTemplate = path.join(CACHE_DIR, `${key}.%(ext)s`);
      const res = await runTrackedProcess(
        'yt-dlp',
        [
          '-f',
          'bestaudio[ext=mp3]/bestaudio[ext=m4a]/bestaudio',
          '--socket-timeout',
          '6',
          '--no-playlist',
          '--no-part',
          '--no-warnings',
          '-o',
          outputTemplate,
          sourceUrl,
        ],
        { timeoutMs: 30000, maxBufferBytes: 8 * 1024 * 1024 }
      );
      if (res.exitCode !== 0) return null;

      const files = await fsp.readdir(CACHE_DIR);
      const matchedFile = files.find((f) => f.startsWith(`${key}.`) && !f.endsWith('.part'));
      if (!matchedFile) return null;

      const fullPath = path.resolve(CACHE_DIR, matchedFile);
      const stat = await fsp.stat(fullPath);
      const ext = path.extname(matchedFile).toLowerCase();
      const mimeType = MIME_BY_EXT[ext];
      if (!mimeType || stat.size <= MIN_VALID_AUDIO_BYTES) {
        await fsp.unlink(fullPath).catch(() => undefined);
        return null;
      }

      return await registerExternalAudioCacheFile({
        artist,
        title,
        fileName: matchedFile,
        ytTitle: displayTitle || `${artist} — ${title}`,
        mimeType,
        sizeBytes: stat.size,
        durationSec,
      });
    } catch {
      return null;
    } finally {
      inFlightResolutions.delete(inflightKey);
    }
  })();

  inFlightResolutions.set(inflightKey, task);
  return task;
}

export async function searchAndCacheSoundCloudViaYtDlp(
  artist: string,
  title: string,
  expectedDurationSec = 0
): Promise<CachedAudioEntry | null> {
  if (!diagnostics.ytdlpInstalled) return null;

  const cached = getCachedAudioEntry(artist, title);
  if (cached) return cached;

  try {
    const query = `${artist} - ${title}`.trim();
    const res = await runTrackedProcess(
      'yt-dlp',
      [
        '--dump-json',
        '--skip-download',
        '--socket-timeout',
        '6',
        '--no-playlist',
        '--no-warnings',
        '--ignore-errors',
        `scsearch5:${query}`,
      ],
      { timeoutMs: 10000, maxBufferBytes: 8 * 1024 * 1024 }
    );
    if (res.exitCode !== 0 && !res.stdout.trim()) return null;

    const scored: { item: YtDlpJsonItem; score: number }[] = [];
    for (const line of res.stdout.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('{')) continue;
      try {
        const raw = JSON.parse(trimmed) as YtDlpJsonItem;
        if (!raw.webpage_url || !raw.title) continue;
        const durSec = typeof raw.duration === 'number' ? Math.round(raw.duration) : 0;
        if (durSec <= 45) continue;
        const score = scoreSoundCloudCandidate({
          targetArtist: artist,
          targetTitle: title,
          expectedDurationSec,
          candidateTitle: raw.title,
          candidateUploader: raw.uploader || raw.channel || '',
          candidateDurationSec: durSec,
        });
        if (score >= 55) {
          scored.push({ item: raw, score });
        }
      } catch {
        // skip
      }
    }

    scored.sort((a, b) => b.score - a.score);
    for (const cand of scored.slice(0, 2)) {
      if (!cand.item.webpage_url) continue;
      const entry = await downloadUrlToCacheViaYtDlp({
        artist,
        title,
        sourceUrl: cand.item.webpage_url,
        durationSec: Math.round(cand.item.duration || 180),
        displayTitle: cand.item.title,
      });
      if (entry) return entry;
    }
    return null;
  } catch {
    return null;
  }
}

export async function resolveDirectStreamUrlWithYtDlp(params: {
  artist: string;
  title: string;
  expectedDurationSec?: number;
  explicitVideoId?: string;
  poToken?: string;
  signal?: AbortSignal;
}): Promise<YtDlpDirectStreamInfo | null> {
  if (!diagnostics.ytdlpInstalled || params.signal?.aborted) return null;

  const { artist, title, expectedDurationSec = 0, explicitVideoId, poToken, signal } = params;
  const cacheKey = explicitVideoId ? `vid:${explicitVideoId}` : `q:${normalizeTrackKey(artist, title)}`;

  const cached = ytdlpDirectStreamCache.get(cacheKey);
  if (cached && Date.now() - cached.cachedAt < YTDLP_STREAM_CACHE_TTL_MS) {
    return cached.data;
  }

  const inflight = ytdlpDirectInFlight.get(cacheKey);
  if (inflight) return inflight;

  const task = (async (): Promise<YtDlpDirectStreamInfo | null> => {
    try {
      let targetVideoId = explicitVideoId;
      let targetTitle = `${artist} — ${title}`;
      let targetDuration = expectedDurationSec > 45 ? expectedDurationSec : 210;

      if (!targetVideoId) {
        const candidates = await searchStudioCandidatesWithYtDlp(
          artist,
          title,
          expectedDurationSec,
          signal
        );
        if (candidates.length === 0) return null;
        targetVideoId = candidates[0].videoId;
        targetTitle = candidates[0].title;
        targetDuration = candidates[0].durationSec || targetDuration;
      }

      if (!/^[A-Za-z0-9_-]{11}$/.test(targetVideoId) || signal?.aborted) return null;

      const watchUrl = `https://www.youtube.com/watch?v=${targetVideoId}`;
      const stdout = await execYtDlpSingleShot(
        [
          '--dump-single-json',
          '--skip-download',
          '-f',
          'bestaudio[ext=m4a]/bestaudio[ext=webm]/bestaudio',
          '--no-playlist',
          '--no-warnings',
          watchUrl,
        ],
        8500,
        { signal, poToken }
      );

      const raw = JSON.parse(stdout.trim()) as YtDlpJsonItem;
      const directUrl = raw.url || '';
      if (!directUrl || !isSafeHttpUrl(directUrl)) return null;

      const ext = raw.ext ? `.${raw.ext.toLowerCase()}` : '';
      let mimeType = (ext && MIME_BY_EXT[ext]) || 'audio/mp4';
      try {
        const parsed = new URL(directUrl);
        const mimeParam = parsed.searchParams.get('mime');
        if (mimeParam) mimeType = decodeURIComponent(mimeParam).split(';')[0];
      } catch {
        // keep ext mime
      }

      const hdrs = raw.http_headers || {};
      const userAgent = hdrs['User-Agent'] || hdrs['user-agent'];
      const referer = hdrs.Referer || hdrs.referer;
      const origin = hdrs.Origin || hdrs.origin;

      const info: YtDlpDirectStreamInfo = {
        directUrl,
        videoId: targetVideoId,
        ytTitle: raw.title || targetTitle,
        durationSec: typeof raw.duration === 'number' && raw.duration > 35 ? Math.round(raw.duration) : targetDuration,
        mimeType,
        boundedRange: isGoogleVideoUrl(directUrl),
        bitrateKbps: typeof raw.abr === 'number' && raw.abr > 0 ? Math.round(raw.abr) : 128,
        codec: (raw.acodec || (mimeType.includes('webm') ? 'OPUS' : 'AAC')).toUpperCase(),
        httpHeaders: { userAgent, referer, origin },
      };

      ytdlpDirectStreamCache.set(cacheKey, { data: info, cachedAt: Date.now() });
      return info;
    } catch {
      return null;
    } finally {
      ytdlpDirectInFlight.delete(cacheKey);
    }
  })();

  ytdlpDirectInFlight.set(cacheKey, task);
  return task;
}

export function triggerBackgroundCacheViaYtDlp(params: {
  artist: string;
  title: string;
  expectedDurationSec?: number;
  explicitVideoId?: string;
}): void {
  if (!diagnostics.ytdlpInstalled) return;
  void downloadAndCacheViaYtDlp(params).catch(() => undefined);
}
