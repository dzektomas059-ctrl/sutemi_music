import React, { useEffect, useRef } from 'react';
import { audioEngine } from './audio/AudioEngine';
import {
  fetchChartsApi,
  prefetchHeadApi,
  resolvePlaybackApi,
  type UnifiedResolveResult,
} from './api/musicClient';
import {
  beginWaveRequest,
  fetchFilteredWaveBatch,
  isCurrentWaveRequest,
  prewarmWheelWaves,
  replenishWaveQueueIfNeeded,
} from './utils/waveLoader';
import { WAVE_PRESETS } from './data/seedCatalog';
import { isResolvableWaveTrack } from './utils/playbackMath';
import { useLibraryStore } from './store/useLibraryStore';
import { usePlayerStore } from './store/usePlayerStore';
import type { Track } from './types/music';
import { Sidebar } from './components/Sidebar';
import { MyWaveView } from './components/MyWaveView';
import { SearchView } from './components/SearchView';
import { TrendsView } from './components/TrendsView';
import { ConcertsView } from './components/ConcertsView';
import { PodcastsView } from './components/PodcastsView';
import { CollectionView } from './components/CollectionView';
import { MiniPlayer } from './components/MiniPlayer';
import { QueueDrawer } from './components/QueueDrawer';
import { EqualizerModal } from './components/EqualizerModal';
import { FullscreenPlayer } from './components/FullscreenPlayer';
import { SettingsModal } from './components/SettingsModal';
import { TrackContextMenu } from './components/TrackContextMenu';
import { SourceSelectorModal } from './components/SourceSelectorModal';

function buildResolutionPatch(
  resolved: UnifiedResolveResult,
  existingTrack: Track
): Partial<Track> {
  const patch: Partial<Track> = {
    resolvedSource: resolved.resolvedSource,
    audioUrl: resolved.audioUrl,
    duration: resolved.duration > 0 ? resolved.duration : existingTrack.duration,
    youtubeVideoId: resolved.youtubeVideoId,
    youtubeTitle: resolved.youtubeTitle,
    youtubeCandidates: resolved.youtubeCandidates,
    audiusId: resolved.audiusId,
    soundcloudId: resolved.soundcloudId,
    jiosaavnId: resolved.jiosaavnId,
    localServerId: resolved.localServerId,
    navidromeId: resolved.navidromeId,
    cacheTrackKey: resolved.cacheTrackKey,
    fallbackReason: resolved.fallbackReason,
  };
  if (
    resolved.coverUrl &&
    (!existingTrack.coverUrl || existingTrack.coverUrl.startsWith('data:image/svg'))
  ) {
    patch.coverUrl = resolved.coverUrl;
  }
  return patch;
}

