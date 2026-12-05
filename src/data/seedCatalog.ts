import type {
  Album,
  ChartEntry,
  ConcertEvent,
  EqPresetName,
  EqualizerSettings,
  GenreHub,
  Playlist,
  PodcastShow,
  Track,
  WavePreset,
} from '../types/music';
import { createCoverDataUrl } from '../utils/coverArt';

export const EQ_PRESETS: Record<EqPresetName, { label: string; bands: number[] }> = {
  flat: { label: 'Ровный', bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  bass: { label: 'Усиление баса', bands: [6, 5, 4, 2, 0, 0, 1, 2, 2, 1] },
  rock: { label: 'Рок', bands: [4, 3, 2, 0, -1, 0, 2, 4, 4, 3] },
  pop: { label: 'Поп', bands: [-1, 1, 3, 4, 3, 1, -1, 1, 2, 2] },
  electronic: { label: 'Электроника', bands: [5, 4, 2, 0, -2, 1, 2, 4, 5, 4] },
  vocal: { label: 'Вокал', bands: [-3, -2, 0, 2, 4, 5, 4, 2, 0, -1] },
  night: { label: 'Ночной режим', bands: [2, 1, 0, -1, -2, -1, 0, 1, -2, -3] },
  custom: { label: 'Свой', bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
};

export const DEFAULT_EQ_SETTINGS: EqualizerSettings = {
  enabled: true,
  preset: 'flat',
  bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  crossfadeSeconds: 3,
  normalizeVolume: true,
  preampDb: 0,
};

export const WAVE_PRESETS: WavePreset[] = [
  {
    id: 'my-wave',
    title: 'Моя волна',
    subtitle: 'Персональный поток музыки',
    iconType: 'default',
    searchQuery: 'ARTIK & ASTI популярные хиты',
    colors: ['#FFE600', '#EC4899', '#581C87'],
  },
  {
    id: 'wave-rock',
    title: 'Е-е-е, рок!',
    subtitle: 'Драйв и живые гитары',
    iconType: 'rock',
    searchQuery: 'rock alternative indie',
    colors: ['#60A5FA', '#3B82F6', '#1E1B4B'],
  },
  {
    id: 'wave-rap',
    title: 'Йо, рэп',
    subtitle: 'Биты, флоу и бэнгеры',
    iconType: 'rap',
    searchQuery: 'hip hop rap',
    colors: ['#2DD4BF', '#10B981', '#064E3B'],
  },
  {
    id: 'wave-blues',
    title: 'Блюз Восточного Побережья',
    subtitle: 'Глубокий грув и соул',
    iconType: 'blues',
    searchQuery: 'blues soul jazz',
    colors: ['#4ADE80', '#16A34A', '#14532D'],
  },
  {
    id: 'wave-indie',
    title: 'Хочется инди',
    subtitle: 'Лёгкая гитарная атмосфера',
    iconType: 'indie',
    searchQuery: 'indie dream pop',
    colors: ['#60A5FA', '#4F46E5', '#1E1B4B'],
  },
  {
    id: 'wave-artist-morgen',
    title: 'В стиле артиста MORGENSHTERN',
    subtitle: 'Похожие треки и бэнгеры',
    iconType: 'artist',
    artistName: 'MORGENSHTERN',
    searchQuery: 'MORGENSHTERN',
    colors: ['#A1A1AA', '#52525B', '#18181B'],
    avatarUrl: createCoverDataUrl('MORGENSHTERN', 'В стиле артиста', ['#52525B', '#27272A', '#09090B'], 1),
  },
  {
    id: 'wave-artist-daitetank',
    title: 'В стиле артиста Дайте танк (!)',
    subtitle: 'Русский инди-рок и панк',
    iconType: 'artist',
    artistName: 'Дайте танк (!)',
    searchQuery: 'Дайте танк',
    colors: ['#FBBF24', '#F97316', '#431407'],
    avatarUrl: createCoverDataUrl('Дайте танк (!)', 'В стиле артиста', ['#F59E0B', '#D97706', '#451A03'], 2),
  },
  {
    id: 'wave-raspakovka',
    title: 'Кого наградили на «Распаковке 2026»',
    subtitle: 'Спецподборка главных открытий',
    iconType: 'special',
    isSpecial: true,
    searchQuery: 'new hits 2026 pop',
    colors: ['#EC4899', '#A855F7', '#3B0764'],
  },
  {
    id: 'wave-happy',
    title: 'Радостно на душе',
    subtitle: 'Светлый настрой на целый день',
    iconType: 'happy',
    searchQuery: 'happy upbeat summer pop',
    colors: ['#FB923C', '#F59E0B', '#7C2D12'],
  },
  {
    id: 'wave-party',
    title: 'Для вечеринки',
    subtitle: 'Танцпол и яркие хиты',
    iconType: 'party',
    searchQuery: 'dance club house pop',
    colors: ['#EC4899', '#A855F7', '#3B0764'],
  },
  {
    id: 'wave-phonk',
    title: 'Фонк и драйв',
    subtitle: 'Плотный бас и ночная трасса',
    iconType: 'phonk',
    searchQuery: 'phonk drift electronic',
    colors: ['#F43F5E', '#BE123C', '#2E1065'],
  },
  {
    id: 'wave-focus',
    title: 'Для фокуса',
    subtitle: 'Спокойная инструментальная среда',
    iconType: 'focus',
    searchQuery: 'ambient lofi instrumental',
    colors: ['#38BDF8', '#0284C7', '#0C4A6E'],
  },
  {
    id: 'wave-duo',
    title: 'Моя волна на двоих',
    subtitle: 'Смешайте вкусы двух артистов или жанров',
    iconType: 'duo',
    isDuo: true,
    searchQuery: 'electronic pop indie',
    colors: ['#FACC15', '#EC4899', '#4338CA'],
  },
];

export interface WavePresetAnchorConfig {
  russian: string[];
  foreign: string[];
  allowAudius?: boolean;
}

export const WAVE_ANCHOR_ARTISTS: Record<string, WavePresetAnchorConfig> = {
  'my-wave': {
    russian: ['Баста', 'ARTIK & ASTI', 'Zivert', 'Дайте танк (!)', 'MATRANG', 'MORGENSHTERN'],
    foreign: ['The Weeknd', 'Dua Lipa', 'Billie Eilish', 'Arctic Monkeys', 'Travis Scott'],
  },
  'wave-rock': {
    russian: ['Дайте танк (!)', 'Кино', 'Земфира', 'Король и Шут', 'Три дня дождя', 'Мумий Тролль', 'Порнофильмы', 'Би-2'],
    foreign: ['Arctic Monkeys', 'Nirvana', 'Linkin Park', 'Radiohead', 'Muse', 'Queen', 'Deftones', 'Foo Fighters'],
  },
  'wave-rap': {
    russian: [
      'Баста',
      'Скриптонит',
      'MORGENSHTERN',
      'Big Baby Tape',
      'kizaru',
      'Miyagi & Andy Panda',
      'Friendly Thug 52 NGG',
      'Oxxxymiron',
      'MACAN',
      'Платина',
    ],
    foreign: [
      'Travis Scott',
      'Kendrick Lamar',
      'Drake',
      'A$AP Rocky',
      'Playboi Carti',
      'Eminem',
      '21 Savage',
      'Future',
    ],
  },
  'wave-blues': {
    russian: ['Чиж & Co', 'Воскресение', 'Евгений Маргулис', 'Браво', "Billy's Band"],
    foreign: ['B.B. King', 'Gary Moore', 'Stevie Ray Vaughan', 'Eric Clapton', 'John Mayer', 'Beth Hart'],
  },
  'wave-indie': {
    russian: ['Дайте танк (!)', 'Сироткин', 'Перемотка', 'Монеточка', 'Буерак', 'Комсомольск', 'ssshhhiiittt!'],
    foreign: ['Tame Impala', 'Mac DeMarco', 'Cigarettes After Sex', 'The Neighbourhood', 'Phoenix', 'Glass Animals'],
  },
  'wave-raspakovka': {
    russian: ['Toxi$', 'Дора', 'BEARWOLF', 'MONA', 'Ваня Дмитриенко', 'МАЯК Х'],
    foreign: ['Sabrina Carpenter', 'Chappell Roan', 'Billie Eilish', 'Benson Boone', 'Charli XCX'],
  },
  'wave-happy': {
    russian: ['ARTIK & ASTI', 'Zivert', 'IOWA', 'Ёлка', 'Клава Кока', 'JONY'],
    foreign: ['Dua Lipa', 'Bruno Mars', 'Harry Styles', 'Pharrell Williams', 'Justin Timberlake'],
  },
  'wave-party': {
    russian: ['Cream Soda', 'Little Big', 'Руки Вверх!', 'Gayazov$ Brother$', 'HammAli & Navai'],
    foreign: ['David Guetta', 'Calvin Harris', 'Fred again..', 'Disclosure', 'Tiësto'],
  },
  'wave-phonk': {
    russian: ['DVRST', 'LXST CXNTURY', 'Ghostface Playa', 'Shadowraze', 'zxcursed'],
    foreign: ['Kordhell', 'Pharmacist', 'Hensonn', 'MoonDeity', 'Playaphonk'],
    allowAudius: true,
  },
  'wave-focus': {
    russian: ['Миша Мищенко', 'Кирилл Рихтер', 'Nikolay Voronov'],
    foreign: ['Nujabes', 'Ludovico Einaudi', 'Ólafur Arnalds', 'Nils Frahm', 'Tycho'],
    allowAudius: true,
  },
};

export const WAVE_PRESET_QUERIES: Record<string, { russian: string[]; foreign: string[] }> = {
  'wave-rock': {
    russian: ['русский рок хиты', 'альтернативный рок'],
    foreign: ['alternative rock hits', 'indie rock classics'],
  },
  'wave-rap': {
    russian: ['русский рэп хиты', 'новый русский рэп'],
    foreign: ['hip hop hits', 'trap rap hits'],
  },
  'wave-blues': {
    russian: ['русский блюз рок', 'блюз гитара'],
    foreign: ['blues rock guitar', 'classic soul blues'],
  },
  'wave-indie': {
    russian: ['русский инди поп', 'инди рок'],
    foreign: ['indie dream pop', 'indie alternative'],
  },
  'wave-happy': {
    russian: ['весёлые русские хиты', 'летний русский поп'],
    foreign: ['upbeat pop hits', 'feel good dance pop'],
  },
  'wave-party': {
    russian: ['танцевальные русские хиты', 'клубный поп'],
    foreign: ['club dance house hits', 'party electronic'],
  },
  'wave-phonk': {
    russian: ['дрифт фонк', 'phonk house'],
    foreign: ['drift phonk', 'brazilian phonk'],
  },
  'wave-focus': {
    russian: ['инструментальная неоклассика', 'спокойный лоу-фай'],
    foreign: ['lofi beats focus', 'ambient instrumental'],
  },
};

export function getPresetGenreQueries(
  waveId: string,
  language: 'any' | 'russian' | 'foreign' = 'any',
  fallbackQuery = ''
): string[] {
  const cfg = WAVE_PRESET_QUERIES[waveId];
  if (!cfg) return fallbackQuery ? [fallbackQuery] : [];
  if (language === 'russian') return [...cfg.russian];
  if (language === 'foreign') return [...cfg.foreign];
  return [cfg.russian[0], cfg.foreign[0]].filter(Boolean);
}

function shufflePool<T>(items: readonly T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function pickPresetAnchorArtists(
  waveId: string,
  language: 'any' | 'russian' | 'foreign' = 'any',
  count = 4,
  shuffle = false
): { anchors: string[]; allowAudius: boolean } {
  const cfg = WAVE_ANCHOR_ARTISTS[waveId] || WAVE_ANCHOR_ARTISTS['my-wave'];
  const ruPool = shuffle ? shufflePool(cfg.russian) : cfg.russian;
  const enPool = shuffle ? shufflePool(cfg.foreign) : cfg.foreign;
  let pool: string[];
  if (language === 'russian') {
    pool = [...ruPool];
  } else if (language === 'foreign') {
    pool = [...enPool];
  } else {
    pool = [];
    const maxLen = Math.max(ruPool.length, enPool.length);
    for (let i = 0; i < maxLen; i += 1) {
      if (ruPool[i]) pool.push(ruPool[i]);
      if (enPool[i]) pool.push(enPool[i]);
    }
  }
  return {
    anchors: pool.slice(0, Math.max(1, count)),
    allowAudius: Boolean(cfg.allowAudius),
  };
}

export const SEED_TRACKS: Track[] = [
  {
    id: 'seed-1',
    title: 'Лампочки',
    artist: 'ARTIK & ASTI',
    album: 'Миллениум X',
    duration: 204,
    coverUrl: createCoverDataUrl('Лампочки', 'ARTIK & ASTI', ['#FFE600', '#EC4899', '#581C87'], 0),
    audioUrl: '',
    source: 'seed',
    genre: 'Поп',
    year: 2025,
    palette: ['#FFE600', '#EC4899', '#581C87'],
    synthSeed: 1,
  },
  {
    id: 'seed-2',
    title: 'ДИНАСТИЯ',
    artist: 'VILLIAN, madk1d',
    album: 'ДИНАСТИЯ — Single',
    duration: 150,
    coverUrl: createCoverDataUrl('ДИНАСТИЯ', 'VILLIAN, madk1d', ['#F97316', '#B91C1C', '#18181B'], 1),
    audioUrl: '',
    source: 'seed',
    explicit: true,
    genre: 'Хип-хоп',
    year: 2026,
    palette: ['#F97316', '#EF4444', '#18181B'],
    synthSeed: 2,
  },
  {
    id: 'seed-3',
    title: 'Но забудь',
    artist: 'MATRANG',
    album: 'Синглы',
    duration: 167,
    coverUrl: createCoverDataUrl('Но забудь', 'MATRANG', ['#14B8A6', '#0F766E', '#09090B'], 2),
    audioUrl: '',
    source: 'seed',
    genre: 'Альтернатива',
    year: 2025,
    palette: ['#2DD4BF', '#0D9488', '#0F172A'],
    synthSeed: 3,
  },
  {
    id: 'seed-4',
    title: 'Земляк',
    artist: 'Koss, ПЛУТТО',
    album: 'Северный ветер',
    duration: 163,
    coverUrl: createCoverDataUrl('Земляк', 'Koss, ПЛУТТО', ['#38BDF8', '#1D4ED8', '#0F172A'], 3),
    audioUrl: '',
    source: 'seed',
    genre: 'Рэп',
    year: 2026,
    palette: ['#38BDF8', '#2563EB', '#0F172A'],
    synthSeed: 4,
  },
  {
    id: 'seed-5',
    title: 'Не виновен',
    artist: 'ICEGERGERT, A-THIS 52',
    album: '52',
    duration: 165,
    coverUrl: createCoverDataUrl('Не виновен', 'ICEGERGERT', ['#EF4444', '#991B1B', '#09090B'], 4),
    audioUrl: '',
    source: 'seed',
    explicit: true,
    genre: 'Рэп',
    year: 2026,
    palette: ['#F87171', '#B91C1C', '#09090B'],
    synthSeed: 5,
  },
  {
    id: 'seed-6',
    title: 'КИС Ю',
    artist: 'NEXTIME, Даник',
    album: 'КИС Ю',
    duration: 117,
    coverUrl: createCoverDataUrl('КИС Ю', 'NEXTIME, Даник', ['#EC4899', '#8B5CF6', '#1E1B4B'], 5),
    audioUrl: '',
    source: 'seed',
    explicit: true,
    genre: 'Поп',
    year: 2026,
    palette: ['#F472B6', '#A855F7', '#1E1B4B'],
    synthSeed: 6,
  },
  {
    id: 'seed-7',
    title: 'Украсть тебя',
    artist: 'МАЯК Х',
    album: 'Огни маяка',
    duration: 181,
    coverUrl: createCoverDataUrl('Украсть тебя', 'МАЯК Х', ['#FACC15', '#EA580C', '#431407'], 6),
    audioUrl: '',
    source: 'seed',
    genre: 'Инди',
    year: 2025,
    palette: ['#FACC15', '#EA580C', '#431407'],
    synthSeed: 7,
  },
  {
    id: 'seed-8',
    title: 'ЗНАК',
    artist: 'Toxi$, Дора',
    album: 'Сингл 2026',
    duration: 216,
    coverUrl: createCoverDataUrl('ЗНАК', 'Toxi$, Дора', ['#C084FC', '#EC4899', '#312E81'], 7),
    audioUrl: '',
    source: 'seed',
    explicit: true,
    genre: 'Поп-рок',
    year: 2026,
    palette: ['#C084FC', '#EC4899', '#312E81'],
    synthSeed: 8,
  },
  {
    id: 'seed-9',
    title: 'Шадэ',
    artist: 'By Индия, Xcho, MOT',
    album: 'Шадэ',
    duration: 169,
    coverUrl: createCoverDataUrl('Шадэ', 'By Индия, Xcho, MOT', ['#34D399', '#0284C7', '#1E293B'], 8),
    audioUrl: '',
    source: 'seed',
    genre: 'R&B',
    year: 2026,
    palette: ['#34D399', '#0284C7', '#1E293B'],
    synthSeed: 9,
  },
  {
    id: 'seed-10',
    title: 'Утро',
    artist: 'Дайте танк (!)',
    album: 'На вырост',
    duration: 192,
    coverUrl: createCoverDataUrl('Утро', 'Дайте танк (!)', ['#FBBF24', '#D97706', '#27272A'], 9),
    audioUrl: '',
    source: 'seed',
    genre: 'Инди-рок',
    year: 2024,
    palette: ['#FBBF24', '#D97706', '#27272A'],
    synthSeed: 10,
  },
];

export const SEED_CHART: ChartEntry[] = [
  { position: 1, delta: 0, track: SEED_TRACKS[1] },
  { position: 2, delta: 2, track: SEED_TRACKS[2] },
  { position: 3, delta: -1, track: SEED_TRACKS[3] },
  { position: 4, delta: -1, track: SEED_TRACKS[4] },
  { position: 5, delta: -1, track: SEED_TRACKS[5] },
  { position: 6, delta: 1, track: SEED_TRACKS[6] },
  { position: 7, delta: 1, track: SEED_TRACKS[7] },
  { position: 8, delta: 3, track: SEED_TRACKS[8] },
  { position: 9, delta: -2, track: SEED_TRACKS[0] },
  { position: 10, delta: 4, track: SEED_TRACKS[9] },
];

export const SEARCH_PROMPT_CHIPS = [
  { id: 'chip-1', label: 'Как отметить музыкой классный день', query: 'happy dance pop' },
  { id: 'chip-2', label: 'Бодрое, но не шумное', query: 'lofi chill beat' },
  { id: 'chip-3', label: 'Хочу послушать то, что потом будут знать все', query: 'indie electronic 2026' },
  { id: 'chip-4', label: 'Быстро собраться, когда опаздываю', query: 'upbeat electro rock' },
  { id: 'chip-5', label: 'Выбираю идеальный наряд для вечеринки', query: 'club house pop' },
];

export const GENRE_HUBS: GenreHub[] = [
  {
    id: 'hub-autumn',
    title: 'Осенняя',
    subtitle: 'Тёплый инди и акустика',
    query: 'acoustic indie autumn',
    colors: ['#92400E', '#1C1917'],
    category: 'mood',
  },
  {
    id: 'hub-moods',
    title: 'Настроения',
    subtitle: 'Под любое состояние',
    query: 'chill pop mood',
    colors: ['#F59E0B', '#EA580C'],
    category: 'mood',
  },
  {
    id: 'hub-activities',
    title: 'Занятия',
    subtitle: 'Бег, фокус и дорога',
    query: 'workout electronic',
    colors: ['#DC2626', '#7C2D12'],
    category: 'activity',
  },
  {
    id: 'hub-genres',
    title: 'Жанры',
    subtitle: 'От фонка до джаза',
    query: 'rock jazz electronic',
    colors: ['#F472B6', '#C084FC'],
    category: 'genre',
  },
  {
    id: 'hub-eras',
    title: 'Эпохи',
    subtitle: 'Золотые хиты 80-х — 2020-х',
    query: 'classic rock 80s 90s',
    colors: ['#CA8A04', '#422006'],
    category: 'era',
  },
  {
    id: 'hub-rock',
    title: 'Русский и мировой рок',
    subtitle: 'Гитары и живой звук',
    query: 'rock alternative',
    colors: ['#2563EB', '#0F172A'],
    category: 'genre',
  },
  {
    id: 'hub-hiphop',
    title: 'Хип-хоп и рэп',
    subtitle: 'Актуальные релизы',
    query: 'hip hop rap',
    colors: ['#059669', '#064E3B'],
    category: 'genre',
  },
  {
    id: 'hub-electro',
    title: 'Электроника и синтвейв',
    subtitle: 'Ночной драйв и бас',
    query: 'synthwave electronic',
    colors: ['#7C3AED', '#1E1B4B'],
    category: 'genre',
  },
];

export const CURATED_PLAYLISTS: Playlist[] = [
  {
    id: 'curated-potracheno',
    title: 'ПОТРАЧЕНО',
    description: 'Дерзкий городской рэп и андеграунд',
    coverUrl: createCoverDataUrl('ПОТРАЧЕНО', '35 858 лайков', ['#F472B6', '#E11D48', '#1F2937'], 1),
    trackIds: ['seed-2', 'seed-4', 'seed-5'],
    tracks: [SEED_TRACKS[1], SEED_TRACKS[3], SEED_TRACKS[4]],
    createdAt: Date.now() - 86400000 * 10,
    updatedAt: Date.now(),
    isSystem: true,
    likesCount: 35858,
    badgeColor: '#A3E635',
  },
  {
    id: 'curated-gta',
    title: 'Лучшие треки с радиостанций серии GTA',
    description: 'Культовый саундтрек ночных улиц и солнечных шоссе',
    coverUrl: createCoverDataUrl('GTA Radio', 'Классика эфира', ['#38BDF8', '#0284C7', '#1E293B'], 2),
    trackIds: ['seed-1', 'seed-8', 'seed-9'],
    tracks: [SEED_TRACKS[0], SEED_TRACKS[7], SEED_TRACKS[8]],
    createdAt: Date.now() - 86400000 * 9,
    updatedAt: Date.now(),
    isSystem: true,
    likesCount: 4510,
    badgeColor: '#FFDB4D',
  },
  {
    id: 'curated-grammy',
    title: '«Грэмми-2027»',
    description: 'Главные номинанты и громкие мировые хиты',
    coverUrl: createCoverDataUrl('Грэмми-2027', 'Золотая коллекция', ['#FBBF24', '#92400E', '#18181B'], 3),
    trackIds: ['seed-0', 'seed-6', 'seed-9'].map((_, idx) => SEED_TRACKS[idx].id),
    tracks: [SEED_TRACKS[0], SEED_TRACKS[6], SEED_TRACKS[8]],
    createdAt: Date.now() - 86400000 * 8,
    updatedAt: Date.now(),
    isSystem: true,
    likesCount: 9459,
    badgeColor: '#FFDB4D',
  },
  {
    id: 'curated-dj',
    title: 'Лучшие диджеи мира 2026',
    description: 'Свежие клубные сеты и фестивали',
    coverUrl: createCoverDataUrl('Top DJs 2026', 'Electronic Mix', ['#FDE047', '#F97316', '#C2410C'], 4),
    trackIds: ['seed-6', 'seed-8', 'seed-1'],
    tracks: [SEED_TRACKS[5], SEED_TRACKS[7], SEED_TRACKS[0]],
    createdAt: Date.now() - 86400000 * 7,
    updatedAt: Date.now(),
    isSystem: true,
    likesCount: 133,
    badgeColor: '#FFDB4D',
  },
  {
    id: 'curated-nightdrive',
    title: 'Ночной драйв',
    description: 'Музыка для трассы после заката',
    coverUrl: createCoverDataUrl('Ночной драйв', '34 024 лайка', ['#818CF8', '#6366F1', '#1E1B4B'], 5),
    trackIds: ['seed-3', 'seed-4', 'seed-7'],
    tracks: [SEED_TRACKS[2], SEED_TRACKS[3], SEED_TRACKS[6]],
    createdAt: Date.now() - 86400000 * 6,
    updatedAt: Date.now(),
    isSystem: true,
    likesCount: 34024,
    badgeColor: '#A3E635',
  },
  {
    id: 'curated-rusrap',
    title: 'Русский рэп в машину',
    description: 'Плотный звук в салон и городские биты',
    coverUrl: createCoverDataUrl('Рэп в машину', '18 285 лайков', ['#22C55E', '#15803D', '#052E16'], 6),
    trackIds: ['seed-2', 'seed-4', 'seed-5'],
    tracks: [SEED_TRACKS[1], SEED_TRACKS[3], SEED_TRACKS[4]],
    createdAt: Date.now() - 86400000 * 5,
    updatedAt: Date.now(),
    isSystem: true,
    likesCount: 18285,
    badgeColor: '#A3E635',
  },
];

export const NEW_RELEASES_ALBUMS: Album[] = [
  {
    id: 'album-superlaunch',
    title: 'Суперлонч',
    artist: 'Сборник новинок',
    coverUrl: createCoverDataUrl('Суперлонч', 'Главные премьеры', ['#2DD4BF', '#0284C7', '#0F172A'], 1),
    year: 2026,
    genre: 'Поп / Электроника',
    likesCount: 116185,
    tracks: SEED_TRACKS.slice(0, 5),
  },
  {
    id: 'album-loudmonth',
    title: 'Громкие новинки месяца',
    artist: 'MATRANG, Toxi$',
    coverUrl: createCoverDataUrl('Новинки месяца', 'Выбор редакции', ['#F97316', '#334155', '#09090B'], 2),
    year: 2026,
    genre: 'Хип-хоп',
    likesCount: 658913,
    tracks: SEED_TRACKS.slice(2, 7),
  },
  {
    id: 'album-expected',
    title: 'Топ ожиданий',
    artist: 'ARTIK & ASTI, Дора',
    coverUrl: createCoverDataUrl('Топ ожиданий', 'Горячие релизы', ['#FACC15', '#B45309', '#18181B'], 3),
    year: 2026,
    genre: 'Поп',
    likesCount: 7205,
    tracks: [SEED_TRACKS[0], SEED_TRACKS[7], SEED_TRACKS[8]],
  },
  {
    id: 'album-loudpop',
    title: 'Громкие новинки: поп',
    artist: 'MOT, Xcho, Дора',
    coverUrl: createCoverDataUrl('Новинки: Поп', 'Свежий поп', ['#EC4899', '#9333EA', '#1E1B4B'], 4),
    year: 2026,
    genre: 'Поп',
    likesCount: 151891,
    tracks: [SEED_TRACKS[0], SEED_TRACKS[5], SEED_TRACKS[7], SEED_TRACKS[8]],
  },
  {
    id: 'album-behind',
    title: 'За кадром',
    artist: 'Инди-волна',
    coverUrl: createCoverDataUrl('За кадром', '93 180 лайков', ['#818CF8', '#4F46E5', '#1E1B4B'], 5),
    year: 2026,
    genre: 'Инди',
    likesCount: 93180,
    tracks: [SEED_TRACKS[6], SEED_TRACKS[9], SEED_TRACKS[2]],
  },
  {
    id: 'album-autumnnew',
    title: 'Осенние новинки',
    artist: 'Дайте танк (!), МАЯК Х',
    coverUrl: createCoverDataUrl('Осенние новинки', '235 063 лайка', ['#FB923C', '#C2410C', '#18181B'], 6),
    year: 2026,
    genre: 'Инди-рок',
    likesCount: 235063,
    tracks: [SEED_TRACKS[9], SEED_TRACKS[6], SEED_TRACKS[3]],
  },
];

export const CONCERTS_CATALOG: ConcertEvent[] = [
  {
    id: 'concert-1',
    artistName: 'Дайте танк (!)',
    title: 'Большой сольный концерт: На вырост',
    city: 'Москва',
    venue: 'VK Stadium',
    address: 'Ленинградский просп., 80, корп. 17',
    date: '2026-12-05',
    time: '20:00',
    genre: 'Инди-рок',
    priceFrom: 2400,
    coverUrl: createCoverDataUrl('Дайте танк (!)', 'Москва · VK Stadium', ['#F59E0B', '#D97706', '#18181B'], 1),
    lineup: ['Дайте танк (!)', 'Специальный гость: Перемотка'],
    description: 'Презентация новой концертной программы и все главные хиты группы с живым духовым составом.',
  },
  {
    id: 'concert-2',
    artistName: 'ARTIK & ASTI',
    title: 'Арена-шоу «Лампочки»',
    city: 'Санкт-Петербург',
    venue: 'Ледовый дворец',
    address: 'просп. Пятилеток, 1',
    date: '2026-12-12',
    time: '19:30',
    genre: 'Поп',
    priceFrom: 3200,
    coverUrl: createCoverDataUrl('ARTIK & ASTI', 'СПб · Ледовый', ['#EC4899', '#9333EA', '#09090B'], 2),
    lineup: ['ARTIK & ASTI', 'DJ Set Warmup'],
    description: 'Масштабное световое шоу с симфоническими аранжировками и главными танцевальными хитами.',
  },
  {
    id: 'concert-3',
    artistName: 'MATRANG',
    title: 'Акустика и электроника: Но забудь',
    city: 'Москва',
    venue: 'Atmosphere',
    address: 'Шмитовский проезд, 32А',
    date: '2026-12-19',
    time: '20:00',
    genre: 'Альтернатива',
    priceFrom: 2800,
    coverUrl: createCoverDataUrl('MATRANG', 'Москва · Atmosphere', ['#14B8A6', '#0F766E', '#09090B'], 3),
    lineup: ['MATRANG'],
    description: 'Гипнотическое аудиовизуальное выступление с премьерой новых композиций и любимой классикой.',
  },
  {
    id: 'concert-4',
    artistName: 'Toxi$, Дора',
    title: 'Зимний фестиваль «ЗНАК»',
    city: 'Екатеринбург',
    venue: 'МТС Live Холл',
    address: 'бул. Экспо, 2',
    date: '2026-12-26',
    time: '19:00',
    genre: 'Поп-рок',
    priceFrom: 2100,
    coverUrl: createCoverDataUrl('Toxi$ & Дора', 'Екб · Live Холл', ['#A855F7', '#EC4899', '#1E1B4B'], 4),
    lineup: ['Toxi$', 'Дора', 'МАЯК Х'],
    description: 'Совместный большой новогодний концерт с участием популярных инди и поп-артистов.',
  },
  {
    id: 'concert-5',
    artistName: 'MORGENSHTERN',
    title: 'Live Electronics & Rap Showcase',
    city: 'Казань',
    venue: 'Татнефть Арена',
    address: 'ул. Чистопольская, 42',
    date: '2027-01-16',
    time: '20:00',
    genre: 'Рэп',
    priceFrom: 2900,
    coverUrl: createCoverDataUrl('MORGENSHTERN', 'Казань · Арена', ['#FACC15', '#EF4444', '#09090B'], 5),
    lineup: ['MORGENSHTERN', 'Live Band'],
    description: 'Живой звук с рок-бэндом, пиротехникой и обновлённым сетлистом.',
  },
  {
    id: 'concert-6',
    artistName: 'Xcho, MOT',
    title: 'Вечер живого R&B и соула',
    city: 'Сочи',
    venue: 'Роза Холл',
    address: 'ул. Набережная Лаванда, 6',
    date: '2027-01-23',
    time: '19:30',
    genre: 'R&B',
    priceFrom: 3500,
    coverUrl: createCoverDataUrl('Xcho & MOT', 'Сочи · Роза Холл', ['#38BDF8', '#2563EB', '#0F172A'], 6),
    lineup: ['MOT', 'Xcho', 'By Индия'],
    description: 'Атмосферный зимний вечер у моря с живыми музыкантами и акустическими версиями хитов.',
  },
];

export const CURATED_PODCASTS: PodcastShow[] = [
  {
    id: 'pod-kuji',
    title: 'Kuji Podcast',
    author: 'Тимур Каргинов и Андрей Коняев',
    coverUrl: createCoverDataUrl('Kuji Podcast', 'Наука и юмор', ['#FACC15', '#EA580C', '#18181B'], 1),
    feedUrl: 'https://feeds.simplecast.com/54nAGcIl',
    genre: 'Общество и культура',
    description: 'Разговоры о науке, технологиях, культуре и повседневных парадоксах.',
  },
  {
    id: 'pod-blitz',
    title: 'Blitz and Chips',
    author: 'Гриша Пророков',
    coverUrl: createCoverDataUrl('Blitz & Chips', 'Поп-культура', ['#38BDF8', '#4F46E5', '#0F172A'], 2),
    feedUrl: 'https://feeds.megaphone.fm/vergecast',
    genre: 'Технологии',
    description: 'Подкаст о технологиях, кино, музыке и новой интернет-культуре.',
  },
  {
    id: 'pod-arzamas',
    title: 'Закат империи',
    author: 'Андрей Аксенов',
    coverUrl: createCoverDataUrl('Закат империи', 'История', ['#DC2626', '#7F1D1D', '#18181B'], 3),
    feedUrl: 'https://feeds.simplecast.com/BqbsxVfO',
    genre: 'История и книги',
    isAudiobook: true,
    description: 'Захватывающие аудиоистории о событиях начала XX века и культурной жизни.',
  },
  {
    id: 'pod-music',
    title: 'Синхронизация: История музыки',
    author: 'Лекторий Синхронизация',
    coverUrl: createCoverDataUrl('История музыки', 'Аудиолекции', ['#A855F7', '#EC4899', '#1E1B4B'], 4),
    feedUrl: 'https://feeds.npr.org/510318/podcast.xml',
    genre: 'Музыка и искусство',
    isAudiobook: true,
    description: 'Как менялась музыка от классики и джаза до современного синт-попа.',
  },
];
