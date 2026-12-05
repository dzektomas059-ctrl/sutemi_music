import { create } from 'zustand';
import {
  DEFAULT_APP_SETTINGS,
  DEFAULT_WAVE_SETTINGS,
  dbStore,
  loadLocalSettings,
  saveAppSettingsLS,
  saveEqSettingsLS,
  saveWaveSettingsLS,
} from '../db/indexedDb';
import { CURATED_PLAYLISTS, DEFAULT_EQ_SETTINGS } from '../data/seedCatalog';
import { cleanTrackFilename, parseId3v2Tags, uint8ToDataUrl } from '../utils/audioMetadata';
import { createCoverDataUrl, extractPaletteFromTrack } from '../utils/coverArt';
import {
  fetchLibraryStateApi,
  saveLibraryStateApi,
  syncLibraryHistoryApi,
  syncLibraryLikeApi,
  syncLibraryPlaylistsApi,
} from '../api/musicClient';
import {
  mergeLibrarySnapshots,
  repairTrackWithLocalMap,
  sanitizeTrackForPersistence,
} from '../utils/libraryMerge';
import { usePlayerStore } from './usePlayerStore';
import type {
  Album,
  Artist,
  BackupBundle,
  ConcertBookmark,
  HistoryEntry,
  LibrarySnapshot,
  LocalTrackRecord,
  Playlist,
  PodcastProgress,
  Track,
} from '../types/music';

interface LibraryState {
  hydrated: boolean;
  likedTracks: Track[];
  dislikedIds: string[];
  playlists: Playlist[];
  savedAlbums: Album[];
  savedArtists: Artist[];
  history: HistoryEntry[];
  localTracks: Track[];
  localRecordsMeta: Record<string, { fileName: string; fileSize: number; addedAt: number }>;
  localBlobUrls: Record<string, string>;
  podcastProgress: Record<string, PodcastProgress>;
  concertBookmarks: Record<string, ConcertBookmark>;
  searchHistory: string[];

  hydrate: () => Promise<void>;
  isLiked: (id: string) => boolean;
  isDisliked: (id: string) => boolean;
  toggleLike: (track: Track) => Promise<boolean>;
  markDisliked: (trackId: string) => Promise<void>;

  createPlaylist: (title: string, description?: string, initialTracks?: Track[]) => Promise<Playlist>;
  updatePlaylist: (
    playlistId: string,
    patch: Partial<Pick<Playlist, 'title' | 'description' | 'coverUrl'>>
  ) => Promise<void>;
  deletePlaylist: (playlistId: string) => Promise<void>;
  addTrackToPlaylist: (playlistId: string, track: Track) => Promise<void>;
  removeTrackFromPlaylist: (playlistId: string, trackId: string) => Promise<void>;
  reorderPlaylistTracks: (playlistId: string, fromIndex: number, toIndex: number) => Promise<void>;

  toggleSaveAlbum: (album: Album) => Promise<boolean>;
  isAlbumSaved: (albumId: string) => boolean;
  toggleSaveArtist: (artist: Artist) => Promise<boolean>;
  isArtistSaved: (artistId: string) => boolean;

  recordHistory: (track: Track) => Promise<void>;
  clearHistory: () => Promise<void>;

  importLocalFiles: (files: FileList | File[]) => Promise<Track[]>;
  deleteLocalTrack: (trackId: string) => Promise<void>;

  savePodcastPosition: (progress: PodcastProgress) => Promise<void>;
  setConcertStatus: (concertId: string, status: 'going' | 'interested' | null) => Promise<void>;

  addSearchQuery: (query: string) => Promise<void>;
  removeSearchQuery: (query: string) => Promise<void>;
  clearSearchHistory: () => Promise<void>;

  exportBackupJson: () => Promise<string>;
  importBackupJson: (rawJson: string) => Promise<void>;
}