export default function App() {
  const activeSection = usePlayerStore((s) => s.activeSection);
  const collectionTab = usePlayerStore((s) => s.collectionTab);
  const selectedAlbumId = usePlayerStore((s) => s.selectedAlbum?.id ?? null);
  const selectedArtistId = usePlayerStore((s) => s.selectedArtist?.id ?? null);
  const selectedPlaylistId = usePlayerStore((s) => s.selectedPlaylist?.id ?? null);
  const selectedGenreId = usePlayerStore((s) => s.selectedGenre?.id ?? null);
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const volume = usePlayerStore((s) => s.volume);
  const isMuted = usePlayerStore((s) => s.isMuted);
  const playbackRate = usePlayerStore((s) => s.playbackRate);
  const eqSettings = usePlayerStore((s) => s.eqSettings);
  const sleepTimerEndsAt = usePlayerStore((s) => s.sleepTimerEndsAt);
  const toastMessage = usePlayerStore((s) => s.toastMessage);

  const hydrate = useLibraryStore((s) => s.hydrate);
  const recordHistory = useLibraryStore((s) => s.recordHistory);
  const savePodcastPosition = useLibraryStore((s) => s.savePodcastPosition);

  const prefetchedIdsRef = useRef<Set<string>>(new Set());
  const warmedHeadIdsRef = useRef<Set<string>>(new Set());
  const consecutiveFailuresRef = useRef<number>(0);
  const consecutivePreviewSkipsRef = useRef<number>(0);
  const retryMapRef = useRef<Map<string, number>>(new Map());
  const failedSourcesMapRef = useRef<Map<string, Set<string>>>(new Map());
  const lastManualSwitchNonceRef = useRef<number>(usePlayerStore.getState().manualSwitchNonce);
  const mainRef = useRef<HTMLElement>(null);
  const queueLength = usePlayerStore((s) => s.queue.length);
  const queueIndex = usePlayerStore((s) => s.queueIndex);

  // Reset main scroll position when switching views or tabs so new sections don't stay stuck at bottom
  useEffect(() => {
    if (mainRef.current) {
      mainRef.current.scrollTop = 0;
    }
  }, [
    activeSection,
    collectionTab,
    selectedAlbumId,
    selectedArtistId,
    selectedPlaylistId,
    selectedGenreId,
  ]);

  // Hydrate IndexedDB on mount
  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  // Replace initial silent seed placeholders with live wave/chart tracks and pre-resolve full audio for track 0
  useEffect(() => {
    let cancelled = false;

    const { requestId, signal } = beginWaveRequest();

    const loadInitialLiveCatalog = async () => {
      try {
        const st = usePlayerStore.getState();
        const liveTracks = await fetchFilteredWaveBatch({
          wave: st.activeWave,
          waveSettings: st.waveSettings,
          waveForTwo: st.waveForTwo,
          mode: 'mix',
          signal,
        });
        if (cancelled || signal.aborted || !isCurrentWaveRequest(requestId)) return;

        let playable = liveTracks.filter(isResolvableWaveTrack);

        if (playable.length === 0) {
          const charts = await fetchChartsApi();
          if (cancelled || signal.aborted || !isCurrentWaveRequest(requestId)) return;
          playable = charts.chart
            .map((c) => c.track)
            .filter(isResolvableWaveTrack);
        }

        if (cancelled || signal.aborted || !isCurrentWaveRequest(requestId) || playable.length === 0) {
          return;
        }

        const state = usePlayerStore.getState();
        const didSetInitial =
          !state.isPlaying && (!state.currentTrack || state.currentTrack.source === 'seed');

        if (didSetInitial) {
          usePlayerStore.setState({
            currentTrack: playable[0],
            queue: playable,
            originalQueue: playable,
            queueIndex: 0,
            currentTime: 0,
            duration: playable[0].duration || 30,
          });
        }

        // Pre-resolve the initial track so the UI starts ready with a full stream instead of 30s preview
        const onlyFull = state.waveSettings.onlyFullTracksInWave !== false;
        const allowYoutube = state.appSettings.enableYoutubeFallback !== false;
        const maxProbe = onlyFull ? Math.min(3, playable.length) : 1;

        for (let idx = 0; idx < maxProbe; idx += 1) {
          if (cancelled || signal.aborted || !isCurrentWaveRequest(requestId)) return;
          const candidate = playable[idx];
          const isAlreadyFull =
            candidate.resolvedSource &&
            candidate.resolvedSource !== 'none' &&
            candidate.resolvedSource !== 'preview';
          if (isAlreadyFull) break;

          const resolved = await resolvePlaybackApi({
            artist: candidate.artist,
            title: candidate.title,
            previewUrl:
              candidate.previewUrl ||
              (candidate.source === 'deezer' || candidate.source === 'itunes'
                ? candidate.audioUrl
                : ''),
            duration: candidate.duration,
            allowYoutube,
            youtubeVideoId: candidate.youtubeVideoId,
            preferredSource: 'auto',
          });

          if (cancelled || signal.aborted || !isCurrentWaveRequest(requestId)) return;
          if (!resolved || resolved.resolvedSource === 'none' || !resolved.audioUrl) {
            continue;
          }

          const patch = buildResolutionPatch(resolved, candidate);
          const latestStore = usePlayerStore.getState();
          latestStore.patchTrackResolution(candidate.id, patch);

          if (resolved.resolvedSource !== 'preview') {
            // If a later candidate resolved to a full track while user is still idle on track 0, promote it
            if (
              idx > 0 &&
              !latestStore.isPlaying &&
              latestStore.currentTrack?.id === playable[0].id
            ) {
              const updatedQueue = [...latestStore.queue];
              const targetIdx = updatedQueue.findIndex((t) => t.id === candidate.id);
              if (targetIdx > 0) {
                const [promoted] = updatedQueue.splice(targetIdx, 1);
                updatedQueue.unshift(promoted);
                usePlayerStore.setState({
                  currentTrack: promoted,
                  queue: updatedQueue,
                  originalQueue: updatedQueue,
                  queueIndex: 0,
                  currentTime: 0,
                  duration: promoted.duration || 30,
                });
              }
            }
            break;
          }
        }
      } catch {
        // Keep queue unchanged if network is temporarily unavailable
      } finally {
        if (!cancelled) {
          window.setTimeout(() => {
            if (cancelled) return;
            const latest = usePlayerStore.getState();
            void prewarmWheelWaves(WAVE_PRESETS, latest.waveSettings, () => cancelled);
          }, 900);
        }
      }
    };

    void loadInitialLiveCatalog();
    return () => {
      cancelled = true;
    };
  }, []);

  // Automatically replenish My Wave queue in the background before reaching the end
  useEffect(() => {
    if (activeSection !== 'wave') return;
    if (queueLength - 1 - queueIndex <= 3) {
      void replenishWaveQueueIfNeeded();
    }
  }, [activeSection, queueLength, queueIndex]);

  // Initialize Web Audio Engine once
  useEffect(() => {
    const skipFailedTrack = (
      store: ReturnType<typeof usePlayerStore.getState>,
      failedTrack: Track
    ) => {
      consecutiveFailuresRef.current += 1;
      const maxSkips = Math.max(1, Math.min(5, store.queue.length));
      if (store.queue.length > 1 && consecutiveFailuresRef.current < maxSkips) {
        store.showToast(
          `Не удалось загрузить аудиопоток для «${failedTrack.title}», переключаем дальше`
        );
        store.nextTrack({ manual: false });
        void replenishWaveQueueIfNeeded(true);
      } else {
        consecutiveFailuresRef.current = 0;
        store.setIsPlaying(false);
        store.showToast(`Не удалось загрузить аудиопоток для «${failedTrack.title}»`);
      }
    };

    const handleUnplayableTrack = (failedTrack: Track | null) => {
      if (!failedTrack) return;
      const store = usePlayerStore.getState();
      const attempt = retryMapRef.current.get(failedTrack.id) || 0;

      let excludedSet = failedSourcesMapRef.current.get(failedTrack.id);
      if (!excludedSet) {
        excludedSet = new Set<string>();
        failedSourcesMapRef.current.set(failedTrack.id, excludedSet);
      }
      if (failedTrack.resolvedSource && failedTrack.resolvedSource !== 'none' && failedTrack.resolvedSource !== 'preview') {
        excludedSet.add(failedTrack.resolvedSource);
        if (failedTrack.resolvedSource === 'youtube' || failedTrack.resolvedSource === 'cache') {
          excludedSet.add('youtube');
          excludedSet.add('youtube-proxy');
          excludedSet.add('innertube');
        }
      } else if (
        failedTrack.source === 'soundcloud' ||
        failedTrack.source === 'jiosaavn' ||
        failedTrack.source === 'audius' ||
        failedTrack.source === 'navidrome'
      ) {
        excludedSet.add(failedTrack.source);
      }

      // Retry alternative full-track backends (YouTube -> JioSaavn -> SoundCloud -> Audius) before touching preview
      if (failedTrack.resolvedSource !== 'preview' && attempt < 3) {
        const nextAttempt = attempt + 1;
        retryMapRef.current.set(failedTrack.id, nextAttempt);
        const excludeSources = Array.from(excludedSet);
        const allowYoutube =
          store.appSettings.enableYoutubeFallback !== false && !excludedSet.has('youtube');

        store.setResolvingTrack(true);
        void resolvePlaybackApi({
          artist: failedTrack.artist,
          title: failedTrack.title,
          previewUrl:
            failedTrack.previewUrl ||
            (failedTrack.source === 'deezer' || failedTrack.source === 'itunes'
              ? failedTrack.audioUrl
              : ''),
          duration: failedTrack.duration,
          allowYoutube,
          youtubeVideoId: failedTrack.youtubeVideoId,
          excludeSources,
          preferredSource: 'auto',
        })
          .then((resolved) => {
            const latestState = usePlayerStore.getState();
            if (
              !latestState.isPlaying ||
              latestState.currentTrack?.id !== failedTrack.id
            ) {
              return;
            }
            const skipPreviewInWave =
              latestState.activeSection === 'wave' &&
              latestState.waveSettings.onlyFullTracksInWave !== false;

            if (
              resolved &&
              resolved.resolvedSource !== 'none' &&
              resolved.audioUrl &&
              resolved.audioUrl !== failedTrack.audioUrl &&
              !(skipPreviewInWave && resolved.resolvedSource === 'preview')
            ) {
              const patch = buildResolutionPatch(resolved, failedTrack);
              latestState.patchTrackResolution(failedTrack.id, patch);
              void audioEngine.loadAndPlay({ ...failedTrack, ...patch }, true);
              return;
            }

            if (
              !skipPreviewInWave &&
              failedTrack.previewUrl &&
              failedTrack.previewUrl !== failedTrack.audioUrl &&
              !failedTrack.previewUrl.toLowerCase().includes('.m4v')
            ) {
              const fallbackPatch = {
                resolvedSource: 'preview' as const,
                audioUrl: failedTrack.previewUrl,
                duration: 30,
              };
              latestState.patchTrackResolution(failedTrack.id, fallbackPatch);
              void audioEngine.loadAndPlay({ ...failedTrack, ...fallbackPatch }, true);
              return;
            }

            skipFailedTrack(latestState, failedTrack);
          })
          .finally(() => {
            usePlayerStore.getState().setResolvingTrack(false);
          });
        return;
      }

      const skipPreviewInWave =
        store.activeSection === 'wave' &&
        store.waveSettings.onlyFullTracksInWave !== false;

      if (
        !skipPreviewInWave &&
        failedTrack.resolvedSource !== 'preview' &&
        failedTrack.previewUrl &&
        failedTrack.previewUrl !== failedTrack.audioUrl &&
        !failedTrack.previewUrl.toLowerCase().includes('.m4v')
      ) {
        const fallbackPatch = {
          resolvedSource: 'preview' as const,
          audioUrl: failedTrack.previewUrl,
          duration: 30,
        };
        store.patchTrackResolution(failedTrack.id, fallbackPatch);
        void audioEngine.loadAndPlay({ ...failedTrack, ...fallbackPatch }, true);
        return;
      }

      skipFailedTrack(store, failedTrack);
    };

    audioEngine.init({
      onTimeUpdate: (time, dur) => {
        if (time > 0.3) {
          consecutiveFailuresRef.current = 0;
          const st = usePlayerStore.getState();
          const cur = st.currentTrack;
          if (cur) {
            retryMapRef.current.delete(cur.id);
            failedSourcesMapRef.current.delete(cur.id);
          }
        }
        usePlayerStore.getState().setProgress(time, dur);
      },
      onEnded: () => {
        consecutiveFailuresRef.current = 0;
        const st = usePlayerStore.getState();
        if (st.activeSection === 'wave' && st.currentTrack && st.currentTrack.source !== 'seed') {
          st.submitRotorFeedback('trackFinished', st.currentTrack, st.duration || st.currentTime);
        }
        st.nextTrack({ manual: false });
      },
      onCrossfadeNext: () => {
        consecutiveFailuresRef.current = 0;
        const st = usePlayerStore.getState();
        if (st.activeSection === 'wave' && st.currentTrack && st.currentTrack.source !== 'seed') {
          st.submitRotorFeedback('trackFinished', st.currentTrack, st.currentTime || st.duration);
        }
        st.nextTrack({ manual: false });
      },
      onNext: () => {
        usePlayerStore.getState().nextTrack({ manual: true });
        void replenishWaveQueueIfNeeded();
      },
      onPrev: () => {
        usePlayerStore.getState().prevTrack();
      },
      onTogglePlay: (playing) => {
        usePlayerStore.getState().setIsPlaying(playing);
      },
      onStreamError: handleUnplayableTrack,
    });
  }, []);

  // Sync currentTrack + unified full-track resolution + background resolution prefetch of next 3 tracks
  useEffect(() => {
    if (!currentTrack) return;
    if (!isPlaying) {
      audioEngine.pause();
      return;
    }

    let cancelled = false;

    const triggerNextPrefetch = () => {
      const state = usePlayerStore.getState();
      if (state.queue.length <= 1) return;

      const allowYt = state.appSettings.enableYoutubeFallback !== false;

      const prefetchOffset = async (offset: number) => {
        const latestState = usePlayerStore.getState();
        if (latestState.queue.length <= 1) return;
        let idx = latestState.queueIndex + offset;
        if (idx >= latestState.queue.length) {
          if (latestState.repeatMode === 'all' || latestState.activeSection === 'wave') {
            idx = idx % latestState.queue.length;
          } else {
            return;
          }
        }
        const next = latestState.queue[idx];
        if (
          !next ||
          next.id === currentTrack.id ||
          next.isPodcastEpisode ||
          next.source === 'local' ||
          next.source === 'navidrome' ||
          next.audioUrl.startsWith('blob:')
        ) {
          return;
        }

        const previewUrl =
          next.previewUrl ||
          (next.source === 'deezer' || next.source === 'itunes' ? next.audioUrl : '');

        if (!next.resolvedSource && !prefetchedIdsRef.current.has(next.id)) {
          prefetchedIdsRef.current.add(next.id);
          const res = await resolvePlaybackApi({
            artist: next.artist,
            title: next.title,
            previewUrl,
            duration: next.duration,
            allowYoutube: allowYt,
            youtubeVideoId: next.youtubeVideoId,
            preferredSource: 'auto',
          });
          if (res && res.resolvedSource !== 'none' && res.audioUrl) {
            usePlayerStore
              .getState()
              .patchTrackResolution(next.id, buildResolutionPatch(res, next));
          }
        }

        if (offset <= 2 && !warmedHeadIdsRef.current.has(next.id)) {
          warmedHeadIdsRef.current.add(next.id);
          void prefetchHeadApi({
            artist: next.artist,
            title: next.title,
            previewUrl,
            duration: next.duration,
            allowYoutube: allowYt,
            youtubeVideoId: next.youtubeVideoId,
          });
        }
      };

      void (async () => {
        await Promise.all([prefetchOffset(1), prefetchOffset(2)]);
        await prefetchOffset(3);
      })();
    };

    const currentSwitchNonce = usePlayerStore.getState().manualSwitchNonce;
    const isManualCut = currentSwitchNonce !== lastManualSwitchNonceRef.current;
    lastManualSwitchNonceRef.current = currentSwitchNonce;

    const alreadyResolved =
      (Boolean(currentTrack.resolvedSource) &&
        currentTrack.resolvedSource !== 'none' &&
        Boolean(currentTrack.audioUrl)) ||
      Boolean(currentTrack.isPodcastEpisode) ||
      currentTrack.source === 'local' ||
      currentTrack.source === 'navidrome' ||
      currentTrack.audioUrl.startsWith('blob:') ||
      currentTrack.audioUrl.startsWith('/api/audio/') ||
      currentTrack.audioUrl.startsWith('/api/local-library/') ||
      currentTrack.audioUrl.startsWith('/api/navidrome/');

    if (alreadyResolved) {
      const st = usePlayerStore.getState();
      if (currentTrack.resolvedSource !== 'preview') {
        consecutivePreviewSkipsRef.current = 0;
      }
      st.setResolvingTrack(false);
      if (st.activeSection === 'wave' && currentTrack.source !== 'seed') {
        st.submitRotorFeedback('trackStarted', currentTrack, 0);
      }
      void audioEngine.loadAndPlay(currentTrack, true, 0, { immediateCut: isManualCut });
      void recordHistory(currentTrack);
      triggerNextPrefetch();
      return;
    }

    const allowYoutube = usePlayerStore.getState().appSettings.enableYoutubeFallback !== false;
    usePlayerStore.getState().setResolvingTrack(true);
    audioEngine.pause();

    void (async () => {
      try {
        const resolved = await resolvePlaybackApi({
          artist: currentTrack.artist,
          title: currentTrack.title,
          previewUrl:
            currentTrack.previewUrl ||
            (currentTrack.source === 'deezer' || currentTrack.source === 'itunes'
              ? currentTrack.audioUrl
              : ''),
          duration: currentTrack.duration,
          allowYoutube,
          youtubeVideoId: currentTrack.youtubeVideoId,
          preferredSource: 'auto',
        });

        if (cancelled) return;
        const latestState = usePlayerStore.getState();
        const latest = latestState.currentTrack;
        if (!latest || latest.id !== currentTrack.id || !latestState.isPlaying) {
          return;
        }

        const onlyFullInWave =
          latestState.activeSection === 'wave' &&
          latestState.waveSettings.onlyFullTracksInWave !== false;

        if (resolved && resolved.resolvedSource !== 'none' && resolved.audioUrl) {
          const patch = buildResolutionPatch(resolved, latest);
          latestState.patchTrackResolution(latest.id, patch);

          if (resolved.resolvedSource === 'preview' && onlyFullInWave) {
            if (
              latestState.queue.length > 1 &&
              consecutivePreviewSkipsRef.current < Math.min(5, latestState.queue.length - 1)
            ) {
              consecutivePreviewSkipsRef.current += 1;
              latestState.nextTrack({ manual: false });
              void replenishWaveQueueIfNeeded(true);
              return;
            }
            consecutivePreviewSkipsRef.current = 0;
          } else {
            consecutivePreviewSkipsRef.current = 0;
          }

          const updatedTrack = { ...latest, ...patch };
          if (latestState.activeSection === 'wave') {
            latestState.submitRotorFeedback('trackStarted', updatedTrack, 0);
          }
          await audioEngine.loadAndPlay(updatedTrack, true, 0, { immediateCut: isManualCut });
          void recordHistory(updatedTrack);
        } else if (
          latest.audioUrl &&
          !(
            onlyFullInWave &&
            (latest.source === 'deezer' || latest.source === 'itunes' || latest.duration <= 45)
          )
        ) {
          if (latestState.activeSection === 'wave') {
            latestState.submitRotorFeedback('trackStarted', latest, 0);
          }
          await audioEngine.loadAndPlay(latest, true, 0, { immediateCut: isManualCut });
          void recordHistory(latest);
        } else if (
          onlyFullInWave &&
          latestState.queue.length > 1 &&
          consecutivePreviewSkipsRef.current < Math.min(5, latestState.queue.length - 1)
        ) {
          consecutivePreviewSkipsRef.current += 1;
          latestState.nextTrack({ manual: false });
          void replenishWaveQueueIfNeeded(true);
          return;
        } else if (latest.audioUrl) {
          consecutivePreviewSkipsRef.current = 0;
          await audioEngine.loadAndPlay(latest, true, 0, { immediateCut: isManualCut });
          void recordHistory(latest);
        } else {
          const store = usePlayerStore.getState();
          consecutiveFailuresRef.current += 1;
          const maxSkips = Math.max(1, Math.min(5, store.queue.length));
          if (store.queue.length > 1 && consecutiveFailuresRef.current < maxSkips) {
            store.showToast(
              `Не удалось загрузить аудиопоток для «${latest.title}», переключаем дальше`
            );
            store.nextTrack({ manual: false });
          } else {
            consecutiveFailuresRef.current = 0;
            store.setIsPlaying(false);
            store.showToast(`Не удалось загрузить аудиопоток для «${latest.title}»`);
          }
        }

        triggerNextPrefetch();
      } finally {
        if (!cancelled) {
          usePlayerStore.getState().setResolvingTrack(false);
        }
      }
    })();

    return () => {
      cancelled = true;
      usePlayerStore.getState().setResolvingTrack(false);
    };
  }, [currentTrack?.id, isPlaying]);

  // Sync volume
  useEffect(() => {
    audioEngine.setVolume(volume, isMuted);
  }, [volume, isMuted]);

  // Sync playback rate
  useEffect(() => {
    audioEngine.setPlaybackRate(playbackRate);
  }, [playbackRate]);

  // Sync 10-band EQ & compressor
  useEffect(() => {
    audioEngine.applyEqualizer(eqSettings);
  }, [eqSettings]);

  // Auto-save podcast listening progress every 4 seconds
  useEffect(() => {
    if (!currentTrack?.isPodcastEpisode || !isPlaying) return;
    const timer = window.setInterval(() => {
      const state = usePlayerStore.getState();
      if (state.currentTrack?.isPodcastEpisode && state.currentTime > 2) {
        void savePodcastPosition({
          episodeId: state.currentTrack.id,
          showId: state.currentTrack.podcastTitle || 'podcast',
          showTitle: state.currentTrack.podcastTitle || state.currentTrack.artist,
          episodeTitle: state.currentTrack.title,
          coverUrl: state.currentTrack.coverUrl,
          audioUrl: state.currentTrack.audioUrl,
          position: state.currentTime,
          duration: state.duration,
          updatedAt: Date.now(),
          completed: state.duration > 0 && state.currentTime >= state.duration - 10,
        });
      }
    }, 4000);
    return () => window.clearInterval(timer);
  }, [currentTrack?.id, isPlaying, savePodcastPosition]);

  // Sleep timer watcher
  useEffect(() => {
    if (!sleepTimerEndsAt) return;
    const timer = window.setInterval(() => {
      if (Date.now() >= sleepTimerEndsAt) {
        usePlayerStore.getState().setIsPlaying(false);
        usePlayerStore.getState().setSleepTimer('off');
        usePlayerStore.getState().showToast('Таймер сна остановил воспроизведение');
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [sleepTimerEndsAt]);

  // Global keyboard shortcuts (Space, ArrowLeft/Right, Shift+N/P, M, L, /, F)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (isTyping) return;

      const store = usePlayerStore.getState();

      if (e.code === 'Space') {
        e.preventDefault();
        store.togglePlay();
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        audioEngine.seek(Math.max(0, store.currentTime - 5));
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        audioEngine.seek(store.currentTime + 5);
      } else if (e.shiftKey && e.code === 'KeyN') {
        e.preventDefault();
        store.nextTrack({ manual: true });
        void replenishWaveQueueIfNeeded();
      } else if (e.shiftKey && e.code === 'KeyP') {
        e.preventDefault();
        store.prevTrack();
      } else if (e.code === 'KeyM') {
        e.preventDefault();
        store.toggleMute();
      } else if (e.code === 'KeyL' && store.currentTrack) {
        e.preventDefault();
        const likedTarget = store.currentTrack;
        const playedAtLike = store.currentTime;
        void useLibraryStore.getState().toggleLike(likedTarget).then((res) => {
          if (res) {
            store.submitRotorFeedback('like', likedTarget, playedAtLike);
          }
          store.showToast(res ? 'Добавлено в «Мне нравится»' : 'Удалено из «Мне нравится»');
        });
      } else if (e.key === '/') {
        e.preventDefault();
        store.setActiveSection('search');
        window.setTimeout(() => {
          window.dispatchEvent(new CustomEvent('ym-focus-search'));
        }, 60);
      } else if (e.code === 'KeyF') {
        e.preventDefault();
        store.setFullscreen(!store.isFullscreen);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div className="h-screen h-[100dvh] w-full bg-black text-white flex flex-col md:flex-row overflow-hidden">
      <Sidebar />

      <main
        ref={mainRef}
        className="flex-1 min-h-0 md:h-full overflow-y-auto overflow-x-hidden overscroll-y-contain relative bg-black"
      >
        {activeSection === 'wave' && <MyWaveView />}
        {activeSection === 'search' && <SearchView />}
        {activeSection === 'trends' && <TrendsView />}
        {activeSection === 'concerts' && <ConcertsView />}
        {activeSection === 'podcasts' && <PodcastsView />}
        {activeSection === 'collection' && <CollectionView />}
      </main>

      {/* Persistent bottom mini-player shown on all sections except Моя волна */}
      {activeSection !== 'wave' && <MiniPlayer />}

      <QueueDrawer />
      <EqualizerModal />
      <FullscreenPlayer />
      <SettingsModal />
      <TrackContextMenu />
      <SourceSelectorModal />

      {/* Toast feedback */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-5 right-5 z-[60] px-4 py-2.5 rounded-xl bg-[#1e1e24]/95 border border-white/15 text-xs font-semibold text-white shadow-2xl backdrop-blur-xl"
        >
          {toastMessage}
        </div>
      )}
    </div>
  );
}
