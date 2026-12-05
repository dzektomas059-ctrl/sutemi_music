/**
 * Pure playback, crossfade, track-matching, wave anti-repeat, Range parsing, and YouTube parsing logic.
 */

export function computeEffectiveCrossfade(
  crossfadeSeconds: number,
  duration: number,
  allowShortTrackCrossfade = false
): number {
  if (!Number.isFinite(crossfadeSeconds) || crossfadeSeconds <= 0) return 0;
  if (!Number.isFinite(duration) || duration <= 0) return 0;
  if (!allowShortTrackCrossfade && duration <= 35) return 0;
  return Math.max(0, Math.min(crossfadeSeconds, duration * 0.15));
}

export function parseIso8601Duration(iso: string): number {
  if (!iso) return 0;
  const match = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i);
  if (!match) return 0;
  const hours = Number(match[1] || 0);
  const mins = Number(match[2] || 0);
  const secs = Number(match[3] || 0);
  return hours * 3600 + mins * 60 + secs;
}

export function parseYouTubeVideoId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  if (/^[A-Za-z0-9_-]{11}$/.test(trimmed)) {
    return trimmed;
  }

  try {
    const url = new URL(trimmed);
    const host = url.hostname.toLowerCase();
    if (
      host.includes('youtube.com') ||
      host.includes('youtube-nocookie.com') ||
      host.includes('youtu.be')
    ) {
      if (host.includes('youtu.be')) {
        const seg = url.pathname.split('/').filter(Boolean)[0] || '';
        return /^[A-Za-z0-9_-]{11}$/.test(seg) ? seg : null;
      }
      const vParam = url.searchParams.get('v');
      if (vParam && /^[A-Za-z0-9_-]{11}$/.test(vParam)) {
        return vParam;
      }
      const parts = url.pathname.split('/').filter(Boolean);
      const embedIdx = parts.findIndex((p) => p === 'embed' || p === 'shorts' || p === 'live');
      if (embedIdx >= 0 && parts[embedIdx + 1] && /^[A-Za-z0-9_-]{11}$/.test(parts[embedIdx + 1])) {
        return parts[embedIdx + 1];
      }
    }
  } catch {
    return null;
  }

  return null;
}

const CYRILLIC_TO_LATIN: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'zh',
  з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o',
  п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts',
  ч: 'ch', ш: 'sh', щ: 'shch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
};

