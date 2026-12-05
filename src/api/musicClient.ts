import {
  CURATED_PLAYLISTS,
  CURATED_PODCASTS,
  NEW_RELEASES_ALBUMS,
  SEED_CHART,
  SEED_TRACKS,
} from '../data/seedCatalog';
import { parseLrc } from '../utils/formatters';
import type {
  Album,
  AppSettings,
  Artist,
  ArtistBio,
  ChartEntry,
  EqualizerSettings,
  HistoryEntry,
  LibrarySnapshot,
  LyricsResult,
  Playlist,
  PodcastEpisode,
  PodcastShow,
  Track,
  WaveSettings,
} from '../types/music';

export async function searchMusicApi(
  query: string,
  signal?: AbortSignal
): Promise<import('../types/music').SearchResultsBundle> {
  try {
    const res = await fetch(`/api/music/search?q=${encodeURIComponent(query)}`, { signal });
    if (!res.ok) throw new Error('Search request failed');
    const data = (await res.json()) as import('../types/music').SearchResultsBundle;
    if ((data.tracks?.length || 0) === 0 && (data.podcasts?.length || 0) === 0) {
      const qLower = query.toLowerCase();
      return {
        tracks: SEED_TRACKS.filter(
          (t) =>
            t.title.toLowerCase().includes(qLower) ||
            t.artist.toLowerCase().includes(qLower) ||
            (t.genre || '').toLowerCase().includes(qLower)
        ),
        artists: [],
        albums: NEW_RELEASES_ALBUMS.filter((a) => a.title.toLowerCase().includes(qLower)),
        playlists: CURATED_PLAYLISTS.filter((p) => p.title.toLowerCase().includes(qLower)),
        podcasts: [],
        phase: 'complete',
      };
    }
    return data;
  } catch (err) {
    if (signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
      return { tracks: [], artists: [], albums: [], playlists: [], podcasts: [], phase: 'complete' };
    }
    const qLower = query.toLowerCase();
    return {
      tracks: SEED_TRACKS.filter(
        (t) =>
          t.title.toLowerCase().includes(qLower) ||
          t.artist.toLowerCase().includes(qLower) ||
          (t.genre || '').toLowerCase().includes(qLower)
      ),
      artists: [],
      albums: NEW_RELEASES_ALBUMS,
      playlists: CURATED_PLAYLISTS,
      podcasts: [],
      phase: 'complete',
    };
  }
}

export async function searchMusicStreamApi(
  query: string,
  options: {
    signal?: AbortSignal;
    onUpdate: (bundle: import('../types/music').SearchResultsBundle) => void;
  }
): Promise<import('../types/music').SearchResultsBundle> {
  const { signal, onUpdate } = options;
  try {
    const res = await fetch(`/api/music/search/stream?q=${encodeURIComponent(query)}`, {
      signal,
      headers: { Accept: 'text/event-stream' },
    });
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (!res.ok || !res.body || !contentType.includes('text/event-stream')) {
      const fallback = await searchMusicApi(query, signal);
      if (!signal?.aborted) onUpdate(fallback);
      return fallback;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let latest: import('../types/music').SearchResultsBundle = {
      tracks: [],
      artists: [],
      albums: [],
      playlists: [],
      podcasts: [],
      phase: 'fast',
    };

    const processEventBlock = (block: string) => {
      const lines = block.split(/\r?\n/);
      let eventName = 'message';
      const dataLines: string[] = [];
      for (const line of lines) {
        if (line.startsWith('event:')) {
          eventName = line.slice('event:'.length).trim();
        } else if (line.startsWith('data:')) {
          dataLines.push(line.slice('data:'.length).trim());
        }
      }
      if (eventName === 'results' && dataLines.length > 0) {
        try {
          const parsed = JSON.parse(dataLines.join('\n')) as import('../types/music').SearchResultsBundle;
          latest = parsed;
          if (!signal?.aborted) {
            onUpdate(parsed);
          }
        } catch {
          // ignore malformed SSE chunk
        }
      }
    };

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let boundaryIdx: number;
      while ((boundaryIdx = buffer.indexOf('\n\n')) !== -1) {
        const block = buffer.slice(0, boundaryIdx);
        buffer = buffer.slice(boundaryIdx + 2);
        if (block.trim()) processEventBlock(block);
      }
    }
    if (buffer.trim()) {
      processEventBlock(buffer);
    }
    return latest;
  } catch (err) {
    if (signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
      return { tracks: [], artists: [], albums: [], playlists: [], podcasts: [], phase: 'complete' };
    }
    const fallback = await searchMusicApi(query, signal);
    if (!signal?.aborted) onUpdate(fallback);
    return fallback;
  }
}

