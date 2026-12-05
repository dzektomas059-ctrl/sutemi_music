import React, { useEffect, useState } from 'react';
import { X, Play, ExternalLink, Sparkles, Mic2 } from 'lucide-react';
import { usePlayerStore } from '../store/usePlayerStore';
import { isElectronDesktop } from '../utils/desktopWindow';
import { fetchArtistApi, fetchArtistBioApi, fetchLyricsApi } from '../api/musicClient';
import type { Artist, ArtistBio, LyricsResult } from '../types/music';
import { MediaArtwork } from './MediaArtwork';
import { formatDuration } from '../utils/formatters';

export function ArtistBioDrawer() {
  const isOpen = usePlayerStore((s) => s.isArtistPanelOpen);
  const setOpen = usePlayerStore((s) => s.setArtistPanelOpen);
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const playTrack = usePlayerStore((s) => s.playTrack);

  const [bio, setBio] = useState<ArtistBio | null>(null);
  const [artistData, setArtistData] = useState<Artist | null>(null);
  const [lyrics, setLyrics] = useState<LyricsResult | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!isOpen || !currentTrack) return;
    let cancelled = false;
    setLoading(true);
    Promise.all([
      fetchArtistBioApi(currentTrack.artist),
      fetchArtistApi(currentTrack.artistId, currentTrack.artist),
      fetchLyricsApi(currentTrack.artist, currentTrack.title),
    ]).then(([bioRes, artRes, lyrRes]) => {
      if (cancelled) return;
      setBio(bioRes);
      setArtistData(artRes);
      setLyrics(lyrRes);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen, currentTrack?.id]);

  if (!isOpen || !currentTrack) return null;

  const isDesktopApp = isElectronDesktop();

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Информация об артисте ${currentTrack.artist}`}
      className={`fixed ${isDesktopApp ? 'top-9' : 'top-0'} left-0 right-0 bottom-0 z-50 flex justify-end bg-black/65 backdrop-blur-sm`}
      onClick={() => setOpen(false)}
    >
      <div
        className="w-full max-w-[460px] h-full bg-[#121215] border-l border-white/10 overflow-y-auto p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-5">
          <div className="flex items-center gap-2 text-[#FFDB4D]">
            <Sparkles className="w-4 h-4" />
            <span className="text-xs font-bold uppercase tracking-wider">Читаю про артиста</span>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Закрыть панель артиста"
            className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Artist header */}
        <div className="flex items-center gap-4 mb-6">
          <MediaArtwork
            src={bio?.thumbnailUrl || artistData?.pictureUrl || currentTrack.coverUrl}
            alt={currentTrack.artist}
            className="w-20 h-20"
            rounded="rounded-full"
            palette={currentTrack.palette}
          />
          <div className="min-w-0 flex-1">
            <h3 className="text-xl font-extrabold text-white truncate">{currentTrack.artist}</h3>
            <p className="text-xs text-zinc-400 mt-1">
              Сейчас играет: <span className="text-zinc-200">{currentTrack.title}</span>
            </p>
          </div>
        </div>

        {loading ? (
          <div className="space-y-3 py-6">
            <div className="h-4 bg-white/10 rounded animate-pulse w-3/4" />
            <div className="h-4 bg-white/10 rounded animate-pulse w-full" />
            <div className="h-4 bg-white/10 rounded animate-pulse w-5/6" />
          </div>
        ) : (
          <div className="space-y-6">
            {/* Wikipedia bio */}
            <section>
              <div className="flex items-center justify-between mb-2">
                <h4 className="text-sm font-bold text-white">Биография</h4>
                {bio?.wikiUrl && (
                  <a
                    href={bio.wikiUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center gap-1 text-xs text-[#FFDB4D] hover:underline"
                  >
                    <span>{bio.source}</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
              <p className="text-sm text-zinc-300 leading-relaxed">
                {bio?.summary ||
                  `${currentTrack.artist} — исполнитель, чьи треки сочетают выразительный вокал и современное звучание. Композиция «${currentTrack.title}» входит в актуальную ротацию вашей Моей волны.`}
              </p>
            </section>

            {/* Top Tracks */}
            {artistData?.topTracks && artistData.topTracks.length > 0 && (
              <section>
                <h4 className="text-sm font-bold text-white mb-3">Популярные треки</h4>
                <div className="space-y-1.5">
                  {artistData.topTracks.slice(0, 6).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => playTrack(t, artistData.topTracks)}
                      className="w-full flex items-center gap-3 p-2 rounded-xl hover:bg-white/[0.06] text-left group cursor-pointer"
                    >
                      <div className="relative shrink-0">
                        <MediaArtwork
                          src={t.coverUrl}
                          alt={t.title}
                          className="w-10 h-10"
                          rounded="rounded-lg"
                          sizeHint="sm"
                        />
                        <span className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center rounded-lg">
                          <Play className="w-4 h-4 text-[#FFDB4D] fill-current" />
                        </span>
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-white truncate">{t.title}</p>
                        <p className="text-[11px] text-zinc-400 truncate">{t.album || t.artist}</p>
                      </div>
                      <span className="text-[11px] font-mono-tabular text-zinc-500">
                        {formatDuration(t.duration)}
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {/* Related Artists */}
            {artistData?.relatedArtists && artistData.relatedArtists.length > 0 && (
              <section>
                <h4 className="text-sm font-bold text-white mb-3">Похожие артисты</h4>
                <div className="flex flex-wrap gap-2">
                  {artistData.relatedArtists.slice(0, 6).map((rel) => (
                    <button
                      key={rel.id}
                      type="button"
                      onClick={() => {
                        setOpen(false);
                        usePlayerStore.getState().openArtist(rel);
                        usePlayerStore.getState().setActiveSection('trends');
                      }}
                      className="flex items-center gap-2 px-2.5 py-1.5 rounded-full bg-white/[0.07] hover:bg-white/[0.14] text-xs text-white cursor-pointer"
                    >
                      <MediaArtwork
                        src={rel.pictureUrl}
                        alt={rel.name}
                        className="w-5 h-5"
                        rounded="rounded-full"
                        sizeHint="sm"
                      />
                      <span>{rel.name}</span>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {/* Lyrics snippet */}
            {(lyrics?.synced.length || lyrics?.plain) && (
              <section>
                <div className="flex items-center gap-2 mb-2">
                  <Mic2 className="w-4 h-4 text-[#FFDB4D]" />
                  <h4 className="text-sm font-bold text-white">Текст песни «{currentTrack.title}»</h4>
                </div>
                <div className="rounded-xl bg-black/40 border border-white/[0.06] p-3.5 max-h-56 overflow-y-auto text-xs text-zinc-300 leading-relaxed whitespace-pre-wrap">
                  {lyrics.synced.length > 0
                    ? lyrics.synced.map((l) => l.text).join('\n')
                    : lyrics.plain}
                </div>
              </section>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
