import React, { useEffect, useRef } from 'react';
import { Heart, MoreHorizontal, Play, Pause } from 'lucide-react';
import type { Track } from '../types/music';
import { usePlayerStore } from '../store/usePlayerStore';
import { useLibraryStore } from '../store/useLibraryStore';
import { formatDuration } from '../utils/formatters';
import { MediaArtwork } from './MediaArtwork';
import { fetchArtistApi, prefetchHeadApi } from '../api/musicClient';

const prefetchedHoverIds = new Set<string>();

interface TrackRowProps {
  track: Track;
  index?: number;
  queue?: Track[];
  delta?: number;
  onRemove?: () => void;
  rightSlot?: React.ReactNode;
}

export function TrackRow({
  track,
  index,
  queue,
  delta,
  rightSlot,
}: TrackRowProps) {
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const setContextMenuTrack = usePlayerStore((s) => s.setContextMenuTrack);
  const openArtist = usePlayerStore((s) => s.openArtist);
  const setActiveSection = usePlayerStore((s) => s.setActiveSection);
  const showToast = usePlayerStore((s) => s.showToast);

  const likedTracks = useLibraryStore((s) => s.likedTracks);
  const toggleLike = useLibraryStore((s) => s.toggleLike);

  const hoverTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (hoverTimerRef.current !== null) {
        window.clearTimeout(hoverTimerRef.current);
      }
    };
  }, []);

  const isCurrent = currentTrack?.id === track.id;
  const liked = likedTracks.some((t) => t.id === track.id);

  const handleMouseEnter = () => {
    if (
      track.isPodcastEpisode ||
      track.source === 'local' ||
      track.source === 'navidrome' ||
      track.audioUrl.startsWith('blob:') ||
      track.resolvedSource === 'cache' ||
      track.resolvedSource === 'local' ||
      prefetchedHoverIds.has(track.id)
    ) {
      return;
    }
    if (hoverTimerRef.current !== null) {
      window.clearTimeout(hoverTimerRef.current);
    }
    hoverTimerRef.current = window.setTimeout(() => {
      hoverTimerRef.current = null;
      if (prefetchedHoverIds.size > 200) prefetchedHoverIds.clear();
      prefetchedHoverIds.add(track.id);
      const allowYoutube =
        usePlayerStore.getState().appSettings.enableYoutubeFallback !== false;
      void prefetchHeadApi({
        artist: track.artist,
        title: track.title,
        previewUrl:
          track.previewUrl ||
          (track.source === 'deezer' || track.source === 'itunes' ? track.audioUrl : ''),
        duration: track.duration,
        allowYoutube,
        youtubeVideoId: track.youtubeVideoId,
      });
    }, 120);
  };

  const handleMouseLeave = () => {
    if (hoverTimerRef.current !== null) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
  };

  const handlePlayClick = () => {
    if (isCurrent) {
      togglePlay();
    } else {
      playTrack(track, queue, typeof index === 'number' ? index : undefined);
    }
  };

  const handleArtistClick = async (e: React.MouseEvent) => {
    e.stopPropagation();
    setActiveSection('trends');
    const artist = await fetchArtistApi(track.artistId, track.artist);
    openArtist(
      artist || {
        id: track.artistId || `art-${track.artist}`,
        name: track.artist,
        pictureUrl: track.coverUrl,
        topTracks: [track],
      }
    );
  };

  return (
    <div
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      className={`group flex items-center gap-3 px-3 py-2 rounded-xl transition-colors ${
        isCurrent ? 'bg-white/[0.08]' : 'hover:bg-white/[0.05]'
      }`}
    >
      {typeof index === 'number' && (
        <div className="w-7 flex flex-col items-center justify-center shrink-0">
          <span
            className={`text-xs font-bold tabular-nums ${
              isCurrent ? 'text-[#FFDB4D]' : 'text-zinc-300'
            }`}
          >
            {index + 1}
          </span>
          {typeof delta === 'number' && (
            <span
              className={`text-[9px] leading-none font-bold ${
                delta > 0 ? 'text-emerald-400' : delta < 0 ? 'text-rose-400' : 'text-zinc-500'
              }`}
            >
              {delta > 0 ? '▲' : delta < 0 ? '▼' : '—'}
            </span>
          )}
        </div>
      )}

      <button
        type="button"
        onClick={handlePlayClick}
        aria-label={isCurrent && isPlaying ? `Пауза ${track.title}` : `Воспроизвести ${track.title}`}
        className="relative shrink-0 cursor-pointer"
      >
        <MediaArtwork
          src={track.coverUrl}
          alt={track.title}
          fallbackQuery={`${track.artist} ${track.title}`}
          className="w-11 h-11"
          rounded="rounded-lg"
          palette={track.palette}
          sizeHint="sm"
        />
        <span
          className={`absolute inset-0 rounded-lg bg-black/55 flex items-center justify-center transition-opacity ${
            isCurrent ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
          }`}
        >
          {isCurrent && isPlaying ? (
            <Pause className="w-4 h-4 text-[#FFDB4D] fill-current" />
          ) : (
            <Play className="w-4 h-4 text-[#FFDB4D] fill-current translate-x-[0.5px]" />
          )}
        </span>
      </button>

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handlePlayClick}
            className={`text-[14px] font-semibold truncate text-left cursor-pointer ${
              isCurrent ? 'text-[#FFDB4D]' : 'text-white'
            }`}
          >
            {track.title}
          </button>
          {track.explicit && (
            <span className="px-1 py-0.2 rounded bg-white/15 text-[9px] font-bold text-zinc-300 leading-tight shrink-0">
              E
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={handleArtistClick}
          className="text-[12px] text-zinc-400 hover:text-white truncate block cursor-pointer text-left"
        >
          {track.artist}
        </button>
      </div>

      {rightSlot}

      <button
        type="button"
        onClick={async (e) => {
          e.stopPropagation();
          const res = await toggleLike(track);
          showToast(res ? 'Добавлено в «Мне нравится»' : 'Удалено из «Мне нравится»');
        }}
        aria-label={liked ? `Убрать лайк ${track.title}` : `Лайкнуть ${track.title}`}
        className={`p-1.5 rounded-full transition-colors cursor-pointer ${
          liked ? 'text-[#FFDB4D]' : 'text-zinc-500 hover:text-white opacity-70 group-hover:opacity-100'
        }`}
      >
        <Heart className={`w-4 h-4 ${liked ? 'fill-current' : ''}`} />
      </button>

      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setContextMenuTrack(track);
        }}
        aria-label={`Ещё о треке ${track.title}`}
        className="p-1.5 rounded-full text-zinc-500 hover:text-white opacity-70 group-hover:opacity-100 cursor-pointer"
      >
        <MoreHorizontal className="w-4 h-4" />
      </button>

      <span className="text-[12px] font-mono-tabular text-zinc-400 w-11 text-right shrink-0">
        {formatDuration(track.duration)}
      </span>
    </div>
  );
}