export function transliterateToLatin(input: string): string {
  let out = '';
  for (const ch of input.toLowerCase()) {
    out += CYRILLIC_TO_LATIN[ch] ?? ch;
  }
  return out.replace(/['’`]/g, '');
}

const EDITION_COMPARE_PAREN_REGEX =
  /\((?:(?:feat|ft|featuring)\.?\s*[^)]*|from\s+["“][^)]*|original\s+motion\s+picture[^)]*|music\s+from[^)]*|soundtrack[^)]*|remaster(?:ed)?[^)]*|\d{4}\s+remaster[^)]*|edited\s+version[^)]*|deluxe[^)]*|super\s+deluxe[^)]*|bonus\s+track[^)]*|radio\s+edit[^)]*|single\s+version[^)]*|album\s+version[^)]*|explicit|official[^)]*|clean|mono|stereo)\)/gi;

function cleanCompareText(str: string): string {
  return str
    .toLowerCase()
    .replace(EDITION_COMPARE_PAREN_REGEX, '')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/\s+[-–—]\s+(?:\d{4}\s+)?(?:remaster(?:ed)?|edited\s+version|radio\s+edit|bonus\s+track).*$/i, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function cleanSoundCloudArtist(artist: string): string {
  return artist
    .split(/,|&|\/|\s+(?:feat\.?|ft\.?|featuring|x|×)\s+/i)[0]
    .replace(/\((?:feat\.?|ft\.?|featuring)[^)]*\)/gi, '')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}!)$]+$/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function cleanSoundCloudTitle(title: string): string {
  return title
    .replace(EDITION_COMPARE_PAREN_REGEX, '')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/\s+[-–—]\s+(?:\d{4}\s+)?(?:remaster(?:ed)?|edited\s+version|radio\s+edit|bonus\s+track).*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractPrimaryArtist(artist: string): string {
  return cleanCompareText(cleanSoundCloudArtist(artist));
}

export function normalizeTrackKey(artist: string, title: string): string {
  const mainArtist = extractPrimaryArtist(artist);
  const cleanTitle = cleanCompareText(title);
  return `${mainArtist}::${cleanTitle}`;
}

function tokenOverlap(a: string, b: string): number {
  const tokensA = new Set(a.split(' ').filter(Boolean));
  const tokensB = new Set(b.split(' ').filter(Boolean));
  if (tokensA.size === 0 || tokensB.size === 0) return 0;
  let hits = 0;
  for (const tok of tokensA) {
    if (tokensB.has(tok)) hits += 1;
  }
  return hits / Math.max(tokensA.size, tokensB.size);
}

function compareNormalizedStrings(a: string, b: string): number {
  if (!a || !b) return 0;
  const aLat = transliterateToLatin(a);
  const bLat = transliterateToLatin(b);
  if (a === b || aLat === bLat) return 1.0;
  if (b.includes(a) || a.includes(b) || bLat.includes(aLat) || aLat.includes(bLat)) {
    return 0.82;
  }
  return Math.max(tokenOverlap(a, b), tokenOverlap(aLat, bLat));
}

export function scoreTrackMatch(
  targetArtist: string,
  targetTitle: string,
  candArtist: string,
  candTitle: string,
  candDuration?: number
): number {
  const tTitle = cleanCompareText(targetTitle);
  const cTitle = cleanCompareText(candTitle);
  const tArtist = cleanCompareText(targetArtist.split(',')[0].split('&')[0]);
  const tFullArtist = cleanCompareText(targetArtist);
  const cArtist = cleanCompareText(candArtist);

  if (!tTitle || !cTitle) return 0;

  let score = 0;
  const titleSim = compareNormalizedStrings(tTitle, cTitle);
  if (titleSim >= 1) score += 55;
  else if (titleSim >= 0.8) score += 42;
  else score += Math.round(titleSim * 45);

  if (tArtist && cArtist) {
    const artistSim = Math.max(
      compareNormalizedStrings(tArtist, cArtist),
      compareNormalizedStrings(tFullArtist, cArtist),
      compareNormalizedStrings(tArtist, cTitle)
    );
    if (artistSim >= 1) score += 40;
    else if (artistSim >= 0.8) score += 32;
    else if (artistSim > 0) score += Math.round(artistSim * 30);
    else score -= 22; // Reject or strongly penalize completely different artists
  }

  // Prefer full-length tracks (> 45s) over clips
  if (typeof candDuration === 'number' && candDuration > 45) {
    score += 5;
  }

  return Math.max(0, Math.min(100, score));
}

export function parseHttpRangeHeader(
  rangeHeader: string | undefined,
  totalBytes: number
): { start: number; end: number } | null {
  if (!rangeHeader || !Number.isFinite(totalBytes) || totalBytes <= 0) return null;
  const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
  if (!match) return null;

  const [, startStr, endStr] = match;
  if (!startStr && !endStr) return null;

  if (!startStr && endStr) {
    const suffixLen = Number(endStr);
    if (!Number.isFinite(suffixLen) || suffixLen <= 0) return null;
    const start = Math.max(0, totalBytes - suffixLen);
    return { start, end: totalBytes - 1 };
  }

  const start = Number(startStr);
  const end = endStr ? Math.min(totalBytes - 1, Number(endStr)) : totalBytes - 1;
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start > end || start >= totalBytes) {
    return null;
  }
  return { start, end };
}

export const BOUNDED_RANGE_CHUNK_SIZE = 1048576; // 1 MiB bounded chunk for googlevideo.com

export function isGoogleVideoUrl(rawUrl: string): boolean {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    return host.endsWith('googlevideo.com');
  } catch {
    return false;
  }
}

export function parseRequestedRangeWindow(rangeHeader: string | undefined): {
  isRangeRequest: boolean;
  start: number;
  end?: number;
  suffixLength?: number;
} {
  if (!rangeHeader) {
    return { isRangeRequest: false, start: 0 };
  }
  const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
  if (!match) {
    return { isRangeRequest: false, start: 0 };
  }
  const [, startStr, endStr] = match;
  if (!startStr && endStr) {
    const suffixLength = Number(endStr);
    if (Number.isFinite(suffixLength) && suffixLength > 0) {
      return { isRangeRequest: true, start: 0, suffixLength };
    }
    return { isRangeRequest: false, start: 0 };
  }
  const start = startStr ? Number(startStr) : 0;
  const end = endStr ? Number(endStr) : undefined;
  return {
    isRangeRequest: true,
    start: Number.isFinite(start) && start >= 0 ? start : 0,
    end: typeof end === 'number' && Number.isFinite(end) && end >= start ? end : undefined,
  };
}

export function computeBoundedUpstreamChunkRange(
  start: number,
  requestedEnd?: number,
  totalBytesKnown?: number,
  chunkSize = BOUNDED_RANGE_CHUNK_SIZE
): { start: number; end: number } {
  const safeStart = Math.max(0, Math.floor(start));
  const safeChunk = Math.max(1024, Math.floor(chunkSize));
  let end = safeStart + safeChunk - 1;
  if (typeof requestedEnd === 'number' && Number.isFinite(requestedEnd) && requestedEnd >= safeStart) {
    end = Math.min(end, Math.floor(requestedEnd));
  }
  if (typeof totalBytesKnown === 'number' && Number.isFinite(totalBytesKnown) && totalBytesKnown > 0) {
    end = Math.min(end, Math.floor(totalBytesKnown) - 1);
  }
  return { start: safeStart, end: Math.max(safeStart, end) };
}

export function parseContentRangeHeader(
  header: string | null | undefined
): { start: number; end: number; total: number | null } | null {
  if (!header) return null;
  const match = /^bytes\s+(\d+)-(\d+)\/(\d+|\*)$/i.exec(header.trim());
  if (!match) return null;
  const start = Number(match[1]);
  const end = Number(match[2]);
  const total = match[3] === '*' ? null : Number(match[3]);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return null;
  if (total !== null && (!Number.isFinite(total) || total <= 0)) return null;
  return { start, end, total };
}

export interface StudioCandidateInput {
  targetArtist: string;
  targetTitle: string;
  expectedDurationSec?: number;
  candidateTitle: string;
  candidateChannel?: string;
  candidateDurationSec?: number;
}

const NON_STUDIO_KEYWORDS = [
  'live',
  'concert',
  'концерт',
  'cover',
  'кавер',
  'remix',
  'ремикс',
  'slowed',
  'speed up',
  'speed down',
  'sped up',
  'reverb',
  'nightcore',
  '8d',
  'reaction',
  'реакция',
  'karaoke',
  'караоке',
  'instrumental',
  'минус',
  'type beat',
  'teaser',
  'trailer',
  'клип',
  'official video',
  'music video',
];

const SOUNDCLOUD_STOP_WORDS = [
  'remix',
  'ремикс',
  'slowed',
  'speed up',
  'sped up',
  'reverb',
  'nightcore',
  '8d',
  'cover',
  'кавер',
  'live',
  'karaoke',
  'караоке',
  'instrumental',
  'минус',
  'type beat',
];

export function hasNonStudioStopWords(
  candidateTitle: string,
  targetContext = ''
): boolean {
  const titleLower = candidateTitle.toLowerCase();
  const targetLower = targetContext.toLowerCase();
  for (const kw of SOUNDCLOUD_STOP_WORDS) {
    const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}([^\\p{L}\\p{N}]|$)`, 'iu');
    if (regex.test(titleLower) && !regex.test(targetLower)) {
      return true;
    }
  }
  return false;
}

function allTokensAppearInText(needle: string, haystack: string): boolean {
  const nTokens = needle.split(' ').filter(Boolean);
  if (nTokens.length === 0) return false;
  const hClean = haystack;
  const hTokens = new Set(hClean.split(' ').filter(Boolean));
  const hLat = transliterateToLatin(hClean);
  const hLatTokens = new Set(hLat.split(' ').filter(Boolean));

  return nTokens.every((tok) => {
    const tokLat = transliterateToLatin(tok);
    return (
      hTokens.has(tok) ||
      hLatTokens.has(tokLat) ||
      (tok.length >= 3 && hClean.includes(tok)) ||
      (tokLat.length >= 3 && hLat.includes(tokLat))
    );
  });
}

export function scoreYouTubeStudioCandidate(input: StudioCandidateInput): number {
  const {
    targetArtist,
    targetTitle,
    expectedDurationSec = 0,
    candidateTitle,
    candidateChannel = '',
    candidateDurationSec = 0,
  } = input;

  const baseMatch = scoreTrackMatch(
    targetArtist,
    targetTitle,
    candidateChannel || targetArtist,
    candidateTitle,
    candidateDurationSec
  );
  if (baseMatch < 28) return 0;

  let score = baseMatch;
  const titleLower = candidateTitle.toLowerCase();
  const chanLower = candidateChannel.toLowerCase();
  const targetCombined = `${targetArtist} ${targetTitle}`.toLowerCase();

  // Reward studio audio indicators
  if (chanLower.includes('- topic') || titleLower.includes('provided to youtube')) {
    score += 18;
  }
  if (titleLower.includes('official audio') || titleLower.includes('audio')) {
    score += 10;
  }

  // Penalize non-studio versions unless requested in target title
  for (const kw of NON_STUDIO_KEYWORDS) {
    if (titleLower.includes(kw) && !targetCombined.includes(kw)) {
      score -= kw === 'official video' || kw === 'music video' || kw === 'клип' ? 12 : 28;
    }
  }

  // Duration sanity check
  if (candidateDurationSec > 0) {
    if (candidateDurationSec < 45 || candidateDurationSec > 720) {
      score -= 45;
    } else if (expectedDurationSec > 45) {
      const diff = Math.abs(candidateDurationSec - expectedDurationSec);
      if (diff <= 6) score += 20;
      else if (diff <= 15) score += 12;
      else if (diff <= 30) score += 4;
      else if (diff > 60) score -= 35;
    }
  }

  return Math.max(0, Math.min(130, score));
}

export interface SoundCloudCandidateInput {
  targetArtist: string;
  targetTitle: string;
  expectedDurationSec?: number;
  candidateTitle: string;
  candidateUploader?: string;
  candidateDurationSec?: number;
}

export function scoreSoundCloudCandidate(input: SoundCloudCandidateInput): number {
  const {
    targetArtist,
    targetTitle,
    expectedDurationSec = 0,
    candidateTitle,
    candidateUploader = '',
    candidateDurationSec = 0,
  } = input;

  if (candidateDurationSec > 0 && candidateDurationSec <= 45) {
    return 0;
  }

  // SoundCloud uploads often pack "Artist - Title" inside candidateTitle under a third-party uploader
  let bestMatch = scoreTrackMatch(
    targetArtist,
    targetTitle,
    candidateUploader || targetArtist,
    candidateTitle,
    candidateDurationSec
  );

  const dashSplit = candidateTitle.split(/\s+[-–—]\s+/);
  if (dashSplit.length >= 2) {
    const parsedArtist = dashSplit[0].trim();
    const parsedTitle = dashSplit.slice(1).join(' - ').trim();
    const splitMatch = scoreTrackMatch(
      targetArtist,
      targetTitle,
      parsedArtist,
      parsedTitle,
      candidateDurationSec
    );
    const reversedMatch = scoreTrackMatch(
      targetArtist,
      targetTitle,
      parsedTitle,
      parsedArtist,
      candidateDurationSec
    );
    bestMatch = Math.max(bestMatch, splitMatch, reversedMatch);
  }

  // If duration > 55s, zero stop-words, and both artist & title appear in candidateTitle (case/punct/translit-insensitive),
  // score high even when uploader username is an arbitrary reuploader alias (e.g. "Круэлла - Маленькие сисечки").
  const cleanTargetArtist = cleanCompareText(targetArtist.split(',')[0].split('&')[0]);
  const cleanTargetTitle = cleanCompareText(cleanSoundCloudTitle(targetTitle));
  const cleanCandTitle = cleanCompareText(cleanSoundCloudTitle(candidateTitle));
  const targetCombined = `${targetArtist} ${cleanTargetTitle}`.toLowerCase();
  const hasStopWords = hasNonStudioStopWords(candidateTitle, targetCombined);

  if (
    candidateDurationSec > 50 &&
    !hasStopWords &&
    cleanTargetArtist &&
    cleanTargetTitle &&
    allTokensAppearInText(cleanTargetArtist, cleanCandTitle) &&
    allTokensAppearInText(cleanTargetTitle, cleanCandTitle)
  ) {
    bestMatch = Math.max(bestMatch, 92);
  } else if (
    cleanTargetArtist &&
    cleanTargetTitle &&
    compareNormalizedStrings(cleanTargetArtist, cleanCandTitle) >= 0.8 &&
    compareNormalizedStrings(cleanTargetTitle, cleanCandTitle) >= 0.8
  ) {
    const inTitleMatch = scoreTrackMatch(
      targetArtist,
      targetTitle,
      targetArtist,
      candidateTitle,
      candidateDurationSec
    );
    bestMatch = Math.max(bestMatch, inTitleMatch);
  }

  if (bestMatch < 45) return 0;

  let score = bestMatch;
  const titleLower = candidateTitle.toLowerCase();

  for (const kw of NON_STUDIO_KEYWORDS) {
    if (titleLower.includes(kw) && !targetCombined.includes(kw)) {
      score -= 32;
    }
  }

  if (candidateDurationSec > 0 && expectedDurationSec > 45) {
    const diff = Math.abs(candidateDurationSec - expectedDurationSec);
    if (diff <= 8) score += 12;
    else if (diff <= 20) score += 5;
    else if (diff > 65) score -= 25;
  }

  return Math.max(0, Math.min(120, score));
}

const AUDIUS_FORBIDDEN_MIX_KEYWORDS = [
  'remix',
  'bootleg',
  'cover',
  'edit',
  'flip',
  'type beat',
  'slowed',
  'reverb',
  '8d',
  'nightcore',
  'mashup',
  'karaoke',
  'instrumental',
  'sped up',
  'speed up',
];

export interface AudiusCandidateInput {
  targetArtist: string;
  targetTitle: string;
  expectedDurationSec?: number;
  candidateTitle: string;
  candidateArtist: string;
  candidateDurationSec?: number;
}

/**
 * Strict Audius original-track validator:
 * requires >= 85 match score, authentic artist match (no re-uploader cover aliases),
 * > 60s duration, and zero remix/bootleg/cover/edit/flip/type beat/slowed/reverb/8d/nightcore tokens.
 */
export function scoreAudiusOriginalCandidate(input: AudiusCandidateInput): number {
  const {
    targetArtist,
    targetTitle,
    expectedDurationSec = 0,
    candidateTitle,
    candidateArtist,
    candidateDurationSec = 0,
  } = input;

  if (candidateDurationSec > 0 && candidateDurationSec <= 60 && (expectedDurationSec === 0 || expectedDurationSec > 60)) {
    return 0;
  }

  const candCombinedLower = `${candidateArtist} ${candidateTitle}`.toLowerCase();
  const targetCombinedLower = `${targetArtist} ${targetTitle}`.toLowerCase();
  for (const kw of AUDIUS_FORBIDDEN_MIX_KEYWORDS) {
    const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}([^\\p{L}\\p{N}]|$)`, 'iu');
    if (regex.test(candCombinedLower) && !regex.test(targetCombinedLower)) {
      return 0;
    }
  }

  const tArtist = cleanCompareText(targetArtist.split(',')[0].split('&')[0]);
  const tFullArtist = cleanCompareText(targetArtist);
  const cArtist = cleanCompareText(candidateArtist);
  if (!tArtist || !cArtist) return 0;

  const directArtistSim = Math.max(
    compareNormalizedStrings(tArtist, cArtist),
    compareNormalizedStrings(tFullArtist, cArtist)
  );
  if (directArtistSim < 0.75) {
    return 0;
  }

  if (
    expectedDurationSec > 45 &&
    candidateDurationSec > 0 &&
    Math.abs(candidateDurationSec - expectedDurationSec) > 50
  ) {
    return 0;
  }

  const baseScore = scoreTrackMatch(
    targetArtist,
    targetTitle,
    candidateArtist,
    candidateTitle,
    candidateDurationSec
  );

  return baseScore >= 85 ? baseScore : 0;
}

