import React, { useMemo, useState } from 'react';
import { Calendar, MapPin, Check, Star, Play, X, Ticket } from 'lucide-react';
import { CONCERTS_CATALOG, SEED_TRACKS } from '../data/seedCatalog';
import { useLibraryStore } from '../store/useLibraryStore';
import { usePlayerStore } from '../store/usePlayerStore';
import { fetchArtistApi } from '../api/musicClient';
import type { ConcertEvent, Track } from '../types/music';
import { MediaArtwork } from './MediaArtwork';
import { TrackRow } from './TrackRow';

export function ConcertsView() {
  const concertBookmarks = useLibraryStore((s) => s.concertBookmarks);
  const setConcertStatus = useLibraryStore((s) => s.setConcertStatus);
  const showToast = usePlayerStore((s) => s.showToast);
  const setQueueAndPlay = usePlayerStore((s) => s.setQueueAndPlay);

  const [cityFilter, setCityFilter] = useState('Все города');
  const [genreFilter, setGenreFilter] = useState('Все жанры');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeConcert, setActiveConcert] = useState<ConcertEvent | null>(null);
  const [artistTopTracks, setArtistTopTracks] = useState<Track[]>([]);
  const [tracksLoading, setTracksLoading] = useState(false);

  const cities = useMemo(
    () => ['Все города', ...Array.from(new Set(CONCERTS_CATALOG.map((c) => c.city)))],
    []
  );
  const genres = useMemo(
    () => ['Все жанры', ...Array.from(new Set(CONCERTS_CATALOG.map((c) => c.genre)))],
    []
  );

  const filteredConcerts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return CONCERTS_CATALOG.filter((c) => {
      if (cityFilter !== 'Все города' && c.city !== cityFilter) return false;
      if (genreFilter !== 'Все жанры' && c.genre !== genreFilter) return false;
      if (
        q &&
        !c.artistName.toLowerCase().includes(q) &&
        !c.title.toLowerCase().includes(q) &&
        !c.venue.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [cityFilter, genreFilter, searchQuery]);

  const openConcertDetails = async (concert: ConcertEvent) => {
    setActiveConcert(concert);
    setTracksLoading(true);
    const art = await fetchArtistApi(undefined, concert.artistName.split(',')[0].trim());
    const fallback = SEED_TRACKS.filter((t) =>
      t.artist.toLowerCase().includes(concert.artistName.split(',')[0].trim().toLowerCase())
    );
    setArtistTopTracks(
      art?.topTracks && art.topTracks.length > 0
        ? art.topTracks.slice(0, 5)
        : fallback.length > 0
        ? fallback
        : SEED_TRACKS.slice(0, 4)
    );
    setTracksLoading(false);
  };

  const toggleStatus = async (concertId: string, status: 'going' | 'interested') => {
    const current = concertBookmarks[concertId]?.status;
    if (current === status) {
      await setConcertStatus(concertId, null);
      showToast('Закладка концерта удалена');
    } else {
      await setConcertStatus(concertId, status);
      showToast(status === 'going' ? 'Добавлено в «Пойду» в Коллекции' : 'Добавлено в «Интересует»');
    }
  };

  return (
    <div className="px-6 pt-6 pb-36 md:px-8 md:pt-8 md:pb-28 max-w-[1400px] mx-auto">
      <header className="mb-6">
        <h1 className="text-3xl font-extrabold text-white tracking-tight">Концерты</h1>
        <p className="text-sm text-zinc-400 mt-1">
          Афиша живых выступлений, лайнапы и прослушивание треков артистов перед шоу
        </p>
      </header>

      {/* Filters */}
      <div className="flex flex-col md:flex-row gap-3 mb-7">
        <input
          type="search"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Поиск по артисту или площадке..."
          aria-label="Поиск концертов"
          className="flex-1 px-4 py-2.5 rounded-xl bg-white/[0.07] border border-white/10 text-sm text-white placeholder:text-zinc-400 focus:outline-none focus:border-[#FFDB4D]"
        />

        <select
          value={cityFilter}
          onChange={(e) => setCityFilter(e.target.value)}
          aria-label="Фильтр по городу"
          className="px-4 py-2.5 rounded-xl bg-[#16161a] border border-white/10 text-sm text-white focus:outline-none focus:border-[#FFDB4D] cursor-pointer"
        >
          {cities.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>

        <select
          value={genreFilter}
          onChange={(e) => setGenreFilter(e.target.value)}
          aria-label="Фильтр по жанру"
          className="px-4 py-2.5 rounded-xl bg-[#16161a] border border-white/10 text-sm text-white focus:outline-none focus:border-[#FFDB4D] cursor-pointer"
        >
          {genres.map((g) => (
            <option key={g} value={g}>
              {g}
            </option>
          ))}
        </select>
      </div>

      {filteredConcerts.length === 0 ? (
        <div className="rounded-2xl bg-white/[0.04] border border-white/[0.06] p-10 text-center">
          <Ticket className="w-10 h-10 text-zinc-500 mx-auto mb-3" />
          <p className="text-base font-bold text-white mb-1">Концерты не найдены</p>
          <p className="text-sm text-zinc-400 mb-4">Попробуйте сбросить фильтры города или жанра</p>
          <button
            type="button"
            onClick={() => {
              setCityFilter('Все города');
              setGenreFilter('Все жанры');
              setSearchQuery('');
            }}
            className="px-4 py-2 rounded-full bg-[#FFDB4D] text-black text-xs font-bold cursor-pointer"
          >
            Сбросить фильтры
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {filteredConcerts.map((concert) => {
            const bm = concertBookmarks[concert.id];
            return (
              <article
                key={concert.id}
                className="rounded-2xl bg-[#141416] border border-white/[0.07] overflow-hidden flex flex-col hover:border-white/20 transition-colors"
              >
                <button
                  type="button"
                  onClick={() => openConcertDetails(concert)}
                  className="relative h-44 w-full text-left cursor-pointer group overflow-hidden"
                >
                  <MediaArtwork
                    src={concert.coverUrl}
                    alt={concert.title}
                    className="w-full h-full group-hover:scale-105 transition-transform duration-300"
                    rounded="rounded-none"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/35 to-transparent p-4 flex flex-col justify-end">
                    <p className="text-xs text-[#FFDB4D] font-semibold">
                      {concert.date} · {concert.time} · {concert.genre}
                    </p>
                    <h2 className="text-lg font-extrabold text-white truncate">{concert.artistName}</h2>
                  </div>
                </button>

                <div className="p-4 flex-1 flex flex-col justify-between gap-4">
                  <div>
                    <button
                      type="button"
                      onClick={() => openConcertDetails(concert)}
                      className="text-sm font-bold text-white hover:underline text-left cursor-pointer"
                    >
                      {concert.title}
                    </button>
                    <p className="flex items-center gap-1.5 text-xs text-zinc-400 mt-1.5">
                      <MapPin className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {concert.city}, {concert.venue}
                      </span>
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.06]">
                    <span className="text-xs font-bold text-zinc-200 tabular-nums">
                      от {concert.priceFrom.toLocaleString('ru-RU')} ₽
                    </span>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => toggleStatus(concert.id, 'interested')}
                        aria-pressed={bm?.status === 'interested'}
                        className={`flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                          bm?.status === 'interested'
                            ? 'bg-white text-black'
                            : 'bg-white/[0.08] text-zinc-300 hover:bg-white/[0.15]'
                        }`}
                      >
                        <Star className="w-3.5 h-3.5" />
                        <span>Интересует</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => toggleStatus(concert.id, 'going')}
                        aria-pressed={bm?.status === 'going'}
                        className={`flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                          bm?.status === 'going'
                            ? 'bg-[#FFDB4D] text-black'
                            : 'bg-white/[0.08] text-white hover:bg-white/[0.15]'
                        }`}
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Пойду</span>
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Concert Detail Modal */}
      {activeConcert && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={activeConcert.title}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md p-4"
          onClick={() => setActiveConcert(null)}
        >
          <div
            className="w-full max-w-[620px] max-h-[90vh] overflow-y-auto rounded-3xl bg-[#151519] border border-white/12 p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 mb-5">
              <div className="flex items-center gap-4">
                <MediaArtwork
                  src={activeConcert.coverUrl}
                  alt={activeConcert.artistName}
                  className="w-20 h-20"
                  rounded="rounded-2xl"
                />
                <div>
                  <p className="text-xs font-bold text-[#FFDB4D] uppercase tracking-wider">
                    {activeConcert.genre}
                  </p>
                  <h3 className="text-xl font-extrabold text-white">{activeConcert.artistName}</h3>
                  <p className="text-sm text-zinc-300">{activeConcert.title}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveConcert(null)}
                aria-label="Закрыть подробности концерта"
                className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-5">
              <div className="rounded-xl bg-white/[0.04] border border-white/[0.06] p-3 text-xs">
                <p className="text-zinc-400 mb-1 flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-[#FFDB4D]" />
                  <span>Дата и время</span>
                </p>
                <p className="font-semibold text-white">
                  {activeConcert.date} в {activeConcert.time}
                </p>
              </div>
              <div className="rounded-xl bg-white/[0.04] border border-white/[0.06] p-3 text-xs">
                <p className="text-zinc-400 mb-1 flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-[#FFDB4D]" />
                  <span>Площадка</span>
                </p>
                <p className="font-semibold text-white">
                  {activeConcert.city}, {activeConcert.venue}
                </p>
                <p className="text-zinc-400 mt-0.5">{activeConcert.address}</p>
              </div>
            </div>

            <p className="text-sm text-zinc-300 leading-relaxed mb-4">{activeConcert.description}</p>

            <div className="mb-5">
              <p className="text-xs font-bold text-zinc-400 uppercase tracking-wider mb-2">Лайнап</p>
              <p className="text-sm text-white">{activeConcert.lineup.join(' · ')}</p>
            </div>

            <div className="pt-4 border-t border-white/[0.08]">
              <div className="flex items-center justify-between mb-3">
                <h4 className="text-sm font-bold text-white">Топ-треки артиста</h4>
                {artistTopTracks.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setQueueAndPlay(artistTopTracks, 0)}
                    className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#FFDB4D] text-black text-xs font-bold cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>Слушать все</span>
                  </button>
                )}
              </div>

              {tracksLoading ? (
                <p className="text-xs text-zinc-400 py-3">Загружаем треки артиста...</p>
              ) : (
                <div className="space-y-1">
                  {artistTopTracks.map((t, idx) => (
                    <TrackRow key={t.id} track={t} index={idx} queue={artistTopTracks} />
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
