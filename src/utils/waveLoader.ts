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
import {
  WavePoolCache,
  buildWaveCacheKey,
  pickInstantShakeCandidate,
  pickUnplayedWaveBatch,
} from './waveCache';

const wavePoolCache = new WavePoolCache({ ttlMs: 10 * 60 * 1000, maxEntries: 24 });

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

export function getCachedWaveTracks(
  wave: WavePreset,
  waveSettings: WaveSettings,
  waveForTwo?: WaveForTwoConfig | null,
  currentTrack?: Track | null
): Track[] {
  const key = buildWaveCacheKey(wave, waveSettings, waveForTwo);
  const entry = wavePoolCache.get(key);
  if (!entry || entry.tracks.length === 0) return [];

  const lib = useLibraryStore.getState();
  const rotorSession = usePlayerStore.getState().rotorSession;
  const { excludeSet } = buildWaveExcludeKeys([], lib.history, currentTrack ? [currentTrack] : []);
  for (const dislikedKey of rotorSession.dislikedTrackKeys) {
    excludeSet.add(dislikedKey);
  }

  return pickUnplayedWaveBatch(entry.tracks, {
    excludeIdsOrKeys: excludeSet,
    dislikedIds: lib.dislikedIds,
    currentTrackId: currentTrack?.id,
    currentArtist: currentTrack?.artist,
    targetArtistName: wave.artistName,
    minDesired: 6,
  });
}

export function isWaveCacheStale(
  wave: WavePreset,
  waveSettings: WaveSettings,
  waveForTwo?: WaveForTwoConfig | null,
  staleMs = 90_000
): boolean {
  const key = buildWaveCacheKey(wave, waveSettings, waveForTwo);
  return wavePoolCache.isStale(key, staleMs);
}

export function pickInstantShakeTrack(
  wave: WavePreset,
  currentTrack: Track | null,
  queue: readonly Track[],
  queueIndex: number
): Track | null {
  const lib = useLibraryStore.getState();
  const { excludeSet } = buildWaveExcludeKeys([], lib.history);
  return pickInstantShakeCandidate({
    queue,
    queueIndex,
    poolEntries: wavePoolCache.getEntriesSnapshot(),
    activeWaveId: wave.id,
    currentTrack,
    dislikedIds: lib.dislikedIds,
    historyExcludeKeys: excludeSet,
  });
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
  const { excludeParams, excludeSet } = buildWaveExcludeKeys(
    extraExcludeTracks,
    lib.history
  );
  for (const dislikedKey of rotorSession.dislikedTrackKeys) {
    excludeSet.add(dislikedKey);
  }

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
  if (liveOnly.length === 0) {
    const charts = await fetchChartsApi();
    if (signal?.aborted) return [];
    liveOnly = charts.chart
      .map((c) => c.track)
      .filter((t) => t.source !== 'seed');
  }

  const sourcePool = liveOnly.length > 0 ? liveOnly : rawTracks;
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

  // Cache live tracks by wave + settings so switching back or selecting wheel items is instant
  const liveForCache = prioritized.filter((t) => t.source !== 'seed');
  if (liveForCache.length > 0) {
    const cacheKey = buildWaveCacheKey(wave, waveSettings, waveForTwo);
    wavePoolCache.set(cacheKey, wave.id, liveForCache);
  }

  return prioritized.length > 0 ? prioritized : SEED_TRACKS;
}

let inFlightPrewarm = false;

export async function prewarmWheelWaves(
  waves: readonly WavePreset[],
  waveSettings: WaveSettings,
  isCancelled?: () => boolean
): Promise<void> {
  if (inFlightPrewarm) return;
  const targets = waves
    .filter((w) => !w.isSpecial && !w.isDuo)
    .slice(0, 7);
  if (targets.length === 0) return;

  inFlightPrewarm = true;
  try {
    for (let i = 0; i < targets.length; i += 2) {
      if (isCancelled?.()) return;
      const chunk = targets.slice(i, i + 2).filter((wave) => {
        const key = buildWaveCacheKey(wave, waveSettings, null);
        return !wavePoolCache.hasFresh(key);
      });
      if (chunk.length > 0) {
        await Promise.all(
          chunk.map((wave) =>
            fetchFilteredWaveBatch({
              wave,
              waveSettings,
              waveForTwo: null,
              mode: 'mix',
            }).catch(() => [])
          )
        );
      }
      if (i + 2 < targets.length && !isCancelled?.()) {
        await new Promise((r) => setTimeout(r, 180));
      }
    }
  } finally {
    inFlightPrewarm = false;
  }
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
