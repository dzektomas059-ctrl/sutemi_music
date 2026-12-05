import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type {
  Album,
  AppSettings,
  Artist,
  BackupBundle,
  ConcertBookmark,
  EqualizerSettings,
  HistoryEntry,
  LocalTrackRecord,
  Playlist,
  PodcastProgress,
  Track,
  WaveSettings,
} from '../types/music';
import { DEFAULT_EQ_SETTINGS } from '../data/seedCatalog';

interface YmDatabase extends DBSchema {
  likedTracks: {
    key: string;
    value: Track & { likedAt: number };
  };
  dislikedIds: {
    key: string;
    value: { id: string; createdAt: number };
  };
  playlists: {
    key: string;
    value: Playlist;
  };
  savedAlbums: {
    key: string;
    value: Album;
  };
  savedArtists: {
    key: string;
    value: Artist;
  };
  history: {
    key: string;
    value: HistoryEntry;
  };
  localTracks: {
    key: string;
    value: LocalTrackRecord;
  };
  podcastProgress: {
    key: string;
    value: PodcastProgress;
  };
  concertBookmarks: {
    key: string;
    value: ConcertBookmark;
  };
  searchHistory: {
    key: string;
    value: { query: string; createdAt: number };
  };
}

const DB_NAME = 'ym_local_music_db';
const DB_VERSION = 1;

let dbPromise: Promise<IDBPDatabase<YmDatabase>> | null = null;