export async function fetchChartsApi(): Promise<{
  chart: ChartEntry[];
  albums: Album[];
  playlists: Playlist[];
}> {
  try {
    const res = await fetch('/api/music/charts');
    if (!res.ok) throw new Error('Charts failed');
    const data = (await res.json()) as {
      chart: ChartEntry[];
      albums: Album[];
      playlists: Playlist[];
    };
    return {
      chart: data.chart.length > 0 ? data.chart : SEED_CHART,
      albums: data.albums.length > 0 ? data.albums : NEW_RELEASES_ALBUMS,
      playlists: data.playlists.length > 0 ? data.playlists : CURATED_PLAYLISTS,
    };
  } catch {
    return {
      chart: SEED_CHART,
      albums: NEW_RELEASES_ALBUMS,
      playlists: CURATED_PLAYLISTS,
    };
  }
}

export async function fetchArtistApi(id?: string, name?: string): Promise<Artist | null> {
  try {
    const params = new URLSearchParams();
    if (id) params.set('id', id);
    if (name) params.set('name', name);
    const res = await fetch(`/api/music/artist?${params.toString()}`);
    if (!res.ok) return null;
    const data = (await res.json()) as { artist: Artist | null };
    return data.artist;
  } catch {
    return null;
  }
}

export async function fetchAlbumApi(id: string): Promise<Album | null> {
  try {
    const res = await fetch(`/api/music/album?id=${encodeURIComponent(id)}`);
    if (!res.ok) return null;
    const data = (await res.json()) as { album: Album | null };
    return data.album;
  } catch {
    return null;
  }
}

export async function fetchPlaylistApi(id: string): Promise<Playlist | null> {
  try {
    const res = await fetch(`/api/music/playlist?id=${encodeURIComponent(id)}`);
    if (!res.ok) return null;
    const data = (await res.json()) as { playlist: Playlist | null };
    return data.playlist;
  } catch {
    return null;
  }
}

export interface WaveFetchOptions {
  query: string;
  waveId?: string;
  artistName?: string;
  artistId?: string;
  seedTrackTitle?: string;
  seeds?: string[];
  seedTracks?: { artist: string; title: string }[];
  exclude?: string[];
  excludeArtists?: string[];
  boostArtists?: string[];
  diversity?: 'favorite' | 'discover' | 'popular' | 'default';
  moodEnergy?: 'fun' | 'active' | 'calm' | 'sad' | 'all';
  sessionId?: string;
  stationId?: string;
  batchId?: string;
  mode?: 'mix' | 'shake';
  waveSettings?: WaveSettings;
  signal?: AbortSignal;
}

