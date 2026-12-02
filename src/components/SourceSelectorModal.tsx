import React, { useEffect, useState } from 'react';
import { X, RefreshCw, Settings, Link2, CheckCircle2, AlertTriangle } from 'lucide-react';
import { usePlayerStore } from '../store/usePlayerStore';
import {
  getSourcesStatusApi,
  resolvePlaybackApi,
  setManualYouTubeOverrideApi,
} from '../api/musicClient';
import { audioEngine } from '../audio/AudioEngine';
import { formatDuration } from '../utils/formatters';
import { getEffectiveSource } from './SourceBadge';
import type { Track } from '../types/music';

type TierOption = {
  id: 'auto' | 'local' | 'youtube' | 'soundcloud' | 'jiosaavn' | 'audius' | 'preview';
  title: string;
  desc: string;
};

const TIERS: TierOption[] = [
  {
    id: 'auto',
    title: 'Авто (Concurrent Race)',
    desc: 'Локально/Кэш → Параллельно YouTube · SoundCloud · JioSaavn 320k · Audius → Превью',
  },
  {
    id: 'local',
    title: 'Приоритет 1 · Локальная папка / Кэш',
    desc: 'Искать файл на диске сервера или в аудиокэше',
  },
  {
    id: 'youtube',
    title: 'Приоритет 2 · YouTube Music (youtubei.js / yt-dlp)',
    desc: 'Студийная аудиодорожка в M4A/WebM через bounded-range прокси или кэш',
  },
  {
    id: 'soundcloud',
    title: 'Приоритет 3 · SoundCloud (Полный)',
    desc: 'Полный MP3/M4A-поток без ключей через серверный прокси и ffmpeg-кэш',
  },
  {
    id: 'jiosaavn',
    title: 'Приоритет 4 · JioSaavn (320 kbps AAC)',
    desc: 'Быстрый студийный 320k AAC/MP4 поток через серверный прокси',
  },
  {
    id: 'audius',
    title: 'Приоритет 5 · Audius (Полный MP3)',
    desc: 'Прямой поток полной длительности с api.audius.co',
  },
  {
    id: 'preview',
    title: 'Приоритет 6 · Превью 30с',
    desc: 'Короткий фрагмент из метаданных Deezer/iTunes',
  },
];

