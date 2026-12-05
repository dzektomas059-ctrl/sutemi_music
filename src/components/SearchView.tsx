import React, { useEffect, useRef, useState } from 'react';
import { Search, X, ChevronRight, Heart, Play, Sparkles, Clock } from 'lucide-react';
import {
  CURATED_PLAYLISTS,
  GENRE_HUBS,
  NEW_RELEASES_ALBUMS,
  SEARCH_PROMPT_CHIPS,
  SEED_CHART,
} from '../data/seedCatalog';
import { fetchChartsApi, searchMusicStreamApi } from '../api/musicClient';
import { useLibraryStore } from '../store/useLibraryStore';
import { usePlayerStore } from '../store/usePlayerStore';
import { formatCompactNumber } from '../utils/formatters';
import type { Album, Artist, ChartEntry, Playlist, PodcastShow, Track } from '../types/music';
import { MediaArtwork } from './MediaArtwork';
import { TrackRow } from './TrackRow';
import { DetailViews } from './DetailViews';

type SearchTab = 'all' | 'tracks' | 'artists' | 'albums' | 'playlists' | 'podcasts';
type IdleTab = 'popular' | 'history';

export function SearchView() {
  const selectedAlbum = usePlayerStore((s) => s.selectedAlbum);
  const selectedArtist = usePlayerStore((s) => s.selectedArtist);
  const selectedPlaylist = usePlayerStore((s) => s.selectedPlaylist);
  const selectedGenre = usePlayerStore((s) => s.selectedGenre);
  const openAlbum = usePlayerStore((s) => s.openAlbum);
  const openArtist = usePlayerStore((s) => s.openArtist);
  const openPlaylist = usePlayerStore((s) => s.openPlaylist);
  const openGenre = usePlayerStore((s) => s.openGenre);
  const setActiveSection = usePlayerStore((s) => s.setActiveSection);
  const setQueueAndPlay = usePlayerStore((s) => s.setQueueAndPlay);

  const localTracks = useLibraryStore((s) => s.localTracks);
  const searchHistory = useLibraryStore((s) => s.searchHistory);
  const addSearchQuery = useLibraryStore((s) => s.addSearchQuery);
  const removeSearchQuery = useLibraryStore((s) => s.removeSearchQuery);
  const clearSearchHistory = useLibraryStore((s) => s.clearSearchHistory);

  const [query, setQuery] = useState('');
  const [idleTab, setIdleTab] = useState<IdleTab>('popular');
  const [searchTab, setSearchTab] = useState<SearchTab>('all');
  const [loading, setLoading] = useState(false);
  const [enriching, setEnriching] = useState(false);

  const [results, setResults] = useState<{
    tracks: Track[];
    artists: Artist[];
    albums: Album[];
    playlists: Playlist[];
    podcasts: PodcastShow[];
  }>({ tracks: [], artists: [], albums: [], playlists: [], podcasts: [] });

  const [chart, setChart] = useState<ChartEntry[]>(SEED_CHART);
  const [newReleases, setNewReleases] = useState<Album[]>(NEW_RELEASES_ALBUMS);
  const inputRef = useRef<HTMLInputElement>(null);
  const activeAbortRef = useRef<AbortController | null>(null);
  const localTracksRef = useRef<Track[]>(localTracks);
  localTracksRef.current = localTracks;

  useEffect(() => {
    fetchChartsApi().then((data) => {
      if (data.chart.length > 0) setChart(data.chart);
      if (data.albums.length > 0) setNewReleases(data.albums);
    });
  }, []);

  useEffect(() => {
    const handler = (e: Event) => {
      if ((e as CustomEvent).type === 'ym-focus-search') {
        inputRef.current?.focus();
      }
    };
    window.addEventListener('ym-focus-search', handler);
    return () => window.removeEventListener('ym-focus-search', handler);
  }, []);

  useEffect(() => {
    activeAbortRef.current?.abort();
    const trimmed = query.trim();
    if (!trimmed) {
      setResults({ tracks: [], artists: [], albums: [], playlists: [], podcasts: [] });
      setLoading(false);
      setEnriching(false);
      return;
    }

    const qLower = trimmed.toLowerCase();
    const matchedLocal = localTracksRef.current.filter(
      (t) =>
        t.title.toLowerCase().includes(qLower) ||
        t.artist.toLowerCase().includes(qLower) ||
        (t.album || '').toLowerCase().includes(qLower)
    );

    if (matchedLocal.length > 0) {
      setResults((prev) => ({
        ...prev,
        tracks: matchedLocal,
      }));
    }

    setLoading(matchedLocal.length === 0);
    setEnriching(true);

    const ctrl = new AbortController();
    activeAbortRef.current = ctrl;

    const timer = window.setTimeout(async () => {
      if (ctrl.signal.aborted) return;
      await searchMusicStreamApi(trimmed, {
        signal: ctrl.signal,
        onUpdate: (bundle) => {
          if (ctrl.signal.aborted) return;
          const seenIds = new Set(matchedLocal.map((t) => t.id));
          const mergedTracks = [
            ...matchedLocal,
            ...(bundle.tracks || []).filter((t) => !seenIds.has(t.id)),
          ];
          setResults({
            tracks: mergedTracks,
            artists: bundle.artists || [],
            albums: bundle.albums || [],
            playlists: bundle.playlists || [],
            podcasts: bundle.podcasts || [],
          });
          setLoading(false);
          setEnriching(bundle.phase !== 'complete');
        },
      });

      if (!ctrl.signal.aborted) {
        setLoading(false);
        setEnriching(false);
        void addSearchQuery(trimmed);
      }
    }, 140);

    return () => {
      window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [query]);

  if (selectedAlbum || selectedArtist || selectedPlaylist || selectedGenre) {
    return <DetailViews />;
  }

  const chartTracks = chart.map((c) => c.track);

  return (
    <div className="px-6 pt-6 pb-36 md:px-8 md:pt-8 md:pb-28 max-w-[1400px] mx-auto">
      {/* Search Bar matching Screenshot 2 */}
      <div className="relative mb-4">
        <Search className="w-5 h-5 text-zinc-400 absolute left-5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          ref={inputRef}
          type="text"
          role="searchbox"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Что вы чувствуете или ищете?"
          aria-label="Поиск музыки, артистов, альбомов и подкастов"
          className="w-full h-12 pl-13 pr-12 rounded-full bg-white/[0.08] border border-white/[0.08] text-[15px] text-white placeholder:text-zinc-400 focus:outline-none focus:bg-white/[0.12] focus:border-white/25 transition-colors"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            aria-label="Очистить поиск"
            className="absolute right-4 top-1/2 -translate-y-1/2 p-1.5 text-zinc-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Quick Prompt Chips */}
      <div className="flex items-center gap-3 overflow-x-auto pb-3 mb-5">
        <span className="w-8 h-8 rounded-full bg-gradient-to-tr from-[#FFDB4D] via-pink-500 to-purple-600 flex items-center justify-center shrink-0">
          <Sparkles className="w-4 h-4 text-white" />
        </span>
        {SEARCH_PROMPT_CHIPS.map((chip) => (
          <button
            key={chip.id}
            type="button"
            onClick={() => setQuery(chip.query)}
            className="px-3 py-1.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.1] text-[12px] text-zinc-300 hover:text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            {chip.label}
          </button>
        ))}
      </div>

      {query.trim() ? (
        /* Active Search Results */
        <div>
          <div className="flex flex-wrap items-center gap-2 mb-6">
            {(
              [
                { id: 'all', label: 'Всё' },
                { id: 'tracks', label: `Треки (${results.tracks.length})` },
                { id: 'artists', label: `Артисты (${results.artists.length})` },
                { id: 'albums', label: `Альбомы (${results.albums.length})` },
                { id: 'playlists', label: `Плейлисты (${results.playlists.length})` },
                { id: 'podcasts', label: `Подкасты и книги (${results.podcasts.length})` },
              ] as { id: SearchTab; label: string }[]
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSearchTab(tab.id)}
                className={`px-4 py-1.5 rounded-full text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  searchTab === tab.id
                    ? 'bg-white text-black'
                    : 'bg-white/[0.08] text-zinc-300 hover:bg-white/[0.14]'
                }`}
              >
                {tab.label}
              </button>
            ))}
            {enriching && !loading && (
              <span className="text-[11px] text-zinc-400 ml-1 animate-pulse">
                Уточняем каталог...
              </span>
            )}
          </div>

          {loading ? (
            <div className="space-y-3 py-8">
              {[1, 2, 3, 4].map((n) => (
                <div key={n} className="h-14 rounded-xl bg-white/[0.05] animate-pulse" />
              ))}
            </div>
          ) : (
            <div className="space-y-8">
              {(searchTab === 'all' || searchTab === 'tracks') && results.tracks.length > 0 && (
                <section>
                  <h2 className="text-lg font-bold text-white mb-3">Треки</h2>
                  <div className="space-y-1">
                    {results.tracks.slice(0, searchTab === 'all' ? 8 : 30).map((t, idx) => (
                      <TrackRow key={t.id} track={t} index={idx} queue={results.tracks} />
                    ))}
                  </div>
                </section>
              )}

              {(searchTab === 'all' || searchTab === 'artists') && results.artists.length > 0 && (
                <section>
                  <h2 className="text-lg font-bold text-white mb-3">Артисты</h2>
                  <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-4">
                    {results.artists.map((art) => (
                      <button
                        key={art.id}
                        type="button"
                        onClick={() => openArtist(art)}
                        className="text-center group cursor-pointer"
                      >
                        <MediaArtwork
                          src={art.pictureUrl}
                          alt={art.name}
                          fallbackQuery={art.name}
                          className="w-full aspect-square mb-2 group-hover:scale-[1.03] transition-transform"
                          rounded="rounded-full"
                        />
                        <p className="text-sm font-semibold text-white truncate">{art.name}</p>
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {(searchTab === 'all' || searchTab === 'albums') && results.albums.length > 0 && (
                <section>
                  <h2 className="text-lg font-bold text-white mb-3">Альбомы</h2>
                  <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-4">
                    {results.albums.map((alb) => (
                      <button
                        key={alb.id}
                        type="button"
                        onClick={() => openAlbum(alb)}
                        className="text-left group cursor-pointer"
                      >
                        <MediaArtwork
                          src={alb.coverUrl}
                          alt={alb.title}
                          fallbackQuery={`${alb.artist} ${alb.title}`}
                          className="w-full aspect-square mb-2 group-hover:scale-[1.02] transition-transform"
                          rounded="rounded-xl"
                        />
                        <p className="text-sm font-semibold text-white truncate">{alb.title}</p>
                        <p className="text-xs text-zinc-400 truncate">{alb.artist}</p>
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {(searchTab === 'all' || searchTab === 'playlists') && results.playlists.length > 0 && (
                <section>
                  <h2 className="text-lg font-bold text-white mb-3">Плейлисты</h2>
                  <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-4">
                    {results.playlists.map((pl) => (
                      <button
                        key={pl.id}
                        type="button"
                        onClick={() => openPlaylist(pl)}
                        className="text-left group cursor-pointer"
                      >
                        <MediaArtwork
                          src={pl.coverUrl}
                          alt={pl.title}
                          fallbackQuery={pl.title}
                          className="w-full aspect-square mb-2"
                          rounded="rounded-xl"
                        />
                        <p className="text-sm font-semibold text-white truncate">{pl.title}</p>
                        <p className="text-xs text-zinc-400 truncate">{pl.description}</p>
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {(searchTab === 'all' || searchTab === 'podcasts') && results.podcasts.length > 0 && (
                <section>
                  <h2 className="text-lg font-bold text-white mb-3">Подкасты и книги</h2>
                  <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-4">
                    {results.podcasts.map((pod) => (
                      <button
                        key={pod.id}
                        type="button"
                        onClick={() => setActiveSection('podcasts')}
                        className="text-left group cursor-pointer"
                      >
                        <MediaArtwork
                          src={pod.coverUrl}
                          alt={pod.title}
                          className="w-full aspect-square mb-2"
                          rounded="rounded-xl"
                        />
                        <p className="text-sm font-semibold text-white truncate">{pod.title}</p>
                        <p className="text-xs text-zinc-400 truncate">{pod.author}</p>
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {results.tracks.length === 0 &&
                results.artists.length === 0 &&
                results.albums.length === 0 &&
                results.podcasts.length === 0 && (
                  <p className="text-sm text-zinc-400 py-8 text-center">
                    По запросу «{query}» ничего не найдено. Попробуйте изменить запрос.
                  </p>
                )}
            </div>
          )}
        </div>
      ) : (
        /* Idle Discovery View matching Screenshot 2 */
        <div className="space-y-10">
          {/* Tabs: Популярное / История */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIdleTab('popular')}
              className={`px-4 py-1.5 rounded-full text-xs font-semibold cursor-pointer ${
                idleTab === 'popular'
                  ? 'bg-white/[0.14] text-white'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              Популярное
            </button>
            <button
              type="button"
              onClick={() => setIdleTab('history')}
              className={`px-4 py-1.5 rounded-full text-xs font-semibold cursor-pointer ${
                idleTab === 'history'
                  ? 'bg-white/[0.14] text-white'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              История
            </button>
          </div>

          {idleTab === 'history' ? (
            <section>
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-lg font-bold text-white">История поиска</h2>
                {searchHistory.length > 0 && (
                  <button
                    type="button"
                    onClick={clearSearchHistory}
                    className="text-xs text-zinc-400 hover:text-white cursor-pointer"
                  >
                    Очистить всё
                  </button>
                )}
              </div>
              {searchHistory.length === 0 ? (
                <p className="text-sm text-zinc-400">Вы ещё ничего не искали.</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {searchHistory.map((item) => (
                    <div
                      key={item}
                      className="flex items-center gap-1.5 pl-3 pr-2 py-1.5 rounded-full bg-white/[0.08]"
                    >
                      <Clock className="w-3.5 h-3.5 text-zinc-400" />
                      <button
                        type="button"
                        onClick={() => setQuery(item)}
                        className="text-xs font-medium text-white hover:underline cursor-pointer"
                      >
                        {item}
                      </button>
                      <button
                        type="button"
                        onClick={() => removeSearchQuery(item)}
                        aria-label={`Удалить запрос ${item}`}
                        className="p-0.5 text-zinc-400 hover:text-white cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          ) : (
            <>
              {/* Подборки музыки */}
              <section>
                <div className="flex items-center gap-1.5 mb-4">
                  <h2 className="text-xl font-extrabold text-white">Подборки музыки</h2>
                  <ChevronRight className="w-5 h-5 text-zinc-400" />
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-6 gap-5">
                  {GENRE_HUBS.slice(0, 6).map((hub) => (
                    <button
                      key={hub.id}
                      type="button"
                      onClick={() => openGenre(hub)}
                      className="group text-center cursor-pointer"
                    >
                      {/* Stacked card tabs above square */}
                      <div className="mx-4 h-1.5 rounded-t-lg bg-white/15" />
                      <div className="mx-2 h-1.5 rounded-t-lg bg-white/25" />
                      <div
                        className="aspect-square rounded-2xl p-4 flex flex-col justify-between items-start relative overflow-hidden group-hover:scale-[1.02] transition-transform"
                        style={{
                          background: `linear-gradient(135deg, ${hub.colors[0]}, ${hub.colors[1]})`,
                        }}
                      >
                        <span className="w-2.5 h-2.5 rounded-full bg-[#FFDB4D] self-end" />
                        <span className="text-left">
                          <span className="block text-sm font-extrabold text-white">{hub.title}</span>
                          <span className="block text-[11px] text-white/75 mt-0.5">{hub.subtitle}</span>
                        </span>
                      </div>
                      <p className="text-sm font-bold text-white mt-2">{hub.title}</p>
                    </button>
                  ))}
                </div>
              </section>

              {/* Вы могли пропустить */}
              <section>
                <button
                  type="button"
                  onClick={() => setActiveSection('trends')}
                  className="flex items-center gap-1.5 mb-4 group cursor-pointer"
                >
                  <h2 className="text-xl font-extrabold text-white">Вы могли пропустить</h2>
                  <ChevronRight className="w-5 h-5 text-zinc-400 group-hover:translate-x-0.5 transition-transform" />
                </button>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-4">
                  {CURATED_PLAYLISTS.map((pl) => (
                    <button
                      key={pl.id}
                      type="button"
                      onClick={() => openPlaylist(pl)}
                      className="text-left group cursor-pointer"
                    >
                      <div className="relative mb-2">
                        <MediaArtwork
                          src={pl.coverUrl}
                          alt={pl.title}
                          className="w-full aspect-square group-hover:scale-[1.02] transition-transform"
                          rounded="rounded-xl"
                        />
                        <span className="absolute inset-0 rounded-xl bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                          <span className="w-11 h-11 rounded-full bg-[#FFDB4D] text-black flex items-center justify-center">
                            <Play className="w-5 h-5 fill-current translate-x-[1px]" />
                          </span>
                        </span>
                      </div>
                      <p className="text-xs font-bold text-white truncate">{pl.title}</p>
                      <p className="text-[11px] text-zinc-400 flex items-center gap-1 mt-0.5 tabular-nums">
                        <Heart className="w-3 h-3" />
                        <span>{formatCompactNumber(pl.likesCount || 0)}</span>
                      </p>
                    </button>
                  ))}
                </div>
              </section>

              {/* Больше новой музыки */}
              <section>
                <button
                  type="button"
                  onClick={() => setActiveSection('trends')}
                  className="flex items-center gap-1.5 mb-4 group cursor-pointer"
                >
                  <h2 className="text-xl font-extrabold text-white">Больше новой музыки</h2>
                  <ChevronRight className="w-5 h-5 text-zinc-400 group-hover:translate-x-0.5 transition-transform" />
                </button>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-4">
                  {newReleases.slice(0, 6).map((alb) => (
                    <button
                      key={alb.id}
                      type="button"
                      onClick={() => openAlbum(alb)}
                      className="text-left group cursor-pointer"
                    >
                      <div className="relative mb-2">
                        <MediaArtwork
                          src={alb.coverUrl}
                          alt={alb.title}
                          fallbackQuery={`${alb.artist} ${alb.title}`}
                          className="w-full aspect-square group-hover:scale-[1.02] transition-transform"
                          rounded="rounded-xl"
                        />
                      </div>
                      <p className="text-xs font-bold text-white truncate">{alb.title}</p>
                      <p className="text-[11px] text-zinc-400 truncate mt-0.5">{alb.artist}</p>
                    </button>
                  ))}
                </div>
              </section>

              {/* Чарт (2 columns matching Screenshot 2) */}
              <section>
                <button
                  type="button"
                  onClick={() => setActiveSection('trends')}
                  className="flex items-center gap-1.5 mb-4 group cursor-pointer"
                >
                  <h2 className="text-xl font-extrabold text-white">Чарт</h2>
                  <ChevronRight className="w-5 h-5 text-zinc-400 group-hover:translate-x-0.5 transition-transform" />
                </button>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-6 gap-y-1">
                  {chart.slice(0, 8).map((entry, idx) => (
                    <TrackRow
                      key={entry.track.id}
                      track={entry.track}
                      index={idx}
                      delta={entry.delta}
                      queue={chartTracks}
                    />
                  ))}
                </div>
                <div className="mt-4">
                  <button
                    type="button"
                    onClick={() => setQueueAndPlay(chartTracks, 0)}
                    className="inline-flex items-center gap-2 px-5 py-2 rounded-full bg-white/[0.08] hover:bg-white/[0.14] text-xs font-semibold text-white cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5 text-[#FFDB4D] fill-current" />
                    <span>Слушать весь чарт</span>
                  </button>
                </div>
              </section>
            </>
          )}
        </div>
      )}
    </div>
  );
}
