import type {
  Track,
  WaveForTwoConfig,
  WavePreset,
  WaveSettings,
} from '../types/music';
import {
  extractPrimaryArtist,
  interleaveDiverseTracks,
  isTrackReadyForInstantPlayback,
  normalizeTrackKey,
} from './playbackMath';

export type RotorMoodEnergy = 'fun' | 'active' | 'calm' | 'sad' | 'all';
export type RotorDiversity = 'favorite' | 'discover' | 'popular' | 'default';
export type RotorLanguage = 'russian' | 'not-russian' | 'any';

export type RotorFeedbackType =
  | 'radioStarted'
  | 'trackStarted'
  | 'trackFinished'
  | 'skip'
  | 'like'
  | 'dislike';

export interface RotorStationSettings2 {
  moodEnergy: RotorMoodEnergy;
  diversity: RotorDiversity;
  language: RotorLanguage;
}

export interface RotorFeedbackEvent {
  type: RotorFeedbackType;
  trackId?: string;
  artist?: string;
  title?: string;
  totalPlayedSeconds?: number;
  batchId?: string;
  timestamp: number;
}

export interface RotorSessionState {
  sessionId: string;
  stationId: string;
  batchId: string;
  batchSeq: number;
  settings2: RotorStationSettings2;
  artistAffinity: Record<string, number>;
  dislikedTrackKeys: string[];
  skipStreak: number;
  feedbackHistory: RotorFeedbackEvent[];
}

export function mapWaveToStationId(
  wave: WavePreset,
  waveForTwo?: WaveForTwoConfig | null
): string {
  if (wave.id === 'my-wave') return 'user:onyourwave';
  if (wave.isDuo && waveForTwo) {
    return `duo:${waveForTwo.firstQuery.toLowerCase()}+${waveForTwo.secondQuery.toLowerCase()}`;
  }
  if (wave.artistName) {
    return `artist:${extractPrimaryArtist(wave.artistName) || wave.artistName.toLowerCase()}`;
  }
  const map: Record<string, string> = {
    'wave-rock': 'genre:rock',
    'wave-rap': 'genre:rap',
    'wave-blues': 'genre:blues',
    'wave-indie': 'genre:indie',
    'wave-happy': 'mood:happy',
    'wave-party': 'activity:party',
    'wave-phonk': 'genre:phonk',
    'wave-focus': 'activity:focus',
    'wave-raspakovka': 'editorial:raspakovka2026',
  };
  return map[wave.id] || `tag:${wave.id}`;
}

export function mapSettingsToRotorParams(settings: WaveSettings): RotorStationSettings2 {
  let moodEnergy: RotorMoodEnergy = 'all';
  if (settings.mood === 'happy') moodEnergy = 'fun';
  else if (settings.mood === 'energetic') moodEnergy = 'active';
  else if (settings.mood === 'calm') moodEnergy = 'calm';
  else if (settings.mood === 'sad') moodEnergy = 'sad';
  else if (settings.activity === 'workout' || settings.activity === 'energetic' || settings.activity === 'wake') {
    moodEnergy = 'active';
  } else if (settings.activity === 'sleep' || settings.activity === 'work') {
    moodEnergy = 'calm';
  } else if (settings.activity === 'road') {
    moodEnergy = 'fun';
  }

  let diversity: RotorDiversity = 'default';
  if (settings.character === 'favorite') diversity = 'favorite';
  else if (settings.character === 'unfamiliar') diversity = 'discover';
  else if (settings.character === 'popular') diversity = 'popular';

  let language: RotorLanguage = 'any';
  if (settings.language === 'russian') language = 'russian';
  else if (settings.language === 'foreign') language = 'not-russian';

  return { moodEnergy, diversity, language };
}