function buildSnapshotFromState(state: LibraryState): LibrarySnapshot {
  const player = usePlayerStore.getState();
  return {
    version: 1,
    updatedAt: Date.now(),
    likedTracks: state.likedTracks.map(sanitizeTrackForPersistence),
    dislikedIds: [...state.dislikedIds],
    playlists: state.playlists.map((p) => ({
      ...p,
      tracks: p.tracks ? p.tracks.map(sanitizeTrackForPersistence) : undefined,
    })),
    savedAlbums: [...state.savedAlbums],
    savedArtists: [...state.savedArtists],
    history: state.history.map((h) => ({
      ...h,
      track: sanitizeTrackForPersistence(h.track),
    })),
    podcastProgress: Object.values(state.podcastProgress),
    concertBookmarks: Object.values(state.concertBookmarks),
    searchHistory: [...state.searchHistory],
    waveSettings: player.waveSettings,
    eqSettings: player.eqSettings,
    appSettings: player.appSettings,
  };
}

export const useLibraryStore = create<LibraryState>((set, get) => ({
  hydrated: false,
  likedTracks: [],
  dislikedIds: [],
  playlists: [],
  savedAlbums: [],
  savedArtists: [],
  history: [],
  localTracks: [],
  localRecordsMeta: {},
  localBlobUrls: {},
  podcastProgress: {},
  concertBookmarks: {},
  searchHistory: [],

  hydrate: async () => {
    if (get().hydrated) return;
    const waveBeforeHydrate = JSON.stringify(usePlayerStore.getState().waveSettings);
    const eqBeforeHydrate = JSON.stringify(usePlayerStore.getState().eqSettings);
    const appBeforeHydrate = JSON.stringify(usePlayerStore.getState().appSettings);
    try {
      const [idbRes, serverRes] = await Promise.allSettled([
        dbStore.loadAll(),
        fetchLibraryStateApi(),
      ]);

      const data =
        idbRes.status === 'fulfilled'
          ? idbRes.value
          : {
              likedTracks: [],
              dislikedIds: [],
              playlists: [],
              savedAlbums: [],
              savedArtists: [],
              history: [],
              localRecords: [],
              podcastProgress: [],
              concertBookmarks: [],
              searchHistory: [],
            };
      const serverSnapshot = serverRes.status === 'fulfilled' ? serverRes.value : null;

      const localBlobUrls: Record<string, string> = {};
      const localRecordsMeta: Record<string, { fileName: string; fileSize: number; addedAt: number }> = {};
      const localTracks: Track[] = data.localRecords.map((rec) => {
        const objectUrl = URL.createObjectURL(rec.audioBlob);
        localBlobUrls[rec.id] = objectUrl;
        localRecordsMeta[rec.id] = {
          fileName: rec.fileName,
          fileSize: rec.fileSize,
          addedAt: rec.addedAt,
        };
        return {
          ...rec.track,
          audioUrl: objectUrl,
          coverUrl: rec.coverDataUrl || rec.track.coverUrl,
        };
      });

      const localSettings = loadLocalSettings();
      const hasLsWave =
        typeof localStorage !== 'undefined' && localStorage.getItem('ym_wave_settings_v1') !== null;
      const hasLsEq =
        typeof localStorage !== 'undefined' && localStorage.getItem('ym_eq_settings_v1') !== null;
      const hasLsApp =
        typeof localStorage !== 'undefined' && localStorage.getItem('ym_app_settings_v1') !== null;

      const idbSnapshot: Partial<LibrarySnapshot> = {
        version: 1,
        updatedAt: Date.now(),
        likedTracks: data.likedTracks,
        dislikedIds: data.dislikedIds,
        playlists: data.playlists,
        savedAlbums: data.savedAlbums,
        savedArtists: data.savedArtists,
        history: data.history,
        podcastProgress: data.podcastProgress,
        concertBookmarks: data.concertBookmarks,
        searchHistory: data.searchHistory,
        ...(hasLsWave ? { waveSettings: localSettings.waveSettings } : {}),
        ...(hasLsEq ? { eqSettings: localSettings.eqSettings } : {}),
        ...(hasLsApp ? { appSettings: localSettings.appSettings } : {}),
      };

      const merged = mergeLibrarySnapshots(idbSnapshot, serverSnapshot);

      let playlists: Playlist[] = merged.playlists.map((pl) => ({
        ...pl,
        tracks: pl.tracks
          ? pl.tracks.map((t) => repairTrackWithLocalMap(t, localBlobUrls))
          : undefined,
      }));

      if (playlists.length === 0) {
        playlists = [
          {
            ...CURATED_PLAYLISTS[4],
            id: 'user-playlist-default',
            isSystem: false,
          },
        ];
      }

      const likedTracks = merged.likedTracks.map((t) =>
        repairTrackWithLocalMap(t, localBlobUrls)
      );
      const history = merged.history.map((h) => ({
        ...h,
        track: repairTrackWithLocalMap(h.track, localBlobUrls),
      }));

      const podcastProgress: Record<string, PodcastProgress> = {};
      for (const pp of merged.podcastProgress) {
        podcastProgress[pp.episodeId] = pp;
      }

      const concertBookmarks: Record<string, ConcertBookmark> = {};
      for (const cb of merged.concertBookmarks) {
        concertBookmarks[cb.concertId] = cb;
      }

      const mergedWave = {
        ...DEFAULT_WAVE_SETTINGS,
        ...(merged.waveSettings || localSettings.waveSettings),
        onlyFullTracksInWave:
          (merged.waveSettings || localSettings.waveSettings).onlyFullTracksInWave ?? true,
      };
      const mergedEq = {
        ...DEFAULT_EQ_SETTINGS,
        ...(merged.eqSettings || localSettings.eqSettings),
      };
      const mergedApp = {
        ...DEFAULT_APP_SETTINGS,
        ...(merged.appSettings || localSettings.appSettings),
      };

      const playerNow = usePlayerStore.getState();
      const waveChangedDuringHydrate = JSON.stringify(playerNow.waveSettings) !== waveBeforeHydrate;
      const eqChangedDuringHydrate = JSON.stringify(playerNow.eqSettings) !== eqBeforeHydrate;
      const appChangedDuringHydrate = JSON.stringify(playerNow.appSettings) !== appBeforeHydrate;

      const finalWave = waveChangedDuringHydrate ? playerNow.waveSettings : mergedWave;
      const finalEq = eqChangedDuringHydrate ? playerNow.eqSettings : mergedEq;
      const finalApp = appChangedDuringHydrate ? playerNow.appSettings : mergedApp;

      saveWaveSettingsLS(finalWave);
      saveEqSettingsLS(finalEq);
      saveAppSettingsLS(finalApp);

      usePlayerStore.setState({
        waveSettings: finalWave,
        eqSettings: finalEq,
        appSettings: finalApp,
        currentTrack: playerNow.currentTrack
          ? repairTrackWithLocalMap(playerNow.currentTrack, localBlobUrls)
          : playerNow.currentTrack,
        queue: playerNow.queue.map((t) => repairTrackWithLocalMap(t, localBlobUrls)),
        originalQueue: playerNow.originalQueue.map((t) =>
          repairTrackWithLocalMap(t, localBlobUrls)
        ),
      });

      set({
        hydrated: true,
        likedTracks,
        dislikedIds: merged.dislikedIds,
        playlists,
        savedAlbums: merged.savedAlbums,
        savedArtists: merged.savedArtists,
        history,
        localTracks,
        localRecordsMeta,
        localBlobUrls,
        podcastProgress,
        concertBookmarks,
        searchHistory: merged.searchHistory,
      });

      // Persist reconciled snapshot back to IndexedDB and server disk storage in the background
      void dbStore
        .importBackup({
          version: 1,
          exportedAt: new Date().toISOString(),
          likedTracks: likedTracks.map(sanitizeTrackForPersistence),
          dislikedIds: merged.dislikedIds,
          playlists: playlists.map((p) => ({
            ...p,
            tracks: p.tracks ? p.tracks.map(sanitizeTrackForPersistence) : undefined,
          })),
          savedAlbums: merged.savedAlbums,
          savedArtists: merged.savedArtists,
          history: history.map((h) => ({
            ...h,
            track: sanitizeTrackForPersistence(h.track),
          })),
          podcastProgress: merged.podcastProgress,
          concertBookmarks: merged.concertBookmarks,
          searchHistory: merged.searchHistory,
          waveSettings: finalWave,
          eqSettings: finalEq,
          appSettings: finalApp,
        })
        .catch(() => undefined);

      void saveLibraryStateApi(
        {
          ...merged,
          playlists,
          waveSettings: finalWave,
          eqSettings: finalEq,
          appSettings: finalApp,
        },
        'merge'
      );
    } catch {
      set({ hydrated: true });
    }
  },

  isLiked: (id) => get().likedTracks.some((t) => t.id === id),
  isDisliked: (id) => get().dislikedIds.includes(id),

  toggleLike: async (track) => {
    const exists = get().likedTracks.some((t) => t.id === track.id);
    if (exists) {
      set((s) => ({ likedTracks: s.likedTracks.filter((t) => t.id !== track.id) }));
      await dbStore.removeLike(track.id);
      await syncLibraryLikeApi(sanitizeTrackForPersistence(track), false);
      return false;
    } else {
      const cleanTrack = { ...track };
      set((s) => ({
        likedTracks: [cleanTrack, ...s.likedTracks.filter((t) => t.id !== track.id)],
        dislikedIds: s.dislikedIds.filter((id) => id !== track.id),
      }));
      await dbStore.putLike(sanitizeTrackForPersistence(cleanTrack));
      await dbStore.removeDislike(track.id);
      await syncLibraryLikeApi(sanitizeTrackForPersistence(cleanTrack), true);
      return true;
    }
  },

  markDisliked: async (trackId) => {
    set((s) => ({
      dislikedIds: s.dislikedIds.includes(trackId) ? s.dislikedIds : [trackId, ...s.dislikedIds],
      likedTracks: s.likedTracks.filter((t) => t.id !== trackId),
    }));
    await dbStore.putDislike(trackId);
    await dbStore.removeLike(trackId);
    void saveLibraryStateApi(buildSnapshotFromState(get()), 'replace');
  },

  createPlaylist: async (title, description = '', initialTracks = []) => {
    const id = `pl-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const coverUrl =
      initialTracks[0]?.coverUrl ||
      createCoverDataUrl(title, `${initialTracks.length} треков`, ['#FFDB4D', '#EC4899', '#1E1B4B'], Date.now());
    const playlist: Playlist = {
      id,
      title: title.trim() || 'Новый плейлист',
      description: description.trim(),
      coverUrl,
      trackIds: initialTracks.map((t) => t.id),
      tracks: initialTracks,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      isSystem: false,
    };
    const nextPlaylists = [playlist, ...get().playlists];
    await dbStore.putPlaylist({
      ...playlist,
      tracks: playlist.tracks?.map(sanitizeTrackForPersistence),
    });
    set({ playlists: nextPlaylists });
    void syncLibraryPlaylistsApi(nextPlaylists);
    return playlist;
  },

  updatePlaylist: async (playlistId, patch) => {
    const current = get().playlists.find((p) => p.id === playlistId);
    if (!current) return;
    const updated: Playlist = { ...current, ...patch, updatedAt: Date.now() };
    const nextPlaylists = get().playlists.map((p) => (p.id === playlistId ? updated : p));
    await dbStore.putPlaylist({
      ...updated,
      tracks: updated.tracks?.map(sanitizeTrackForPersistence),
    });
    set({ playlists: nextPlaylists });
    void syncLibraryPlaylistsApi(nextPlaylists);
  },

  deletePlaylist: async (playlistId) => {
    const nextPlaylists = get().playlists.filter((p) => p.id !== playlistId);
    await dbStore.deletePlaylist(playlistId);
    set({ playlists: nextPlaylists });
    void syncLibraryPlaylistsApi(nextPlaylists);
  },

  addTrackToPlaylist: async (playlistId, track) => {
    const current = get().playlists.find((p) => p.id === playlistId);
    if (!current) return;
    const existingTracks = current.tracks || [];
    if (existingTracks.some((t) => t.id === track.id)) return;
    const nextTracks = [...existingTracks, track];
    const updated: Playlist = {
      ...current,
      tracks: nextTracks,
      trackIds: nextTracks.map((t) => t.id),
      coverUrl: current.tracks?.length ? current.coverUrl : track.coverUrl || current.coverUrl,
      updatedAt: Date.now(),
    };
    const nextPlaylists = get().playlists.map((p) => (p.id === playlistId ? updated : p));
    await dbStore.putPlaylist({
      ...updated,
      tracks: updated.tracks?.map(sanitizeTrackForPersistence),
    });
    set({ playlists: nextPlaylists });
    void syncLibraryPlaylistsApi(nextPlaylists);
  },

  removeTrackFromPlaylist: async (playlistId, trackId) => {
    const current = get().playlists.find((p) => p.id === playlistId);
    if (!current) return;
    const nextTracks = (current.tracks || []).filter((t) => t.id !== trackId);
    const updated: Playlist = {
      ...current,
      tracks: nextTracks,
      trackIds: nextTracks.map((t) => t.id),
      updatedAt: Date.now(),
    };
    const nextPlaylists = get().playlists.map((p) => (p.id === playlistId ? updated : p));
    await dbStore.putPlaylist({
      ...updated,
      tracks: updated.tracks?.map(sanitizeTrackForPersistence),
    });
    set({ playlists: nextPlaylists });
    void syncLibraryPlaylistsApi(nextPlaylists);
  },

  reorderPlaylistTracks: async (playlistId, fromIndex, toIndex) => {
    const current = get().playlists.find((p) => p.id === playlistId);
    if (!current || !current.tracks) return;
    const list = [...current.tracks];
    if (
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= list.length ||
      toIndex >= list.length ||
      fromIndex === toIndex
    ) {
      return;
    }
    const [moved] = list.splice(fromIndex, 1);
    list.splice(toIndex, 0, moved);
    const updated: Playlist = {
      ...current,
      tracks: list,
      trackIds: list.map((t) => t.id),
      updatedAt: Date.now(),
    };
    const nextPlaylists = get().playlists.map((p) => (p.id === playlistId ? updated : p));
    await dbStore.putPlaylist({
      ...updated,
      tracks: updated.tracks?.map(sanitizeTrackForPersistence),
    });
    set({ playlists: nextPlaylists });
    void syncLibraryPlaylistsApi(nextPlaylists);
  },

  toggleSaveAlbum: async (album) => {
    const exists = get().savedAlbums.some((a) => a.id === album.id);
    if (exists) {
      await dbStore.deleteSavedAlbum(album.id);
      set((s) => ({ savedAlbums: s.savedAlbums.filter((a) => a.id !== album.id) }));
      void saveLibraryStateApi(buildSnapshotFromState(get()), 'replace');
      return false;
    }
    await dbStore.putSavedAlbum(album);
    set((s) => ({ savedAlbums: [album, ...s.savedAlbums] }));
    void saveLibraryStateApi(buildSnapshotFromState(get()), 'replace');
    return true;
  },

  isAlbumSaved: (albumId) => get().savedAlbums.some((a) => a.id === albumId),

  toggleSaveArtist: async (artist) => {
    const exists = get().savedArtists.some((a) => a.id === artist.id);
    if (exists) {
      await dbStore.deleteSavedArtist(artist.id);
      set((s) => ({ savedArtists: s.savedArtists.filter((a) => a.id !== artist.id) }));
      void saveLibraryStateApi(buildSnapshotFromState(get()), 'replace');
      return false;
    }
    await dbStore.putSavedArtist(artist);
    set((s) => ({ savedArtists: [artist, ...s.savedArtists] }));
    void saveLibraryStateApi(buildSnapshotFromState(get()), 'replace');
    return true;
  },

  isArtistSaved: (artistId) => get().savedArtists.some((a) => a.id === artistId),

  recordHistory: async (track) => {
    const entry: HistoryEntry = {
      id: `${track.id}-${Date.now()}`,
      track: sanitizeTrackForPersistence(track),
      playedAt: Date.now(),
    };
    await dbStore.putHistory(entry);
    set((s) => ({
      history: [{ ...entry, track }, ...s.history.filter((h) => h.track.id !== track.id)].slice(0, 150),
    }));
    void syncLibraryHistoryApi(entry);
  },

  clearHistory: async () => {
    await dbStore.clearHistory();
    set({ history: [] });
    void saveLibraryStateApi(buildSnapshotFromState(get()), 'replace');
  },

  importLocalFiles: async (fileList) => {
    const files = Array.from(fileList).filter((f) =>
      /\.(mp3|flac|wav|ogg|m4a|aac|opus)$/i.test(f.name) || f.type.startsWith('audio/')
    );
    const added: Track[] = [];
    const newUrls: Record<string, string> = {};
    const newMeta: Record<string, { fileName: string; fileSize: number; addedAt: number }> = {};

    for (const file of files) {
      const id = `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const fallbackNames = cleanTrackFilename(file.name);
      let tags: ReturnType<typeof parseId3v2Tags> = {};

      try {
        const headerBuf = await file.slice(0, 512 * 1024).arrayBuffer();
        tags = parseId3v2Tags(headerBuf);
      } catch {
        // fallback to filename
      }

      const title = tags.title || fallbackNames.title;
      const artist = tags.artist || fallbackNames.artist;
      const album = tags.album || 'Локальная медиатека';
      const palette = extractPaletteFromTrack(title, artist);
      const coverDataUrl =
        tags.coverBytes && tags.coverBytes.length > 0
          ? uint8ToDataUrl(tags.coverBytes, tags.coverMime || 'image/jpeg')
          : createCoverDataUrl(title, artist, palette, added.length);

      let duration = 180;
      const blobUrl = URL.createObjectURL(file);
      try {
        duration = await new Promise<number>((resolve) => {
          const probe = new Audio();
          probe.preload = 'metadata';
          probe.src = blobUrl;
          const timer = window.setTimeout(() => resolve(180), 1500);
          probe.onloadedmetadata = () => {
            window.clearTimeout(timer);
            resolve(Number.isFinite(probe.duration) && probe.duration > 0 ? probe.duration : 180);
          };
          probe.onerror = () => {
            window.clearTimeout(timer);
            resolve(180);
          };
        });
      } catch {
        duration = 180;
      }

      const track: Track = {
        id,
        title,
        artist,
        album,
        duration,
        coverUrl: coverDataUrl,
        audioUrl: blobUrl,
        source: 'local',
        genre: tags.genre || 'Локальный файл',
        year: tags.year,
        palette,
      };

      const record: LocalTrackRecord = {
        id,
        track: { ...track, audioUrl: '' },
        audioBlob: file,
        coverDataUrl,
        fileName: file.name,
        fileSize: file.size,
        addedAt: Date.now(),
      };

      await dbStore.putLocalTrack(record);
      newUrls[id] = blobUrl;
      newMeta[id] = { fileName: file.name, fileSize: file.size, addedAt: record.addedAt };
      added.push(track);
    }

    if (added.length > 0) {
      set((s) => ({
        localTracks: [...added, ...s.localTracks],
        localBlobUrls: { ...s.localBlobUrls, ...newUrls },
        localRecordsMeta: { ...s.localRecordsMeta, ...newMeta },
      }));
    }

    return added;
  },

  deleteLocalTrack: async (trackId) => {
    const url = get().localBlobUrls[trackId];
    if (url) URL.revokeObjectURL(url);
    await dbStore.deleteLocalTrack(trackId);
    set((s) => {
      const nextUrls = { ...s.localBlobUrls };
      delete nextUrls[trackId];
      const nextMeta = { ...s.localRecordsMeta };
      delete nextMeta[trackId];
      return {
        localTracks: s.localTracks.filter((t) => t.id !== trackId),
        localBlobUrls: nextUrls,
        localRecordsMeta: nextMeta,
      };
    });
  },

  savePodcastPosition: async (progress) => {
    await dbStore.putPodcastProgress(progress);
    set((s) => ({
      podcastProgress: { ...s.podcastProgress, [progress.episodeId]: progress },
    }));
    void saveLibraryStateApi(buildSnapshotFromState(get()), 'merge');
  },

  setConcertStatus: async (concertId, status) => {
    if (!status) {
      await dbStore.deleteConcertBookmark(concertId);
      set((s) => {
        const next = { ...s.concertBookmarks };
        delete next[concertId];
        return { concertBookmarks: next };
      });
      void saveLibraryStateApi(buildSnapshotFromState(get()), 'replace');
      return;
    }
    const bookmark: ConcertBookmark = { concertId, status, updatedAt: Date.now() };
    await dbStore.putConcertBookmark(bookmark);
    set((s) => ({
      concertBookmarks: { ...s.concertBookmarks, [concertId]: bookmark },
    }));
    void saveLibraryStateApi(buildSnapshotFromState(get()), 'replace');
  },

  addSearchQuery: async (query) => {
    const clean = query.trim();
    if (!clean) return;
    await dbStore.putSearchQuery(clean);
    set((s) => ({
      searchHistory: [clean, ...s.searchHistory.filter((q) => q !== clean)].slice(0, 20),
    }));
    void saveLibraryStateApi(buildSnapshotFromState(get()), 'replace');
  },

  removeSearchQuery: async (query) => {
    await dbStore.deleteSearchQuery(query);
    set((s) => ({ searchHistory: s.searchHistory.filter((q) => q !== query) }));
    void saveLibraryStateApi(buildSnapshotFromState(get()), 'replace');
  },

  clearSearchHistory: async () => {
    await dbStore.clearSearchHistory();
    set({ searchHistory: [] });
    void saveLibraryStateApi(buildSnapshotFromState(get()), 'replace');
  },

  exportBackupJson: async () => {
    const bundle = await dbStore.exportBackup();
    return JSON.stringify(bundle, null, 2);
  },

  importBackupJson: async (rawJson) => {
    const parsed = JSON.parse(rawJson) as BackupBundle;
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.likedTracks)) {
      throw new Error('Некорректный формат файла резервной копии');
    }
    await dbStore.importBackup(parsed);
    await saveLibraryStateApi(
      {
        version: 1,
        updatedAt: Date.now(),
        likedTracks: parsed.likedTracks || [],
        dislikedIds: parsed.dislikedIds || [],
        playlists: parsed.playlists || [],
        savedAlbums: parsed.savedAlbums || [],
        savedArtists: parsed.savedArtists || [],
        history: parsed.history || [],
        podcastProgress: parsed.podcastProgress || [],
        concertBookmarks: parsed.concertBookmarks || [],
        searchHistory: parsed.searchHistory || [],
        waveSettings: parsed.waveSettings,
        eqSettings: parsed.eqSettings,
        appSettings: parsed.appSettings,
      },
      'replace'
    );
    set({ hydrated: false });
    await get().hydrate();
  },
}));
