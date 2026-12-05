import type { Request, Response } from 'express';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { PassThrough, Readable } from 'node:stream';
import {
  computeBoundedUpstreamChunkRange,
  normalizeTrackKey,
  resolveProxyHttpStatus,
} from '../utils/playbackMath';
import {
  getAudioCacheDir,
  getCachedAudioEntry,
  makeTrackHash,
  registerExternalAudioCacheFile,
} from './ytdlpService';

const MIN_COMPLETE_DISK_CACHE_BYTES = 16 * 1024;
const PREFETCH_HEAD_MAX_BYTES = 512 * 1024;
const PREFETCH_HEAD_TTL_MS = 10 * 60 * 1000;

export interface StreamCacheMetadata {
  artist: string;
  title: string;
  ytTitle?: string;
  durationSec: number;
  videoId?: string;
  source?: string;
  bitrateKbps?: number;
  codec?: string;
}

export interface UpstreamProxySpec {
  cacheKey: string;
  upstreamUrl: string;
  mimeType: string;
  userAgent?: string;
  referer?: string;
  origin?: string;
  boundedRange?: boolean;
  metadata?: StreamCacheMetadata;
  onUpstreamRefresh?: () => Promise<UpstreamProxySpec | null>;
}

interface RamHeadBuffer {
  buffer: Buffer;
  contentType: string;
  totalSize?: number;
  updatedAt: number;
}

const activeTeeCacheKeys = new Set<string>();
const ramHeadBuffers = new Map<string, RamHeadBuffer>();

export function normalizeCacheTrackKey(artist: string, title: string): string {
  return normalizeTrackKey(artist, title);
}

export function extFromAudioMime(mimeType: string): string {
  const lower = (mimeType || '').toLowerCase();
  if (lower.includes('flac')) return 'flac';
  if (lower.includes('webm') || lower.includes('opus')) return 'webm';
  if (lower.includes('ogg')) return 'ogg';
  if (lower.includes('mp4') || lower.includes('aac') || lower.includes('m4a')) return 'm4a';
  if (lower.includes('wav')) return 'wav';
  return 'mp3';
}

export function audioMimeFromExt(extOrFile: string): string {
  const lower = (extOrFile || '').toLowerCase();
  if (lower.endsWith('.flac')) return 'audio/flac';
  if (lower.endsWith('.webm') || lower.endsWith('.opus')) return 'audio/webm';
  if (lower.endsWith('.ogg')) return 'audio/ogg';
  if (lower.endsWith('.m4a') || lower.endsWith('.mp4')) return 'audio/mp4';
  if (lower.endsWith('.wav')) return 'audio/wav';
  return 'audio/mpeg';
}

export function resolveSafeCacheFilePath(fileName: string): string | null {
  try {
    const clean = path.basename(fileName);
    if (!clean || clean !== fileName) return null;
    const cacheDir = getAudioCacheDir();
    const base = path.resolve(cacheDir);
    const full = path.resolve(cacheDir, clean);
    if (!full.startsWith(base + path.sep)) return null;
    return full;
  } catch {
    return null;
  }
}

