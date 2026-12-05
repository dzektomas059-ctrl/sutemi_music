import type { Track } from '../types/music';

export interface CandidateMatchInput {
  title: string;
  artistOrChannel?: string;
  durationSec?: number;
  targetArtist: string;
  targetTitle: string;
  targetDurationSec?: number;
  isOfficialTopic?: boolean;
  isVerifiedArtist?: boolean;
  preferRemix?: boolean;
  preferLive?: boolean;
}

export interface CandidateMatchScore {
  score: number;
  rejected: boolean;
  rejectReason?: string;
  reasons: string[];
}

const NOISE_VERSION_KEYWORDS = [
  'cover',
  'кавер',
  'karaoke',
  'караоке',
  'instrumental',
  'инструментал',
  'minus',
  'минус',
  '8d',
  'slowed',
  'reverb',
  'nightcore',
  'sped up',
  'speed up',
  'bass boosted',
  'reaction',
  'реакция',
  'review',
  'разбор',
  'snippet',
  'сниппет',
  'teaser',
  'тизер',
  'ringtone',
  'рингтон',
  'tutorial',
  'type beat',
  'loop',
  '1 hour',
  '10 hours',
];

const REMIX_KEYWORDS = ['remix', 'ремикс', 'bootleg', 'mashup', 'flip', 'vip mix', 'edit'];
const LIVE_KEYWORDS = ['live', 'concert', 'концерт', 'фестиваль', 'festival', 'acoustic session'];

const CYRILLIC_TO_LATIN_MAP: Record<string, string> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'g',
  д: 'd',
  е: 'e',
  ё: 'e',
  ж: 'zh',
  з: 'z',
  и: 'i',
  й: 'y',
  к: 'k',
  л: 'l',
  м: 'm',
  н: 'n',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  у: 'u',
  ф: 'f',
  х: 'kh',
  ц: 'ts',
  ч: 'ch',
  ш: 'sh',
  щ: 'shch',
  ъ: '',
  ы: 'y',
  ь: '',
  э: 'e',
  ю: 'yu',
  я: 'ya',
};

export function transliterateCyrillic(input: string): string {
  let out = '';
  for (const ch of input.toLowerCase()) {
    out += ch in CYRILLIC_TO_LATIN_MAP ? CYRILLIC_TO_LATIN_MAP[ch] : ch;
  }
  return out;
}

const GENERIC_ARTIST_NAMES = new Set([
  'исполнитель',
  'неизвестный исполнитель',
  'unknown',
  'unknown artist',
  'various artists',
  'artist',
]);

export function isGenericArtistName(artist?: string): boolean {
  const norm = (artist || '').trim().toLowerCase();
  return !norm || GENERIC_ARTIST_NAMES.has(norm);
}

export function stripGenericArtistPlaceholder(
  artist: string,
  title: string
): { artist: string; title: string } {
  const trimmedArtist = (artist || '').trim();
  const trimmedTitle = (title || '').trim();
  if (!isGenericArtistName(trimmedArtist)) {
    return { artist: trimmedArtist, title: trimmedTitle };
  }
  const sepMatch = /^(.+?)\s+[-–—]\s+(.+)$/.exec(trimmedTitle);
  if (sepMatch) {
    const parsedArtist = sepMatch[1].trim();
    const parsedTitle = sepMatch[2].trim();
    if (parsedArtist && parsedTitle && !isGenericArtistName(parsedArtist)) {
      return { artist: parsedArtist, title: parsedTitle };
    }
  }
  return { artist: '', title: trimmedTitle };
}

const EDITION_PAREN_REGEX =
  /\((?:(?:feat|ft|featuring|prod)\.?\s*[^)]*|explicit|official[^)]*|audio|video|lyrics?|from\s+["“][^)]*|original\s+motion\s+picture[^)]*|music\s+from[^)]*|soundtrack[^)]*|remaster(?:ed)?[^)]*|\d{4}\s+remaster[^)]*|edited\s+version[^)]*|deluxe[^)]*|super\s+deluxe[^)]*|bonus\s+track[^)]*|radio\s+edit[^)]*|single\s+version[^)]*|album\s+version[^)]*|clean|mono|stereo)\)/gi;

const EDITION_BRACKET_REGEX =
  /\[(?:explicit|official[^\]]*|feat[^\]]*|audio|lyrics?|freestyle|pro\.?[^\]]*|prod\.?[^\]]*|remaster(?:ed)?[^\]]*|from\s+[^\]]*|bonus[^\]]*)\]/gi;

