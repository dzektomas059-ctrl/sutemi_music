import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Heart,
  MoreHorizontal,
  Volume2,
  VolumeX,
  Info,
  ArrowUpRight,
} from 'lucide-react';
import { CURATED_PLAYLISTS, SEED_TRACKS, WAVE_PRESETS } from '../data/seedCatalog';
import { usePlayerStore } from '../store/usePlayerStore';
import { useLibraryStore } from '../store/useLibraryStore';
import { fetchArtistApi, fetchArtistBioApi, fetchWaveTracksApi } from '../api/musicClient';
import { audioEngine } from '../audio/AudioEngine';
import { describeWaveSettings, formatDuration } from '../utils/formatters';
import {
  cleanSoundCloudArtist,
  computePointerSeekTarget,
  filterWaveBatch,
} from '../utils/playbackMath';
import {
  beginWaveRequest,
  buildWaveExcludeKeys,
  fetchFilteredWaveBatch,
  isCurrentWaveRequest,
  prefetchWavePreset,
  replenishWaveQueueIfNeeded,
} from '../utils/waveLoader';
import { extractPaletteFromTrack } from '../utils/coverArt';
import { shouldUseLightHeroText } from '../utils/coverColor';
import { resolveWavePresetForShake } from '../utils/wheelMath';
import type { WavePreset } from '../types/music';
import { VibeWidgetAnimation } from './VibeWidgetAnimation';
import { WheelDesktop } from './WheelDesktop';
import { MediaArtwork } from './MediaArtwork';
import {
  BackToUsualArrowIcon,
  ShakeWaveArrowIcon,
  WaveBlobIcon,
  WaveSettingsSparkIcon,
} from './Icons';
import { WaveSettingsPopover } from './WaveSettingsPopover';
import { WaveForTwoModal } from './WaveForTwoModal';
import { ArtistBioDrawer } from './ArtistBioDrawer';

