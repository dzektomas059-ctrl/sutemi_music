import React, { useState } from 'react';
import {
  X,
  ListPlus,
  HeartCrack,
  Mic2,
  ListEnd,
  Play,
  User,
  Disc3,
  Download,
  Share2,
  Plus,
  Radio,
} from 'lucide-react';
import { usePlayerStore } from '../store/usePlayerStore';
import { useLibraryStore } from '../store/useLibraryStore';
import { fetchAlbumApi, fetchArtistApi } from '../api/musicClient';
import { MediaArtwork } from './MediaArtwork';

export function TrackContextMenu() {
  const track = usePlayerStore((s) => s.contextMenuTrack);
  const setContextMenuTrack = usePlayerStore((s) => s.setContextMenuTrack);
  const addNextToQueue = usePlayerStore((s) => s.addNextToQueue);
  const addToQueueEnd = usePlayerStore((s) => s.addToQueueEnd);
  const nextTrack = usePlayerStore((s) => s.nextTrack);
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const setFullscreen = usePlayerStore((s) => s.setFullscreen);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const openArtist = usePlayerStore((s) => s.openArtist);
  const openAlbum = usePlayerStore((s) => s.openAlbum);
  const setActiveSection = usePlayerStore((s) => s.setActiveSection);
  const setSourceModalOpen = usePlayerStore((s) => s.setSourceModalOpen);
  const showToast = usePlayerStore((s) => s.showToast);

  const playlists = useLibraryStore((s) => s.playlists);
  const addTrackToPlaylist = useLibraryStore((s) => s.addTrackToPlaylist);
  const createPlaylist = useLibraryStore((s) => s.createPlaylist);
  const markDisliked = useLibraryStore((s) => s.markDisliked);

  const [showPlaylists, setShowPlaylists] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState('');

  if (!track) return null;

  const close = () => {
    setShowPlaylists(false);
    setNewPlaylistName('');
    setContextMenuTrack(null);
  };

  const handleDislike = async () => {
    await markDisliked(track.id);
    showToast(`«${track.title}» больше не будет рекомендоваться`);
    if (currentTrack?.id === track.id) {
      nextTrack();
    }
    close();
  };

  const handleGoArtist = async () => {
    close();
    setActiveSection('trends');
    const full = await fetchArtistApi(track.artistId, track.artist);
    openArtist(
      full || {
        id: track.artistId || `art-${track.artist}`,
        name: track.artist,
        pictureUrl: track.coverUrl,
        topTracks: [track],
      }
    );
  };

  const handleGoAlbum = async () => {
    close();
    setActiveSection('trends');
    if (track.albumId) {
      const full = await fetchAlbumApi(track.albumId);
      if (full) {
        openAlbum(full);
        return;
      }
    }
    openAlbum({
      id: track.albumId || `alb-${track.album || track.title}`,
      title: track.album || track.title,
      artist: track.artist,
      coverUrl: track.coverUrl,
      year: track.year,
      tracks: [track],
    });
  };

  const handleShare = async () => {
    const shareText = `${track.artist} — ${track.title}`;
    try {
      await navigator.clipboard.writeText(shareText);
      showToast(`Скопировано: ${shareText}`);
    } catch {
      showToast(shareText);
    }
    close();
  };

  const handleDownload = () => {
    if (!track.audioUrl) {
      showToast('Для этого трека доступен только онлайн-стрим');
      close();
      return;
    }
    const a = document.createElement('a');
    a.href = track.audioUrl;
    a.download = `${track.artist} - ${track.title}.mp3`;
    a.click();
    showToast('Загрузка начата');
    close();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Меню трека ${track.title}`}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      onClick={close}
    >
      <div
        className="w-full max-w-[360px] rounded-2xl bg-[#16161a] border border-white/10 p-4 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 pb-3 mb-2 border-b border-white/[0.08]">
          <MediaArtwork
            src={track.coverUrl}
            alt={track.title}
            className="w-11 h-11"
            rounded="rounded-lg"
            palette={track.palette}
            sizeHint="sm"
          />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold text-white truncate">{track.title}</p>
            <p className="text-xs text-zinc-400 truncate">{track.artist}</p>
          </div>
          <button
            type="button"
            onClick={close}
            aria-label="Закрыть меню"
            className="p-1.5 text-zinc-400 hover:text-white rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {showPlaylists ? (
          <div className="space-y-2 py-1">
            <div className="flex gap-2 mb-2">
              <input
                type="text"
                placeholder="Название нового плейлиста"
                value={newPlaylistName}
                onChange={(e) => setNewPlaylistName(e.target.value)}
                className="flex-1 px-3 py-1.5 rounded-lg bg-black/40 border border-white/10 text-xs text-white focus:outline-none focus:border-[#FFDB4D]"
              />
              <button
                type="button"
                onClick={async () => {
                  const pl = await createPlaylist(newPlaylistName || 'Новый плейлист', '', [track]);
                  showToast(`Создан плейлист «${pl.title}»`);
                  close();
                }}
                aria-label="Создать плейлист"
                className="px-2.5 py-1.5 rounded-lg bg-[#FFDB4D] text-black text-xs font-bold cursor-pointer"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
            <div className="max-h-52 overflow-y-auto space-y-1">
              {playlists.map((pl) => (
                <button
                  key={pl.id}
                  type="button"
                  onClick={async () => {
                    await addTrackToPlaylist(pl.id, track);
                    showToast(`Добавлено в «${pl.title}»`);
                    close();
                  }}
                  className="w-full flex items-center justify-between px-3 py-2 rounded-lg hover:bg-white/[0.07] text-left text-xs text-white cursor-pointer"
                >
                  <span className="truncate font-medium">{pl.title}</span>
                  <span className="text-zinc-500 tabular-nums">{pl.tracks?.length || 0}</span>
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setShowPlaylists(false)}
              className="w-full py-1.5 text-xs text-zinc-400 hover:text-white cursor-pointer"
            >
              Назад
            </button>
          </div>
        ) : (
          <div className="space-y-0.5 text-[13px]">
            <button
              type="button"
              onClick={() => setShowPlaylists(true)}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-white/[0.07] text-white cursor-pointer"
            >
              <ListPlus className="w-4 h-4 text-[#FFDB4D]" />
              <span>Добавить в плейлист</span>
            </button>
            <button
              type="button"
              onClick={() => {
                addNextToQueue(track);
                close();
              }}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-white/[0.07] text-white cursor-pointer"
            >
              <Play className="w-4 h-4 text-zinc-400" />
              <span>Включить следующим</span>
            </button>
            <button
              type="button"
              onClick={() => {
                addToQueueEnd(track);
                close();
              }}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-white/[0.07] text-white cursor-pointer"
            >
              <ListEnd className="w-4 h-4 text-zinc-400" />
              <span>Добавить в очередь</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (currentTrack?.id !== track.id) {
                  playTrack(track);
                }
                close();
                setFullscreen(true);
              }}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-white/[0.07] text-white cursor-pointer"
            >
              <Mic2 className="w-4 h-4 text-zinc-400" />
              <span>Текст песни / Караоке</span>
            </button>
            <button
              type="button"
              onClick={() => {
                close();
                setSourceModalOpen(true, track);
              }}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-white/[0.07] text-white cursor-pointer"
            >
              <Radio className="w-4 h-4 text-zinc-400" />
              <span>Источник аудиопотока</span>
            </button>
            <button
              type="button"
              onClick={handleGoArtist}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-white/[0.07] text-white cursor-pointer"
            >
              <User className="w-4 h-4 text-zinc-400" />
              <span>Перейти к артисту</span>
            </button>
            <button
              type="button"
              onClick={handleGoAlbum}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-white/[0.07] text-white cursor-pointer"
            >
              <Disc3 className="w-4 h-4 text-zinc-400" />
              <span>Перейти к альбому</span>
            </button>
            {track.audioUrl && (
              <button
                type="button"
                onClick={handleDownload}
                className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-white/[0.07] text-white cursor-pointer"
              >
                <Download className="w-4 h-4 text-zinc-400" />
                <span>Скачать аудиофайл</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleShare}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-white/[0.07] text-white cursor-pointer"
            >
              <Share2 className="w-4 h-4 text-zinc-400" />
              <span>Поделиться названием</span>
            </button>
            <button
              type="button"
              onClick={handleDislike}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-rose-500/15 text-rose-400 cursor-pointer"
            >
              <HeartCrack className="w-4 h-4" />
              <span>Не нравится (Пропустить)</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