const WIKI_MUSIC_CONTEXT_REGEX =
  /(певец|певица|музыкант|музыкальн|группа|рок-группа|поп-группа|рэпер|хип-хоп|диджей|исполнител|композитор|автор песен|альбом|сингл|лейбл|вокалист|гитарист|барабанщик|продюсер|дискограф|singer|musician|musical|band|rapper|hip[\s-]hop|disc jockey|\bdj\b|composer|songwriter|record producer|album|single|discography|vocalist|guitarist|recording artist|rock group|pop duo|electronic music)/i;

function normalizeWikiTitleForCompare(raw: string): string {
  return cleanCompareText(raw.replace(/\([^)]*\)/g, ''));
}

function normalizedLevenshteinSim(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i += 1) dp[i][0] = i;
  for (let j = 0; j <= n; j += 1) dp[0][j] = j;
  for (let i = 1; i <= m; i += 1) {
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  const dist = dp[m][n];
  return 1 - dist / Math.max(m, n);
}

/**
 * Prevents Wikipedia fuzzy mismatches (e.g. Kattysound -> Kattesundet street)
 * and non-musical articles (chemical elements, streets, cities).
 */
export function isValidArtistWikiArticle(
  artistQuery: string,
  matchedTitle: string,
  extract: string,
  mode: 'direct' | 'opensearch'
): boolean {
  if (!extract || !WIKI_MUSIC_CONTEXT_REGEX.test(extract)) {
    return false;
  }

  const qNorm = normalizeWikiTitleForCompare(artistQuery);
  const mNorm = normalizeWikiTitleForCompare(matchedTitle);
  if (!qNorm || !mNorm) return false;

  if (mode === 'opensearch') {
    const qLat = transliterateToLatin(qNorm);
    const mLat = transliterateToLatin(mNorm);
    const exactMatch = qNorm === mNorm || qLat === mLat;
    if (!exactMatch) {
      const sim = Math.max(
        normalizedLevenshteinSim(qNorm, mNorm),
        normalizedLevenshteinSim(qLat, mLat)
      );
      if (sim < 0.88) return false;
    }
  }

  return true;
}

