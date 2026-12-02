import React, { useEffect, useState } from 'react';
import {
  Search,
  Play,
  Pause,
  RotateCcw,
  RotateCw,
  Moon,
  ArrowLeft,
  BookOpen,
} from 'lucide-react';
import { CURATED_PODCASTS } from '../data/seedCatalog';
import { fetchPodcastEpisodesApi, searchPodcastsApi } from '../api/musicClient';
import { useLibraryStore } from '../store/useLibraryStore';
import { usePlayerStore, type SleepTimerMode } from '../store/usePlayerStore';
import { audioEngine } from '../audio/AudioEngine';
import { formatDuration } from '../utils/formatters';
import type { PodcastEpisode, PodcastShow, Track } from '../types/music';
import { MediaArtwork } from './MediaArtwork';

const SPEEDS = [0.75, 1, 1.25, 1.5, 2];

export function PodcastsView() {
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const currentTime = usePlayerStore((s) => s.currentTime);
  const playbackRate = usePlayerStore((s) => s.playbackRate);
  const sleepTimerMode = usePlayerStore((s) => s.sleepTimerMode);

  const playTrack = usePlayerStore((s) => s.playTrack);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const setPlaybackRate = usePlayerStore((s) => s.setPlaybackRate);
  const setSleepTimer = usePlayerStore((s) => s.setSleepTimer);

  const podcastProgress = useLibraryStore((s) => s.podcastProgress);

  const [query, setQuery] = useState('');
  const [shows, setShows] = useState<PodcastShow[]>(CURATED_PODCASTS);
  const [selectedShow, setSelectedShow] = useState<PodcastShow | null>(null);
  const [episodes, setEpisodes] = useState<PodcastEpisode[]>([]);
  const [loadingShows, setLoadingShows] = useState(false);
  const [loadingEpisodes, setLoadingEpisodes] = useState(false);

  useEffect(() => {
    if (!query.trim()) {
      setShows(CURATED_PODCASTS);
      return;
    }
    setLoadingShows(true);
    const timer = window.setTimeout(async () => {
      const res = await searchPodcastsApi(query.trim());
      setShows(res);
      setLoadingShows(false);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [query]);

  const handleOpenShow = async (show: PodcastShow) => {
    setSelectedShow(show);
    setLoadingEpisodes(true);
    const eps = await fetchPodcastEpisodesApi(show);
    setEpisodes(eps);
    setLoadingEpisodes(false);
  };

  const episodeToTrack = (ep: PodcastEpisode): Track => ({
    id: `ep-${ep.id}`,
    title: ep.title,
    artist: ep.showTitle,
    album: ep.showTitle,
    duration: ep.duration || 1800,
    coverUrl: ep.coverUrl,
    audioUrl: ep.audioUrl,
    source: 'podcast',
    isPodcastEpisode: true,
    podcastTitle: ep.showTitle,
    episodeGuid: ep.id,
    description: ep.description,
  });

  const handlePlayEpisode = (ep: PodcastEpisode, allEps: PodcastEpisode[]) => {
    const tracks = allEps.map(episodeToTrack);
    const idx = Math.max(0, allEps.findIndex((e) => e.id === ep.id));
    const saved = podcastProgress[`ep-${ep.id}`];
    playTrack(tracks[idx], tracks, idx);
    if (saved && saved.position > 5 && saved.position < saved.duration - 10) {
      window.setTimeout(() => audioEngine.seek(saved.position), 250);
    }
  };

  const continueList = Object.values(podcastProgress)
    .filter((p) => p.position > 3 && !p.completed)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 6);

  return (
    <div className="px-6 pt-6 pb-36 md:px-8 md:pt-8 md:pb-28 max-w-[1400px] mx-auto space-y-8">
      <header className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold text-white tracking-tight">Книги и подкасты</h1>
          <p className="text-sm text-zinc-400 mt-1">
            Полноразмерные выпуски из RSS-лент, скорость, таймер сна и сохранение позиции
          </p>
        </div>

        {/* Podcast Speed & Sleep Controls */}
        <div className="flex flex-wrap items-center gap-2 bg-[#141416] border border-white/[0.08] rounded-2xl p-2">
          <div className="flex items-center gap-1 pr-2 border-r border-white/10">
            <button
              type="button"
              onClick={() => audioEngine.seek(Math.max(0, currentTime - 15))}
              aria-label="Назад 15 секунд"
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg hover:bg-white/[0.08] text-xs font-semibold text-zinc-200 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>-15с</span>
            </button>
            <button
              type="button"
              onClick={() => audioEngine.seek(currentTime + 30)}
              aria-label="Вперёд 30 секунд"
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg hover:bg-white/[0.08] text-xs font-semibold text-zinc-200 cursor-pointer"
            >
              <RotateCw className="w-3.5 h-3.5" />
              <span>+30с</span>
            </button>
          </div>

          <div className="flex items-center gap-1 pr-2 border-r border-white/10">
            {SPEEDS.map((spd) => (
              <button
                key={spd}
                type="button"
                onClick={() => setPlaybackRate(spd)}
                className={`px-2 py-1 rounded-lg text-xs font-mono-tabular cursor-pointer ${
                  playbackRate === spd
                    ? 'bg-[#FFDB4D] text-black font-bold'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                {spd}x
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 pl-1">
            <Moon className="w-3.5 h-3.5 text-[#FFDB4D]" />
            <select
              value={sleepTimerMode}
              onChange={(e) => setSleepTimer(e.target.value as SleepTimerMode)}
              aria-label="Таймер сна"
              className="bg-transparent text-xs font-semibold text-zinc-200 focus:outline-none cursor-pointer"
            >
              <option value="off" className="bg-[#16161a]">Таймер выкл</option>
              <option value="15m" className="bg-[#16161a]">15 минут</option>
              <option value="30m" className="bg-[#16161a]">30 минут</option>
              <option value="60m" className="bg-[#16161a]">60 минут</option>
              <option value="end_of_track" className="bg-[#16161a]">До конца выпуска</option>
            </select>
          </div>
        </div>
      </header>

      {/* Search */}
      <div className="relative max-w-xl">
        <Search className="w-4 h-4 text-zinc-400 absolute left-4 top-1/2 -translate-y-1/2" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Найти подкаст или аудиокнигу..."
          aria-label="Поиск подкастов и аудиокниг"
          className="w-full h-11 pl-11 pr-4 rounded-full bg-white/[0.08] border border-white/10 text-sm text-white placeholder:text-zinc-400 focus:outline-none focus:border-[#FFDB4D]"
        />
      </div>

      {/* Continue Listening */}
      {!selectedShow && continueList.length > 0 && (
        <section>
          <h2 className="text-lg font-bold text-white mb-3">Продолжить слушать</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {continueList.map((item) => {
              const pct = item.duration > 0 ? Math.min(100, (item.position / item.duration) * 100) : 0;
              return (
                <button
                  key={item.episodeId}
                  type="button"
                  onClick={() => {
                    const track: Track = {
                      id: item.episodeId,
                      title: item.episodeTitle,
                      artist: item.showTitle,
                      duration: item.duration,
                      coverUrl: item.coverUrl,
                      audioUrl: item.audioUrl,
                      source: 'podcast',
                      isPodcastEpisode: true,
                      podcastTitle: item.showTitle,
                    };
                    playTrack(track, [track], 0);
                    window.setTimeout(() => audioEngine.seek(item.position), 250);
                  }}
                  className="flex items-center gap-3 p-3 rounded-2xl bg-[#141416] border border-white/[0.07] hover:bg-[#1c1c21] text-left cursor-pointer"
                >
                  <MediaArtwork
                    src={item.coverUrl}
                    alt={item.episodeTitle}
                    className="w-12 h-12"
                    rounded="rounded-xl"
                    sizeHint="sm"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-white truncate">{item.episodeTitle}</p>
                    <p className="text-[11px] text-zinc-400 truncate">{item.showTitle}</p>
                    <div className="mt-1.5 h-1 rounded-full bg-white/10 overflow-hidden">
                      <div className="h-full bg-[#FFDB4D]" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {selectedShow ? (
        /* Show Detail + RSS Episodes */
        <section>
          <button
            type="button"
            onClick={() => setSelectedShow(null)}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-white/[0.08] hover:bg-white/[0.14] text-xs font-semibold text-white mb-6 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Ко всем подкастам</span>
          </button>

          <div className="flex flex-col sm:flex-row gap-6 items-start sm:items-end mb-8">
            <MediaArtwork
              src={selectedShow.coverUrl}
              alt={selectedShow.title}
              className="w-40 h-40 shadow-2xl"
              rounded="rounded-2xl"
              sizeHint="lg"
            />
            <div>
              <p className="text-xs font-semibold text-[#FFDB4D] uppercase tracking-wider mb-1">
                {selectedShow.genre}
              </p>
              <h2 className="text-2xl sm:text-3xl font-extrabold text-white mb-1">
                {selectedShow.title}
              </h2>
              <p className="text-sm text-zinc-400">{selectedShow.author}</p>
            </div>
          </div>

          {loadingEpisodes ? (
            <div className="space-y-2">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="h-16 rounded-xl bg-white/[0.05] animate-pulse" />
              ))}
            </div>
          ) : episodes.length === 0 ? (
            <div className="rounded-2xl bg-white/[0.04] p-8 text-center">
              <BookOpen className="w-8 h-8 text-zinc-500 mx-auto mb-2" />
              <p className="text-sm text-zinc-300">
                Не удалось загрузить выпуски из RSS-ленты. Попробуйте другой подкаст.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {episodes.map((ep) => {
                const isCurrent = currentTrack?.id === `ep-${ep.id}`;
                const saved = podcastProgress[`ep-${ep.id}`];
                return (
                  <div
                    key={ep.id}
                    className={`flex items-center gap-4 p-3.5 rounded-2xl border transition-colors ${
                      isCurrent
                        ? 'bg-[#FFDB4D]/10 border-[#FFDB4D]/30'
                        : 'bg-[#141416] border-white/[0.06] hover:bg-[#1a1a1f]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => (isCurrent ? togglePlay() : handlePlayEpisode(ep, episodes))}
                      aria-label={isCurrent && isPlaying ? 'Пауза' : `Слушать ${ep.title}`}
                      className="w-11 h-11 rounded-full bg-[#FFDB4D] text-black flex items-center justify-center shrink-0 cursor-pointer hover:scale-105 transition-transform"
                    >
                      {isCurrent && isPlaying ? (
                        <Pause className="w-4 h-4 fill-current" />
                      ) : (
                        <Play className="w-4 h-4 fill-current translate-x-[1px]" />
                      )}
                    </button>

                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-white truncate">{ep.title}</p>
                      <p className="text-xs text-zinc-400 line-clamp-1 mt-0.5">{ep.description}</p>
                      {saved && saved.position > 5 && (
                        <p className="text-[11px] text-[#FFDB4D] mt-1 font-mono-tabular">
                          Прослушано {formatDuration(saved.position)} из {formatDuration(ep.duration)}
                        </p>
                      )}
                    </div>

                    <span className="text-xs font-mono-tabular text-zinc-400 shrink-0">
                      {formatDuration(ep.duration)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      ) : (
        /* Shows Grid */
        <section>
          <h2 className="text-xl font-bold text-white mb-4">
            {query.trim() ? 'Результаты поиска' : 'Подборки и шоу'}
          </h2>
          {loadingShows ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-5">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="aspect-square rounded-2xl bg-white/[0.05] animate-pulse" />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-5">
              {shows.map((show) => (
                <button
                  key={show.id}
                  type="button"
                  onClick={() => handleOpenShow(show)}
                  className="text-left group cursor-pointer"
                >
                  <MediaArtwork
                    src={show.coverUrl}
                    alt={show.title}
                    className="w-full aspect-square mb-2.5 group-hover:scale-[1.02] transition-transform"
                    rounded="rounded-2xl"
                  />
                  <p className="text-sm font-bold text-white truncate">{show.title}</p>
                  <p className="text-xs text-zinc-400 truncate">{show.author}</p>
                </button>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