export function SourceSelectorModal() {
  const isOpen = usePlayerStore((s) => s.isSourceModalOpen);
  const track = usePlayerStore((s) => s.sourceModalTrack);
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const allowYoutube = usePlayerStore((s) => s.appSettings.enableYoutubeFallback !== false);
  const setSourceModalOpen = usePlayerStore((s) => s.setSourceModalOpen);
  const setSettingsOpen = usePlayerStore((s) => s.setSettingsOpen);
  const patchTrackResolution = usePlayerStore((s) => s.patchTrackResolution);
  const showToast = usePlayerStore((s) => s.showToast);

  const [ytInput, setYtInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [serverYoutubeError, setServerYoutubeError] = useState<string | undefined>(undefined);

  useEffect(() => {
    if (!isOpen) return;
    void getSourcesStatusApi().then((st) => {
      setServerYoutubeError(st?.youtubeError);
    });
  }, [isOpen, track?.id]);

  if (!isOpen || !track) return null;

  const activeSource = getEffectiveSource(track);
  const displayFallbackReason = track.fallbackReason || serverYoutubeError;

  const applyResolution = async (
    preferredSource: 'auto' | 'local' | 'youtube' | 'soundcloud' | 'jiosaavn' | 'audius' | 'preview'
  ) => {
    setBusy(true);
    try {
      const res = await resolvePlaybackApi({
        artist: track.artist,
        title: track.title,
        previewUrl: track.previewUrl || (track.source === 'deezer' || track.source === 'itunes' ? track.audioUrl : ''),
        duration: track.duration,
        allowYoutube,
        youtubeVideoId: track.youtubeVideoId,
        preferredSource,
      });
      if (!res) {
        showToast('Не удалось сменить источник');
        return;
      }

      const patch: Partial<Track> = {
        resolvedSource: res.resolvedSource,
        audioUrl: res.audioUrl,
        duration: res.duration,
        youtubeVideoId: res.youtubeVideoId,
        youtubeTitle: res.youtubeTitle,
        youtubeCandidates: res.youtubeCandidates,
        audiusId: res.audiusId,
        soundcloudId: res.soundcloudId,
        jiosaavnId: res.jiosaavnId,
        localServerId: res.localServerId,
        navidromeId: res.navidromeId,
        cacheTrackKey: res.cacheTrackKey,
        fallbackReason: res.fallbackReason,
      };
      patchTrackResolution(track.id, patch);

      void getSourcesStatusApi().then((st) => {
        setServerYoutubeError(st?.youtubeError);
      });

      if (currentTrack?.id === track.id) {
        const updatedTrack: Track = { ...track, ...patch };
        void audioEngine.loadAndPlay(updatedTrack, isPlaying, 0);
      }
      showToast(`Источник обновлён: ${res.resolvedSource}`);
    } finally {
      setBusy(false);
    }
  };

  const handleBindYoutube = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ytInput.trim()) return;
    setBusy(true);
    try {
      const bindRes = await setManualYouTubeOverrideApi({
        artist: track.artist,
        title: track.title,
        youtubeUrlOrId: ytInput.trim(),
      });
      if (bindRes.error) {
        showToast(bindRes.error);
        return;
      }
      setYtInput('');
      await applyResolution('youtube');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Источник аудиопотока"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md p-4"
      onClick={() => setSourceModalOpen(false)}
    >
      <div
        className="w-full max-w-[520px] rounded-2xl bg-[#141418] border border-white/10 p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="min-w-0">
            <h2 className="text-[18px] font-bold text-white truncate">Источник аудиопотока</h2>
            <p className="text-xs text-zinc-400 truncate mt-0.5">
              {track.artist} — {track.title} · {formatDuration(track.duration)}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setSourceModalOpen(false)}
            aria-label="Закрыть окно источников"
            className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="rounded-xl bg-white/[0.04] border border-white/[0.08] p-3 mb-4 text-xs text-zinc-300 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div>
              <span className="text-zinc-400">Текущий источник: </span>
              <span className="font-bold text-[#FFDB4D] uppercase">{activeSource}</span>
              {track.youtubeTitle && (
                <p className="text-[11px] text-zinc-400 mt-0.5 truncate max-w-[340px]">
                  {track.youtubeTitle}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                setSourceModalOpen(false);
                setSettingsOpen(true);
              }}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-white font-semibold cursor-pointer shrink-0"
            >
              <Settings className="w-3.5 h-3.5" />
              <span>Диагностика</span>
            </button>
          </div>

          {displayFallbackReason && activeSource !== 'youtube' && activeSource !== 'cache' && activeSource !== 'local' && (
            <div
              data-testid="fallback-reason-banner"
              className="flex items-start gap-2 rounded-lg bg-amber-500/10 border border-amber-400/25 px-2.5 py-2 text-[11px] text-amber-200"
            >
              <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <span className="font-semibold">Причина переключения YouTube: </span>
                <span className="text-amber-100/90 break-words">{displayFallbackReason}</span>
              </div>
            </div>
          )}
        </div>

        <div className="space-y-2 mb-5">
          {TIERS.map((tier) => {
            const isSelected = activeSource === tier.id;
            return (
              <button
                key={tier.id}
                type="button"
                disabled={busy}
                onClick={() => void applyResolution(tier.id)}
                className={`w-full flex items-center justify-between gap-3 p-3 rounded-xl border text-left transition-colors cursor-pointer disabled:opacity-50 ${
                  isSelected
                    ? 'bg-[#FFDB4D]/10 border-[#FFDB4D]/40'
                    : 'bg-white/[0.03] hover:bg-white/[0.07] border-white/[0.06]'
                }`}
              >
                <div className="min-w-0">
                  <p className="text-[13px] font-semibold text-white">{tier.title}</p>
                  <p className="text-[11px] text-zinc-400">{tier.desc}</p>
                </div>
                {isSelected ? (
                  <CheckCircle2 className="w-4 h-4 text-[#FFDB4D] shrink-0" />
                ) : (
                  <RefreshCw className={`w-4 h-4 text-zinc-500 shrink-0 ${busy ? 'animate-spin' : ''}`} />
                )}
              </button>
            );
          })}
        </div>

        <form onSubmit={handleBindYoutube} className="space-y-2">
          <label htmlFor="manual-yt-input" className="block text-xs font-semibold text-zinc-300">
            Указать ссылку YouTube / YouTube Music вручную (кэшируется через yt-dlp)
          </label>
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Link2 className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                id="manual-yt-input"
                type="text"
                value={ytInput}
                onChange={(e) => setYtInput(e.target.value)}
                placeholder="https://music.youtube.com/watch?v=..."
                className="w-full pl-8 pr-3 py-2 rounded-lg bg-black/50 border border-white/10 text-xs text-white focus:outline-none focus:border-[#FFDB4D]"
              />
            </div>
            <button
              type="submit"
              disabled={busy || !ytInput.trim()}
              className="px-4 py-2 rounded-lg bg-[#FFDB4D] hover:bg-[#ffe374] disabled:opacity-40 text-black text-xs font-bold cursor-pointer"
            >
              Загрузить
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