/**
 * Spreads tracks so the same primary artist never plays twice back-to-back while alternatives remain.
 */
export function interleaveDiverseTracks<T extends { artist: string; title: string }>(
  tracks: readonly T[]
): T[] {
  if (tracks.length <= 2) return [...tracks];

  const remaining = [...tracks];
  const result: T[] = [];
  let lastArtist = '';

  while (remaining.length > 0) {
    const pickIdx = remaining.findIndex(
      (t) => extractPrimaryArtist(t.artist) !== lastArtist
    );
    const chosenIdx = pickIdx >= 0 ? pickIdx : 0;
    const [chosen] = remaining.splice(chosenIdx, 1);
    result.push(chosen);
    lastArtist = extractPrimaryArtist(chosen.artist);
  }

  return result;
}

const GENERIC_STOCK_PATTERN =
  /(afro\s*dj|desert\s+dunes|relaxation\s+music|meditation\s+sounds|deep\s+house\s+edit|lo-?fi\s*&\s*chill|lounge\s+house\s+bliss|study\s+beats|sleep\s+sounds|ambient\s+relaxation|chillout\s+electronica|various\s+artists|royalty\s+free|top\s+hits\s+band|top\s+hits\s+records|mashup|tribute\s+band|cover\s+band|karaoke|playlist\s*\||rain\s+sounds|white\s+noise|binaural\s+beats|yoga\s+music|spa\s+music)/i;

export function isGenericStockTrack(track: {
  artist: string;
  title: string;
  album?: string;
  duration?: number;
}): boolean {
  if (typeof track.duration === 'number' && track.duration > 600) return true;
  if (/[\u{1F300}-\u{1FAFF}]/u.test(`${track.artist} ${track.title}`)) return true;
  if (/\b[A-Z]{2}[A-Z0-9]{3}\d{7}\b/.test(track.title)) return true;
  const combined = `${track.artist} ${track.title} ${track.album || ''}`.toLowerCase();
  if (GENERIC_STOCK_PATTERN.test(combined)) return true;
  if (/\b(relaxation|meditation|healing\s+frequencies)\b/i.test(combined)) return true;
  return false;
}

const PRESET_VOCAL_NOISE_PATTERN =
  /(\btype\s+beat\b|\bfree\s+beat\b|\bfree\s+for\s+profit\b|\bprod\.?\s+by\b|\binstrumental\b|\bkaraoke\b|\bacapella\b|\ba\s*cappella\b|\bbacking\s+track\b|\bslowed\b|\bsped\s*up\b|\bnightcore\b|\b8d\s+audio\b|\bmashup\b|\bmegamix\b|\bwarm[\s-]?up\b|\bминус\b|\bминусовка\b|\bкараоке\b|\bбиты?\b\s*(для\s*рэпа|бесплатно))/i;

export function isPresetNoisyTrack(
  track: { artist: string; title: string; album?: string; duration?: number },
  waveId: string
): boolean {
  if (isGenericStockTrack(track)) return true;
  // Instrumental/phonk waves legitimately include phonk edits or instrumentals
  if (waveId === 'wave-focus' || waveId === 'wave-phonk') {
    return /\b(karaoke|минус|минусовка|type\s+beat|free\s+beat)\b/i.test(
      `${track.artist} ${track.title}`
    );
  }
  const combined = `${track.artist} ${track.title} ${track.album || ''}`;
  return PRESET_VOCAL_NOISE_PATTERN.test(combined);
}

export function isRussianTasteDominant(
  items: readonly { artist: string; title: string }[]
): boolean {
  if (items.length === 0) return false;
  let cyrillicHits = 0;
  for (const it of items) {
    if (/[а-яёА-ЯЁ]/.test(`${it.artist} ${it.title}`)) {
      cyrillicHits += 1;
    }
  }
  return cyrillicHits / items.length >= 0.3;
}

export function buildProportionalTasteMix<
  T extends { id: string; artist: string; title: string; album?: string; duration?: number }