export function createRotorSessionState(
  wave: WavePreset,
  settings: WaveSettings,
  waveForTwo?: WaveForTwoConfig | null,
  now = Date.now()
): RotorSessionState {
  const stationId = mapWaveToStationId(wave, waveForTwo);
  const rand = Math.random().toString(36).slice(2, 7);
  return {
    sessionId: `rotor-${stationId.replace(/[^a-z0-9:_-]/gi, '')}-${now.toString(36)}-${rand}`,
    stationId,
    batchId: `batch-1-${now.toString(36)}`,
    batchSeq: 1,
    settings2: mapSettingsToRotorParams(settings),
    artistAffinity: {},
    dislikedTrackKeys: [],
    skipStreak: 0,
    feedbackHistory: [
      {
        type: 'radioStarted',
        batchId: `batch-1-${now.toString(36)}`,
        timestamp: now,
      },
    ],
  };
}

export function updateRotorSessionSettings(
  session: RotorSessionState,
  settings: WaveSettings,
  now = Date.now()
): RotorSessionState {
  const nextSeq = session.batchSeq + 1;
  return {
    ...session,
    batchSeq: nextSeq,
    batchId: `batch-${nextSeq}-${now.toString(36)}`,
    settings2: mapSettingsToRotorParams(settings),
  };
}

function clampAffinity(value: number): number {
  return Math.max(-8, Math.min(8, value));
}

export function recordRotorFeedback(
  session: RotorSessionState,
  input: {
    type: RotorFeedbackType;
    track?: Pick<Track, 'id' | 'artist' | 'title'> | null;
    totalPlayedSeconds?: number;
    timestamp?: number;
  }
): RotorSessionState {
  const timestamp = input.timestamp ?? Date.now();
  const playedSec =
    typeof input.totalPlayedSeconds === 'number' && Number.isFinite(input.totalPlayedSeconds)
      ? Math.max(0, input.totalPlayedSeconds)
      : 0;
  const artistKey = input.track?.artist ? extractPrimaryArtist(input.track.artist) : '';
  const trackKey =
    input.track?.artist && input.track?.title
      ? normalizeTrackKey(input.track.artist, input.track.title)
      : '';

  const nextAffinity = { ...session.artistAffinity };
  const dislikedSet = new Set(session.dislikedTrackKeys);
  let nextSkipStreak = session.skipStreak;
  let nextBatchSeq = session.batchSeq;
  let nextBatchId = session.batchId;

  switch (input.type) {
    case 'radioStarted': {
      nextSkipStreak = 0;
      nextBatchSeq += 1;
      nextBatchId = `batch-${nextBatchSeq}-${timestamp.toString(36)}`;
      break;
    }
    case 'trackStarted': {
      break;
    }
    case 'trackFinished': {
      nextSkipStreak = 0;
      if (artistKey) {
        nextAffinity[artistKey] = clampAffinity((nextAffinity[artistKey] || 0) + 1);
      }
      break;
    }
    case 'like': {
      nextSkipStreak = 0;
      if (artistKey) {
        nextAffinity[artistKey] = clampAffinity((nextAffinity[artistKey] || 0) + 3);
      }
      if (trackKey) {
        dislikedSet.delete(trackKey);
      }
      break;
    }
    case 'skip': {
      const isEarlySkip = playedSec < 25;
      if (isEarlySkip) {
        nextSkipStreak += 1;
      }
      if (artistKey) {
        const delta = isEarlySkip ? -2 : -1;
        nextAffinity[artistKey] = clampAffinity((nextAffinity[artistKey] || 0) + delta);
      }
      break;
    }
    case 'dislike': {
      nextSkipStreak += 1;
      if (artistKey) {
        nextAffinity[artistKey] = clampAffinity((nextAffinity[artistKey] || 0) - 5);
      }
      if (trackKey) {
        dislikedSet.add(trackKey);
      }
      break;
    }
  }

  const nextEvent: RotorFeedbackEvent = {
    type: input.type,
    trackId: input.track?.id,
    artist: input.track?.artist,
    title: input.track?.title,
    totalPlayedSeconds: playedSec,
    batchId: nextBatchId,
    timestamp,
  };

  return {
    ...session,
    batchSeq: nextBatchSeq,
    batchId: nextBatchId,
    artistAffinity: nextAffinity,
    dislikedTrackKeys: Array.from(dislikedSet),
    skipStreak: nextSkipStreak,
    feedbackHistory: [...session.feedbackHistory.slice(-39), nextEvent],
  };
}