export async function fetchWaveTracksApi(
  queryOrOptions: string | WaveFetchOptions,
  artistNameArg?: string
): Promise<Track[]> {
  let activeSignal: AbortSignal | undefined;
  try {
    const opts: WaveFetchOptions =
      typeof queryOrOptions === 'string'
        ? { query: queryOrOptions, artistName: artistNameArg }
        : queryOrOptions;
    activeSignal = opts.signal;

    const params = new URLSearchParams({ q: opts.query || 'top hits' });
    if (opts.waveId) params.set('waveId', opts.waveId);
    if (opts.artistName) params.set('artist', opts.artistName);
    if (opts.artistId) params.set('artistId', opts.artistId);
    if (opts.seedTrackTitle) params.set('seedTrackTitle', opts.seedTrackTitle);
    if (opts.seeds && opts.seeds.length > 0) {
      params.set('seeds', opts.seeds.slice(0, 8).join('||'));
    }
    if (opts.seedTracks && opts.seedTracks.length > 0) {
      params.set(
        'seedTracks',
        opts.seedTracks
          .slice(0, 6)
          .map((st) => `${st.artist}:::${st.title}`)
          .join('||')
      );
    }
    if (opts.exclude && opts.exclude.length > 0) {
      params.set('exclude', opts.exclude.slice(0, 140).join('||'));
    }
    if (opts.excludeArtists && opts.excludeArtists.length > 0) {
      params.set('excludeArtists', opts.excludeArtists.slice(0, 15).join('||'));
    }
    if (opts.boostArtists && opts.boostArtists.length > 0) {
      params.set('boostArtists', opts.boostArtists.slice(0, 6).join('||'));
    }
    if (opts.diversity) {
      params.set('diversity', opts.diversity);
    }
    if (opts.moodEnergy) {
      params.set('moodEnergy', opts.moodEnergy);
    }
    if (opts.sessionId) params.set('sessionId', opts.sessionId);
    if (opts.stationId) params.set('stationId', opts.stationId);
    if (opts.batchId) params.set('batchId', opts.batchId);
    if (opts.mode) {
      params.set('mode', opts.mode);
    }
    if (opts.waveSettings) {
      params.set('activity', opts.waveSettings.activity);
      params.set('character', opts.waveSettings.character);
      params.set('mood', opts.waveSettings.mood);
      params.set('language', opts.waveSettings.language);
    }

    const res = await fetch(`/api/music/wave?${params.toString()}`, {
      signal: opts.signal,
    });
    if (!res.ok) throw new Error('Wave fetch failed');
    const data = (await res.json()) as { tracks: Track[] };
    return data.tracks.length > 0 ? data.tracks : SEED_TRACKS;
  } catch (err) {
    if (
      activeSignal?.aborted ||
      (err instanceof DOMException && err.name === 'AbortError')
    ) {
      return [];
    }
    return SEED_TRACKS;
  }
}

