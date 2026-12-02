import express from 'express';
import path from 'path';
import { parsePodcastRss } from './src/utils/rssParser';
import { extractPaletteFromTrack } from './src/utils/coverArt';
import { shuffleArray } from './src/utils/formatters';
import { pickPresetAnchorArtists } from './src/data/seedCatalog';
import {
  artistMatchesTargetLoose,
  buildProportionalTasteMix,
  cleanSoundCloudArtist,
  cleanWikiExtract,
  extractPrimaryArtist,
  interleaveDiverseTracks,
  isGenericStockTrack,
  isNonMusicNoiseTrack,
  isRussianTasteDominant,
  isValidArtistWikiArticle,
  normalizeTrackKey,
  parsePipeOrCommaList,
  parseYouTubeVideoId,
  prioritizeReadyWaveTracks,
  upgradeArtworkUrl,
} from './src/utils/playbackMath';
import {
  clearDiskAudioCache,
  detectBinaries,
  getCachedYouTubeEntry,
  getIndexedLocalTracks,
  getSoundCloudRelatedTracks,
  getSourcesStatus,
  initPlaybackSources,
  isSafeExternalAudioUrl,
  prebuildFullWaveTracks,
  prefetchAudioHead,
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
  streamLocalAudioFile,
  streamNavidromeSong,
  updateSourcesConfig,
} from './src/server/playbackSources';
import {
  getRegisteredProxyStream,
  getYouTubeMusicCharts,
  getYouTubeMusicRadioTracks,
  searchYouTubeMusicCatalog,
} from './src/server/innertubeService';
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
  ChartEntry,
  EqualizerSettings,
  HistoryEntry,
  LibrarySnapshot,
  Playlist,
  PodcastShow,
  Track,
  WaveLanguage,
  WaveSettings,
} from './src/types/music';

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '2mb' }));

