import { create } from 'zustand';
import {
  DEFAULT_APP_SETTINGS,
  DEFAULT_WAVE_SETTINGS,
  loadLocalSettings,
  saveAppSettingsLS,
  saveEqSettingsLS,
  saveVolumeLS,
  saveWaveSettingsLS,
} from '../db/indexedDb';
import { DEFAULT_EQ_SETTINGS, EQ_PRESETS, SEED_TRACKS, WAVE_PRESETS } from '../data/seedCatalog';
import { sendRotorFeedbackApi, syncLibrarySettingsApi } from '../api/musicClient';
import { shuffleArray } from '../utils/formatters';
import { extractPrimaryArtist, normalizeTrackKey } from '../utils/playbackMath';
import {
  adaptQueueToRotorFeedback,
  createRotorSessionState,
  recordRotorFeedback,
  updateRotorSessionSettings,
  type RotorFeedbackType,
  type RotorSessionState,
} from '../utils/rotorEngine';
import type {
  Album,
  AppSettings,
  Artist,
  CollectionTab,
  EqPresetName,
  EqualizerSettings,
  GenreHub,
  NavSection,
  Playlist,
  RepeatMode,
  Track,
  WaveForTwoConfig,
  WavePreset,
  WaveSettings,
} from '../types/music';

export type SleepTimerMode = 'off' | '15m' | '30m' | '60m' | 'end_of_track';

interface PlayerState {
  activeSection: NavSection;
  collectionTab: CollectionTab;
  selectedAlbum: Album | null;
  selectedArtist: Artist | null;
  selectedPlaylist: Playlist | null;
  selectedGenre: GenreHub | null;

  currentTrack: Track | null;
  queue: Track[];
  originalQueue: Track[];
  queueIndex: number;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  isMuted: boolean;
  repeatMode: RepeatMode;
  isShuffled: boolean;
  playbackRate: number;

  sleepTimerMode: SleepTimerMode;
  sleepTimerEndsAt: number | null;

  activeWave: WavePreset;
  waveSettings: WaveSettings;
  waveForTwo: WaveForTwoConfig | null;
  waveShakeNonce: number;
  waveReturnRequestNonce: number;
  manualSwitchNonce: number;
  rotorSession: RotorSessionState;
  isWaveLoading: boolean;
  isResolvingTrack: boolean;

  eqSettings: EqualizerSettings;
  appSettings: AppSettings;

  isFullscreen: boolean;
  isQueueOpen: boolean;
  isEqOpen: boolean;
  isSettingsOpen: boolean;
  isArtistPanelOpen: boolean;
  isWaveForTwoOpen: boolean;
  isWaveSettingsOpen: boolean;
  isSourceModalOpen: boolean;
  sourceModalTrack: Track | null;
  contextMenuTrack: Track | null;
  toastMessage: string | null;

  setActiveSection: (section: NavSection) => void;
  setCollectionTab: (tab: CollectionTab) => void;
  openAlbum: (album: Album) => void;
  openArtist: (artist: Artist) => void;
  openPlaylist: (playlist: Playlist) => void;
  openGenre: (genre: GenreHub) => void;
  clearDetailView: () => void;

  playTrack: (track: Track, newQueue?: Track[], startIndex?: number) => void;
  setQueueAndPlay: (tracks: Track[], startIndex?: number) => void;
  addNextToQueue: (track: Track) => void;
  addToQueueEnd: (track: Track) => void;
  appendToQueue: (tracks: Track[]) => void;
  removeFromQueue: (index: number) => void;
  reorderQueue: (fromIndex: number, toIndex: number) => void;
  clearQueue: () => void;

  setIsPlaying: (playing: boolean) => void;
  togglePlay: () => void;
  nextTrack: (options?: { manual?: boolean } | unknown) => void;
  prevTrack: () => void;
  setProgress: (currentTime: number, duration?: number) => void;
  setVolume: (volume: number) => void;
  toggleMute: () => void;
  cycleRepeat: () => void;
  toggleShuffle: () => void;
  setPlaybackRate: (rate: number) => void;
  setSleepTimer: (mode: SleepTimerMode) => void;