export async function sendRotorFeedbackApi(payload: {
  sessionId: string;
  stationId: string;
  batchId: string;
  type: 'radioStarted' | 'trackStarted' | 'trackFinished' | 'skip' | 'like' | 'dislike';
  trackId?: string;
  artist?: string;
  title?: string;
  totalPlayedSeconds?: number;
}): Promise<void> {
  try {
    await fetch('/api/rotor/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch {
    // Non-blocking Rotor telemetry
  }
}

export async function searchPodcastsApi(query: string): Promise<PodcastShow[]> {
  try {
    const res = await fetch(`/api/podcasts/search?q=${encodeURIComponent(query)}`);
    if (!res.ok) throw new Error('Podcast search failed');
    const data = (await res.json()) as { shows: PodcastShow[] };
    return data.shows.length > 0 ? data.shows : CURATED_PODCASTS;
  } catch {
    return CURATED_PODCASTS;
  }
}

export async function fetchPodcastEpisodesApi(show: PodcastShow): Promise<PodcastEpisode[]> {
  try {
    const params = new URLSearchParams({
      feedUrl: show.feedUrl,
      showId: show.id,
      showTitle: show.title,
      cover: show.coverUrl,
    });
    const res = await fetch(`/api/podcasts/episodes?${params.toString()}`);
    if (!res.ok) throw new Error('Episodes failed');
    const data = (await res.json()) as { episodes: PodcastEpisode[] };
    return data.episodes;
  } catch {
    return [];
  }
}

export async function fetchLyricsApi(artist: string, title: string): Promise<LyricsResult> {
  try {
    const params = new URLSearchParams({ artist, title });
    const res = await fetch(`/api/lyrics?${params.toString()}`);
    if (!res.ok) throw new Error('Lyrics failed');
    const data = (await res.json()) as {
      syncedLyrics: string;
      plainLyrics: string;
      source: string;
    };
    return {
      synced: parseLrc(data.syncedLyrics || ''),
      plain: data.plainLyrics || '',
      source: data.source || 'LRCLIB',
    };
  } catch {
    return { synced: [], plain: '', source: 'none' };
  }
}

export async function fetchArtistBioApi(name: string): Promise<ArtistBio | null> {
  try {
    const res = await fetch(`/api/artist-bio?name=${encodeURIComponent(name)}`);
    if (!res.ok) return null;
    const data = (await res.json()) as { bio: ArtistBio | null };
    return data.bio;
  } catch {
    return null;
  }
}

export interface UnifiedResolveResult {
  resolvedSource:
    | 'local'
    | 'cache'
    | 'navidrome'
    | 'hifi'
    | 'yandex'
    | 'audius'
    | 'soundcloud'
    | 'jiosaavn'
    | 'youtube'
    | 'preview'
    | 'none';
  audioUrl: string;
  duration: number;
  coverUrl?: string;
  youtubeVideoId?: string;
  youtubeTitle?: string;
  youtubeCandidates?: import('../types/music').YouTubeCandidate[];
  audiusId?: string;
  soundcloudId?: string;
  jiosaavnId?: string;
  hifiId?: string;
  yandexId?: string;
  localServerId?: string;
  navidromeId?: string;
  cacheTrackKey?: string;
  bitrateKbps?: number;
  codec?: string;
  resolvedLatencyMs?: number;
  providerDiagnostics?: import('../types/music').ProviderDiagnosticEntry[];
  fallbackReason?: string;
  error?: string;
}

export async function resolvePlaybackApi(params: {
  artist: string;
  title: string;
  previewUrl?: string;
  duration?: number;
  allowYoutube?: boolean;
  youtubeVideoId?: string;
  isrc?: string;
  yandexId?: string;
  enablePreviewFallback?: boolean;
  preferredQuality?: 'lossless' | 'high' | 'standard';
  excludeSources?: string[];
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
  signal?: AbortSignal;
}): Promise<UnifiedResolveResult | null> {
  try {
    const { signal, ...body } = params;
    const res = await fetch('/api/playback/resolve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    });
    if (!res.ok) return null;
    return (await res.json()) as UnifiedResolveResult;
  } catch {
    return null;
  }
}

export async function prefetchPlaybackApi(params: {
  artist: string;
  title: string;
  previewUrl?: string;
  duration?: number;
  allowYoutube?: boolean;
  youtubeVideoId?: string;
  isrc?: string;
}): Promise<void> {
  try {
    await fetch('/api/playback/prefetch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
  } catch {
    // ignore background prefetch errors
  }
}

export async function prefetchHeadApi(params: {
  artist: string;
  title: string;
  previewUrl?: string;
  duration?: number;
  allowYoutube?: boolean;
  youtubeVideoId?: string;
  isrc?: string;
  keepTrackKeys?: string[];
}): Promise<{ warmed: boolean; resolvedSource: string }> {
  try {
    const res = await fetch('/api/playback/prefetch-head', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    if (!res.ok) return { warmed: false, resolvedSource: 'none' };
    return (await res.json()) as { warmed: boolean; resolvedSource: string };
  } catch {
    return { warmed: false, resolvedSource: 'none' };
  }
}

export async function getSourcesStatusApi(): Promise<import('../types/music').SourcesStatus | null> {
  try {
    const res = await fetch('/api/sources/status');
    if (!res.ok) return null;
    const data = (await res.json()) as { status: import('../types/music').SourcesStatus };
    return data.status;
  } catch {
    return null;
  }
}

export async function refreshSourceDiagnosticsApi(): Promise<import('../types/music').SourcesStatus | null> {
  try {
    const res = await fetch('/api/sources/refresh-diagnostics', { method: 'POST' });
    if (!res.ok) return null;
    const data = (await res.json()) as { status: import('../types/music').SourcesStatus };
    return data.status;
  } catch {
    return null;
  }
}

export async function testInstancesApi(): Promise<{
  results: import('../types/music').InstanceHealthResult[];
  status?: import('../types/music').SourcesStatus;
}> {
  try {
    const res = await fetch('/api/sources/test-instances', { method: 'POST' });
    if (!res.ok) return { results: [] };
    return (await res.json()) as {
      results: import('../types/music').InstanceHealthResult[];
      status?: import('../types/music').SourcesStatus;
    };
  } catch {
    return { results: [] };
  }
}

export async function updateYtDlpApi(): Promise<{
  ok: boolean;
  output: string;
  status?: import('../types/music').SourcesStatus;
}> {
  try {
    const res = await fetch('/api/sources/update-ytdlp', { method: 'POST' });
    if (!res.ok) return { ok: false, output: 'Ошибка запроса обновления yt-dlp' };
    return (await res.json()) as {
      ok: boolean;
      output: string;
      status?: import('../types/music').SourcesStatus;
    };
  } catch {
    return { ok: false, output: 'Ошибка соединения с сервером' };
  }
}

export async function updateSourcesConfigApi(payload: {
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
  cookiesFromBrowser?: import('../types/music').BrowserCookiesSource;
  yandexMusicToken?: string;
  clearYandexMusicToken?: boolean;
  spotifyClientId?: string;
  spotifyClientSecret?: string;
  clearSpotifyCredentials?: boolean;
  hifiInstances?: string[];
  pipedInstances?: string[];
  invidiousInstances?: string[];
}): Promise<{ status?: import('../types/music').SourcesStatus; error?: string }> {
  try {
    const res = await fetch('/api/sources/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return (await res.json()) as {
      status?: import('../types/music').SourcesStatus;
      error?: string;
    };
  } catch {
    return { error: 'Ошибка соединения с сервером' };
  }
}

export async function clearAudioCacheApi(): Promise<{
  cleared?: number;
  status?: import('../types/music').SourcesStatus;
}> {
  try {
    const res = await fetch('/api/audio/cache/clear', { method: 'POST' });
    if (!res.ok) return {};
    return (await res.json()) as {
      cleared?: number;
      status?: import('../types/music').SourcesStatus;
    };
  } catch {
    return {};
  }
}

export async function scanServerLocalMusicApi(dir: string): Promise<{
  tracks: Track[];
  status?: import('../types/music').SourcesStatus;
  error?: string;
}> {
  try {
    const res = await fetch('/api/local-library/scan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dir }),
    });
    const data = (await res.json()) as {
      tracks?: Track[];
      status?: import('../types/music').SourcesStatus;
      error?: string;
    };
    return {
      tracks: data.tracks || [],
      status: data.status,
      error: data.error,
    };
  } catch {
    return { tracks: [], error: 'Не удалось просканировать папку' };
  }
}

export async function getServerLocalTracksApi(): Promise<Track[]> {
  try {
    const res = await fetch('/api/local-library/tracks');
    if (!res.ok) return [];
    const data = (await res.json()) as { tracks?: Track[] };
    return data.tracks || [];
  } catch {
    return [];
  }
}

export async function setManualYouTubeOverrideApi(params: {
  artist: string;
  title: string;
  youtubeUrlOrId: string;
  customTitle?: string;
}): Promise<{ error?: string }> {
  try {
    const res = await fetch('/api/playback/youtube-override', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    return (await res.json()) as { error?: string };
  } catch {
    return { error: 'Не удалось привязать YouTube трек' };
  }
}

export async function fetchLibraryStateApi(): Promise<LibrarySnapshot | null> {
  try {
    const res = await fetch('/api/library/state');
    if (!res.ok) return null;
    const data = (await res.json()) as { snapshot?: LibrarySnapshot };
    return data.snapshot || null;
  } catch {
    return null;
  }
}

export async function saveLibraryStateApi(
  snapshot: Partial<LibrarySnapshot>,
  mode: 'merge' | 'replace' = 'merge'
): Promise<LibrarySnapshot | null> {
  try {
    const res = await fetch('/api/library/state', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ snapshot, mode }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { snapshot?: LibrarySnapshot };
    return data.snapshot || null;
  } catch {
    return null;
  }
}

export async function syncLibraryLikeApi(track: Track, liked: boolean): Promise<void> {
  try {
    await fetch('/api/library/like', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ track, liked }),
      keepalive: true,
    });
  } catch {
    // non-fatal offline fallback
  }
}

export async function syncLibraryPlaylistsApi(playlists: Playlist[]): Promise<void> {
  try {
    await fetch('/api/library/playlists', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ playlists }),
    });
  } catch {
    // non-fatal offline fallback
  }
}

export async function syncLibraryHistoryApi(entry: HistoryEntry): Promise<void> {
  try {
    await fetch('/api/library/history', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ entry }),
    });
  } catch {
    // non-fatal offline fallback
  }
}

export async function syncLibrarySettingsApi(partial: {
  waveSettings?: WaveSettings;
  eqSettings?: EqualizerSettings;
  appSettings?: AppSettings;
}): Promise<void> {
  try {
    await fetch('/api/library/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(partial),
    });
  } catch {
    // non-fatal offline fallback
  }
}

