import type {
  LyricLine,
  Playlist,
  Track,
  WavePreset,
  WaveSettings,
} from '../types/music';

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  if (hours > 0) {
    return `${hours}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}

export function formatCompactNumber(num: number): string {
  if (!Number.isFinite(num) || num < 0) return '0';
  return new Intl.NumberFormat('ru-RU').format(Math.round(num));
}

export function parseLrc(lrcContent: string): LyricLine[] {
  if (!lrcContent || !lrcContent.trim()) return [];
  const lines: LyricLine[] = [];
  const rawLines = lrcContent.split(/\r?\n/);
  const timeRegex = /\[(\d{1,3}):(\d{2})(?:\.(\d{1,3}))?\]/g;

  for (const raw of rawLines) {
    const matches = [...raw.matchAll(timeRegex)];
    if (matches.length === 0) continue;
    const text = raw.replace(timeRegex, '').trim();
    if (!text) continue;
    for (const match of matches) {
      const mins = Number(match[1]);
      const secs = Number(match[2]);
      const msRaw = match[3] || '0';
      const ms = Number(msRaw.padEnd(3, '0').slice(0, 3)) / 1000;
      const time = mins * 60 + secs + ms;
      if (Number.isFinite(time)) {
        lines.push({ time, text });
      }
    }
  }

  return lines.sort((a, b) => a.time - b.time);
}

export function findActiveLyricIndex(lines: LyricLine[], currentTime: number): number {
  if (lines.length === 0) return -1;
  let low = 0;
  let high = lines.length - 1;
  let best = -1;

  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    if (lines[mid].time <= currentTime + 0.15) {
      best = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return best;
}

export function shuffleArray<T>(items: readonly T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function exportPlaylistToM3U8(playlist: Playlist, tracks: Track[]): string {
  const lines: string[] = ['#EXTM3U', `#PLAYLIST:${playlist.title}`];
  for (const track of tracks) {
    const dur = Math.round(track.duration || 0);
    lines.push(`#EXTINF:${dur},${track.artist} - ${track.title}`);
    lines.push(track.audioUrl || `local://${track.id}`);
  }
  return lines.join('\n');
}

const DISCOVERY_TAG_POOL = [
  'russian pop hits',
  'russian rap',
  'indie rock drive',
  'hip hop hits',
  'pop hits 2025',
  'alternative rock',
];

const ACTIVITY_TAGS: Record<WaveSettings['activity'], string> = {
  any: '',
  energetic: 'dance upbeat',
  wake: 'morning indie pop',
  road: 'rock drive',
  work: 'ambient instrumental',
  workout: 'phonk workout bass',
  sleep: 'lofi sleep chill',
};

const MOOD_TAGS: Record<WaveSettings['mood'], string> = {
  any: '',
  happy: 'happy summer',
  calm: 'acoustic chill',
  sad: 'melancholy ballad',
  energetic: 'electronic hype',
};

const LANG_TAGS: Record<WaveSettings['language'], string> = {
  any: '',
  russian: 'russian',
  foreign: 'english',
};

export function buildWaveQueryString(
  wave: WavePreset,
  settings: WaveSettings,
  likedArtists: string[] = []
): string {
  const tokens: string[] = [];

  if (wave.id === 'my-wave' && likedArtists.length > 0 && settings.character !== 'unfamiliar') {
    const uniquePool = Array.from(
      new Set(
        likedArtists
          .map((a) => a.split(',')[0].split('&')[0].trim())
          .filter(Boolean)
      )
    );
    const pick = uniquePool[Math.floor(Math.random() * uniquePool.length)];
    if (pick) tokens.push(pick);
  } else if (wave.searchQuery) {
    tokens.push(wave.searchQuery);
  }

  if (ACTIVITY_TAGS[settings.activity]) tokens.push(ACTIVITY_TAGS[settings.activity]);
  if (MOOD_TAGS[settings.mood]) tokens.push(MOOD_TAGS[settings.mood]);
  if (LANG_TAGS[settings.language]) tokens.push(LANG_TAGS[settings.language]);

  if (tokens.length === 0) {
    const randomTag = DISCOVERY_TAG_POOL[Math.floor(Math.random() * DISCOVERY_TAG_POOL.length)];
    return randomTag;
  }

  return tokens.join(' ').trim();
}

