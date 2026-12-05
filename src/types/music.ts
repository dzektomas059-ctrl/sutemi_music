export type TrackSource =
  | 'deezer'
  | 'itunes'
  | 'audius'
  | 'soundcloud'
  | 'jiosaavn'
  | 'youtube'
  | 'hifi'
  | 'yandex'
  | 'spotify'
  | 'local'
  | 'navidrome'
  | 'podcast'
  | 'seed';

export type ResolvedPlaybackSource =
  | 'local'
  | 'cache'
  | 'navidrome'
  | 'hifi'
  | 'yandex'
  | 'youtube'
  | 'soundcloud'
  | 'jiosaavn'
  | 'audius'
  | 'preview'
  | 'podcast'
  | 'none';

export type ProviderDiagnosticStatus = 'ok' | 'fail' | 'skip' | 'timeout';

export interface ProviderDiagnosticEntry {
  provider: string;
  status: ProviderDiagnosticStatus;
  latencyMs: number;
  reason?: string;
}

export interface YouTubeCandidate {
  videoId: string;
  title: string;
  channelTitle: string;
  durationSec: number;
  score?: number;
  thumbnailUrl?: string;
}

export interface Track {
  id: string;
  title: string;
  artist: string;
  album?: string;
  albumId?: string;
  artistId?: string;
  duration: number; // seconds
  coverUrl: string;
  coverUrlSmall?: string;
  audioUrl: string;
  previewUrl?: string;
  source: TrackSource;
  resolvedSource?: ResolvedPlaybackSource;
  isFullTrack?: boolean;
  youtubeVideoId?: string;
  youtubeTitle?: string;
  youtubeCandidates?: YouTubeCandidate[];
  audiusId?: string;
  soundcloudId?: string;
  soundcloudPermalink?: string;
  jiosaavnId?: string;
  hifiId?: string;
  yandexId?: string;
  spotifyId?: string;
  isrc?: string;
  deezerId?: string;
  appleId?: string;
  bitrateKbps?: number;
  codec?: string;
  resolvedLatencyMs?: number;
  providerDiagnostics?: ProviderDiagnosticEntry[];
  localServerId?: string;
  navidromeId?: string;
  cacheTrackKey?: string;
  fallbackReason?: string;
  explicit?: boolean;
  genre?: string;
  year?: number;
  palette?: [string, string, string];
  synthSeed?: number;
  isLocal?: boolean;
  localFileId?: string;
  isPodcastEpisode?: boolean;
  podcastTitle?: string;
  episodeGuid?: string;
  description?: string;
  likedAt?: number;
  addedAt?: number;
}

export interface Artist {
  id: string;
  name: string;
  pictureUrl: string;
  fansCount?: number;
  nbFan?: number;
  nbAlbum?: number;
  source?: TrackSource;
  topTracks?: Track[];
  albums?: Album[];
  relatedArtists?: Artist[];
}

export interface Album {
  id: string;
  title: string;
  artist: string;
  artistId?: string;
  coverUrl: string;
  releaseDate?: string;
  year?: number;
  genre?: string;
  tracksCount?: number;
  nbTracks?: number;
  likesCount?: number;
  source?: TrackSource;
  tracks?: Track[];
}

export type WaveIconType =
  | 'default'
  | 'rock'
  | 'rap'
  | 'blues'
  | 'indie'
  | 'artist'
  | 'special'
  | 'happy'
  | 'party'
  | 'phonk'
  | 'focus'
  | 'duo'
  | 'shake'
  | 'back';

export type WaveActivity = 'any' | 'energetic' | 'wake' | 'road' | 'work' | 'workout' | 'sleep';
export type WaveCharacter = 'any' | 'favorite' | 'unfamiliar' | 'popular';
export type WaveMood = 'any' | 'happy' | 'calm' | 'sad' | 'energetic';
export type WaveLanguage = 'any' | 'russian' | 'foreign';

export interface Playlist {
  id: string;
  title: string;
  description?: string;
  coverUrl: string;
  trackIds: string[];
  tracks?: Track[];
  createdAt: number;
  updatedAt: number;
  nbTracks?: number;
  creator?: string;
  source?: TrackSource | 'user';
  isSystem?: boolean;
  likesCount?: number;
  badgeColor?: string;
}

export interface ChartEntry {
  position: number;
  delta: number;
  track: Track;
}

export interface WavePreset {
  id: string;
  title: string;
  subtitle?: string;
  iconType: WaveIconType;
  artistId?: string;
  artistName?: string;
  seedTrackTitle?: string;
  searchQuery?: string;
  colors: [string, string, string];
  avatarUrl?: string;
  isSpecial?: boolean;
  isDuo?: boolean;
}

export interface WaveSettings {
  activity: WaveActivity;
  character: WaveCharacter;
  mood: WaveMood;
  language: WaveLanguage;
  onlyFullTracksInWave?: boolean;
}

export interface WaveForTwoConfig {
  firstLabel: string;
  secondLabel: string;
  firstQuery: string;
  secondQuery: string;
}

export interface GenreHub {
  id: string;
  title: string;
  subtitle: string;
  query: string;
  colors: [string, string];
  category?: string;
}

export interface PodcastShow {
  id: string;
  title: string;
  author: string;
  coverUrl: string;
  feedUrl: string;
  genre: string;
  description?: string;
  isAudiobook?: boolean;
  episodeCount?: number;
}

