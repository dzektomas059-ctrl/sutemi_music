import { generateSearchQueries, scoreCandidateMatch, splitArtistNames } from '../utils/trackMatcher';
import {
  getEffectiveHifiInstances,
  instanceCircuitBreaker,
} from './providersConfig';
import { isSafePublicMediaUrl } from './streamProxy';

export interface HiFiPlaybackMatch {
  audioUrl: string;
  mimeType: string;
  duration: number;
  coverUrl?: string;
  hifiId: string;
  bitrateKbps: number;
  codec: string;
  instanceUrl: string;
  requiresProxy: boolean;
}

interface HiFiTrackRecord {
  id: string;
  title: string;
  artist: string;
  durationSec: number;
  isrc?: string;
  coverUrl?: string;
  audioQuality?: string;
}

function buildTidalCoverUrl(coverUuid: unknown): string | undefined {
  if (typeof coverUuid !== 'string' || !coverUuid.trim()) return undefined;
  const clean = coverUuid.trim().replace(/-/g, '/');
  return `https://resources.tidal.com/images/${clean}/640x640.jpg`;
}

function normalizeHiFiTrackItem(item: Record<string, unknown>): HiFiTrackRecord | null {
  const idRaw = item.id ?? item.trackId ?? item.tidalId;
  if (!idRaw) return null;
  const title = typeof item.title === 'string' ? item.title.trim() : '';
  if (!title) return null;

  let artist = '';
  if (Array.isArray(item.artists) && item.artists.length > 0) {
    artist = item.artists
      .map((a) => (typeof a === 'object' && a && typeof (a as Record<string, unknown>).name === 'string'
        ? ((a as Record<string, unknown>).name as string).trim()
        : ''))
      .filter(Boolean)
      .join(', ');
  } else if (item.artist && typeof item.artist === 'object') {
    const aObj = item.artist as Record<string, unknown>;
    if (typeof aObj.name === 'string') artist = aObj.name.trim();
  } else if (typeof item.artistName === 'string') {
    artist = item.artistName.trim();
  }
  if (!artist) return null;

  const durRaw = Number(item.duration || item.durationSeconds || 0);
  const albumObj = item.album && typeof item.album === 'object' ? (item.album as Record<string, unknown>) : null;
  const coverUrl =
    (typeof item.coverUrl === 'string' ? item.coverUrl : undefined) ||
    buildTidalCoverUrl(albumObj?.cover || item.cover);

  return {
    id: String(idRaw),
    title,
    artist,
    durationSec: Number.isFinite(durRaw) && durRaw > 0 ? Math.round(durRaw) : 0,
    isrc: typeof item.isrc === 'string' ? item.isrc.trim() : undefined,
    coverUrl,
    audioQuality: typeof item.audioQuality === 'string' ? item.audioQuality : undefined,
  };
}

function extractTrackListFromResponse(json: unknown): HiFiTrackRecord[] {
  if (!json || typeof json !== 'object') return [];
  const root = json as Record<string, unknown>;
  const data = (root.data && typeof root.data === 'object' ? root.data : root) as Record<string, unknown>;
  const rawItems: unknown[] =
    (Array.isArray(data.items) && data.items) ||
    (Array.isArray((data.tracks as Record<string, unknown> | undefined)?.items) &&
      ((data.tracks as Record<string, unknown>).items as unknown[])) ||
    (Array.isArray(root.items) && root.items) ||
    (Array.isArray(root.tracks) && root.tracks) ||
    [];

  const out: HiFiTrackRecord[] = [];
  for (const raw of rawItems) {
    if (!raw || typeof raw !== 'object') continue;
    const norm = normalizeHiFiTrackItem(raw as Record<string, unknown>);
    if (norm) out.push(norm);
  }
  return out;
}

async function fetchJsonFromMirror(
  url: string,
  instanceKey: string,
  timeoutMs = 3600,
  signal?: AbortSignal
): Promise<unknown | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const onAbort = () => ctrl.abort();
  signal?.addEventListener('abort', onAbort, { once: true });

  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'SutemiMusic/2.0',
      },
    });
    if (!res.ok) {
      if (res.status === 403 || res.status === 429 || res.status >= 500) {
        instanceCircuitBreaker.recordFailure(instanceKey, `HTTP ${res.status}`);
      }
      return null;
    }
    const data = await res.json();
    instanceCircuitBreaker.recordSuccess(instanceKey);
    return data;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Network error';
    if (!signal?.aborted) {
      instanceCircuitBreaker.recordFailure(instanceKey, msg);
    }
    return null;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