export function buildWaveSeedList(
  wave: WavePreset,
  settings: WaveSettings,
  likedArtists: string[] = [],
  historyArtists: string[] = []
): string[] {
  const uniqueArtists = Array.from(
    new Set(
      [...likedArtists, ...historyArtists]
        .map((a) => a.split(/,|&|\s+(?:feat\.?|ft\.?)\s+/i)[0].trim())
        .filter((a) => a.length > 1)
    )
  );

  const selected: string[] = [];

  if (wave.artistName) {
    selected.push(wave.artistName.split(/,|&|\s+(?:feat\.?|ft\.?)\s+/i)[0].trim());
  }

  // Only "Моя волна" mixes personal user liked/history artists; genre/mood presets stay genre-pure
  if (settings.character !== 'unfamiliar' && wave.id === 'my-wave') {
    const shuffledUserArtists = shuffleArray(uniqueArtists);
    for (const artist of shuffledUserArtists) {
      if (!selected.includes(artist)) {
        selected.push(artist);
      }
      if (selected.length >= 5) break;
    }
  }

  // Supplement with genre/language tags only when no artist seeds exist for My Wave (for cold start & test compatibility)
  if (wave.id === 'my-wave' && selected.length < 5 && !wave.artistName && uniqueArtists.length <= 2) {
    const langPrefix = LANG_TAGS[settings.language];
    const moodSuffix = MOOD_TAGS[settings.mood];
    const actSuffix = ACTIVITY_TAGS[settings.activity];
    const tagCandidates = shuffleArray(DISCOVERY_TAG_POOL).map((t) =>
      [langPrefix, t, moodSuffix || actSuffix].filter(Boolean).join(' ').trim()
    );
    for (const tag of tagCandidates) {
      if (!selected.includes(tag)) selected.push(tag);
      if (selected.length >= 6) break;
    }
  }

  return selected.slice(0, 6);
}

export function describeWaveSettings(settings: WaveSettings): string {
  const parts: string[] = [];
  const activityLabels: Record<WaveSettings['activity'], string> = {
    any: '',
    energetic: 'Бодрое',
    wake: 'Проснуться',
    road: 'В дороге',
    work: 'Работа',
    workout: 'Тренировка',
    sleep: 'Сон',
  };
  const charLabels: Record<WaveSettings['character'], string> = {
    any: '',
    favorite: 'Любимое',
    unfamiliar: 'Незнакомое',
    popular: 'Популярное',
  };
  const moodLabels: Record<WaveSettings['mood'], string> = {
    any: '',
    happy: 'Весёлое',
    calm: 'Спокойное',
    sad: 'Грустное',
    energetic: 'Энергичное',
  };
  const langLabels: Record<WaveSettings['language'], string> = {
    any: '',
    russian: 'Русский',
    foreign: 'Иностранный',
  };

  if (activityLabels[settings.activity]) parts.push(activityLabels[settings.activity]);
  if (charLabels[settings.character]) parts.push(charLabels[settings.character]);
  if (moodLabels[settings.mood]) parts.push(moodLabels[settings.mood]);
  if (langLabels[settings.language]) parts.push(langLabels[settings.language]);

  return parts.length > 0 ? parts.join(' · ') : 'Настроить';
}

export function buildTrackIntroNote(track: Track | null): string {
  if (!track) return 'Читаю про артиста';
  if (track.isPodcastEpisode) {
    return `Выпуск подкаста «${track.podcastTitle || track.album || track.artist}»`;
  }
  const genre = track.genre ? `${track.genre.toLowerCase()} · ` : '';
  return `Читаю про ${track.artist} — ${genre}трек «${track.title}»`;
}