export function MyWaveView() {
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const currentTime = usePlayerStore((s) => s.currentTime);
  const duration = usePlayerStore((s) => s.duration);
  const volume = usePlayerStore((s) => s.volume);
  const isMuted = usePlayerStore((s) => s.isMuted);
  const activeWave = usePlayerStore((s) => s.activeWave);
  const waveSettings = usePlayerStore((s) => s.waveSettings);
  const auraIntensity = usePlayerStore((s) => s.appSettings.auraIntensity);
  const isWaveLoading = usePlayerStore((s) => s.isWaveLoading);
  const isResolvingTrack = usePlayerStore((s) => s.isResolvingTrack);

  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const nextTrack = usePlayerStore((s) => s.nextTrack);
  const prevTrack = usePlayerStore((s) => s.prevTrack);
  const setVolume = usePlayerStore((s) => s.setVolume);
  const setActiveWave = usePlayerStore((s) => s.setActiveWave);
  const triggerWaveShake = usePlayerStore((s) => s.triggerWaveShake);
  const setWaveLoading = usePlayerStore((s) => s.setWaveLoading);
  const setQueueAndPlay = usePlayerStore((s) => s.setQueueAndPlay);
  const setFullscreen = usePlayerStore((s) => s.setFullscreen);
  const setWaveSettingsOpen = usePlayerStore((s) => s.setWaveSettingsOpen);
  const setWaveForTwoOpen = usePlayerStore((s) => s.setWaveForTwoOpen);
  const setWaveForTwo = usePlayerStore((s) => s.setWaveForTwo);
  const setArtistPanelOpen = usePlayerStore((s) => s.setArtistPanelOpen);
  const setContextMenuTrack = usePlayerStore((s) => s.setContextMenuTrack);
  const openPlaylist = usePlayerStore((s) => s.openPlaylist);
  const setActiveSection = usePlayerStore((s) => s.setActiveSection);
  const showToast = usePlayerStore((s) => s.showToast);
  const waveReturnRequestNonce = usePlayerStore((s) => s.waveReturnRequestNonce);
  const submitRotorFeedback = usePlayerStore((s) => s.submitRotorFeedback);

  const likedTracks = useLibraryStore((s) => s.likedTracks);
  const dislikedIds = useLibraryStore((s) => s.dislikedIds);
  const toggleLike = useLibraryStore((s) => s.toggleLike);

  const [showVolumeSlider, setShowVolumeSlider] = useState(false);
  const [shaking, setShaking] = useState(false);
  const [liveArtistLine, setLiveArtistLine] = useState<string>('');
  const [hoverTime, setHoverTime] = useState<{ pct: number; seconds: number } | null>(null);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [scrubSeconds, setScrubSeconds] = useState<number | null>(null);

  const [artistAvatarsByKey, setArtistAvatarsByKey] = useState<Record<string, string>>({});

  const volumeAnchorRef = useRef<HTMLDivElement>(null);
  const volumeTrackRef = useRef<HTMLDivElement>(null);
  const seekCapsuleRef = useRef<HTMLDivElement>(null);
  const isDraggingVolumeRef = useRef(false);
  const isDraggingSeekRef = useRef(false);
  const fetchedAvatarKeysRef = useRef<Set<string>>(new Set());

  // Close vertical volume capsule on outside click
  useEffect(() => {
    if (!showVolumeSlider) return;
    const onPointerDown = (e: PointerEvent) => {
      if (volumeAnchorRef.current && !volumeAnchorRef.current.contains(e.target as Node)) {
        setShowVolumeSlider(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [showVolumeSlider]);

  // Dynamically include user's liked artists in the wave wheel and enrich artist wave portraits
  const dynamicWaveList = useMemo(() => {
    const base = WAVE_PRESETS.map((w) => {
      if (w.iconType !== 'artist' || !w.artistName) return w;
      const key = cleanSoundCloudArtist(w.artistName).toLowerCase() || w.artistName.toLowerCase();
      const realAvatar = artistAvatarsByKey[key];
      return realAvatar ? { ...w, avatarUrl: realAvatar } : w;
    });
    const existingArtists = new Set(
      base.map((w) => cleanSoundCloudArtist(w.artistName || '').toLowerCase()).filter(Boolean)
    );
    const likedArtistWaves: WavePreset[] = [];
    for (const t of likedTracks) {
      const primaryArtist = cleanSoundCloudArtist(t.artist) || t.artist;
      const lowerKey = primaryArtist.toLowerCase();
      if (
        !primaryArtist ||
        primaryArtist.length < 2 ||
        lowerKey === 'unknown' ||
        lowerKey === 'various artists' ||
        existingArtists.has(lowerKey)
      ) {
        continue;
      }
      existingArtists.add(lowerKey);
      const fetchedAvatar = artistAvatarsByKey[lowerKey];
      const cleanTrackCover =
        t.coverUrl && !t.coverUrl.startsWith('data:image/svg') ? t.coverUrl : '';
      likedArtistWaves.push({
        id: `wave-liked-${primaryArtist}`,
        title: `В стиле артиста ${primaryArtist}`,
        iconType: 'artist',
        artistId: t.artistId,
        artistName: primaryArtist,
        seedTrackTitle: t.title,
        searchQuery: primaryArtist,
        colors: extractPaletteFromTrack(t.title, primaryArtist, t.palette),
        avatarUrl: fetchedAvatar || cleanTrackCover || t.coverUrl,
      });
      if (likedArtistWaves.length >= 3) break;
    }
    const shakeInsertIdx = base.findIndex((w) => w.id === 'wave-indie') + 1;
    base.splice(shakeInsertIdx, 0, ...likedArtistWaves);
    return base.filter((w) => w.id !== 'my-wave');
  }, [likedTracks, artistAvatarsByKey]);

  useEffect(() => {
    let cancelled = false;
    const candidates = dynamicWaveList.filter(
      (w) =>
        w.iconType === 'artist' &&
        w.artistName &&
        (!w.avatarUrl ||
          w.avatarUrl.startsWith('data:image/svg') ||
          w.avatarUrl.includes('googleusercontent.com') ||
          w.avatarUrl.includes('ggpht.com'))
    );
    if (candidates.length === 0) return;

    for (const preset of candidates) {
      const name = preset.artistName || '';
      const key = cleanSoundCloudArtist(name).toLowerCase() || name.toLowerCase();
      if (!key || fetchedAvatarKeysRef.current.has(key)) continue;
      fetchedAvatarKeysRef.current.add(key);

      void fetchArtistApi(preset.artistId, name).then((artist) => {
        if (cancelled) return;
        const pic = artist?.pictureUrl || artist?.topTracks?.[0]?.coverUrl || '';
        if (pic && !pic.startsWith('data:image/svg')) {
          setArtistAvatarsByKey((prev) => (prev[key] === pic ? prev : { ...prev, [key]: pic }));
        }
      });
    }

    return () => {
      cancelled = true;
    };
  }, [dynamicWaveList]);

  // Silently warm top visible genre presets after initial render so clicks like "Йо, рэп" are instant
  useEffect(() => {
    let cancelled = false;
    const coreIds = ['wave-rap', 'wave-rock', 'wave-indie', 'wave-blues'];
    const timers: number[] = [];

    coreIds.forEach((id, idx) => {
      const preset = WAVE_PRESETS.find((w) => w.id === id);
      if (!preset) return;
      const timer = window.setTimeout(() => {
        if (!cancelled) {
          void prefetchWavePreset(preset);
        }
      }, 1500 + idx * 550);
      timers.push(timer);
    });

    return () => {
      cancelled = true;
      timers.forEach((t) => window.clearTimeout(t));
    };
  }, []);

  const activeTrack = currentTrack || SEED_TRACKS[0];

  // Fetch a concise live Wikipedia summary phrase for the active artist
  useEffect(() => {
    let cancelled = false;
    setLiveArtistLine('');
    if (!activeTrack?.artist || activeTrack.isPodcastEpisode) return;

    const mainArtist = activeTrack.artist.split(',')[0].trim();
    fetchArtistBioApi(mainArtist).then((bio) => {
      if (cancelled || !bio?.summary) return;
      const firstSentence = bio.summary.split(/(?<=[.!?])\s+/)[0]?.trim() || '';
      if (firstSentence.length > 18) {
        setLiveArtistLine(firstSentence);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [activeTrack.id, activeTrack.artist, activeTrack.isPodcastEpisode]);

  const loadWaveTracks = async (wave: WavePreset, isShake = false) => {
    const { requestId, signal } = beginWaveRequest();
    setWaveLoading(true);
    const currentQueue = usePlayerStore.getState().queue;
    try {
      const tracks = await fetchFilteredWaveBatch({
        wave,
        waveSettings: usePlayerStore.getState().waveSettings,
        waveForTwo: usePlayerStore.getState().waveForTwo,
        mode: isShake ? 'shake' : 'mix',
        extraExcludeTracks: isShake ? currentQueue : [],
        signal,
      });
      if (!isCurrentWaveRequest(requestId) || signal.aborted || tracks.length === 0) {
        return;
      }
      setQueueAndPlay(tracks, 0);
    } finally {
      if (isCurrentWaveRequest(requestId)) {
        setWaveLoading(false);
      }
    }
  };

  const prevReturnNonceRef = useRef(waveReturnRequestNonce);
  useEffect(() => {
    if (prevReturnNonceRef.current !== waveReturnRequestNonce) {
      prevReturnNonceRef.current = waveReturnRequestNonce;
      setActiveWave(WAVE_PRESETS[0]);
      showToast('Возвращаемся в Мою волну');
      void loadWaveTracks(WAVE_PRESETS[0], false);
    }
  }, [waveReturnRequestNonce]);

  const handleSelectWave = async (wave: WavePreset) => {
    if (wave.isSpecial) {
      setActiveSection('trends');
      openPlaylist(CURATED_PLAYLISTS[2]);
      return;
    }
    if (wave.isDuo) {
      setWaveForTwoOpen(true);
      return;
    }
    setActiveWave(wave);
    showToast(`Запускаем волну «${wave.title}»`);
    await loadWaveTracks(wave, false);
  };

  const handleShakeWave = async () => {
    const myWave = resolveWavePresetForShake(WAVE_PRESETS) || WAVE_PRESETS[0];
    setShaking(true);
    if (activeWave.id !== myWave.id) {
      setActiveWave(myWave);
    }
    triggerWaveShake();
    window.setTimeout(() => setShaking(false), 600);
    showToast('Встряхиваем Мою волну — подбираем свежие треки!');
    await loadWaveTracks(myWave, true);
  };

  const handlePlayButtonClick = () => {
    if (!isPlaying && (!currentTrack || currentTrack.source === 'seed')) {
      showToast('Запускаем Мою волну...');
      void loadWaveTracks(activeWave, false);
      return;
    }
    togglePlay();
  };

  const handleLaunchDuo = async (
    firstQuery: string,
    secondQuery: string,
    firstLabel: string,
    secondLabel: string
  ) => {
    const { requestId, signal } = beginWaveRequest();
    setWaveForTwo({ firstQuery, secondQuery, firstLabel, secondLabel });
    showToast(`Волна на двоих: ${firstLabel} × ${secondLabel}`);
    setWaveLoading(true);
    try {
      const lib = useLibraryStore.getState();
      const { excludeParams, excludeSet } = buildWaveExcludeKeys([], lib.history);
      const [res1, res2] = await Promise.all([
        fetchWaveTracksApi({
          query: firstQuery,
          artistName: firstQuery,
          seeds: [firstQuery, secondQuery],
          exclude: excludeParams,
          signal,
        }),
        fetchWaveTracksApi({
          query: secondQuery,
          artistName: secondQuery,
          seeds: [secondQuery, firstQuery],
          exclude: excludeParams,
          signal,
        }),
      ]);
      if (!isCurrentWaveRequest(requestId) || signal.aborted) return;

      const mixed: typeof res1 = [];
      const maxLen = Math.max(res1.length, res2.length);
      for (let i = 0; i < maxLen; i += 1) {
        if (res1[i]) mixed.push(res1[i]);
        if (res2[i]) mixed.push(res2[i]);
      }
      const filtered = filterWaveBatch(mixed, {
        dislikedIds,
        excludeKeys: excludeSet,
        minDesired: 12,
      });
      setQueueAndPlay(filtered.length > 0 ? filtered : SEED_TRACKS, 0);
    } finally {
      if (isCurrentWaveRequest(requestId)) {
        setWaveLoading(false);
      }
    }
  };

  const isLiked = likedTracks.some((t) => t.id === activeTrack.id);
  const auraPalette =
    activeWave.id !== 'my-wave'
      ? activeWave.colors
      : extractPaletteFromTrack(activeTrack.title, activeTrack.artist, activeTrack.palette);
  const useLightHero = shouldUseLightHeroText(auraPalette);
  const heroColorClass = useLightHero
    ? 'text-white drop-shadow-[0_4px_24px_rgba(0,0,0,0.45)]'
    : 'text-[#FFE000] drop-shadow-[0_4px_20px_rgba(0,0,0,0.3)]';
  const effectiveDuration = duration > 0 ? duration : activeTrack.duration || 30;
  const displayedTime = isScrubbing && scrubSeconds !== null ? scrubSeconds : currentTime;
  const progressPct =
    effectiveDuration > 0
      ? Math.min(100, Math.max(0, (displayedTime / effectiveDuration) * 100))
      : 0;
  const settingsBadgeText = describeWaveSettings(waveSettings);

  const updateVolumeFromClientY = (clientY: number) => {
    const trackEl = volumeTrackRef.current;
    if (!trackEl) return;
    const rect = trackEl.getBoundingClientRect();
    const ratio = 1 - (clientY - rect.top) / Math.max(1, rect.height);
    setVolume(Math.min(1, Math.max(0, ratio)));
  };

  const aiCaptionText =
    liveArtistLine ||
    `Композиция «${activeTrack.title}» от ${activeTrack.artist} в вашей волне`;

  return (
    <div className="relative flex-1 h-full flex flex-col lg:flex-row overflow-hidden bg-black">
      {/* Living Full-Width WebGL Plasma Sphere behind both wheel and player */}
      <VibeWidgetAnimation
        coverUrl={activeTrack.coverUrl}
        colors={auraPalette}
        intensity={auraIntensity}
        className="z-0"
      />

      {/* Desktop Infinite Circular Arc Wheel */}
      <WheelDesktop
        waves={dynamicWaveList}
        activeWaveId={activeWave.id}
        shaking={shaking}
        isWaveLoading={isWaveLoading}
        onSelectWave={(wave) => void handleSelectWave(wave)}
        onPrefetchWave={(wave) => void prefetchWavePreset(wave)}
        onShakeWave={() => void handleShakeWave()}
        onBackToUsual={() => void handleSelectWave(WAVE_PRESETS[0])}
      />

      {/* Mobile & Tablet Horizontal Wave Strip (< lg) */}
      <aside
        aria-label="Лента волн"
        className="lg:hidden relative w-full shrink-0 overflow-x-auto px-4 py-3 bg-transparent z-20"
      >
        <div className="flex items-center gap-3 min-w-max">
          {activeWave.id !== 'my-wave' && (
            <button
              type="button"
              onClick={() => void handleSelectWave(WAVE_PRESETS[0])}
              className="flex items-center gap-2 px-3 py-1.5 text-left cursor-pointer"
            >
              <BackToUsualArrowIcon className="w-8 h-8" />
              <span className="text-xs font-bold text-[#FFE000] whitespace-nowrap">
                Назад к привычному
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleShakeWave()}
            className="flex items-center gap-2 px-3 py-1.5 text-left cursor-pointer"
          >
            <ShakeWaveArrowIcon className="w-8 h-8" />
            <span className="text-xs font-bold text-[#FFE000] whitespace-nowrap">
              Встряхнуть
            </span>
          </button>
          {dynamicWaveList.map((wave) => {
            const selected = activeWave.id === wave.id;
            return (
              <button
                key={wave.id}
                type="button"
                onClick={() => void handleSelectWave(wave)}
                className="flex items-center gap-2 px-2 py-1 text-left cursor-pointer"
              >
                {wave.iconType === 'artist' ? (
                  <MediaArtwork
                    src={wave.avatarUrl}
                    alt={wave.title}
                    fallbackQuery={wave.artistName || wave.title}
                    className="w-8 h-8"
                    rounded="rounded-full"
                    palette={wave.colors}
                    sizeHint="sm"
                  />
                ) : (
                  <WaveBlobIcon
                    type={wave.iconType}
                    colors={wave.colors}
                    className="w-8 h-8"
                  />
                )}
                <span
                  className={`text-xs whitespace-nowrap flex items-center gap-1 ${
                    selected ? 'font-bold text-white' : 'font-medium text-white/75'
                  }`}
                >
                  <span>{wave.artistName || wave.title}</span>
                  {(wave.isSpecial || wave.isDuo) && (
                    <ArrowUpRight className="w-3 h-3 text-white/60" />
                  )}
                </span>
              </button>
            );
          })}
        </div>
      </aside>

      {/* Right / Center Hero Player Area */}
      <section
        aria-label="Плеер Моя волна"
        className="relative flex-1 min-w-0 flex flex-col items-center justify-center px-3 sm:px-5 py-6 pb-24 md:pb-8 bg-transparent z-10"
      >
        <div className="relative z-10 flex flex-col items-center w-full max-w-[920px]">
          {/* Hero Heading with smart contrast on bright warm backgrounds */}
          <h1
            style={{ fontSize: 'clamp(44px, 4.8vw, 76px)' }}
            className={`font-extrabold tracking-[-0.03em] leading-[1.03] text-center mb-6 text-balance select-none transition-colors duration-500 ${heroColorClass}`}
          >
            {activeWave.id === 'my-wave' ? 'Моя волна' : activeWave.title}
          </h1>

          {/* Compact clean rounded-square cover (80px, zero overlay text) */}
          <button
            type="button"
            onClick={() => setFullscreen(true)}
            aria-label={`Открыть полноэкранный режим для ${activeTrack.title}`}
            className="mb-6 group relative cursor-pointer transition-transform duration-200 hover:scale-[1.04]"
          >
            <MediaArtwork
              src={activeTrack.coverUrl}
              alt={activeTrack.title}
              fallbackQuery={`${activeTrack.artist} ${activeTrack.title}`}
              className="w-20 h-20 shadow-[0_16px_42px_rgba(0,0,0,0.75)]"
              rounded="rounded-[12px]"
              palette={auraPalette}
              sizeHint="lg"
            />
          </button>

          {/* VIBE_PLAYERBAR */}
          <div className="w-full flex items-center justify-center gap-2 sm:gap-3 mb-7 relative">
            {/* Volume glass button + vertical glass capsule popover */}
            <div ref={volumeAnchorRef} className="relative shrink-0">
              <button
                type="button"
                onClick={() => setShowVolumeSlider((v) => !v)}
                aria-label="Управление громкостью"
                aria-expanded={showVolumeSlider}
                className="w-14 h-14 xl:w-[60px] xl:h-[60px] rounded-full bg-white/[0.10] hover:bg-white/[0.16] border border-white/[0.04] backdrop-blur-xl text-white/95 flex items-center justify-center transition-colors cursor-pointer shrink-0"
              >
                {isMuted || volume === 0 ? (
                  <VolumeX className="w-5 h-5" />
                ) : (
                  <Volume2 className="w-5 h-5" />
                )}
              </button>

              {showVolumeSlider && (
                <div className="absolute bottom-[70px] xl:bottom-[74px] left-1/2 -translate-x-1/2 w-12 h-40 rounded-full bg-white/[0.12] backdrop-blur-2xl shadow-2xl flex items-center justify-center py-4 z-30">
                  <div
                    ref={volumeTrackRef}
                    role="slider"
                    tabIndex={0}
                    aria-label="Громкость волны"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round((isMuted ? 0 : volume) * 100)}
                    onPointerDown={(e) => {
                      e.currentTarget.setPointerCapture(e.pointerId);
                      isDraggingVolumeRef.current = true;
                      updateVolumeFromClientY(e.clientY);
                    }}
                    onPointerMove={(e) => {
                      if (isDraggingVolumeRef.current) {
                        updateVolumeFromClientY(e.clientY);
                      }
                    }}
                    onPointerUp={(e) => {
                      isDraggingVolumeRef.current = false;
                      e.currentTarget.releasePointerCapture(e.pointerId);
                    }}
                    onPointerCancel={() => {
                      isDraggingVolumeRef.current = false;
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
                        e.preventDefault();
                        setVolume(Math.min(1, volume + 0.05));
                      } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
                        e.preventDefault();
                        setVolume(Math.max(0, volume - 0.05));
                      }
                    }}
                    className="relative w-2 h-full rounded-full bg-white/20 overflow-hidden cursor-pointer touch-none"
                  >
                    <div
                      className="absolute inset-x-0 bottom-0 bg-white rounded-full transition-[height] duration-75"
                      style={{ height: `${Math.round((isMuted ? 0 : volume) * 100)}%` }}
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Wave settings glass button with yellow Yandex wave-tune icon */}
            <button
              type="button"
              onClick={() => setWaveSettingsOpen(true)}
              aria-label={`Настроить волну: ${settingsBadgeText}`}
              title={`Настроить волну (${settingsBadgeText})`}
              className="w-14 h-14 xl:w-[60px] xl:h-[60px] rounded-full bg-white/[0.10] hover:bg-white/[0.16] border border-white/[0.04] backdrop-blur-xl text-[#FFE000] flex items-center justify-center transition-colors cursor-pointer shrink-0"
            >
              <WaveSettingsSparkIcon className="w-[22px] h-[22px]" />
            </button>

            {/* VibePlayerbarMeta: Frosted glass capsule with full-height progress curtain + pointer-capture click/drag scrubber */}
            <div className="relative flex-1 min-w-0 max-w-[520px] xl:max-w-[620px] h-14 xl:h-[60px]">
              {(hoverTime || isScrubbing) && (
                <div
                  style={{
                    left: `${Math.min(92, Math.max(8, hoverTime?.pct ?? progressPct))}%`,
                  }}
                  className="absolute -top-9 -translate-x-1/2 px-2.5 py-1 rounded-full bg-[#141418]/90 backdrop-blur-md text-[11px] font-mono-tabular text-white whitespace-nowrap shadow-xl pointer-events-none z-40"
                >
                  {formatDuration(hoverTime ? hoverTime.seconds : displayedTime)} /{' '}
                  {formatDuration(effectiveDuration)}
                </div>
              )}

              <div
                ref={seekCapsuleRef}
                onPointerDown={(e) => {
                  if (e.button !== 0 && e.pointerType === 'mouse') return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const target = computePointerSeekTarget(
                    e.clientX,
                    rect.left,
                    rect.width,
                    effectiveDuration
                  );
                  e.currentTarget.setPointerCapture(e.pointerId);
                  isDraggingSeekRef.current = true;
                  setIsScrubbing(true);
                  setScrubSeconds(target.seconds);
                  setHoverTime(target);
                  audioEngine.seek(target.seconds);
                }}
                onPointerMove={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const target = computePointerSeekTarget(
                    e.clientX,
                    rect.left,
                    rect.width,
                    effectiveDuration
                  );
                  setHoverTime(target);
                  if (isDraggingSeekRef.current) {
                    setScrubSeconds(target.seconds);
                    audioEngine.seek(target.seconds);
                  }
                }}
                onPointerUp={(e) => {
                  if (isDraggingSeekRef.current) {
                    const rect = e.currentTarget.getBoundingClientRect();
                    const target = computePointerSeekTarget(
                      e.clientX,
                      rect.left,
                      rect.width,
                      effectiveDuration
                    );
                    isDraggingSeekRef.current = false;
                    setIsScrubbing(false);
                    setScrubSeconds(null);
                    setHoverTime(target);
                    audioEngine.seek(target.seconds);
                    try {
                      e.currentTarget.releasePointerCapture(e.pointerId);
                    } catch {
                      // ignore if already released
                    }
                  }
                }}
                onPointerCancel={() => {
                  isDraggingSeekRef.current = false;
                  setIsScrubbing(false);
                  setScrubSeconds(null);
                }}
                onPointerLeave={() => {
                  if (!isDraggingSeekRef.current) {
                    setHoverTime(null);
                  }
                }}
                className="relative w-full h-full rounded-full bg-white/[0.10] hover:bg-white/[0.16] border border-white/[0.04] backdrop-blur-xl overflow-hidden flex items-center px-6 gap-2 transition-colors cursor-pointer select-none touch-none"
              >
                {/* Full-height left-to-right progress curtain */}
                <div
                  aria-hidden="true"
                  className="absolute inset-y-0 left-0 bg-white/[0.14] pointer-events-none transition-[width] duration-100 ease-out"
                  style={{ width: `${progressPct}%` }}
                />

                {/* Screen-reader / keyboard accessible seek range */}
                <input
                  type="range"
                  min={0}
                  max={effectiveDuration}
                  step={0.1}
                  value={Math.min(displayedTime, effectiveDuration)}
                  aria-label="Управление таймкодом"
                  onChange={(e) => {
                    const nextSec = Number(e.target.value);
                    audioEngine.seek(nextSec);
                    setHoverTime({
                      pct: effectiveDuration > 0 ? (nextSec / effectiveDuration) * 100 : 0,
                      seconds: nextSec,
                    });
                  }}
                  className="sr-only"
                />

                <span
                  className={`relative z-10 flex-1 min-w-0 px-2 text-center text-[14px] sm:text-[15px] font-bold truncate pointer-events-none transition-colors duration-500 ${heroColorClass}`}
                >
                  {activeTrack.artist} — {activeTrack.title}
                </span>

                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    setArtistPanelOpen(true);
                  }}
                  aria-label="Информация об артисте и треке"
                  title="Об артисте и текст песни"
                  className="relative z-30 w-8 h-8 rounded-full text-white/75 hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
                >
                  <Info className="w-[18px] h-[18px]" />
                </button>
              </div>
            </div>

            {/* Heart Like glass button */}
            <button
              type="button"
              onClick={async () => {
                const res = await toggleLike(activeTrack);
                if (res) {
                  submitRotorFeedback('like', activeTrack, currentTime);
                }
                showToast(
                  res ? 'Добавлено в «Мне нравится»' : 'Удалено из «Мне нравится»'
                );
              }}
              aria-label={isLiked ? 'Убрать из избранного' : 'Добавить в избранное'}
              aria-pressed={isLiked}
              className={`w-14 h-14 xl:w-[60px] xl:h-[60px] rounded-full bg-white/[0.10] hover:bg-white/[0.16] border border-white/[0.04] backdrop-blur-xl flex items-center justify-center transition-transform active:scale-90 cursor-pointer shrink-0 ${
                isLiked ? 'text-[#FFE000]' : 'text-white/95'
              }`}
            >
              <Heart className={`w-5 h-5 ${isLiked ? 'fill-current' : ''}`} />
            </button>

            {/* More (•••) glass button */}
            <button
              type="button"
              onClick={() => setContextMenuTrack(activeTrack)}
              aria-label="Действия с треком"
              className="w-14 h-14 xl:w-[60px] xl:h-[60px] rounded-full bg-white/[0.10] hover:bg-white/[0.16] border border-white/[0.04] backdrop-blur-xl text-white/95 flex items-center justify-center transition-colors cursor-pointer shrink-0"
            >
              <MoreHorizontal className="w-5 h-5" />
            </button>
          </div>

          {/* Transport Controls */}
          <div className="flex items-center justify-center gap-7 mb-5">
            <button
              type="button"
              onClick={prevTrack}
              aria-label="Предыдущий трек"
              className="p-2.5 text-white/45 hover:text-white transition-colors cursor-pointer"
            >
              <SkipBack className="w-5 h-5 fill-current" />
            </button>

            <button
              type="button"
              onClick={handlePlayButtonClick}
              aria-label={isPlaying ? 'Пауза' : 'Включить Мою волну'}
              data-resolving={isResolvingTrack ? 'true' : 'false'}
              className={`w-16 h-16 rounded-full bg-[#FFE000] hover:bg-[#ffe84d] text-black flex items-center justify-center shadow-[0_10px_34px_rgba(255,224,0,0.36)] transition-transform active:scale-95 cursor-pointer ${
                isResolvingTrack || isWaveLoading ? 'animate-pulse' : ''
              }`}
            >
              {isPlaying ? (
                <Pause className="w-6 h-6 fill-current" />
              ) : (
                <Play className="w-6 h-6 fill-current translate-x-[1.5px]" />
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                nextTrack({ manual: true });
                void replenishWaveQueueIfNeeded();
              }}
              aria-label="Следующий трек"
              className="p-2.5 text-[#FFE000]/85 hover:text-[#FFE000] transition-colors cursor-pointer"
            >
              <SkipForward className="w-5 h-5 fill-current" />
            </button>
          </div>

          {/* Unboxed AI-caption with radial mist cloud on the left */}
          <button
            type="button"
            onClick={() => setArtistPanelOpen(true)}
            data-testid="ai-caption-button"
            className="group flex items-center gap-3.5 max-w-[460px] cursor-pointer text-left px-2 py-1"
          >
            <span
              aria-hidden="true"
              className="relative w-12 h-12 shrink-0 flex items-center justify-center"
            >
              <span
                className="absolute inset-0 rounded-full blur-md opacity-80 group-hover:opacity-100 transition-opacity"
                style={{
                  background:
                    'radial-gradient(circle, rgba(255,255,255,0.28) 0%, rgba(255,224,0,0.10) 45%, rgba(0,0,0,0) 74%)',
                }}
              />
              <svg viewBox="0 0 24 24" className="relative w-4 h-4 text-white" fill="currentColor">
                <path d="M12 2L14.2 9.8L22 12L14.2 14.2L12 22L9.8 14.2L2 12L9.8 9.8L12 2Z" />
              </svg>
              <span className="relative text-[8px] font-extrabold text-white/80 -mt-3 ml-0.5 tracking-tight">
                AI
              </span>
            </span>

            <span className="text-[13px] sm:text-[14px] font-medium text-white/95 group-hover:text-white leading-snug line-clamp-2 transition-colors drop-shadow-[0_2px_10px_rgba(0,0,0,0.75)]">
              {aiCaptionText}
            </span>
          </button>
        </div>
      </section>

      <WaveSettingsPopover onApply={() => void loadWaveTracks(activeWave, false)} />
      <WaveForTwoModal onLaunchDuo={handleLaunchDuo} />
      <ArtistBioDrawer />
    </div>
  );
}
