import React, { useEffect, useRef } from 'react';
import { GripHorizontal } from 'lucide-react';
import { audioEngine } from './audio/AudioEngine';
import { isElectronDesktop } from './utils/desktopWindow';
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
  replenishWaveQueueIfNeeded,
} from './utils/waveLoader';
import { isResolvableWaveTrack, normalizeTrackKey } from './utils/playbackMath';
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
    hifiId: resolved.hifiId,
    yandexId: resolved.yandexId,
    localServerId: resolved.localServerId,
    navidromeId: resolved.navidromeId,
    cacheTrackKey: resolved.cacheTrackKey,
    bitrateKbps: resolved.bitrateKbps,
    codec: resolved.codec,
    resolvedLatencyMs: resolved.resolvedLatencyMs,
    providerDiagnostics: resolved.providerDiagnostics,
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
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const volume = usePlayerStore((s) => s.volume);
  const isMuted = usePlayerStore((s) => s.isMuted);
  const playbackRate = usePlayerStore((s) => s.playbackRate);
  const eqSettings = usePlayerStore((s) => s.eqSettings);
  const sleepTimerEndsAt = usePlayerStore((s) => s.sleepTimerEndsAt);
  const toastMessage = usePlayerStore((s) => s.toastMessage);
  const brandTitle = usePlayerStore((s) => s.appSettings.brandTitle);
  const isDesktopApp = isElectronDesktop();

  const hydrate = useLibraryStore((s) => s.hydrate);
  const recordHistory = useLibraryStore((s) => s.recordHistory);
  const savePodcastPosition = useLibraryStore((s) => s.savePodcastPosition);

  const prefetchedIdsRef = useRef<Set<string>>(new Set());
  const warmedHeadIdsRef = useRef<Set<string>>(new Set());
  const consecutiveFailuresRef = useRef<number>(0);
  const consecutivePreviewSkipsRef = useRef<number>(0);
  const retryMapRef = useRef<Map<string, number>>(new Map());
  const failedSourcesMapRef = useRef<Map<string, Set<string>>>(new Map());
  const queueLength = usePlayerStore((s) => s.queue.length);
  const queueIndex = usePlayerStore((s) => s.queueIndex);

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
        const enablePreviewFallback = state.appSettings.enablePreviewFallback !== false;
        const preferredQuality =
          state.appSettings.preferHighQualityStream !== false ? 'lossless' : 'high';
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
            isrc: candidate.isrc,
            yandexId: candidate.yandexId,
            enablePreviewFallback,
            preferredQuality,
            preferredSource: 'auto',
            signal,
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
      const maxSkips = Math.max(1, Math.min(3, store.queue.length));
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
        failedTrack.source === 'navidrome' ||
        failedTrack.source === 'hifi' ||
        failedTrack.source === 'yandex'
      ) {
        excludedSet.add(failedTrack.source);
      }

      // Retry alternative full-track backends (HiFi -> Yandex -> YouTube -> SoundCloud -> JioSaavn -> Audius) before preview
      if (failedTrack.resolvedSource !== 'preview' && attempt < 4) {
        const nextAttempt = attempt + 1;
        retryMapRef.current.set(failedTrack.id, nextAttempt);
        const excludeSources = Array.from(excludedSet);
        const allowYoutube =
          store.appSettings.enableYoutubeFallback !== false && !excludedSet.has('youtube');
        const allowPreviewConfig = store.appSettings.enablePreviewFallback !== false;
        const preferredQuality =
          store.appSettings.preferHighQualityStream !== false ? 'lossless' : 'high';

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
          isrc: failedTrack.isrc,
          yandexId: failedTrack.yandexId,
          enablePreviewFallback: allowPreviewConfig,
          preferredQuality,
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
            const allowPreviewFallback =
              latestState.appSettings.enablePreviewFallback !== false && !skipPreviewInWave;

            if (
              resolved &&
              resolved.resolvedSource !== 'none' &&
              resolved.audioUrl &&
              resolved.audioUrl !== failedTrack.audioUrl &&
              !(resolved.resolvedSource === 'preview' && !allowPreviewFallback)
            ) {
              const patch = buildResolutionPatch(resolved, failedTrack);
              latestState.patchTrackResolution(failedTrack.id, patch);
              void audioEngine.loadAndPlay({ ...failedTrack, ...patch }, true);
              return;
            }

            if (
              allowPreviewFallback &&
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
      const allowPreviewFallback =
        store.appSettings.enablePreviewFallback !== false && !skipPreviewInWave;

      if (
        allowPreviewFallback &&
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
    let prefetchTimer: number | null = null;
    const resolveController = new AbortController();

    const runNextPrefetch = () => {
      const state = usePlayerStore.getState();
      if (state.queue.length <= 1 || cancelled) return;

      const allowYt = state.appSettings.enableYoutubeFallback !== false;
      const allowPreviewConfig = state.appSettings.enablePreviewFallback !== false;
      const preferredQuality =
        state.appSettings.preferHighQualityStream !== false ? 'lossless' : 'high';
      const offsets = [1, 2];

      const keepKeySet = new Set<string>();
      const curKey = normalizeTrackKey(currentTrack.artist, currentTrack.title);
      if (curKey) keepKeySet.add(curKey);
      for (const offset of offsets) {
        let idx = state.queueIndex + offset;
        if (idx >= state.queue.length) {
          if (state.repeatMode === 'all' || state.activeSection === 'wave') {
            idx = idx % state.queue.length;
          } else {
            continue;
          }
        }
        const cand = state.queue[idx];
        if (cand) {
          const k = normalizeTrackKey(cand.artist, cand.title);
          if (k) keepKeySet.add(k);
        }
      }
      const keepTrackKeys = Array.from(keepKeySet);

      void (async () => {
        for (const offset of offsets) {
          if (cancelled) break;
          const latestState = usePlayerStore.getState();
          if (latestState.queue.length <= 1) break;
          let idx = latestState.queueIndex + offset;
          if (idx >= latestState.queue.length) {
            if (latestState.repeatMode === 'all' || latestState.activeSection === 'wave') {
              idx = idx % latestState.queue.length;
            } else {
              continue;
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
            continue;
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
              isrc: next.isrc,
              yandexId: next.yandexId,
              enablePreviewFallback: allowPreviewConfig,
              preferredQuality,
              preferredSource: 'auto',
            });
            if (cancelled) break;
            if (res && res.resolvedSource !== 'none' && res.audioUrl) {
              usePlayerStore
                .getState()
                .patchTrackResolution(next.id, buildResolutionPatch(res, next));
            }
          }

          if (!cancelled && !warmedHeadIdsRef.current.has(next.id)) {
            warmedHeadIdsRef.current.add(next.id);
            void prefetchHeadApi({
              artist: next.artist,
              title: next.title,
              previewUrl,
              duration: next.duration,
              allowYoutube: allowYt,
              youtubeVideoId: next.youtubeVideoId,
              isrc: next.isrc,
              keepTrackKeys,
            });
          }
        }
      })();
    };

    const scheduleNextPrefetch = () => {
      if (prefetchTimer !== null) {
        window.clearTimeout(prefetchTimer);
      }
      prefetchTimer = window.setTimeout(() => {
        prefetchTimer = null;
        if (!cancelled) {
          runNextPrefetch();
        }
      }, 350);
    };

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
      void audioEngine.loadAndPlay(currentTrack, true);
      void recordHistory(currentTrack);
      scheduleNextPrefetch();
      return () => {
        cancelled = true;
        if (prefetchTimer !== null) window.clearTimeout(prefetchTimer);
      };
    }

    const stInitial = usePlayerStore.getState();
    const allowYoutube = stInitial.appSettings.enableYoutubeFallback !== false;
    const enablePreviewFallback = stInitial.appSettings.enablePreviewFallback !== false;
    const preferredQuality =
      stInitial.appSettings.preferHighQualityStream !== false ? 'lossless' : 'high';
    stInitial.setResolvingTrack(true);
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
          isrc: currentTrack.isrc,
          yandexId: currentTrack.yandexId,
          enablePreviewFallback,
          preferredQuality,
          preferredSource: 'auto',
          signal: resolveController.signal,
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
        const allowPreviewForTrack =
          latestState.appSettings.enablePreviewFallback !== false && !onlyFullInWave;

        if (
          resolved &&
          resolved.resolvedSource !== 'none' &&
          resolved.audioUrl &&
          !(resolved.resolvedSource === 'preview' && !latestState.appSettings.enablePreviewFallback)
        ) {
          const patch = buildResolutionPatch(resolved, latest);
          latestState.patchTrackResolution(latest.id, patch);

          if (resolved.resolvedSource === 'preview' && onlyFullInWave) {
            if (
              latestState.queue.length > 1 &&
              consecutivePreviewSkipsRef.current < Math.min(2, latestState.queue.length - 1)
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
          await audioEngine.loadAndPlay(updatedTrack, true);
          void recordHistory(updatedTrack);
        } else if (
          latest.audioUrl &&
          !(
            !allowPreviewForTrack &&
            (latest.source === 'deezer' || latest.source === 'itunes' || latest.duration <= 45)
          )
        ) {
          if (latestState.activeSection === 'wave') {
            latestState.submitRotorFeedback('trackStarted', latest, 0);
          }
          await audioEngine.loadAndPlay(latest, true);
          void recordHistory(latest);
        } else if (
          onlyFullInWave &&
          latestState.queue.length > 1 &&
          consecutivePreviewSkipsRef.current < Math.min(2, latestState.queue.length - 1)
        ) {
          consecutivePreviewSkipsRef.current += 1;
          latestState.nextTrack({ manual: false });
          void replenishWaveQueueIfNeeded(true);
          return;
        } else if ((allowPreviewForTrack || enablePreviewFallback) && latest.audioUrl) {
          consecutivePreviewSkipsRef.current = 0;
          await audioEngine.loadAndPlay(latest, true);
          void recordHistory(latest);
        } else {
          if (resolved?.providerDiagnostics) {
            latestState.patchTrackResolution(latest.id, {
              providerDiagnostics: resolved.providerDiagnostics,
              fallbackReason: resolved.fallbackReason || resolved.error,
            });
          }
          const store = usePlayerStore.getState();
          consecutiveFailuresRef.current += 1;
          const maxSkips = Math.max(1, Math.min(3, store.queue.length));
          if (store.queue.length > 1 && consecutiveFailuresRef.current < maxSkips) {
            store.showToast(
              `Не удалось загрузить аудиопоток для «${latest.title}», переключаем дальше`
            );
            store.nextTrack({ manual: false });
          } else {
            consecutiveFailuresRef.current = 0;
            store.setIsPlaying(false);
            store.showToast(
              !enablePreviewFallback
                ? `Полный трек для «${latest.title}» не найден (30с превью отключено)`
                : `Не удалось загрузить аудиопоток для «${latest.title}»`
            );
          }
        }

        scheduleNextPrefetch();
      } finally {
        if (!cancelled) {
          usePlayerStore.getState().setResolvingTrack(false);
        }
      }
    })();

    return () => {
      cancelled = true;
      resolveController.abort();
      if (prefetchTimer !== null) window.clearTimeout(prefetchTimer);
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
    <div className="h-screen w-screen bg-black text-white flex flex-col overflow-hidden">
      {isDesktopApp && (
        <header
          data-testid="desktop-titlebar"
          aria-label="Заголовок окна для перемещения"
          className="app-drag-region h-9 w-full shrink-0 bg-black border-b border-white/[0.06] flex items-center justify-between pl-4 pr-[148px] select-none z-[55]"
        >
          <div className="flex items-center gap-2 min-w-0 text-[11px] font-semibold text-zinc-400">
            <GripHorizontal className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
            <span className="truncate">{brandTitle || 'Sutemi Музыка'}</span>
          </div>
          {currentTrack && currentTrack.source !== 'seed' && (
            <span className="hidden sm:block text-[11px] text-zinc-500 truncate max-w-[45%]">
              {currentTrack.artist} — {currentTrack.title}
            </span>
          )}
        </header>
      )}

      <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden relative">
        <Sidebar />

        <main className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden relative bg-black">
          {activeSection === 'wave' && <MyWaveView />}
          {activeSection === 'search' && <SearchView />}
          {activeSection === 'trends' && <TrendsView />}
          {activeSection === 'concerts' && <ConcertsView />}
          {activeSection === 'podcasts' && <PodcastsView />}
          {activeSection === 'collection' && <CollectionView />}
        </main>
      </div>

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
          className={`fixed ${isDesktopApp ? 'top-12' : 'top-5'} right-5 z-[60] px-4 py-2.5 rounded-xl bg-[#1e1e24]/95 border border-white/15 text-xs font-semibold text-white shadow-2xl backdrop-blur-xl`}
        >
          {toastMessage}
        </div>
      )}
    </div>
  );
}