function getDb(): Promise<IDBPDatabase<YmDatabase>> {
  if (!dbPromise) {
    dbPromise = openDB<YmDatabase>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('likedTracks')) {
          db.createObjectStore('likedTracks', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('dislikedIds')) {
          db.createObjectStore('dislikedIds', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('playlists')) {
          db.createObjectStore('playlists', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('savedAlbums')) {
          db.createObjectStore('savedAlbums', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('savedArtists')) {
          db.createObjectStore('savedArtists', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('history')) {
          db.createObjectStore('history', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('localTracks')) {
          db.createObjectStore('localTracks', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('podcastProgress')) {
          db.createObjectStore('podcastProgress', { keyPath: 'episodeId' });
        }
        if (!db.objectStoreNames.contains('concertBookmarks')) {
          db.createObjectStore('concertBookmarks', { keyPath: 'concertId' });
        }
        if (!db.objectStoreNames.contains('searchHistory')) {
          db.createObjectStore('searchHistory', { keyPath: 'query' });
        }
      },
    });
  }
  return dbPromise;
}

const LS_KEYS = {
  waveSettings: 'ym_wave_settings_v1',
  eqSettings: 'ym_eq_settings_v1',
  appSettings: 'ym_app_settings_v1',
  volume: 'ym_volume_v1',
};

export const DEFAULT_WAVE_SETTINGS: WaveSettings = {
  activity: 'any',
  character: 'any',
  mood: 'any',
  language: 'any',
  onlyFullTracksInWave: true,
};

export const DEFAULT_APP_SETTINGS: AppSettings = {
  brandTitle: 'Sutemi Музыка',
  auraIntensity: 1,
  showHotkeysHint: true,
  preferHighQualityStream: true,
  enableYoutubeFallback: true,
  enablePreviewFallback: true,
};

export function loadLocalSettings(): {
  waveSettings: WaveSettings;
  eqSettings: EqualizerSettings;
  appSettings: AppSettings;
  volume: number;
} {
  try {
    const waveRaw = localStorage.getItem(LS_KEYS.waveSettings);
    const eqRaw = localStorage.getItem(LS_KEYS.eqSettings);
    const appRaw = localStorage.getItem(LS_KEYS.appSettings);
    const volRaw = localStorage.getItem(LS_KEYS.volume);
    const parsedWave = waveRaw ? (JSON.parse(waveRaw) as Partial<WaveSettings>) : {};
    const parsedApp = appRaw ? (JSON.parse(appRaw) as Partial<AppSettings>) : {};
    const migratedBrand =
      !parsedApp.brandTitle || parsedApp.brandTitle === 'Яндекс Музыка'
        ? DEFAULT_APP_SETTINGS.brandTitle
        : parsedApp.brandTitle;
    return {
      waveSettings: {
        ...DEFAULT_WAVE_SETTINGS,
        ...parsedWave,
        onlyFullTracksInWave: parsedWave.onlyFullTracksInWave ?? true,
      },
      eqSettings: eqRaw ? { ...DEFAULT_EQ_SETTINGS, ...JSON.parse(eqRaw) } : DEFAULT_EQ_SETTINGS,
      appSettings: {
        ...DEFAULT_APP_SETTINGS,
        ...parsedApp,
        brandTitle: migratedBrand,
        enablePreviewFallback: parsedApp.enablePreviewFallback ?? true,
      },
      volume: volRaw !== null ? Math.min(1, Math.max(0, Number(volRaw))) : 0.8,
    };
  } catch {
    return {
      waveSettings: DEFAULT_WAVE_SETTINGS,
      eqSettings: DEFAULT_EQ_SETTINGS,
      appSettings: DEFAULT_APP_SETTINGS,
      volume: 0.8,
    };
  }
}

export function saveWaveSettingsLS(settings: WaveSettings): void {
  try {
    localStorage.setItem(LS_KEYS.waveSettings, JSON.stringify(settings));
  } catch {
    // ignore storage quota errors
  }
}

export function saveEqSettingsLS(settings: EqualizerSettings): void {
  try {
    localStorage.setItem(LS_KEYS.eqSettings, JSON.stringify(settings));
  } catch {
    // ignore storage quota errors
  }
}

export function saveAppSettingsLS(settings: AppSettings): void {
  try {
    localStorage.setItem(LS_KEYS.appSettings, JSON.stringify(settings));
  } catch {
    // ignore storage quota errors
  }
}

export function saveVolumeLS(volume: number): void {
  try {
    localStorage.setItem(LS_KEYS.volume, String(volume));
  } catch {
    // ignore storage quota errors
  }
}

export const dbStore = {
  async loadAll() {
    const db = await getDb();
    const [
      likedRaw,
      dislikedRaw,
      playlistsRaw,
      savedAlbums,
      savedArtists,
      historyRaw,
      localRecords,
      podcastProgress,
      concertBookmarks,
      searchRaw,
    ] = await Promise.all([
      db.getAll('likedTracks'),
      db.getAll('dislikedIds'),
      db.getAll('playlists'),
      db.getAll('savedAlbums'),
      db.getAll('savedArtists'),
      db.getAll('history'),
      db.getAll('localTracks'),
      db.getAll('podcastProgress'),
      db.getAll('concertBookmarks'),
      db.getAll('searchHistory'),
    ]);

    const likedTracks = likedRaw
      .sort((a, b) => b.likedAt - a.likedAt)
      .map(({ likedAt: _likedAt, ...track }) => track as Track);

    const history = historyRaw.sort((a, b) => b.playedAt - a.playedAt).slice(0, 150);
    const playlists = playlistsRaw.sort((a, b) => b.updatedAt - a.updatedAt);
    const searchHistory = searchRaw
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((item) => item.query);

    return {
      likedTracks,
      dislikedIds: dislikedRaw.map((d) => d.id),
      playlists,
      savedAlbums,
      savedArtists,
      history,
      localRecords,
      podcastProgress,
      concertBookmarks,
      searchHistory,
    };
  },

  async putLike(track: Track) {
    const db = await getDb();
    await db.put('likedTracks', { ...track, likedAt: Date.now() });
  },

  async removeLike(id: string) {
    const db = await getDb();
    await db.delete('likedTracks', id);
  },

  async putDislike(id: string) {
    const db = await getDb();
    await db.put('dislikedIds', { id, createdAt: Date.now() });
  },

  async removeDislike(id: string) {
    const db = await getDb();
    await db.delete('dislikedIds', id);
  },

  async putPlaylist(playlist: Playlist) {
    const db = await getDb();
    await db.put('playlists', playlist);
  },

  async deletePlaylist(id: string) {
    const db = await getDb();
    await db.delete('playlists', id);
  },

  async putSavedAlbum(album: Album) {
    const db = await getDb();
    await db.put('savedAlbums', album);
  },

  async deleteSavedAlbum(id: string) {
    const db = await getDb();
    await db.delete('savedAlbums', id);
  },

  async putSavedArtist(artist: Artist) {
    const db = await getDb();
    await db.put('savedArtists', artist);
  },

  async deleteSavedArtist(id: string) {
    const db = await getDb();
    await db.delete('savedArtists', id);
  },

  async putHistory(entry: HistoryEntry) {
    const db = await getDb();
    await db.put('history', entry);
  },

  async clearHistory() {
    const db = await getDb();
    await db.clear('history');
  },

  async putLocalTrack(record: LocalTrackRecord) {
    const db = await getDb();
    await db.put('localTracks', record);
  },

  async deleteLocalTrack(id: string) {
    const db = await getDb();
    await db.delete('localTracks', id);
  },

  async putPodcastProgress(progress: PodcastProgress) {
    const db = await getDb();
    await db.put('podcastProgress', progress);
  },

  async putConcertBookmark(bookmark: ConcertBookmark) {
    const db = await getDb();
    await db.put('concertBookmarks', bookmark);
  },

  async deleteConcertBookmark(concertId: string) {
    const db = await getDb();
    await db.delete('concertBookmarks', concertId);
  },

  async putSearchQuery(query: string) {
    const db = await getDb();
    await db.put('searchHistory', { query, createdAt: Date.now() });
  },

  async deleteSearchQuery(query: string) {
    const db = await getDb();
    await db.delete('searchHistory', query);
  },

  async clearSearchHistory() {
    const db = await getDb();
    await db.clear('searchHistory');
  },

  async exportBackup(): Promise<BackupBundle> {
    const data = await this.loadAll();
    const localSettings = loadLocalSettings();
    return {
      version: 1,
      exportedAt: new Date().toISOString(),
      likedTracks: data.likedTracks,
      dislikedIds: data.dislikedIds,
      playlists: data.playlists,
      savedAlbums: data.savedAlbums,
      savedArtists: data.savedArtists,
      history: data.history,
      podcastProgress: data.podcastProgress,
      concertBookmarks: data.concertBookmarks,
      searchHistory: data.searchHistory,
      waveSettings: localSettings.waveSettings,
      eqSettings: localSettings.eqSettings,
      appSettings: localSettings.appSettings,
    };
  },

  async importBackup(bundle: BackupBundle): Promise<void> {
    const db = await getDb();
    const tx = db.transaction(
      [
        'likedTracks',
        'dislikedIds',
        'playlists',
        'savedAlbums',
        'savedArtists',
        'history',
        'podcastProgress',
        'concertBookmarks',
        'searchHistory',
      ],
      'readwrite'
    );

    await Promise.all([
      ...(bundle.likedTracks || []).map((t, i) =>
        tx.objectStore('likedTracks').put({ ...t, likedAt: Date.now() - i * 1000 })
      ),
      ...(bundle.dislikedIds || []).map((id) =>
        tx.objectStore('dislikedIds').put({ id, createdAt: Date.now() })
      ),
      ...(bundle.playlists || []).map((p) => tx.objectStore('playlists').put(p)),
      ...(bundle.savedAlbums || []).map((a) => tx.objectStore('savedAlbums').put(a)),
      ...(bundle.savedArtists || []).map((ar) => tx.objectStore('savedArtists').put(ar)),
      ...(bundle.history || []).map((h) => tx.objectStore('history').put(h)),
      ...(bundle.podcastProgress || []).map((pp) => tx.objectStore('podcastProgress').put(pp)),
      ...(bundle.concertBookmarks || []).map((cb) => tx.objectStore('concertBookmarks').put(cb)),
      ...(bundle.searchHistory || []).map((query, idx) =>
        tx.objectStore('searchHistory').put({ query, createdAt: Date.now() - idx * 1000 })
      ),
    ]);
    await tx.done;

    if (bundle.waveSettings) saveWaveSettingsLS(bundle.waveSettings);
    if (bundle.eqSettings) saveEqSettingsLS(bundle.eqSettings);
    if (bundle.appSettings) saveAppSettingsLS(bundle.appSettings);
  },
};
