import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Heart,
  HeartCrack,
  Mic2,
  ListMusic,
  Volume2,
  VolumeX,
  Shuffle,
  Repeat,
  Repeat1,
} from 'lucide-react';
import { usePlayerStore } from '../store/usePlayerStore';
import { useLibraryStore } from '../store/useLibraryStore';
import { audioEngine } from '../audio/AudioEngine';
import { fetchLyricsApi } from '../api/musicClient';
import { findActiveLyricIndex, formatDuration } from '../utils/formatters';
import {
  computePlainLyricSeekSeconds,
  computePointerSeekTarget,
} from '../utils/playbackMath';
import { extractPaletteFromTrack } from '../utils/coverArt';
import { replenishWaveQueueIfNeeded } from '../utils/waveLoader';
import type { LyricsResult } from '../types/music';
import { AuraCanvas } from './AuraCanvas';
import { MediaArtwork } from './MediaArtwork';
import { isElectronDesktop } from '../utils/desktopWindow';

export function FullscreenPlayer() {
  const isFullscreen = usePlayerStore((s) => s.isFullscreen);
  const setFullscreen = usePlayerStore((s) => s.setFullscreen);
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const currentTime = usePlayerStore((s) => s.currentTime);
  const duration = usePlayerStore((s) => s.duration);
  const volume = usePlayerStore((s) => s.volume);
  const isMuted = usePlayerStore((s) => s.isMuted);
  const repeatMode = usePlayerStore((s) => s.repeatMode);
  const isShuffled = usePlayerStore((s) => s.isShuffled);
  const auraIntensity = usePlayerStore((s) => s.appSettings.auraIntensity);

  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const nextTrack = usePlayerStore((s) => s.nextTrack);
  const prevTrack = usePlayerStore((s) => s.prevTrack);
  const setVolume = usePlayerStore((s) => s.setVolume);
  const toggleMute = usePlayerStore((s) => s.toggleMute);
  const cycleRepeat = usePlayerStore((s) => s.cycleRepeat);
  const toggleShuffle = usePlayerStore((s) => s.toggleShuffle);
  const setQueueOpen = usePlayerStore((s) => s.setQueueOpen);
  const showToast = usePlayerStore((s) => s.showToast);
  const submitRotorFeedback = usePlayerStore((s) => s.submitRotorFeedback);

  const likedTracks = useLibraryStore((s) => s.likedTracks);
  const toggleLike = useLibraryStore((s) => s.toggleLike);
  const markDisliked = useLibraryStore((s) => s.markDisliked);

  const [lyrics, setLyrics] = useState<LyricsResult>({ synced: [], plain: '', source: 'none' });
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const activeLineRef = useRef<HTMLButtonElement>(null);
  const isDraggingSeekRef = useRef(false);

  useEffect(() => {
    if (!isFullscreen || !currentTrack) return;
    let cancelled = false;
    setLyricsLoading(true);
    fetchLyricsApi(currentTrack.artist, currentTrack.title).then((res) => {
      if (!cancelled) {
        setLyrics(res);
        setLyricsLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isFullscreen, currentTrack?.id]);

  const activeLyricIdx = findActiveLyricIndex(lyrics.synced, currentTime);

  useEffect(() => {
    if (activeLyricIdx >= 0 && activeLineRef.current) {
      activeLineRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [activeLyricIdx]);

  if (!isFullscreen || !currentTrack) return null;

  const liked = likedTracks.some((t) => t.id === currentTrack.id);
  const palette = extractPaletteFromTrack(
    currentTrack.title,
    currentTrack.artist,
    currentTrack.palette
  );
  const effectiveDuration = duration > 0 ? duration : currentTrack.duration || 30;
  const progressPct =
    effectiveDuration > 0
      ? Math.min(100, Math.max(0, (currentTime / effectiveDuration) * 100))
      : 0;

  const seekFromClientX = (clientX: number, el: HTMLDivElement) => {
    const rect = el.getBoundingClientRect();
    const target = computePointerSeekTarget(clientX, rect.left, rect.width, effectiveDuration);
    audioEngine.seek(target.seconds);
  };

  const isDesktopApp = isElectronDesktop();

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Полноэкранный плеер и караоке"
      className={`fixed ${isDesktopApp ? 'top-9' : 'top-0'} left-0 right-0 bottom-0 z-50 bg-[#050507] flex flex-col overflow-hidden`}
    >
      <AuraCanvas colors={palette} intensity={auraIntensity} />

      {/* Top bar */}
      <div className="relative z-10 flex items-center justify-between px-6 py-4">
        <button
          type="button"
          onClick={() => setFullscreen(false)}
          aria-label="Свернуть полноэкранный плеер"
          className="flex items-center gap-2 px-3.5 py-2 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-sm font-medium text-white cursor-pointer"
        >
          <ChevronDown className="w-4 h-4" />
          <span>Свернуть</span>
        </button>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-2 text-xs text-zinc-300 bg-white/[0.07] px-3.5 py-1.5 rounded-full">
            <Mic2 className="w-3.5 h-3.5 text-[#FFDB4D]" />
            <span>Караоке · {lyrics.source !== 'none' ? lyrics.source : 'Текст'}</span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setQueueOpen(true)}
          aria-label="Открыть очередь"
          className="p-2.5 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-white cursor-pointer"
        >
          <ListMusic className="w-4 h-4" />
        </button>
      </div>

      {/* Main 2-column Karaoke + Artwork area */}
      <div className="relative z-10 flex-1 grid grid-cols-1 lg:grid-cols-2 gap-8 px-6 md:px-14 pb-8 overflow-hidden items-center">
        {/* Left: Artwork + Controls */}
        <div className="flex flex-col items-center justify-center max-w-[440px] w-full mx-auto">
          <MediaArtwork
            src={currentTrack.coverUrl}
            alt={currentTrack.title}
            fallbackQuery={`${currentTrack.artist} ${currentTrack.title}`}
            className="w-56 h-56 sm:w-72 sm:h-72 shadow-2xl mb-6"
            rounded="rounded-3xl"
            palette={palette}
            sizeHint="lg"
          />

          <div className="w-full text-center mb-5">
            <h2 className="text-2xl font-extrabold text-white truncate">{currentTrack.title}</h2>
            <p className="text-base text-zinc-300 truncate mt-1">{currentTrack.artist}</p>
          </div>

          {/* Seek slider */}
          <div className="w-full mb-5">
            <div
              role="slider"
              tabIndex={0}
              aria-label="Прогресс воспроизведения"
              aria-valuemin={0}
              aria-valuemax={Math.round(effectiveDuration)}
              aria-valuenow={Math.round(currentTime)}
              onPointerDown={(e) => {
                if (e.button !== 0 && e.pointerType === 'mouse') return;
                isDraggingSeekRef.current = true;
                e.currentTarget.setPointerCapture(e.pointerId);
                seekFromClientX(e.clientX, e.currentTarget);
              }}
              onPointerMove={(e) => {
                if (isDraggingSeekRef.current) {
                  seekFromClientX(e.clientX, e.currentTarget);
                }
              }}
              onPointerUp={(e) => {
                if (isDraggingSeekRef.current) {
                  isDraggingSeekRef.current = false;
                  seekFromClientX(e.clientX, e.currentTarget);
                  try {
                    e.currentTarget.releasePointerCapture(e.pointerId);
                  } catch {
                    // ignore
                  }
                }
              }}
              onPointerCancel={() => {
                isDraggingSeekRef.current = false;
              }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowRight') {
                  e.preventDefault();
                  audioEngine.seek(Math.min(effectiveDuration, currentTime + 5));
                } else if (e.key === 'ArrowLeft') {
                  e.preventDefault();
                  audioEngine.seek(Math.max(0, currentTime - 5));
                }
              }}
              className="w-full h-2.5 rounded-full bg-white/15 cursor-pointer overflow-hidden touch-none"
            >
              <div
                className="h-full bg-[#FFDB4D] rounded-full transition-all duration-100"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <div className="flex justify-between text-xs font-mono-tabular text-zinc-400 mt-1.5">
              <span>{formatDuration(currentTime)}</span>
              <span>{formatDuration(effectiveDuration)}</span>
            </div>
          </div>

          {/* Transport */}
          <div className="flex items-center justify-center gap-4 mb-5">
            <button
              type="button"
              onClick={async () => {
                submitRotorFeedback('dislike', currentTrack, currentTime);
                await markDisliked(currentTrack.id);
                showToast('Трек пропущен');
                nextTrack({ manual: false });
                void replenishWaveQueueIfNeeded(true);
              }}
              aria-label="Не нравится"
              className="p-2.5 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-zinc-300 hover:text-white cursor-pointer"
            >
              <HeartCrack className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={toggleShuffle}
              aria-label="Перемешать"
              className={`p-2.5 rounded-full cursor-pointer ${
                isShuffled ? 'text-[#FFDB4D]' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Shuffle className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={prevTrack}
              aria-label="Предыдущий трек"
              className="p-3 text-white hover:scale-105 transition-transform cursor-pointer"
            >
              <SkipBack className="w-6 h-6 fill-current" />
            </button>
            <button
              type="button"
              onClick={togglePlay}
              aria-label={isPlaying ? 'Пауза' : 'Воспроизвести'}
              className="w-16 h-16 rounded-full bg-[#FFDB4D] hover:bg-[#ffe374] text-black flex items-center justify-center shadow-lg transition-transform active:scale-95 cursor-pointer"
            >
              {isPlaying ? (
                <Pause className="w-7 h-7 fill-current" />
              ) : (
                <Play className="w-7 h-7 fill-current translate-x-[2px]" />
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                nextTrack({ manual: true });
                void replenishWaveQueueIfNeeded();
              }}
              aria-label="Следующий трек"
              className="p-3 text-white hover:scale-105 transition-transform cursor-pointer"
            >
              <SkipForward className="w-6 h-6 fill-current" />
            </button>
            <button
              type="button"
              onClick={cycleRepeat}
              aria-label="Повтор"
              className={`p-2.5 rounded-full cursor-pointer ${
                repeatMode !== 'off' ? 'text-[#FFDB4D]' : 'text-zinc-400 hover:text-white'
              }`}
            >
              {repeatMode === 'one' ? <Repeat1 className="w-5 h-5" /> : <Repeat className="w-5 h-5" />}
            </button>
            <button
              type="button"
              onClick={async () => {
                const res = await toggleLike(currentTrack);
                if (res) {
                  submitRotorFeedback('like', currentTrack, currentTime);
                }
                showToast(res ? 'Добавлено в «Мне нравится»' : 'Удалено из «Мне нравится»');
              }}
              aria-label={liked ? 'Убрать лайк' : 'Лайкнуть'}
              className={`p-2.5 rounded-full bg-white/[0.08] hover:bg-white/[0.15] cursor-pointer ${
                liked ? 'text-[#FFDB4D]' : 'text-zinc-300 hover:text-white'
              }`}
            >
              <Heart className={`w-5 h-5 ${liked ? 'fill-current' : ''}`} />
            </button>
          </div>

          <div className="flex items-center gap-3 w-48">
            <button
              type="button"
              onClick={toggleMute}
              aria-label="Mute"
              className="text-zinc-300 hover:text-white cursor-pointer"
            >
              {isMuted || volume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={isMuted ? 0 : volume}
              onChange={(e) => setVolume(Number(e.target.value))}
              aria-label="Громкость"
              className="ym-slider flex-1"
            />
          </div>
        </div>

        {/* Right: Synced Lyrics / Karaoke */}
        <div className="h-full max-h-[68vh] overflow-y-auto px-4 py-8 rounded-3xl bg-black/25 backdrop-blur-md border border-white/[0.06]">
          {lyricsLoading ? (
            <div className="h-full flex items-center justify-center text-zinc-400 text-sm">
              Загружаем синхронизированный текст...
            </div>
          ) : lyrics.synced.length > 0 ? (
            <div className="space-y-4">
              {lyrics.synced.map((line, idx) => {
                const isActive = idx === activeLyricIdx;
                return (
                  <button
                    key={`${line.time}-${idx}`}
                    ref={isActive ? activeLineRef : undefined}
                    type="button"
                    onClick={() => audioEngine.seek(line.time)}
                    className={`block w-full text-left text-xl sm:text-2xl font-bold leading-snug transition-all duration-200 cursor-pointer ${
                      isActive
                        ? 'text-[#FFDB4D] scale-[1.02] origin-left'
                        : idx < activeLyricIdx
                        ? 'text-white/45 hover:text-white/80'
                        : 'text-white/65 hover:text-white'
                    }`}
                  >
                    {line.text}
                  </button>
                );
              })}
            </div>
          ) : lyrics.plain ? (
            <div className="space-y-3">
              {lyrics.plain
                .split(/\r?\n/)
                .map((l) => l.trim())
                .filter(Boolean)
                .map((line, idx, allLines) => (
                  <button
                    key={`${idx}-${line.slice(0, 16)}`}
                    type="button"
                    onClick={() =>
                      audioEngine.seek(
                        computePlainLyricSeekSeconds(idx, allLines.length, effectiveDuration)
                      )
                    }
                    className="block w-full text-left text-lg sm:text-xl font-semibold text-white/75 hover:text-[#FFDB4D] leading-relaxed transition-colors cursor-pointer"
                  >
                    {line}
                  </button>
                ))}
            </div>
          ) : (
            <div className="h-full flex flex-col items-center justify-center text-center px-6">
              <Mic2 className="w-10 h-10 text-zinc-500 mb-3" />
              <p className="text-lg font-semibold text-white mb-1">Текст для этого трека пока не найден</p>
              <p className="text-sm text-zinc-400">
                Попробуйте другой трек или наслаждайтесь живой визуализацией звука.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
