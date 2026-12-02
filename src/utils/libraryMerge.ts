import type {
  Album,
  Artist,
  ConcertBookmark,
  HistoryEntry,
  LibrarySnapshot,
  Playlist,
  PodcastProgress,
  Track,
} from '../types/music';

/**
 * Strips ephemeral/transient playback URLs before disk persistence,
 * while preserving user metadata and localServerId / youtubeVideoId / etc.
 */
export function sanitizeTrackForPersistence(track: Track): Track {
  const clean: Track = { ...track };
  if (clean.audioUrl && (clean.audioUrl.startsWith('blob:') || clean.audioUrl.startsWith('/api/audio/proxy-stream'))) {
    clean.audioUrl = '';
    if (clean.resolvedSource === 'youtube') {
      clean.resolvedSource = undefined;
    }
  }
  return clean;
}

/**
 * Repairs stale blob: URLs after app restart by rebinding matching local tracks
 * or clearing dead blob: URLs so the audio engine resolves a fresh stream instead of failing.
 */
export function repairTrackWithLocalMap(
  track: Track,
  localBlobUrls: Record<string, string>
): Track {
  if (track.audioUrl && track.audioUrl.startsWith('blob:')) {
    const rebound = localBlobUrls[track.id];
    if (rebound) {
      return { ...track, audioUrl: rebound };
    }
    return {
      ...track,
      audioUrl: '',
      resolvedSource: track.resolvedSource === 'local' ? undefined : track.resolvedSource,
    };
  }
  return track;
}

function dedupTracks(tracks: readonly Track[]): Track[] {
  const seen = new Set<string>();
  const out: Track[] = [];
  for (const t of tracks) {
    if (!t || !t.id || seen.has(t.id)) continue;
    seen.add(t.id);
    out.push(sanitizeTrackForPersistence(t));
  }
  return out;
}

function dedupById<T extends { id: string }>(items: readonly T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of items) {
    if (!item || !item.id || seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
  }
  return out;
}

export function mergeLibrarySnapshots(
  primary: Partial<LibrarySnapshot> | null | undefined,
  secondary: Partial<LibrarySnapshot> | null | undefined
): LibrarySnapshot {
  const a = primary || {};
  const b = secondary || {};

  const likedTracks = dedupTracks([...(a.likedTracks || []), ...(b.likedTracks || [])]);

  const dislikedSet = new Set<string>([...(a.dislikedIds || []), ...(b.dislikedIds || [])]);
  for (const liked of likedTracks) {
    dislikedSet.delete(liked.id);
  }

  // Merge playlists by id keeping the most recently updated copy, and sanitize tracks inside
  const playlistMap = new Map<string, Playlist>();
  for (const pl of [...(b.playlists || []), ...(a.playlists || [])]) {
    if (!pl || !pl.id) continue;
    const prev = playlistMap.get(pl.id);
    if (!prev || (pl.updatedAt || 0) >= (prev.updatedAt || 0)) {
      playlistMap.set(pl.id, {
        ...pl,
        tracks: pl.tracks ? pl.tracks.map(sanitizeTrackForPersistence) : undefined,
      });
    }
  }
  const playlists = Array.from(playlistMap.values()).sort(
    (x, y) => (y.updatedAt || 0) - (x.updatedAt || 0)
  );

  const savedAlbums: Album[] = dedupById([...(a.savedAlbums || []), ...(b.savedAlbums || [])]);
  const savedArtists: Artist[] = dedupById([...(a.savedArtists || []), ...(b.savedArtists || [])]);

  const historyMap = new Map<string, HistoryEntry>();
  const sortedHistory = [...(a.history || []), ...(b.history || [])].sort(
    (x, y) => (y.playedAt || 0) - (x.playedAt || 0)
  );
  for (const h of sortedHistory) {
    if (!h?.track?.id) continue;
    if (!historyMap.has(h.track.id)) {
      historyMap.set(h.track.id, {
        ...h,
        track: sanitizeTrackForPersistence(h.track),
      });
    }
  }
  const history = Array.from(historyMap.values()).slice(0, 150);

  const podcastMap = new Map<string, PodcastProgress>();
  for (const pp of [...(b.podcastProgress || []), ...(a.podcastProgress || [])]) {
    if (!pp?.episodeId) continue;
    const prev = podcastMap.get(pp.episodeId);
    if (!prev || (pp.updatedAt || 0) >= (prev.updatedAt || 0)) {
      podcastMap.set(pp.episodeId, pp);
    }
  }

  const bookmarkMap = new Map<string, ConcertBookmark>();
  for (const cb of [...(b.concertBookmarks || []), ...(a.concertBookmarks || [])]) {
    if (!cb?.concertId) continue;
    const prev = bookmarkMap.get(cb.concertId);
    if (!prev || (cb.updatedAt || 0) >= (prev.updatedAt || 0)) {
      bookmarkMap.set(cb.concertId, cb);
    }
  }

  const searchSet = new Set<string>();
  const searchHistory: string[] = [];
  for (const q of [...(a.searchHistory || []), ...(b.searchHistory || [])]) {
    const clean = typeof q === 'string' ? q.trim() : '';
    if (!clean || searchSet.has(clean)) continue;
    searchSet.add(clean);
    searchHistory.push(clean);
    if (searchHistory.length >= 25) break;
  }

  return {
    version: 1,
    updatedAt: Math.max(a.updatedAt || 0, b.updatedAt || 0, Date.now()),
    likedTracks,
    dislikedIds: Array.from(dislikedSet),
    playlists,
    savedAlbums,
    savedArtists,
    history,
    podcastProgress: Array.from(podcastMap.values()),
    concertBookmarks: Array.from(bookmarkMap.values()),
    searchHistory,
    waveSettings: a.waveSettings || b.waveSettings,
    eqSettings: a.eqSettings || b.eqSettings,
    appSettings: a.appSettings || b.appSettings,
  };
}
