import React from 'react';
import {
  HardDrive,
  Database,
  Server,
  Radio,
  Music,
  Clock,
  Podcast,
  Waves,
  Sparkles,
} from 'lucide-react';
import type { ResolvedPlaybackSource, Track } from '../types/music';
import { usePlayerStore } from '../store/usePlayerStore';

export function getEffectiveSource(track: Track | null): ResolvedPlaybackSource {
  if (!track) return 'none';
  if (track.resolvedSource && track.resolvedSource in SOURCE_META) return track.resolvedSource;
  if (track.isPodcastEpisode || track.source === 'podcast') return 'podcast';
  if (track.source === 'local') return 'local';
  if (track.source === 'navidrome') return 'navidrome';
  if (track.source === 'hifi') return 'hifi';
  if (track.source === 'yandex') return 'yandex';
  if (track.source === 'audius') return 'audius';
  if (track.source === 'soundcloud') return 'soundcloud';
  if (track.source === 'jiosaavn') return 'jiosaavn';
  if (track.source === 'youtube') return 'youtube';
  if (track.duration > 45 || !track.previewUrl) return 'none';
  return 'preview';
}

const SOURCE_META: Record<
  ResolvedPlaybackSource,
  { label: string; colorClass: string; Icon: React.ComponentType<{ className?: string }> }
> = {
  local: {
    label: 'Локально',
    colorClass: 'text-emerald-300 border-emerald-400/25 bg-emerald-500/10',
    Icon: HardDrive,
  },
  cache: {
    label: 'Кэш (Студия)',
    colorClass: 'text-sky-300 border-sky-400/25 bg-sky-500/10',
    Icon: Database,
  },
  hifi: {
    label: 'HiFi · Lossless',
    colorClass: 'text-emerald-200 border-emerald-400/30 bg-emerald-500/15',
    Icon: Sparkles,
  },
  yandex: {
    label: 'Яндекс Музыка',
    colorClass: 'text-yellow-300 border-yellow-400/30 bg-yellow-500/15',
    Icon: Music,
  },
  youtube: {
    label: 'YouTube Music',
    colorClass: 'text-amber-300 border-amber-400/25 bg-amber-500/10',
    Icon: Music,
  },
  navidrome: {
    label: 'Navidrome',
    colorClass: 'text-violet-300 border-violet-400/25 bg-violet-500/10',
    Icon: Server,
  },
  audius: {
    label: 'Audius · Полный',
    colorClass: 'text-purple-300 border-purple-400/25 bg-purple-500/10',
    Icon: Radio,
  },
  soundcloud: {
    label: 'SoundCloud · Полный',
    colorClass: 'text-orange-300 border-orange-400/25 bg-orange-500/10',
    Icon: Radio,
  },
  jiosaavn: {
    label: 'JioSaavn · 320k',
    colorClass: 'text-teal-300 border-teal-400/25 bg-teal-500/10',
    Icon: Radio,
  },
  preview: {
    label: 'Превью 30с',
    colorClass: 'text-zinc-300 border-white/15 bg-white/[0.06]',
    Icon: Clock,
  },
  podcast: {
    label: 'Подкаст',
    colorClass: 'text-cyan-300 border-cyan-400/25 bg-cyan-500/10',
    Icon: Podcast,
  },
  none: {
    label: 'Определяется',
    colorClass: 'text-zinc-400 border-white/10 bg-white/[0.04]',
    Icon: Waves,
  },
};

export function SourceBadge({
  track,
  compact = false,
}: {
  track: Track | null;
  compact?: boolean;
}) {
  const setSourceModalOpen = usePlayerStore((s) => s.setSourceModalOpen);
  if (!track) return null;

  const src = getEffectiveSource(track);
  const meta = SOURCE_META[src] || SOURCE_META.preview;
  const Icon = meta.Icon;
  const techDetails = [
    track.codec,
    track.bitrateKbps ? `${track.bitrateKbps} kbps` : '',
    track.resolvedLatencyMs ? `${track.resolvedLatencyMs} мс` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <button
      type="button"
      onClick={() => setSourceModalOpen(true, track)}
      data-testid="source-badge"
      title={`Источник аудио: ${meta.label}${techDetails ? ` (${techDetails})` : ''}. Нажмите для выбора или диагностики`}
      className={`inline-flex items-center gap-1.5 rounded-full border backdrop-blur-md transition-opacity hover:opacity-100 opacity-90 cursor-pointer whitespace-nowrap ${
        compact ? 'px-2 py-0.5 text-[10px]' : 'px-2.5 py-1 text-[11px]'
      } font-semibold ${meta.colorClass}`}
    >
      <Icon className={compact ? 'w-3 h-3 shrink-0' : 'w-3.5 h-3.5 shrink-0'} />
      <span>{meta.label}</span>
    </button>
  );
}
