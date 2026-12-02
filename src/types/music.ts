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
  | 'history'
  | 'local'
  | 'concerts';

export type RepeatMode = 'off' | 'all' | 'one';

export type TrackSource =
  | 'local'
  | 'navidrome'
  | 'audius'
  | 'soundcloud'
  | 'jiosaavn'
  | 'youtube'
  | 'deezer'
  | 'itunes'
  | 'podcast'
  | 'seed';

export type ResolvedPlaybackSource =
  | 'local'
  | 'cache'
  | 'navidrome'
  | 'audius'
  | 'soundcloud'
  | 'jiosaavn'
  | 'youtube'
  | 'preview'
  | 'podcast'
  | 'none';

export interface YouTubeCandidate {
  videoId: string;
  title: string;
  channelTitle: string;
  durationSec: number;
  thumbnailUrl?: string;
}

export interface Track {
  id: string;
  title: string;
  artist: string;
  artistId?: string;
  album?: string;
  albumId?: string;
  duration: number; // real track duration in seconds
  coverUrl: string;
  audioUrl: string;
  previewUrl?: string;
  source: TrackSource;
  resolvedSource?: ResolvedPlaybackSource;
  youtubeVideoId?: string;
  youtubeTitle?: string;
  youtubeCandidates?: YouTubeCandidate[];
  audiusId?: string;
  soundcloudId?: string;
  jiosaavnId?: string;
  localServerId?: string;
  navidromeId?: string;
  cacheTrackKey?: string;
  fallbackReason?: string;
  explicit?: boolean;
  genre?: string;
  year?: number;
  isPodcastEpisode?: boolean;
  podcastTitle?: string;
  episodeGuid?: string;
  description?: string;
  bpm?: number;
  palette?: [string, string, string];
  synthSeed?: number;
}

export interface Artist {
  id: string;
  name: string;
  pictureUrl: string;
  genre?: string;
  fansCount?: number;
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
  tracks?: Track[];
  likesCount?: number;
}

export interface Playlist {
  id: string;
  title: string;
  description?: string;
  coverUrl: string;
  trackIds: string[];
  tracks?: Track[];
  createdAt: number;
  updatedAt: number;
  isSystem?: boolean;
  likesCount?: number;
  badgeColor?: string;
}

export interface PodcastShow {
  id: string;
  title: string;
  author: string;
  coverUrl: string;
  feedUrl: string;
  genre: string;
  episodeCount?: number;
  description?: string;
  isAudiobook?: boolean;
}

export interface PodcastEpisode {
  id: string;
  showId: string;
  showTitle: string;
  title: string;
  audioUrl: string;
  coverUrl: string;
  duration: number;
  pubDate: string;
  description: string;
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
  artistId?: string;
  title: string;
  city: string;
  venue: string;
  address: string;
  date: string; // ISO YYYY-MM-DD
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

export type WaveIconType =
  | 'default'
  | 'rock'
  | 'rap'
  | 'blues'
  | 'indie'
  | 'happy'
  | 'phonk'
  | 'focus'
  | 'party'
  | 'shake'
  | 'back'
  | 'artist'
  | 'special'
  | 'duo';

export interface WavePreset {
  id: string;
  title: string;
  subtitle?: string;
  iconType: WaveIconType;
  searchQuery: string;
  colors: [string, string, string];
  artistId?: string;
  artistName?: string;
  seedTrackTitle?: string;
  avatarUrl?: string;
  isSpecial?: boolean;
  isDuo?: boolean;
}

export type WaveActivity = 'any' | 'energetic' | 'wake' | 'road' | 'work' | 'workout' | 'sleep';
export type WaveCharacter = 'any' | 'favorite' | 'unfamiliar' | 'popular';
export type WaveMood = 'any' | 'happy' | 'calm' | 'sad' | 'energetic';
export type WaveLanguage = 'any' | 'russian' | 'foreign';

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
  bands: number[]; // 10 values in dB [-12, 12]
  crossfadeSeconds: number; // 0..12
  allowShortCrossfade?: boolean;
  normalizeVolume: boolean;
  preampDb: number;
}

export interface AppSettings {
  brandTitle: string;
  auraIntensity: number; // 0.3..1.5
  showHotkeysHint: boolean;
  preferHighQualityStream: boolean;
  enableYoutubeFallback?: boolean;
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
  innertubeReady?: boolean;
  youtubeError?: string;
  poTokenUrl?: string;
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

export interface LyricLine {
  time: number; // seconds
  text: string;
}

export interface LyricsResult {
  synced: LyricLine[];
  plain: string;
  source: string;
}

export interface ArtistBio {
  name: string;
  summary: string;
  thumbnailUrl?: string;
  wikiUrl?: string;
  source: string;
}

export interface ChartEntry {
  position: number;
  delta: number; // positive = up, negative = down, 0 = same
  track: Track;
}

export interface GenreHub {
  id: string;
  title: string;
  subtitle: string;
  query: string;
  colors: [string, string];
  category: 'mood' | 'activity' | 'genre' | 'era';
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
  version: number;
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
