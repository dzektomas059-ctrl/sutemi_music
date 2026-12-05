import express from 'express';
import path from 'path';
import { parsePodcastRss } from './src/utils/rssParser';
import { extractPaletteFromTrack } from './src/utils/coverArt';
import { shuffleArray } from './src/utils/formatters';
import { getPresetGenreQueries, pickPresetAnchorArtists } from './src/data/seedCatalog';
import {
  artistMatchesTargetLoose,
  buildProportionalTasteMix,
  buildTrimmedSearchFallbackQuery,
  cleanSoundCloudArtist,
  cleanWikiExtract,
  ClientBreaker,
  deriveSearchEntitiesFromTracks,
  extractPrimaryArtist,
  interleaveDiverseTracks,
  isGenericStockTrack,
  isNonMusicNoiseTrack,
  isPresetNoisyTrack,
  isRussianTasteDominant,
  isValidArtistWikiArticle,
  normalizeTrackKey,
  parsePipeOrCommaList,
  parseYouTubeVideoId,
  pickBestItunesCoverCandidate,
  prioritizeReadyWaveTracks,
  transliterateToLatin,
  upgradeArtworkUrl,
} from './src/utils/playbackMath';
import {
  isGenericArtistName,
  mergeAndDeduplicateCatalogTracks,
  rankMergedSearchTracks,
} from './src/utils/trackMatcher';
import {
  clearAllAudioCache,
  detectBinaries,
  getCachedYouTubeEntry,
  getIndexedLocalTracks,
  getSoundCloudRelatedTracks,
  getSourcesStatus,
  initPlaybackSources,
  isSafeExternalAudioUrl,
  prebuildFullWaveTracks,
  prefetchAudioHead,
  probeConfiguredInstances,
  proxyStreamWithRange,
  resolveSoundCloudTrackStreamById,
  resolveUnifiedPlaybackTrack,
  scanLocalMusicDirectory,
  searchAudiusTracks,
  searchJioSaavnTracks,
  searchJioSaavnTracksByArtist,
  searchSoundCloudTracks,
  searchSoundCloudTracksByArtist,
  setManualYouTubeOverride,
  streamCachedAudioFile,
  streamLiveSoundCloudHlsWithTee,
  streamLocalAudioFile,
  streamNavidromeSong,
  updateSourcesConfig,
  updateYtDlpBinary,
} from './src/server/playbackSources';
import {
  getRegisteredProxyStream,
  getYouTubeMusicCharts,
  getYouTubeMusicRadioTracks,
  searchYouTubeMusicCatalog,
} from './src/server/innertubeService';
import { searchSpotifyCatalogTracks } from './src/server/spotifyCatalogProvider';
import { searchYandexMusicTracks } from './src/server/yandexMusicProvider';
import { cleanupAllChildProcesses } from './src/server/processManager';
import {
  getLibrarySnapshot,
  initLibraryStorage,
  recordHistoryOnServer,
  saveFullLibrarySnapshot,
  updatePlaylistsOnServer,
  updateSettingsOnServer,
  upsertLikeOnServer,
} from './src/server/libraryStorage';
import type {
  Album,
  AppSettings,
  Artist,
  BrowserCookiesSource,
  ChartEntry,
  EqualizerSettings,
  HistoryEntry,
  LibrarySnapshot,
  Playlist,
  PodcastShow,
  SearchResultsBundle,
  Track,
  WaveLanguage,
  WaveSettings,
} from './src/types/music';

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '4mb' }));

declare global {
  var __sutemiCleanupProcesses: (() => void) | undefined;
}
globalThis.__sutemiCleanupProcesses = cleanupAllChildProcesses;

interface DeezerTrackRaw {
  id: number;
  title: string;
  duration: number;
  preview?: string;
  explicit_lyrics?: boolean;
  isrc?: string;
  artist?: {
    id: number;
    name: string;
    picture_medium?: string;
    picture_big?: string;
    picture_xl?: string;
  };
  album?: {
    id: number;
    title: string;
    cover_medium?: string;
    cover_big?: string;
    cover_xl?: string;
  };
}

interface DeezerArtistRaw {
  id: number;
  name: string;
  picture_medium?: string;
  picture_big?: string;
  picture_xl?: string;
  nb_fan?: number;
}

interface DeezerAlbumRaw {
  id: number;
  title: string;
  cover_medium?: string;
  cover_big?: string;
  cover_xl?: string;
  release_date?: string;
  nb_tracks?: number;
  artist?: { id: number; name: string };
}

interface DeezerPlaylistRaw {
  id: number;
  title: string;
  picture_medium?: string;
  picture_big?: string;
  picture_xl?: string;
  nb_tracks?: number;
  user?: { name: string };
}

interface ItunesTrackRaw {
  trackId?: number;
  collectionId?: number;
  artistId?: number;
  trackName?: string;
  collectionName?: string;
  artistName?: string;
  artworkUrl100?: string;
  previewUrl?: string;
  trackTimeMillis?: number;
  primaryGenreName?: string;
  releaseDate?: string;
  trackExplicitness?: string;
  feedUrl?: string;
  trackCount?: number;
}

const deezerBreaker = new ClientBreaker(120_000, 180_000);
let deezerFailureStreak = 0;

async function fetchJson<T>(url: string, timeoutMs = 4500, signal?: AbortSignal): Promise<T | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const onParent = () => ctrl.abort();
  signal?.addEventListener('abort', onParent, { once: true });

  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        'User-Agent': 'SutemiMusicLocalClient/1.0',
        Accept: 'application/json',
      },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onParent);
  }
}

async function fetchDeezerJson<T>(
  url: string,
  timeoutMs = 1100,
  signal?: AbortSignal
): Promise<T | null> {
  if (deezerBreaker.isOpen('deezer') || signal?.aborted) {
    return null;
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const onParent = () => ctrl.abort();
  signal?.addEventListener('abort', onParent, { once: true });

  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        'User-Agent': 'SutemiMusicLocalClient/1.0',
        Accept: 'application/json',
      },
    });
    if (!res.ok) {
      if (res.status >= 500 || res.status === 403 || res.status === 429) {
        deezerFailureStreak += 1;
        if (deezerFailureStreak >= 2) {
          deezerBreaker.recordFailure('deezer', 'network');
        }
      }
      return null;
    }
    const json = (await res.json()) as T;
    deezerFailureStreak = 0;
    deezerBreaker.recordSuccess('deezer');
    return json;
  } catch {
    if (!signal?.aborted) {
      deezerFailureStreak += 1;
      if (deezerFailureStreak >= 2) {
        deezerBreaker.recordFailure('deezer', 'network');
      }
    }
    return null;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onParent);
  }
}

function normalizeDeezerTrack(raw: DeezerTrackRaw): Track {
  const title = raw.title || 'Без названия';
  const artist = raw.artist?.name || 'Неизвестный артист';
  const coverUrl =
    raw.album?.cover_big ||
    raw.album?.cover_xl ||
    raw.album?.cover_medium ||
    raw.artist?.picture_big ||
    raw.artist?.picture_xl ||
    '';
  return {
    id: `dz-${raw.id}`,
    title,
    artist,
    artistId: raw.artist?.id ? `dz-art-${raw.artist.id}` : undefined,
    album: raw.album?.title,
    albumId: raw.album?.id ? `dz-alb-${raw.album.id}` : undefined,
    duration: raw.duration || 30,
    coverUrl,
    coverUrlSmall: raw.album?.cover_medium || raw.artist?.picture_medium || coverUrl,
    audioUrl: raw.preview || '',
    previewUrl: raw.preview || '',
    source: 'deezer',
    deezerId: String(raw.id),
    isrc: raw.isrc,
    explicit: Boolean(raw.explicit_lyrics),
    palette: extractPaletteFromTrack(title, artist),
  };
}

function normalizeItunesTrack(raw: ItunesTrackRaw): Track | null {
  if (!raw.trackId || !raw.trackName) return null;
  if (raw.previewUrl && raw.previewUrl.toLowerCase().includes('.m4v')) return null;
  const title = raw.trackName;
  const artist = raw.artistName || 'Неизвестный артист';
  const hiResArt = raw.artworkUrl100
    ? raw.artworkUrl100.replace('100x100bb', '600x600bb')
    : '';
  return {
    id: `it-${raw.trackId}`,
    title,
    artist,
    artistId: raw.artistId ? `it-art-${raw.artistId}` : undefined,
    album: raw.collectionName,
    albumId: raw.collectionId ? `it-alb-${raw.collectionId}` : undefined,
    duration: raw.trackTimeMillis ? Math.round(raw.trackTimeMillis / 1000) : 30,
    coverUrl: hiResArt,
    coverUrlSmall: raw.artworkUrl100 || hiResArt,
    audioUrl: raw.previewUrl || '',
    previewUrl: raw.previewUrl || '',
    source: 'itunes',
    appleId: String(raw.trackId),
    explicit: raw.trackExplicitness === 'explicit',
    genre: raw.primaryGenreName,
    year: raw.releaseDate ? Number(raw.releaseDate.slice(0, 4)) : undefined,
    palette: extractPaletteFromTrack(title, artist),
  };
}

// ---------- Search LRU Cache + Progressive Parallel Pipeline ----------

const SEARCH_CACHE_TTL_MS = 20 * 60 * 1000;
const SEARCH_CACHE_MAX_ENTRIES = 160;
const searchCache = new Map<string, { data: SearchResultsBundle; cachedAt: number }>();
const searchInFlight = new Map<string, Promise<SearchResultsBundle>>();