export function normalizeMatchText(raw: string): string {
  return (raw || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(EDITION_PAREN_REGEX, ' ')
    .replace(/\((official[^)]*|explicit|feat\.?[^)]*|ft\.?[^)]*|audio|video|lyrics?)\)/gi, ' ')
    .replace(/['"`’‘“”]/g, '')
    .replace(/&/g, ' ')
    .replace(/\b(feat|ft|featuring|prod|with|and|x)\b\.?/gi, ' ')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function stripFeatAndBrackets(raw: string): string {
  return (raw || '')
    .replace(EDITION_PAREN_REGEX, '')
    .replace(EDITION_BRACKET_REGEX, '')
    .replace(/\((?:feat|ft|featuring|prod\.?|explicit|official)[^)]*\)/gi, '')
    .replace(/\[(?:explicit|official[^\]]*|feat[^\]]*|audio|lyrics?)\]/gi, '')
    .replace(/\b(?:feat|ft|featuring)\.?\s+[^-|—–]+$/i, '')
    .replace(/\s+[-–—]\s+(?:\d{4}\s+)?(?:remaster(?:ed)?|edited\s+version|radio\s+edit|bonus\s+track).*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function splitArtistNames(artistRaw: string): string[] {
  return (artistRaw || '')
    .split(/[,;&/]|(?:\s+(?:feat\.?|ft\.?|featuring|with|x|и)\s+)/i)
    .map((part) => part.trim())
    .filter(Boolean);
}

export function tokenizeMatchWords(raw: string): string[] {
  const norm = normalizeMatchText(raw);
  if (!norm) return [];
  return norm.split(' ').filter((w) => w.length >= 2 || /\d/.test(w));
}

export function hasKeywordToken(haystack: string, keyword: string): boolean {
  const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}([^\\p{L}\\p{N}]|$)`, 'iu').test(haystack);
}

export function generateSearchQueries(params: {
  artist: string;
  title: string;
  isrc?: string;
}): string[] {
  const resolved = stripGenericArtistPlaceholder(params.artist || '', params.title || '');
  const cleanArtist = resolved.artist;
  const fullTitle = resolved.title;
  const cleanTitle = stripFeatAndBrackets(fullTitle);
  const primaryArtist = splitArtistNames(cleanArtist)[0] || cleanArtist;

  const queries: string[] = [];
  const push = (q: string) => {
    const trimmed = q.replace(/\s+/g, ' ').trim();
    if (trimmed && !queries.includes(trimmed)) {
      queries.push(trimmed);
    }
  };

  if (cleanArtist && cleanTitle) {
    push(`${cleanArtist} ${cleanTitle}`);
  }
  if (cleanArtist && fullTitle && cleanTitle !== fullTitle) {
    push(`${cleanArtist} ${fullTitle}`);
  }
  if (primaryArtist && cleanTitle) {
    push(`${primaryArtist} ${cleanTitle}`);
  }
  if (!cleanArtist && cleanTitle) {
    push(cleanTitle);
    if (fullTitle && fullTitle !== cleanTitle) {
      push(fullTitle);
    }
  }
  if (primaryArtist && cleanTitle) {
    push(`${primaryArtist} ${cleanTitle} official audio`);
  }
  const hasCyrillic = /[а-яё]/i.test(`${cleanArtist} ${cleanTitle}`);
  if (hasCyrillic) {
    const trArtist = transliterateCyrillic(primaryArtist);
    const trTitle = transliterateCyrillic(cleanTitle);
    if (trArtist && trTitle) {
      push(`${trArtist} ${trTitle}`);
    } else if (trTitle) {
      push(trTitle);
    }
  }
  if (params.isrc && params.isrc.trim()) {
    push(params.isrc.trim());
  }

  return queries;
}

export function scoreCandidateMatch(input: CandidateMatchInput): CandidateMatchScore {
  const normalizedTarget = stripGenericArtistPlaceholder(input.targetArtist || '', input.targetTitle || '');
  const targetArtistClean = normalizedTarget.artist;
  const targetTitleRaw = normalizedTarget.title || input.targetTitle;
  const targetTitleClean = stripFeatAndBrackets(targetTitleRaw);
  const candTitleLower = (input.title || '').toLowerCase();
  const targetTitleLower = targetTitleRaw.toLowerCase();
  const combinedCand = `${input.artistOrChannel || ''} ${input.title || ''}`.toLowerCase();
  const reasons: string[] = [];

  // Reject junk / altered versions unless explicitly requested in target title
  const wantRemix =
    Boolean(input.preferRemix) ||
    REMIX_KEYWORDS.some((kw) => hasKeywordToken(targetTitleLower, kw));
  const wantLive =
    Boolean(input.preferLive) ||
    LIVE_KEYWORDS.some((kw) => hasKeywordToken(targetTitleLower, kw));

  for (const kw of NOISE_VERSION_KEYWORDS) {
    if (hasKeywordToken(candTitleLower, kw) && !hasKeywordToken(targetTitleLower, kw)) {
      return {
        score: -100,
        rejected: true,
        rejectReason: `unwanted_variant:${kw}`,
        reasons: [`noise:${kw}`],
      };
    }
  }

  if (!wantRemix && REMIX_KEYWORDS.some((kw) => hasKeywordToken(candTitleLower, kw))) {
    return {
      score: -85,
      rejected: true,
      rejectReason: 'unwanted_remix',
      reasons: ['unwanted_remix'],
    };
  }

  if (!wantLive && LIVE_KEYWORDS.some((kw) => hasKeywordToken(candTitleLower, kw))) {
    return {
      score: -80,
      rejected: true,
      rejectReason: 'unwanted_live',
      reasons: ['unwanted_live'],
    };
  }

  let score = 0;

  // Title overlap
  const targetTitleNorm = normalizeMatchText(targetTitleClean);
  const candTitleNorm = normalizeMatchText(input.title);
  const targetTitleWords = tokenizeMatchWords(targetTitleClean);
  const candTitleWords = tokenizeMatchWords(combinedCand);

  if (targetTitleNorm && candTitleNorm === targetTitleNorm) {
    score += 45;
    reasons.push('exact_title:+45');
  } else if (targetTitleNorm && candTitleNorm.includes(targetTitleNorm)) {
    score += 32;
    reasons.push('contains_title:+32');
  } else if (targetTitleWords.length > 0) {
    let matchedWords = 0;
    for (const w of targetTitleWords) {
      if (candTitleWords.includes(w)) matchedWords += 1;
    }
    const ratio = matchedWords / targetTitleWords.length;
    if (ratio >= 0.99) {
      score += 34;
      reasons.push('all_title_words:+34');
    } else if (ratio >= 0.65) {
      score += 18;
      reasons.push('partial_title_words:+18');
    } else if (ratio === 0) {
      score -= 60;
      reasons.push('missing_title:-60');
    } else {
      score -= 15;
      reasons.push('weak_title:-15');
    }
  }

  // Artist overlap (including split multi-artists like "Arut, kizaru")
  const artists = splitArtistNames(targetArtistClean);
  const candArtistNorm = normalizeMatchText(`${input.artistOrChannel || ''} ${input.title || ''}`);
  const candArtistLatin = normalizeMatchText(transliterateCyrillic(candArtistNorm));
  let matchedArtistCount = 0;

  for (const art of artists) {
    const artNorm = normalizeMatchText(art);
    const artLatin = normalizeMatchText(transliterateCyrillic(art));
    if (
      (artNorm && candArtistNorm.includes(artNorm)) ||
      (artLatin && candArtistLatin.includes(artLatin))
    ) {
      matchedArtistCount += 1;
    }
  }

  if (artists.length > 0) {
    if (matchedArtistCount === artists.length) {
      score += 35;
      reasons.push('all_artists:+35');
    } else if (matchedArtistCount > 0) {
      score += 22;
      reasons.push('primary_artist:+22');
    } else {
      score -= 35;
      reasons.push('no_artist_match:-35');
    }
  }

  // Duration tolerance scoring
  const targetDur = input.targetDurationSec && input.targetDurationSec > 35 ? input.targetDurationSec : 0;
  const candDur = input.durationSec && input.durationSec > 0 ? input.durationSec : 0;
  if (targetDur > 0 && candDur > 0) {
    const diff = Math.abs(targetDur - candDur);
    if (diff <= 3) {
      score += 50;
      reasons.push('dur_diff<=3s:+50');
    } else if (diff <= 6) {
      score += 25;
      reasons.push('dur_diff<=6s:+25');
    } else if (diff <= 15) {
      score += 5;
      reasons.push('dur_diff<=15s:+5');
    } else if (diff <= 25 && candDur >= 60) {
      score -= 10;
      reasons.push(`dur_diff_${Math.round(diff)}s:-10`);
    } else {
      score -= 100;
      reasons.push(`dur_diff_${Math.round(diff)}s:-100`);
    }
  }

  // Channel / metadata trust boosts
  const channelLower = (input.artistOrChannel || '').toLowerCase();
  if (
    input.isOfficialTopic ||
    channelLower.endsWith(' - topic') ||
    channelLower.includes('vevo') ||
    hasKeywordToken(candTitleLower, 'official audio')
  ) {
    score += 20;
    reasons.push('official_or_topic:+20');
  } else if (input.isVerifiedArtist) {
    score += 12;
    reasons.push('verified:+12');
  }

  return {
    score,
    rejected: score < 15,
    rejectReason: score < 15 ? 'low_score' : undefined,
    reasons,
  };
}

const SOURCE_PRIORITY_RANK: Record<string, number> = {
  local: 100,
  navidrome: 95,
  hifi: 90,
  yandex: 85,
  deezer: 80,
  spotify: 75,
  itunes: 70,
  youtube: 65,
  soundcloud: 55,
  jiosaavn: 50,
  audius: 30,
};

export function mergeAndDeduplicateCatalogTracks(tracks: Track[], maxCount = 60): Track[] {
  const result: Track[] = [];
  const isrcIndex = new Map<string, number>();

  for (const item of tracks) {
    if (!item || !item.title || !item.artist) continue;
    const cleanIsrc = (item.isrc || '').trim().toUpperCase();
    const normArtist = normalizeMatchText(splitArtistNames(item.artist)[0] || item.artist);
    const normTitle = normalizeMatchText(stripFeatAndBrackets(item.title));

    let matchIdx = -1;
    if (cleanIsrc && isrcIndex.has(cleanIsrc)) {
      matchIdx = isrcIndex.get(cleanIsrc)!;
    } else {
      matchIdx = result.findIndex((existing) => {
        const exArtist = normalizeMatchText(splitArtistNames(existing.artist)[0] || existing.artist);
        const exTitle = normalizeMatchText(stripFeatAndBrackets(existing.title));
        if (exArtist !== normArtist || exTitle !== normTitle) return false;
        if (existing.duration > 35 && item.duration > 35) {
          return Math.abs(existing.duration - item.duration) <= 4;
        }
        return true;
      });
    }

    if (matchIdx === -1) {
      const idx = result.length;
      result.push({ ...item });
      if (cleanIsrc) isrcIndex.set(cleanIsrc, idx);
      continue;
    }

    const existing = result[matchIdx];
    const existingRank = SOURCE_PRIORITY_RANK[existing.source] ?? 10;
    const itemRank = SOURCE_PRIORITY_RANK[item.source] ?? 10;

    // Preserve best primary track record while filling in missing metadata (ISRC, youtubeVideoId, cover, previewUrl, duration)
    const primary = itemRank > existingRank ? { ...item } : { ...existing };
    const secondary = itemRank > existingRank ? existing : item;

    result[matchIdx] = {
      ...primary,
      coverUrl: primary.coverUrl || secondary.coverUrl,
      coverUrlSmall: primary.coverUrlSmall || secondary.coverUrlSmall,
      previewUrl: primary.previewUrl || secondary.previewUrl,
      isrc: primary.isrc || secondary.isrc,
      deezerId: primary.deezerId || secondary.deezerId,
      appleId: primary.appleId || secondary.appleId,
      youtubeVideoId: primary.youtubeVideoId || secondary.youtubeVideoId,
      soundcloudId: primary.soundcloudId || secondary.soundcloudId,
      soundcloudPermalink: primary.soundcloudPermalink || secondary.soundcloudPermalink,
      hifiId: primary.hifiId || secondary.hifiId,
      yandexId: primary.yandexId || secondary.yandexId,
      spotifyId: primary.spotifyId || secondary.spotifyId,
      duration:
        primary.duration > 35
          ? primary.duration
          : secondary.duration > 35
          ? secondary.duration
          : primary.duration || secondary.duration,
      explicit: primary.explicit ?? secondary.explicit,
      audioUrl:
        primary.isFullTrack && primary.audioUrl
          ? primary.audioUrl
          : secondary.isFullTrack && secondary.audioUrl
          ? secondary.audioUrl
          : primary.audioUrl || secondary.audioUrl,
      isFullTrack: Boolean(primary.isFullTrack || secondary.isFullTrack),
    };

    if (cleanIsrc && !isrcIndex.has(cleanIsrc)) {
      isrcIndex.set(cleanIsrc, matchIdx);
    }
  }

  return result.slice(0, maxCount);
}

const CJK_OR_INDIC_REGEX = /[\u3040-\u30ff\u4e00-\u9faf\uac00-\ud7af\u0900-\u097f]/;

export function rankMergedSearchTracks(tracks: Track[], query: string): Track[] {
  if (tracks.length <= 1) return [...tracks];
  const qNorm = normalizeMatchText(query);
  const qLat = normalizeMatchText(transliterateCyrillic(query));
  const qTokens = Array.from(new Set(qNorm.split(' ').filter((w) => w.length >= 2 || /\d/.test(w))));
  const qTokensLat = Array.from(new Set(qLat.split(' ').filter((w) => w.length >= 2 || /\d/.test(w))));
  const queryHasCjk = CJK_OR_INDIC_REGEX.test(query);

  const scoreTrack = (t: Track): number => {
    let score = 0;

    if (isGenericArtistName(t.artist)) {
      score -= 220;
    }

    const artists = splitArtistNames(t.artist);
    const primaryNorm = normalizeMatchText(artists[0] || t.artist);
    const primaryLat = normalizeMatchText(transliterateCyrillic(artists[0] || t.artist));
    const allArtistsNorm = artists.map((a) => normalizeMatchText(a));
    const allArtistsLat = artists.map((a) => normalizeMatchText(transliterateCyrillic(a)));
    const titleNorm = normalizeMatchText(stripFeatAndBrackets(t.title));
    const titleLat = normalizeMatchText(transliterateCyrillic(stripFeatAndBrackets(t.title)));
    const rawFullNorm = `${allArtistsNorm.join(' ')} ${(t.title || '').toLowerCase().replace(/[^\p{L}\p{N}\s]+/gu, ' ')}`.trim();
    const rawFullLat = transliterateCyrillic(rawFullNorm);

    if (qNorm && (primaryNorm === qNorm || (qLat && primaryLat === qLat))) {
      score += 120;
    } else if (qNorm && (allArtistsNorm.includes(qNorm) || (qLat && allArtistsLat.includes(qLat)))) {
      score += 65;
    } else if (
      qNorm &&
      (primaryNorm.startsWith(qNorm) || (qLat && primaryLat.startsWith(qLat)))
    ) {
      score += 55;
    }

    if (qNorm && (titleNorm === qNorm || (qLat && titleLat === qLat))) {
      score += 95;
    } else if (qNorm && (titleNorm.includes(qNorm) || (qLat && titleLat.includes(qLat)))) {
      score += 40;
    }

    if (qTokens.length > 0) {
      let matched = 0;
      for (let i = 0; i < qTokens.length; i++) {
        const tok = qTokens[i];
        const tokLat = qTokensLat[i] || tok;
        if (rawFullNorm.includes(tok) || (tokLat && rawFullLat.includes(tokLat))) {
          matched += 1;
        }
      }
      if (matched === qTokens.length) {
        score += 80;
      } else if (matched > 0) {
        score += Math.round((matched / qTokens.length) * 40);
      } else {
        score -= 50;
      }
    }

    if (!queryHasCjk && CJK_OR_INDIC_REGEX.test(`${t.artist} ${t.title}`)) {
      score -= 55;
    }

    const candTitleLower = (t.title || '').toLowerCase();
    for (const kw of NOISE_VERSION_KEYWORDS) {
      if (hasKeywordToken(candTitleLower, kw) && !hasKeywordToken(query.toLowerCase(), kw)) {
        score -= 40;
        break;
      }
    }

    if (t.isFullTrack && t.audioUrl) {
      score += 16;
    } else if (t.audioUrl || t.previewUrl || t.youtubeVideoId) {
      score += 6;
    }
    if (t.coverUrl && !t.coverUrl.startsWith('data:image/svg')) {
      score += 6;
    }
    if (t.duration > 55) {
      score += 4;
    }

    const srcRank = SOURCE_PRIORITY_RANK[t.source] ?? 10;
    score += Math.round(srcRank / 10);

    return score;
  };

  return tracks
    .map((track, idx) => ({ track, idx, score: scoreTrack(track) }))
    .sort((a, b) => (b.score !== a.score ? b.score - a.score : a.idx - b.idx))
    .map((entry) => entry.track);
}