export interface PodcastEpisode {
  id: string;
  showId: string;
  showTitle: string;
  title: string;
  description: string;
  audioUrl: string;
  coverUrl: string;
  duration: number;
  pubDate: string;
}

export interface PodcastProgress {
  episodeId: string;
  showId: string;
  showTitle: string;
  episodeTitle: string;
  coverUrl: string;
  audioUrl: string;
  position: number;
  duration: number;
  updatedAt: number;
  completed?: boolean;
}

export interface ConcertEvent {
  id: string;
  artistName: string;
  title: string;
  city: string;
  venue: string;
  address: string;
  date: string;
  time: string;
  genre: string;
  priceFrom: number;
  coverUrl: string;
  lineup: string[];
  description: string;
}

export interface ConcertBookmark {
  concertId: string;
  status: 'going' | 'interested';
  updatedAt: number;
}

export interface LyricLine {
  time: number;
  text: string;
}

export interface LyricsResult {
  synced: LyricLine[];
  plain: string;
  source: 'LRCLIB' | 'lrclib' | 'fallback' | 'none' | string;
}

export interface ArtistBio {
  name: string;
  summary: string;
  thumbnailUrl?: string;
  wikiUrl?: string;
  source: string;
}

export type RepeatMode = 'off' | 'all' | 'one';

export type NavSection =
  | 'search'
  | 'wave'
  | 'trends'
  | 'concerts'
  | 'podcasts'
  | 'collection';

export type CollectionTab =
  | 'likes'
  | 'playlists'
  | 'albums'
  | 'artists'
  | 'local'
  | 'history'
  | 'concerts';

export const EQ_FREQUENCIES = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const;

export type EqPresetName =
  | 'flat'
  | 'bass'
  | 'rock'
  | 'pop'
  | 'electronic'
  | 'vocal'
  | 'night'
  | 'custom';

export interface EqualizerSettings {
  enabled: boolean;
  preset: EqPresetName;
  bands: number[];
  crossfadeSeconds: number;
  allowShortCrossfade?: boolean;
  normalizeVolume: boolean;
  preampDb: number;
}

export interface AppSettings {
  brandTitle: string;
  auraIntensity: number;
  showHotkeysHint: boolean;
  preferHighQualityStream: boolean;
  enableYoutubeFallback: boolean;
  enablePreviewFallback: boolean;
}

export type BrowserCookiesSource =
  | ''
  | 'chrome'
  | 'edge'
  | 'firefox'
  | 'brave'
  | 'opera'
  | 'chromium';

export interface InstanceHealthResult {
  type: 'hifi' | 'piped' | 'invidious';
  url: string;
  ok: boolean;
  latencyMs: number;
  error?: string;
  circuitOpenUntil?: number;
}

export interface SourcesStatus {
  localMusicDir: string;
  localIndexedCount: number;
  navidromeUrl: string;
  navidromeUser: string;
  navidromeHasPassword: boolean;
  youtubeConfigured: boolean;
  youtubeKeySource: 'env' | 'ui' | 'none';
  youtubeCacheCount: number;
  ytdlpInstalled: boolean;
  ytdlpVersion: string;
  ffmpegInstalled: boolean;
  ffmpegVersion: string;
  jsRuntime: 'node' | 'deno' | 'none';
  jsRuntimeVersion: string;
  audioCacheCount: number;
  audioCacheBytes: number;
  audioCacheMaxMb: number;
  installHint: string;
  innertubeReady: boolean;
  youtubeError?: string;
  lastYtDlpError?: string;
  poTokenUrl?: string;
  youtubeHasCookies?: boolean;
  cookiesFromBrowser?: BrowserCookiesSource;
  youtubeBotBlocked?: boolean;
  yandexMusicConfigured?: boolean;
  spotifyConfigured?: boolean;
  hifiInstances?: string[];
  pipedInstances?: string[];
  invidiousInstances?: string[];
  circuitBreakers?: Array<{ key: string; openUntil: number; reason: string }>;
}

export interface HistoryEntry {
  id: string;
  track: Track;
  playedAt: number;
}

export interface LocalTrackRecord {
  id: string;
  track: Track;
  audioBlob: Blob;
  coverDataUrl?: string;
  fileName: string;
  fileSize: number;
  addedAt: number;
}

export interface BackupBundle {
  version: 1;
  exportedAt: string;
  likedTracks: Track[];
  dislikedIds: string[];
  playlists: Playlist[];
  savedAlbums: Album[];
  savedArtists: Artist[];
  history: HistoryEntry[];
  podcastProgress: PodcastProgress[];
  concertBookmarks: ConcertBookmark[];
  searchHistory: string[];
  waveSettings: WaveSettings;
  eqSettings: EqualizerSettings;
  appSettings: AppSettings;
}

export interface LibrarySnapshot {
  version: number;
  updatedAt: number;
  likedTracks: Track[];
  dislikedIds: string[];
  playlists: Playlist[];
  savedAlbums: Album[];
  savedArtists: Artist[];
  history: HistoryEntry[];
  podcastProgress: PodcastProgress[];
  concertBookmarks: ConcertBookmark[];
  searchHistory: string[];
  waveSettings?: WaveSettings;
  eqSettings?: EqualizerSettings;
  appSettings?: AppSettings;
}

export interface SearchResultsBundle {
  tracks: Track[];
  artists: Artist[];
  albums: Album[];
  playlists: Playlist[];
  podcasts?: PodcastShow[];
  elapsedMs?: number;
  phase?: 'fast' | 'complete';
}