  setActiveWave: (wave: WavePreset) => void;
  updateWaveSettings: (patch: Partial<WaveSettings>) => void;
  resetWaveSettings: () => void;
  triggerWaveShake: () => void;
  requestReturnToMyWave: () => void;
  submitRotorFeedback: (
    type: RotorFeedbackType,
    track?: Track | null,
    playedSeconds?: number
  ) => void;
  setWaveForTwo: (config: WaveForTwoConfig) => void;
  setWaveLoading: (loading: boolean) => void;
  setResolvingTrack: (resolving: boolean) => void;
  replaceUpcomingQueue: (tracks: Track[]) => void;

  setEqBand: (index: number, gainDb: number) => void;
  setEqPreset: (preset: EqPresetName) => void;
  updateEqSettings: (patch: Partial<EqualizerSettings>) => void;
  updateAppSettings: (patch: Partial<AppSettings>) => void;

  setFullscreen: (open: boolean) => void;
  setQueueOpen: (open: boolean) => void;
  setEqOpen: (open: boolean) => void;
  setSettingsOpen: (open: boolean) => void;
  setArtistPanelOpen: (open: boolean) => void;
  setWaveForTwoOpen: (open: boolean) => void;
  setWaveSettingsOpen: (open: boolean) => void;
  setSourceModalOpen: (open: boolean, track?: Track | null) => void;
  patchTrackResolution: (trackId: string, patch: Partial<Track>) => void;
  setContextMenuTrack: (track: Track | null) => void;
  showToast: (message: string) => void;
}

const initialLocal =
  typeof window !== 'undefined'
    ? loadLocalSettings()
    : {
        waveSettings: DEFAULT_WAVE_SETTINGS,
        eqSettings: DEFAULT_EQ_SETTINGS,
        appSettings: DEFAULT_APP_SETTINGS,
        volume: 0.8,
      };

let toastTimer: number | null = null;