interface DeezerTrackRaw {
  id: number;
  title: string;
  duration: number;
  preview?: string;
  explicit_lyrics?: boolean;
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

async function fetchJson<T>(url: string, timeoutMs = 4500): Promise<T | null> {
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        'User-Agent': 'SutemiMusicLocalClient/1.0',
        Accept: 'application/json',
      },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

function normalizeDeezerTrack(raw: DeezerTrackRaw): Track {
  const title = raw.title || 'Без названия';
  const artist = raw.artist?.name || 'Неизвестный артист';
  return {
    id: `dz-${raw.id}`,
    title,
    artist,
    artistId: raw.artist?.id ? `dz-art-${raw.artist.id}` : undefined,
    album: raw.album?.title,
    albumId: raw.album?.id ? `dz-alb-${raw.album.id}` : undefined,
    duration: raw.duration || 30,
    coverUrl:
      raw.album?.cover_big ||
      raw.album?.cover_xl ||
      raw.album?.cover_medium ||
      raw.artist?.picture_big ||
      raw.artist?.picture_xl ||
      '',
    audioUrl: raw.preview || '',
    previewUrl: raw.preview || '',
    source: 'deezer',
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
    audioUrl: raw.previewUrl || '',
    previewUrl: raw.previewUrl || '',
    source: 'itunes',
    explicit: raw.trackExplicitness === 'explicit',
    genre: raw.primaryGenreName,
    year: raw.releaseDate ? Number(raw.releaseDate.slice(0, 4)) : undefined,
    palette: extractPaletteFromTrack(title, artist),
  };
}

app.get('/api/music/search', async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (!q) {
    res.json({ tracks: [], artists: [], albums: [], playlists: [] });
    return;
  }
  const encoded = encodeURIComponent(q);

  const [dzTracks, dzArtists, dzAlbums, dzPlaylists, itTracks, ytmTracks, scTracks, audiusTracks] =
    await Promise.all([
      fetchJson<{ data?: DeezerTrackRaw[] }>(`https://api.deezer.com/search/track?q=${encoded}&limit=20`),
      fetchJson<{ data?: DeezerArtistRaw[] }>(`https://api.deezer.com/search/artist?q=${encoded}&limit=10`),
      fetchJson<{ data?: DeezerAlbumRaw[] }>(`https://api.deezer.com/search/album?q=${encoded}&limit=12`),
      fetchJson<{ data?: DeezerPlaylistRaw[] }>(`https://api.deezer.com/search/playlist?q=${encoded}&limit=10`),
      fetchJson<{ results?: ItunesTrackRaw[] }>(
        `https://itunes.apple.com/search?term=${encoded}&country=ru&media=music&entity=song&limit=15`
      ),
      searchYouTubeMusicCatalog(q, 12).catch(() => [] as Track[]),
      searchSoundCloudTracks(q, 8).catch(() => [] as Track[]),
      searchAudiusTracks(q, 6).catch(() => [] as Track[]),
    ]);

  const tracksFromDz = (dzTracks?.data || []).map(normalizeDeezerTrack);
  const tracksFromIt = (itTracks?.results || [])
    .map(normalizeItunesTrack)
    .filter((t): t is Track => t !== null);

  const qLower = q.toLowerCase();
  const localMatches = getIndexedLocalTracks().filter(
    (t) =>
      t.title.toLowerCase().includes(qLower) ||
      t.artist.toLowerCase().includes(qLower)
  );

  const seen = new Set<string>();
  const tracks: Track[] = [];
  for (const rawTrack of [
    ...localMatches,
    ...ytmTracks,
    ...tracksFromDz,
    ...tracksFromIt,
    ...scTracks,
    ...audiusTracks,
  ]) {
    if (isGenericStockTrack(rawTrack)) continue;
    const key = normalizeTrackKey(rawTrack.artist, rawTrack.title);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    tracks.push({
      ...rawTrack,
      coverUrl: rawTrack.coverUrl ? upgradeArtworkUrl(rawTrack.coverUrl) : '',
    });
  }

  const artists: Artist[] = (dzArtists?.data || []).map((a) => ({
    id: `dz-art-${a.id}`,
    name: a.name,
    pictureUrl: a.picture_xl || a.picture_medium || '',
    fansCount: a.nb_fan,
  }));

  const albums: Album[] = (dzAlbums?.data || []).map((al) => ({
    id: `dz-alb-${al.id}`,
    title: al.title,
    artist: al.artist?.name || 'Сборник',
    artistId: al.artist?.id ? `dz-art-${al.artist.id}` : undefined,
    coverUrl: al.cover_xl || al.cover_medium || '',
    releaseDate: al.release_date,
    year: al.release_date ? Number(al.release_date.slice(0, 4)) : undefined,
    tracksCount: al.nb_tracks,
  }));

  const playlists: Playlist[] = (dzPlaylists?.data || []).map((pl) => ({
    id: `dz-pl-${pl.id}`,
    title: pl.title,
    description: pl.user?.name ? `Подборка от ${pl.user.name}` : 'Редакционный плейлист',
    coverUrl: pl.picture_xl || pl.picture_medium || '',
    trackIds: [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
    isSystem: true,
    likesCount: (pl.nb_tracks || 15) * 124,
  }));

  res.json({ tracks, artists, albums, playlists });
});

const CHARTS_CACHE_TTL_MS = 3 * 60 * 1000;
let chartsMemoryCache: {
  chart: ChartEntry[];
  albums: Album[];
  playlists: Playlist[];
  fetchedAt: number;
} | null = null;
let chartsInflight: Promise<{
  chart: ChartEntry[];
  albums: Album[];
  playlists: Playlist[];
}> | null = null;

async function getCachedChartsData(): Promise<{
  chart: ChartEntry[];
  albums: Album[];
  playlists: Playlist[];
}> {
  if (chartsMemoryCache && Date.now() - chartsMemoryCache.fetchedAt < CHARTS_CACHE_TTL_MS) {
    return chartsMemoryCache;
  }
  if (chartsInflight) return chartsInflight;

  chartsInflight = (async () => {
    const [data, ytmChartTracks] = await Promise.all([
      fetchJson<{
        tracks?: { data?: (DeezerTrackRaw & { position?: number })[] };
        albums?: { data?: DeezerAlbumRaw[] };
        artists?: { data?: DeezerArtistRaw[] };
        playlists?: { data?: DeezerPlaylistRaw[] };
      }>('https://api.deezer.com/chart/0?limit=24', 3000),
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

    const payload = { chart, albums, playlists };
    if (chart.length > 0) {
      chartsMemoryCache = { ...payload, fetchedAt: Date.now() };
    }
    return payload;
  })().finally(() => {
    chartsInflight = null;
  });

  return chartsInflight;
}

app.get('/api/music/charts', async (_req, res) => {
  const payload = await getCachedChartsData();
  res.json({ chart: payload.chart, albums: payload.albums, playlists: payload.playlists });
});

app.get('/api/music/artist', async (req, res) => {
  const rawId = String(req.query.id || '').trim();
  const rawName = String(req.query.name || '').trim();
  let dzArtistId = rawId.startsWith('dz-art-') ? rawId.replace('dz-art-', '') : /^\d+$/.test(rawId) ? rawId : '';

  if (!dzArtistId && rawName) {
    const search = await fetchJson<{ data?: DeezerArtistRaw[] }>(
      `https://api.deezer.com/search/artist?q=${encodeURIComponent(rawName)}&limit=1`
    );
    if (search?.data?.[0]?.id) {
      dzArtistId = String(search.data[0].id);
    }
  }

  if (dzArtistId) {
    const [artistInfo, topRes, albumsRes, relatedRes] = await Promise.all([
      fetchJson<DeezerArtistRaw>(`https://api.deezer.com/artist/${dzArtistId}`),
      fetchJson<{ data?: DeezerTrackRaw[] }>(`https://api.deezer.com/artist/${dzArtistId}/top?limit=25`),
      fetchJson<{ data?: DeezerAlbumRaw[] }>(`https://api.deezer.com/artist/${dzArtistId}/albums?limit=12`),
      fetchJson<{ data?: DeezerArtistRaw[] }>(`https://api.deezer.com/artist/${dzArtistId}/related?limit=10`),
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
      res.json({ artist });
      return;
    }
  }

  // Fallback search by name via iTunes
  if (rawName) {
    const itRes = await fetchJson<{ results?: ItunesTrackRaw[] }>(
      `https://itunes.apple.com/search?term=${encodeURIComponent(rawName)}&country=ru&media=music&entity=song&limit=15`
    );
    const tracks = (itRes?.results || [])
      .map(normalizeItunesTrack)
      .filter((t): t is Track => t !== null);
    res.json({
      artist: {
        id: rawId || `art-${rawName}`,
        name: rawName,
        pictureUrl: tracks[0]?.coverUrl || '',
        topTracks: tracks,
        albums: [],
        relatedArtists: [],
      } satisfies Artist,
    });
    return;
  }

  res.json({ artist: null });
});

app.get('/api/music/album', async (req, res) => {
  const rawId = String(req.query.id || '').trim();
  if (rawId.startsWith('dz-alb-')) {
    const dzId = rawId.replace('dz-alb-', '');
    const rawAlbum = await fetchJson<
      DeezerAlbumRaw & {
        tracks?: { data?: DeezerTrackRaw[] };
        genres?: { data?: { name: string }[] };
      }
    >(`https://api.deezer.com/album/${dzId}`);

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

const WAVE_SERVER_CACHE_TTL_MS = 4 * 60 * 1000;
const WAVE_SERVER_CACHE_MAX = 32;
const waveServerCache = new Map<string, { tracks: Track[]; fetchedAt: number }>();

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

    const waveCacheKey = [
      waveId,
      artistName.toLowerCase(),
      language,
      moodEnergy,
      diversity,
      rawSeeds.slice(0, 3).join(',').toLowerCase(),
    ].join('::');

    if (mode !== 'shake' && boostArtists.length === 0) {
      const cachedWave = waveServerCache.get(waveCacheKey);
      if (cachedWave && Date.now() - cachedWave.fetchedAt < WAVE_SERVER_CACHE_TTL_MS) {
        const remainingCached = cachedWave.tracks.filter((t) => {
          const k = normalizeTrackKey(t.artist, t.title);
          if (excludeSet.has(t.id.toLowerCase()) || (k && excludeSet.has(k))) return false;
          const p = extractPrimaryArtist(t.artist);
          if (p && excludedArtistSet.has(p)) return false;
          return true;
        });
        if (remainingCached.length >= 10) {
          const orderedCached = prioritizeReadyWaveTracks(
            remainingCached,
            artistName || undefined
          );
          res.json({ tracks: orderedCached });
          return;
        }
      }
    }

    const isArtistWave = Boolean(artistName);
    const presetAnchors = pickPresetAnchorArtists(waveId, language, 4);

    // Determine dominant taste language and whether Audius is permitted
    const tasteProbe = [...rawSeeds.map((s) => ({ artist: s, title: q })), { artist: artistName, title: q }];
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

    function withWaveTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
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

    async function fetchArtistBranch(name: string, pushToFavorite: boolean): Promise<void> {
      const cleanName = cleanSoundCloudArtist(name) || name;
      const [dzArtistRes, ytmHits, ytmRadio, scSelf, jsSelf] = await Promise.all([
        fetchJson<{ data?: DeezerArtistRaw[] }>(
          `https://api.deezer.com/search/artist?q=${encodeURIComponent(cleanName)}&limit=1`,
          1600
        ),
        withWaveTimeout(
          searchYouTubeMusicCatalog(cleanName, isArtistWave ? 10 : 6),
          1600,
          [] as Track[]
        ),
        withWaveTimeout(
          getYouTubeMusicRadioTracks(cleanName, isArtistWave ? 12 : 8),
          1700,
          [] as Track[]
        ),
        withWaveTimeout(
          searchSoundCloudTracksByArtist(cleanName, isArtistWave ? 10 : 6),
          1600,
          [] as Track[]
        ),
        russianDominant
          ? Promise.resolve([] as Track[])
          : withWaveTimeout(
              searchJioSaavnTracksByArtist(cleanName, isArtistWave ? 10 : 5),
              1500,
              [] as Track[]
            ),
      ]);

      const matchedYtmHits = ytmHits.filter((t) => artistMatchesTargetLoose(t.artist, cleanName));
      const matchedYtmRadio = ytmRadio.filter((t) => {
        if (artistMatchesTargetLoose(t.artist, cleanName)) return true;
        // Reject false-positive title homonyms where another artist just has a track named after the target artist
        return !artistMatchesTargetLoose(t.title, cleanName);
      });
      const targetBucket = pushToFavorite ? favoriteBucket : relatedBucket;
      targetBucket.push(...matchedYtmHits, ...scSelf, ...jsSelf);
      relatedBucket.push(...matchedYtmRadio);

      const dzId = dzArtistRes?.data?.[0]?.id;
      const scRelatedPromise =
        scSelf[0]?.title || cleanName
          ? withWaveTimeout(
              getSoundCloudRelatedTracks(cleanName, scSelf[0]?.title || '', 8),
              1200,
              [] as Track[]
            )
          : Promise.resolve([] as Track[]);

      if (!dzId) {
        relatedBucket.push(...(await scRelatedPromise));
        return;
      }

      const [scRelated, top, related] = await Promise.all([
        scRelatedPromise,
        fetchJson<{ data?: DeezerTrackRaw[] }>(
          `https://api.deezer.com/artist/${dzId}/top?limit=12`,
          1500
        ),
        fetchJson<{ data?: DeezerArtistRaw[] }>(
          `https://api.deezer.com/artist/${dzId}/related?limit=6`,
          1500
        ),
      ]);
      relatedBucket.push(...scRelated);
      targetBucket.push(...(top?.data || []).map(normalizeDeezerTrack));

      const relArtists = shuffleArray(related?.data || []).slice(0, 2);
      const relBatches = await withWaveTimeout(
        Promise.all(
          relArtists.map(async (rel) => {
            const [relTop, relYtm, relSc] = await Promise.all([
              fetchJson<{ data?: DeezerTrackRaw[] }>(
                `https://api.deezer.com/artist/${rel.id}/top?limit=6`,
                1100
              ),
              withWaveTimeout(searchYouTubeMusicCatalog(rel.name, 5), 1100, [] as Track[]),
              withWaveTimeout(searchSoundCloudTracksByArtist(rel.name, 5), 1100, [] as Track[]),
            ]);
            return [...relYtm, ...relSc, ...(relTop?.data || []).map(normalizeDeezerTrack)];
          })
        ),
        1150,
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
          1500
        ),
        withWaveTimeout(searchYouTubeMusicCatalog(term, 12), 1600, [] as Track[]),
        withWaveTimeout(searchSoundCloudTracks(term, 10), 1600, [] as Track[]),
        russianDominant
          ? Promise.resolve([] as Track[])
          : withWaveTimeout(searchJioSaavnTracks(term, 8), 1400, [] as Track[]),
        allowAudius
          ? withWaveTimeout(searchAudiusTracks(term, 6), 1400, [] as Track[])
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
      : getCachedChartsData().then((c) =>
          shuffleArray(c.chart.map((entry) => entry.track)).filter((t) => !isGenericStockTrack(t))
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
        1950,
        [] as void[]
      ),
      searchQueries.length > 0
        ? withWaveTimeout(
            Promise.all(
              searchQueries.map((term, idx) =>
                fetchSearchBranch(term, idx === 0 ? relatedBucket : freshBucket)
              )
            ),
            1650,
            [] as void[]
          )
        : Promise.resolve([] as void[]),
      withWaveTimeout(chartPromise, 1500, [] as Track[]),
    ]);

    if (!isArtistWave) {
      freshBucket.push(...chartTracks);
    }

    if (isArtistWave && favoriteBucket.length + relatedBucket.length < 6) {
      await withWaveTimeout(fetchSearchBranch(artistName, relatedBucket), 1200, undefined);
    } else if (!isArtistWave && favoriteBucket.length + relatedBucket.length < 10) {
      const extraQuery =
        moodHintQuery || (russianDominant ? 'русские хиты 2025' : 'top global hits 2025');
      await withWaveTimeout(fetchSearchBranch(extraQuery, freshBucket), 1200, undefined);
    }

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

    const prebuilt = await prebuildFullWaveTracks(cleanedMix, 2, {
      preserveOrder: !isArtistWave,
      targetArtist: isArtistWave ? artistName : undefined,
    });

    const interleaved = interleaveDiverseTracks(prebuilt);
    const ordered = prioritizeReadyWaveTracks(
      interleaved,
      isArtistWave ? artistName : undefined
    );

    if (mode !== 'shake' && ordered.length >= 10) {
      if (waveServerCache.size >= WAVE_SERVER_CACHE_MAX) {
        const oldestKey = waveServerCache.keys().next().value;
        if (oldestKey) waveServerCache.delete(oldestKey);
      }
      waveServerCache.set(waveCacheKey, { tracks: ordered, fetchedAt: Date.now() });
    }

    res.json({ tracks: ordered });
  } catch (err) {
    console.warn('[wave] Failed to build wave batch:', err);
    res.json({ tracks: [] });
  }
});

app.get('/api/podcasts/search', async (req, res) => {
  const q = String(req.query.q || 'технологии музыка').trim();
  const encoded = encodeURIComponent(q);
  const [ruData, usData] = await Promise.all([
    fetchJson<{ results?: ItunesTrackRaw[] }>(
      `https://itunes.apple.com/search?term=${encoded}&media=podcast&country=ru&limit=16`
    ),
    fetchJson<{ results?: ItunesTrackRaw[] }>(
      `https://itunes.apple.com/search?term=${encoded}&media=podcast&country=us&limit=10`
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

app.post('/api/audio/cache/clear', async (_req, res) => {
  const cleared = await clearDiskAudioCache();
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
  await proxyStreamWithRange(resolved.url, req, res, { fallbackMime: 'audio/mpeg' });
});

app.get('/api/local-library/tracks', (_req, res) => {
  res.json({ tracks: getIndexedLocalTracks(), status: getSourcesStatus() });
});

app.post('/api/local-library/scan', async (req, res) => {
  const rawDir = String((req.body as { dir?: string } | undefined)?.dir || getSourcesStatus().localMusicDir || '').trim();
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
    excludeSources?: unknown;
    preferredSource?:
      | 'auto'
      | 'local'
      | 'cache'
      | 'navidrome'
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
  const resolved = await resolveUnifiedPlaybackTrack({
    artist,
    title,
    previewUrl: body.previewUrl ? String(body.previewUrl) : '',
    preferredDuration: typeof body.duration === 'number' ? body.duration : 30,
    allowYoutube: body.allowYoutube !== false,
    youtubeVideoId: body.youtubeVideoId ? String(body.youtubeVideoId).trim() : undefined,
    excludeSources,
    preferredSource: body.preferredSource || 'auto',
  });
  res.json(resolved);
});

app.post('/api/playback/prefetch', (req, res) => {
  const body = (req.body || {}) as {
    artist?: string;
    title?: string;
    previewUrl?: string;
    duration?: number;
    allowYoutube?: boolean;
    youtubeVideoId?: string;
  };
  const artist = String(body.artist || '').trim();
  const title = String(body.title || '').trim();
  if (!title) {
    res.json({ queued: false });
    return;
  }
  void resolveUnifiedPlaybackTrack({
    artist,
    title,
    previewUrl: body.previewUrl ? String(body.previewUrl) : '',
    preferredDuration: typeof body.duration === 'number' ? body.duration : 30,
    allowYoutube: body.allowYoutube !== false,
    youtubeVideoId: body.youtubeVideoId ? String(body.youtubeVideoId).trim() : undefined,
    preferredSource: 'auto',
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
  };
  const artist = String(body.artist || '').trim();
  const title = String(body.title || '').trim();
  if (!title) {
    res.json({ warmed: false, resolvedSource: 'none' });
    return;
  }
  const result = await prefetchAudioHead({
    artist,
    title,
    previewUrl: body.previewUrl ? String(body.previewUrl) : '',
    duration: typeof body.duration === 'number' ? body.duration : 180,
    allowYoutube: body.allowYoutube !== false,
    youtubeVideoId: body.youtubeVideoId ? String(body.youtubeVideoId).trim() : undefined,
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

const COVER_PROXY_MAX_ENTRIES = 200;
const COVER_PROXY_TTL_MS = 30 * 60 * 1000;
const coverProxyCache = new Map<
  string,
  { buffer: Buffer; contentType: string; cachedAt: number }
>();
const coverProxyInFlight = new Map<
  string,
  Promise<{ buffer: Buffer; contentType: string } | null>
>();

async function fetchCoverUpstream(
  target: string
): Promise<{ buffer: Buffer; contentType: string } | null> {
  try {
    const headers: Record<string, string> = {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
    };
    try {
      const host = new URL(target).hostname.toLowerCase();
      if (
        host.endsWith('googleusercontent.com') ||
        host.endsWith('ggpht.com') ||
        host.endsWith('ytimg.com') ||
        host.endsWith('youtube.com')
      ) {
        headers.Referer = 'https://music.youtube.com/';
      }
    } catch {
      // ignore invalid url host check
    }

    const upstream = await fetch(target, {
      headers,
      signal: AbortSignal.timeout(7000),
    });
    const contentType = upstream.headers.get('content-type') || '';
    if (!upstream.ok || !contentType.toLowerCase().startsWith('image/')) {
      return null;
    }
    const buffer = Buffer.from(await upstream.arrayBuffer());
    return { buffer, contentType };
  } catch {
    return null;
  }
}

app.get('/api/cover-proxy', async (req, res) => {
  const rawTarget = String(req.query.url || '').trim();
  const target = rawTarget ? upgradeArtworkUrl(rawTarget) : '';
  if (!target || !isSafeExternalAudioUrl(target)) {
    res.setHeader('Content-Type', 'image/svg+xml');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(FALLBACK_COVER_SVG);
    return;
  }

  const cached = coverProxyCache.get(target);
  if (cached && Date.now() - cached.cachedAt < COVER_PROXY_TTL_MS) {
    // Refresh LRU order
    coverProxyCache.delete(target);
    coverProxyCache.set(target, cached);
    res.setHeader('Content-Type', cached.contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(cached.buffer);
    return;
  }

  let pending = coverProxyInFlight.get(target);
  if (!pending) {
    pending = fetchCoverUpstream(target).finally(() => {
      coverProxyInFlight.delete(target);
    });
    coverProxyInFlight.set(target, pending);
  }

  const result = await pending;
  if (!result) {
    res.setHeader('Content-Type', 'image/svg+xml');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.send(FALLBACK_COVER_SVG);
    return;
  }

  if (coverProxyCache.size >= COVER_PROXY_MAX_ENTRIES) {
    const oldestKey = coverProxyCache.keys().next().value;
    if (oldestKey) coverProxyCache.delete(oldestKey);
  }
  coverProxyCache.set(target, {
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