>(options: {
  favoriteBucket: readonly T[];
  relatedBucket: readonly T[];
  freshBucket: readonly T[];
  excludeSet: Set<string>;
  targetCount?: number;
  mode?: 'mix' | 'shake';
  diversity?: 'favorite' | 'discover' | 'popular' | 'default';
  targetArtistName?: string;
}): T[] {
  const {
    favoriteBucket,
    relatedBucket,
    freshBucket,
    excludeSet,
    targetCount = 30,
    mode = 'mix',
    diversity = 'default',
    targetArtistName,
  } = options;

  const targetArtistKey = targetArtistName ? extractPrimaryArtist(targetArtistName) : '';
  const seenKeys = new Set<string>();
  const artistCounts = new Map<string, number>();

  const filterClean = (list: readonly T[], allowExcludedFallback: boolean): T[] => {
    const clean: T[] = [];
    for (const t of list) {
      if (isGenericStockTrack(t)) continue;
      const key = normalizeTrackKey(t.artist, t.title);
      if (!key || seenKeys.has(key)) continue;
      const isExcluded = excludeSet.has(t.id.toLowerCase()) || excludeSet.has(key);
      if (!allowExcludedFallback && isExcluded) continue;

      const primary = extractPrimaryArtist(t.artist);
      const maxPerArtist =
        targetArtistKey && primary === targetArtistKey ? 6 : targetArtistKey ? 3 : 2;
      const count = artistCounts.get(primary) || 0;
      if (primary && count >= maxPerArtist) continue;

      seenKeys.add(key);
      if (primary) artistCounts.set(primary, count + 1);
      clean.push(t);
    }
    return clean;
  };

  if (targetArtistKey) {
    const favClean = filterClean(favoriteBucket, false);
    const relClean = filterClean(relatedBucket, false);
    const merged = [...favClean, ...relClean];
    const targetItems = merged.filter((t) => extractPrimaryArtist(t.artist) === targetArtistKey);
    const otherItems = merged.filter((t) => extractPrimaryArtist(t.artist) !== targetArtistKey);
    const head = targetItems.slice(0, 2);
    const tail = interleaveDiverseTracks([...targetItems.slice(2), ...otherItems]);
    let combined = [...head, ...tail];
    if (combined.length < 10) {
      const fallback = filterClean([...favoriteBucket, ...relatedBucket], true);
      combined = [...combined, ...interleaveDiverseTracks(fallback)];
    }
    return combined.slice(0, targetCount);
  }

  // Filter fresh candidates strictly excluding queue/history first
  const favPool = filterClean(favoriteBucket, false);
  const relPool = filterClean(relatedBucket, false);
  const freshPool = filterClean(freshBucket, false);

  let favRatio = mode === 'shake' ? 0.25 : 0.35;
  let relRatio = mode === 'shake' ? 0.75 : 0.5;
  let freshRatio = mode === 'shake' ? 0 : 0.15;

  if (diversity === 'favorite') {
    favRatio = 0.55;
    relRatio = 0.4;
    freshRatio = 0.05;
  } else if (diversity === 'discover') {
    favRatio = 0.1;
    relRatio = 0.45;
    freshRatio = 0.45;
  } else if (diversity === 'popular') {
    favRatio = 0.25;
    relRatio = 0.35;
    freshRatio = 0.4;
  }

  const desiredFav = Math.round(targetCount * favRatio);
  const desiredRel = Math.round(targetCount * relRatio);
  const desiredFresh = Math.max(0, targetCount - desiredFav - desiredRel);

  const pickedFav = favPool.slice(0, desiredFav);
  const pickedRel = relPool.slice(0, desiredRel);
  const pickedFresh = freshRatio > 0 ? freshPool.slice(0, desiredFresh) : [];

  const chosenIds = new Set([...pickedFav, ...pickedRel, ...pickedFresh].map((t) => t.id));
  const combined: T[] = [...pickedFav, ...pickedRel, ...pickedFresh];

  // Top up any shortfall proportionally from leftovers without letting unrelated items dominate
  const remainingPool = [
    ...relPool.filter((t) => !chosenIds.has(t.id)),
    ...favPool.filter((t) => !chosenIds.has(t.id)),
    ...(freshRatio > 0 ? freshPool.filter((t) => !chosenIds.has(t.id)) : []),
  ];
  for (const extra of remainingPool) {
    if (combined.length >= targetCount) break;
    combined.push(extra);
  }

  // Only if total non-excluded pool is tiny (< 8 tracks), fill tail from excluded items
  if (combined.length < 8) {
    const tail = filterClean([...relatedBucket, ...favoriteBucket, ...freshBucket], true);
    for (const extra of tail) {
      if (combined.length >= Math.min(targetCount, 18)) break;
      combined.push(extra);
    }
  }

  return interleaveDiverseTracks(combined).slice(0, targetCount);
}

/**
 * Filters disliked and recently played tracks, pushing any fallback repeats strictly to the tail.
 */
export function filterWaveBatch<T extends { id: string; artist: string; title: string }>(
  tracks: readonly T[],
  options: {
    dislikedIds: readonly string[];
    excludeKeys: Set<string>;
    minDesired?: number;
  }
): T[] {
  const { dislikedIds, excludeKeys, minDesired = 8 } = options;
  const dislikedSet = new Set(dislikedIds);
  const seenKeys = new Set<string>();
  const fresh: T[] = [];
  const excludedTail: T[] = [];

  for (const track of tracks) {
    if (dislikedSet.has(track.id)) continue;
    const normKey = normalizeTrackKey(track.artist, track.title);
    if (seenKeys.has(normKey)) continue;
    seenKeys.add(normKey);

    if (excludeKeys.has(track.id.toLowerCase()) || excludeKeys.has(normKey)) {
      excludedTail.push(track);
    } else {
      fresh.push(track);
    }
  }

  const orderedFresh = interleaveDiverseTracks(fresh);
  if (orderedFresh.length >= minDesired || excludedTail.length === 0) {
    return orderedFresh;
  }

  const needed = Math.max(0, minDesired - orderedFresh.length);
  return [...orderedFresh, ...interleaveDiverseTracks(excludedTail).slice(0, needed)];
}

export interface LruCacheRecord {
  key: string;
  sizeBytes: number;
  lastAccessedAt: number;
}

export function computeLruEvictions<T extends LruCacheRecord>(
  entries: T[],
  maxBytes: number
): { keep: T[]; evict: T[] } {
  if (maxBytes <= 0) {
    return { keep: [], evict: [...entries] };
  }
  const sortedNewestFirst = [...entries].sort((a, b) => b.lastAccessedAt - a.lastAccessedAt);
  const keep: T[] = [];
  const evict: T[] = [];
  let runningBytes = 0;

  for (const entry of sortedNewestFirst) {
    if (runningBytes + entry.sizeBytes <= maxBytes || (keep.length === 0 && entry.sizeBytes <= maxBytes)) {
      keep.push(entry);
      runningBytes += entry.sizeBytes;
    } else {
      evict.push(entry);
    }
  }

  return { keep, evict };
}

export function parsePipeOrCommaList(raw: string, maxItems = 140): string[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  const sep = trimmed.includes('||') ? '||' : ',';
  return trimmed
    .split(sep)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, maxItems);
}

export function upgradeArtworkUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    if (
      host.endsWith('googleusercontent.com') ||
      host.endsWith('ggpht.com')
    ) {
      // Upgrade =w120-h120... or =s120... to crisp 600x600 square artwork
      const upgradedPath = parsed.pathname.replace(/=(?:w\d+-h\d+|s\d+)[^/]*$/i, '=w600-h600-l90-rj');
      if (upgradedPath !== parsed.pathname) {
        parsed.pathname = upgradedPath;
        return parsed.toString();
      }
      if (!parsed.pathname.includes('=')) {
        parsed.pathname = `${parsed.pathname}=w600-h600-l90-rj`;
        return parsed.toString();
      }
    }
    if (host.endsWith('ytimg.com')) {
      const upgradedPath = parsed.pathname.replace(
        /\/(?:default|mqdefault|sddefault)\.(jpg|webp)$/i,
        '/hqdefault.$1'
      );
      if (upgradedPath !== parsed.pathname) {
        parsed.pathname = upgradedPath;
        return parsed.toString();
      }
    }
    if (host.includes('mzstatic.com')) {
      return trimmed.replace(/100x100bb/i, '600x600bb');
    }
    return trimmed;
  } catch {
    return trimmed;
  }
}

export function parseNetscapeCookies(raw: string): { cookieHeader: string; sapisid: string } {
  if (!raw.trim()) return { cookieHeader: '', sapisid: '' };
  const pairs: string[] = [];
  let sapisid = '';

  for (const rawLine of raw.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    // Netscape cookie format uses tabs: domain, flag, path, secure, expires, name, value
    if (line.startsWith('#') && !line.startsWith('#HttpOnly_')) continue;
    const cleanLine = line.startsWith('#HttpOnly_') ? line.slice('#HttpOnly_'.length) : line;
    const cols = cleanLine.split('\t');
    if (cols.length >= 7) {
      const domain = cols[0].toLowerCase();
      const name = cols[5].trim();
      const value = cols[6].trim();
      if (!name || !value) continue;
      if (domain.includes('youtube.com') || domain.includes('google.com')) {
        pairs.push(`${name}=${value}`);
        if (name === 'SAPISID' || name === '__Secure-3PAPISID') {
          sapisid = value;
        }
      }
    }
  }

  return { cookieHeader: pairs.join('; '), sapisid };
}

