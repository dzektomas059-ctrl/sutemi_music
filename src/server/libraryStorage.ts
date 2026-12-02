import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type {
  AppSettings,
  EqualizerSettings,
  HistoryEntry,
  LibrarySnapshot,
  Playlist,
  Track,
  WaveSettings,
} from '../types/music';
import {
  mergeLibrarySnapshots,
  sanitizeTrackForPersistence,
} from '../utils/libraryMerge';

const DATA_DIR = process.env.APP_DATA_DIR || path.resolve(process.cwd(), '.data');
const LIBRARY_FILE = path.join(DATA_DIR, 'library.json');

function createEmptySnapshot(): LibrarySnapshot {
  return {
    version: 1,
    updatedAt: 0,
    likedTracks: [],
    dislikedIds: [],
    playlists: [],
    savedAlbums: [],
    savedArtists: [],
    history: [],
    podcastProgress: [],
    concertBookmarks: [],
    searchHistory: [],
  };
}

let memorySnapshot: LibrarySnapshot = createEmptySnapshot();
let initialized = false;
let writeQueue: Promise<void> = Promise.resolve();

async function ensureDir(): Promise<void> {
  await fsp.mkdir(DATA_DIR, { recursive: true });
}

function enqueueDiskWrite(snapshotToPersist: LibrarySnapshot): Promise<void> {
  const payload = JSON.stringify(snapshotToPersist, null, 2);
  writeQueue = writeQueue
    .catch(() => undefined)
    .then(async () => {
      await ensureDir();
      const tmpFile = `${LIBRARY_FILE}.${process.pid}.${Date.now()}.tmp`;
      await fsp.writeFile(tmpFile, payload, 'utf8');
      await fsp.rename(tmpFile, LIBRARY_FILE);
    });
  return writeQueue;
}

export async function initLibraryStorage(): Promise<LibrarySnapshot> {
  if (initialized) return memorySnapshot;
  try {
    await ensureDir();
    if (fs.existsSync(LIBRARY_FILE)) {
      const raw = await fsp.readFile(LIBRARY_FILE, 'utf8');
      if (raw.trim()) {
        const parsed = JSON.parse(raw) as Partial<LibrarySnapshot>;
        memorySnapshot = mergeLibrarySnapshots(parsed, createEmptySnapshot());
      }
    }
  } catch (err) {
    console.warn('[libraryStorage] Failed to load library.json, starting fresh:', err);
    memorySnapshot = createEmptySnapshot();
  }
  initialized = true;
  return memorySnapshot;
}

export function getLibrarySnapshot(): LibrarySnapshot {
  return memorySnapshot;
}

export async function saveFullLibrarySnapshot(
  incoming: Partial<LibrarySnapshot>,
  mode: 'merge' | 'replace' = 'merge'
): Promise<LibrarySnapshot> {
  await initLibraryStorage();
  if (mode === 'replace') {
    memorySnapshot = mergeLibrarySnapshots(incoming, createEmptySnapshot());
  } else {
    memorySnapshot = mergeLibrarySnapshots(incoming, memorySnapshot);
  }
  await enqueueDiskWrite(memorySnapshot);
  return memorySnapshot;
}

export async function upsertLikeOnServer(params: {
  track: Track;
  liked: boolean;
}): Promise<LibrarySnapshot> {
  await initLibraryStorage();
  const cleanTrack = sanitizeTrackForPersistence(params.track);
  const prevLiked = memorySnapshot.likedTracks.filter((t) => t.id !== cleanTrack.id);
  const nextLiked = params.liked ? [cleanTrack, ...prevLiked] : prevLiked;
  const nextDisliked = params.liked
    ? memorySnapshot.dislikedIds.filter((id) => id !== cleanTrack.id)
    : memorySnapshot.dislikedIds;

  memorySnapshot = {
    ...memorySnapshot,
    updatedAt: Date.now(),
    likedTracks: nextLiked,
    dislikedIds: nextDisliked,
  };
  await enqueueDiskWrite(memorySnapshot);
  return memorySnapshot;
}

export async function updatePlaylistsOnServer(
  playlists: Playlist[]
): Promise<LibrarySnapshot> {
  await initLibraryStorage();
  const sanitized: Playlist[] = playlists
    .filter((pl) => pl && typeof pl.id === 'string' && pl.id.trim().length > 0)
    .map((pl) => ({
      ...pl,
      tracks: pl.tracks ? pl.tracks.map(sanitizeTrackForPersistence) : undefined,
    }));

  memorySnapshot = {
    ...memorySnapshot,
    updatedAt: Date.now(),
    playlists: sanitized,
  };
  await enqueueDiskWrite(memorySnapshot);
  return memorySnapshot;
}

export async function recordHistoryOnServer(
  entry: HistoryEntry
): Promise<LibrarySnapshot> {
  await initLibraryStorage();
  if (!entry?.track?.id) return memorySnapshot;
  const cleanEntry: HistoryEntry = {
    id: entry.id || `hist-${Date.now()}`,
    track: sanitizeTrackForPersistence(entry.track),
    playedAt: entry.playedAt || Date.now(),
  };
  const nextHistory = [
    cleanEntry,
    ...memorySnapshot.history.filter((h) => h.track?.id !== cleanEntry.track.id),
  ].slice(0, 150);

  memorySnapshot = {
    ...memorySnapshot,
    updatedAt: Date.now(),
    history: nextHistory,
  };
  await enqueueDiskWrite(memorySnapshot);
  return memorySnapshot;
}

export async function updateSettingsOnServer(partial: {
  waveSettings?: WaveSettings;
  eqSettings?: EqualizerSettings;
  appSettings?: AppSettings;
}): Promise<LibrarySnapshot> {
  await initLibraryStorage();
  memorySnapshot = {
    ...memorySnapshot,
    updatedAt: Date.now(),
    ...(partial.waveSettings ? { waveSettings: partial.waveSettings } : {}),
    ...(partial.eqSettings ? { eqSettings: partial.eqSettings } : {}),
    ...(partial.appSettings ? { appSettings: partial.appSettings } : {}),
  };
  await enqueueDiskWrite(memorySnapshot);
  return memorySnapshot;
}
