import { normalizeCacheTrackKey } from './streamProxy';

export interface PrefetchTrackRequest {
  artist: string;
  title: string;
  previewUrl?: string;
  duration?: number;
  allowYoutube?: boolean;
  youtubeVideoId?: string;
  isrc?: string;
}

type PrefetchWorkerFn = (
  item: PrefetchTrackRequest,
  signal: AbortSignal
) => Promise<{ warmed: boolean; resolvedSource: string }>;

const MAX_CONCURRENCY = 2;
const inflightMap = new Map<string, { controller: AbortController; promise: Promise<{ warmed: boolean; resolvedSource: string }> }>();
const activeKeysOrder: string[] = [];

export function cancelOtherPrefetches(keepTrackKeys: string[]): void {
  const keepSet = new Set(keepTrackKeys);
  for (const [key, entry] of inflightMap.entries()) {
    if (!keepSet.has(key)) {
      entry.controller.abort();
      inflightMap.delete(key);
    }
  }
}

export async function scheduleLookaheadPrefetch(
  item: PrefetchTrackRequest,
  worker: PrefetchWorkerFn,
  options?: { keepTrackKeys?: string[] }
): Promise<{ warmed: boolean; resolvedSource: string }> {
  const key = normalizeCacheTrackKey(item.artist, item.title);
  if (!key) return { warmed: false, resolvedSource: 'none' };

  if (options?.keepTrackKeys) {
    cancelOtherPrefetches([key, ...options.keepTrackKeys]);
  }

  const existing = inflightMap.get(key);
  if (existing) return existing.promise;

  // Enforce max concurrency of 2 by aborting oldest if saturated
  while (inflightMap.size >= MAX_CONCURRENCY) {
    const oldestKey = activeKeysOrder.shift();
    if (!oldestKey) break;
    const oldEntry = inflightMap.get(oldestKey);
    if (oldEntry) {
      oldEntry.controller.abort();
      inflightMap.delete(oldestKey);
    }
  }

  const controller = new AbortController();
  activeKeysOrder.push(key);

  const promise = (async () => {
    try {
      return await worker(item, controller.signal);
    } catch {
      return { warmed: false, resolvedSource: 'none' };
    } finally {
      inflightMap.delete(key);
    }
  })();

  inflightMap.set(key, { controller, promise });
  return promise;
}