export class ClientBreaker {
  private readonly cooldownUntil = new Map<string, number>();
  private readonly consecutiveFailures = new Map<string, number>();

  constructor(
    private readonly baseCooldownMs = 15_000,
    private readonly maxCooldownMs = 30_000
  ) {}

  isOpen(client: string, now = Date.now()): boolean {
    const until = this.cooldownUntil.get(client) || 0;
    if (now >= until) {
      if (until > 0) this.cooldownUntil.delete(client);
      return false;
    }
    return true;
  }

  recordSuccess(client: string): void {
    this.consecutiveFailures.delete(client);
    this.cooldownUntil.delete(client);
  }

  recordFailure(
    client: string,
    kind: 'bot_or_403' | 'network' | 'unplayable',
    now = Date.now()
  ): void {
    // Never trip breaker on per-video UNPLAYABLE/AGE restrictions
    if (kind === 'unplayable') return;
    const prev = this.consecutiveFailures.get(client) || 0;
    const next = prev + 1;
    this.consecutiveFailures.set(client, next);
    const delay = Math.min(this.maxCooldownMs, this.baseCooldownMs * next);
    this.cooldownUntil.set(client, now + delay);
  }

  resetAll(): void {
    this.cooldownUntil.clear();
    this.consecutiveFailures.clear();
  }
}

/**
 * Strips unexpanded MediaWiki template fragments (e.g. "Шаблон:Род.") and repairs
 * dangling parentheses or commas left in Wikipedia REST summaries.
 */
export function cleanWikiExtract(raw: string): string {
  if (!raw) return '';
  let text = raw
    .replace(/\{\{[^}]*\}\}/g, '')
    .replace(/Шаблон:[^)•\n;]+/gi, '')
    .replace(/,\s*\)/g, ')')
    .replace(/\(\s*[,;—–-]+\s*/g, '(')
    .replace(/\(\s*\)/g, '')
    .replace(/,\s*,+/g, ',')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();

  const openIdx = text.lastIndexOf('(');
  const closeIdx = text.lastIndexOf(')');
  if (openIdx > closeIdx) {
    const inside = text.slice(openIdx + 1).replace(/[,;\s]+$/, '').trim();
    text = inside ? `${text.slice(0, openIdx)}(${inside})` : text.slice(0, openIdx).trim();
  }

  return text
    .replace(/[,;\s]+$/, (m) => (m.includes(',') || m.includes(';') ? '.' : ''))
    .trim();
}

/**
 * Determines whether a track returned by wave/chart endpoints is valid for the
 * playback queue (including metadata-only YouTube Music / Deezer / iTunes tracks
 * whose audioUrl will be resolved on demand).
 */
export function isResolvableWaveTrack(track: {
  source?: string;
  audioUrl?: string;
  youtubeVideoId?: string;
}): boolean {
  if (track.source === 'seed') return false;
  return (
    Boolean(track.audioUrl) ||
    track.source === 'youtube' ||
    Boolean(track.youtubeVideoId) ||
    track.source === 'deezer' ||
    track.source === 'itunes'
  );
}

const NON_MUSIC_NOISE_REGEX =
  /(^|[^\p{L}\p{N}])(skit|скит|teaser|тизер|trailer|трейлер|snippet|сниппет|interlude|интерлюдия|intro|интро|outro|аутро)([^\p{L}\p{N}]|$)/iu;

export function isNonMusicNoiseTrack(track: {
  title?: string;
  duration?: number;
  explicitDuration?: boolean;
}): boolean {
  const dur = typeof track.duration === 'number' ? track.duration : 0;
  if (track.explicitDuration && dur > 0 && dur < 55) {
    return true;
  }
  const title = (track.title || '').trim();
  if (title && NON_MUSIC_NOISE_REGEX.test(title) && (dur === 0 || dur < 95)) {
    return true;
  }
  return false;
}

export function isTrackReadyForInstantPlayback(track: {
  source?: string;
  resolvedSource?: string;
  audioUrl?: string;
  duration?: number;
}): boolean {
  const src = track.resolvedSource || track.source;
  const isFullSource =
    src === 'cache' ||
    src === 'local' ||
    src === 'navidrome' ||
    src === 'jiosaavn' ||
    src === 'soundcloud' ||
    src === 'audius' ||
    src === 'youtube';
  return isFullSource && Boolean(track.audioUrl) && (track.duration || 0) > 55;
}

const CYRILLIC_LOOKALIKE_TO_LATIN: Record<string, string> = {
  а: 'a',
  в: 'b',
  с: 'c',
  е: 'e',
  ё: 'e',
  н: 'h',
  к: 'k',
  м: 'm',
  о: 'o',
  р: 'p',
  т: 't',
  у: 'y',
  х: 'x',
};

function foldLookalikeLatin(input: string): string {
  let out = '';
  for (const ch of input.toLowerCase()) {
    out += CYRILLIC_LOOKALIKE_TO_LATIN[ch] ?? ch;
  }
  return out.replace(/[^\p{L}\p{N}]/gu, '');
}

export function artistMatchesTargetLoose(candidateArtist: string, targetArtist: string): boolean {
  const targetKey = extractPrimaryArtist(targetArtist);
  const candKey = extractPrimaryArtist(candidateArtist);
  if (!targetKey || !candKey) return false;
  if (candKey === targetKey || candKey.includes(targetKey) || targetKey.includes(candKey)) {
    return true;
  }
  const tLat = transliterateToLatin(targetKey).replace(/\s+/g, '');
  const cLat = transliterateToLatin(candKey).replace(/\s+/g, '');
  if (cLat === tLat || cLat.includes(tLat) || tLat.includes(cLat)) {
    return true;
  }
  const tFold = foldLookalikeLatin(targetKey);
  const cFold = foldLookalikeLatin(candKey);
  return Boolean(tFold && cFold && (cFold === tFold || cFold.includes(tFold) || tFold.includes(cFold)));
}

/**
 * Ensures index 0 of a wave batch is a ready-to-play full track whenever one exists,
 * preferring tracks by the target artist while keeping the rest of the mix order intact.
 */
export function prioritizeReadyWaveTracks<
  T extends {
    artist: string;
    title: string;
    source?: string;
    resolvedSource?: string;
    audioUrl?: string;
    duration?: number;
  },
>(tracks: readonly T[], targetArtistName?: string): T[] {
  if (tracks.length <= 1) return [...tracks];
  const copy = [...tracks];

  let pickIdx = -1;
  if (targetArtistName) {
    pickIdx = copy.findIndex(
      (t) =>
        isTrackReadyForInstantPlayback(t) &&
        artistMatchesTargetLoose(t.artist, targetArtistName)
    );
  }
  if (pickIdx < 0) {
    pickIdx = copy.findIndex((t) => isTrackReadyForInstantPlayback(t));
  }
  if (pickIdx < 0 && targetArtistName) {
    pickIdx = copy.findIndex((t) => artistMatchesTargetLoose(t.artist, targetArtistName));
  }

  if (pickIdx > 0) {
    const [picked] = copy.splice(pickIdx, 1);
    copy.unshift(picked);
  }
  return copy;
}

