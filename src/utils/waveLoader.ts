import { fetchChartsApi, fetchWaveTracksApi } from '../api/musicClient';
import { SEED_TRACKS } from '../data/seedCatalog';
import { useLibraryStore } from '../store/useLibraryStore';
import { usePlayerStore } from '../store/usePlayerStore';
import type {
  HistoryEntry,
  Track,
  WaveForTwoConfig,
  WavePreset,
  WaveSettings,
} from '../types/music';
import { buildWaveQueryString, buildWaveSeedList } from './formatters';
import {
  cleanSoundCloudArtist,
  filterWaveBatch,
  isResolvableWaveTrack,
  normalizeTrackKey,
  prioritizeReadyWaveTracks,
} from './playbackMath';
import {
  adaptQueueToRotorFeedback,
  getRotorWaveParams,
  shouldTriggerRotorRebatch,
} from './rotorEngine';

export function buildWaveExcludeKeys(
  queue: readonly Track[],
  history: readonly HistoryEntry[],
  extraTracks: readonly Track[] = []
): { excludeParams: string[]; excludeSet: Set<string> } {
  const excludeSet = new Set<string>();
  const excludeParams: string[] = [];
  const seenParams = new Set<string>();

  const pushTrack = (t: Track) => {
    const idLower = t.id.toLowerCase();
    const normKey = normalizeTrackKey(t.artist, t.title);
    excludeSet.add(idLower);
    if (normKey) {
      excludeSet.add(normKey);
      if (!seenParams.has(normKey) && excludeParams.length < 130) {
        seenParams.add(normKey);
        excludeParams.push(normKey);
      }
    }
  };

  for (const t of extraTracks) pushTrack(t);
  for (const t of queue) pushTrack(t);
  for (const h of history.slice(0, 50)) {
    if (h?.track) pushTrack(h.track);
  }

  return { excludeParams, excludeSet };
}

let waveRequestSeq = 0;
let activeWaveAbortController: AbortController | null = null;

export function beginWaveRequest(): { requestId: number; signal: AbortSignal } {
  waveRequestSeq += 1;
  if (activeWaveAbortController) {
    activeWaveAbortController.abort();
  }
  activeWaveAbortController = new AbortController();
  return {
    requestId: waveRequestSeq,
    signal: activeWaveAbortController.signal,
  };
}

export function getCurrentWaveRequestId(): number {
  return waveRequestSeq;
}

export function isCurrentWaveRequest(requestId: number): boolean {
  return requestId === waveRequestSeq;
}

const CLIENT_WAVE_CACHE_TTL_MS = 5 * 60 * 1000;
const CLIENT_WAVE_CACHE_MAX = 24;
const waveClientCache = new Map<string, { tracks: Track[]; cachedAt: number }>();
const wavePrefetchInFlight = new Map<string, Promise<void>>();

export function buildClientWaveCacheKey(
  wave: Pick<WavePreset, 'id' | 'artistName'>,
  waveSettings: WaveSettings
): string {
  return `${wave.id}:${(wave.artistName || '').toLowerCase()}:${waveSettings.language}:${waveSettings.mood}:${waveSettings.activity}:${waveSettings.character}`;
}

export function clearClientWaveCache(wave?: Pick<WavePreset, 'id' | 'artistName'>): void {
  if (!wave) {
    waveClientCache.clear();
    return;
  }
  const prefix = `${wave.id}:${(wave.artistName || '').toLowerCase()}:`;
  for (const key of waveClientCache.keys()) {
    if (key.startsWith(prefix)) {
      waveClientCache.delete(key);
    }
  }
}

