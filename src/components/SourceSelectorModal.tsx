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
  id:
    | 'auto'
    | 'local'
    | 'hifi'
    | 'yandex'
    | 'youtube'
    | 'soundcloud'
    | 'jiosaavn'
    | 'audius'
    | 'preview';
  title: string;
  desc: string;
};

const TIERS: TierOption[] = [
  {
    id: 'auto',
    title: 'Авто (Concurrent Race)',
    desc: 'Локально/Кэш → HiFi FLAC · Яндекс · YouTube · SoundCloud · JioSaavn 320k · Audius → Превью',
  },
  {
    id: 'local',
    title: 'Приоритет 1 · Локальная папка / Кэш',
    desc: 'Искать файл на диске сервера или в аудиокэше',
  },
  {
    id: 'hifi',
    title: 'Приоритет 2 · HiFi Lossless (FLAC Mirrors)',
    desc: 'Студийный FLAC/M4A 16-bit lossless по ISRC или точному совпадению через зеркала HiFi',
  },
  {
    id: 'yandex',
    title: 'Приоритет 3 · Яндекс Музыка (OAuth)',
    desc: 'Официальный поток до 320 kbps при подключённом OAuth-токене в настройках',
  },
  {
    id: 'youtube',
    title: 'Приоритет 4 · YouTube Music (youtubei.js / Piped / yt-dlp)',
    desc: 'Аудиодорожка в M4A/WebM через Innertube, Piped, Invidious или yt-dlp',
  },
  {
    id: 'soundcloud',
    title: 'Приоритет 5 · SoundCloud (Полный)',
    desc: 'Полный MP3/M4A-поток без ключей через серверный прокси и ffmpeg-кэш',
  },
  {
    id: 'jiosaavn',
    title: 'Приоритет 6 · JioSaavn (320 kbps AAC)',
    desc: 'Быстрый студийный 320k AAC/MP4 поток через серверный прокси',
  },
  {
    id: 'audius',
    title: 'Приоритет 7 · Audius (Полный MP3)',
    desc: 'Прямой поток полной длительности с api.audius.co',
  },
  {
    id: 'preview',
    title: 'Приоритет 8 · Превью 30с',
    desc: 'Короткий фрагмент из метаданных Deezer/iTunes',
  },
];

const DIAG_STATUS_STYLE: Record<string, string> = {
  ok: 'text-emerald-300 bg-emerald-500/15 border-emerald-400/25',
  fail: 'text-rose-300 bg-rose-500/15 border-rose-400/25',
  timeout: 'text-amber-300 bg-amber-500/15 border-amber-400/25',
  skip: 'text-zinc-400 bg-white/5 border-white/10',
};