/**
 * Races YouTube against fast full-track fallbacks (JioSaavn / SoundCloud) so a hanging
 * YouTube attempt never stalls playback for 9.5s when a verified fallback is already ready.
 * Gives YouTube a short grace window (`ytGraceMs`) to stay primary if it finishes quickly,
 * and still grants YouTube its full budget whenever all fast fallbacks miss.
 */
export async function pickFastPlaybackWinner<T extends { audioUrl: string }>(options: {
  ytPromise: Promise<T | null>;
  fastFallbacks: readonly Promise<T | null>[];
  audiusPromise: Promise<T | null>;
  ytGraceMs?: number;
}): Promise<T | null> {
  const { ytPromise, fastFallbacks, audiusPromise, ytGraceMs = 2600 } = options;

  let ytSettled = false;
  let ytResult: T | null = null;
  const safeYt = ytPromise
    .then((res) => {
      ytSettled = true;
      ytResult = res && res.audioUrl ? res : null;
      return ytResult;
    })
    .catch(() => {
      ytSettled = true;
      ytResult = null;
      return null;
    });

  if (fastFallbacks.length === 0) {
    const ytRes = await safeYt;
    if (ytRes) return ytRes;
    const audRes = await audiusPromise.catch(() => null);
    return audRes && audRes.audioUrl ? audRes : null;
  }

  let fastWinner: T | null = null;
  let remainingFast = fastFallbacks.length;

  const fastStatePromise = new Promise<T | null>((resolve) => {
    for (const p of fastFallbacks) {
      Promise.resolve(p)
        .then((res) => {
          remainingFast -= 1;
          if (!fastWinner && res && res.audioUrl) {
            fastWinner = res;
            resolve(fastWinner);
            return;
          }
          if (remainingFast <= 0 && !fastWinner) {
            resolve(null);
          }
        })
        .catch(() => {
          remainingFast -= 1;
          if (remainingFast <= 0 && !fastWinner) {
            resolve(null);
          }
        });
    }
  });

  // Race: either YouTube finishes first OR a fast fallback finishes first
  const firstEvent = await Promise.race([
    safeYt.then((res) => ({ kind: 'yt' as const, res })),
    fastStatePromise.then((res) => ({ kind: 'fast' as const, res })),
  ]);

  if (firstEvent.kind === 'yt') {
    if (firstEvent.res) return firstEvent.res;
    // YouTube finished early with null: return fast fallback if ready or await it
    const fallbackRes = fastWinner || (await fastStatePromise);
    if (fallbackRes) return fallbackRes;
    const audRes = await audiusPromise.catch(() => null);
    return audRes && audRes.audioUrl ? audRes : null;
  }

  // A fast branch settled before YouTube finished
  if (firstEvent.res) {
    // Fast fallback succeeded! Give YouTube only a brief grace window if still pending
    if (!ytSettled && ytGraceMs > 0) {
      let graceTimer: ReturnType<typeof setTimeout> | undefined;
      const ytOrGrace = await Promise.race([
        safeYt,
        new Promise<null>((resolve) => {
          graceTimer = setTimeout(() => resolve(null), ytGraceMs);
        }),
      ]).finally(() => {
        if (graceTimer) clearTimeout(graceTimer);
      });
      if (ytOrGrace) return ytOrGrace;
    } else if (ytResult) {
      return ytResult;
    }
    return firstEvent.res;
  }

  // All fast fallbacks returned null: let YouTube finish with its full remaining budget
  const ytFinal = await safeYt;
  if (ytFinal) return ytFinal;
  const audRes = await audiusPromise.catch(() => null);
  return audRes && audRes.audioUrl ? audRes : null;
}

export function computePointerSeekTarget(
  clientX: number,
  rectLeft: number,
  rectWidth: number,
  effectiveDurationSec: number
): { pct: number; seconds: number } {
  const safeWidth = Number.isFinite(rectWidth) && rectWidth > 0 ? rectWidth : 1;
  const ratio = Math.min(1, Math.max(0, (clientX - rectLeft) / safeWidth));
  const safeDur =
    Number.isFinite(effectiveDurationSec) && effectiveDurationSec > 0 ? effectiveDurationSec : 0;
  return {
    pct: ratio * 100,
    seconds: Number((ratio * safeDur).toFixed(2)),
  };
}

export function computePlainLyricSeekSeconds(
  lineIndex: number,
  totalLines: number,
  effectiveDurationSec: number
): number {
  if (!Number.isFinite(effectiveDurationSec) || effectiveDurationSec <= 0 || totalLines <= 1) {
    return 0;
  }
  const safeIdx = Math.min(Math.max(0, lineIndex), totalLines - 1);
  const ratio = safeIdx / totalLines;
  return Math.max(0, Math.min(effectiveDurationSec - 1, Math.round(ratio * effectiveDurationSec)));
}

export function resolveProxyHttpStatus(
  upstreamStatus: number,
  hasContentRangeHeader: boolean
): 200 | 206 {
  return upstreamStatus === 206 && hasContentRangeHeader ? 206 : 200;
}

export function buildOffsetStreamUrl(baseUrl: string, startSec: number): string {
  const cleanSec = Math.max(0, Math.floor(startSec));
  const [withoutQuery] = baseUrl.split('?');
  if (cleanSec <= 0) return withoutQuery;
  return `${withoutQuery}?start=${cleanSec}`;
}

export function buildCoverProxyUrl(src?: string, fallbackQuery?: string): string {
  const trimmed = (src || '').trim();
  if (!trimmed) return '';
  if (
    trimmed.startsWith('/') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('blob:')
  ) {
    return trimmed;
  }
  if (/^https?:\/\//i.test(trimmed)) {
    const cleanFallback = (fallbackQuery || '').replace(/\s+/g, ' ').trim();
    return cleanFallback
      ? `/api/cover-proxy?url=${encodeURIComponent(trimmed)}&q=${encodeURIComponent(cleanFallback)}`
      : `/api/cover-proxy?url=${encodeURIComponent(trimmed)}`;
  }
  return trimmed;
}

export function buildTrimmedSearchFallbackQuery(query: string): string | null {
  const tokens = query.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  if (tokens.length < 3) return null;
  const trimmed = tokens.slice(0, -1).join(' ');
  return trimmed.length >= 2 ? trimmed : null;
}

export interface SearchDerivedArtist {
  id: string;
  name: string;
  pictureUrl: string;
}

export interface SearchDerivedAlbum {
  id: string;
  title: string;
  artist: string;
  artistId?: string;
  coverUrl: string;
  year?: number;
}

export function deriveSearchEntitiesFromTracks<
  TTrack extends {
    artist: string;
    artistId?: string;
    title: string;
    album?: string;
    albumId?: string;
    coverUrl?: string;
    year?: number;
  },