export async function fetchFilteredWaveBatch(params: {
  wave: WavePreset;
  waveSettings: WaveSettings;
  waveForTwo?: WaveForTwoConfig | null;
  mode?: 'mix' | 'shake';
  extraExcludeTracks?: readonly Track[];
  signal?: AbortSignal;
}): Promise<Track[]> {
  const {
    wave,
    waveSettings,
    waveForTwo = null,
    mode = 'mix',
    extraExcludeTracks = [],
    signal,
  } = params;

  const lib = useLibraryStore.getState();
  const rotorSession = usePlayerStore.getState().rotorSession;
  const rotorParams = getRotorWaveParams(rotorSession);

  const cacheKey =
    !wave.isDuo && !wave.isSpecial && wave.id !== 'my-wave'
      ? buildClientWaveCacheKey(wave, waveSettings)
      : '';

  const { excludeParams, excludeSet } = buildWaveExcludeKeys(
    extraExcludeTracks,
    lib.history
  );
  for (const dislikedKey of rotorSession.dislikedTrackKeys) {
    excludeSet.add(dislikedKey);
  }

  if (mode === 'shake' && cacheKey) {
    waveClientCache.delete(cacheKey);
  }

  // Instant 0ms return for cached genre/artist presets (unless user explicitly shook the wave)
  if (cacheKey && mode === 'mix') {
    const cached = waveClientCache.get(cacheKey);
    if (cached && Date.now() - cached.cachedAt < CLIENT_WAVE_CACHE_TTL_MS) {
      const filtered = filterWaveBatch(cached.tracks, {
        dislikedIds: lib.dislikedIds,
        excludeKeys: excludeSet,
        minDesired: 12,
      });
      if (filtered.length >= 10) {
        return prioritizeReadyWaveTracks(filtered, wave.artistName);
      }
    }
  }

  const likedArtists = lib.likedTracks.map((t) => cleanSoundCloudArtist(t.artist) || t.artist);
  const historyArtists = lib.history
    .slice(0, 20)
    .map((h) => cleanSoundCloudArtist(h.track.artist) || h.track.artist);

  const seedSourceTracks =
    lib.likedTracks.length > 0 ? lib.likedTracks : lib.history.slice(0, 12).map((h) => h.track);
  const seedTracks = seedSourceTracks
    .filter((t) => Boolean(t.artist && t.title))
    .slice(0, 5)
    .map((t) => ({
      artist: cleanSoundCloudArtist(t.artist) || t.artist,
      title: t.title,
    }));

  let seeds = buildWaveSeedList(wave, waveSettings, likedArtists, historyArtists);
  if (wave.isDuo && waveForTwo) {
    seeds = Array.from(
      new Set([waveForTwo.firstQuery, waveForTwo.secondQuery, ...seeds].filter(Boolean))
    ).slice(0, 6);
  }

  const query = buildWaveQueryString(wave, waveSettings, likedArtists);

  const rawTracks = await fetchWaveTracksApi({
    query,
    waveId: wave.id,
    artistName: wave.artistName,
    artistId: wave.artistId,
    seedTrackTitle: wave.seedTrackTitle,
    seeds,
    seedTracks,
    exclude: excludeParams,
    excludeArtists: rotorParams.excludeArtists,
    boostArtists: rotorParams.boostArtists,
    diversity: rotorParams.diversity,
    moodEnergy: rotorParams.moodEnergy,
    sessionId: rotorSession.sessionId,
    stationId: rotorSession.stationId,
    batchId: rotorSession.batchId,
    mode,
    waveSettings,
    signal,
  });

  if (signal?.aborted) {
    return [];
  }

  let liveOnly = rawTracks.filter(isResolvableWaveTrack);
  if (liveOnly.length === 0 && wave.id === 'my-wave') {
    const charts = await fetchChartsApi();
    if (signal?.aborted) return [];
    liveOnly = charts.chart
      .map((c) => c.track)
      .filter((t) => t.source !== 'seed');
  }

  const sourcePool = liveOnly.length > 0 ? liveOnly : rawTracks;
  if (cacheKey && liveOnly.length >= 8) {
    if (waveClientCache.size >= CLIENT_WAVE_CACHE_MAX) {
      const oldestKey = waveClientCache.keys().next().value;
      if (oldestKey) waveClientCache.delete(oldestKey);
    }
    waveClientCache.set(cacheKey, { tracks: liveOnly, cachedAt: Date.now() });
  }

  const filtered = filterWaveBatch(sourcePool, {
    dislikedIds: lib.dislikedIds,
    excludeKeys: excludeSet,
    minDesired: 12,
  });

  const rotorAdapted = adaptQueueToRotorFeedback(
    [
      {
        id: '__anchor__',
        title: '',
        artist: '',
        duration: 0,
        coverUrl: '',
        audioUrl: '',
        source: 'seed',
      },
      ...filtered,
    ],
    0,
    rotorSession
  ).nextQueue.slice(1);

  const prioritized = prioritizeReadyWaveTracks(
    rotorAdapted.length > 0 ? rotorAdapted : filtered,
    wave.artistName
  );
  return prioritized.length > 0 ? prioritized : SEED_TRACKS;
}

