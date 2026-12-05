import React from 'react';
import { X, ArrowUp, ArrowDown, Trash2, ListPlus, Play } from 'lucide-react';
import { usePlayerStore } from '../store/usePlayerStore';
import { useLibraryStore } from '../store/useLibraryStore';
import { formatDuration } from '../utils/formatters';
import { MediaArtwork } from './MediaArtwork';
import { isElectronDesktop } from '../utils/desktopWindow';

export function QueueDrawer() {
  const isQueueOpen = usePlayerStore((s) => s.isQueueOpen);
  const setQueueOpen = usePlayerStore((s) => s.setQueueOpen);
  const queue = usePlayerStore((s) => s.queue);
  const queueIndex = usePlayerStore((s) => s.queueIndex);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const removeFromQueue = usePlayerStore((s) => s.removeFromQueue);
  const reorderQueue = usePlayerStore((s) => s.reorderQueue);
  const clearQueue = usePlayerStore((s) => s.clearQueue);
  const showToast = usePlayerStore((s) => s.showToast);

  const createPlaylist = useLibraryStore((s) => s.createPlaylist);

  if (!isQueueOpen) return null;

  const handleSaveAsPlaylist = async () => {
    if (queue.length === 0) return;
    const pl = await createPlaylist(`Очередь (${queue.length})`, 'Сохранено из очереди воспроизведения', queue);
    showToast(`Плейлист «${pl.title}» сохранён в Коллекцию`);
  };

  const isDesktopApp = isElectronDesktop();

  return (
    <aside
      aria-label="Очередь воспроизведения"
      className={`fixed ${isDesktopApp ? 'top-9' : 'top-0'} right-0 bottom-0 w-full max-w-[380px] z-[52] bg-[#111114]/95 backdrop-blur-2xl border-l border-white/10 flex flex-col shadow-2xl`}
    >
      <div className="flex items-center justify-between px-5 py-4 border-b border-white/[0.08]">
        <div>
          <h2 className="text-[17px] font-bold text-white">Очередь</h2>
          <p className="text-[12px] text-zinc-400 tabular-nums">{queue.length} треков</p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleSaveAsPlaylist}
            title="Сохранить очередь как плейлист"
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] text-xs font-medium text-white cursor-pointer whitespace-nowrap"
          >
            <ListPlus className="w-3.5 h-3.5 text-[#FFDB4D]" />
            <span>В плейлист</span>
          </button>
          <button
            type="button"
            onClick={clearQueue}
            title="Очистить следующие треки"
            aria-label="Очистить очередь"
            className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.08] cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setQueueOpen(false)}
            aria-label="Закрыть очередь"
            className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.08] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-3 space-y-1">
        {queue.map((track, idx) => {
          const isCurrent = idx === queueIndex;
          return (
            <div
              key={`${track.id}-${idx}`}
              className={`group flex items-center gap-3 p-2 rounded-xl transition-colors ${
                isCurrent ? 'bg-[#FFDB4D]/12 border border-[#FFDB4D]/30' : 'hover:bg-white/[0.05]'
              }`}
            >
              <button
                type="button"
                onClick={() => playTrack(track, queue, idx)}
                className="relative shrink-0 cursor-pointer"
                aria-label={`Включить ${track.title}`}
              >
                <MediaArtwork
                  src={track.coverUrl}
                  alt={track.title}
                  fallbackQuery={`${track.artist} ${track.title}`}
                  className="w-10 h-10"
                  rounded="rounded-lg"
                  palette={track.palette}
                  sizeHint="sm"
                />
                <span className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center rounded-lg transition-opacity">
                  <Play className="w-4 h-4 text-[#FFDB4D] fill-current" />
                </span>
              </button>

              <div className="min-w-0 flex-1">
                <p
                  className={`text-[13px] font-semibold truncate ${
                    isCurrent ? 'text-[#FFDB4D]' : 'text-white'
                  }`}
                >
                  {track.title}
                </p>
                <p className="text-[12px] text-zinc-400 truncate">{track.artist}</p>
              </div>

              <span className="text-[11px] font-mono-tabular text-zinc-500">
                {formatDuration(track.duration)}
              </span>

              <div className="flex items-center gap-0.5 opacity-80 group-hover:opacity-100">
                <button
                  type="button"
                  disabled={idx === 0}
                  onClick={() => reorderQueue(idx, idx - 1)}
                  aria-label="Переместить выше"
                  className="p-1 text-zinc-400 hover:text-white disabled:opacity-25 cursor-pointer"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={idx === queue.length - 1}
                  onClick={() => reorderQueue(idx, idx + 1)}
                  aria-label="Переместить ниже"
                  className="p-1 text-zinc-400 hover:text-white disabled:opacity-25 cursor-pointer"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
                {queue.length > 1 && (
                  <button
                    type="button"
                    onClick={() => removeFromQueue(idx)}
                    aria-label={`Удалить ${track.title} из очереди`}
                    className="p-1 text-zinc-400 hover:text-rose-400 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </aside>
  );
}