export const usePlayerStore = create<PlayerState>((set, get) => ({
  activeSection: 'wave',
  collectionTab: 'likes',
  selectedAlbum: null,
  selectedArtist: null,
  selectedPlaylist: null,
  selectedGenre: null,

  currentTrack: SEED_TRACKS[0],
  queue: SEED_TRACKS,
  originalQueue: SEED_TRACKS,
  queueIndex: 0,
  isPlaying: false,
  currentTime: 0,
  duration: SEED_TRACKS[0].duration,
  volume: initialLocal.volume,
  isMuted: false,
  repeatMode: 'off',
  isShuffled: false,
  playbackRate: 1,

  sleepTimerMode: 'off',
  sleepTimerEndsAt: null,

  activeWave: WAVE_PRESETS[0],
  waveSettings: initialLocal.waveSettings,
  waveForTwo: null,
  waveShakeNonce: 0,
  waveReturnRequestNonce: 0,
  manualSwitchNonce: 0,
  rotorSession: createRotorSessionState(WAVE_PRESETS[0], initialLocal.waveSettings),
  isWaveLoading: false,
  isResolvingTrack: false,

  eqSettings: initialLocal.eqSettings,
  appSettings: initialLocal.appSettings,

  isFullscreen: false,
  isQueueOpen: false,
  isEqOpen: false,
  isSettingsOpen: false,
  isArtistPanelOpen: false,
  isWaveForTwoOpen: false,
  isWaveSettingsOpen: false,
  isSourceModalOpen: false,
  sourceModalTrack: null,
  contextMenuTrack: null,
  toastMessage: null,

  setActiveSection: (section) =>
    set({
      activeSection: section,
      selectedAlbum: null,
      selectedArtist: null,
      selectedPlaylist: null,
      selectedGenre: null,
    }),

  setCollectionTab: (tab) => set({ collectionTab: tab }),
  openAlbum: (album) => set({ selectedAlbum: album, selectedArtist: null, selectedPlaylist: null }),
  openArtist: (artist) => set({ selectedArtist: artist, selectedAlbum: null, selectedPlaylist: null }),
  openPlaylist: (playlist) => set({ selectedPlaylist: playlist, selectedAlbum: null, selectedArtist: null }),
  openGenre: (genre) => set({ selectedGenre: genre }),
  clearDetailView: () =>
    set({
      selectedAlbum: null,
      selectedArtist: null,
      selectedPlaylist: null,
      selectedGenre: null,
    }),

  playTrack: (track, newQueue, startIndex) => {
    const state = get();
    if (newQueue && newQueue.length > 0) {
      const idx =
        typeof startIndex === 'number'
          ? startIndex
          : Math.max(0, newQueue.findIndex((t) => t.id === track.id));
      const queue = state.isShuffled
        ? [track, ...shuffleArray(newQueue.filter((t) => t.id !== track.id))]
        : [...newQueue];
      const nextIndex = state.isShuffled ? 0 : idx;
      set({
        currentTrack: track,
        queue,
        originalQueue: [...newQueue],
        queueIndex: nextIndex,
        isPlaying: true,
        currentTime: 0,
        duration: track.duration || 30,
        manualSwitchNonce: state.manualSwitchNonce + 1,
      });
      return;
    }

    const existingIdx = state.queue.findIndex((t) => t.id === track.id);
    if (existingIdx >= 0) {
      set({
        currentTrack: track,
        queueIndex: existingIdx,
        isPlaying: true,
        currentTime: 0,
        duration: track.duration || 30,
        manualSwitchNonce: state.manualSwitchNonce + 1,
      });
      return;
    }

    const updatedQueue = [track, ...state.queue];
    set({
      currentTrack: track,
      queue: updatedQueue,
      originalQueue: updatedQueue,
      queueIndex: 0,
      isPlaying: true,
      currentTime: 0,
      duration: track.duration || 30,
      manualSwitchNonce: state.manualSwitchNonce + 1,
    });
  },

  setQueueAndPlay: (tracks, startIndex = 0) => {
    if (tracks.length === 0) return;
    const target = tracks[Math.min(Math.max(0, startIndex), tracks.length - 1)];
    get().playTrack(target, tracks, startIndex);
  },

  addNextToQueue: (track) => {
    const state = get();
    const filtered = state.queue.filter((t, i) => t.id !== track.id || i === state.queueIndex);
    const insertAt = Math.min(filtered.length, state.queueIndex + 1);
    const nextQueue = [...filtered];
    nextQueue.splice(insertAt, 0, track);
    set({ queue: nextQueue, originalQueue: nextQueue });
    state.showToast(`«${track.title}» включён следующим в очередь`);
  },

  addToQueueEnd: (track) => {
    const state = get();
    if (state.queue.some((t) => t.id === track.id)) {
      state.showToast(`«${track.title}» уже в очереди`);
      return;
    }
    const nextQueue = [...state.queue, track];
    set({ queue: nextQueue, originalQueue: nextQueue });
    state.showToast(`«${track.title}» добавлен в очередь`);
  },

  appendToQueue: (tracks) => {
    if (tracks.length === 0) return;
    const state = get();
    const seenIds = new Set(state.queue.map((t) => t.id));
    const seenKeys = new Set(state.queue.map((t) => normalizeTrackKey(t.artist, t.title)));
    const additions: Track[] = [];

    for (const track of tracks) {
      const key = normalizeTrackKey(track.artist, track.title);
      if (seenIds.has(track.id) || (key && seenKeys.has(key))) continue;
      seenIds.add(track.id);
      if (key) seenKeys.add(key);
      additions.push(track);
    }
    if (additions.length === 0) return;

    let nextQueue = [...state.queue, ...additions];
    let nextOrig = [...state.originalQueue, ...additions];
    let nextIndex = state.queueIndex;

    // Trim oldest already-played tracks when queue grows past ~80 items while keeping recent back-history
    if (nextQueue.length > 80 && nextIndex > 15) {
      const trimCount = Math.min(nextIndex - 10, nextQueue.length - 80);
      if (trimCount > 0) {
        nextQueue = nextQueue.slice(trimCount);
        nextIndex = Math.max(0, nextIndex - trimCount);
        if (nextOrig.length > 80) {
          nextOrig = nextOrig.slice(Math.min(trimCount, nextOrig.length - 80));
        }
      }
    }

    set({
      queue: nextQueue,
      originalQueue: nextOrig,
      queueIndex: nextIndex,
    });
  },

  removeFromQueue: (index) => {
    const state = get();
    if (index < 0 || index >= state.queue.length || state.queue.length <= 1) return;
    const nextQueue = state.queue.filter((_, i) => i !== index);
    let nextIndex = state.queueIndex;
    if (index < state.queueIndex) nextIndex -= 1;
    else if (index === state.queueIndex) {
      nextIndex = Math.min(nextIndex, nextQueue.length - 1);
      set({
        queue: nextQueue,
        originalQueue: nextQueue,
        queueIndex: nextIndex,
        currentTrack: nextQueue[nextIndex],
        currentTime: 0,
      });
      return;
    }
    set({ queue: nextQueue, originalQueue: nextQueue, queueIndex: nextIndex });
  },

  reorderQueue: (fromIndex, toIndex) => {
    const state = get();
    if (
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= state.queue.length ||
      toIndex >= state.queue.length ||
      fromIndex === toIndex
    ) {
      return;
    }
    const next = [...state.queue];
    const [moved] = next.splice(fromIndex, 1);
    next.splice(toIndex, 0, moved);
    const curId = state.currentTrack?.id;
    const nextIdx = curId ? Math.max(0, next.findIndex((t) => t.id === curId)) : 0;
    set({ queue: next, queueIndex: nextIdx });
  },

  clearQueue: () => {
    const cur = get().currentTrack;
    if (!cur) return;
    set({ queue: [cur], originalQueue: [cur], queueIndex: 0 });
  },

  setIsPlaying: (playing) => set({ isPlaying: playing }),
  togglePlay: () => set((s) => ({ isPlaying: !s.isPlaying })),

  nextTrack: (options) => {
    const isManual =
      Boolean(
        options &&
          typeof options === 'object' &&
          (('manual' in options && (options as { manual?: boolean }).manual === true) ||
            'nativeEvent' in options)
      );

    if (isManual) {
      const pre = get();
      if (pre.activeSection === 'wave' && pre.currentTrack && pre.currentTrack.source !== 'seed') {
        pre.submitRotorFeedback('skip', pre.currentTrack, pre.currentTime);
      }
    }

    const state = get();
    if (state.queue.length === 0) return;

    if (state.sleepTimerMode === 'end_of_track') {
      set({ isPlaying: false, sleepTimerMode: 'off', sleepTimerEndsAt: null });
      state.showToast('Таймер сна остановил воспроизведение');
      return;
    }

    if (state.repeatMode === 'one' && !isManual) {
      set({ currentTime: 0, isPlaying: true });
      return;
    }

    let nextIdx = state.queueIndex + 1;
    if (nextIdx >= state.queue.length) {
      if (state.repeatMode === 'all' || state.activeSection === 'wave') {
        nextIdx = 0;
      } else {
        set({ isPlaying: false });
        return;
      }
    }

    let updatedQueue = state.queue;
    if (state.activeSection === 'wave' && state.currentTrack && state.queue.length > 2) {
      const currentArtist = extractPrimaryArtist(state.currentTrack.artist);
      const onlyFull = state.waveSettings.onlyFullTracksInWave !== false;
      const candidate = state.queue[nextIdx];
      const sameArtist =
        Boolean(currentArtist) && extractPrimaryArtist(candidate.artist) === currentArtist;
      const isKnownPreview = onlyFull && candidate.resolvedSource === 'preview';

      if (sameArtist || isKnownPreview) {
        let pickIdx = -1;
        for (let offset = 1; offset <= Math.min(12, state.queue.length - 1); offset += 1) {
          const probeIdx = (nextIdx + offset) % state.queue.length;
          if (probeIdx === state.queueIndex) continue;
          const probe = state.queue[probeIdx];
          if (currentArtist && extractPrimaryArtist(probe.artist) === currentArtist) continue;
          if (onlyFull && probe.resolvedSource === 'preview') continue;
          pickIdx = probeIdx;
          break;
        }
        if (pickIdx >= 0) {
          updatedQueue = [...state.queue];
          const [picked] = updatedQueue.splice(pickIdx, 1);
          const targetPos = pickIdx < nextIdx ? nextIdx - 1 : nextIdx;
          updatedQueue.splice(targetPos, 0, picked);
          nextIdx = targetPos;
        }
      }
    }

    const next = updatedQueue[nextIdx];
    set({
      queue: updatedQueue,
      queueIndex: nextIdx,
      currentTrack: next,
      currentTime: 0,
      duration: next.duration || 30,
      isPlaying: true,
      manualSwitchNonce: isManual ? state.manualSwitchNonce + 1 : state.manualSwitchNonce,
    });
  },

  prevTrack: () => {
    const state = get();
    if (state.currentTime > 3) {
      set({ currentTime: 0 });
      return;
    }
    if (state.queue.length === 0) return;
    const prevIdx =
      state.queueIndex - 1 >= 0 ? state.queueIndex - 1 : state.queue.length - 1;
    const prev = state.queue[prevIdx];
    set({
      queueIndex: prevIdx,
      currentTrack: prev,
      currentTime: 0,
      duration: prev.duration || 30,
      isPlaying: true,
      manualSwitchNonce: state.manualSwitchNonce + 1,
    });
  },

  setProgress: (currentTime, duration) =>
    set((s) => ({
      currentTime,
      duration: typeof duration === 'number' && duration > 0 ? duration : s.duration,
    })),

  setVolume: (volume) => {
    const clamped = Math.min(1, Math.max(0, volume));
    saveVolumeLS(clamped);
    set({ volume: clamped, isMuted: clamped === 0 });
  },

  toggleMute: () => set((s) => ({ isMuted: !s.isMuted })),

  cycleRepeat: () =>
    set((s) => ({
      repeatMode: s.repeatMode === 'off' ? 'all' : s.repeatMode === 'all' ? 'one' : 'off',
    })),

  toggleShuffle: () => {
    const state = get();
    if (!state.isShuffled) {
      const cur = state.currentTrack;
      const rest = state.originalQueue.filter((t) => t.id !== cur?.id);
      const shuffled = cur ? [cur, ...shuffleArray(rest)] : shuffleArray(state.originalQueue);
      set({ isShuffled: true, queue: shuffled, queueIndex: 0 });
    } else {
      const cur = state.currentTrack;
      const idx = cur ? Math.max(0, state.originalQueue.findIndex((t) => t.id === cur.id)) : 0;
      set({ isShuffled: false, queue: [...state.originalQueue], queueIndex: idx });
    }
  },

  setPlaybackRate: (rate) => set({ playbackRate: rate }),

  setSleepTimer: (mode) => {
    if (mode === 'off') {
      set({ sleepTimerMode: 'off', sleepTimerEndsAt: null });
      get().showToast('Таймер сна выключен');
      return;
    }
    if (mode === 'end_of_track') {
      set({ sleepTimerMode: mode, sleepTimerEndsAt: null });
      get().showToast('Остановится в конце текущего выпуска');
      return;
    }
    const mins = mode === '15m' ? 15 : mode === '30m' ? 30 : 60;
    set({ sleepTimerMode: mode, sleepTimerEndsAt: Date.now() + mins * 60 * 1000 });
    get().showToast(`Таймер сна: ${mins} мин`);
  },

  setActiveWave: (wave) =>
    set((s) => {
      const nextSession = createRotorSessionState(wave, s.waveSettings, s.waveForTwo);
      void sendRotorFeedbackApi({
        sessionId: nextSession.sessionId,
        stationId: nextSession.stationId,
        batchId: nextSession.batchId,
        type: 'radioStarted',
      });
      return {
        activeWave: wave,
        rotorSession: nextSession,
      };
    }),

  updateWaveSettings: (patch) => {
    const state = get();
    const next = { ...state.waveSettings, ...patch };
    saveWaveSettingsLS(next);
    set({
      waveSettings: next,
      rotorSession: updateRotorSessionSettings(state.rotorSession, next),
    });
    void syncLibrarySettingsApi({ waveSettings: next });
  },

  resetWaveSettings: () => {
    const state = get();
    saveWaveSettingsLS(DEFAULT_WAVE_SETTINGS);
    set({
      waveSettings: DEFAULT_WAVE_SETTINGS,
      rotorSession: updateRotorSessionSettings(state.rotorSession, DEFAULT_WAVE_SETTINGS),
    });
    void syncLibrarySettingsApi({ waveSettings: DEFAULT_WAVE_SETTINGS });
  },

  triggerWaveShake: () =>
    set((s) => ({
      waveShakeNonce: s.waveShakeNonce + 1,
      rotorSession: recordRotorFeedback(s.rotorSession, { type: 'radioStarted' }),
    })),

  requestReturnToMyWave: () =>
    set((s) => ({
      activeSection: 'wave',
      selectedAlbum: null,
      selectedArtist: null,
      selectedPlaylist: null,
      selectedGenre: null,
      waveReturnRequestNonce: s.waveReturnRequestNonce + 1,
    })),

  submitRotorFeedback: (type, trackArg, playedSecondsArg) => {
    const state = get();
    const targetTrack = trackArg === undefined ? state.currentTrack : trackArg;
    const playedSec =
      typeof playedSecondsArg === 'number' ? playedSecondsArg : state.currentTime;

    const nextSession = recordRotorFeedback(state.rotorSession, {
      type,
      track: targetTrack,
      totalPlayedSeconds: playedSec,
    });

    const patch: Partial<PlayerState> = { rotorSession: nextSession };

    if (
      state.activeSection === 'wave' &&
      (type === 'skip' || type === 'dislike' || type === 'like') &&
      state.queue.length > 2
    ) {
      const adapted = adaptQueueToRotorFeedback(state.queue, state.queueIndex, nextSession);
      if (adapted.reordered) {
        patch.queue = adapted.nextQueue;
      }
    }

    set(patch);

    void sendRotorFeedbackApi({
      sessionId: nextSession.sessionId,
      stationId: nextSession.stationId,
      batchId: nextSession.batchId,
      type,
      trackId: targetTrack?.id,
      artist: targetTrack?.artist,
      title: targetTrack?.title,
      totalPlayedSeconds: playedSec,
    });
  },

  setWaveForTwo: (config) => {
    const duoWave: WavePreset = {
      id: 'wave-duo',
      title: `${config.firstLabel} × ${config.secondLabel}`,
      subtitle: 'Моя волна на двоих',
      iconType: 'duo',
      isDuo: true,
      searchQuery: `${config.firstQuery} ${config.secondQuery}`,
      colors: ['#FACC15', '#EC4899', '#4338CA'],
    };
    const nextSession = createRotorSessionState(duoWave, get().waveSettings, config);
    set({
      waveForTwo: config,
      activeWave: duoWave,
      rotorSession: nextSession,
      isWaveForTwoOpen: false,
    });
    void sendRotorFeedbackApi({
      sessionId: nextSession.sessionId,
      stationId: nextSession.stationId,
      batchId: nextSession.batchId,
      type: 'radioStarted',
    });
  },

  setWaveLoading: (loading) => set({ isWaveLoading: loading }),
  setResolvingTrack: (resolving) => set({ isResolvingTrack: resolving }),

  replaceUpcomingQueue: (tracks) => {
    if (tracks.length === 0) return;
    const state = get();
    const cur = state.currentTrack;
    if (!cur) {
      set({ queue: tracks, originalQueue: tracks, queueIndex: 0, currentTrack: tracks[0] });
      return;
    }
    const merged = [cur, ...tracks.filter((t) => t.id !== cur.id)];
    set({ queue: merged, originalQueue: merged, queueIndex: 0 });
  },

  setEqBand: (index, gainDb) => {
    const current = get().eqSettings;
    const nextBands = [...current.bands];
    nextBands[index] = Math.max(-12, Math.min(12, gainDb));
    const next: EqualizerSettings = { ...current, preset: 'custom', bands: nextBands };
    saveEqSettingsLS(next);
    set({ eqSettings: next });
    void syncLibrarySettingsApi({ eqSettings: next });
  },

  setEqPreset: (preset) => {
    const current = get().eqSettings;
    const presetBands = EQ_PRESETS[preset]?.bands || EQ_PRESETS.flat.bands;
    const next: EqualizerSettings = {
      ...current,
      preset,
      bands: [...presetBands],
    };
    saveEqSettingsLS(next);
    set({ eqSettings: next });
    void syncLibrarySettingsApi({ eqSettings: next });
  },

  updateEqSettings: (patch) => {
    const next = { ...get().eqSettings, ...patch };
    saveEqSettingsLS(next);
    set({ eqSettings: next });
    void syncLibrarySettingsApi({ eqSettings: next });
  },

  updateAppSettings: (patch) => {
    const next = { ...get().appSettings, ...patch };
    saveAppSettingsLS(next);
    set({ appSettings: next });
    void syncLibrarySettingsApi({ appSettings: next });
  },

  setFullscreen: (open) => set({ isFullscreen: open }),
  setQueueOpen: (open) => set({ isQueueOpen: open }),
  setEqOpen: (open) => set({ isEqOpen: open }),
  setSettingsOpen: (open) => set({ isSettingsOpen: open }),
  setArtistPanelOpen: (open) => set({ isArtistPanelOpen: open }),
  setWaveForTwoOpen: (open) => set({ isWaveForTwoOpen: open }),
  setWaveSettingsOpen: (open) => set({ isWaveSettingsOpen: open }),
  setSourceModalOpen: (open, track = null) =>
    set({
      isSourceModalOpen: open,
      sourceModalTrack: open ? track ?? get().currentTrack : null,
    }),
  patchTrackResolution: (trackId, patch) =>
    set((s) => {
      const nextQueue = s.queue.map((t) => (t.id === trackId ? { ...t, ...patch } : t));
      const nextOrig = s.originalQueue.map((t) => (t.id === trackId ? { ...t, ...patch } : t));
      const isCur = s.currentTrack?.id === trackId;
      const nextCurrent = isCur && s.currentTrack ? { ...s.currentTrack, ...patch } : s.currentTrack;
      const nextSourceModal =
        s.sourceModalTrack?.id === trackId && s.sourceModalTrack
          ? { ...s.sourceModalTrack, ...patch }
          : s.sourceModalTrack;
      const nextDuration =
        isCur && typeof patch.duration === 'number' && patch.duration > 0
          ? patch.duration
          : s.duration;
      return {
        queue: nextQueue,
        originalQueue: nextOrig,
        currentTrack: nextCurrent,
        sourceModalTrack: nextSourceModal,
        duration: nextDuration,
      };
    }),
  setContextMenuTrack: (track) => set({ contextMenuTrack: track }),

  showToast: (message) => {
    if (toastTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(toastTimer);
    }
    set({ toastMessage: message });
    if (typeof window !== 'undefined') {
      toastTimer = window.setTimeout(() => {
        set({ toastMessage: null });
      }, 2800);
    }
  },
}));