export async function prefetchWavePreset(wave: WavePreset): Promise<void> {
  if (!wave || wave.isSpecial || wave.isDuo || wave.id === 'my-wave') return;
  const waveSettings = usePlayerStore.getState().waveSettings;
  const cacheKey = buildClientWaveCacheKey(wave, waveSettings);
  const existing = waveClientCache.get(cacheKey);
  if (existing && Date.now() - existing.cachedAt < CLIENT_WAVE_CACHE_TTL_MS) {
    return;
  }
  const inflight = wavePrefetchInFlight.get(cacheKey);
  if (inflight) return inflight;

  const job = (async () => {
    try {
      const query = buildWaveQueryString(wave, waveSettings, []);
      const raw = await fetchWaveTracksApi({
        query,
        waveId: wave.id,
        artistName: wave.artistName,
        artistId: wave.artistId,
        seedTrackTitle: wave.seedTrackTitle,
        mode: 'mix',
        waveSettings,
      });
      const liveOnly = raw.filter(isResolvableWaveTrack);
      if (liveOnly.length >= 8) {
        if (waveClientCache.size >= CLIENT_WAVE_CACHE_MAX) {
          const oldestKey = waveClientCache.keys().next().value;
          if (oldestKey) waveClientCache.delete(oldestKey);
        }
        waveClientCache.set(cacheKey, { tracks: liveOnly, cachedAt: Date.now() });
      }
    } catch {
      // ignore non-critical background prefetch errors
    } finally {
      wavePrefetchInFlight.delete(cacheKey);
    }
  })();

  wavePrefetchInFlight.set(cacheKey, job);
  return job;
}

let inFlightReplenish: Promise<void> | null = null;
let lastReplenishAt = 0;

export async function replenishWaveQueueIfNeeded(force = false): Promise<void> {
  const player = usePlayerStore.getState();
  if (player.activeSection !== 'wave') return;

  const remaining = player.queue.length - 1 - player.queueIndex;
  const rotorNeeds = shouldTriggerRotorRebatch(player.rotorSession, remaining);
  if (!force && !rotorNeeds) return;
  if (inFlightReplenish) return inFlightReplenish;
  if (!force && Date.now() - lastReplenishAt < 3500) return;

  const startingSeq = waveRequestSeq;
  const startingWaveId = player.activeWave.id;

  inFlightReplenish = (async () => {
    try {
      lastReplenishAt = Date.now();
      const latest = usePlayerStore.getState();
      if (latest.activeSection !== 'wave') return;

      const batch = await fetchFilteredWaveBatch({
        wave: latest.activeWave,
        waveSettings: latest.waveSettings,
        waveForTwo: latest.waveForTwo,
        mode: 'mix',
        extraExcludeTracks: latest.queue,
        signal: activeWaveAbortController?.signal,
      });

      const after = usePlayerStore.getState();
      if (
        !isCurrentWaveRequest(startingSeq) ||
        after.activeWave.id !== startingWaveId ||
        after.activeSection !== 'wave'
      ) {
        return;
      }

      const liveBatch = batch.filter((t) => t.source !== 'seed');
      if (liveBatch.length > 0) {
        after.appendToQueue(liveBatch);
      }
    } finally {
      inFlightReplenish = null;
    }
  })();

  return inFlightReplenish;
}