function withBoundedRace<T>(
  factory: (signal: AbortSignal) => Promise<T>,
  ms: number,
  fallback: T,
  parentSignal?: AbortSignal
): Promise<T> {
  if (parentSignal?.aborted) return Promise.resolve(fallback);
  const ctrl = new AbortController();
  const onParent = () => ctrl.abort();
  parentSignal?.addEventListener('abort', onParent, { once: true });
  let timer: ReturnType<typeof setTimeout> | undefined;

  return Promise.race([
    factory(ctrl.signal).catch(() => fallback),
    new Promise<T>((resolve) => {
      timer = setTimeout(() => {
        ctrl.abort();
        resolve(fallback);
      }, ms);
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
    parentSignal?.removeEventListener('abort', onParent);
  });
}

function mapArtistsAlbumsPlaylists(
  dzArtists: { data?: DeezerArtistRaw[] } | null,
  dzAlbums: { data?: DeezerAlbumRaw[] } | null,
  dzPlaylists: { data?: DeezerPlaylistRaw[] } | null
): { artists: Artist[]; albums: Album[]; playlists: Playlist[] } {
  const artists: Artist[] = (dzArtists?.data || []).map((a) => ({
    id: `dz-art-${a.id}`,
    name: a.name,
    pictureUrl: a.picture_xl || a.picture_big || a.picture_medium || '',
    fansCount: a.nb_fan,
  }));

  const albums: Album[] = (dzAlbums?.data || []).map((al) => ({
    id: `dz-alb-${al.id}`,
    title: al.title,
    artist: al.artist?.name || 'Сборник',
    artistId: al.artist?.id ? `dz-art-${al.artist.id}` : undefined,
    coverUrl: al.cover_xl || al.cover_big || al.cover_medium || '',
    releaseDate: al.release_date,
    year: al.release_date ? Number(al.release_date.slice(0, 4)) : undefined,
    tracksCount: al.nb_tracks,
  }));

  const playlists: Playlist[] = (dzPlaylists?.data || []).map((pl) => ({
    id: `dz-pl-${pl.id}`,
    title: pl.title,
    description: pl.user?.name ? `Подборка от ${pl.user.name}` : 'Редакционный плейлист',
    coverUrl: pl.picture_xl || pl.picture_big || pl.picture_medium || '',
    trackIds: [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
    isSystem: true,
    likesCount: (pl.nb_tracks || 15) * 124,
  }));

  return { artists, albums, playlists };
}

function getLocalSearchMatches(q: string): Track[] {
  const qLower = q.toLowerCase();
  return getIndexedLocalTracks().filter(
    (t) =>
      t.title.toLowerCase().includes(qLower) ||
      t.artist.toLowerCase().includes(qLower)
  );
}

function finalizeMergedTracks(rawLists: Track[][]): Track[] {
  const flat = rawLists.flat().filter((t) => !isGenericStockTrack(t));
  return mergeAndDeduplicateCatalogTracks(flat).map((t) => ({
    ...t,
    coverUrl: t.coverUrl ? upgradeArtworkUrl(t.coverUrl) : '',
  }));
}

async function fetchPodcastShowsForQuery(q: string, signal?: AbortSignal): Promise<PodcastShow[]> {
  const encoded = encodeURIComponent(q);
  const [ruData, usData] = await Promise.all([
    fetchJson<{ results?: ItunesTrackRaw[] }>(
      `https://itunes.apple.com/search?term=${encoded}&media=podcast&country=ru&limit=14`,
      2800,
      signal
    ),
    fetchJson<{ results?: ItunesTrackRaw[] }>(
      `https://itunes.apple.com/search?term=${encoded}&media=podcast&country=us&limit=8`,
      2800,
      signal
    ),
  ]);

  const seen = new Set<string>();
  const shows: PodcastShow[] = [];
  for (const item of [...(ruData?.results || []), ...(usData?.results || [])]) {
    if (!item.feedUrl || !item.collectionName) continue;
    const id = `pod-${item.collectionId || item.feedUrl}`;
    if (seen.has(id)) continue;
    seen.add(id);
    shows.push({
      id,
      title: item.collectionName,
      author: item.artistName || 'Подкаст',
      coverUrl: item.artworkUrl100 ? item.artworkUrl100.replace('100x100bb', '600x600bb') : '',
      feedUrl: item.feedUrl,
      genre: item.primaryGenreName || 'Подкасты',
      episodeCount: item.trackCount,
    });
  }
  return shows;
}

async function fetchItunesSongsWithFallback(
  q: string,
  signal?: AbortSignal
): Promise<Track[]> {
  const encoded = encodeURIComponent(q);
  const primary = await fetchJson<{ results?: ItunesTrackRaw[] }>(
    `https://itunes.apple.com/search?term=${encoded}&country=ru&media=music&entity=song&limit=16`,
    1400,
    signal
  );
  let tracks = (primary?.results || [])
    .map(normalizeItunesTrack)
    .filter((t): t is Track => t !== null);

  if (tracks.length === 0 && !signal?.aborted) {
    const trimmed = buildTrimmedSearchFallbackQuery(q);
    if (trimmed) {
      const secondary = await fetchJson<{ results?: ItunesTrackRaw[] }>(
        `https://itunes.apple.com/search?term=${encodeURIComponent(trimmed)}&country=ru&media=music&entity=song&limit=16`,
        1100,
        signal
      );
      tracks = (secondary?.results || [])
        .map(normalizeItunesTrack)
        .filter((t): t is Track => t !== null);
    }
  }
  return tracks;
}

async function fetchItunesAlbumsForQuery(q: string, signal?: AbortSignal): Promise<Album[]> {
  const queryToUse = buildTrimmedSearchFallbackQuery(q) || q;
  const data = await fetchJson<{ results?: ItunesTrackRaw[] }>(
    `https://itunes.apple.com/search?term=${encodeURIComponent(queryToUse)}&country=ru&media=music&entity=album&limit=10`,
    1300,
    signal
  );
  const albums: Album[] = [];
  const seen = new Set<string>();
  for (const item of data?.results || []) {
    if (!item.collectionId || !item.collectionName) continue;
    const id = `it-alb-${item.collectionId}`;
    if (seen.has(id)) continue;
    seen.add(id);
    albums.push({
      id,
      title: item.collectionName,
      artist: item.artistName || 'Исполнитель',
      artistId: item.artistId ? `it-art-${item.artistId}` : undefined,
      coverUrl: item.artworkUrl100 ? item.artworkUrl100.replace('100x100bb', '600x600bb') : '',
      year: item.releaseDate ? Number(item.releaseDate.slice(0, 4)) : undefined,
      tracksCount: item.trackCount,
    });
  }
  return albums;
}

async function executeUnifiedSearch(
  q: string,
  options?: { signal?: AbortSignal; onFastPhase?: (bundle: SearchResultsBundle) => void }
): Promise<SearchResultsBundle> {
  const cacheKey = q.toLowerCase().replace(/\s+/g, ' ').trim();
  const cached = searchCache.get(cacheKey);
  if (cached && Date.now() - cached.cachedAt < SEARCH_CACHE_TTL_MS) {
    searchCache.delete(cacheKey);
    searchCache.set(cacheKey, cached);
    const fastHit: SearchResultsBundle = { ...cached.data, elapsedMs: 1, phase: 'complete' };
    options?.onFastPhase?.(fastHit);
    return fastHit;
  }

  const startedAt = Date.now();
  const encoded = encodeURIComponent(q);
  const localMatches = getLocalSearchMatches(q);

  const partial: {
    dzTracks: { data?: DeezerTrackRaw[] } | null;
    dzArtists: { data?: DeezerArtistRaw[] } | null;
    dzAlbums: { data?: DeezerAlbumRaw[] } | null;
    dzPlaylists: { data?: DeezerPlaylistRaw[] } | null;
    itTracks: Track[];
    itAlbums: Album[];
    spotify: Track[];
    sc: Track[];
    ytm: Track[];
    ym: Track[];
  } = {
    dzTracks: null,
    dzArtists: null,
    dzAlbums: null,
    dzPlaylists: null,
    itTracks: [],
    itAlbums: [],
    spotify: [],
    sc: [],
    ytm: [],
    ym: [],
  };

  // Launch fast catalog providers simultaneously (Deezer skipped immediately when circuit breaker open)
  const dzTracksP = fetchDeezerJson<{ data?: DeezerTrackRaw[] }>(
    `https://api.deezer.com/search/track?q=${encoded}&limit=20`,
    1100,
    options?.signal
  ).then((v) => {
    partial.dzTracks = v;
    return v;
  });
  const dzArtistsP = fetchDeezerJson<{ data?: DeezerArtistRaw[] }>(
    `https://api.deezer.com/search/artist?q=${encoded}&limit=10`,
    1100,
    options?.signal
  ).then((v) => {
    partial.dzArtists = v;
    return v;
  });
  const dzAlbumsP = fetchDeezerJson<{ data?: DeezerAlbumRaw[] }>(
    `https://api.deezer.com/search/album?q=${encoded}&limit=12`,
    1100,
    options?.signal
  ).then((v) => {
    partial.dzAlbums = v;
    return v;
  });
  const dzPlaylistsP = fetchDeezerJson<{ data?: DeezerPlaylistRaw[] }>(
    `https://api.deezer.com/search/playlist?q=${encoded}&limit=10`,
    1100,
    options?.signal
  ).then((v) => {
    partial.dzPlaylists = v;
    return v;
  });

  const itTracksP = withBoundedRace(
    (sig) => fetchItunesSongsWithFallback(q, sig),
    1800,
    [] as Track[],
    options?.signal
  ).then((v) => {
    partial.itTracks = v;
    return v;
  });

  const itAlbumsP = withBoundedRace(
    (sig) => fetchItunesAlbumsForQuery(q, sig),
    1500,
    [] as Album[],
    options?.signal
  ).then((v) => {
    partial.itAlbums = v;
    return v;
  });

  const spotifyP = withBoundedRace(
    (sig) => searchSpotifyCatalogTracks(q, 12, sig),
    1600,
    [] as Track[],
    options?.signal
  ).then((v) => {
    partial.spotify = v;
    return v;
  });

  const scP = withBoundedRace(
    (sig) => searchSoundCloudTracks(q, 12, sig),
    2000,
    [] as Track[],
    options?.signal
  ).then((v) => {
    partial.sc = v;
    return v;
  });

  const ytmP = withBoundedRace(
    (sig) => searchYouTubeMusicCatalog(q, 12, sig),
    2100,
    [] as Track[],
    options?.signal
  ).then((v) => {
    partial.ytm = v;
    return v;
  });

  const yandexP = withBoundedRace(
    (sig) => searchYandexMusicTracks(q, 12, sig),
    1800,
    [] as Track[],
    options?.signal
  ).then((v) => {
    partial.ym = v;
    return v;
  });

  const podcastsP = withBoundedRace(
    (sig) => fetchPodcastShowsForQuery(q, sig),
    2300,
    [] as PodcastShow[],
    options?.signal
  );

  // Fast barrier: never stall >650ms waiting on blocked Deezer or slow YouTube before emitting first visible results
  await Promise.race([
    Promise.allSettled([dzTracksP, dzArtistsP, dzAlbumsP, dzPlaylistsP, itTracksP, itAlbumsP, spotifyP, scP]),
    new Promise<void>((resolve) => setTimeout(resolve, 650)),
  ]);

  if (options?.onFastPhase && !options.signal?.aborted) {
    const fastDzTracks = (partial.dzTracks?.data || []).map(normalizeDeezerTrack);
    const fastMeta = mapArtistsAlbumsPlaylists(partial.dzArtists, partial.dzAlbums, partial.dzPlaylists);
    const fastTracks = rankMergedSearchTracks(
      finalizeMergedTracks([
        localMatches,
        partial.ym,
        partial.spotify,
        fastDzTracks,
        partial.itTracks,
        partial.ytm,
        partial.sc,
      ]),
      q
    );
    const derivedFast = deriveSearchEntitiesFromTracks(
      fastTracks,
      fastMeta.artists,
      fastMeta.albums.length > 0 ? fastMeta.albums : partial.itAlbums,
      q
    );
    if (fastTracks.length > 0 || derivedFast.artists.length > 0 || derivedFast.albums.length > 0) {
      options.onFastPhase({
        tracks: fastTracks,
        artists: derivedFast.artists,
        albums: derivedFast.albums,
        playlists: fastMeta.playlists,
        elapsedMs: Date.now() - startedAt,
        phase: 'fast',
      });
    }
  }

  // Wait for remaining complete enrichment providers
  const [podcasts] = await Promise.all([
    podcastsP,
    dzTracksP,
    dzArtistsP,
    dzAlbumsP,
    dzPlaylistsP,
    itTracksP,
    itAlbumsP,
    spotifyP,
    ytmP,
    scP,
    yandexP,
  ]);

  const tracksFromDz = (partial.dzTracks?.data || []).map(normalizeDeezerTrack);
  const { artists: dzArtistsList, albums: dzAlbumsList, playlists } = mapArtistsAlbumsPlaylists(
    partial.dzArtists,
    partial.dzAlbums,
    partial.dzPlaylists
  );

  const finalTracks = rankMergedSearchTracks(
    finalizeMergedTracks([
      localMatches,
      partial.ym,
      partial.spotify,
      partial.itTracks,
      tracksFromDz,
      partial.ytm,
      partial.sc,
    ]),
    q
  );

  const combinedBaseAlbums =
    dzAlbumsList.length > 0
      ? dzAlbumsList
      : partial.itAlbums;
  const derivedComplete = deriveSearchEntitiesFromTracks(
    finalTracks,
    dzArtistsList,
    combinedBaseAlbums,
    q
  );

  const completeBundle: SearchResultsBundle = {
    tracks: finalTracks,
    artists: derivedComplete.artists,
    albums: derivedComplete.albums,
    playlists,
    podcasts,
    elapsedMs: Date.now() - startedAt,
    phase: 'complete',
  };

  if (finalTracks.length > 0 || completeBundle.artists.length > 0 || completeBundle.albums.length > 0) {
    if (searchCache.size >= SEARCH_CACHE_MAX_ENTRIES) {
      const oldest = searchCache.keys().next().value;
      if (oldest) searchCache.delete(oldest);
    }
    searchCache.set(cacheKey, { data: completeBundle, cachedAt: Date.now() });
  }

  return completeBundle;
}

app.get('/api/music/search', async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (!q) {
    res.json({ tracks: [], artists: [], albums: [], playlists: [], podcasts: [], elapsedMs: 0 });
    return;
  }

  const cacheKey = q.toLowerCase().replace(/\s+/g, ' ').trim();
  const cached = searchCache.get(cacheKey);
  if (cached && Date.now() - cached.cachedAt < SEARCH_CACHE_TTL_MS) {
    searchCache.delete(cacheKey);
    searchCache.set(cacheKey, cached);
    res.json({ ...cached.data, elapsedMs: 1, phase: 'complete' });
    return;
  }

  const ctrl = new AbortController();
  res.on('close', () => {
    if (!res.writableFinished) ctrl.abort();
  });

  let inflight = searchInFlight.get(cacheKey);
  if (!inflight) {
    inflight = executeUnifiedSearch(q).finally(() => {
      searchInFlight.delete(cacheKey);
    });
    searchInFlight.set(cacheKey, inflight);
  }

  const result = await inflight;
  if (!res.writableEnded) {
    res.json(result);
  }
});

app.get('/api/music/search/stream', async (req, res) => {
  const q = String(req.query.q || '').trim();
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const sendEvent = (eventName: string, payload: unknown) => {
    if (res.writableEnded) return;
    res.write(`event: ${eventName}\n`);
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  };

  if (!q) {
    sendEvent('results', {
      tracks: [],
      artists: [],
      albums: [],
      playlists: [],
      podcasts: [],
      phase: 'complete',
      elapsedMs: 0,
    });
    sendEvent('done', { ok: true });
    res.end();
    return;
  }

  const ctrl = new AbortController();
  res.on('close', () => {
    if (!res.writableFinished) ctrl.abort();
  });

  try {
    let emittedFast = false;
    const finalBundle = await executeUnifiedSearch(q, {
      signal: ctrl.signal,
      onFastPhase: (fastBundle) => {
        if (!ctrl.signal.aborted && !emittedFast) {
          emittedFast = true;
          sendEvent('results', fastBundle);
        }
      },
    });
    if (!ctrl.signal.aborted) {
      sendEvent('results', finalBundle);
      sendEvent('done', { ok: true });
    }
  } catch {
    if (!ctrl.signal.aborted) {
      sendEvent('error', { message: 'Search failed' });
    }
  } finally {
    if (!res.writableEnded) res.end();
  }
});

const artistResponseCache = new Map<string, { artist: Artist; cachedAt: number }>();

app.get('/api/music/charts', async (_req, res) => {
  const [data, ytmChartTracks] = await Promise.all([
    fetchDeezerJson<{
      tracks?: { data?: (DeezerTrackRaw & { position?: number })[] };
      albums?: { data?: DeezerAlbumRaw[] };
      artists?: { data?: DeezerArtistRaw[] };
      playlists?: { data?: DeezerPlaylistRaw[] };
    }>('https://api.deezer.com/chart/0?limit=24', 1200),
    getYouTubeMusicCharts(20).catch(() => [] as Track[]),
  ]);

  const seenChartKeys = new Set<string>();
  const chart: ChartEntry[] = [];

  for (const [idx, raw] of (data?.tracks?.data || []).entries()) {
    const track = normalizeDeezerTrack(raw);
    const key = normalizeTrackKey(track.artist, track.title);
    if (!key || seenChartKeys.has(key)) continue;
    seenChartKeys.add(key);
    chart.push({
      position: raw.position || chart.length + 1,
      delta: idx % 3 === 0 ? 0 : idx % 2 === 0 ? 1 : -1,
      track,
    });
  }

  for (const ytTrack of ytmChartTracks) {
    if (chart.length >= 25) break;
    const key = normalizeTrackKey(ytTrack.artist, ytTrack.title);
    if (!key || seenChartKeys.has(key)) continue;
    seenChartKeys.add(key);
    chart.push({
      position: chart.length + 1,
      delta: 1,
      track: ytTrack,
    });
  }

  const albums: Album[] = (data?.albums?.data || []).map((al) => ({
    id: `dz-alb-${al.id}`,
    title: al.title,
    artist: al.artist?.name || 'Исполнитель',
    artistId: al.artist?.id ? `dz-art-${al.artist.id}` : undefined,
    coverUrl: al.cover_big || al.cover_xl || al.cover_medium || '',
    releaseDate: al.release_date,
    year: al.release_date ? Number(al.release_date.slice(0, 4)) : 2026,
    tracksCount: al.nb_tracks,
  }));

  const playlists: Playlist[] = (data?.playlists?.data || []).map((pl) => ({
    id: `dz-pl-${pl.id}`,
    title: pl.title,
    description: pl.user?.name ? `Плейлист · ${pl.user.name}` : 'Чарт подборка',
    coverUrl: pl.picture_big || pl.picture_xl || pl.picture_medium || '',
    trackIds: [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
    isSystem: true,
    likesCount: (pl.nb_tracks || 20) * 340,
  }));

  res.json({ chart, albums, playlists });
});

app.get('/api/music/artist', async (req, res) => {
  const rawId = String(req.query.id || '').trim();
  const rawName = String(req.query.name || '').trim();
  const cacheKey = `${rawId.toLowerCase()}::${rawName.toLowerCase()}`;
  const cached = artistResponseCache.get(cacheKey);
  if (cached && Date.now() - cached.cachedAt < 30 * 60 * 1000) {
    res.json({ artist: cached.artist });
    return;
  }

  let dzArtistId = rawId.startsWith('dz-art-')
    ? rawId.replace('dz-art-', '')
    : /^\d+$/.test(rawId)
    ? rawId
    : '';

  const dzLookupP =
    !dzArtistId && rawName && !deezerBreaker.isOpen('deezer')
      ? fetchDeezerJson<{ data?: DeezerArtistRaw[] }>(
          `https://api.deezer.com/search/artist?q=${encodeURIComponent(rawName)}&limit=1`,
          1000
        )
      : Promise.resolve(null);

  const itTracksP = rawName
    ? fetchJson<{ results?: ItunesTrackRaw[] }>(
        `https://itunes.apple.com/search?term=${encodeURIComponent(rawName)}&country=ru&media=music&entity=song&limit=15`,
        1600
      )
    : Promise.resolve(null);

  const itAlbumsP = rawName
    ? fetchJson<{ results?: ItunesTrackRaw[] }>(
        `https://itunes.apple.com/search?term=${encodeURIComponent(rawName)}&country=ru&media=music&entity=album&limit=8`,
        1600
      )
    : Promise.resolve(null);

  const scArtistTracksP = rawName
    ? withBoundedRace(() => searchSoundCloudTracksByArtist(rawName, 10), 1700, [] as Track[])
    : Promise.resolve([] as Track[]);

  const dzSearch = await dzLookupP;
  if (dzSearch?.data?.[0]?.id) {
    dzArtistId = String(dzSearch.data[0].id);
  }

  if (dzArtistId && !deezerBreaker.isOpen('deezer')) {
    const [artistInfo, topRes, albumsRes, relatedRes] = await Promise.all([
      fetchDeezerJson<DeezerArtistRaw>(`https://api.deezer.com/artist/${dzArtistId}`, 1100),
      fetchDeezerJson<{ data?: DeezerTrackRaw[] }>(`https://api.deezer.com/artist/${dzArtistId}/top?limit=25`, 1100),
      fetchDeezerJson<{ data?: DeezerAlbumRaw[] }>(`https://api.deezer.com/artist/${dzArtistId}/albums?limit=12`, 1100),
      fetchDeezerJson<{ data?: DeezerArtistRaw[] }>(`https://api.deezer.com/artist/${dzArtistId}/related?limit=10`, 1100),
    ]);

    if (artistInfo) {
      const artist: Artist = {
        id: `dz-art-${artistInfo.id}`,
        name: artistInfo.name,
        pictureUrl: artistInfo.picture_xl || artistInfo.picture_medium || '',
        fansCount: artistInfo.nb_fan,
        topTracks: (topRes?.data || []).map(normalizeDeezerTrack),
        albums: (albumsRes?.data || []).map((al) => ({
          id: `dz-alb-${al.id}`,
          title: al.title,
          artist: artistInfo.name,
          artistId: `dz-art-${artistInfo.id}`,
          coverUrl: al.cover_xl || al.cover_medium || '',
          releaseDate: al.release_date,
          year: al.release_date ? Number(al.release_date.slice(0, 4)) : undefined,
        })),
        relatedArtists: (relatedRes?.data || []).map((rel) => ({
          id: `dz-art-${rel.id}`,
          name: rel.name,
          pictureUrl: rel.picture_xl || rel.picture_medium || '',
          fansCount: rel.nb_fan,
        })),
      };
      artistResponseCache.set(cacheKey, { artist, cachedAt: Date.now() });
      res.json({ artist });
      return;
    }
  }

  if (rawName) {
    const [itRes, itAlbRes, scTracks] = await Promise.all([itTracksP, itAlbumsP, scArtistTracksP]);
    const itTracks = (itRes?.results || [])
      .map(normalizeItunesTrack)
      .filter((t): t is Track => t !== null);
    const mergedTracks = finalizeMergedTracks([itTracks, scTracks]);
    const itAlbums: Album[] = (itAlbRes?.results || [])
      .filter((al) => Boolean(al.collectionId && al.collectionName))
      .map((al) => ({
        id: `it-alb-${al.collectionId}`,
        title: al.collectionName || 'Альбом',
        artist: al.artistName || rawName,
        artistId: al.artistId ? `it-art-${al.artistId}` : undefined,
        coverUrl: al.artworkUrl100 ? al.artworkUrl100.replace('100x100bb', '600x600bb') : '',
        year: al.releaseDate ? Number(al.releaseDate.slice(0, 4)) : undefined,
        tracksCount: al.trackCount,
      }));
    const pictureUrl =
      itAlbums[0]?.coverUrl ||
      itTracks[0]?.coverUrl ||
      mergedTracks.find((t) => Boolean(t.coverUrl))?.coverUrl ||
      '';
    const artist: Artist = {
      id: rawId || `art-${rawName}`,
      name: rawName,
      pictureUrl,
      topTracks: mergedTracks,
      albums: itAlbums,
      relatedArtists: [],
    };
    if (pictureUrl || mergedTracks.length > 0) {
      artistResponseCache.set(cacheKey, { artist, cachedAt: Date.now() });
    }
    res.json({ artist });
    return;
  }

  res.json({ artist: null });
});

app.get('/api/music/album', async (req, res) => {
  const rawId = String(req.query.id || '').trim();
  if (rawId.startsWith('dz-alb-') && !deezerBreaker.isOpen('deezer')) {
    const dzId = rawId.replace('dz-alb-', '');
    const rawAlbum = await fetchDeezerJson<
      DeezerAlbumRaw & {
        tracks?: { data?: DeezerTrackRaw[] };
        genres?: { data?: { name: string }[] };
      }
    >(`https://api.deezer.com/album/${dzId}`, 1400);

    if (rawAlbum) {
      const cover = rawAlbum.cover_xl || rawAlbum.cover_medium || '';
      const tracks: Track[] = (rawAlbum.tracks?.data || []).map((t) => ({
        ...normalizeDeezerTrack(t),
        coverUrl: t.album?.cover_xl || cover,
        album: rawAlbum.title,
        albumId: rawId,
      }));
      const album: Album = {
        id: rawId,
        title: rawAlbum.title,
        artist: rawAlbum.artist?.name || tracks[0]?.artist || 'Исполнитель',
        artistId: rawAlbum.artist?.id ? `dz-art-${rawAlbum.artist.id}` : undefined,
        coverUrl: cover,
        releaseDate: rawAlbum.release_date,
        year: rawAlbum.release_date ? Number(rawAlbum.release_date.slice(0, 4)) : undefined,
        genre: rawAlbum.genres?.data?.[0]?.name,
        tracksCount: tracks.length,
        tracks,
      };
      res.json({ album });
      return;
    }
  }
  if (rawId.startsWith('it-alb-')) {
    const itId = rawId.replace('it-alb-', '');
    const lookup = await fetchJson<{
      results?: (ItunesTrackRaw & { wrapperType?: string })[];
    }>(`https://itunes.apple.com/lookup?id=${encodeURIComponent(itId)}&entity=song&country=ru`, 1800);
    const results = lookup?.results || [];
    const colInfo = results.find((r) => r.wrapperType === 'collection') || results[0];
    const tracks = results
      .map(normalizeItunesTrack)
      .filter((t): t is Track => t !== null);
    if (colInfo) {
      const album: Album = {
        id: rawId,
        title: colInfo.collectionName || tracks[0]?.album || 'Альбом',
        artist: colInfo.artistName || tracks[0]?.artist || 'Исполнитель',
        artistId: colInfo.artistId ? `it-art-${colInfo.artistId}` : undefined,
        coverUrl: colInfo.artworkUrl100
          ? colInfo.artworkUrl100.replace('100x100bb', '600x600bb')
          : tracks[0]?.coverUrl || '',
        year: colInfo.releaseDate ? Number(colInfo.releaseDate.slice(0, 4)) : undefined,
        genre: colInfo.primaryGenreName,
        tracksCount: tracks.length,
        tracks,
      };
      res.json({ album });
      return;
    }
  }
  res.json({ album: null });
});

app.get('/api/music/playlist', async (req, res) => {
  const rawId = String(req.query.id || '').trim();
  if (rawId.startsWith('dz-pl-')) {
    const dzId = rawId.replace('dz-pl-', '');
    const rawPl = await fetchJson<
      DeezerPlaylistRaw & {
        description?: string;
        tracks?: { data?: DeezerTrackRaw[] };
      }
    >(`https://api.deezer.com/playlist/${dzId}`);
    if (rawPl) {
      const tracks = (rawPl.tracks?.data || []).map(normalizeDeezerTrack);
      res.json({
        playlist: {
          id: rawId,
          title: rawPl.title,
          description: rawPl.description || '',
          coverUrl: rawPl.picture_xl || rawPl.picture_medium || '',
          trackIds: tracks.map((t) => t.id),
          tracks,
          createdAt: Date.now(),
          updatedAt: Date.now(),
          isSystem: true,
        } satisfies Playlist,
      });
      return;
    }
  }
  res.json({ playlist: null });
});

interface ServerRotorSession {
  stationId: string;
  artistAffinity: Record<string, number>;
  updatedAt: number;
}

const serverRotorSessions = new Map<string, ServerRotorSession>();

function recordServerRotorFeedback(
  sessionId: string,
  stationId: string,
  type: string,
  artist?: string,
  playedSec = 0
): void {
  if (!sessionId) return;
  let session = serverRotorSessions.get(sessionId);
  if (!session) {
    if (serverRotorSessions.size > 100) {
      const oldestKey = serverRotorSessions.keys().next().value;
      if (oldestKey) serverRotorSessions.delete(oldestKey);
    }
    session = { stationId, artistAffinity: {}, updatedAt: Date.now() };
    serverRotorSessions.set(sessionId, session);
  }
  session.updatedAt = Date.now();
  const artistKey = artist ? extractPrimaryArtist(artist) : '';
  if (!artistKey) return;

  const cur = session.artistAffinity[artistKey] || 0;
  if (type === 'like') session.artistAffinity[artistKey] = Math.min(8, cur + 3);
  else if (type === 'trackFinished') session.artistAffinity[artistKey] = Math.min(8, cur + 1);
  else if (type === 'skip') {
    session.artistAffinity[artistKey] = Math.max(-8, cur - (playedSec < 25 ? 2 : 1));
  } else if (type === 'dislike') {
    session.artistAffinity[artistKey] = Math.max(-8, cur - 5);
  }
}

app.post('/api/rotor/feedback', (req, res) => {
  try {
    const body = req.body as {
      sessionId?: string;
      stationId?: string;
      batchId?: string;
      type?: string;
      artist?: string;
      totalPlayedSeconds?: number;
    };
    const sessionId = String(body.sessionId || '').trim();
    const stationId = String(body.stationId || 'user:onyourwave').trim();
    const type = String(body.type || 'trackStarted').trim();
    const artist = typeof body.artist === 'string' ? body.artist : '';
    const playedSec = Number(body.totalPlayedSeconds || 0);

    if (sessionId) {
      recordServerRotorFeedback(sessionId, stationId, type, artist, playedSec);
    }
    res.json({ ok: true, sessionId, stationId, receivedAt: Date.now() });
  } catch {
    res.status(400).json({ ok: false });
  }
});

const WAVE_CACHE_TTL_MS = 10 * 60 * 1000;
const WAVE_CACHE_MAX_ENTRIES = 80;
const wavePresetCache = new Map<string, { tracks: Track[]; cachedAt: number }>();
const deezerArtistIdCache = new Map<string, number>();

async function fetchDeezerArtistTopFast(artistName: string, timeoutMs = 950): Promise<Track[]> {
  const cleanName = (cleanSoundCloudArtist(artistName) || artistName).trim();
  if (!cleanName) return [];
  const cacheKey = cleanName.toLowerCase();
  const startedAt = Date.now();

  let dzId = deezerArtistIdCache.get(cacheKey);
  if (!dzId) {
    const artistRes = await fetchJson<{ data?: DeezerArtistRaw[] }>(
      `https://api.deezer.com/search/artist?q=${encodeURIComponent(cleanName)}&limit=1`,
      Math.min(700, timeoutMs)
    );
    dzId = artistRes?.data?.[0]?.id;
    if (dzId) {
      if (deezerArtistIdCache.size > 400) {
        const firstKey = deezerArtistIdCache.keys().next().value;
        if (firstKey) deezerArtistIdCache.delete(firstKey);
      }
      deezerArtistIdCache.set(cacheKey, dzId);
    }
  }
  if (!dzId) return [];

  const remainingMs = Math.max(250, timeoutMs - (Date.now() - startedAt));
  const topRes = await fetchJson<{ data?: DeezerTrackRaw[] }>(
    `https://api.deezer.com/artist/${dzId}/top?limit=15`,
    remainingMs
  );
  return (topRes?.data || []).map(normalizeDeezerTrack);
}

app.get('/api/music/wave', async (req, res) => {
  try {
    const q = String(req.query.q || 'indie pop').trim();
    const artistName = String(req.query.artist || '').trim();
    const waveId = String(req.query.waveId || 'my-wave').trim();
    const sessionId = String(req.query.sessionId || '').trim();
    const rawLang = String(req.query.language || 'any').trim();
    const language: WaveLanguage =
      rawLang === 'russian' || rawLang === 'foreign' ? rawLang : 'any';
    const mode = String(req.query.mode || 'mix').trim() === 'shake' ? 'shake' : 'mix';
    const rawDiversity = String(req.query.diversity || 'default').trim();
    const diversity: 'favorite' | 'discover' | 'popular' | 'default' =
      rawDiversity === 'favorite' || rawDiversity === 'discover' || rawDiversity === 'popular'
        ? rawDiversity
        : 'default';
    const moodEnergy = String(req.query.moodEnergy || 'all').trim();

    const rawSeeds = parsePipeOrCommaList(String(req.query.seeds || ''), 10);
    const excludeItems = parsePipeOrCommaList(String(req.query.exclude || ''), 160).map((s) =>
      s.toLowerCase()
    );
    const excludeSet = new Set<string>(excludeItems);

    const serverSession = sessionId ? serverRotorSessions.get(sessionId) : undefined;
    const clientExcludedArtists = parsePipeOrCommaList(
      String(req.query.excludeArtists || ''),
      20
    ).map((a) => extractPrimaryArtist(a));
    const clientBoostArtists = parsePipeOrCommaList(
      String(req.query.boostArtists || ''),
      8
    );

    const excludedArtistSet = new Set<string>(clientExcludedArtists.filter(Boolean));
    const serverBoostArtists: string[] = [];
    if (serverSession) {
      for (const [art, score] of Object.entries(serverSession.artistAffinity)) {
        if (score <= -2) excludedArtistSet.add(art);
        else if (score >= 2) serverBoostArtists.push(art);
      }
    }
    const boostArtists = Array.from(new Set([...clientBoostArtists, ...serverBoostArtists])).slice(
      0,
      4
    );

    const isArtistWave = Boolean(artistName);
    const isPresetWave = !isArtistWave && waveId !== 'my-wave';
    const presetCacheKey = isPresetWave
      ? `preset:${waveId}:${language}:${moodEnergy}:${diversity}`
      : isArtistWave
      ? `artist:${artistName.toLowerCase()}:${language}:${diversity}`
      : '';

    const filterExcludedArtists = (items: Track[]): Track[] => {
      if (excludedArtistSet.size === 0) return items;
      const kept = items.filter((t) => {
        const primary = extractPrimaryArtist(t.artist);
        if (!primary) return true;
        if (excludedArtistSet.has(primary)) return false;
        for (const ex of excludedArtistSet) {
          if (artistMatchesTargetLoose(t.artist, ex)) return false;
        }
        return true;
      });
      return kept.length >= 6 ? kept : items;
    };

    // Fast cache hit for preset & artist waves (0ms response unless user shook the wave)
    if (presetCacheKey && mode !== 'shake') {
      const cachedWave = wavePresetCache.get(presetCacheKey);
      if (cachedWave && Date.now() - cachedWave.cachedAt < WAVE_CACHE_TTL_MS) {
        const usable = filterExcludedArtists(cachedWave.tracks).filter((t) => {
          const normKey = normalizeTrackKey(t.artist, t.title);
          return !excludeSet.has(t.id.toLowerCase()) && (!normKey || !excludeSet.has(normKey));
        });
        if (usable.length >= 14) {
          const upgraded = await prebuildFullWaveTracks(usable, 6, {
            preserveOrder: !isArtistWave,
            targetArtist: isArtistWave ? artistName : undefined,
            cacheOnly: true,
          });
          res.json({
            tracks: prioritizeReadyWaveTracks(
              interleaveDiverseTracks(upgraded).slice(0, 35),
              isArtistWave ? artistName : undefined
            ),
          });
          return;
        }
      }
    }

    const reqAbort = new AbortController();
    res.on('close', () => {
      if (!res.writableFinished) reqAbort.abort();
    });

    function withWaveTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
      if (reqAbort.signal.aborted) return Promise.resolve(fallback);
      let timer: NodeJS.Timeout | undefined;
      return Promise.race([
        promise.catch(() => fallback),
        new Promise<T>((resolve) => {
          timer = setTimeout(() => resolve(fallback), ms);
        }),
      ]).finally(() => {
        if (timer) clearTimeout(timer);
      });
    }

    // ---------- FAST GENRE-PURE PRESET PIPELINE ("Йо, рэп", "Е-е-е, рок!", etc.) ----------
    if (isPresetWave) {
      const PRESET_ITUNES_GENRE_MATCH: Record<string, RegExp> = {
        'wave-rap': /hip[- ]?hop|rap|trap/i,
        'wave-rock': /rock|alternative|punk|metal|grunge|indie/i,
        'wave-blues': /blues|soul|jazz|r&b/i,
        'wave-indie': /indie|alternative|rock|pop|singer/i,
        'wave-happy': /pop|dance|electronic/i,
        'wave-party': /dance|electronic|house|club|pop|hip[- ]?hop|rap/i,
        'wave-phonk': /electronic|hip[- ]?hop|rap|dance/i,
        'wave-focus': /classical|ambient|electronic|jazz|instrumental|new age|soundtrack/i,
        'wave-raspakovka': /pop|hip[- ]?hop|rap|dance|rock|indie|electronic/i,
      };
      const expectedItunesGenreRe = PRESET_ITUNES_GENRE_MATCH[waveId];
      const strictAnchorPreset = Boolean(
        expectedItunesGenreRe && waveId !== 'wave-raspakovka'
      );

      const presetAnchors = pickPresetAnchorArtists(waveId, language, 6, true);
      const genreQueries = getPresetGenreQueries(waveId, language, q);
      const anchorLowerList = presetAnchors.anchors.map((a) => extractPrimaryArtist(a) || a.toLowerCase());
      const russianPreset = language === 'russian';

      const anchorPromises = presetAnchors.anchors.map(async (anchor) => {
        const [dzTop, ytmHits, scHits] = await Promise.all([
          fetchDeezerArtistTopFast(anchor, 950),
          withWaveTimeout(searchYouTubeMusicCatalog(anchor, 6), 950, [] as Track[]),
          withWaveTimeout(searchSoundCloudTracksByArtist(anchor, 4), 900, [] as Track[]),
        ]);
        const matchedYtm = ytmHits.filter((t) => artistMatchesTargetLoose(t.artist, anchor));
        return {
          studio: [...dzTop, ...matchedYtm],
          sc: scHits,
        };
      });

      const genreSearchPromises = genreQueries.slice(0, 2).map(async (term) => {
        const encoded = encodeURIComponent(term);
        const [dzSearch, itSearch, ytmSearch, scSearch, ymSearch] = await Promise.all([
          strictAnchorPreset
            ? Promise.resolve(null)
            : fetchJson<{ data?: DeezerTrackRaw[] }>(
                `https://api.deezer.com/search/track?q=${encoded}&limit=20`,
                950,
                reqAbort.signal
              ),
          fetchJson<{ results?: ItunesTrackRaw[] }>(
            `https://itunes.apple.com/search?term=${encoded}&country=${russianPreset ? 'ru' : 'us'}&media=music&entity=song&limit=16`,
            950,
            reqAbort.signal
          ),
          withWaveTimeout(searchYouTubeMusicCatalog(term, 10), 1000, [] as Track[]),
          strictAnchorPreset && waveId !== 'wave-phonk' && waveId !== 'wave-focus'
            ? Promise.resolve([] as Track[])
            : withWaveTimeout(searchSoundCloudTracks(term, 6), 950, [] as Track[]),
          withWaveTimeout(searchYandexMusicTracks(term, 10), 950, [] as Track[]),
        ]);
        const itTracks = (itSearch?.results || [])
          .filter((raw) => !expectedItunesGenreRe || expectedItunesGenreRe.test(raw.primaryGenreName || ''))
          .map(normalizeItunesTrack)
          .filter((t): t is Track => t !== null);
        return [
          ...ymSearch,
          ...(dzSearch?.data || []).map(normalizeDeezerTrack),
          ...itTracks,
          ...ytmSearch,
          ...scSearch,
        ];
      });

      const [anchorBatches, searchBatches] = await withWaveTimeout(
        Promise.all([
          Promise.all(anchorPromises),
          Promise.all(genreSearchPromises),
        ]),
        1250,
        [[] as Array<{ studio: Track[]; sc: Track[] }>, [] as Track[][]]
      );

      if (reqAbort.signal.aborted) {
        res.json({ tracks: [] });
        return;
      }

      const cleanFilter = (list: Track[]): Track[] =>
        list.filter(
          (t) =>
            !isPresetNoisyTrack(t, waveId) &&
            !isNonMusicNoiseTrack({
              title: t.title,
              duration: t.duration,
              explicitDuration: t.duration > 0,
            })
        );

      const cleanAnchorStudio = cleanFilter(anchorBatches.flatMap((b) => b.studio));
      const cleanAnchorSc = cleanFilter(anchorBatches.flatMap((b) => b.sc));
      const cleanGenre = cleanFilter(searchBatches.flat());

      const favoriteBucket: Track[] = [];
      const relatedBucket: Track[] = [...cleanAnchorSc];
      for (const t of cleanAnchorStudio) {
        const isAnchor = anchorLowerList.some((anc) => artistMatchesTargetLoose(t.artist, anc));
        if (isAnchor) favoriteBucket.push(t);
        else relatedBucket.push(t);
      }
      for (const t of cleanGenre) {
        const isAnchor = anchorLowerList.some((anc) => artistMatchesTargetLoose(t.artist, anc));
        if (isAnchor) favoriteBucket.push(t);
        else relatedBucket.push(t);
      }

      const fullPoolForCache = buildProportionalTasteMix({
        favoriteBucket: shuffleArray(favoriteBucket),
        relatedBucket: shuffleArray(relatedBucket),
        freshBucket: [],
        excludeSet: new Set<string>(),
        targetCount: 48,
        mode: 'mix',
        diversity: diversity === 'discover' ? 'default' : diversity,
      }).map((t) => ({
        ...t,
        coverUrl: t.coverUrl ? upgradeArtworkUrl(t.coverUrl) : '',
      }));

      if (presetCacheKey && fullPoolForCache.length >= 12) {
        if (wavePresetCache.size >= WAVE_CACHE_MAX_ENTRIES) {
          const oldestKey = wavePresetCache.keys().next().value;
          if (oldestKey) wavePresetCache.delete(oldestKey);
        }
        wavePresetCache.set(presetCacheKey, {
          tracks: fullPoolForCache,
          cachedAt: Date.now(),
        });
      }

      const mixedPreset = buildProportionalTasteMix({
        favoriteBucket: shuffleArray(filterExcludedArtists(favoriteBucket)),
        relatedBucket: shuffleArray(filterExcludedArtists(relatedBucket)),
        freshBucket: [],
        excludeSet,
        targetCount: 35,
        mode,
        diversity: diversity === 'discover' ? 'default' : diversity,
      }).map((t) => ({
        ...t,
        coverUrl: t.coverUrl ? upgradeArtworkUrl(t.coverUrl) : '',
      }));

      const attributedPreset = mixedPreset.filter((t) => !isGenericArtistName(t.artist));
      const cleanMixedPreset = attributedPreset.length >= 8 ? attributedPreset : mixedPreset;

      const prebuilt = await prebuildFullWaveTracks(cleanMixedPreset, 3, {
        preserveOrder: true,
        cacheOnly: false,
      });
      res.json({
        tracks: prioritizeReadyWaveTracks(interleaveDiverseTracks(prebuilt)),
      });
      return;
    }

    // ---------- MY WAVE & ARTIST RADIO PIPELINE ----------
    const presetAnchors = pickPresetAnchorArtists(waveId, language, 4, mode === 'shake');
    const tasteProbe = [
      ...rawSeeds.map((s) => ({ artist: s, title: q })),
      { artist: artistName, title: q },
    ];
    const russianDominant = language === 'russian' || isRussianTasteDominant(tasteProbe);
    const allowAudius =
      !isArtistWave &&
      !russianDominant &&
      (presetAnchors.allowAudius || /phonk|ambient|lofi|instrumental|electronic/i.test(q));

    const effectiveSeeds = isArtistWave
      ? [artistName]
      : diversity === 'discover'
      ? shuffleArray(Array.from(new Set([...presetAnchors.anchors]))).slice(0, 4)
      : rawSeeds.length > 0 || boostArtists.length > 0
      ? shuffleArray(
          Array.from(new Set([...boostArtists, ...rawSeeds, ...presetAnchors.anchors]))
        )
          .filter((s) => !excludedArtistSet.has(extractPrimaryArtist(s)))
          .slice(0, 4)
      : presetAnchors.anchors;

    const effectiveSeedList =
      effectiveSeeds.length > 0 ? effectiveSeeds : presetAnchors.anchors;

    const favoriteBucket: Track[] = [];
    const relatedBucket: Track[] = [];
    const freshBucket: Track[] = [];

    async function fetchArtistBranch(name: string, pushToFavorite: boolean): Promise<void> {
      const cleanName = cleanSoundCloudArtist(name) || name;
      const [dzTop, dzArtistRes, ytmHits, ytmRadio, scSelf] = await Promise.all([
        fetchDeezerArtistTopFast(cleanName, 1200),
        fetchJson<{ data?: DeezerArtistRaw[] }>(
          `https://api.deezer.com/search/artist?q=${encodeURIComponent(cleanName)}&limit=1`,
          1100,
          reqAbort.signal
        ),
        withWaveTimeout(
          searchYouTubeMusicCatalog(cleanName, isArtistWave ? 10 : 6),
          1400,
          [] as Track[]
        ),
        withWaveTimeout(
          getYouTubeMusicRadioTracks(cleanName, isArtistWave ? 12 : 6),
          1400,
          [] as Track[]
        ),
        withWaveTimeout(
          searchSoundCloudTracksByArtist(cleanName, isArtistWave ? 8 : 5),
          1300,
          [] as Track[]
        ),
      ]);

      const matchedYtmHits = ytmHits.filter((t) => artistMatchesTargetLoose(t.artist, cleanName));
      const matchedYtmRadio = ytmRadio.filter((t) => {
        if (artistMatchesTargetLoose(t.artist, cleanName)) return true;
        return !artistMatchesTargetLoose(t.title, cleanName);
      });
      const targetBucket = pushToFavorite ? favoriteBucket : relatedBucket;
      targetBucket.push(...dzTop, ...matchedYtmHits, ...scSelf);
      relatedBucket.push(...matchedYtmRadio);

      const dzId = dzArtistRes?.data?.[0]?.id;
      if (!dzId) return;

      const related = await fetchJson<{ data?: DeezerArtistRaw[] }>(
        `https://api.deezer.com/artist/${dzId}/related?limit=4`,
        900,
        reqAbort.signal
      );
      const relArtists = shuffleArray(related?.data || []).slice(0, 2);
      const relBatches = await withWaveTimeout(
        Promise.all(relArtists.map((rel) => fetchDeezerArtistTopFast(rel.name, 850))),
        900,
        [] as Track[][]
      );
      for (const relItems of relBatches) {
        relatedBucket.push(...relItems);
      }
    }

    async function fetchSearchBranch(term: string, bucket: Track[]): Promise<void> {
      const encoded = encodeURIComponent(term);
      const termWantsRemix = /remix|slowed|mashup/i.test(term);
      const [dz, ytm, sc, js, aud] = await Promise.all([
        fetchJson<{ data?: DeezerTrackRaw[] }>(
          `https://api.deezer.com/search/track?q=${encoded}&limit=24`,
          1200,
          reqAbort.signal
        ),
        withWaveTimeout(searchYouTubeMusicCatalog(term, 10), 1400, [] as Track[]),
        withWaveTimeout(searchSoundCloudTracks(term, 8), 1400, [] as Track[]),
        russianDominant
          ? Promise.resolve([] as Track[])
          : withWaveTimeout(searchJioSaavnTracks(term, 6), 1200, [] as Track[]),
        allowAudius
          ? withWaveTimeout(searchAudiusTracks(term, 6), 1200, [] as Track[])
          : Promise.resolve([] as Track[]),
      ]);

      const merged = [
        ...ytm,
        ...sc,
        ...js,
        ...aud,
        ...(dz?.data || []).map(normalizeDeezerTrack),
      ].filter((t) => {
        if (isGenericStockTrack(t)) return false;
        if (
          !termWantsRemix &&
          /\b(remix|slowed|sped\s*up|reverb|nightcore|8d)\b/i.test(t.title) &&
          t.source !== 'deezer'
        ) {
          return false;
        }
        return true;
      });
      bucket.push(...merged);
    }

    const moodHintQuery =
      moodEnergy === 'fun'
        ? russianDominant
          ? 'весёлые русские хиты'
          : 'upbeat pop hits'
        : moodEnergy === 'active'
        ? russianDominant
          ? 'энергичная музыка тренировка'
          : 'workout dance energy'
        : moodEnergy === 'calm'
        ? russianDominant
          ? 'спокойная музыка инди'
          : 'chill acoustic calm'
        : moodEnergy === 'sad'
        ? russianDominant
          ? 'грустные русские песни'
          : 'sad ballad indie'
        : '';

    const searchQueries = isArtistWave
      ? []
      : shuffleArray(
          Array.from(
            new Set([q, moodHintQuery, ...rawSeeds, ...presetAnchors.anchors].filter(Boolean))
          )
        ).slice(0, 2);

    const chartPromise = isArtistWave
      ? Promise.resolve([] as Track[])
      : Promise.all([
          withWaveTimeout(getYouTubeMusicCharts(16), 1400, [] as Track[]),
          fetchJson<{ data?: DeezerTrackRaw[] }>(
            'https://api.deezer.com/chart/0/tracks?limit=30',
            1200,
            reqAbort.signal
          ).then((d) => (d?.data || []).map(normalizeDeezerTrack)),
        ]).then(([ytmCharts, dzCharts]) =>
          shuffleArray([...ytmCharts, ...dzCharts]).filter((t) => !isGenericStockTrack(t))
        );

    const [, , chartTracks] = await Promise.all([
      withWaveTimeout(
        Promise.all(
          effectiveSeedList.slice(0, isArtistWave ? 1 : 3).map((seed, idx) =>
            fetchArtistBranch(
              seed,
              idx === 0 || rawSeeds.includes(seed) || boostArtists.includes(seed)
            )
          )
        ),
        1900,
        [] as void[]
      ),
      searchQueries.length > 0
        ? withWaveTimeout(
            Promise.all(
              searchQueries.map((term, idx) =>
                fetchSearchBranch(term, idx === 0 ? relatedBucket : freshBucket)
              )
            ),
            1600,
            [] as void[]
          )
        : Promise.resolve([] as void[]),
      withWaveTimeout(chartPromise, 1500, [] as Track[]),
    ]);

    if (!isArtistWave) {
      freshBucket.push(...chartTracks);
    }

    if (isArtistWave && favoriteBucket.length + relatedBucket.length < 8) {
      await withWaveTimeout(fetchSearchBranch(artistName, relatedBucket), 1200, undefined);
    } else if (!isArtistWave && favoriteBucket.length + relatedBucket.length < 14) {
      const extraQuery =
        moodHintQuery || (russianDominant ? 'русские хиты 2025' : 'top global hits 2025');
      await withWaveTimeout(fetchSearchBranch(extraQuery, freshBucket), 1200, undefined);
    }

    const mixedRaw = buildProportionalTasteMix({
      favoriteBucket: shuffleArray(filterExcludedArtists(favoriteBucket)),
      relatedBucket: shuffleArray(filterExcludedArtists(relatedBucket)),
      freshBucket: shuffleArray(filterExcludedArtists(freshBucket)),
      excludeSet,
      targetCount: 35,
      mode,
      diversity,
      targetArtistName: isArtistWave ? artistName : undefined,
    }).map((t) => ({
      ...t,
      coverUrl: t.coverUrl ? upgradeArtworkUrl(t.coverUrl) : '',
    }));

    const nonNoise = mixedRaw.filter((t) =>
      !isNonMusicNoiseTrack({
        title: t.title,
        duration: t.duration,
        explicitDuration: t.duration > 0,
      })
    );
    const cleanedMix = nonNoise.length >= 8 ? nonNoise : mixedRaw;

    if (presetCacheKey && cleanedMix.length >= 10) {
      if (wavePresetCache.size >= WAVE_CACHE_MAX_ENTRIES) {
        const oldestKey = wavePresetCache.keys().next().value;
        if (oldestKey) wavePresetCache.delete(oldestKey);
      }
      wavePresetCache.set(presetCacheKey, {
        tracks: cleanedMix,
        cachedAt: Date.now(),
      });
    }

    const attributedMix = cleanedMix.filter((t) => !isGenericArtistName(t.artist));
    const readyMix = attributedMix.length >= 8 ? attributedMix : cleanedMix;

    const prebuilt = await prebuildFullWaveTracks(readyMix, 3, {
      preserveOrder: !isArtistWave,
      targetArtist: isArtistWave ? artistName : undefined,
      cacheOnly: false,
    });

    const interleaved = interleaveDiverseTracks(prebuilt);
    const ordered = prioritizeReadyWaveTracks(
      interleaved,
      isArtistWave ? artistName : undefined
    );

    res.json({ tracks: ordered });
  } catch (err) {
    console.warn('[wave] Failed to build wave batch:', err);
    res.json({ tracks: [] });
  }
});

app.get('/api/podcasts/search', async (req, res) => {
  const q = String(req.query.q || 'технологии музыка').trim();
  const shows = await fetchPodcastShowsForQuery(q);
  res.json({ shows });
});

app.get('/api/podcasts/episodes', async (req, res) => {
  const feedUrl = String(req.query.feedUrl || '').trim();
  const showId = String(req.query.showId || 'pod').trim();
  const showTitle = String(req.query.showTitle || 'Подкаст').trim();
  const fallbackCover = String(req.query.cover || '').trim();

  if (!feedUrl || !/^https?:\/\//i.test(feedUrl)) {
    res.status(400).json({ error: 'Некорректный URL RSS-ленты', episodes: [] });
    return;
  }

  try {
    const response = await fetch(feedUrl, {
      signal: AbortSignal.timeout(6500),
      headers: {
        'User-Agent': 'SutemiMusicLocalClient/1.0',
        Accept: 'application/rss+xml, application/xml, text/xml',
      },
    });
    if (!response.ok) {
      res.status(502).json({ error: 'Не удалось загрузить RSS', episodes: [] });
      return;
    }
    const xml = await response.text();
    const parsed = parsePodcastRss(xml, fallbackCover);
    const episodes = parsed.episodes.map((ep) => ({
      ...ep,
      showId,
      showTitle: parsed.title || showTitle,
      coverUrl: ep.coverUrl || parsed.coverUrl || fallbackCover,
    }));
    res.json({ title: parsed.title, description: parsed.description, episodes });
  } catch {
    res.status(504).json({ error: 'Таймаут загрузки RSS', episodes: [] });
  }
});

app.get('/api/lyrics', async (req, res) => {
  const artist = String(req.query.artist || '').trim();
  const title = String(req.query.title || '').trim();
  if (!title) {
    res.json({ syncedLyrics: '', plainLyrics: '', source: 'none' });
    return;
  }

  const url = `https://lrclib.net/api/search?track_name=${encodeURIComponent(
    title
  )}&artist_name=${encodeURIComponent(artist)}`;

  const results = await fetchJson<
    {
      trackName?: string;
      artistName?: string;
      syncedLyrics?: string;
      plainLyrics?: string;
    }[]
  >(url, 5000);

  const best = results?.find((r) => r.syncedLyrics || r.plainLyrics) || results?.[0];
  res.json({
    syncedLyrics: best?.syncedLyrics || '',
    plainLyrics: best?.plainLyrics || '',
    source: best ? 'LRCLIB' : 'none',
  });
});

app.get('/api/artist-bio', async (req, res) => {
  const name = String(req.query.name || '').trim();
  if (!name) {
    res.json({ bio: null });
    return;
  }

  const cleanName = name.split(',')[0].split('&')[0].trim();

  async function fetchWikiSummary(lang: 'ru' | 'en', pageTitle: string) {
    return fetchJson<{
      title?: string;
      extract?: string;
      thumbnail?: { source?: string };
      content_urls?: { desktop?: { page?: string } };
      type?: string;
    }>(
      `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(pageTitle)}`,
      4000
    );
  }

  async function tryWiki(lang: 'ru' | 'en', query: string) {
    const disambigSuffixes =
      lang === 'ru'
        ? ['', ' (музыкант)', ' (рэпер)', ' (певец)', ' (певица)', ' (группа)']
        : ['', ' (musician)', ' (singer)', ' (rapper)', ' (band)'];

    for (const suffix of disambigSuffixes) {
      const candidateQuery = `${query}${suffix}`;
      const direct = await fetchWikiSummary(lang, candidateQuery);
      const cleanedDirect = direct?.extract ? cleanWikiExtract(direct.extract) : '';
      if (
        direct &&
        cleanedDirect &&
        direct.type !== 'disambiguation' &&
        isValidArtistWikiArticle(query, direct.title || candidateQuery, cleanedDirect, 'direct')
      ) {
        return {
          name: direct.title || query,
          summary: cleanedDirect,
          thumbnailUrl: direct.thumbnail?.source,
          wikiUrl: direct.content_urls?.desktop?.page,
          source: lang === 'ru' ? 'Википедия' : 'Wikipedia',
        };
      }
    }

    const searchRes = await fetchJson<[string, string[]]>(
      `https://${lang}.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(
        query
      )}&limit=3&namespace=0&format=json`,
      4000
    );

    for (const matchedTitle of searchRes?.[1] || []) {
      const page = await fetchWikiSummary(lang, matchedTitle);
      const cleanedPage = page?.extract ? cleanWikiExtract(page.extract) : '';
      if (!page || !cleanedPage || page.type === 'disambiguation') continue;
      if (!isValidArtistWikiArticle(query, page.title || matchedTitle, cleanedPage, 'opensearch')) {
        continue;
      }
      return {
        name: page.title || query,
        summary: cleanedPage,
        thumbnailUrl: page.thumbnail?.source,
        wikiUrl: page.content_urls?.desktop?.page,
        source: lang === 'ru' ? 'Википедия' : 'Wikipedia',
      };
    }

    return null;
  }

  const ruBio = await tryWiki('ru', cleanName);
  if (ruBio) {
    res.json({ bio: ruBio });
    return;
  }

  const enBio = await tryWiki('en', cleanName);
  res.json({ bio: enBio });
});

app.get('/api/library/state', (_req, res) => {
  res.json({ snapshot: getLibrarySnapshot() });
});

app.post('/api/library/state', async (req, res) => {
  try {
    const body = (req.body || {}) as {
      snapshot?: Partial<LibrarySnapshot>;
      mode?: 'merge' | 'replace';
    } & Partial<LibrarySnapshot>;
    const incoming = body.snapshot ? body.snapshot : body;
    const mode = body.mode === 'replace' ? 'replace' : 'merge';
    const snapshot = await saveFullLibrarySnapshot(incoming, mode);
    res.json({ snapshot });
  } catch {
    res.status(400).json({ error: 'Invalid library payload' });
  }
});

app.post('/api/library/like', async (req, res) => {
  try {
    const body = (req.body || {}) as { track?: Track; liked?: boolean };
    if (!body.track?.id) {
      res.status(400).json({ error: 'Missing track payload' });
      return;
    }
    const snapshot = await upsertLikeOnServer({
      track: body.track,
      liked: body.liked !== false,
    });
    res.json({ snapshot });
  } catch {
    res.status(400).json({ error: 'Failed to update like state' });
  }
});

app.post('/api/library/playlists', async (req, res) => {
  try {
    const body = (req.body || {}) as { playlists?: Playlist[] };
    if (!Array.isArray(body.playlists)) {
      res.status(400).json({ error: 'Missing playlists array' });
      return;
    }
    const snapshot = await updatePlaylistsOnServer(body.playlists);
    res.json({ snapshot });
  } catch {
    res.status(400).json({ error: 'Failed to update playlists' });
  }
});

app.post('/api/library/history', async (req, res) => {
  try {
    const body = (req.body || {}) as { entry?: HistoryEntry };
    if (!body.entry?.track?.id) {
      res.status(400).json({ error: 'Missing history entry' });
      return;
    }
    const snapshot = await recordHistoryOnServer(body.entry);
    res.json({ snapshot });
  } catch {
    res.status(400).json({ error: 'Failed to update history' });
  }
});

app.post('/api/library/settings', async (req, res) => {
  try {
    const body = (req.body || {}) as {
      waveSettings?: WaveSettings;
      eqSettings?: EqualizerSettings;
      appSettings?: AppSettings;
    };
    const snapshot = await updateSettingsOnServer(body);
    res.json({ snapshot });
  } catch {
    res.status(400).json({ error: 'Failed to update settings' });
  }
});

app.get('/api/sources/status', (_req, res) => {
  res.json({ status: getSourcesStatus() });
});

app.post('/api/sources/config', async (req, res) => {
  const body = (req.body || {}) as {
    localMusicDir?: string;
    navidromeUrl?: string;
    navidromeUser?: string;
    navidromePassword?: string;
    youtubeApiKey?: string;
    clearYoutubeKey?: boolean;
    audioCacheMaxMb?: number;
    poTokenUrl?: string;
    cookiesTxtContent?: string;
    clearYoutubeCookies?: boolean;
    cookiesFromBrowser?: BrowserCookiesSource;
    yandexMusicToken?: string;
    clearYandexMusicToken?: boolean;
    spotifyClientId?: string;
    spotifyClientSecret?: string;
    clearSpotifyCredentials?: boolean;
    hifiInstances?: string[];
    pipedInstances?: string[];
    invidiousInstances?: string[];
  };
  const result = await updateSourcesConfig(body);
  if (result.error) {
    res.status(400).json(result);
    return;
  }
  res.json(result);
});

app.post('/api/sources/refresh-diagnostics', async (_req, res) => {
  await detectBinaries();
  res.json({ status: getSourcesStatus() });
});

app.post('/api/sources/test-instances', async (_req, res) => {
  const results = await probeConfiguredInstances();
  res.json({ results, status: getSourcesStatus() });
});

app.post('/api/sources/update-ytdlp', async (_req, res) => {
  const outcome = await updateYtDlpBinary();
  res.json({ ...outcome, status: getSourcesStatus() });
});

app.post('/api/audio/cache/clear', async (_req, res) => {
  const cleared = await clearAllAudioCache();
  res.json({ ...cleared, status: getSourcesStatus() });
});

app.get('/api/audio/stream/:trackKey', (req, res) => {
  streamCachedAudioFile(String(req.params.trackKey || ''), req, res);
});

app.get('/api/audio/proxy-stream/:streamId', async (req, res) => {
  const entry = getRegisteredProxyStream(String(req.params.streamId || '').trim());
  if (!entry) {
    res.status(404).send('Audio stream expired or not found');
    return;
  }
  await proxyStreamWithRange(entry.upstreamUrl, req, res, {
    userAgent: entry.userAgent,
    referer: entry.referer,
    origin: entry.origin,
    fallbackMime: entry.mimeType,
    boundedRange: entry.boundedRange,
    streamEntry: entry,
  });
});

app.get('/api/audio/proxy-stream', async (req, res) => {
  const streamId = String(req.query.streamId || '').trim();
  if (streamId) {
    const entry = getRegisteredProxyStream(streamId);
    if (!entry) {
      res.status(404).send('Audio stream expired or not found');
      return;
    }
    await proxyStreamWithRange(entry.upstreamUrl, req, res, {
      userAgent: entry.userAgent,
      referer: entry.referer,
      origin: entry.origin,
      fallbackMime: entry.mimeType,
      boundedRange: entry.boundedRange,
      streamEntry: entry,
    });
    return;
  }
  const target = String(req.query.url || '').trim();
  if (!target || !isSafeExternalAudioUrl(target)) {
    res.status(400).send('Invalid or restricted audio URL');
    return;
  }
  await proxyStreamWithRange(target, req, res);
});

app.get('/api/soundcloud/stream/:id', async (req, res) => {
  const scId = String(req.params.id || '').trim();
  if (!/^\d{1,20}$/.test(scId)) {
    res.status(400).send('Invalid SoundCloud track ID');
    return;
  }
  const resolved = await resolveSoundCloudTrackStreamById(scId);
  if (!resolved) {
    res.status(404).send('SoundCloud stream unavailable');
    return;
  }
  if (resolved.kind === 'cache') {
    streamCachedAudioFile(resolved.trackKey, req, res);
    return;
  }
  if (resolved.kind === 'hls-live') {
    const startSec = Math.max(0, Number(req.query.start || 0) || 0);
    await streamLiveSoundCloudHlsWithTee({
      req,
      res,
      m3u8Url: resolved.m3u8Url,
      artist: resolved.artist,
      title: resolved.title,
      durationSec: resolved.durSec,
      displayTitle: resolved.displayTitle,
      startSec,
    });
    return;
  }
  await proxyStreamWithRange(resolved.url, req, res, { fallbackMime: 'audio/mpeg' });
});

app.get('/api/local-library/tracks', (_req, res) => {
  res.json({ tracks: getIndexedLocalTracks(), status: getSourcesStatus() });
});

app.post('/api/local-library/scan', async (req, res) => {
  const rawDir = String(
    (req.body as { dir?: string } | undefined)?.dir || getSourcesStatus().localMusicDir || ''
  ).trim();
  if (!rawDir) {
    res.status(400).json({ error: 'Укажите путь к локальной папке на сервере', tracks: [] });
    return;
  }
  const updateRes = await updateSourcesConfig({ localMusicDir: rawDir });
  if (updateRes.error) {
    res.status(400).json({ error: updateRes.error, tracks: [], status: updateRes.status });
    return;
  }
  const scanErr = await scanLocalMusicDirectory(rawDir);
  if (scanErr) {
    res.status(400).json({ error: scanErr, tracks: [], status: getSourcesStatus() });
    return;
  }
  res.json({ tracks: getIndexedLocalTracks(), status: getSourcesStatus() });
});

app.get('/api/local-library/stream/:id', (req, res) => {
  streamLocalAudioFile(String(req.params.id || ''), req, res);
});

app.get('/api/navidrome/stream/:id', async (req, res) => {
  await streamNavidromeSong(String(req.params.id || ''), req, res);
});

app.get('/api/audius/search', async (req, res) => {
  const q = String(req.query.q || '').trim();
  const tracks = await searchAudiusTracks(q, 15);
  res.json({ tracks });
});

app.post('/api/playback/resolve', async (req, res) => {
  const body = (req.body || {}) as {
    artist?: string;
    title?: string;
    previewUrl?: string;
    duration?: number;
    allowYoutube?: boolean;
    youtubeVideoId?: string;
    isrc?: string;
    yandexId?: string;
    enablePreviewFallback?: boolean;
    preferredQuality?: 'lossless' | 'high' | 'standard';
    excludeSources?: unknown;
    preferredSource?:
      | 'auto'
      | 'local'
      | 'cache'
      | 'navidrome'
      | 'hifi'
      | 'yandex'
      | 'audius'
      | 'soundcloud'
      | 'jiosaavn'
      | 'youtube'
      | 'preview';
  };
  const artist = String(body.artist || '').trim();
  const title = String(body.title || '').trim();
  if (!title) {
    res.status(400).json({ error: 'Missing track title' });
    return;
  }
  const excludeSources = Array.isArray(body.excludeSources)
    ? body.excludeSources
        .filter((s): s is string => typeof s === 'string')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 10)
    : [];

  const ctrl = new AbortController();
  res.on('close', () => {
    if (!res.writableFinished) ctrl.abort();
  });

  const resolved = await resolveUnifiedPlaybackTrack({
    artist,
    title,
    previewUrl: body.previewUrl ? String(body.previewUrl) : '',
    preferredDuration: typeof body.duration === 'number' ? body.duration : 30,
    allowYoutube: body.allowYoutube !== false,
    youtubeVideoId: body.youtubeVideoId ? String(body.youtubeVideoId).trim() : undefined,
    isrc: body.isrc ? String(body.isrc).trim() : undefined,
    yandexId: body.yandexId ? String(body.yandexId).trim() : undefined,
    enablePreviewFallback: body.enablePreviewFallback !== false,
    preferredQuality:
      body.preferredQuality === 'lossless' || body.preferredQuality === 'standard'
        ? body.preferredQuality
        : 'high',
    excludeSources,
    preferredSource: body.preferredSource || 'auto',
    signal: ctrl.signal,
  });

  if (!res.writableEnded) {
    res.json(resolved);
  }
});

app.post('/api/playback/prefetch', (req, res) => {
  const body = (req.body || {}) as {
    artist?: string;
    title?: string;
    previewUrl?: string;
    duration?: number;
    allowYoutube?: boolean;
    youtubeVideoId?: string;
    isrc?: string;
  };
  const artist = String(body.artist || '').trim();
  const title = String(body.title || '').trim();
  if (!title) {
    res.json({ queued: false });
    return;
  }
  void prefetchAudioHead({
    artist,
    title,
    previewUrl: body.previewUrl ? String(body.previewUrl) : '',
    duration: typeof body.duration === 'number' ? body.duration : 180,
    allowYoutube: body.allowYoutube !== false,
    youtubeVideoId: body.youtubeVideoId ? String(body.youtubeVideoId).trim() : undefined,
    isrc: body.isrc ? String(body.isrc).trim() : undefined,
  }).catch(() => undefined);
  res.json({ queued: true });
});

app.post('/api/playback/prefetch-head', async (req, res) => {
  const body = (req.body || {}) as {
    artist?: string;
    title?: string;
    previewUrl?: string;
    duration?: number;
    allowYoutube?: boolean;
    youtubeVideoId?: string;
    isrc?: string;
    keepTrackKeys?: unknown;
  };
  const artist = String(body.artist || '').trim();
  const title = String(body.title || '').trim();
  if (!title) {
    res.json({ warmed: false, resolvedSource: 'none' });
    return;
  }
  const keepTrackKeys = Array.isArray(body.keepTrackKeys)
    ? body.keepTrackKeys.filter((k): k is string => typeof k === 'string').slice(0, 6)
    : undefined;

  const result = await prefetchAudioHead({
    artist,
    title,
    previewUrl: body.previewUrl ? String(body.previewUrl) : '',
    duration: typeof body.duration === 'number' ? body.duration : 180,
    allowYoutube: body.allowYoutube !== false,
    youtubeVideoId: body.youtubeVideoId ? String(body.youtubeVideoId).trim() : undefined,
    isrc: body.isrc ? String(body.isrc).trim() : undefined,
    keepTrackKeys,
  });
  res.json(result);
});

app.get('/api/playback/youtube-candidates', (req, res) => {
  const artist = String(req.query.artist || '').trim();
  const title = String(req.query.title || '').trim();
  const entry = getCachedYouTubeEntry(artist, title);
  res.json({ entry });
});

app.post('/api/playback/youtube-override', async (req, res) => {
  const body = (req.body || {}) as {
    artist?: string;
    title?: string;
    youtubeUrlOrId?: string;
    customTitle?: string;
  };
  const artist = String(body.artist || '').trim();
  const title = String(body.title || '').trim();
  const videoId = parseYouTubeVideoId(String(body.youtubeUrlOrId || ''));
  if (!artist || !title || !videoId) {
    res.status(400).json({ error: 'Укажите корректную ссылку на YouTube или Video ID' });
    return;
  }
  const entry = await setManualYouTubeOverride(artist, title, videoId, body.customTitle);
  res.json({ entry });
});

const FALLBACK_COVER_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#27272a"/><stop offset="100%" stop-color="#141418"/></linearGradient></defs><rect width="200" height="200" fill="url(#g)"/><circle cx="100" cy="100" r="36" fill="none" stroke="#FFE000" stroke-opacity="0.35" stroke-width="6"/><circle cx="100" cy="100" r="10" fill="#FFE000" fill-opacity="0.5"/></svg>';

const COVER_PROXY_MAX_ENTRIES = 260;
const COVER_PROXY_TTL_MS = 30 * 60 * 1000;
const coverProxyCache = new Map<
  string,
  { buffer: Buffer; contentType: string; cachedAt: number }
>();
const coverProxyInFlight = new Map<
  string,
  Promise<{ buffer: Buffer; contentType: string } | null>
>();
const coverHostBreaker = new ClientBreaker(120_000, 180_000);
const coverHostFailureCounts = new Map<string, number>();

async function fetchCoverUpstream(
  target: string,
  timeoutMs = 2200
): Promise<{ buffer: Buffer; contentType: string } | null> {
  let host = '';
  try {
    host = new URL(target).hostname.toLowerCase();
  } catch {
    return null;
  }
  if (host && coverHostBreaker.isOpen(host)) {
    return null;
  }

  try {
    const headers: Record<string, string> = {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
    };
    if (
      host.endsWith('googleusercontent.com') ||
      host.endsWith('ggpht.com') ||
      host.endsWith('ytimg.com') ||
      host.endsWith('youtube.com')
    ) {
      headers.Referer = 'https://music.youtube.com/';
    }

    const upstream = await fetch(target, {
      headers,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const contentType = upstream.headers.get('content-type') || '';
    if (!upstream.ok || !contentType.toLowerCase().startsWith('image/')) {
      if (host && upstream.status >= 500) {
        const nextFails = (coverHostFailureCounts.get(host) || 0) + 1;
        coverHostFailureCounts.set(host, nextFails);
        if (nextFails >= 2) coverHostBreaker.recordFailure(host, 'network');
      }
      return null;
    }
    const buffer = Buffer.from(await upstream.arrayBuffer());
    if (buffer.byteLength < 120) return null;
    if (host) {
      coverHostFailureCounts.delete(host);
      coverHostBreaker.recordSuccess(host);
    }
    return { buffer, contentType };
  } catch {
    if (host) {
      const nextFails = (coverHostFailureCounts.get(host) || 0) + 1;
      coverHostFailureCounts.set(host, nextFails);
      if (nextFails >= 2) {
        coverHostBreaker.recordFailure(host, 'network');
      }
    }
    return null;
  }
}

async function rescueCoverByQuery(
  rawQuery: string
): Promise<{ buffer: Buffer; contentType: string } | null> {
  const cleanQ = rawQuery.replace(/\s+/g, ' ').trim();
  if (!cleanQ) return null;

  const rescueKey = `rescue:${cleanQ.toLowerCase()}`;
  const cached = coverProxyCache.get(rescueKey);
  if (cached && Date.now() - cached.cachedAt < COVER_PROXY_TTL_MS) {
    return { buffer: cached.buffer, contentType: cached.contentType };
  }

  const tryItunesCover = async (term: string, entity: 'song' | 'album', country: 'ru' | 'us'): Promise<string> => {
    const res = await fetchJson<{ results?: ItunesTrackRaw[] }>(
      `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&country=${country}&media=music&entity=${entity}&limit=8`,
      1900
    );
    return pickBestItunesCoverCandidate(cleanQ, res?.results || []);
  };

  const trimmed = buildTrimmedSearchFallbackQuery(cleanQ);
  const cleanLat = transliterateToLatin(cleanQ).replace(/\s+/g, ' ').trim();
  const useLatTerm = cleanLat && cleanLat !== cleanQ.toLowerCase() ? cleanLat : '';

  const [itRuSong, itUsSong, scTracks] = await Promise.all([
    tryItunesCover(cleanQ, 'song', 'ru'),
    tryItunesCover(cleanQ, 'song', 'us'),
    withBoundedRace((sig) => searchSoundCloudTracks(cleanQ, 4, sig), 2000, [] as Track[]),
  ]);

  let candidateUrls: string[] = [itRuSong, itUsSong];

  if (!itRuSong && !itUsSong) {
    const [albHit, trimHit, latHit] = await Promise.all([
      tryItunesCover(cleanQ, 'album', 'ru'),
      trimmed ? tryItunesCover(trimmed, 'song', 'ru') : Promise.resolve(''),
      useLatTerm ? tryItunesCover(useLatTerm, 'song', 'us') : Promise.resolve(''),
    ]);
    candidateUrls.push(albHit, trimHit, latHit);
  }

  for (const scTrack of scTracks) {
    if (scTrack.coverUrl) {
      candidateUrls.push(scTrack.coverUrl);
    }
  }

  if (candidateUrls.every((u) => !u)) {
    const ytmTracks = await withBoundedRace(
      (sig) => searchYouTubeMusicCatalog(cleanQ, 3, sig),
      1600,
      [] as Track[]
    );
    for (const ytTrack of ytmTracks) {
      if (ytTrack.youtubeVideoId) {
        candidateUrls.push(`https://i.ytimg.com/vi/${ytTrack.youtubeVideoId}/hqdefault.jpg`);
      }
      if (ytTrack.coverUrl) {
        candidateUrls.push(upgradeArtworkUrl(ytTrack.coverUrl));
      }
    }
  }

  const uniqueCandidates = Array.from(
    new Set(
      candidateUrls
        .map((u) => u.trim())
        .filter((u) => Boolean(u) && isSafeExternalAudioUrl(u))
    )
  ).slice(0, 4);

  for (const candUrl of uniqueCandidates) {
    const fetched = await fetchCoverUpstream(candUrl, 2500);
    if (fetched) {
      if (coverProxyCache.size >= COVER_PROXY_MAX_ENTRIES) {
        const oldestKey = coverProxyCache.keys().next().value;
        if (oldestKey) coverProxyCache.delete(oldestKey);
      }
      coverProxyCache.set(rescueKey, {
        buffer: fetched.buffer,
        contentType: fetched.contentType,
        cachedAt: Date.now(),
      });
      return fetched;
    }
  }

  return null;
}

app.get('/api/cover-proxy', async (req, res) => {
  const rawTarget = String(req.query.url || '').trim();
  const fallbackQuery = String(req.query.q || '').trim();
  const target = rawTarget ? upgradeArtworkUrl(rawTarget) : '';
  const hasValidTarget = Boolean(target && isSafeExternalAudioUrl(target));

  if (!hasValidTarget && !fallbackQuery) {
    res.setHeader('Content-Type', 'image/svg+xml');
    res.setHeader('Cache-Control', 'no-store');
    res.send(FALLBACK_COVER_SVG);
    return;
  }

  const cacheKey = hasValidTarget ? target : `rescue:${fallbackQuery.toLowerCase()}`;
  const cached = coverProxyCache.get(cacheKey);
  if (cached && Date.now() - cached.cachedAt < COVER_PROXY_TTL_MS) {
    coverProxyCache.delete(cacheKey);
    coverProxyCache.set(cacheKey, cached);
    res.setHeader('Content-Type', cached.contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(cached.buffer);
    return;
  }

  const inflightKey = `${cacheKey}::${fallbackQuery.toLowerCase()}`;
  let pending = coverProxyInFlight.get(inflightKey);
  if (!pending) {
    pending = (async () => {
      if (hasValidTarget) {
        const direct = await fetchCoverUpstream(target);
        if (direct) return direct;
      }
      if (fallbackQuery) {
        const rescued = await rescueCoverByQuery(fallbackQuery);
        if (rescued) return rescued;
      }
      return null;
    })().finally(() => {
      coverProxyInFlight.delete(inflightKey);
    });
    coverProxyInFlight.set(inflightKey, pending);
  }

  const result = await pending;
  if (!result) {
    res.setHeader('Content-Type', 'image/svg+xml');
    res.setHeader('Cache-Control', 'no-store');
    res.send(FALLBACK_COVER_SVG);
    return;
  }

  if (coverProxyCache.size >= COVER_PROXY_MAX_ENTRIES) {
    const oldestKey = coverProxyCache.keys().next().value;
    if (oldestKey) coverProxyCache.delete(oldestKey);
  }
  coverProxyCache.set(cacheKey, {
    buffer: result.buffer,
    contentType: result.contentType,
    cachedAt: Date.now(),
  });

  res.setHeader('Content-Type', result.contentType);
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.send(result.buffer);
});

app.get('/favicon.ico', (_req, res) => {
  res.status(204).end();
});

app.get('/api/audio-proxy', async (req, res) => {
  const target = String(req.query.url || '').trim();
  if (!target || !isSafeExternalAudioUrl(target)) {
    res.status(400).send('Invalid or restricted audio URL');
    return;
  }
  await proxyStreamWithRange(target, req, res);
});

async function startServer() {
  await Promise.all([initLibraryStorage(), initPlaybackSources()]);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = process.env.APP_DIST_DIR || path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const host = process.env.APP_HOST || '0.0.0.0';
  app.listen(PORT, host, () => {
    console.log(`Server listening on http://${host}:${PORT}`);
  });
}

startServer();