export function SourceSelectorModal() {
  const isOpen = usePlayerStore((s) => s.isSourceModalOpen);
  const track = usePlayerStore((s) => s.sourceModalTrack);
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const allowYoutube = usePlayerStore((s) => s.appSettings.enableYoutubeFallback !== false);
  const enablePreviewFallback = usePlayerStore(
    (s) => s.appSettings.enablePreviewFallback !== false
  );
  const preferHighQualityStream = usePlayerStore(
    (s) => s.appSettings.preferHighQualityStream !== false
  );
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
    preferredSource:
      | 'auto'
      | 'local'
      | 'hifi'
      | 'yandex'
      | 'youtube'
      | 'soundcloud'
      | 'jiosaavn'
      | 'audius'
      | 'preview'
  ) => {
    setBusy(true);
    try {
      const res = await resolvePlaybackApi({
        artist: track.artist,
        title: track.title,
        previewUrl:
          track.previewUrl ||
          (track.source === 'deezer' || track.source === 'itunes' ? track.audioUrl : ''),
        duration: track.duration,
        allowYoutube,
        youtubeVideoId: track.youtubeVideoId,
        isrc: track.isrc,
        yandexId: track.yandexId,
        enablePreviewFallback: preferredSource === 'preview' ? true : enablePreviewFallback,
        preferredQuality: preferHighQualityStream ? 'lossless' : 'high',
        preferredSource,
      });
      if (!res || res.resolvedSource === 'none' || !res.audioUrl) {
        if (res?.providerDiagnostics) {
          patchTrackResolution(track.id, {
            providerDiagnostics: res.providerDiagnostics,
            fallbackReason: res.fallbackReason || res.error,
          });
        }
        showToast(res?.error || 'Не удалось сменить источник');
        return;
      }

      const patch: Partial<Track> = {
        resolvedSource: res.resolvedSource,
        audioUrl: res.audioUrl,
        duration: res.duration > 0 ? res.duration : track.duration,
        youtubeVideoId: res.youtubeVideoId,
        youtubeTitle: res.youtubeTitle,
        youtubeCandidates: res.youtubeCandidates,
        audiusId: res.audiusId,
        soundcloudId: res.soundcloudId,
        jiosaavnId: res.jiosaavnId,
        hifiId: res.hifiId,
        yandexId: res.yandexId,
        localServerId: res.localServerId,
        navidromeId: res.navidromeId,
        cacheTrackKey: res.cacheTrackKey,
        bitrateKbps: res.bitrateKbps,
        codec: res.codec,
        resolvedLatencyMs: res.resolvedLatencyMs,
        providerDiagnostics: res.providerDiagnostics,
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
        className="w-full max-w-[540px] max-h-[88vh] overflow-y-auto rounded-2xl bg-[#141418] border border-white/10 p-6 shadow-2xl"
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
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-zinc-400">Текущий источник:</span>
                <span className="font-bold text-[#FFDB4D] uppercase">{activeSource}</span>
                {(track.codec || track.bitrateKbps || track.resolvedLatencyMs !== undefined) && (
                  <span className="text-[11px] font-mono-tabular text-zinc-300 bg-white/10 px-2 py-0.5 rounded">
                    {[
                      track.codec ? track.codec.toUpperCase() : null,
                      track.bitrateKbps ? `${track.bitrateKbps} kbps` : null,
                      typeof track.resolvedLatencyMs === 'number'
                        ? `${track.resolvedLatencyMs} мс`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                )}
              </div>
              {track.youtubeTitle && (
                <p className="text-[11px] text-zinc-400 mt-0.5 truncate max-w-[350px]">
                  {track.youtubeTitle}
                </p>
              )}
              {track.isrc && (
                <p className="text-[10px] font-mono-tabular text-zinc-500 mt-0.5">
                  ISRC: {track.isrc}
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

          {displayFallbackReason &&
            activeSource !== 'youtube' &&
            activeSource !== 'cache' &&
            activeSource !== 'local' &&
            activeSource !== 'hifi' && (
              <div
                data-testid="fallback-reason-banner"
                className="flex items-start gap-2 rounded-lg bg-amber-500/10 border border-amber-400/25 px-2.5 py-2 text-[11px] text-amber-200"
              >
                <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <span className="font-semibold">Причина переключения: </span>
                  <span className="text-amber-100/90 break-words">{displayFallbackReason}</span>
                </div>
              </div>
            )}

          {track.providerDiagnostics && track.providerDiagnostics.length > 0 && (
            <div className="pt-1.5 border-t border-white/[0.06]">
              <p className="text-[10px] uppercase tracking-wider text-zinc-500 mb-1.5">
                Телеметрия подбора ({track.providerDiagnostics.length})
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {track.providerDiagnostics.map((entry, idx) => (
                  <div
                    key={`${entry.provider}-${idx}`}
                    className={`flex items-center justify-between gap-2 px-2 py-1 rounded-md border text-[11px] ${
                      DIAG_STATUS_STYLE[entry.status] || DIAG_STATUS_STYLE.skip
                    }`}
                  >
                    <span className="font-semibold truncate">{entry.provider}</span>
                    <span className="font-mono-tabular shrink-0 text-[10px]">
                      {entry.status.toUpperCase()} · {entry.latencyMs}мс
                    </span>
                  </div>
                ))}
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
