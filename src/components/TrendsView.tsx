import React, { useEffect, useMemo, useState } from 'react';
import { Play, ListPlus, Sparkles } from 'lucide-react';
import { NEW_RELEASES_ALBUMS, SEED_CHART, SEED_TRACKS } from '../data/seedCatalog';
import { fetchChartsApi } from '../api/musicClient';
import { useLibraryStore } from '../store/useLibraryStore';
import { usePlayerStore } from '../store/usePlayerStore';
import { createCoverDataUrl } from '../utils/coverArt';
import { shuffleArray } from '../utils/formatters';
import type { Album, ChartEntry, Playlist } from '../types/music';
import { MediaArtwork } from './MediaArtwork';
import { TrackRow } from './TrackRow';
import { DetailViews } from './DetailViews';

export function TrendsView() {
  const selectedAlbum = usePlayerStore((s) => s.selectedAlbum);
  const selectedArtist = usePlayerStore((s) => s.selectedArtist);
  const selectedPlaylist = usePlayerStore((s) => s.selectedPlaylist);
  const selectedGenre = usePlayerStore((s) => s.selectedGenre);
  const openAlbum = usePlayerStore((s) => s.openAlbum);
  const openPlaylist = usePlayerStore((s) => s.openPlaylist);
  const setQueueAndPlay = usePlayerStore((s) => s.setQueueAndPlay);
  const showToast = usePlayerStore((s) => s.showToast);

  const likedTracks = useLibraryStore((s) => s.likedTracks);
  const history = useLibraryStore((s) => s.history);
  const localTracks = useLibraryStore((s) => s.localTracks);
  const createPlaylist = useLibraryStore((s) => s.createPlaylist);

  const [chart, setChart] = useState<ChartEntry[]>(SEED_CHART);
  const [albums, setAlbums] = useState<Album[]>(NEW_RELEASES_ALBUMS);

  useEffect(() => {
    fetchChartsApi().then((data) => {
      if (data.chart.length > 0) setChart(data.chart);
      if (data.albums.length > 0) setAlbums(data.albums);
    });
  }, []);

  // Personal Daily Mixes derived locally from likes, history, and chart
  const personalMixes = useMemo<Playlist[]>(() => {
    const historyTracks = history.map((h) => h.track);
    const chartTracks = chart.map((c) => c.track);
    const pool = [...likedTracks, ...historyTracks, ...localTracks, ...chartTracks, ...SEED_TRACKS];
    const dedup = Array.from(new Map(pool.map((t) => [t.id, t])).values());

    const dayMix = dedup.slice(0, 12);
    const dejaVuMix = historyTracks.length > 0 ? historyTracks.slice(0, 12) : shuffleArray(SEED_TRACKS);
    const premiereMix = chartTracks.slice(0, 12);
    const stashMix =
      likedTracks.length > 0 ? shuffleArray(likedTracks).slice(0, 12) : shuffleArray(dedup).slice(0, 12);

    const pickMixCover = (tracks: typeof dedup, fallbackUrl: string) => {
      const firstReal = tracks.find(
        (t) => t.coverUrl && !t.coverUrl.startsWith('data:image/svg')
      )?.coverUrl;
      return firstReal || fallbackUrl;
    };

    return [
      {
        id: 'mix-day',
        title: 'Плейлист дня',
        description: 'Собран на основе ваших лайков и истории',
        coverUrl: pickMixCover(
          dayMix,
          createCoverDataUrl('Плейлист дня', 'Персональный микс', ['#FFDB4D', '#F97316', '#431407'], 1)
        ),
        trackIds: dayMix.map((t) => t.id),
        tracks: dayMix,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        isSystem: true,
      },
      {
        id: 'mix-dejavu',
        title: 'Дежавю',
        description: 'Знакомые треки, к которым приятно вернуться',
        coverUrl: pickMixCover(
          dejaVuMix,
          createCoverDataUrl('Дежавю', 'Из вашей истории', ['#38BDF8', '#6366F1', '#1E1B4B'], 2)
        ),
        trackIds: dejaVuMix.map((t) => t.id),
        tracks: dejaVuMix,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        isSystem: true,
      },
      {
        id: 'mix-premiere',
        title: 'Премьера',
        description: 'Свежие хиты и лидеры чарта',
        coverUrl: pickMixCover(
          premiereMix,
          createCoverDataUrl('Премьера', 'Главные новинки', ['#EC4899', '#9333EA', '#1E1B4B'], 3)
        ),
        trackIds: premiereMix.map((t) => t.id),
        tracks: premiereMix,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        isSystem: true,
      },
      {
        id: 'mix-stash',
        title: 'Тайник',
        description: 'Неочевидные находки и любимые треки',
        coverUrl: pickMixCover(
          stashMix,
          createCoverDataUrl('Тайник', 'Скрытые жемчужины', ['#34D399', '#059669', '#064E3B'], 4)
        ),
        trackIds: stashMix.map((t) => t.id),
        tracks: stashMix,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        isSystem: true,
      },
    ];
  }, [likedTracks, history, localTracks, chart]);

  if (selectedAlbum || selectedArtist || selectedPlaylist || selectedGenre) {
    return <DetailViews />;
  }

  const chartTracks = chart.map((c) => c.track);

  return (
    <div className="px-6 pt-6 pb-36 md:px-8 md:pt-8 md:pb-28 max-w-[1400px] mx-auto space-y-10">
      <header>
        <h1 className="text-3xl font-extrabold text-white tracking-tight">Для вас и Тренды</h1>
        <p className="text-sm text-zinc-400 mt-1">
          Персональные миксы, актуальный чарт и свежие альбомы
        </p>
      </header>

      {/* Personal Mixes */}
      <section>
        <div className="flex items-center gap-2 mb-4">
          <Sparkles className="w-5 h-5 text-[#FFDB4D]" />
          <h2 className="text-xl font-bold text-white">Собрано для вас</h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {personalMixes.map((mix) => {
            const realCovers = Array.from(
              new Set(
                (mix.tracks || [])
                  .map((t) => t.coverUrl)
                  .filter((url) => Boolean(url) && !url.startsWith('data:image/svg'))
              )
            ).slice(0, 4);

            return (
              <div
                key={mix.id}
                className="group rounded-2xl bg-[#141416] border border-white/[0.06] p-4 hover:bg-[#1a1a1f] transition-colors flex flex-col"
              >
                <div className="relative mb-3">
                  <button
                    type="button"
                    onClick={() => openPlaylist(mix)}
                    className="w-full block cursor-pointer"
                  >
                    {realCovers.length >= 2 ? (
                      <div
                        data-testid={`mix-collage-${mix.id}`}
                        className="w-full aspect-square rounded-xl overflow-hidden grid grid-cols-2 grid-rows-2 gap-0.5 bg-zinc-900"
                      >
                        {[0, 1, 2, 3].map((slot) => (
                          <MediaArtwork
                            key={slot}
                            src={realCovers[slot % realCovers.length]}
                            alt={`${mix.title} — обложка ${slot + 1}`}
                            className="w-full h-full min-w-0 min-h-0"
                            rounded="rounded-none"
                            sizeHint="sm"
                          />
                        ))}
                      </div>
                    ) : (
                      <MediaArtwork
                        src={realCovers[0] || mix.coverUrl}
                        alt={mix.title}
                        className="w-full aspect-square"
                        rounded="rounded-xl"
                      />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (mix.tracks?.length) setQueueAndPlay(mix.tracks, 0);
                    }}
                    aria-label={`Включить ${mix.title}`}
                    className="absolute bottom-3 right-3 w-11 h-11 rounded-full bg-[#FFDB4D] text-black flex items-center justify-center shadow-lg hover:scale-105 transition-transform cursor-pointer"
                  >
                    <Play className="w-5 h-5 fill-current translate-x-[1px]" />
                  </button>
                </div>
              <button
                type="button"
                onClick={() => openPlaylist(mix)}
                className="text-left text-base font-bold text-white hover:underline cursor-pointer"
              >
                {mix.title}
              </button>
              <p className="text-xs text-zinc-400 mt-1 flex-1">{mix.description}</p>
              <button
                type="button"
                onClick={async () => {
                  const saved = await createPlaylist(mix.title, mix.description, mix.tracks || []);
                  showToast(`Плейлист «${saved.title}» сохранён в Коллекцию`);
                }}
                className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-[#FFDB4D] hover:underline cursor-pointer self-start"
              >
                <ListPlus className="w-3.5 h-3.5" />
                <span>Сохранить как плейлист</span>
              </button>
            </div>
            );
          })}
        </div>
      </section>

      {/* New Releases */}
      <section>
        <h2 className="text-xl font-bold text-white mb-4">Новые релизы</h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
          {albums.slice(0, 12).map((alb) => (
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
              <p className="text-sm font-semibold text-white truncate">{alb.title}</p>
              <p className="text-xs text-zinc-400 truncate">{alb.artist}</p>
            </button>
          ))}
        </div>
      </section>

      {/* Top Chart */}
      <section>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-xl font-bold text-white">Чарт</h2>
          <button
            type="button"
            onClick={() => setQueueAndPlay(chartTracks, 0)}
            className="flex items-center gap-2 px-4 py-2 rounded-full bg-[#FFDB4D] hover:bg-[#ffe374] text-black text-xs font-bold cursor-pointer"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>Слушать весь чарт</span>
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-6 gap-y-1">
          {chart.map((entry, idx) => (
            <TrackRow
              key={entry.track.id}
              track={entry.track}
              index={idx}
              delta={entry.delta}
              queue={chartTracks}
            />
          ))}
        </div>
      </section>
    </div>
  );
}
