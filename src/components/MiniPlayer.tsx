import React, { useRef } from 'react';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Heart,
  HeartCrack,
  Shuffle,
  Repeat,
  Repeat1,
  ListMusic,
  Mic2,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  Maximize2,
  MoreHorizontal,
} from 'lucide-react';
import { usePlayerStore } from '../store/usePlayerStore';
import { useLibraryStore } from '../store/useLibraryStore';
import { audioEngine } from '../audio/AudioEngine';
import { formatDuration } from '../utils/formatters';
import { computePointerSeekTarget } from '../utils/playbackMath';
import { MediaArtwork } from './MediaArtwork';
import { SourceBadge } from './SourceBadge';
import { fetchArtistApi } from '../api/musicClient';
import { replenishWaveQueueIfNeeded } from '../utils/waveLoader';

export function MiniPlayer() {
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const currentTime = usePlayerStore((s) => s.currentTime);
  const duration = usePlayerStore((s) => s.duration);
  const volume = usePlayerStore((s) => s.volume);
  const isMuted = usePlayerStore((s) => s.isMuted);
  const repeatMode = usePlayerStore((s) => s.repeatMode);
  const isShuffled = usePlayerStore((s) => s.isShuffled);
  const isQueueOpen = usePlayerStore((s) => s.isQueueOpen);
  const isResolvingTrack = usePlayerStore((s) => s.isResolvingTrack);

  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const nextTrack = usePlayerStore((s) => s.nextTrack);
  const prevTrack = usePlayerStore((s) => s.prevTrack);
  const setVolume = usePlayerStore((s) => s.setVolume);
  const toggleMute = usePlayerStore((s) => s.toggleMute);
  const cycleRepeat = usePlayerStore((s) => s.cycleRepeat);
  const toggleShuffle = usePlayerStore((s) => s.toggleShuffle);
  const setQueueOpen = usePlayerStore((s) => s.setQueueOpen);
  const setEqOpen = usePlayerStore((s) => s.setEqOpen);
  const setFullscreen = usePlayerStore((s) => s.setFullscreen);
  const setContextMenuTrack = usePlayerStore((s) => s.setContextMenuTrack);
  const openArtist = usePlayerStore((s) => s.openArtist);
  const setActiveSection = usePlayerStore((s) => s.setActiveSection);
  const showToast = usePlayerStore((s) => s.showToast);

  const likedTracks = useLibraryStore((s) => s.likedTracks);
  const toggleLike = useLibraryStore((s) => s.toggleLike);
  const markDisliked = useLibraryStore((s) => s.markDisliked);

  const submitRotorFeedback = usePlayerStore((s) => s.submitRotorFeedback);

  const isDraggingSeekRef = useRef(false);

  if (!currentTrack) return null;

  const liked = likedTracks.some((t) => t.id === currentTrack.id);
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

  const handleDislike = async () => {
    submitRotorFeedback('dislike', currentTrack, currentTime);
    await markDisliked(currentTrack.id);
    showToast(`Трек «${currentTrack.title}» скрыт из рекомендаций`);
    nextTrack({ manual: false });
    void replenishWaveQueueIfNeeded(true);
  };

  const handleLike = async () => {
    const nowLiked = await toggleLike(currentTrack);
    if (nowLiked) {
      submitRotorFeedback('like', currentTrack, currentTime);
    }
    showToast(nowLiked ? 'Добавлено в «Мне нравится»' : 'Удалено из «Мне нравится»');
  };

  const handleOpenArtist = async () => {
    setActiveSection('trends');
    const full = await fetchArtistApi(currentTrack.artistId, currentTrack.artist);
    if (full) {
      openArtist(full);
    } else {
      openArtist({
        id: currentTrack.artistId || `art-${currentTrack.artist}`,
        name: currentTrack.artist,
        pictureUrl: currentTrack.coverUrl,
        topTracks: [currentTrack],
      });
    }
  };

  return (
    <footer
      aria-label="Мини-плеер"
      className="fixed bottom-[58px] md:bottom-0 left-0 md:left-[224px] right-0 z-30 bg-[#121214]/95 backdrop-blur-2xl border-t border-white/[0.08]"
    >
      {/* Top interactive seek line */}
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
        className="w-full h-2 hover:h-2.5 bg-white/10 cursor-pointer group relative transition-[height] duration-100 touch-none"
      >
        <div
          className="h-full bg-[#FFDB4D] transition-all duration-100 relative"
          style={{ width: `${progressPct}%` }}
        >
          <span className="absolute right-0 top-1/2 -translate-y-1/2 w-3 h-3 rounded-full bg-[#FFDB4D] opacity-0 group-hover:opacity-100 transition-opacity shadow" />
        </div>
      </div>

      <div className="h-[64px] px-3 lg:px-6 flex items-center justify-between gap-2 lg:gap-3">
        {/* Left: Cover + Track info */}
        <div className="flex items-center gap-2.5 lg:gap-3 min-w-0 flex-1 max-w-[300px]">
          <button
            type="button"
            onClick={() => setFullscreen(true)}
            aria-label="Открыть полноэкранный плеер"
            className="shrink-0 cursor-pointer group relative"
          >
            <MediaArtwork
              src={currentTrack.coverUrl}
              alt={currentTrack.title}
              fallbackQuery={`${currentTrack.artist} ${currentTrack.title}`}
              className="w-10 h-10 lg:w-11 lg:h-11"
              rounded="rounded-lg"
              palette={currentTrack.palette}
              sizeHint="sm"
            />
          </button>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setFullscreen(true)}
                className="text-[13px] lg:text-[14px] font-semibold text-white truncate hover:underline cursor-pointer text-left"
              >
                {currentTrack.title}
              </button>
              <button
                type="button"
                onClick={() => setContextMenuTrack(currentTrack)}
                aria-label="Дополнительные действия с треком"
                className="p-1 text-zinc-400 hover:text-white rounded-full cursor-pointer shrink-0"
              >
                <MoreHorizontal className="w-4 h-4" />
              </button>
            </div>
            <button
              type="button"
              onClick={handleOpenArtist}
              className="text-[12px] text-zinc-400 hover:text-white truncate block cursor-pointer text-left"
            >
              {currentTrack.artist}
            </button>
          </div>
        </div>

        {/* Center: Transport */}
        <div className="flex items-center gap-1 lg:gap-2 shrink-0">
          <button
            type="button"
            onClick={handleDislike}
            aria-label="Не нравится и пропустить"
            title="Не нравится"
            className="hidden lg:flex p-1.5 lg:p-2 text-zinc-400 hover:text-white transition-colors cursor-pointer"
          >
            <HeartCrack className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={toggleShuffle}
            aria-label="Перемешать очередь"
            aria-pressed={isShuffled}
            className={`hidden lg:flex p-1.5 lg:p-2 transition-colors cursor-pointer ${
              isShuffled ? 'text-[#FFDB4D]' : 'text-zinc-400 hover:text-white'
            }`}
          >
            <Shuffle className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={prevTrack}
            aria-label="Предыдущий трек"
            className="p-1.5 lg:p-2 text-zinc-200 hover:text-white transition-colors cursor-pointer"
          >
            <SkipBack className="w-4 h-4 fill-current" />
          </button>

          <button
            type="button"
            onClick={togglePlay}
            aria-label={isPlaying ? 'Пауза' : 'Воспроизвести'}
            className={`w-9 h-9 lg:w-10 lg:h-10 rounded-full bg-[#FFDB4D] hover:bg-[#ffe374] text-black flex items-center justify-center transition-transform active:scale-95 cursor-pointer shrink-0 ${
              isResolvingTrack ? 'animate-pulse' : ''
            }`}
          >
            {isPlaying ? (
              <Pause className="w-4 h-4 fill-current" />
            ) : (
              <Play className="w-4 h-4 fill-current translate-x-[1px]" />
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              nextTrack({ manual: true });
              void replenishWaveQueueIfNeeded();
            }}
            aria-label="Следующий трек"
            className="p-1.5 lg:p-2 text-zinc-200 hover:text-white transition-colors cursor-pointer"
          >
            <SkipForward className="w-4 h-4 fill-current" />
          </button>

          <button
            type="button"
            onClick={cycleRepeat}
            aria-label={`Режим повтора: ${repeatMode}`}
            className={`hidden lg:flex p-1.5 lg:p-2 transition-colors cursor-pointer ${
              repeatMode !== 'off' ? 'text-[#FFDB4D]' : 'text-zinc-400 hover:text-white'
            }`}
          >
            {repeatMode === 'one' ? <Repeat1 className="w-4 h-4" /> : <Repeat className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={handleLike}
            aria-label={liked ? 'Убрать лайк' : 'Поставить лайк'}
            aria-pressed={liked}
            className={`p-1.5 lg:p-2 transition-transform active:scale-90 cursor-pointer ${
              liked ? 'text-[#FFDB4D]' : 'text-zinc-400 hover:text-white'
            }`}
          >
            <Heart className={`w-4 h-4 ${liked ? 'fill-current' : ''}`} />
          </button>
        </div>

        {/* Right: Source badge, Time, Lyrics, Queue, EQ, Volume, Fullscreen */}
        <div className="hidden md:flex items-center justify-end gap-1 lg:gap-1.5 shrink-0">
          <div className="shrink-0 mr-0.5">
            <SourceBadge track={currentTrack} compact />
          </div>

          <span className="hidden min-[900px]:inline text-[11px] font-mono-tabular text-zinc-400 mx-0.5 lg:mx-1 whitespace-nowrap">
            {formatDuration(currentTime)} / {formatDuration(duration)}
          </span>

          <button
            type="button"
            onClick={() => setFullscreen(true)}
            aria-label="Текст песни и караоке"
            title="Текст (Караоке)"
            className="p-1.5 lg:p-2 text-zinc-400 hover:text-white transition-colors cursor-pointer"
          >
            <Mic2 className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setQueueOpen(!isQueueOpen)}
            aria-label="Очередь воспроизведения"
            aria-pressed={isQueueOpen}
            title="Очередь"
            className={`p-1.5 lg:p-2 transition-colors cursor-pointer ${
              isQueueOpen ? 'text-[#FFDB4D]' : 'text-zinc-400 hover:text-white'
            }`}
          >
            <ListMusic className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setEqOpen(true)}
            aria-label="Эквалайзер и настройки звука"
            title="Эквалайзер"
            className="p-1.5 lg:p-2 text-zinc-400 hover:text-white transition-colors cursor-pointer"
          >
            <SlidersHorizontal className="w-4 h-4" />
          </button>

          <div className="flex items-center gap-1 ml-0.5">
            <button
              type="button"
              onClick={toggleMute}
              aria-label={isMuted ? 'Включить звук' : 'Выключить звук'}
              className="p-1.5 text-zinc-400 hover:text-white cursor-pointer"
            >
              {isMuted || volume === 0 ? (
                <VolumeX className="w-4 h-4" />
              ) : (
                <Volume2 className="w-4 h-4" />
              )}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={isMuted ? 0 : volume}
              onChange={(e) => setVolume(Number(e.target.value))}
              aria-label="Громкость"
              className="ym-slider w-12 lg:w-16 xl:w-20"
            />
          </div>

          <button
            type="button"
            onClick={() => setFullscreen(true)}
            aria-label="На весь экран"
            title="На весь экран"
            className="p-1.5 lg:p-2 text-zinc-400 hover:text-white transition-colors cursor-pointer"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
        </div>
      </div>
    </footer>
  );
}
