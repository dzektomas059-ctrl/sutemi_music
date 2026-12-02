import React, { useEffect, useState } from 'react';
import { ArrowLeft, Play, Heart, Shuffle, ListPlus, Download } from 'lucide-react';
import { usePlayerStore } from '../store/usePlayerStore';
import { useLibraryStore } from '../store/useLibraryStore';
import { fetchAlbumApi, fetchArtistApi, fetchPlaylistApi, fetchWaveTracksApi } from '../api/musicClient';
import type { Album, Artist, Playlist, Track } from '../types/music';
import { MediaArtwork } from './MediaArtwork';
import { TrackRow } from './TrackRow';
import { exportPlaylistToM3U8 } from '../utils/formatters';

export function DetailViews() {
  const selectedAlbum = usePlayerStore((s) => s.selectedAlbum);
  const selectedArtist = usePlayerStore((s) => s.selectedArtist);
  const selectedPlaylist = usePlayerStore((s) => s.selectedPlaylist);
  const selectedGenre = usePlayerStore((s) => s.selectedGenre);
  const clearDetailView = usePlayerStore((s) => s.clearDetailView);
  const setQueueAndPlay = usePlayerStore((s) => s.setQueueAndPlay);
  const openAlbum = usePlayerStore((s) => s.openAlbum);
  const openArtist = usePlayerStore((s) => s.openArtist);
  const showToast = usePlayerStore((s) => s.showToast);

  const toggleSaveAlbum = useLibraryStore((s) => s.toggleSaveAlbum);
  const isAlbumSaved = useLibraryStore((s) => s.isAlbumSaved);
  const toggleSaveArtist = useLibraryStore((s) => s.toggleSaveArtist);
  const isArtistSaved = useLibraryStore((s) => s.isArtistSaved);
  const createPlaylist = useLibraryStore((s) => s.createPlaylist);

  const [loadedAlbum, setLoadedAlbum] = useState<Album | null>(null);
  const [loadedArtist, setLoadedArtist] = useState<Artist | null>(null);
  const [loadedPlaylist, setLoadedPlaylist] = useState<Playlist | null>(null);
  const [genreTracks, setGenreTracks] = useState<Track[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    if (selectedAlbum) {
      setLoadedAlbum(selectedAlbum);
      if (!selectedAlbum.tracks || selectedAlbum.tracks.length === 0) {
        setLoading(true);
        fetchAlbumApi(selectedAlbum.id).then((res) => {
          if (!cancelled) {
            if (res) setLoadedAlbum(res);
            setLoading(false);
          }
        });
      }
    } else if (selectedArtist) {
      setLoadedArtist(selectedArtist);
      if (!selectedArtist.topTracks || selectedArtist.topTracks.length === 0) {
        setLoading(true);
        fetchArtistApi(selectedArtist.id, selectedArtist.name).then((res) => {
          if (!cancelled) {
            if (res) setLoadedArtist(res);
            setLoading(false);
          }
        });
      }
    } else if (selectedPlaylist) {
      setLoadedPlaylist(selectedPlaylist);
      if (!selectedPlaylist.tracks || selectedPlaylist.tracks.length === 0) {
        setLoading(true);
        fetchPlaylistApi(selectedPlaylist.id).then((res) => {
          if (!cancelled) {
            if (res) setLoadedPlaylist(res);
            setLoading(false);
          }
        });
      }
    } else if (selectedGenre) {
      setLoading(true);
      fetchWaveTracksApi(selectedGenre.query).then((tracks) => {
        if (!cancelled) {
          setGenreTracks(tracks);
          setLoading(false);
        }
      });
    }
    return () => {
      cancelled = true;
    };
  }, [selectedAlbum?.id, selectedArtist?.id, selectedPlaylist?.id, selectedGenre?.id]);

  if (!selectedAlbum && !selectedArtist && !selectedPlaylist && !selectedGenre) {
    return null;
  }

  const backButton = (
    <button
      type="button"
      onClick={clearDetailView}
      className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-white/[0.08] hover:bg-white/[0.14] text-xs font-semibold text-white mb-6 cursor-pointer"
    >
      <ArrowLeft className="w-4 h-4" />
      <span>Назад</span>
    </button>
  );

  if (selectedGenre) {
    return (
      <div className="px-6 pt-6 pb-36 md:px-8 md:pt-8 md:pb-28">
        {backButton}
        <div
          className="rounded-3xl p-8 mb-6 flex flex-col sm:flex-row sm:items-end justify-between gap-4"
          style={{
            background: `linear-gradient(135deg, ${selectedGenre.colors[0]}, ${selectedGenre.colors[1]})`,
          }}
        >
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-white/75 mb-1">Подборка жанра</p>
            <h1 className="text-3xl sm:text-4xl font-extrabold text-white">{selectedGenre.title}</h1>
            <p className="text-sm text-white/80 mt-1">{selectedGenre.subtitle}</p>
          </div>
          <button
            type="button"
            disabled={genreTracks.length === 0}
            onClick={() => setQueueAndPlay(genreTracks, 0)}
            className="flex items-center gap-2 px-6 py-3 rounded-full bg-[#FFDB4D] hover:bg-[#ffe374] text-black text-sm font-bold cursor-pointer self-start sm:self-auto"
          >
            <Play className="w-4 h-4 fill-current" />
            <span>Слушать всё</span>
          </button>
        </div>

        {loading ? (
          <p className="text-sm text-zinc-400">Загружаем треки жанра...</p>
        ) : (
          <div className="space-y-1">
            {genreTracks.map((track, idx) => (
              <TrackRow key={track.id} track={track} index={idx} queue={genreTracks} />
            ))}
          </div>
        )}
      </div>
    );
  }

  if (selectedAlbum && loadedAlbum) {
    const tracks = loadedAlbum.tracks || [];
    const saved = isAlbumSaved(loadedAlbum.id);
    return (
      <div className="px-6 pt-6 pb-36 md:px-8 md:pt-8 md:pb-28">
        {backButton}
        <div className="flex flex-col sm:flex-row gap-6 items-start sm:items-end mb-8">
          <MediaArtwork
            src={loadedAlbum.coverUrl}
            alt={loadedAlbum.title}
            className="w-44 h-44 shadow-2xl"
            rounded="rounded-2xl"
            sizeHint="lg"
          />
          <div>
            <p className="text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-1">
              Альбом {loadedAlbum.year ? `· ${loadedAlbum.year}` : ''}
            </p>
            <h1 className="text-3xl font-extrabold text-white mb-2">{loadedAlbum.title}</h1>
            <p className="text-sm text-zinc-300 mb-5">{loadedAlbum.artist}</p>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                disabled={tracks.length === 0}
                onClick={() => setQueueAndPlay(tracks, 0)}
                className="flex items-center gap-2 px-6 py-2.5 rounded-full bg-[#FFDB4D] hover:bg-[#ffe374] text-black text-sm font-bold cursor-pointer disabled:opacity-40"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>Слушать</span>
              </button>
              <button
                type="button"
                onClick={async () => {
                  const res = await toggleSaveAlbum(loadedAlbum);
                  showToast(res ? 'Альбом сохранён в Коллекцию' : 'Альбом удалён из Коллекции');
                }}
                className={`flex items-center gap-2 px-5 py-2.5 rounded-full border text-sm font-semibold cursor-pointer ${
                  saved
                    ? 'border-[#FFDB4D] text-[#FFDB4D] bg-[#FFDB4D]/10'
                    : 'border-white/15 text-white hover:bg-white/[0.08]'
                }`}
              >
                <Heart className={`w-4 h-4 ${saved ? 'fill-current' : ''}`} />
                <span>{saved ? 'В коллекции' : 'Сохранить'}</span>
              </button>
            </div>
          </div>
        </div>

        {loading ? (
          <p className="text-sm text-zinc-400">Загружаем треклист...</p>
        ) : tracks.length > 0 ? (
          <div className="space-y-1">
            {tracks.map((t, idx) => (
              <TrackRow key={t.id} track={t} index={idx} queue={tracks} />
            ))}
          </div>
        ) : (
          <p className="text-sm text-zinc-400">Треки этого альбома пока недоступны.</p>
        )}
      </div>
    );
  }

  if (selectedPlaylist && loadedPlaylist) {
    const tracks = loadedPlaylist.tracks || [];
    const handleExportM3U = () => {
      const m3u = exportPlaylistToM3U8(loadedPlaylist, tracks);
      const blob = new Blob([m3u], { type: 'audio/x-mpegurl' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${loadedPlaylist.title}.m3u8`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('Плейлист экспортирован в .m3u8');
    };

    return (
      <div className="px-6 pt-6 pb-36 md:px-8 md:pt-8 md:pb-28">
        {backButton}
        <div className="flex flex-col sm:flex-row gap-6 items-start sm:items-end mb-8">
          <MediaArtwork
            src={loadedPlaylist.coverUrl}
            alt={loadedPlaylist.title}
            className="w-44 h-44 shadow-2xl"
            rounded="rounded-2xl"
            sizeHint="lg"
          />
          <div>
            <p className="text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-1">Плейлист</p>
            <h1 className="text-3xl font-extrabold text-white mb-2">{loadedPlaylist.title}</h1>
            {loadedPlaylist.description && (
              <p className="text-sm text-zinc-400 mb-5 max-w-xl">{loadedPlaylist.description}</p>
            )}
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                disabled={tracks.length === 0}
                onClick={() => setQueueAndPlay(tracks, 0)}
                className="flex items-center gap-2 px-6 py-2.5 rounded-full bg-[#FFDB4D] hover:bg-[#ffe374] text-black text-sm font-bold cursor-pointer disabled:opacity-40"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>Слушать</span>
              </button>
              <button
                type="button"
                onClick={async () => {
                  const pl = await createPlaylist(
                    `${loadedPlaylist.title} (Копия)`,
                    loadedPlaylist.description,
                    tracks
                  );
                  showToast(`Сохранено в Коллекцию: «${pl.title}»`);
                }}
                className="flex items-center gap-2 px-5 py-2.5 rounded-full bg-white/[0.08] hover:bg-white/[0.14] text-white text-sm font-semibold cursor-pointer"
              >
                <ListPlus className="w-4 h-4" />
                <span>Сохранить к себе</span>
              </button>
              <button
                type="button"
                onClick={handleExportM3U}
                className="flex items-center gap-2 px-4 py-2.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-zinc-300 text-sm font-semibold cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>.m3u8</span>
              </button>
            </div>
          </div>
        </div>

        {loading ? (
          <p className="text-sm text-zinc-400">Загружаем треки плейлиста...</p>
        ) : (
          <div className="space-y-1">
            {tracks.map((t, idx) => (
              <TrackRow key={t.id} track={t} index={idx} queue={tracks} />
            ))}
          </div>
        )}
      </div>
    );
  }

  if (selectedArtist && loadedArtist) {
    const saved = isArtistSaved(loadedArtist.id);
    const tracks = loadedArtist.topTracks || [];
    return (
      <div className="px-6 pt-6 pb-36 md:px-8 md:pt-8 md:pb-28">
        {backButton}
        <div className="flex flex-col sm:flex-row gap-6 items-start sm:items-center mb-8">
          <MediaArtwork
            src={loadedArtist.pictureUrl}
            alt={loadedArtist.name}
            className="w-40 h-40 shadow-2xl"
            rounded="rounded-full"
            sizeHint="lg"
          />
          <div>
            <p className="text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-1">Исполнитель</p>
            <h1 className="text-3xl sm:text-4xl font-extrabold text-white mb-4">{loadedArtist.name}</h1>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                disabled={tracks.length === 0}
                onClick={() => setQueueAndPlay(tracks, 0)}
                className="flex items-center gap-2 px-6 py-2.5 rounded-full bg-[#FFDB4D] hover:bg-[#ffe374] text-black text-sm font-bold cursor-pointer disabled:opacity-40"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>Популярные треки</span>
              </button>
              <button
                type="button"
                disabled={tracks.length === 0}
                onClick={() => {
                  usePlayerStore.setState({ isShuffled: true });
                  setQueueAndPlay(tracks, 0);
                }}
                className="flex items-center gap-2 px-5 py-2.5 rounded-full bg-white/[0.08] hover:bg-white/[0.14] text-white text-sm font-semibold cursor-pointer"
              >
                <Shuffle className="w-4 h-4" />
                <span>Перемешать</span>
              </button>
              <button
                type="button"
                onClick={async () => {
                  const res = await toggleSaveArtist(loadedArtist);
                  showToast(res ? 'Исполнитель добавлен в Коллекцию' : 'Удалено из Коллекции');
                }}
                className={`flex items-center gap-2 px-5 py-2.5 rounded-full border text-sm font-semibold cursor-pointer ${
                  saved
                    ? 'border-[#FFDB4D] text-[#FFDB4D] bg-[#FFDB4D]/10'
                    : 'border-white/15 text-white hover:bg-white/[0.08]'
                }`}
              >
                <Heart className={`w-4 h-4 ${saved ? 'fill-current' : ''}`} />
                <span>{saved ? 'Подписка' : 'Подписаться'}</span>
              </button>
            </div>
          </div>
        </div>

        {loading ? (
          <p className="text-sm text-zinc-400">Загружаем дискографию...</p>
        ) : (
          <div className="space-y-8">
            {tracks.length > 0 && (
              <section>
                <h2 className="text-lg font-bold text-white mb-3">Популярные треки</h2>
                <div className="space-y-1">
                  {tracks.map((t, idx) => (
                    <TrackRow key={t.id} track={t} index={idx} queue={tracks} />
                  ))}
                </div>
              </section>
            )}

            {loadedArtist.albums && loadedArtist.albums.length > 0 && (
              <section>
                <h2 className="text-lg font-bold text-white mb-3">Альбомы</h2>
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-4">
                  {loadedArtist.albums.map((alb) => (
                    <button
                      key={alb.id}
                      type="button"
                      onClick={() => openAlbum(alb)}
                      className="text-left group cursor-pointer"
                    >
                      <MediaArtwork
                        src={alb.coverUrl}
                        alt={alb.title}
                        className="w-full aspect-square mb-2 group-hover:scale-[1.02] transition-transform"
                        rounded="rounded-xl"
                      />
                      <p className="text-xs font-semibold text-white truncate">{alb.title}</p>
                      <p className="text-[11px] text-zinc-400">{alb.year || ''}</p>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {loadedArtist.relatedArtists && loadedArtist.relatedArtists.length > 0 && (
              <section>
                <h2 className="text-lg font-bold text-white mb-3">Похожие исполнители</h2>
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-4">
                  {loadedArtist.relatedArtists.map((rel) => (
                    <button
                      key={rel.id}
                      type="button"
                      onClick={() => openArtist(rel)}
                      className="text-center group cursor-pointer"
                    >
                      <MediaArtwork
                        src={rel.pictureUrl}
                        alt={rel.name}
                        className="w-full aspect-square mb-2 group-hover:scale-[1.03] transition-transform"
                        rounded="rounded-full"
                      />
                      <p className="text-xs font-semibold text-white truncate">{rel.name}</p>
                    </button>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}
      </div>
    );
  }

  return null;
}