>(
  tracks: readonly TTrack[],
  existingArtists: readonly SearchDerivedArtist[],
  existingAlbums: readonly SearchDerivedAlbum[],
  query: string
): { artists: SearchDerivedArtist[]; albums: SearchDerivedAlbum[] } {
  const queryNorm = transliterateToLatin(cleanCompareText(query));
  const queryTokens = queryNorm.split(' ').filter((t) => t.length >= 2);

  const artistsOut: SearchDerivedArtist[] = [...existingArtists];
  const seenArtists = new Set(
    artistsOut.map((a) => extractPrimaryArtist(a.name) || cleanCompareText(a.name)).filter(Boolean)
  );

  if (artistsOut.length < 6) {
    const artistStats = new Map<
      string,
      { name: string; id?: string; coverUrl?: string; score: number; count: number }
    >();

    for (const track of tracks) {
      const parts = track.artist
        .split(/,|&|\s+(?:feat\.?|ft\.?|featuring|x|×)\s+/i)
        .map((p) => p.trim())
        .filter((p) => p.length >= 2);
      const candidates = parts.length > 0 ? parts : [track.artist.trim()];

      for (const rawName of candidates) {
        const key = extractPrimaryArtist(rawName) || cleanCompareText(rawName);
        if (!key || seenArtists.has(key)) continue;
        const nameLat = transliterateToLatin(cleanCompareText(rawName));
        let tokenHits = 0;
        for (const tok of queryTokens) {
          if (nameLat.includes(tok) || key.includes(tok)) tokenHits += 1;
        }
        const cover =
          track.coverUrl && !track.coverUrl.startsWith('data:image/svg') ? track.coverUrl : '';
        const prev = artistStats.get(key);
        if (prev) {
          prev.count += 1;
          if (!prev.coverUrl && cover) prev.coverUrl = cover;
          prev.score = Math.max(prev.score, tokenHits * 10);
        } else {
          artistStats.set(key, {
            name: rawName,
            id: parts.length <= 1 ? track.artistId : undefined,
            coverUrl: cover,
            score: tokenHits * 10,
            count: 1,
          });
        }
      }
    }

    const sortedArtists = Array.from(artistStats.entries())
      .sort((a, b) => b[1].score + Math.min(b[1].count, 5) - (a[1].score + Math.min(a[1].count, 5)));

    for (const [key, item] of sortedArtists) {
      if (artistsOut.length >= 8) break;
      if (seenArtists.has(key)) continue;
      seenArtists.add(key);
      artistsOut.push({
        id: item.id || `art-${encodeURIComponent(item.name)}`,
        name: item.name,
        pictureUrl: item.coverUrl || '',
      });
    }
  }

  const albumsOut: SearchDerivedAlbum[] = [...existingAlbums];
  const seenAlbums = new Set(
    albumsOut.map((al) => `${extractPrimaryArtist(al.artist)}::${cleanCompareText(al.title)}`)
  );

  if (albumsOut.length < 6) {
    for (const track of tracks) {
      if (albumsOut.length >= 10) break;
      const albumTitle = (track.album || '').trim();
      if (!albumTitle) continue;
      const albKey = `${extractPrimaryArtist(track.artist)}::${cleanCompareText(albumTitle)}`;
      if (seenAlbums.has(albKey)) continue;
      seenAlbums.add(albKey);
      const cover =
        track.coverUrl && !track.coverUrl.startsWith('data:image/svg') ? track.coverUrl : '';
      albumsOut.push({
        id: track.albumId || `alb-${encodeURIComponent(`${track.artist}-${albumTitle}`)}`,
        title: albumTitle,
        artist: track.artist,
        artistId: track.artistId,
        coverUrl: cover,
        year: track.year,
      });
    }
  }

  return { artists: artistsOut, albums: albumsOut };
}

export function shouldResolveFallbackImmediately(settled: {
  hifi: boolean;
  yandex: boolean;
  youtube: boolean;
}): boolean {
  return Boolean(settled.hifi && settled.yandex && settled.youtube);
}

export interface ParsedHlsMediaPlaylist {
  mapUri: string;
  segmentUrls: string[];
  kind: 'fmp4' | 'ts' | 'mp3' | 'empty';
}

export function parseHlsMediaPlaylist(
  playlistText: string,
  baseUrl: string
): ParsedHlsMediaPlaylist {
  const lines = playlistText.split(/\r?\n/);
  let mapUri = '';
  const segmentUrls: string[] = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith('#EXT-X-MAP:')) {
      const m = /URI="([^"]+)"/.exec(line);
      if (m?.[1]) {
        try {
          mapUri = new URL(m[1], baseUrl).href;
        } catch {
          mapUri = '';
        }
      }
    } else if (!line.startsWith('#')) {
      try {
        segmentUrls.push(new URL(line, baseUrl).href);
      } catch {
        // skip malformed segment URI
      }
    }
  }

  if (segmentUrls.length === 0) {
    return { mapUri, segmentUrls, kind: 'empty' };
  }

  const isFmp4 =
    Boolean(mapUri) ||
    segmentUrls.some((u) => /\.(?:m4s|mp4|m4a)(?:$|\?)/i.test(u));
  if (isFmp4) {
    return { mapUri, segmentUrls, kind: 'fmp4' };
  }

  const isTs = segmentUrls.some((u) => /\.ts(?:$|\?)/i.test(u));
  if (isTs) {
    return { mapUri, segmentUrls, kind: 'ts' };
  }

  return { mapUri, segmentUrls, kind: 'mp3' };
}

export interface ItunesCoverCandidateInput {
  trackName?: string;
  collectionName?: string;
  artistName?: string;
  artworkUrl100?: string;
}

export function pickBestItunesCoverCandidate(
  targetQuery: string,
  items: readonly ItunesCoverCandidateInput[]
): string {
  const cleanQuery = cleanCompareText(targetQuery);
  if (!cleanQuery || items.length === 0) return '';

  const rawTokens = Array.from(new Set(cleanQuery.split(' ').filter(Boolean)));
  const significantTokens = rawTokens.filter((t) => t.length >= 2 || /^\d+$/.test(t));
  const queryTokens = significantTokens.length > 0 ? significantTokens : rawTokens;
  if (queryTokens.length === 0) return '';

  let bestUrl = '';
  let bestScore = 0;

  for (const item of items) {
    if (!item.artworkUrl100) continue;
    const candArtist = cleanCompareText(item.artistName || '');
    const candTrack = cleanCompareText(item.trackName || '');
    const candAlbum = cleanCompareText(item.collectionName || '');
    const candCombined = `${candArtist} ${candTrack} ${candAlbum}`.trim();
    if (!candCombined) continue;

    const candLat = transliterateToLatin(candCombined);
    const artistLat = transliterateToLatin(candArtist);

    let hits = 0;
    let artistHits = 0;
    for (const tok of queryTokens) {
      const tokLat = transliterateToLatin(tok);
      const hitCombined =
        candCombined.includes(tok) || (tokLat.length > 0 && candLat.includes(tokLat));
      if (hitCombined) {
        hits += 1;
        if (
          candArtist &&
          (candArtist.includes(tok) || (tokLat.length > 0 && artistLat.includes(tokLat)))
        ) {
          artistHits += 1;
        }
      }
    }

    const ratio = hits / queryTokens.length;
    if (queryTokens.length === 1) {
      if (hits < 1) continue;
    } else if (queryTokens.length === 2) {
      // Both tokens must match (prevents unrelated artist with same song title like "Дежавю")
      if (hits < 2) continue;
    } else {
      if (ratio < 0.6 || (candArtist && artistHits === 0)) continue;
    }

    const score = ratio * 100 + artistHits * 25 + (candTrack ? 5 : 0);
    if (score > bestScore) {
      bestScore = score;
      bestUrl = item.artworkUrl100.replace('100x100bb', '600x600bb');
    }
  }

  return bestUrl;
}