function parseHiFiManifestPayload(payload: unknown): {
  streamUrl: string;
  mimeType: string;
  codec: string;
  bitrateKbps: number;
} | null {
  if (!payload || typeof payload !== 'object') return null;
  const root = payload as Record<string, unknown>;
  const data = (root.data && typeof root.data === 'object' ? root.data : root) as Record<string, unknown>;

  if (typeof data.OriginalTrackUrl === 'string' && isSafePublicMediaUrl(data.OriginalTrackUrl)) {
    return {
      streamUrl: data.OriginalTrackUrl,
      mimeType: 'audio/flac',
      codec: 'FLAC',
      bitrateKbps: 1411,
    };
  }
  if (typeof data.url === 'string' && isSafePublicMediaUrl(data.url)) {
    const codecRaw = typeof data.codec === 'string' ? data.codec.toUpperCase() : 'AAC';
    const isFlac = codecRaw.includes('FLAC');
    return {
      streamUrl: data.url,
      mimeType: isFlac ? 'audio/flac' : 'audio/mp4',
      codec: codecRaw,
      bitrateKbps: isFlac ? 1411 : 320,
    };
  }

  const manifestB64 = typeof data.manifest === 'string' ? data.manifest.trim() : '';
  if (manifestB64) {
    try {
      const decoded = Buffer.from(manifestB64, 'base64').toString('utf8');
      if (decoded.trim().startsWith('{')) {
        const parsed = JSON.parse(decoded) as {
          mimeType?: string;
          codecs?: string;
          urls?: string[];
        };
        const candidateUrl = Array.isArray(parsed.urls)
          ? parsed.urls.find((u) => typeof u === 'string' && isSafePublicMediaUrl(u))
          : undefined;
        if (candidateUrl) {
          const mime = parsed.mimeType || 'audio/mp4';
          const codecs = (parsed.codecs || '').toUpperCase();
          const isFlac = mime.includes('flac') || codecs.includes('FLAC');
          return {
            streamUrl: candidateUrl,
            mimeType: mime,
            codec: isFlac ? 'FLAC' : codecs || 'AAC',
            bitrateKbps: isFlac ? 1411 : 320,
          };
        }
      }
    } catch {
      // ignore invalid base64 manifest
    }
  }

  return null;
}

export async function findBestHiFiMatch(params: {
  artist: string;
  title: string;
  duration?: number;
  isrc?: string;
  quality?: 'lossless' | 'high' | 'standard';
  signal?: AbortSignal;
}): Promise<HiFiPlaybackMatch | null> {
  const instances = getEffectiveHifiInstances().filter((url) => !instanceCircuitBreaker.isOpen(url));
  if (instances.length === 0) return null;

  const queries = generateSearchQueries({
    artist: params.artist,
    title: params.title,
    isrc: params.isrc,
  }).slice(0, 2);

  const primaryQuery = queries[0] || `${splitArtistNames(params.artist)[0] || params.artist} ${params.title}`;
  const qualityParam = params.quality === 'lossless' ? 'LOSSLESS' : 'HIGH';

  const probeInstance = async (instanceUrl: string): Promise<HiFiPlaybackMatch | null> => {
    if (params.signal?.aborted) return null;

    const searchJson = await fetchJsonFromMirror(
      `${instanceUrl}/search/?s=${encodeURIComponent(primaryQuery)}`,
      instanceUrl,
      2000,
      params.signal
    );
    const items = extractTrackListFromResponse(searchJson);
    if (items.length === 0) return null;

    let best: { item: HiFiTrackRecord; score: number } | null = null;
    for (const item of items) {
      if (params.isrc && item.isrc && item.isrc.toUpperCase() === params.isrc.trim().toUpperCase()) {
        best = { item, score: 500 };
        break;
      }
      const scored = scoreCandidateMatch({
        title: item.title,
        artistOrChannel: item.artist,
        durationSec: item.durationSec,
        targetArtist: params.artist,
        targetTitle: params.title,
        targetDurationSec: params.duration,
      });
      if (!scored.rejected && (!best || scored.score > best.score)) {
        best = { item, score: scored.score };
      }
    }

    if (!best) return null;

    const qualitiesToTry = qualityParam === 'LOSSLESS' ? ['LOSSLESS', 'HIGH'] : ['HIGH', 'LOSSLESS'];
    for (const q of qualitiesToTry) {
      if (params.signal?.aborted) return null;
      const trackPayload = await fetchJsonFromMirror(
        `${instanceUrl}/track/?id=${encodeURIComponent(best.item.id)}&quality=${q}`,
        instanceUrl,
        2200,
        params.signal
      );
      const parsed = parseHiFiManifestPayload(trackPayload);
      if (parsed) {
        return {
          audioUrl: parsed.streamUrl,
          mimeType: parsed.mimeType,
          duration: best.item.durationSec || params.duration || 180,
          coverUrl: best.item.coverUrl,
          hifiId: best.item.id,
          bitrateKbps: parsed.bitrateKbps,
          codec: parsed.codec,
          instanceUrl,
          requiresProxy: true,
        };
      }
    }
    return null;
  };

  // Race top 2 healthy mirrors concurrently so slow/dead mirrors never stall resolve
  const topMirrors = instances.slice(0, 2);
  if (topMirrors.length > 0) {
    const firstMatch = await new Promise<HiFiPlaybackMatch | null>((resolve) => {
      let pending = topMirrors.length;
      let done = false;
      for (const inst of topMirrors) {
        probeInstance(inst)
          .then((res) => {
            pending -= 1;
            if (!done && res) {
              done = true;
              resolve(res);
            } else if (!done && pending <= 0) {
              resolve(null);
            }
          })
          .catch(() => {
            pending -= 1;
            if (!done && pending <= 0) resolve(null);
          });
      }
    });
    if (firstMatch) return firstMatch;
  }

  const remainingMirrors = instances.slice(2, 5);
  if (remainingMirrors.length > 0 && !params.signal?.aborted) {
    const fallbackMatch = await new Promise<HiFiPlaybackMatch | null>((resolve) => {
      let pending = remainingMirrors.length;
      let done = false;
      for (const inst of remainingMirrors) {
        probeInstance(inst)
          .then((res) => {
            pending -= 1;
            if (!done && res) {
              done = true;
              resolve(res);
            } else if (!done && pending <= 0) {
              resolve(null);
            }
          })
          .catch(() => {
            pending -= 1;
            if (!done && pending <= 0) resolve(null);
          });
      }
    });
    if (fallbackMatch) return fallbackMatch;
  }

  return null;
}
