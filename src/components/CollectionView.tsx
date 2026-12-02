import React, { useRef, useState } from 'react';
import {
  Heart,
  ListMusic,
  Disc3,
  User,
  History,
  FileAudio,
  Ticket,
  Plus,
  Play,
  Trash2,
  Upload,
  Download,
  Pencil,
  Check,
  ArrowUp,
  ArrowDown,
  Image as ImageIcon,
} from 'lucide-react';
import { CONCERTS_CATALOG } from '../data/seedCatalog';
import { useLibraryStore } from '../store/useLibraryStore';
import { usePlayerStore } from '../store/usePlayerStore';
import type { CollectionTab, Playlist } from '../types/music';
import { exportPlaylistToM3U8 } from '../utils/formatters';
import { MediaArtwork } from './MediaArtwork';
import { TrackRow } from './TrackRow';
import { DetailViews } from './DetailViews';

const TABS: { id: CollectionTab; label: string; icon: React.ReactNode }[] = [
  { id: 'likes', label: 'Мне нравится', icon: <Heart className="w-4 h-4" /> },
  { id: 'playlists', label: 'Плейлисты', icon: <ListMusic className="w-4 h-4" /> },
  { id: 'albums', label: 'Альбомы', icon: <Disc3 className="w-4 h-4" /> },
  { id: 'artists', label: 'Исполнители', icon: <User className="w-4 h-4" /> },
  { id: 'history', label: 'История', icon: <History className="w-4 h-4" /> },
  { id: 'local', label: 'Локальные файлы', icon: <FileAudio className="w-4 h-4" /> },
  { id: 'concerts', label: 'Концерты', icon: <Ticket className="w-4 h-4" /> },
];