export function scoreRotorCandidate(
  track: Pick<Track, 'artist' | 'title' | 'source' | 'resolvedSource' | 'audioUrl' | 'duration'>,
  session: RotorSessionState
): number {
  const trackKey = normalizeTrackKey(track.artist, track.title);
  if (trackKey && session.dislikedTrackKeys.includes(trackKey)) {
    return -1000;
  }
  const artistKey = extractPrimaryArtist(track.artist);
  const affinity = artistKey ? session.artistAffinity[artistKey] || 0 : 0;
  const readyBonus = isTrackReadyForInstantPlayback(track) ? 14 : 0;
  return affinity * 12 + readyBonus;
}

export function adaptQueueToRotorFeedback<T extends Track>(
  queue: readonly T[],
  currentIndex: number,
  session: RotorSessionState
): {
  nextQueue: T[];
  removedCount: number;
  reordered: boolean;
} {
  if (queue.length === 0) {
    return { nextQueue: [], removedCount: 0, reordered: false };
  }

  const safeIdx = Math.max(0, Math.min(currentIndex, queue.length - 1));
  const head = queue.slice(0, safeIdx + 1);
  const upcoming = queue.slice(safeIdx + 1);
  if (upcoming.length <= 1) {
    return { nextQueue: [...queue], removedCount: 0, reordered: false };
  }

  const dislikedSet = new Set(session.dislikedTrackKeys);

  // First pass: drop explicitly disliked tracks
  const nonDisliked = upcoming.filter((t) => {
    const k = normalizeTrackKey(t.artist, t.title);
    return !k || !dislikedSet.has(k);
  });

  // Second pass: drop strongly penalized (multi-skipped/disliked) artists if enough tracks remain
  const withoutNegativeArtists = nonDisliked.filter((t) => {
    const artistKey = extractPrimaryArtist(t.artist);
    const aff = artistKey ? session.artistAffinity[artistKey] || 0 : 0;
    return aff > -3;
  });

  const survivors =
    withoutNegativeArtists.length >= 2 ? withoutNegativeArtists : nonDisliked;

  const scored = [...survivors].sort(
    (a, b) => scoreRotorCandidate(b, session) - scoreRotorCandidate(a, session)
  );
  const interleaved = interleaveDiverseTracks(scored);

  const nextQueue = [...head, ...interleaved];
  const removedCount = upcoming.length - interleaved.length;
  const reordered =
    removedCount > 0 ||
    interleaved.some((t, i) => t.id !== upcoming[i]?.id);

  return { nextQueue, removedCount, reordered };
}

export function shouldTriggerRotorRebatch(
  session: RotorSessionState,
  remainingUpcomingCount: number
): boolean {
  return session.skipStreak >= 2 || remainingUpcomingCount <= 3;
}

export function getRotorWaveParams(session: RotorSessionState): {
  excludeArtists: string[];
  boostArtists: string[];
  diversity: RotorDiversity;
  moodEnergy: RotorMoodEnergy;
} {
  const excludeArtists: string[] = [];
  const boostPairs: Array<{ artist: string; score: number }> = [];

  for (const [artist, score] of Object.entries(session.artistAffinity)) {
    if (score <= -2) {
      excludeArtists.push(artist);
    } else if (score >= 2) {
      boostPairs.push({ artist, score });
    }
  }

  boostPairs.sort((a, b) => b.score - a.score);

  return {
    excludeArtists: excludeArtists.slice(0, 12),
    boostArtists: boostPairs.slice(0, 5).map((p) => p.artist),
    diversity: session.settings2.diversity,
    moodEnergy: session.settings2.moodEnergy,
  };
}
