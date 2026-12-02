import type { Track, WaveForTwoConfig, WavePreset, WaveSettings } from '../types/music';
import {
  artistMatchesTargetLoose,
  extractPrimaryArtist,
  interleaveDiverseTracks,
  isResolvableWaveTrack,
  isTrackReadyForInstantPlayback,
  normalizeTrackKey,
} from './playbackMath';

export interface WavePoolEntry {
  key: string;
  waveId: string;
  tracks: Track[];
  fetchedAt: number;
  lastAccessedAt: number;
}

export function buildWaveCacheKey(
  wave: Pick<WavePreset, 'id' | 'artistName' | 'artistId' | 'isDuo'>,
  waveSettings: WaveSettings,
  waveForTwo?: WaveForTwoConfig | null
): string {
  const parts = [
    wave.id,
    (wave.artistName || '').trim().toLowerCase(),
    (wave.artistId || '').trim().toLowerCase(),
    waveSettings.activity || 'any',
    waveSettings.character || 'any',
    waveSettings.mood || 'any',
    waveSettings.language || 'any',
    waveSettings.onlyFullTracksInWave === false ? 'preview-ok' : 'full-only',
  ];
  if (wave.isDuo && waveForTwo) {
    parts.push(
      waveForTwo.firstQuery.trim().toLowerCase(),
      waveForTwo.secondQuery.trim().toLowerCase()
    );
  }
  return parts.join('|');
}

export class WavePoolCache {
  private readonly entries = new Map<string, WavePoolEntry>();
  private readonly ttlMs: number;
  private readonly maxEntries: number;

  constructor(options?: { ttlMs?: number; maxEntries?: number }) {
    this.ttlMs = options?.ttlMs ?? 10 * 60 * 1000;
    this.maxEntries = options?.maxEntries ?? 24;
  }

  get(key: string, now = Date.now()): WavePoolEntry | null {
    const entry = this.entries.get(key);
    if (!entry) return null;
    if (now - entry.fetchedAt > this.ttlMs) {
      this.entries.delete(key);
      return null;
    }
    entry.lastAccessedAt = now;
    return entry;
  }

  set(key: string, waveId: string, tracks: readonly Track[], now = Date.now()): void {
    const nonSeed = tracks.filter((t) => t.source !== 'seed');
    if (nonSeed.length === 0) return;

    if (!this.entries.has(key) && this.entries.size >= this.maxEntries) {
      let oldestKey: string | null = null;
      let oldestAt = Infinity;
      for (const [k, v] of this.entries.entries()) {
        if (v.lastAccessedAt < oldestAt) {
          oldestAt = v.lastAccessedAt;
          oldestKey = k;
        }
      }
      if (oldestKey) {
        this.entries.delete(oldestKey);
      }
    }

    this.entries.set(key, {
      key,
      waveId,
      tracks: [...nonSeed],
      fetchedAt: now,
      lastAccessedAt: now,
    });
  }

  isStale(key: string, staleMs = 90_000, now = Date.now()): boolean {
    const entry = this.entries.get(key);
    if (!entry) return true;
    if (now - entry.fetchedAt > this.ttlMs) {
      this.entries.delete(key);
      return true;
    }
    return now - entry.fetchedAt > staleMs;
  }

  hasFresh(key: string, now = Date.now()): boolean {
    const entry = this.entries.get(key);
    if (!entry) return false;
    if (now - entry.fetchedAt > this.ttlMs) {
      this.entries.delete(key);
      return false;
    }
    return true;
  }

  getEntriesSnapshot(now = Date.now()): WavePoolEntry[] {
    const list: WavePoolEntry[] = [];
    for (const [key, entry] of this.entries.entries()) {
      if (now - entry.fetchedAt > this.ttlMs) {
        this.entries.delete(key);
      } else {
        list.push(entry);
      }
    }
    return list;
  }

  clear(): void {
    this.entries.clear();
  }
}