export function CollectionView() {
  const collectionTab = usePlayerStore((s) => s.collectionTab);
  const setCollectionTab = usePlayerStore((s) => s.setCollectionTab);
  const selectedAlbum = usePlayerStore((s) => s.selectedAlbum);
  const selectedArtist = usePlayerStore((s) => s.selectedArtist);
  const selectedPlaylist = usePlayerStore((s) => s.selectedPlaylist);
  const openAlbum = usePlayerStore((s) => s.openAlbum);
  const openArtist = usePlayerStore((s) => s.openArtist);
  const setQueueAndPlay = usePlayerStore((s) => s.setQueueAndPlay);
  const showToast = usePlayerStore((s) => s.showToast);

  const likedTracks = useLibraryStore((s) => s.likedTracks);
  const playlists = useLibraryStore((s) => s.playlists);
  const savedAlbums = useLibraryStore((s) => s.savedAlbums);
  const savedArtists = useLibraryStore((s) => s.savedArtists);
  const history = useLibraryStore((s) => s.history);
  const localTracks = useLibraryStore((s) => s.localTracks);
  const concertBookmarks = useLibraryStore((s) => s.concertBookmarks);

  const createPlaylist = useLibraryStore((s) => s.createPlaylist);
  const updatePlaylist = useLibraryStore((s) => s.updatePlaylist);
  const deletePlaylist = useLibraryStore((s) => s.deletePlaylist);
  const removeTrackFromPlaylist = useLibraryStore((s) => s.removeTrackFromPlaylist);
  const reorderPlaylistTracks = useLibraryStore((s) => s.reorderPlaylistTracks);
  const clearHistory = useLibraryStore((s) => s.clearHistory);
  const importLocalFiles = useLibraryStore((s) => s.importLocalFiles);
  const deleteLocalTrack = useLibraryStore((s) => s.deleteLocalTrack);
  const setConcertStatus = useLibraryStore((s) => s.setConcertStatus);

  const [newPlTitle, setNewPlTitle] = useState('');
  const [editingPlaylistId, setEditingPlaylistId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const [dragTrackIdx, setDragTrackIdx] = useState<number | null>(null);

  const localInputRef = useRef<HTMLInputElement>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);
  const [coverTargetPlaylistId, setCoverTargetPlaylistId] = useState<string | null>(null);

  if (selectedAlbum || selectedArtist || selectedPlaylist) {
    return <DetailViews />;
  }

  const handleCreatePlaylist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPlTitle.trim()) return;
    const pl = await createPlaylist(newPlTitle.trim());
    setNewPlTitle('');
    showToast(`Плейлист «${pl.title}» создан`);
  };

  const handleCoverUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !coverTargetPlaylistId) return;
    const reader = new FileReader();
    reader.onload = async () => {
      if (typeof reader.result === 'string') {
        await updatePlaylist(coverTargetPlaylistId, { coverUrl: reader.result });
        showToast('Обложка плейлиста обновлена');
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const exportPlaylist = (pl: Playlist, format: 'm3u8' | 'json') => {
    const tracks = pl.tracks || [];
    const content =
      format === 'm3u8' ? exportPlaylistToM3U8(pl, tracks) : JSON.stringify(pl, null, 2);
    const blob = new Blob([content], {
      type: format === 'm3u8' ? 'audio/x-mpegurl' : 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${pl.title}.${format}`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`Плейлист экспортирован в .${format}`);
  };

  const handleDropFiles = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    if (e.dataTransfer.files.length > 0) {
      const added = await importLocalFiles(e.dataTransfer.files);
      showToast(added.length > 0 ? `Импортировано файлов: ${added.length}` : 'Аудиофайлы не найдены');
    }
  };

  const bookmarkedConcerts = CONCERTS_CATALOG.filter((c) => Boolean(concertBookmarks[c.id]));

  return (
    <div className="px-6 pt-6 pb-36 md:px-8 md:pt-8 md:pb-28 max-w-[1400px] mx-auto">
      <input
        ref={coverInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleCoverUpload}
      />

      <header className="mb-6">
        <h1 className="text-3xl font-extrabold text-white tracking-tight">Коллекция</h1>
        <p className="text-sm text-zinc-400 mt-1">
          Ваши лайки, плейлисты, локальные треки и закладки концертов (IndexedDB)
        </p>
      </header>

      {/* Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto md:flex-wrap pb-3 mb-7">
        {TABS.map((tab) => {
          const active = collectionTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setCollectionTab(tab.id)}
              className={`flex items-center gap-2 px-4 py-2 rounded-full text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-[#FFDB4D] text-black'
                  : 'bg-white/[0.07] text-zinc-300 hover:bg-white/[0.14]'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab Content */}
      {collectionTab === 'likes' && (
        <section>
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-xl font-bold text-white">
              Мне нравится <span className="text-zinc-500 text-base tabular-nums">({likedTracks.length})</span>
            </h2>
            {likedTracks.length > 0 && (
              <button
                type="button"
                onClick={() => setQueueAndPlay(likedTracks, 0)}
                className="flex items-center gap-2 px-5 py-2 rounded-full bg-[#FFDB4D] text-black text-xs font-bold cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Слушать всё</span>
              </button>
            )}
          </div>
          {likedTracks.length === 0 ? (
            <p className="text-sm text-zinc-400 py-8">
              Нажмите сердечко рядом с любым треком, чтобы сохранить его сюда навсегда.
            </p>
          ) : (
            <div className="space-y-1">
              {likedTracks.map((t, idx) => (
                <TrackRow key={t.id} track={t} index={idx} queue={likedTracks} />
              ))}
            </div>
          )}
        </section>
      )}

      {collectionTab === 'playlists' && (
        <section className="space-y-6">
          <form onSubmit={handleCreatePlaylist} className="flex flex-wrap gap-2 max-w-lg">
            <input
              type="text"
              value={newPlTitle}
              onChange={(e) => setNewPlTitle(e.target.value)}
              placeholder="Название нового плейлиста..."
              aria-label="Название нового плейлиста"
              className="flex-1 min-w-[200px] px-4 py-2.5 rounded-xl bg-white/[0.08] border border-white/10 text-sm text-white placeholder:text-zinc-400 focus:outline-none focus:border-[#FFDB4D]"
            />
            <button
              type="submit"
              className="flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#FFDB4D] hover:bg-[#ffe374] text-black text-xs font-bold cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Создать плейлист</span>
            </button>
          </form>

          <div className="space-y-5">
            {playlists.map((pl) => {
              const tracks = pl.tracks || [];
              const isEditing = editingPlaylistId === pl.id;
              return (
                <div
                  key={pl.id}
                  className="rounded-2xl bg-[#141416] border border-white/[0.08] p-5 space-y-4"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex items-center gap-4">
                      <div className="relative group">
                        <MediaArtwork
                          src={pl.coverUrl}
                          alt={pl.title}
                          className="w-20 h-20"
                          rounded="rounded-xl"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            setCoverTargetPlaylistId(pl.id);
                            coverInputRef.current?.click();
                          }}
                          aria-label="Загрузить обложку плейлиста"
                          className="absolute inset-0 rounded-xl bg-black/60 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white transition-opacity cursor-pointer"
                        >
                          <ImageIcon className="w-5 h-5" />
                        </button>
                      </div>

                      {isEditing ? (
                        <div className="space-y-2">
                          <input
                            type="text"
                            value={editTitle}
                            onChange={(e) => setEditTitle(e.target.value)}
                            className="px-3 py-1.5 rounded-lg bg-black/50 border border-white/15 text-sm font-bold text-white"
                          />
                          <input
                            type="text"
                            value={editDesc}
                            onChange={(e) => setEditDesc(e.target.value)}
                            placeholder="Описание"
                            className="block w-full px-3 py-1.5 rounded-lg bg-black/50 border border-white/15 text-xs text-zinc-300"
                          />
                        </div>
                      ) : (
                        <div>
                          <h3 className="text-lg font-extrabold text-white">{pl.title}</h3>
                          <p className="text-xs text-zinc-400">
                            {pl.description || 'Пользовательский плейлист'} · {tracks.length} треков
                          </p>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {tracks.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setQueueAndPlay(tracks, 0)}
                          className="flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#FFDB4D] text-black text-xs font-bold cursor-pointer"
                        >
                          <Play className="w-3.5 h-3.5 fill-current" />
                          <span>Играть</span>
                        </button>
                      )}

                      {isEditing ? (
                        <button
                          type="button"
                          onClick={async () => {
                            await updatePlaylist(pl.id, { title: editTitle, description: editDesc });
                            setEditingPlaylistId(null);
                            showToast('Плейлист обновлён');
                          }}
                          className="flex items-center gap-1 px-3 py-2 rounded-full bg-emerald-500 text-black text-xs font-bold cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>Сохранить</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingPlaylistId(pl.id);
                            setEditTitle(pl.title);
                            setEditDesc(pl.description || '');
                          }}
                          aria-label={`Редактировать ${pl.title}`}
                          className="p-2 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-zinc-300 cursor-pointer"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => exportPlaylist(pl, 'm3u8')}
                        className="flex items-center gap-1 px-3 py-2 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-xs font-semibold text-zinc-200 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>.m3u8</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => exportPlaylist(pl, 'json')}
                        className="flex items-center gap-1 px-3 py-2 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-xs font-semibold text-zinc-200 cursor-pointer"
                      >
                        <span>.json</span>
                      </button>

                      <button
                        type="button"
                        onClick={async () => {
                          await deletePlaylist(pl.id);
                          showToast(`Плейлист «${pl.title}» удалён`);
                        }}
                        aria-label={`Удалить плейлист ${pl.title}`}
                        className="p-2 rounded-full bg-white/[0.08] hover:bg-rose-500/20 text-zinc-400 hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {tracks.length > 0 ? (
                    <div className="space-y-1">
                      {tracks.map((t, idx) => (
                        <div
                          key={`${t.id}-${idx}`}
                          draggable
                          onDragStart={() => setDragTrackIdx(idx)}
                          onDragOver={(e) => e.preventDefault()}
                          onDrop={() => {
                            if (dragTrackIdx !== null && dragTrackIdx !== idx) {
                              void reorderPlaylistTracks(pl.id, dragTrackIdx, idx);
                            }
                            setDragTrackIdx(null);
                          }}
                        >
                          <TrackRow
                            track={t}
                            index={idx}
                            queue={tracks}
                            rightSlot={
                              <div className="flex items-center gap-0.5 mr-1">
                                <button
                                  type="button"
                                  disabled={idx === 0}
                                  onClick={() => reorderPlaylistTracks(pl.id, idx, idx - 1)}
                                  aria-label="Вверх"
                                  className="p-1 text-zinc-500 hover:text-white disabled:opacity-20 cursor-pointer"
                                >
                                  <ArrowUp className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={idx === tracks.length - 1}
                                  onClick={() => reorderPlaylistTracks(pl.id, idx, idx + 1)}
                                  aria-label="Вниз"
                                  className="p-1 text-zinc-500 hover:text-white disabled:opacity-20 cursor-pointer"
                                >
                                  <ArrowDown className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => removeTrackFromPlaylist(pl.id, t.id)}
                                  aria-label={`Удалить ${t.title} из плейлиста`}
                                  className="p-1 text-zinc-500 hover:text-rose-400 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            }
                          />
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-zinc-500">
                      Пока пусто. Нажмите «•••» на любом треке, чтобы добавить его в этот плейлист.
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {collectionTab === 'albums' && (
        <section>
          <h2 className="text-xl font-bold text-white mb-4">Сохранённые альбомы</h2>
          {savedAlbums.length === 0 ? (
            <p className="text-sm text-zinc-400">Сохраняйте понравившиеся альбомы со страниц релизов.</p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-4">
              {savedAlbums.map((alb) => (
                <button
                  key={alb.id}
                  type="button"
                  onClick={() => openAlbum(alb)}
                  className="text-left group cursor-pointer"
                >
                  <MediaArtwork
                    src={alb.coverUrl}
                    alt={alb.title}
                    className="w-full aspect-square mb-2"
                    rounded="rounded-xl"
                  />
                  <p className="text-sm font-semibold text-white truncate">{alb.title}</p>
                  <p className="text-xs text-zinc-400 truncate">{alb.artist}</p>
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {collectionTab === 'artists' && (
        <section>
          <h2 className="text-xl font-bold text-white mb-4">Исполнители</h2>
          {savedArtists.length === 0 ? (
            <p className="text-sm text-zinc-400">Подписывайтесь на артистов, чтобы быстро находить их треки.</p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-4">
              {savedArtists.map((art) => (
                <button
                  key={art.id}
                  type="button"
                  onClick={() => openArtist(art)}
                  className="text-center group cursor-pointer"
                >
                  <MediaArtwork
                    src={art.pictureUrl}
                    alt={art.name}
                    className="w-full aspect-square mb-2"
                    rounded="rounded-full"
                  />
                  <p className="text-sm font-semibold text-white truncate">{art.name}</p>
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {collectionTab === 'history' && (
        <section>
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-xl font-bold text-white">История прослушиваний</h2>
            {history.length > 0 && (
              <button
                type="button"
                onClick={clearHistory}
                className="text-xs text-zinc-400 hover:text-white cursor-pointer"
              >
                Очистить историю
              </button>
            )}
          </div>
          {history.length === 0 ? (
            <p className="text-sm text-zinc-400">Здесь появятся треки, которые вы включали.</p>
          ) : (
            <div className="space-y-1">
              {history.map((h, idx) => (
                <TrackRow
                  key={h.id}
                  track={h.track}
                  index={idx}
                  queue={history.map((item) => item.track)}
                />
              ))}
            </div>
          )}
        </section>
      )}

      {collectionTab === 'local' && (
        <section className="space-y-6">
          <input
            ref={localInputRef}
            type="file"
            multiple
            accept="audio/*,.mp3,.flac,.wav,.ogg,.m4a,.aac,.opus"
            className="hidden"
            onChange={async (e) => {
              if (e.target.files?.length) {
                const added = await importLocalFiles(e.target.files);
                showToast(`Загружено файлов: ${added.length}`);
              }
              e.target.value = '';
            }}
          />

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={handleDropFiles}
            className={`rounded-3xl border-2 border-dashed p-10 text-center transition-colors ${
              dragOver
                ? 'border-[#FFDB4D] bg-[#FFDB4D]/10'
                : 'border-white/15 bg-white/[0.03] hover:border-white/30'
            }`}
          >
            <Upload className="w-10 h-10 text-[#FFDB4D] mx-auto mb-3" />
            <h2 className="text-lg font-bold text-white mb-1">
              Перетащите сюда MP3, FLAC, WAV, OGG или M4A
            </h2>
            <p className="text-xs text-zinc-400 mb-5">
              ID3-теги и встроенные обложки считываются автоматически и сохраняются в IndexedDB
            </p>
            <button
              type="button"
              onClick={() => localInputRef.current?.click()}
              className="px-6 py-2.5 rounded-full bg-[#FFDB4D] hover:bg-[#ffe374] text-black text-xs font-bold cursor-pointer"
            >
              Выбрать файлы с компьютера
            </button>
          </div>

          {localTracks.length > 0 && (
            <div>
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-base font-bold text-white">Загруженные треки ({localTracks.length})</h3>
                <button
                  type="button"
                  onClick={() => setQueueAndPlay(localTracks, 0)}
                  className="flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-white/[0.1] hover:bg-white/[0.16] text-xs font-semibold text-white cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 text-[#FFDB4D] fill-current" />
                  <span>Слушать все</span>
                </button>
              </div>
              <div className="space-y-1">
                {localTracks.map((t, idx) => (
                  <TrackRow
                    key={t.id}
                    track={t}
                    index={idx}
                    queue={localTracks}
                    rightSlot={
                      <button
                        type="button"
                        onClick={() => deleteLocalTrack(t.id)}
                        aria-label={`Удалить локальный файл ${t.title}`}
                        className="p-1.5 text-zinc-500 hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    }
                  />
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {collectionTab === 'concerts' && (
        <section>
          <h2 className="text-xl font-bold text-white mb-4">Мои концерты</h2>
          {bookmarkedConcerts.length === 0 ? (
            <p className="text-sm text-zinc-400">
              Отмечайте «Пойду» или «Интересует» в разделе Концерты, чтобы видеть их здесь.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {bookmarkedConcerts.map((c) => {
                const status = concertBookmarks[c.id]?.status;
                return (
                  <div
                    key={c.id}
                    className="flex items-center justify-between gap-4 p-4 rounded-2xl bg-[#141416] border border-white/[0.08]"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <MediaArtwork
                        src={c.coverUrl}
                        alt={c.artistName}
                        className="w-14 h-14"
                        rounded="rounded-xl"
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-white truncate">{c.artistName}</p>
                        <p className="text-xs text-zinc-400 truncate">
                          {c.date} · {c.city}, {c.venue}
                        </p>
                        <p className="text-[11px] text-[#FFDB4D] mt-0.5">
                          {status === 'going' ? 'Вы идёте' : 'Интересует'}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setConcertStatus(c.id, null)}
                      aria-label={`Убрать концерт ${c.artistName}`}
                      className="p-2 text-zinc-400 hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