export function isSafePublicMediaUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '0.0.0.0' ||
      host === '169.254.169.254' ||
      host === 'metadata.google.internal' ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      return false;
    }
    const ipV = net.isIP(host);
    if (ipV === 4) {
      const p = host.split('.').map(Number);
      if (p[0] === 10 || p[0] === 127 || p[0] === 0) return false;
      if (p[0] === 169 && p[1] === 254) return false;
      if (p[0] === 172 && p[1] >= 16 && p[1] <= 31) return false;
      if (p[0] === 192 && p[1] === 168) return false;
    } else if (ipV === 6) {
      if (
        host === '::1' ||
        host === '::' ||
        host.startsWith('fc') ||
        host.startsWith('fd') ||
        host.startsWith('fe80:')
      ) {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

export async function cleanupStalePartFiles(): Promise<void> {
  try {
    const cacheDir = getAudioCacheDir();
    await fsp.mkdir(cacheDir, { recursive: true });
    const files = await fsp.readdir(cacheDir).catch(() => [] as string[]);
    await Promise.all(
      files
        .filter((f) => f.endsWith('.part') || f.endsWith('.tmp'))
        .map((f) => {
          const safe = resolveSafeCacheFilePath(f);
          return safe ? fsp.rm(safe, { force: true }).catch(() => undefined) : Promise.resolve();
        })
    );
  } catch {
    // non-fatal cleanup failure
  }
}

export function clearRamHeadBuffers(): void {
  ramHeadBuffers.clear();
}

export function parseHttpRangeHeader(
  rangeHeader: string | undefined,
  totalSize?: number
): { start: number; end?: number; explicit: boolean } {
  if (!rangeHeader) {
    return { start: 0, explicit: false };
  }
  const match = /^bytes=(\d+)-(\d*)$/i.exec(rangeHeader.trim());
  if (!match) {
    return { start: 0, explicit: false };
  }
  const start = Math.max(0, Number.parseInt(match[1], 10) || 0);
  const endRaw = match[2] ? Number.parseInt(match[2], 10) : undefined;
  const end =
    typeof endRaw === 'number' && Number.isFinite(endRaw) && endRaw >= start
      ? typeof totalSize === 'number' && totalSize > 0
        ? Math.min(endRaw, totalSize - 1)
        : endRaw
      : undefined;
  return { start, end, explicit: true };
}

export function streamDiskFileWithRange(
  req: Request,
  res: Response,
  filePath: string,
  mimeType: string
): void {
  const resolved = path.resolve(filePath);
  if (!fs.existsSync(resolved)) {
    res.status(404).end();
    return;
  }
  const stat = fs.statSync(resolved);
  const total = stat.size;
  const resolvedMime = mimeType || audioMimeFromExt(resolved);
  const rangeHeader = req.headers.range;

  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Type', resolvedMime);
  res.setHeader('Cache-Control', 'public, max-age=86400');

  if (rangeHeader) {
    const parsed = parseHttpRangeHeader(rangeHeader, total);
    if (parsed.start >= total) {
      res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
      return;
    }
    const start = Math.min(parsed.start, Math.max(0, total - 1));
    const end = parsed.end !== undefined ? Math.min(parsed.end, total - 1) : total - 1;
    const chunkLength = end - start + 1;

    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
    res.setHeader('Content-Length', String(chunkLength));

    const rs = fs.createReadStream(resolved, { start, end });
    res.on('close', () => {
      if (!res.writableFinished) rs.destroy();
    });
    rs.on('error', () => {
      if (!res.headersSent) res.status(500).end();
      else res.end();
    });
    rs.pipe(res);
    return;
  }

  res.status(200);
  res.setHeader('Content-Length', String(total));
  const rs = fs.createReadStream(resolved);
  res.on('close', () => {
    if (!res.writableFinished) rs.destroy();
  });
  rs.on('error', () => {
    if (!res.headersSent) res.status(500).end();
    else res.end();
  });
  rs.pipe(res);
}

function buildUpstreamRequestHeaders(
  spec: UpstreamProxySpec,
  rangeHeader?: string
): Record<string, string> {
  const headers: Record<string, string> = {
    'User-Agent':
      spec.userAgent ||
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    Accept: '*/*',
  };
  if (spec.referer) headers.Referer = spec.referer;
  if (spec.origin) headers.Origin = spec.origin;
  if (rangeHeader) {
    headers.Range = rangeHeader;
  } else if (spec.boundedRange) {
    headers.Range = 'bytes=0-';
  }
  return headers;
}

function parseContentRangeTotal(header: string | null): number | undefined {
  if (!header) return undefined;
  const m = /bytes\s+\d+-\d+\/(\d+)/i.exec(header);
  if (!m) return undefined;
  const n = Number.parseInt(m[1], 10);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

export async function prefetchUpstreamHeadToRam(
  spec: UpstreamProxySpec,
  bytesToWarm = PREFETCH_HEAD_MAX_BYTES,
  signal?: AbortSignal
): Promise<boolean> {
  try {
    if (!isSafePublicMediaUrl(spec.upstreamUrl)) return false;
    const existing = ramHeadBuffers.get(spec.cacheKey);
    if (existing && Date.now() - existing.updatedAt < PREFETCH_HEAD_TTL_MS) {
      return true;
    }

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5500);
    const onParentAbort = () => ctrl.abort();
    signal?.addEventListener('abort', onParentAbort, { once: true });

    try {
      const targetEnd = Math.max(65535, Math.min(bytesToWarm - 1, 1024 * 1024 - 1));
      const res = await fetch(spec.upstreamUrl, {
        headers: buildUpstreamRequestHeaders(spec, `bytes=0-${targetEnd}`),
        signal: ctrl.signal,
        redirect: 'follow',
      });
      if (!res.ok) return false;
      const ctype = (res.headers.get('content-type') || '').toLowerCase();
      if (ctype.includes('text/html') || ctype.includes('application/json')) return false;

      const arrBuf = await res.arrayBuffer();
      const buf = Buffer.from(arrBuf);
      if (buf.byteLength < 8192) return false;

      const totalSize =
        parseContentRangeTotal(res.headers.get('content-range')) ||
        (res.status === 200 ? Number(res.headers.get('content-length') || 0) || undefined : undefined);

      ramHeadBuffers.set(spec.cacheKey, {
        buffer: buf,
        contentType: ctype.split(';')[0].trim() || spec.mimeType || 'audio/mp4',
        totalSize,
        updatedAt: Date.now(),
      });

      if (ramHeadBuffers.size > 20) {
        const oldestKey = ramHeadBuffers.keys().next().value;
        if (oldestKey) ramHeadBuffers.delete(oldestKey);
      }
      return true;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onParentAbort);
    }
  } catch {
    return false;
  }
}

/**
 * True zero-buffering streaming proxy unified with ytdlpService LRU cache index:
 * - Immediately serves from disk cache if already persisted.
 * - Serves bytes=0- head hit from RAM buffer if pre-warmed.
 * - Otherwise pipes upstream Readable.fromWeb() directly to HTTP response on the very first byte.
 * - If upstream returns 403/410 (e.g. expired googlevideo link), optionally invokes onUpstreamRefresh.
 * - For Range requests starting at byte 0 (unbounded / full playback), runs a PassThrough Tee-stream
 *   to `.data/audio-cache/<key>.<ext>.part` -> atomic rename & registerExternalAudioCacheFile on EOF.
 */
export async function streamUpstreamWithTeeProxy(
  req: Request,
  res: Response,
  initialSpec: UpstreamProxySpec
): Promise<void> {
  let spec = initialSpec;

  // 1. Check completed disk cache first
  if (spec.metadata?.artist && spec.metadata?.title) {
    const cached = getCachedAudioEntry(spec.metadata.artist, spec.metadata.title);
    if (cached) {
      const fullPath = resolveSafeCacheFilePath(cached.fileName);
      if (fullPath && fs.existsSync(fullPath)) {
        streamDiskFileWithRange(req, res, fullPath, cached.mimeType);
        return;
      }
    }
  }

  if (!isSafePublicMediaUrl(spec.upstreamUrl)) {
    res.status(403).json({ error: 'Blocked upstream media URL' });
    return;
  }

  const reqRange = req.headers.range;
  const parsedRange = parseHttpRangeHeader(reqRange);

  // 2. Serve prefetched first chunk from RAM immediately (zero upstream latency)
  const headHit = ramHeadBuffers.get(spec.cacheKey);
  if (
    headHit &&
    Date.now() - headHit.updatedAt < PREFETCH_HEAD_TTL_MS &&
    parsedRange.start === 0 &&
    parsedRange.end !== undefined &&
    parsedRange.end < headHit.buffer.byteLength
  ) {
    const slice = headHit.buffer.subarray(0, parsedRange.end + 1);
    const total = headHit.totalSize || headHit.buffer.byteLength;
    res.status(206);
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', headHit.contentType);
    res.setHeader('Content-Range', `bytes 0-${parsedRange.end}/${total}`);
    res.setHeader('Content-Length', String(slice.byteLength));
    res.end(slice);
    return;
  }

  const upstreamController = new AbortController();
  let clientClosed = false;

  let rangeToSend = reqRange
    ? reqRange
    : spec.boundedRange
    ? 'bytes=0-'
    : undefined;

  if (spec.boundedRange && reqRange && parsedRange.explicit && parsedRange.end === undefined) {
    const bounded = computeBoundedUpstreamChunkRange(parsedRange.start, undefined, undefined);
    rangeToSend = `bytes=${bounded.start}-${bounded.end}`;
  }

  const openUpstream = async (targetSpec: UpstreamProxySpec): Promise<globalThis.Response> =>
    fetch(targetSpec.upstreamUrl, {
      headers: buildUpstreamRequestHeaders(targetSpec, rangeToSend),
      signal: upstreamController.signal,
      redirect: 'follow',
    });

  let upstreamRes: globalThis.Response;
  try {
    upstreamRes = await openUpstream(spec);
    if (
      (upstreamRes.status === 403 || upstreamRes.status === 410) &&
      spec.onUpstreamRefresh &&
      !clientClosed
    ) {
      await upstreamRes.body?.cancel().catch(() => undefined);
      const refreshed = await spec.onUpstreamRefresh().catch(() => null);
      if (refreshed && isSafePublicMediaUrl(refreshed.upstreamUrl)) {
        spec = refreshed;
        upstreamRes = await openUpstream(spec);
      }
    }
  } catch (err) {
    if (!res.headersSent) {
      const msg = err instanceof Error ? err.message : 'Upstream fetch failed';
      res.status(502).json({ error: msg });
    }
    return;
  }

  if (!upstreamRes.ok || !upstreamRes.body) {
    await upstreamRes.body?.cancel().catch(() => undefined);
    if (!res.headersSent) {
      res.status(upstreamRes.status >= 400 ? upstreamRes.status : 502).end();
    }
    return;
  }

  const upstreamMime =
    (upstreamRes.headers.get('content-type') || '').split(';')[0].trim() ||
    spec.mimeType ||
    'audio/mp4';

  if (upstreamMime.includes('text/html') || upstreamMime.includes('application/json')) {
    upstreamController.abort();
    await upstreamRes.body.cancel().catch(() => undefined);
    if (!res.headersSent) res.status(502).end();
    return;
  }

  const contentRange = upstreamRes.headers.get('content-range');
  const contentLength = upstreamRes.headers.get('content-length');
  const statusToSend = resolveProxyHttpStatus(upstreamRes.status, Boolean(contentRange));

  res.status(statusToSend);
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Content-Type', upstreamMime);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'no-store');
  if (contentRange) res.setHeader('Content-Range', contentRange);
  if (contentLength) res.setHeader('Content-Length', contentLength);

  // Only Tee-cache full unbounded streams starting at byte 0 when track metadata exists
  let expectedFullEnd = true;
  if (contentRange) {
    const crMatch = /bytes\s+0-(\d+)\/(\d+|\*)/i.exec(contentRange);
    if (!crMatch) {
      expectedFullEnd = false;
    } else if (crMatch[2] !== '*') {
      const endByte = Number(crMatch[1]);
      const totalByte = Number(crMatch[2]);
      if (Number.isFinite(endByte) && Number.isFinite(totalByte) && endByte + 1 < totalByte) {
        expectedFullEnd = false;
      }
    }
  }

  const shouldTee =
    parsedRange.start === 0 &&
    parsedRange.end === undefined &&
    expectedFullEnd &&
    Boolean(spec.metadata?.artist && spec.metadata?.title) &&
    !activeTeeCacheKeys.has(spec.cacheKey);

  let partPath: string | null = null;
  let finalPath: string | null = null;
  let finalFileName: string | null = null;
  let fileStream: fs.WriteStream | null = null;
  let teeStream: PassThrough | null = null;
  let bytesWritten = 0;

  if (shouldTee && spec.metadata) {
    const cacheDir = getAudioCacheDir();
    await fsp.mkdir(cacheDir, { recursive: true }).catch(() => undefined);
    const key = makeTrackHash(spec.metadata.artist, spec.metadata.title);
    const ext = extFromAudioMime(upstreamMime);
    finalFileName = `${key}.${ext}`;
    const candidateFinal = resolveSafeCacheFilePath(finalFileName);
    const candidatePart = resolveSafeCacheFilePath(`${key}.${ext}.${process.pid}.${Date.now()}.part`);

    if (candidateFinal && candidatePart && !fs.existsSync(candidateFinal)) {
      activeTeeCacheKeys.add(spec.cacheKey);
      partPath = candidatePart;
      finalPath = candidateFinal;
      fileStream = fs.createWriteStream(partPath);
      teeStream = new PassThrough();
      fileStream.on('error', () => {
        if (partPath) void fsp.rm(partPath, { force: true }).catch(() => undefined);
      });
    }
  }

  const nodeReadable = Readable.fromWeb(upstreamRes.body as Parameters<typeof Readable.fromWeb>[0]);
  let upstreamEndedCleanly = false;

  const cleanupOnAbort = () => {
    if (clientClosed || upstreamEndedCleanly || res.writableFinished) return;
    clientClosed = true;
    upstreamController.abort();
    nodeReadable.destroy();
    teeStream?.destroy();
    if (fileStream) {
      fileStream.destroy();
      if (partPath) void fsp.rm(partPath, { force: true }).catch(() => undefined);
    }
    activeTeeCacheKeys.delete(spec.cacheKey);
  };

  req.on('aborted', cleanupOnAbort);
  res.on('close', () => {
    if (!res.writableFinished && !upstreamEndedCleanly) cleanupOnAbort();
  });

  if (teeStream && fileStream && partPath && finalPath && finalFileName && spec.metadata) {
    const meta = spec.metadata;

    teeStream.on('data', (chunk: Buffer) => {
      bytesWritten += chunk.length;
    });

    teeStream.pipe(fileStream);
    nodeReadable.pipe(teeStream, { end: true });
    nodeReadable.pipe(res, { end: true });

    let finalized = false;
    const finalizeDiskCache = async () => {
      if (finalized) return;
      finalized = true;
      activeTeeCacheKeys.delete(spec.cacheKey);
      if (clientClosed || bytesWritten < MIN_COMPLETE_DISK_CACHE_BYTES) {
        if (partPath) await fsp.rm(partPath, { force: true }).catch(() => undefined);
        return;
      }
      try {
        await new Promise<void>((resolve) => {
          if (fileStream!.writableFinished) resolve();
          else fileStream!.once('finish', resolve);
        });
        const stat = await fsp.stat(partPath!);
        if (stat.size >= MIN_COMPLETE_DISK_CACHE_BYTES) {
          await fsp.rename(partPath!, finalPath!);
          await registerExternalAudioCacheFile({
            artist: meta.artist,
            title: meta.title,
            fileName: finalFileName!,
            videoId: meta.videoId,
            ytTitle: meta.ytTitle,
            mimeType: upstreamMime,
            sizeBytes: stat.size,
            durationSec: meta.durationSec,
          });
        } else {
          await fsp.rm(partPath!, { force: true }).catch(() => undefined);
        }
      } catch {
        if (partPath) await fsp.rm(partPath, { force: true }).catch(() => undefined);
      }
    };

    nodeReadable.once('end', () => {
      upstreamEndedCleanly = true;
      void finalizeDiskCache();
    });
    nodeReadable.once('error', () => {
      cleanupOnAbort();
    });
  } else {
    nodeReadable.on('error', () => {
      if (!res.writableEnded) res.end();
    });
    nodeReadable.pipe(res, { end: true });
  }
}