export function pickUnplayedWaveBatch(
  tracks: readonly Track[],
  options: {
    excludeIdsOrKeys: Set<string>;
    dislikedIds?: readonly string[];
    currentTrackId?: string;
    currentArtist?: string;
    targetArtistName?: string;
    minDesired?: number;
  }
): Track[] {
  const {
    excludeIdsOrKeys,
    dislikedIds = [],
    currentTrackId,
    currentArtist = '',
    targetArtistName,
    minDesired = 6,
  } = options;

  const dislikedSet = new Set(dislikedIds);
  const currentPrimary = extractPrimaryArtist(currentArtist);
  const targetPrimary = targetArtistName ? extractPrimaryArtist(targetArtistName) : '';
  const seenKeys = new Set<string>();
  const fresh: Track[] = [];
  const excludedTail: Track[] = [];

  for (const track of tracks) {
    if (track.source === 'seed') continue;
    if (!isResolvableWaveTrack(track)) continue;
    if (dislikedSet.has(track.id)) continue;
    if (currentTrackId && track.id === currentTrackId) continue;

    const key = normalizeTrackKey(track.artist, track.title);
    if (!key || seenKeys.has(key)) continue;
    seenKeys.add(key);

    if (excludeIdsOrKeys.has(track.id.toLowerCase()) || excludeIdsOrKeys.has(key)) {
      excludedTail.push(track);
    } else {
      fresh.push(track);
    }
  }

  const combined =
    fresh.length >= minDesired || excludedTail.length === 0
      ? interleaveDiverseTracks(fresh)
      : [
          ...interleaveDiverseTracks(fresh),
          ...interleaveDiverseTracks(excludedTail).slice(0, Math.max(0, minDesired - fresh.length)),
        ];

  if (combined.length <= 1) return combined;

  // Prefer placing a ready-to-play track at index 0 (avoiding exact currentArtist repeat when not targeting that artist)
  const avoidCurrentAtZero = Boolean(currentPrimary && currentPrimary !== targetPrimary);
  let pickIdx = -1;

  if (targetArtistName) {
    pickIdx = combined.findIndex(
      (t) =>
        isTrackReadyForInstantPlayback(t) &&
        artistMatchesTargetLoose(t.artist, targetArtistName) &&
        (!avoidCurrentAtZero || extractPrimaryArtist(t.artist) !== currentPrimary)
    );
  }
  if (pickIdx < 0) {
    pickIdx = combined.findIndex(
      (t) =>
        isTrackReadyForInstantPlayback(t) &&
        (!avoidCurrentAtZero || extractPrimaryArtist(t.artist) !== currentPrimary)
    );
  }
  if (pickIdx < 0) {
    pickIdx = combined.findIndex((t) => isTrackReadyForInstantPlayback(t));
  }
  if (pickIdx < 0 && avoidCurrentAtZero) {
    pickIdx = combined.findIndex((t) => extractPrimaryArtist(t.artist) !== currentPrimary);
  }

  if (pickIdx > 0) {
    const copy = [...combined];
    const [picked] = copy.splice(pickIdx, 1);
    copy.unshift(picked);
    return copy;
  }

  return combined;
}

export function pickInstantShakeCandidate(options: {
  queue: readonly Track[];
  queueIndex?: number;
  poolEntries?: readonly WavePoolEntry[];
  activeWaveId?: string;
  currentTrack: Track | null;
  dislikedIds?: readonly string[];
  historyExcludeKeys?: Set<string>;
}): Track | null {
  const {
    queue,
    queueIndex = 0,
    poolEntries = [],
    activeWaveId,
    currentTrack,
    dislikedIds = [],
    historyExcludeKeys = new Set<string>(),
  } = options;

  const dislikedSet = new Set(dislikedIds);
  const currentId = currentTrack?.id || '';
  const currentNormKey = currentTrack
    ? normalizeTrackKey(currentTrack.artist, currentTrack.title)
    : '';
  const currentPrimary = currentTrack ? extractPrimaryArtist(currentTrack.artist) : '';

  const candidates: Track[] = [];
  const seenIds = new Set<string>();

  const pushUnique = (t: Track) => {
    if (!t || t.source === 'seed') return;
    if (!isResolvableWaveTrack(t)) return;
    if (dislikedSet.has(t.id)) return;
    if (currentId && t.id === currentId) return;
    const key = normalizeTrackKey(t.artist, t.title);
    if (currentNormKey && key === currentNormKey) return;
    if (seenIds.has(t.id)) return;
    seenIds.add(t.id);
    candidates.push(t);
  };

  // Prefer tracks from the active wave pool and upcoming queue so artist/genre waves stay cohesive
  const sortedPools = [...poolEntries].sort((a, b) => {
    const aSame = a.waveId === activeWaveId ? 0 : 1;
    const bSame = b.waveId === activeWaveId ? 0 : 1;
    if (aSame !== bSame) return aSame - bSame;
    return b.lastAccessedAt - a.lastAccessedAt;
  });

  for (let i = Math.max(0, queueIndex + 1); i < queue.length; i += 1) {
    pushUnique(queue[i]);
  }
  for (const entry of sortedPools) {
    if (activeWaveId && activeWaveId !== 'my-wave' && entry.waveId !== activeWaveId) {
      continue;
    }
    for (const track of entry.tracks) {
      pushUnique(track);
    }
  }
  if (!activeWaveId || activeWaveId === 'my-wave') {
    for (const entry of sortedPools) {
      for (const track of entry.tracks) {
        pushUnique(track);
      }
    }
  }
  for (let i = 0; i < Math.min(queueIndex, queue.length); i += 1) {
    pushUnique(queue[i]);
  }

  if (candidates.length === 0) return null;

  const isFresh = (t: Track) => {
    const key = normalizeTrackKey(t.artist, t.title);
    return !historyExcludeKeys.has(t.id.toLowerCase()) && (!key || !historyExcludeKeys.has(key));
  };

  const isDifferentArtist = (t: Track) =>
    !currentPrimary || extractPrimaryArtist(t.artist) !== currentPrimary;

  return (
    candidates.find(
      (t) => isTrackReadyForInstantPlayback(t) && isDifferentArtist(t) && isFresh(t)
    ) ||
    candidates.find((t) => isTrackReadyForInstantPlayback(t) && isDifferentArtist(t)) ||
    candidates.find((t) => isTrackReadyForInstantPlayback(t)) ||
    candidates.find((t) => isDifferentArtist(t) && isFresh(t)) ||
    candidates[0] ||
    null
  );
}
