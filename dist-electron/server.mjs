var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __esm = (fn, res) => function __init() {
  return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// src/utils/coverArt.ts
function createCoverDataUrl(title, artist, colors = ["#FFDB4D", "#D946EF", "#1D4ED8"], variant = 0) {
  const [c1, c2, c3] = colors;
  const seed = (title.length * 13 + artist.length * 7 + variant * 47) % 360;
  const cx1 = 120 + seed % 140;
  const cy1 = 100 + seed * 3 % 160;
  const cx2 = 280 - seed % 120;
  const cy2 = 270 - seed * 2 % 130;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="0 0 400 400">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${c1}" />
        <stop offset="52%" stop-color="${c2}" />
        <stop offset="100%" stop-color="${c3}" />
      </linearGradient>
      <radialGradient id="orb1" cx="35%" cy="30%" r="65%">
        <stop offset="0%" stop-color="#ffffff" stop-opacity="0.38" />
        <stop offset="100%" stop-color="#000000" stop-opacity="0.18" />
      </radialGradient>
      <radialGradient id="orb2" cx="70%" cy="75%" r="55%">
        <stop offset="0%" stop-color="${c1}" stop-opacity="0.55" />
        <stop offset="100%" stop-color="${c3}" stop-opacity="0" />
      </radialGradient>
    </defs>
    <rect width="400" height="400" fill="url(#bg)" />
    <rect width="400" height="400" fill="url(#orb1)" />
    <rect width="400" height="400" fill="url(#orb2)" />
    <g transform="translate(200 200) rotate(${seed})">
      <circle cx="${cx1 - 200}" cy="${cy1 - 200}" r="115" fill="${c1}" fill-opacity="0.34" />
      <circle cx="${cx2 - 200}" cy="${cy2 - 200}" r="88" fill="#000000" fill-opacity="0.24" />
      <rect x="-82" y="-82" width="164" height="164" rx="44" fill="none" stroke="#ffffff" stroke-opacity="0.28" stroke-width="4" />
      <circle cx="0" cy="0" r="34" fill="#ffffff" fill-opacity="0.16" />
    </g>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
function extractPaletteFromTrack(title, artist, explicitPalette) {
  if (explicitPalette) return explicitPalette;
  const palettes = [
    ["#4F6C9B", "#FFE000", "#312E81"],
    ["#38BDF8", "#6366F1", "#0F172A"],
    ["#34D399", "#059669", "#1E3A8A"],
    ["#FB923C", "#E11D48", "#4C1D95"],
    ["#FACC15", "#F97316", "#7F1D1D"],
    ["#A78BFA", "#EC4899", "#312E81"],
    ["#2DD4BF", "#0EA5E9", "#1E1B4B"]
  ];
  const key = `${artist}-${title}`;
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) {
    hash = hash * 31 + key.charCodeAt(i) >>> 0;
  }
  return palettes[hash % palettes.length];
}
var init_coverArt = __esm({
  "src/utils/coverArt.ts"() {
    "use strict";
  }
});

// src/utils/playbackMath.ts
function parseIso8601Duration(iso) {
  if (!iso) return 0;
  const match = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i);
  if (!match) return 0;
  const hours = Number(match[1] || 0);
  const mins = Number(match[2] || 0);
  const secs = Number(match[3] || 0);
  return hours * 3600 + mins * 60 + secs;
}
function parseYouTubeVideoId(input) {
  const trimmed = input.trim();
  if (!trimmed) return null;
  if (/^[A-Za-z0-9_-]{11}$/.test(trimmed)) {
    return trimmed;
  }
  try {
    const url = new URL(trimmed);
    const host = url.hostname.toLowerCase();
    if (host.includes("youtube.com") || host.includes("youtube-nocookie.com") || host.includes("youtu.be")) {
      if (host.includes("youtu.be")) {
        const seg = url.pathname.split("/").filter(Boolean)[0] || "";
        return /^[A-Za-z0-9_-]{11}$/.test(seg) ? seg : null;
      }
      const vParam = url.searchParams.get("v");
      if (vParam && /^[A-Za-z0-9_-]{11}$/.test(vParam)) {
        return vParam;
      }
      const parts = url.pathname.split("/").filter(Boolean);
      const embedIdx = parts.findIndex((p) => p === "embed" || p === "shorts" || p === "live");
      if (embedIdx >= 0 && parts[embedIdx + 1] && /^[A-Za-z0-9_-]{11}$/.test(parts[embedIdx + 1])) {
        return parts[embedIdx + 1];
      }
    }
  } catch {
    return null;
  }
  return null;
}
function transliterateToLatin(input) {
  let out = "";
  for (const ch of input.toLowerCase()) {
    out += CYRILLIC_TO_LATIN[ch] ?? ch;
  }
  return out.replace(/['’`]/g, "");
}
function cleanCompareText(str) {
  return str.toLowerCase().replace(/\((feat\.?|ft\.?|featuring)[^)]*\)/gi, "").replace(/\[[^\]]*\]/g, "").replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
}
function cleanSoundCloudArtist(artist) {
  return artist.split(/,|&|\/|\s+(?:feat\.?|ft\.?|featuring|x|×)\s+/i)[0].replace(/\((?:feat\.?|ft\.?|featuring)[^)]*\)/gi, "").replace(/\[[^\]]*\]/g, "").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}!)$]+$/gu, "").replace(/\s+/g, " ").trim();
}
function cleanSoundCloudTitle(title) {
  return title.replace(/\((?:feat\.?|ft\.?|featuring)[^)]*\)/gi, "").replace(/\[[^\]]*\]/g, "").replace(/\s+/g, " ").trim();
}
function extractPrimaryArtist(artist) {
  return cleanCompareText(cleanSoundCloudArtist(artist));
}
function normalizeTrackKey(artist, title) {
  const mainArtist = extractPrimaryArtist(artist);
  const cleanTitle = cleanCompareText(title);
  return `${mainArtist}::${cleanTitle}`;
}
function tokenOverlap(a, b) {
  const tokensA = new Set(a.split(" ").filter(Boolean));
  const tokensB = new Set(b.split(" ").filter(Boolean));
  if (tokensA.size === 0 || tokensB.size === 0) return 0;
  let hits = 0;
  for (const tok of tokensA) {
    if (tokensB.has(tok)) hits += 1;
  }
  return hits / Math.max(tokensA.size, tokensB.size);
}
function compareNormalizedStrings(a, b) {
  if (!a || !b) return 0;
  const aLat = transliterateToLatin(a);
  const bLat = transliterateToLatin(b);
  if (a === b || aLat === bLat) return 1;
  if (b.includes(a) || a.includes(b) || bLat.includes(aLat) || aLat.includes(bLat)) {
    return 0.82;
  }
  return Math.max(tokenOverlap(a, b), tokenOverlap(aLat, bLat));
}
function scoreTrackMatch(targetArtist, targetTitle, candArtist, candTitle, candDuration) {
  const tTitle = cleanCompareText(targetTitle);
  const cTitle = cleanCompareText(candTitle);
  const tArtist = cleanCompareText(targetArtist.split(",")[0].split("&")[0]);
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
    else score -= 22;
  }
  if (typeof candDuration === "number" && candDuration > 45) {
    score += 5;
  }
  return Math.max(0, Math.min(100, score));
}
function parseHttpRangeHeader(rangeHeader, totalBytes) {
  if (!rangeHeader || !Number.isFinite(totalBytes) || totalBytes <= 0) return null;
  const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
  if (!match) return null;
  const [, startStr, endStr] = match;
  if (!startStr && !endStr) return null;
  if (!startStr && endStr) {
    const suffixLen = Number(endStr);
    if (!Number.isFinite(suffixLen) || suffixLen <= 0) return null;
    const start2 = Math.max(0, totalBytes - suffixLen);
    return { start: start2, end: totalBytes - 1 };
  }
  const start = Number(startStr);
  const end = endStr ? Math.min(totalBytes - 1, Number(endStr)) : totalBytes - 1;
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start > end || start >= totalBytes) {
    return null;
  }
  return { start, end };
}
function isGoogleVideoUrl(rawUrl) {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    return host.endsWith("googlevideo.com");
  } catch {
    return false;
  }
}
function parseRequestedRangeWindow(rangeHeader) {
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
  const end = endStr ? Number(endStr) : void 0;
  return {
    isRangeRequest: true,
    start: Number.isFinite(start) && start >= 0 ? start : 0,
    end: typeof end === "number" && Number.isFinite(end) && end >= start ? end : void 0
  };
}
function computeBoundedUpstreamChunkRange(start, requestedEnd, totalBytesKnown, chunkSize = BOUNDED_RANGE_CHUNK_SIZE) {
  const safeStart = Math.max(0, Math.floor(start));
  const safeChunk = Math.max(1024, Math.floor(chunkSize));
  let end = safeStart + safeChunk - 1;
  if (typeof requestedEnd === "number" && Number.isFinite(requestedEnd) && requestedEnd >= safeStart) {
    end = Math.min(end, Math.floor(requestedEnd));
  }
  if (typeof totalBytesKnown === "number" && Number.isFinite(totalBytesKnown) && totalBytesKnown > 0) {
    end = Math.min(end, Math.floor(totalBytesKnown) - 1);
  }
  return { start: safeStart, end: Math.max(safeStart, end) };
}
function parseContentRangeHeader(header) {
  if (!header) return null;
  const match = /^bytes\s+(\d+)-(\d+)\/(\d+|\*)$/i.exec(header.trim());
  if (!match) return null;
  const start = Number(match[1]);
  const end = Number(match[2]);
  const total = match[3] === "*" ? null : Number(match[3]);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return null;
  if (total !== null && (!Number.isFinite(total) || total <= 0)) return null;
  return { start, end, total };
}
function hasNonStudioStopWords(candidateTitle, targetContext = "") {
  const titleLower = candidateTitle.toLowerCase();
  const targetLower = targetContext.toLowerCase();
  for (const kw of SOUNDCLOUD_STOP_WORDS) {
    const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}([^\\p{L}\\p{N}]|$)`, "iu");
    if (regex.test(titleLower) && !regex.test(targetLower)) {
      return true;
    }
  }
  return false;
}
function allTokensAppearInText(needle, haystack) {
  const nTokens = needle.split(" ").filter(Boolean);
  if (nTokens.length === 0) return false;
  const hClean = haystack;
  const hTokens = new Set(hClean.split(" ").filter(Boolean));
  const hLat = transliterateToLatin(hClean);
  const hLatTokens = new Set(hLat.split(" ").filter(Boolean));
  return nTokens.every((tok) => {
    const tokLat = transliterateToLatin(tok);
    return hTokens.has(tok) || hLatTokens.has(tokLat) || tok.length >= 3 && hClean.includes(tok) || tokLat.length >= 3 && hLat.includes(tokLat);
  });
}
function scoreYouTubeStudioCandidate(input) {
  const {
    targetArtist,
    targetTitle,
    expectedDurationSec = 0,
    candidateTitle,
    candidateChannel = "",
    candidateDurationSec = 0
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
  if (chanLower.includes("- topic") || titleLower.includes("provided to youtube")) {
    score += 18;
  }
  if (titleLower.includes("official audio") || titleLower.includes("audio")) {
    score += 10;
  }
  for (const kw of NON_STUDIO_KEYWORDS) {
    if (titleLower.includes(kw) && !targetCombined.includes(kw)) {
      score -= kw === "official video" || kw === "music video" || kw === "\u043A\u043B\u0438\u043F" ? 12 : 28;
    }
  }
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
function scoreSoundCloudCandidate(input) {
  const {
    targetArtist,
    targetTitle,
    expectedDurationSec = 0,
    candidateTitle,
    candidateUploader = "",
    candidateDurationSec = 0
  } = input;
  if (candidateDurationSec > 0 && candidateDurationSec <= 45) {
    return 0;
  }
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
    const parsedTitle = dashSplit.slice(1).join(" - ").trim();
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
  const cleanTargetArtist = cleanCompareText(targetArtist.split(",")[0].split("&")[0]);
  const cleanTargetTitle = cleanCompareText(targetTitle);
  const cleanCandTitle = cleanCompareText(candidateTitle);
  const targetCombined = `${targetArtist} ${targetTitle}`.toLowerCase();
  const hasStopWords = hasNonStudioStopWords(candidateTitle, targetCombined);
  if (candidateDurationSec > 50 && !hasStopWords && cleanTargetArtist && cleanTargetTitle && allTokensAppearInText(cleanTargetArtist, cleanCandTitle) && allTokensAppearInText(cleanTargetTitle, cleanCandTitle)) {
    bestMatch = Math.max(bestMatch, 92);
  } else if (cleanTargetArtist && cleanTargetTitle && compareNormalizedStrings(cleanTargetArtist, cleanCandTitle) >= 0.8 && compareNormalizedStrings(cleanTargetTitle, cleanCandTitle) >= 0.8) {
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
function scoreAudiusOriginalCandidate(input) {
  const {
    targetArtist,
    targetTitle,
    expectedDurationSec = 0,
    candidateTitle,
    candidateArtist,
    candidateDurationSec = 0
  } = input;
  if (candidateDurationSec > 0 && candidateDurationSec <= 60 && (expectedDurationSec === 0 || expectedDurationSec > 60)) {
    return 0;
  }
  const candCombinedLower = `${candidateArtist} ${candidateTitle}`.toLowerCase();
  const targetCombinedLower = `${targetArtist} ${targetTitle}`.toLowerCase();
  for (const kw of AUDIUS_FORBIDDEN_MIX_KEYWORDS) {
    const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}([^\\p{L}\\p{N}]|$)`, "iu");
    if (regex.test(candCombinedLower) && !regex.test(targetCombinedLower)) {
      return 0;
    }
  }
  const tArtist = cleanCompareText(targetArtist.split(",")[0].split("&")[0]);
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
  if (expectedDurationSec > 45 && candidateDurationSec > 0 && Math.abs(candidateDurationSec - expectedDurationSec) > 50) {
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
function normalizeWikiTitleForCompare(raw) {
  return cleanCompareText(raw.replace(/\([^)]*\)/g, ""));
}
function normalizedLevenshteinSim(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const m = a.length;
  const n = b.length;
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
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
function isValidArtistWikiArticle(artistQuery, matchedTitle, extract, mode) {
  if (!extract || !WIKI_MUSIC_CONTEXT_REGEX.test(extract)) {
    return false;
  }
  const qNorm = normalizeWikiTitleForCompare(artistQuery);
  const mNorm = normalizeWikiTitleForCompare(matchedTitle);
  if (!qNorm || !mNorm) return false;
  if (mode === "opensearch") {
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
function interleaveDiverseTracks(tracks) {
  if (tracks.length <= 2) return [...tracks];
  const remaining = [...tracks];
  const result = [];
  let lastArtist = "";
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
function isGenericStockTrack(track) {
  if (typeof track.duration === "number" && track.duration > 600) return true;
  if (/[\u{1F300}-\u{1FAFF}]/u.test(`${track.artist} ${track.title}`)) return true;
  if (/\b[A-Z]{2}[A-Z0-9]{3}\d{7}\b/.test(track.title)) return true;
  const combined = `${track.artist} ${track.title} ${track.album || ""}`.toLowerCase();
  if (GENERIC_STOCK_PATTERN.test(combined)) return true;
  if (/\b(relaxation|meditation|healing\s+frequencies)\b/i.test(combined)) return true;
  return false;
}
function isRussianTasteDominant(items) {
  if (items.length === 0) return false;
  let cyrillicHits = 0;
  for (const it of items) {
    if (/[а-яёА-ЯЁ]/.test(`${it.artist} ${it.title}`)) {
      cyrillicHits += 1;
    }
  }
  return cyrillicHits / items.length >= 0.3;
}
function buildProportionalTasteMix(options) {
  const {
    favoriteBucket,
    relatedBucket,
    freshBucket,
    excludeSet,
    targetCount = 30,
    mode = "mix",
    diversity = "default",
    targetArtistName
  } = options;
  const targetArtistKey = targetArtistName ? extractPrimaryArtist(targetArtistName) : "";
  const seenKeys = /* @__PURE__ */ new Set();
  const artistCounts = /* @__PURE__ */ new Map();
  const filterClean = (list, allowExcludedFallback) => {
    const clean = [];
    for (const t of list) {
      if (isGenericStockTrack(t)) continue;
      const key = normalizeTrackKey(t.artist, t.title);
      if (!key || seenKeys.has(key)) continue;
      const isExcluded = excludeSet.has(t.id.toLowerCase()) || excludeSet.has(key);
      if (!allowExcludedFallback && isExcluded) continue;
      const primary = extractPrimaryArtist(t.artist);
      const maxPerArtist = targetArtistKey && primary === targetArtistKey ? 6 : targetArtistKey ? 3 : 2;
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
    let combined2 = [...head, ...tail];
    if (combined2.length < 10) {
      const fallback = filterClean([...favoriteBucket, ...relatedBucket], true);
      combined2 = [...combined2, ...interleaveDiverseTracks(fallback)];
    }
    return combined2.slice(0, targetCount);
  }
  const favPool = filterClean(favoriteBucket, false);
  const relPool = filterClean(relatedBucket, false);
  const freshPool = filterClean(freshBucket, false);
  let favRatio = mode === "shake" ? 0.25 : 0.35;
  let relRatio = mode === "shake" ? 0.75 : 0.5;
  let freshRatio = mode === "shake" ? 0 : 0.15;
  if (diversity === "favorite") {
    favRatio = 0.55;
    relRatio = 0.4;
    freshRatio = 0.05;
  } else if (diversity === "discover") {
    favRatio = 0.1;
    relRatio = 0.45;
    freshRatio = 0.45;
  } else if (diversity === "popular") {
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
  const combined = [...pickedFav, ...pickedRel, ...pickedFresh];
  const remainingPool = [
    ...relPool.filter((t) => !chosenIds.has(t.id)),
    ...favPool.filter((t) => !chosenIds.has(t.id)),
    ...freshRatio > 0 ? freshPool.filter((t) => !chosenIds.has(t.id)) : []
  ];
  for (const extra of remainingPool) {
    if (combined.length >= targetCount) break;
    combined.push(extra);
  }
  if (combined.length < 8) {
    const tail = filterClean([...relatedBucket, ...favoriteBucket, ...freshBucket], true);
    for (const extra of tail) {
      if (combined.length >= Math.min(targetCount, 18)) break;
      combined.push(extra);
    }
  }
  return interleaveDiverseTracks(combined).slice(0, targetCount);
}
function computeLruEvictions(entries, maxBytes) {
  if (maxBytes <= 0) {
    return { keep: [], evict: [...entries] };
  }
  const sortedNewestFirst = [...entries].sort((a, b) => b.lastAccessedAt - a.lastAccessedAt);
  const keep = [];
  const evict = [];
  let runningBytes = 0;
  for (const entry of sortedNewestFirst) {
    if (runningBytes + entry.sizeBytes <= maxBytes || keep.length === 0 && entry.sizeBytes <= maxBytes) {
      keep.push(entry);
      runningBytes += entry.sizeBytes;
    } else {
      evict.push(entry);
    }
  }
  return { keep, evict };
}
function parsePipeOrCommaList(raw, maxItems = 140) {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  const sep = trimmed.includes("||") ? "||" : ",";
  return trimmed.split(sep).map((s) => s.trim()).filter(Boolean).slice(0, maxItems);
}
function upgradeArtworkUrl(rawUrl) {
  const trimmed = rawUrl.trim();
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    if (host.endsWith("googleusercontent.com") || host.endsWith("ggpht.com")) {
      const upgradedPath = parsed.pathname.replace(/=(?:w\d+-h\d+|s\d+)[^/]*$/i, "=w600-h600-l90-rj");
      if (upgradedPath !== parsed.pathname) {
        parsed.pathname = upgradedPath;
        return parsed.toString();
      }
      if (!parsed.pathname.includes("=")) {
        parsed.pathname = `${parsed.pathname}=w600-h600-l90-rj`;
        return parsed.toString();
      }
    }
    if (host.endsWith("ytimg.com")) {
      const upgradedPath = parsed.pathname.replace(
        /\/(?:default|mqdefault|sddefault)\.(jpg|webp)$/i,
        "/hqdefault.$1"
      );
      if (upgradedPath !== parsed.pathname) {
        parsed.pathname = upgradedPath;
        return parsed.toString();
      }
    }
    if (host.includes("mzstatic.com")) {
      return trimmed.replace(/100x100bb/i, "600x600bb");
    }
    return trimmed;
  } catch {
    return trimmed;
  }
}
function parseNetscapeCookies(raw) {
  if (!raw.trim()) return { cookieHeader: "", sapisid: "" };
  const pairs = [];
  let sapisid = "";
  for (const rawLine of raw.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith("#") && !line.startsWith("#HttpOnly_")) continue;
    const cleanLine = line.startsWith("#HttpOnly_") ? line.slice("#HttpOnly_".length) : line;
    const cols = cleanLine.split("	");
    if (cols.length >= 7) {
      const domain = cols[0].toLowerCase();
      const name = cols[5].trim();
      const value = cols[6].trim();
      if (!name || !value) continue;
      if (domain.includes("youtube.com") || domain.includes("google.com")) {
        pairs.push(`${name}=${value}`);
        if (name === "SAPISID" || name === "__Secure-3PAPISID") {
          sapisid = value;
        }
      }
    }
  }
  return { cookieHeader: pairs.join("; "), sapisid };
}
function cleanWikiExtract(raw) {
  if (!raw) return "";
  let text = raw.replace(/\{\{[^}]*\}\}/g, "").replace(/Шаблон:[^)•\n;]+/gi, "").replace(/,\s*\)/g, ")").replace(/\(\s*[,;—–-]+\s*/g, "(").replace(/\(\s*\)/g, "").replace(/,\s*,+/g, ",").replace(/\s+([,.;:!?])/g, "$1").replace(/\s{2,}/g, " ").trim();
  const openIdx = text.lastIndexOf("(");
  const closeIdx = text.lastIndexOf(")");
  if (openIdx > closeIdx) {
    const inside = text.slice(openIdx + 1).replace(/[,;\s]+$/, "").trim();
    text = inside ? `${text.slice(0, openIdx)}(${inside})` : text.slice(0, openIdx).trim();
  }
  return text.replace(/[,;\s]+$/, (m) => m.includes(",") || m.includes(";") ? "." : "").trim();
}
function isNonMusicNoiseTrack(track) {
  const dur = typeof track.duration === "number" ? track.duration : 0;
  if (track.explicitDuration && dur > 0 && dur < 55) {
    return true;
  }
  const title = (track.title || "").trim();
  if (title && NON_MUSIC_NOISE_REGEX.test(title) && (dur === 0 || dur < 95)) {
    return true;
  }
  return false;
}
function isTrackReadyForInstantPlayback(track) {
  const src = track.resolvedSource || track.source;
  const isFullSource = src === "cache" || src === "local" || src === "navidrome" || src === "jiosaavn" || src === "soundcloud" || src === "audius" || src === "youtube";
  return isFullSource && Boolean(track.audioUrl) && (track.duration || 0) > 55;
}
function foldLookalikeLatin(input) {
  let out = "";
  for (const ch of input.toLowerCase()) {
    out += CYRILLIC_LOOKALIKE_TO_LATIN[ch] ?? ch;
  }
  return out.replace(/[^\p{L}\p{N}]/gu, "");
}
function artistMatchesTargetLoose(candidateArtist, targetArtist) {
  const targetKey = extractPrimaryArtist(targetArtist);
  const candKey = extractPrimaryArtist(candidateArtist);
  if (!targetKey || !candKey) return false;
  if (candKey === targetKey || candKey.includes(targetKey) || targetKey.includes(candKey)) {
    return true;
  }
  const tLat = transliterateToLatin(targetKey).replace(/\s+/g, "");
  const cLat = transliterateToLatin(candKey).replace(/\s+/g, "");
  if (cLat === tLat || cLat.includes(tLat) || tLat.includes(cLat)) {
    return true;
  }
  const tFold = foldLookalikeLatin(targetKey);
  const cFold = foldLookalikeLatin(candKey);
  return Boolean(tFold && cFold && (cFold === tFold || cFold.includes(tFold) || tFold.includes(cFold)));
}
function prioritizeReadyWaveTracks(tracks, targetArtistName) {
  if (tracks.length <= 1) return [...tracks];
  const copy = [...tracks];
  let pickIdx = -1;
  if (targetArtistName) {
    pickIdx = copy.findIndex(
      (t) => isTrackReadyForInstantPlayback(t) && artistMatchesTargetLoose(t.artist, targetArtistName)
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
async function pickFastPlaybackWinner(options) {
  const { ytPromise, fastFallbacks, audiusPromise, ytGraceMs = 2600 } = options;
  let ytSettled = false;
  let ytResult = null;
  const safeYt = ytPromise.then((res) => {
    ytSettled = true;
    ytResult = res && res.audioUrl ? res : null;
    return ytResult;
  }).catch(() => {
    ytSettled = true;
    ytResult = null;
    return null;
  });
  if (fastFallbacks.length === 0) {
    const ytRes = await safeYt;
    if (ytRes) return ytRes;
    const audRes2 = await audiusPromise.catch(() => null);
    return audRes2 && audRes2.audioUrl ? audRes2 : null;
  }
  let fastWinner = null;
  let remainingFast = fastFallbacks.length;
  const fastStatePromise = new Promise((resolve) => {
    for (const p of fastFallbacks) {
      Promise.resolve(p).then((res) => {
        remainingFast -= 1;
        if (!fastWinner && res && res.audioUrl) {
          fastWinner = res;
          resolve(fastWinner);
          return;
        }
        if (remainingFast <= 0 && !fastWinner) {
          resolve(null);
        }
      }).catch(() => {
        remainingFast -= 1;
        if (remainingFast <= 0 && !fastWinner) {
          resolve(null);
        }
      });
    }
  });
  const firstEvent = await Promise.race([
    safeYt.then((res) => ({ kind: "yt", res })),
    fastStatePromise.then((res) => ({ kind: "fast", res }))
  ]);
  if (firstEvent.kind === "yt") {
    if (firstEvent.res) return firstEvent.res;
    const fallbackRes = fastWinner || await fastStatePromise;
    if (fallbackRes) return fallbackRes;
    const audRes2 = await audiusPromise.catch(() => null);
    return audRes2 && audRes2.audioUrl ? audRes2 : null;
  }
  if (firstEvent.res) {
    if (!ytSettled && ytGraceMs > 0) {
      let graceTimer;
      const ytOrGrace = await Promise.race([
        safeYt,
        new Promise((resolve) => {
          graceTimer = setTimeout(() => resolve(null), ytGraceMs);
        })
      ]).finally(() => {
        if (graceTimer) clearTimeout(graceTimer);
      });
      if (ytOrGrace) return ytOrGrace;
    } else if (ytResult) {
      return ytResult;
    }
    return firstEvent.res;
  }
  const ytFinal = await safeYt;
  if (ytFinal) return ytFinal;
  const audRes = await audiusPromise.catch(() => null);
  return audRes && audRes.audioUrl ? audRes : null;
}
var CYRILLIC_TO_LATIN, BOUNDED_RANGE_CHUNK_SIZE, NON_STUDIO_KEYWORDS, SOUNDCLOUD_STOP_WORDS, AUDIUS_FORBIDDEN_MIX_KEYWORDS, WIKI_MUSIC_CONTEXT_REGEX, GENERIC_STOCK_PATTERN, ClientBreaker, NON_MUSIC_NOISE_REGEX, CYRILLIC_LOOKALIKE_TO_LATIN;
var init_playbackMath = __esm({
  "src/utils/playbackMath.ts"() {
    "use strict";
    CYRILLIC_TO_LATIN = {
      \u0430: "a",
      \u0431: "b",
      \u0432: "v",
      \u0433: "g",
      \u0434: "d",
      \u0435: "e",
      \u0451: "yo",
      \u0436: "zh",
      \u0437: "z",
      \u0438: "i",
      \u0439: "y",
      \u043A: "k",
      \u043B: "l",
      \u043C: "m",
      \u043D: "n",
      \u043E: "o",
      \u043F: "p",
      \u0440: "r",
      \u0441: "s",
      \u0442: "t",
      \u0443: "u",
      \u0444: "f",
      \u0445: "kh",
      \u0446: "ts",
      \u0447: "ch",
      \u0448: "sh",
      \u0449: "shch",
      \u044A: "",
      \u044B: "y",
      \u044C: "",
      \u044D: "e",
      \u044E: "yu",
      \u044F: "ya"
    };
    BOUNDED_RANGE_CHUNK_SIZE = 1048576;
    NON_STUDIO_KEYWORDS = [
      "live",
      "concert",
      "\u043A\u043E\u043D\u0446\u0435\u0440\u0442",
      "cover",
      "\u043A\u0430\u0432\u0435\u0440",
      "remix",
      "\u0440\u0435\u043C\u0438\u043A\u0441",
      "slowed",
      "speed up",
      "speed down",
      "sped up",
      "reverb",
      "nightcore",
      "8d",
      "reaction",
      "\u0440\u0435\u0430\u043A\u0446\u0438\u044F",
      "karaoke",
      "\u043A\u0430\u0440\u0430\u043E\u043A\u0435",
      "instrumental",
      "\u043C\u0438\u043D\u0443\u0441",
      "type beat",
      "teaser",
      "trailer",
      "\u043A\u043B\u0438\u043F",
      "official video",
      "music video"
    ];
    SOUNDCLOUD_STOP_WORDS = [
      "remix",
      "\u0440\u0435\u043C\u0438\u043A\u0441",
      "slowed",
      "speed up",
      "sped up",
      "reverb",
      "nightcore",
      "8d",
      "cover",
      "\u043A\u0430\u0432\u0435\u0440",
      "live",
      "karaoke",
      "\u043A\u0430\u0440\u0430\u043E\u043A\u0435",
      "instrumental",
      "\u043C\u0438\u043D\u0443\u0441",
      "type beat"
    ];
    AUDIUS_FORBIDDEN_MIX_KEYWORDS = [
      "remix",
      "bootleg",
      "cover",
      "edit",
      "flip",
      "type beat",
      "slowed",
      "reverb",
      "8d",
      "nightcore",
      "mashup",
      "karaoke",
      "instrumental",
      "sped up",
      "speed up"
    ];
    WIKI_MUSIC_CONTEXT_REGEX = /(певец|певица|музыкант|музыкальн|группа|рок-группа|поп-группа|рэпер|хип-хоп|диджей|исполнител|композитор|автор песен|альбом|сингл|лейбл|вокалист|гитарист|барабанщик|продюсер|дискограф|singer|musician|musical|band|rapper|hip[\s-]hop|disc jockey|\bdj\b|composer|songwriter|record producer|album|single|discography|vocalist|guitarist|recording artist|rock group|pop duo|electronic music)/i;
    GENERIC_STOCK_PATTERN = /(afro\s*dj|desert\s+dunes|relaxation\s+music|meditation\s+sounds|deep\s+house\s+edit|lo-?fi\s*&\s*chill|lounge\s+house\s+bliss|study\s+beats|sleep\s+sounds|ambient\s+relaxation|chillout\s+electronica|various\s+artists|royalty\s+free|top\s+hits\s+band|top\s+hits\s+records|mashup|tribute\s+band|cover\s+band|karaoke|playlist\s*\||rain\s+sounds|white\s+noise|binaural\s+beats|yoga\s+music|spa\s+music)/i;
    ClientBreaker = class {
      constructor(baseCooldownMs = 15e3, maxCooldownMs = 3e4) {
        this.baseCooldownMs = baseCooldownMs;
        this.maxCooldownMs = maxCooldownMs;
        this.cooldownUntil = /* @__PURE__ */ new Map();
        this.consecutiveFailures = /* @__PURE__ */ new Map();
      }
      isOpen(client, now = Date.now()) {
        const until = this.cooldownUntil.get(client) || 0;
        if (now >= until) {
          if (until > 0) this.cooldownUntil.delete(client);
          return false;
        }
        return true;
      }
      recordSuccess(client) {
        this.consecutiveFailures.delete(client);
        this.cooldownUntil.delete(client);
      }
      recordFailure(client, kind, now = Date.now()) {
        if (kind === "unplayable") return;
        const prev = this.consecutiveFailures.get(client) || 0;
        const next = prev + 1;
        this.consecutiveFailures.set(client, next);
        const delay = Math.min(this.maxCooldownMs, this.baseCooldownMs * next);
        this.cooldownUntil.set(client, now + delay);
      }
      resetAll() {
        this.cooldownUntil.clear();
        this.consecutiveFailures.clear();
      }
    };
    NON_MUSIC_NOISE_REGEX = /(^|[^\p{L}\p{N}])(skit|скит|teaser|тизер|trailer|трейлер|snippet|сниппет|interlude|интерлюдия|intro|интро|outro|аутро)([^\p{L}\p{N}]|$)/iu;
    CYRILLIC_LOOKALIKE_TO_LATIN = {
      \u0430: "a",
      \u0432: "b",
      \u0441: "c",
      \u0435: "e",
      \u0451: "e",
      \u043D: "h",
      \u043A: "k",
      \u043C: "m",
      \u043E: "o",
      \u0440: "p",
      \u0442: "t",
      \u0443: "y",
      \u0445: "x"
    };
  }
});

// src/server/ytdlpService.ts
import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import { promisify } from "node:util";
function getLastYtDlpError() {
  return lastYtDlpError;
}
function getYtDlpDiagnostics() {
  return diagnostics;
}
function getAudioCacheDir() {
  return CACHE_DIR;
}
function makeTrackHash(artist, title) {
  const norm = normalizeTrackKey(artist, title);
  return crypto.createHash("sha1").update(norm).digest("hex").slice(0, 16);
}
function isPrivateHost(hostname) {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (lower === "localhost" || lower.endsWith(".local") || lower === "metadata.google.internal") {
    return true;
  }
  const ipVer = net.isIP(lower);
  if (ipVer === 4) {
    const p = lower.split(".").map(Number);
    if (p[0] === 127 || p[0] === 10 || p[0] === 0) return true;
    if (p[0] === 169 && p[1] === 254) return true;
    if (p[0] === 172 && p[1] >= 16 && p[1] <= 31) return true;
    if (p[0] === 192 && p[1] === 168) return true;
  } else if (ipVer === 6) {
    return lower === "::1" || lower === "::" || lower.startsWith("fe80:") || lower.startsWith("fc") || lower.startsWith("fd");
  }
  return false;
}
function isSafeHttpUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    if (isPrivateHost(parsed.hostname)) return false;
    return true;
  } catch {
    return false;
  }
}
async function runQuickVersion(bin, args) {
  try {
    const { stdout } = await execFileAsync(bin, args, {
      timeout: 3500,
      windowsHide: true
    });
    const firstLine = stdout.split(/\r?\n/)[0]?.trim() || "";
    return firstLine || "ok";
  } catch {
    return null;
  }
}
async function detectBinaries() {
  const [ytdlpVer, ffmpegVer, denoVer, nodeVer] = await Promise.all([
    runQuickVersion("yt-dlp", ["--version"]),
    runQuickVersion("ffmpeg", ["-version"]),
    runQuickVersion("deno", ["--version"]),
    runQuickVersion("node", ["--version"])
  ]);
  let jsRuntime = "none";
  let jsRuntimeVersion = "";
  if (denoVer) {
    jsRuntime = "deno";
    jsRuntimeVersion = denoVer.replace(/^deno\s+/i, "");
  } else if (nodeVer) {
    jsRuntime = "node";
    jsRuntimeVersion = nodeVer;
  }
  diagnostics = {
    ytdlpInstalled: Boolean(ytdlpVer),
    ytdlpVersion: ytdlpVer || "",
    ffmpegInstalled: Boolean(ffmpegVer),
    ffmpegVersion: ffmpegVer ? ffmpegVer.split(" ").slice(0, 3).join(" ") : "",
    jsRuntime,
    jsRuntimeVersion,
    checkedAt: Date.now()
  };
  return diagnostics;
}
async function initYtDlpAndCache(maxMb) {
  if (typeof maxMb === "number" && maxMb >= 256 && maxMb <= 8192) {
    cacheMaxMb = maxMb;
  }
  await fsp.mkdir(CACHE_DIR, { recursive: true });
  if (fs.existsSync(CACHE_INDEX_FILE)) {
    try {
      const raw = await fsp.readFile(CACHE_INDEX_FILE, "utf8");
      const parsed = JSON.parse(raw);
      const valid = {};
      for (const [k, entry] of Object.entries(parsed)) {
        const filePath = path.join(CACHE_DIR, entry.fileName);
        if (entry.fileName && fs.existsSync(filePath)) {
          const stat = fs.statSync(filePath);
          if (stat.size > MIN_VALID_AUDIO_BYTES) {
            valid[k] = entry;
          }
        }
      }
      cacheIndex = valid;
    } catch {
      cacheIndex = {};
    }
  }
  await enforceLruLimit();
  await detectBinaries();
}
function setAudioCacheMaxMb(maxMb) {
  if (Number.isFinite(maxMb) && maxMb >= 256 && maxMb <= 8192) {
    cacheMaxMb = Math.round(maxMb);
    void enforceLruLimit();
  }
}
function getAudioCacheStats() {
  let bytes = 0;
  const entries = Object.values(cacheIndex);
  for (const e of entries) bytes += e.sizeBytes;
  return {
    count: entries.length,
    bytes,
    maxMb: cacheMaxMb,
    diagnostics
  };
}
async function persistCacheIndex() {
  await fsp.mkdir(CACHE_DIR, { recursive: true });
  await fsp.writeFile(CACHE_INDEX_FILE, JSON.stringify(cacheIndex, null, 2), "utf8");
}
function schedulePersistCacheIndex() {
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    void persistCacheIndex().catch(() => void 0);
  }, 500);
}
async function enforceLruLimit() {
  const maxBytes = cacheMaxMb * 1024 * 1024;
  const entries = Object.values(cacheIndex);
  const { keep, evict } = computeLruEvictions(entries, maxBytes);
  if (evict.length === 0) return;
  const nextIndex = {};
  for (const item of keep) {
    nextIndex[item.key] = item;
  }
  cacheIndex = nextIndex;
  for (const item of evict) {
    const filePath = path.resolve(CACHE_DIR, item.fileName);
    if (filePath.startsWith(CACHE_DIR + path.sep)) {
      await fsp.unlink(filePath).catch(() => void 0);
    }
  }
  await persistCacheIndex().catch(() => void 0);
}
async function clearDiskAudioCache() {
  const entries = Object.values(cacheIndex);
  cacheIndex = {};
  for (const item of entries) {
    const filePath = path.resolve(CACHE_DIR, item.fileName);
    if (filePath.startsWith(CACHE_DIR + path.sep)) {
      await fsp.unlink(filePath).catch(() => void 0);
    }
  }
  await persistCacheIndex().catch(() => void 0);
  return { cleared: entries.length };
}
function getCachedAudioEntry(artist, title) {
  const key = makeTrackHash(artist, title);
  const entry = cacheIndex[key];
  if (!entry) return null;
  const filePath = path.resolve(CACHE_DIR, entry.fileName);
  if (!filePath.startsWith(CACHE_DIR + path.sep) || !fs.existsSync(filePath)) {
    delete cacheIndex[key];
    schedulePersistCacheIndex();
    return null;
  }
  try {
    const stat = fs.statSync(filePath);
    if (stat.size <= MIN_VALID_AUDIO_BYTES) {
      fs.unlinkSync(filePath);
      delete cacheIndex[key];
      schedulePersistCacheIndex();
      return null;
    }
  } catch {
    return null;
  }
  entry.lastAccessedAt = Date.now();
  schedulePersistCacheIndex();
  return entry;
}
async function registerExternalAudioCacheFile(params) {
  if (params.sizeBytes <= MIN_VALID_AUDIO_BYTES) return null;
  const fullPath = path.resolve(CACHE_DIR, params.fileName);
  if (!fullPath.startsWith(CACHE_DIR + path.sep) || !fs.existsSync(fullPath)) {
    return null;
  }
  const key = makeTrackHash(params.artist, params.title);
  const entry = {
    key,
    trackKey: normalizeTrackKey(params.artist, params.title),
    artist: params.artist,
    title: params.title,
    videoId: params.videoId || "",
    ytTitle: params.ytTitle || `${params.artist} \u2014 ${params.title}`,
    fileName: params.fileName,
    mimeType: params.mimeType,
    sizeBytes: params.sizeBytes,
    durationSec: params.durationSec,
    createdAt: Date.now(),
    lastAccessedAt: Date.now()
  };
  cacheIndex[key] = entry;
  await enforceLruLimit();
  await persistCacheIndex();
  return entry;
}
async function writeBufferToDiskAudioCache(params) {
  if (!params.buffer || params.buffer.byteLength <= MIN_VALID_AUDIO_BYTES) return null;
  const cleanMime = (params.mimeType || "audio/mp4").split(";")[0].trim().toLowerCase();
  const ext = EXT_BY_MIME[cleanMime] || ".m4a";
  const key = makeTrackHash(params.artist, params.title);
  if (cacheIndex[key]) {
    return getCachedAudioEntry(params.artist, params.title);
  }
  await fsp.mkdir(CACHE_DIR, { recursive: true });
  const fileName = `${key}${ext}`;
  const fullPath = path.resolve(CACHE_DIR, fileName);
  const tmpPath = `${fullPath}.${process.pid}.${Date.now()}.tmp`;
  await fsp.writeFile(tmpPath, params.buffer);
  await fsp.rename(tmpPath, fullPath);
  return registerExternalAudioCacheFile({
    artist: params.artist,
    title: params.title,
    fileName,
    videoId: params.videoId,
    ytTitle: params.ytTitle,
    mimeType: cleanMime,
    sizeBytes: params.buffer.byteLength,
    durationSec: params.durationSec
  });
}
function streamCachedAudioFile(trackKeyHash, req, res) {
  if (!/^[a-f0-9]{16}$/i.test(trackKeyHash)) {
    res.status(400).send("Invalid track cache key");
    return;
  }
  const entry = cacheIndex[trackKeyHash];
  if (!entry) {
    res.status(404).send("Cached audio not found");
    return;
  }
  const filePath = path.resolve(CACHE_DIR, entry.fileName);
  if (!filePath.startsWith(CACHE_DIR + path.sep)) {
    res.status(403).send("Forbidden");
    return;
  }
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch {
    delete cacheIndex[trackKeyHash];
    schedulePersistCacheIndex();
    res.status(404).send("Audio file missing");
    return;
  }
  entry.lastAccessedAt = Date.now();
  schedulePersistCacheIndex();
  const total = stat.size;
  const rangeHeader = req.headers.range;
  res.setHeader("Accept-Ranges", "bytes");
  res.setHeader("Content-Type", entry.mimeType || "audio/mp4");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Cache-Control", "public, max-age=86400");
  if (rangeHeader) {
    const parsed = parseHttpRangeHeader(rangeHeader, total);
    if (!parsed) {
      res.status(416).setHeader("Content-Range", `bytes */${total}`).end();
      return;
    }
    const { start, end } = parsed;
    res.status(206);
    res.setHeader("Content-Range", `bytes ${start}-${end}/${total}`);
    res.setHeader("Content-Length", String(end - start + 1));
    const stream2 = fs.createReadStream(filePath, { start, end });
    stream2.on("error", () => {
      if (!res.headersSent) res.status(500).end();
    });
    res.on("close", () => stream2.destroy());
    stream2.pipe(res);
    return;
  }
  res.status(200);
  res.setHeader("Content-Length", String(total));
  const stream = fs.createReadStream(filePath);
  stream.on("error", () => {
    if (!res.headersSent) res.status(500).end();
  });
  res.on("close", () => stream.destroy());
  stream.pipe(res);
}
function buildYtDlpJsFlags(includeRemoteEjs) {
  const flags = ["--force-ipv4"];
  if (diagnostics.jsRuntime === "deno") {
    flags.push("--js-runtimes", "deno");
  } else if (diagnostics.jsRuntime === "node") {
    flags.push("--js-runtimes", "node");
  }
  if (includeRemoteEjs && diagnostics.jsRuntime !== "none") {
    flags.push("--remote-components", "ejs:github");
  }
  return flags;
}
function classifyYtDlpFailure(err) {
  const raw = err?.stderr || (err instanceof Error ? err.message : String(err));
  const lower = raw.toLowerCase();
  if (lower.includes("sign in") || lower.includes("bot") || lower.includes("cookies")) {
    return "Bot check / Sign in (yt-dlp \u0437\u0430\u0431\u043B\u043E\u043A\u0438\u0440\u043E\u0432\u0430\u043D \u0431\u0435\u0437 cookies \u043D\u0430 \u043E\u0431\u043B\u0430\u0447\u043D\u043E\u043C IP)";
  }
  if (lower.includes("age") || lower.includes("explicit")) {
    return "\u0412\u043E\u0437\u0440\u0430\u0441\u0442\u043D\u043E\u0435 \u043E\u0433\u0440\u0430\u043D\u0438\u0447\u0435\u043D\u0438\u0435 YouTube (Explicit)";
  }
  if (lower.includes("403")) {
    return "YouTube \u043E\u0442\u043A\u043B\u043E\u043D\u0438\u043B \u043F\u043E\u0442\u043E\u043A (HTTP 403)";
  }
  if (lower.includes("timeout") || lower.includes("timed out")) {
    return "\u0422\u0430\u0439\u043C\u0430\u0443\u0442 yt-dlp";
  }
  return "yt-dlp \u043D\u0435 \u0441\u043C\u043E\u0433 \u043F\u043E\u043B\u0443\u0447\u0438\u0442\u044C \u043F\u043E\u0442\u043E\u043A";
}
async function execYtDlpWithFallback(argsWithoutJs, timeoutMs) {
  const attemptArgs = [
    [...buildYtDlpJsFlags(true), ...argsWithoutJs],
    [...buildYtDlpJsFlags(false), ...argsWithoutJs]
  ];
  let lastErr;
  for (const args of attemptArgs) {
    try {
      const { stdout } = await execFileAsync("yt-dlp", args, {
        timeout: timeoutMs,
        maxBuffer: 10 * 1024 * 1024,
        windowsHide: true
      });
      lastYtDlpError = "";
      return stdout;
    } catch (err) {
      lastErr = err;
    }
  }
  lastYtDlpError = classifyYtDlpFailure(lastErr);
  throw lastErr;
}
async function searchStudioCandidatesWithYtDlp(artist, title, expectedDurationSec = 0) {
  if (!diagnostics.ytdlpInstalled) return [];
  const query = `${artist} - ${title} audio topic`;
  try {
    const stdout = await execYtDlpWithFallback(
      [
        "--dump-json",
        "--skip-download",
        "--no-playlist",
        "--no-warnings",
        "--ignore-errors",
        `ytsearch5:${query}`
      ],
      18e3
    );
    const parsed = [];
    for (const line of stdout.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("{")) continue;
      try {
        const raw = JSON.parse(trimmed);
        if (!raw.id || !raw.title) continue;
        const channelTitle = raw.channel || raw.uploader || "YouTube Music";
        const durationSec = typeof raw.duration === "number" ? Math.round(raw.duration) : 0;
        const score = scoreYouTubeStudioCandidate({
          targetArtist: artist,
          targetTitle: title,
          expectedDurationSec,
          candidateTitle: raw.title,
          candidateChannel: channelTitle,
          candidateDurationSec: durationSec
        });
        if (score >= 45) {
          parsed.push({
            score,
            candidate: {
              videoId: raw.id,
              title: raw.title,
              channelTitle,
              durationSec: durationSec || expectedDurationSec || 210,
              thumbnailUrl: raw.thumbnail
            }
          });
        }
      } catch {
      }
    }
    parsed.sort((a, b) => b.score - a.score);
    return parsed.map((p) => p.candidate);
  } catch {
    return [];
  }
}
async function downloadAndCacheViaYtDlp(params) {
  if (!diagnostics.ytdlpInstalled) return null;
  const { artist, title, expectedDurationSec = 0, explicitVideoId } = params;
  const key = makeTrackHash(artist, title);
  const existing = cacheIndex[key];
  if (existing && (!explicitVideoId || existing.videoId === explicitVideoId)) {
    const fullPath = path.resolve(CACHE_DIR, existing.fileName);
    if (fs.existsSync(fullPath)) {
      const stat = fs.statSync(fullPath);
      if (stat.size > MIN_VALID_AUDIO_BYTES) {
        existing.lastAccessedAt = Date.now();
        schedulePersistCacheIndex();
        return existing;
      }
    }
  }
  const inflightKey = explicitVideoId ? `${key}:${explicitVideoId}` : key;
  const inflight = inFlightResolutions.get(inflightKey);
  if (inflight) return inflight;
  const task = (async () => {
    try {
      await fsp.mkdir(CACHE_DIR, { recursive: true });
      let targetVideoId = explicitVideoId;
      let targetTitle = `${artist} \u2014 ${title}`;
      let targetDuration = expectedDurationSec > 45 ? expectedDurationSec : 210;
      if (!targetVideoId) {
        const candidates = await searchStudioCandidatesWithYtDlp(
          artist,
          title,
          expectedDurationSec
        );
        if (candidates.length === 0) return null;
        targetVideoId = candidates[0].videoId;
        targetTitle = candidates[0].title;
        targetDuration = candidates[0].durationSec || targetDuration;
      }
      if (!/^[A-Za-z0-9_-]{11}$/.test(targetVideoId)) return null;
      if (cacheIndex[key]) {
        const oldPath = path.resolve(CACHE_DIR, cacheIndex[key].fileName);
        await fsp.unlink(oldPath).catch(() => void 0);
      }
      const outputTemplate = path.join(CACHE_DIR, `${key}.%(ext)s`);
      const watchUrl = `https://www.youtube.com/watch?v=${targetVideoId}`;
      await execYtDlpWithFallback(
        [
          "-f",
          "bestaudio[ext=m4a]/bestaudio[ext=webm]/bestaudio",
          "--no-playlist",
          "--no-part",
          "--no-warnings",
          "-o",
          outputTemplate,
          watchUrl
        ],
        45e3
      );
      const files = await fsp.readdir(CACHE_DIR);
      const matchedFile = files.find((f) => f.startsWith(`${key}.`) && !f.endsWith(".part"));
      if (!matchedFile) return null;
      const fullPath = path.resolve(CACHE_DIR, matchedFile);
      const stat = await fsp.stat(fullPath);
      const ext = path.extname(matchedFile).toLowerCase();
      const mimeType = MIME_BY_EXT[ext];
      if (!mimeType || stat.size <= MIN_VALID_AUDIO_BYTES) {
        await fsp.unlink(fullPath).catch(() => void 0);
        return null;
      }
      const entry = {
        key,
        trackKey: normalizeTrackKey(artist, title),
        artist,
        title,
        videoId: targetVideoId,
        ytTitle: targetTitle,
        fileName: matchedFile,
        mimeType,
        sizeBytes: stat.size,
        durationSec: targetDuration,
        createdAt: Date.now(),
        lastAccessedAt: Date.now()
      };
      cacheIndex[key] = entry;
      await enforceLruLimit();
      await persistCacheIndex();
      return entry;
    } catch {
      return null;
    } finally {
      inFlightResolutions.delete(inflightKey);
    }
  })();
  inFlightResolutions.set(inflightKey, task);
  return task;
}
async function downloadUrlToCacheViaYtDlp(params) {
  if (!diagnostics.ytdlpInstalled) return null;
  if (!isSafeHttpUrl(params.sourceUrl)) return null;
  const { artist, title, sourceUrl, durationSec = 180, displayTitle } = params;
  const key = makeTrackHash(artist, title);
  const inflightKey = `url:${key}`;
  const inflight = inFlightResolutions.get(inflightKey);
  if (inflight) return inflight;
  const task = (async () => {
    try {
      await fsp.mkdir(CACHE_DIR, { recursive: true });
      if (cacheIndex[key]) {
        const oldPath = path.resolve(CACHE_DIR, cacheIndex[key].fileName);
        await fsp.unlink(oldPath).catch(() => void 0);
      }
      const outputTemplate = path.join(CACHE_DIR, `${key}.%(ext)s`);
      await execFileAsync(
        "yt-dlp",
        [
          "-f",
          "bestaudio[ext=mp3]/bestaudio[ext=m4a]/bestaudio",
          "--no-playlist",
          "--no-part",
          "--no-warnings",
          "-o",
          outputTemplate,
          sourceUrl
        ],
        {
          timeout: 35e3,
          maxBuffer: 8 * 1024 * 1024,
          windowsHide: true
        }
      );
      const files = await fsp.readdir(CACHE_DIR);
      const matchedFile = files.find((f) => f.startsWith(`${key}.`) && !f.endsWith(".part"));
      if (!matchedFile) return null;
      const fullPath = path.resolve(CACHE_DIR, matchedFile);
      const stat = await fsp.stat(fullPath);
      const ext = path.extname(matchedFile).toLowerCase();
      const mimeType = MIME_BY_EXT[ext];
      if (!mimeType || stat.size <= MIN_VALID_AUDIO_BYTES) {
        await fsp.unlink(fullPath).catch(() => void 0);
        return null;
      }
      return await registerExternalAudioCacheFile({
        artist,
        title,
        fileName: matchedFile,
        ytTitle: displayTitle || `${artist} \u2014 ${title}`,
        mimeType,
        sizeBytes: stat.size,
        durationSec
      });
    } catch {
      return null;
    } finally {
      inFlightResolutions.delete(inflightKey);
    }
  })();
  inFlightResolutions.set(inflightKey, task);
  return task;
}
async function searchAndCacheSoundCloudViaYtDlp(artist, title, expectedDurationSec = 0) {
  if (!diagnostics.ytdlpInstalled) return null;
  const cached = getCachedAudioEntry(artist, title);
  if (cached) return cached;
  try {
    const query = `${artist} - ${title}`.trim();
    const { stdout } = await execFileAsync(
      "yt-dlp",
      [
        "--dump-json",
        "--skip-download",
        "--no-playlist",
        "--no-warnings",
        "--ignore-errors",
        `scsearch5:${query}`
      ],
      {
        timeout: 15e3,
        maxBuffer: 8 * 1024 * 1024,
        windowsHide: true
      }
    );
    const scored = [];
    for (const line of stdout.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("{")) continue;
      try {
        const raw = JSON.parse(trimmed);
        if (!raw.webpage_url || !raw.title) continue;
        const durSec = typeof raw.duration === "number" ? Math.round(raw.duration) : 0;
        if (durSec <= 45) continue;
        const score = scoreSoundCloudCandidate({
          targetArtist: artist,
          targetTitle: title,
          expectedDurationSec,
          candidateTitle: raw.title,
          candidateUploader: raw.uploader || raw.channel || "",
          candidateDurationSec: durSec
        });
        if (score >= 55) {
          scored.push({ item: raw, score });
        }
      } catch {
      }
    }
    scored.sort((a, b) => b.score - a.score);
    for (const cand of scored.slice(0, 2)) {
      if (!cand.item.webpage_url) continue;
      const entry = await downloadUrlToCacheViaYtDlp({
        artist,
        title,
        sourceUrl: cand.item.webpage_url,
        durationSec: Math.round(cand.item.duration || 180),
        displayTitle: cand.item.title
      });
      if (entry) return entry;
    }
    return null;
  } catch {
    return null;
  }
}
async function resolveDirectStreamUrlWithYtDlp(params) {
  if (!diagnostics.ytdlpInstalled) return null;
  const { artist, title, expectedDurationSec = 0, explicitVideoId } = params;
  try {
    let targetVideoId = explicitVideoId;
    let targetTitle = `${artist} \u2014 ${title}`;
    let targetDuration = expectedDurationSec > 45 ? expectedDurationSec : 210;
    if (!targetVideoId) {
      const candidates = await searchStudioCandidatesWithYtDlp(
        artist,
        title,
        expectedDurationSec
      );
      if (candidates.length === 0) return null;
      targetVideoId = candidates[0].videoId;
      targetTitle = candidates[0].title;
      targetDuration = candidates[0].durationSec || targetDuration;
    }
    if (!/^[A-Za-z0-9_-]{11}$/.test(targetVideoId)) return null;
    const watchUrl = `https://www.youtube.com/watch?v=${targetVideoId}`;
    const stdout = await execYtDlpWithFallback(
      [
        "--dump-single-json",
        "-f",
        "bestaudio[ext=m4a]/bestaudio[ext=webm]/bestaudio",
        "--no-playlist",
        "--no-warnings",
        watchUrl
      ],
      12e3
    );
    const raw = JSON.parse(stdout.trim());
    const directUrl = raw.url || "";
    if (!directUrl || !isSafeHttpUrl(directUrl)) return null;
    const ext = raw.ext ? `.${raw.ext.toLowerCase()}` : "";
    let mimeType = ext && MIME_BY_EXT[ext] || "audio/mp4";
    try {
      const parsed = new URL(directUrl);
      const mimeParam = parsed.searchParams.get("mime");
      if (mimeParam) mimeType = decodeURIComponent(mimeParam).split(";")[0];
    } catch {
    }
    const hdrs = raw.http_headers || {};
    const userAgent = hdrs["User-Agent"] || hdrs["user-agent"];
    const referer = hdrs.Referer || hdrs.referer;
    const origin = hdrs.Origin || hdrs.origin;
    return {
      directUrl,
      videoId: targetVideoId,
      ytTitle: raw.title || targetTitle,
      durationSec: typeof raw.duration === "number" && raw.duration > 35 ? Math.round(raw.duration) : targetDuration,
      mimeType,
      boundedRange: isGoogleVideoUrl(directUrl),
      httpHeaders: { userAgent, referer, origin }
    };
  } catch {
    return null;
  }
}
function triggerBackgroundCacheViaYtDlp(params) {
  if (!diagnostics.ytdlpInstalled) return;
  void downloadAndCacheViaYtDlp(params).catch(() => void 0);
}
var execFileAsync, DATA_DIR, CACHE_DIR, CACHE_INDEX_FILE, MIN_VALID_AUDIO_BYTES, DEFAULT_MAX_CACHE_MB, YTDLP_INSTALL_HINT, MIME_BY_EXT, diagnostics, cacheIndex, cacheMaxMb, inFlightResolutions, persistTimer, lastYtDlpError, EXT_BY_MIME;
var init_ytdlpService = __esm({
  "src/server/ytdlpService.ts"() {
    "use strict";
    init_playbackMath();
    execFileAsync = promisify(execFile);
    DATA_DIR = process.env.APP_DATA_DIR || path.resolve(process.cwd(), ".data");
    CACHE_DIR = path.join(DATA_DIR, "audio-cache");
    CACHE_INDEX_FILE = path.join(CACHE_DIR, "index.json");
    MIN_VALID_AUDIO_BYTES = 10 * 1024;
    DEFAULT_MAX_CACHE_MB = 1536;
    YTDLP_INSTALL_HINT = "winget install yt-dlp Gyan.FFmpeg";
    MIME_BY_EXT = {
      ".m4a": "audio/mp4",
      ".mp4": "audio/mp4",
      ".mp3": "audio/mpeg",
      ".webm": "audio/webm",
      ".opus": "audio/ogg",
      ".ogg": "audio/ogg",
      ".aac": "audio/aac",
      ".wav": "audio/wav"
    };
    diagnostics = {
      ytdlpInstalled: false,
      ytdlpVersion: "",
      ffmpegInstalled: false,
      ffmpegVersion: "",
      jsRuntime: "none",
      jsRuntimeVersion: "",
      checkedAt: 0
    };
    cacheIndex = {};
    cacheMaxMb = DEFAULT_MAX_CACHE_MB;
    inFlightResolutions = /* @__PURE__ */ new Map();
    persistTimer = null;
    lastYtDlpError = "";
    EXT_BY_MIME = {
      "audio/mp4": ".m4a",
      "audio/mpeg": ".mp3",
      "audio/webm": ".webm",
      "audio/ogg": ".ogg",
      "audio/aac": ".aac",
      "audio/wav": ".wav"
    };
  }
});

// src/server/innertubeService.ts
var innertubeService_exports = {};
__export(innertubeService_exports, {
  computeSapisidHash: () => computeSapisidHash,
  getInnertube: () => getInnertube,
  getLastYoutubeError: () => getLastYoutubeError,
  getPoTokenProviderUrl: () => getPoTokenProviderUrl,
  getRegisteredProxyStream: () => getRegisteredProxyStream,
  getRegisteredStreamWithFallback: () => getRegisteredStreamWithFallback,
  getYouTubeMusicCharts: () => getYouTubeMusicCharts,
  getYouTubeMusicRadioTracks: () => getYouTubeMusicRadioTracks,
  invalidateRegisteredProxyStream: () => invalidateRegisteredProxyStream,
  isInnertubeReady: () => isInnertubeReady,
  isValidUpstreamStreamUrl: () => isValidUpstreamStreamUrl,
  isYouTubeBotBlocked: () => isYouTubeBotBlocked,
  refreshRegisteredStream: () => refreshRegisteredStream,
  registerProxyStream: () => registerProxyStream,
  resetClientBreakers: () => resetClientBreakers,
  resolveDirectStreamViaInnertube: () => resolveDirectStreamViaInnertube,
  searchYouTubeMusicCatalog: () => searchYouTubeMusicCatalog,
  searchYouTubeMusicSongs: () => searchYouTubeMusicSongs,
  setLastYoutubeError: () => setLastYoutubeError,
  setPoTokenProviderUrl: () => setPoTokenProviderUrl,
  verifyAudioChunkReachable: () => verifyAudioChunkReachable
});
import crypto2 from "node:crypto";
import fs2 from "node:fs";
import net2 from "node:net";
import path2 from "node:path";
import { Innertube, Log, Platform, UniversalCache } from "youtubei.js";
function setPoTokenProviderUrl(url) {
  const clean = url.trim();
  if (clean !== configuredPoTokenUrl) {
    configuredPoTokenUrl = clean;
    cachedPoToken = null;
  }
}
function getPoTokenProviderUrl() {
  return configuredPoTokenUrl;
}
function computeSapisidHash(sapisid, origin = "https://www.youtube.com", timestampSec = Math.floor(Date.now() / 1e3)) {
  const clean = sapisid.trim();
  if (!clean) return "";
  const digest = crypto2.createHash("sha1").update(`${timestampSec} ${clean} ${origin}`).digest("hex");
  return `SAPISIDHASH ${timestampSec}_${digest}`;
}
function loadYouTubeCookieInfo() {
  const envRaw = (process.env.YOUTUBE_COOKIE || "").trim();
  const candidates = [
    path2.join(DATA_DIR2, "cookies.txt"),
    path2.join(process.cwd(), "cookies.txt")
  ];
  let chosenFile = "";
  let fileMtime = 0;
  for (const file of candidates) {
    try {
      if (fs2.existsSync(file)) {
        const st = fs2.statSync(file);
        if (st.isFile() && st.size > 0) {
          chosenFile = file;
          fileMtime = st.mtimeMs;
          break;
        }
      }
    } catch {
    }
  }
  const mtimeKey = `${envRaw.slice(0, 32)}::${chosenFile}::${fileMtime}`;
  if (cachedCookieState && cachedCookieState.mtimeKey === mtimeKey) {
    return {
      cookieHeader: cachedCookieState.cookieHeader,
      sapisid: cachedCookieState.sapisid
    };
  }
  let cookieHeader = "";
  let sapisid = "";
  if (chosenFile) {
    try {
      const rawFile = fs2.readFileSync(chosenFile, "utf8");
      const parsed = parseNetscapeCookies(rawFile);
      cookieHeader = parsed.cookieHeader;
      sapisid = parsed.sapisid;
    } catch {
    }
  }
  if (!cookieHeader && envRaw) {
    if (envRaw.includes("	")) {
      const parsed = parseNetscapeCookies(envRaw);
      cookieHeader = parsed.cookieHeader;
      sapisid = parsed.sapisid;
    } else {
      cookieHeader = envRaw;
      const parts = envRaw.split(";");
      for (const part of parts) {
        const eqIdx = part.indexOf("=");
        if (eqIdx <= 0) continue;
        const name = part.slice(0, eqIdx).trim();
        const val = part.slice(eqIdx + 1).trim();
        if (name === "SAPISID" || name === "__Secure-3PAPISID") {
          sapisid = val;
        }
      }
    }
  }
  cachedCookieState = { mtimeKey, cookieHeader, sapisid };
  return { cookieHeader, sapisid };
}
async function fetchOptionalPoToken() {
  const providerUrl = configuredPoTokenUrl.trim();
  if (!providerUrl || !isValidUpstreamStreamUrl(providerUrl)) return null;
  const now = Date.now();
  if (cachedPoToken && cachedPoToken.url === providerUrl && now < cachedPoToken.expiresAt) {
    return { token: cachedPoToken.token, visitorData: cachedPoToken.visitorData };
  }
  try {
    const res = await fetch(providerUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
      signal: AbortSignal.timeout(1500)
    }).catch(
      async () => fetch(providerUrl, { method: "GET", signal: AbortSignal.timeout(1500) })
    );
    if (!res.ok) return null;
    const data = await res.json();
    const token = (data.poToken || data.po_token || data.token || "").trim();
    if (!token) return null;
    const visitorData = (data.visitorData || data.visitor_data || "").trim() || void 0;
    cachedPoToken = {
      token,
      visitorData,
      expiresAt: now + 10 * 60 * 1e3,
      url: providerUrl
    };
    return { token, visitorData };
  } catch {
    return null;
  }
}
function isYouTubeBotBlocked() {
  const now = Date.now();
  return CLIENT_ORDER.every((cfg) => clientBreaker.isOpen(cfg.client, now));
}
function resetClientBreakers() {
  clientBreaker.resetAll();
}
function getLastYoutubeError() {
  return lastYoutubeError;
}
function setLastYoutubeError(reason) {
  lastYoutubeError = reason.slice(0, 180);
}
function formatYoutubeFailure(status, rawReason) {
  const combined = `${status || ""} ${rawReason || ""}`.trim();
  const lower = combined.toLowerCase();
  if (lower.includes("login_required") || lower.includes("sign in") || lower.includes("bot") || lower.includes("confirm you\u2019re not")) {
    return "Bot check / Sign in (YouTube \u0442\u0440\u0435\u0431\u0443\u0435\u0442 \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0435\u043D\u0438\u0435 \u0434\u043B\u044F \u043E\u0431\u043B\u0430\u0447\u043D\u043E\u0433\u043E IP)";
  }
  if (lower.includes("403") || lower.includes("forbidden")) {
    return "YouTube \u043E\u0442\u043A\u043B\u043E\u043D\u0438\u043B \u043F\u043E\u0442\u043E\u043A (HTTP 403)";
  }
  if (lower.includes("unplayable") || lower.includes("unavailable")) {
    return rawReason ? `YouTube: ${rawReason}` : "\u0412\u0438\u0434\u0435\u043E \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u043E \u043D\u0430 YouTube";
  }
  if (lower.includes("timeout") || lower.includes("aborted")) {
    return "\u0422\u0430\u0439\u043C\u0430\u0443\u0442 \u043E\u0442\u0432\u0435\u0442\u0430 YouTube";
  }
  return rawReason ? `YouTube: ${rawReason}` : status ? `YouTube: ${status}` : "YouTube \u043F\u043E\u0442\u043E\u043A \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D";
}
function isPrivateOrLoopbackHost(hostname) {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (lower === "localhost" || lower.endsWith(".local") || lower === "metadata.google.internal") {
    return true;
  }
  const ipVer = net2.isIP(lower);
  if (ipVer === 4) {
    const parts = lower.split(".").map(Number);
    if (parts[0] === 127 || parts[0] === 10 || parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    return false;
  }
  if (ipVer === 6) {
    return lower === "::1" || lower === "::" || lower.startsWith("fe80:") || lower.startsWith("fc") || lower.startsWith("fd");
  }
  return false;
}
function isValidUpstreamStreamUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    if (isPrivateOrLoopbackHost(parsed.hostname)) return false;
    return true;
  } catch {
    return false;
  }
}
function isInnertubeReady() {
  return innertubeReadyFlag;
}
async function getInnertube() {
  if (!innertubePromise) {
    const { cookieHeader } = loadYouTubeCookieInfo();
    const cookie = cookieHeader || void 0;
    innertubePromise = (async () => {
      try {
        const instance = await Innertube.create({
          cache: new UniversalCache(false),
          generate_session_locally: true,
          retrieve_player: true,
          cookie
        });
        innertubeReadyFlag = true;
        return instance;
      } catch (err) {
        setLastYoutubeError(err instanceof Error ? `Innertube init: ${err.message}` : "Innertube init failed");
        try {
          const fallback = await Innertube.create({
            generate_session_locally: true,
            retrieve_player: false,
            cookie
          });
          innertubeReadyFlag = true;
          return fallback;
        } catch {
          innertubePromise = null;
          innertubeReadyFlag = false;
          return null;
        }
      }
    })();
  }
  return innertubePromise;
}
function registerProxyStream(params) {
  if (!isValidUpstreamStreamUrl(params.upstreamUrl)) return null;
  const now = Date.now();
  if (streamRegistry.size >= MAX_REGISTERED_STREAMS) {
    for (const [k, v] of streamRegistry.entries()) {
      if (now - v.createdAt > STREAM_TTL_MS || streamRegistry.size >= MAX_REGISTERED_STREAMS) {
        streamRegistry.delete(k);
        if (streamRegistry.size < MAX_REGISTERED_STREAMS * 0.8) break;
      }
    }
  }
  const streamId = crypto2.randomBytes(12).toString("hex");
  const entry = {
    streamId,
    upstreamUrl: params.upstreamUrl,
    mimeType: params.mimeType || "audio/mp4",
    userAgent: params.userAgent || "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    referer: params.referer,
    origin: params.origin,
    createdAt: now,
    videoId: params.videoId,
    durationSec: params.durationSec,
    boundedRange: params.boundedRange ?? isGoogleVideoUrl(params.upstreamUrl),
    client: params.client
  };
  streamRegistry.set(streamId, entry);
  if (params.videoId) {
    videoStreamCache.set(params.videoId, entry);
  }
  return entry;
}
function getRegisteredProxyStream(streamId) {
  if (!/^[a-f0-9]{16,40}$/i.test(streamId)) return null;
  const entry = streamRegistry.get(streamId);
  if (!entry) return null;
  if (Date.now() - entry.createdAt > STREAM_TTL_MS) {
    streamRegistry.delete(streamId);
    return null;
  }
  return entry;
}
function invalidateRegisteredProxyStream(streamId) {
  const entry = streamRegistry.get(streamId);
  if (entry?.videoId) {
    const cached = videoStreamCache.get(entry.videoId);
    if (cached?.streamId === streamId) {
      videoStreamCache.delete(entry.videoId);
    }
  }
  streamRegistry.delete(streamId);
}
async function searchYouTubeMusicSongs(artist, title, expectedDurationSec = 0) {
  const yt = await getInnertube();
  if (!yt) return [];
  const query = `${artist} ${title}`.replace(/\s+/g, " ").trim();
  if (!query) return [];
  const scored = [];
  const seenIds = /* @__PURE__ */ new Set();
  const pushCandidate = (videoId, candTitle, candChannel, durationSec, thumb, isSongShelf = false) => {
    if (!videoId || !candTitle || seenIds.has(videoId)) return;
    if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) return;
    seenIds.add(videoId);
    let score = scoreYouTubeStudioCandidate({
      targetArtist: artist,
      targetTitle: title,
      expectedDurationSec,
      candidateTitle: candTitle,
      candidateChannel: candChannel || artist,
      candidateDurationSec: durationSec
    });
    if (isSongShelf && score > 0) {
      score += 12;
    }
    if (score >= 40) {
      scored.push({
        score,
        candidate: {
          videoId,
          title: candTitle,
          channelTitle: candChannel || "YouTube Music",
          durationSec: durationSec || (expectedDurationSec > 35 ? expectedDurationSec : 210),
          thumbnailUrl: thumb ? upgradeArtworkUrl(thumb) : void 0
        }
      });
    }
  };
  try {
    const musicRes = await yt.music.search(query, { type: "song" });
    const shelves = [musicRes.songs, ...musicRes.contents || []].filter(Boolean);
    for (const shelf of shelves) {
      const items = shelf?.contents || [];
      for (const rawItem of items) {
        const item = rawItem;
        const artistsText = item.artists?.map((a) => a.name).filter(Boolean).join(", ") || item.author?.name || "YouTube Music";
        const thumbUrl = item.thumbnails?.[item.thumbnails.length - 1]?.url || item.thumbnails?.[0]?.url;
        pushCandidate(
          item.id,
          item.title,
          artistsText,
          item.duration?.seconds || 0,
          thumbUrl,
          true
        );
      }
    }
  } catch {
  }
  if (scored.length === 0) {
    try {
      const ytSearch = await yt.search(`${artist} - ${title} audio`, { type: "video" });
      for (const rawItem of ytSearch.videos || []) {
        const item = rawItem;
        const titleStr = item.title?.text || item.title?.toString?.() || "";
        const thumbUrl = item.thumbnails?.[item.thumbnails.length - 1]?.url || item.thumbnails?.[0]?.url;
        pushCandidate(
          item.id,
          titleStr,
          item.author?.name,
          item.duration?.seconds || 0,
          thumbUrl,
          false
        );
      }
    } catch {
    }
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, 6).map((s) => s.candidate);
}
function normalizeYtMusicItem(raw) {
  const videoId = (raw.id || raw.video_id || "").trim();
  if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) return null;
  const rawTitle = typeof raw.title === "string" ? raw.title : raw.title?.text || raw.title?.toString?.() || "";
  const title = rawTitle.trim();
  if (!title) return null;
  const authorText = typeof raw.author === "string" ? raw.author : raw.author?.name || "";
  const artist = raw.artists?.map((a) => a.name).filter(Boolean).join(", ") || authorText || "\u0418\u0441\u043F\u043E\u043B\u043D\u0438\u0442\u0435\u043B\u044C";
  const explicitDuration = Boolean(raw.duration?.seconds && raw.duration.seconds > 0);
  if (isNonMusicNoiseTrack({
    title,
    duration: raw.duration?.seconds || 0,
    explicitDuration
  })) {
    return null;
  }
  const duration = raw.duration?.seconds && raw.duration.seconds > 15 ? raw.duration.seconds : 195;
  const thumbs = raw.thumbnails || raw.thumbnail || [];
  const rawCover = thumbs[thumbs.length - 1]?.url || thumbs[0]?.url || "";
  const coverUrl = rawCover ? upgradeArtworkUrl(rawCover) : `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
  return {
    id: `ytm-${videoId}`,
    title,
    artist,
    album: raw.album?.name,
    duration,
    coverUrl,
    audioUrl: "",
    source: "youtube",
    youtubeVideoId: videoId,
    palette: extractPaletteFromTrack(title, artist)
  };
}
async function searchYouTubeMusicCatalog(query, limit = 16) {
  const clean = query.trim();
  if (!clean) return [];
  const yt = await getInnertube();
  if (!yt) return [];
  try {
    const res = await withTimeout(
      yt.music.search(clean, { type: "song" }),
      4500,
      "ytm.search"
    );
    const shelves = [res.songs, ...res.contents || []].filter(Boolean);
    const out = [];
    const seen = /* @__PURE__ */ new Set();
    for (const shelf of shelves) {
      const items = shelf?.contents || [];
      for (const item of items) {
        const track = normalizeYtMusicItem(item);
        if (!track || seen.has(track.id)) continue;
        seen.add(track.id);
        out.push(track);
        if (out.length >= limit) return out;
      }
    }
    return out;
  } catch {
    return [];
  }
}
async function getYouTubeMusicRadioTracks(seedInput, limit = 20) {
  const yt = await getInnertube();
  if (!yt) return [];
  let seedVideoId = /^[A-Za-z0-9_-]{11}$/.test(seedInput.trim()) ? seedInput.trim() : "";
  if (!seedVideoId) {
    const firstHits = await searchYouTubeMusicCatalog(seedInput, 3);
    seedVideoId = firstHits[0]?.youtubeVideoId || "";
  }
  if (!seedVideoId) return [];
  const collected = [];
  const seen = /* @__PURE__ */ new Set();
  const collectFromList = (items) => {
    for (const raw of items) {
      const track = normalizeYtMusicItem(raw);
      if (!track || seen.has(track.id)) continue;
      seen.add(track.id);
      collected.push(track);
      if (collected.length >= limit) break;
    }
  };
  try {
    const upNext = await withTimeout(
      yt.music.getUpNext(seedVideoId, true),
      4500,
      "ytm.getUpNext"
    );
    collectFromList(upNext?.contents || []);
  } catch {
  }
  if (collected.length < Math.min(8, limit)) {
    try {
      const radioPl = await withTimeout(
        yt.music.getPlaylist(`RDAMVM${seedVideoId}`),
        4500,
        "ytm.getRadioPlaylist"
      );
      collectFromList(radioPl?.items || []);
      if (collected.length < limit) {
        collectFromList(radioPl?.contents || []);
      }
    } catch {
    }
  }
  return collected.slice(0, limit);
}
async function getYouTubeMusicCharts(limit = 24) {
  const yt = await getInnertube();
  if (!yt) return [];
  try {
    const explore = await withTimeout(yt.music.getExplore(), 4500, "ytm.getExplore");
    const out = [];
    const seen = /* @__PURE__ */ new Set();
    const sections = explore?.sections || [];
    for (const sec of sections) {
      for (const item of sec.contents || []) {
        const track = normalizeYtMusicItem(item);
        if (!track || seen.has(track.id)) continue;
        seen.add(track.id);
        out.push(track);
        if (out.length >= limit) return out;
      }
    }
    return out;
  } catch {
    return [];
  }
}
async function withTimeout(promise, ms, label) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timeout`)), ms);
      })
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
async function verifyAudioChunkReachable(url, headersIn) {
  const headers = {
    "User-Agent": headersIn?.userAgent || "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    Range: "bytes=0-65535"
  };
  if (headersIn?.referer) headers.Referer = headersIn.referer;
  if (headersIn?.origin) headers.Origin = headersIn.origin;
  try {
    const res = await fetch(url, {
      method: "GET",
      headers,
      signal: AbortSignal.timeout(2600)
    });
    const contentType = (res.headers.get("content-type") || "").toLowerCase();
    const isMediaContent = contentType.startsWith("audio/") || contentType.startsWith("video/mp4") || contentType.startsWith("video/webm") || contentType.includes("application/octet-stream") || contentType === "";
    let byteCount = 0;
    if ((res.ok || res.status === 206) && isMediaContent && res.body) {
      const reader = res.body.getReader();
      try {
        const chunk = await reader.read();
        byteCount = chunk.value ? chunk.value.byteLength : 0;
      } finally {
        await reader.cancel().catch(() => void 0);
      }
    } else {
      await res.body?.cancel().catch(() => void 0);
    }
    const firstOk = (res.ok || res.status === 206) && isMediaContent && byteCount > 0;
    if (!firstOk) {
      return { ok: false, status: res.status };
    }
    if (isGoogleVideoUrl(url) && res.status === 206) {
      const cr = parseContentRangeHeader(res.headers.get("content-range"));
      if (cr?.total && cr.total >= 12e5) {
        const probeStart = Math.min(1048576, Math.max(65536, cr.total - 32768));
        const probeEnd = Math.min(cr.total - 1, probeStart + 16383);
        const probeHeaders = {
          ...headers,
          Range: `bytes=${probeStart}-${probeEnd}`
        };
        try {
          const secondRes = await fetch(url, {
            method: "GET",
            headers: probeHeaders,
            signal: AbortSignal.timeout(2e3)
          });
          await secondRes.body?.cancel().catch(() => void 0);
          if (!secondRes.ok && secondRes.status !== 206) {
            return { ok: false, status: secondRes.status };
          }
        } catch {
          return { ok: false, status: 0 };
        }
      }
    }
    return { ok: true, status: res.status };
  } catch {
    return { ok: false, status: 0 };
  }
}
function appendPoTokenIfMissing(rawUrl, poToken) {
  if (!poToken) return rawUrl;
  try {
    const parsed = new URL(rawUrl);
    if (!parsed.searchParams.get("pot")) {
      parsed.searchParams.set("pot", poToken);
    }
    return parsed.toString();
  } catch {
    return rawUrl;
  }
}
async function resolveWithSingleClient(yt, videoId, cfg, poToken, excludedUrls) {
  if (clientBreaker.isOpen(cfg.client)) {
    return {
      stream: null,
      errorReason: `${cfg.client} cooldown`,
      failureKind: "bot_or_403"
    };
  }
  try {
    const info = await withTimeout(
      yt.getBasicInfo(videoId, {
        client: cfg.client,
        ...poToken ? { po_token: poToken } : {}
      }),
      3600,
      `InnerTube ${cfg.client}`
    );
    const status = info.playability_status?.status;
    const reason = info.playability_status?.reason;
    const combinedLower = `${status || ""} ${reason || ""}`.toLowerCase();
    if (status === "LOGIN_REQUIRED" || combinedLower.includes("bot") || combinedLower.includes("sign in")) {
      clientBreaker.recordFailure(cfg.client, "bot_or_403");
      return {
        stream: null,
        errorReason: formatYoutubeFailure(status, reason),
        failureKind: "bot_or_403"
      };
    }
    if (status === "UNPLAYABLE" || status === "ERROR" || combinedLower.includes("unavailable") || combinedLower.includes("unplayable")) {
      clientBreaker.recordFailure(cfg.client, "unplayable");
      return {
        stream: null,
        errorReason: formatYoutubeFailure(status, reason),
        failureKind: "unplayable"
      };
    }
    const streamingData = info.streaming_data;
    if (!streamingData) {
      clientBreaker.recordFailure(cfg.client, "unplayable");
      return {
        stream: null,
        errorReason: formatYoutubeFailure(status, reason || "\u043D\u0435\u0442 streaming_data"),
        failureKind: "unplayable"
      };
    }
    const audioFormats = (streamingData.adaptive_formats || []).filter(
      (f) => f.has_audio && !f.has_video && !f.drm_families?.length
    );
    const mp4AudioFormats = audioFormats.filter((f) => (f.mime_type || "").toLowerCase().includes("audio/mp4") || f.itag === 140).sort((a, b) => {
      if (a.itag === 140 && b.itag !== 140) return -1;
      if (b.itag === 140 && a.itag !== 140) return 1;
      return (b.bitrate || 0) - (a.bitrate || 0);
    });
    const webmAudioFormats = audioFormats.filter((f) => !(f.mime_type || "").toLowerCase().includes("audio/mp4") && f.itag !== 140).sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));
    let chosen = mp4AudioFormats[0] || null;
    if (!chosen) {
      try {
        chosen = info.chooseFormat({
          type: "audio",
          quality: "best",
          format: "mp4"
        });
      } catch {
        chosen = null;
      }
    }
    if (!chosen || chosen.drm_families?.length) {
      chosen = mp4AudioFormats[0] || webmAudioFormats[0] || null;
    }
    if (!chosen) {
      return {
        stream: null,
        errorReason: "\u041D\u0435\u0442 \u043F\u043E\u0434\u0445\u043E\u0434\u044F\u0449\u0435\u0433\u043E \u0430\u0443\u0434\u0438\u043E\u0444\u043E\u0440\u043C\u0430\u0442\u0430",
        failureKind: "unplayable"
      };
    }
    let directUrl = chosen.url || "";
    if (!directUrl) {
      directUrl = await withTimeout(chosen.decipher(yt.session.player), 2500, "decipher");
    }
    directUrl = appendPoTokenIfMissing(directUrl, poToken);
    if (!directUrl || !isValidUpstreamStreamUrl(directUrl) || directUrl.includes("sabr=1") || excludedUrls.has(directUrl)) {
      return {
        stream: null,
        errorReason: "\u0424\u043E\u0440\u043C\u0430\u0442 \u0442\u0440\u0435\u0431\u0443\u0435\u0442 \u043D\u0435\u043F\u043E\u0434\u0434\u0435\u0440\u0436\u0438\u0432\u0430\u0435\u043C\u044B\u0445 \u043F\u0430\u0440\u0430\u043C\u0435\u0442\u0440\u043E\u0432 SABR",
        failureKind: "unplayable"
      };
    }
    const check = await verifyAudioChunkReachable(directUrl, {
      userAgent: cfg.userAgent,
      referer: cfg.referer,
      origin: cfg.origin
    });
    if (!check.ok) {
      if (check.status === 403 || check.status === 429) {
        clientBreaker.recordFailure(cfg.client, "bot_or_403");
      } else if (check.status === 0) {
        clientBreaker.recordFailure(cfg.client, "network");
      }
      return {
        stream: null,
        errorReason: check.status === 403 ? "YouTube \u043E\u0442\u043A\u043B\u043E\u043D\u0438\u043B \u043F\u043E\u0442\u043E\u043A (HTTP 403)" : `\u041F\u043E\u0442\u043E\u043A \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D (${check.status || "network"})`,
        failureKind: check.status === 403 ? "bot_or_403" : "network"
      };
    }
    const mimeBase = (chosen.mime_type || "audio/mp4").split(";")[0].trim();
    const durationSec = chosen.approx_duration_ms ? Math.round(chosen.approx_duration_ms / 1e3) : info.basic_info?.duration || 0;
    const registered = registerProxyStream({
      upstreamUrl: directUrl,
      mimeType: mimeBase,
      userAgent: cfg.userAgent,
      referer: cfg.referer,
      origin: cfg.origin,
      videoId,
      durationSec,
      boundedRange: isGoogleVideoUrl(directUrl),
      client: cfg.client
    });
    if (registered) {
      clientBreaker.recordSuccess(cfg.client);
      return { stream: registered };
    }
    return {
      stream: null,
      errorReason: "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0437\u0430\u0440\u0435\u0433\u0438\u0441\u0442\u0440\u0438\u0440\u043E\u0432\u0430\u0442\u044C \u043F\u043E\u0442\u043E\u043A",
      failureKind: "network"
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const lower = msg.toLowerCase();
    const kind = lower.includes("unavailable") || lower.includes("unplayable") ? "unplayable" : lower.includes("403") || lower.includes("login") || lower.includes("bot") ? "bot_or_403" : "network";
    clientBreaker.recordFailure(cfg.client, kind);
    return {
      stream: null,
      errorReason: formatYoutubeFailure(void 0, msg),
      failureKind: kind
    };
  }
}
async function resolveViaPipedOrInvidious(videoId, excludedUrls) {
  const tryPiped = async (base) => {
    try {
      const res = await fetch(`${base}/streams/${encodeURIComponent(videoId)}`, {
        signal: AbortSignal.timeout(2200)
      });
      if (!res.ok) return null;
      const json = await res.json();
      const audioStreams = (json.audioStreams || []).filter((s) => s.url && isValidUpstreamStreamUrl(s.url) && !excludedUrls.has(s.url)).sort((a, b) => {
        const aMp4 = (a.mimeType || "").includes("mp4") ? 1 : 0;
        const bMp4 = (b.mimeType || "").includes("mp4") ? 1 : 0;
        if (aMp4 !== bMp4) return bMp4 - aMp4;
        return (b.bitrate || 0) - (a.bitrate || 0);
      });
      for (const candidate of audioStreams.slice(0, 2)) {
        if (!candidate.url) continue;
        const ok = await verifyAudioChunkReachable(candidate.url);
        if (ok.ok) {
          return registerProxyStream({
            upstreamUrl: candidate.url,
            mimeType: (candidate.mimeType || "audio/mp4").split(";")[0].trim(),
            videoId,
            durationSec: json.duration || 0,
            boundedRange: isGoogleVideoUrl(candidate.url),
            client: "PIPED"
          });
        }
      }
      return null;
    } catch {
      return null;
    }
  };
  const tryInvidious = async (base) => {
    try {
      const res = await fetch(`${base}/api/v1/videos/${encodeURIComponent(videoId)}`, {
        signal: AbortSignal.timeout(2200)
      });
      if (!res.ok) return null;
      const json = await res.json();
      const formats = (json.adaptiveFormats || []).filter(
        (f) => f.url && (f.type || "").startsWith("audio/") && isValidUpstreamStreamUrl(f.url) && !excludedUrls.has(f.url)
      ).sort((a, b) => Number(b.bitrate || 0) - Number(a.bitrate || 0));
      for (const candidate of formats.slice(0, 2)) {
        if (!candidate.url) continue;
        const ok = await verifyAudioChunkReachable(candidate.url);
        if (ok.ok) {
          return registerProxyStream({
            upstreamUrl: candidate.url,
            mimeType: (candidate.type || "audio/mp4").split(";")[0].trim(),
            videoId,
            durationSec: json.lengthSeconds || 0,
            boundedRange: isGoogleVideoUrl(candidate.url),
            client: "INVIDIOUS"
          });
        }
      }
      return null;
    } catch {
      return null;
    }
  };
  const tasks = [
    ...PIPED_INSTANCES.map((base) => tryPiped(base)),
    ...INVIDIOUS_INSTANCES.map((base) => tryInvidious(base))
  ];
  let timer;
  return Promise.race([
    new Promise((resolve) => {
      let pending = tasks.length;
      let done = false;
      if (pending === 0) {
        resolve(null);
        return;
      }
      for (const task of tasks) {
        void task.then((stream) => {
          pending -= 1;
          if (!done && stream) {
            done = true;
            resolve(stream);
          } else if (!done && pending <= 0) {
            done = true;
            resolve(null);
          }
        }).catch(() => {
          pending -= 1;
          if (!done && pending <= 0) {
            done = true;
            resolve(null);
          }
        });
      }
    }),
    new Promise((resolve) => {
      timer = setTimeout(() => resolve(null), 2400);
    })
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}
async function resolveDirectStreamViaInnertube(videoId, options) {
  if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) return null;
  const excludedUrls = new Set(options?.excludeUrls || []);
  const cached = videoStreamCache.get(videoId);
  if (cached && Date.now() - cached.createdAt < STREAM_TTL_MS && streamRegistry.has(cached.streamId) && !excludedUrls.has(cached.upstreamUrl)) {
    lastYoutubeError = "";
    return cached;
  }
  const yt = await getInnertube();
  if (!yt) {
    setLastYoutubeError("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0438\u043D\u0438\u0446\u0438\u0430\u043B\u0438\u0437\u0438\u0440\u043E\u0432\u0430\u0442\u044C youtubei.js");
    return null;
  }
  const potResult = await fetchOptionalPoToken();
  const poToken = potResult?.token;
  const availableClients = CLIENT_ORDER.filter((cfg) => !clientBreaker.isOpen(cfg.client));
  const clientsToTry = availableClients.length > 0 ? availableClients : CLIENT_ORDER.slice(0, 3);
  const primaryWave = clientsToTry.slice(0, 3);
  const secondaryWave = clientsToTry.slice(3);
  const raceWave = async (wave) => {
    if (wave.length === 0) return { winner: null, lastReason: "" };
    let lastReason2 = "";
    return new Promise((resolve) => {
      let pending = wave.length;
      let resolved = false;
      for (const cfg of wave) {
        void resolveWithSingleClient(yt, videoId, cfg, poToken, excludedUrls).then((outcome) => {
          pending -= 1;
          if (!resolved && outcome.stream) {
            resolved = true;
            resolve({ winner: outcome.stream, lastReason: "" });
            return;
          }
          if (outcome.errorReason) lastReason2 = outcome.errorReason;
          if (!resolved && pending <= 0) {
            resolve({ winner: null, lastReason: lastReason2 });
          }
        });
      }
    });
  };
  let lastReason = "";
  let winner = null;
  if (secondaryWave.length === 0) {
    const first = await raceWave(primaryWave);
    winner = first.winner;
    lastReason = first.lastReason;
  } else {
    const primaryPromise = raceWave(primaryWave);
    const earlyCheck = await Promise.race([
      primaryPromise.then((res) => ({ kind: "done", res })),
      new Promise((r) => setTimeout(() => r({ kind: "stagger" }), 350))
    ]);
    if (earlyCheck.kind === "done" && earlyCheck.res.winner) {
      winner = earlyCheck.res.winner;
    } else {
      const secondaryPromise = raceWave(secondaryWave);
      const [r1, r2] = await Promise.all([
        primaryPromise.then((res) => {
          if (res.winner && !winner) winner = res.winner;
          return res;
        }),
        secondaryPromise.then((res) => {
          if (res.winner && !winner) winner = res.winner;
          return res;
        })
      ]);
      lastReason = r2.lastReason || r1.lastReason;
    }
  }
  if (winner) {
    lastYoutubeError = "";
    return winner;
  }
  const externalFallback = await resolveViaPipedOrInvidious(videoId, excludedUrls);
  if (externalFallback) {
    lastYoutubeError = "";
    return externalFallback;
  }
  const diag = getYtDlpDiagnostics();
  if (!lastReason && !diag.ytdlpInstalled) {
    lastReason = "YouTube \u043F\u043E\u0442\u043E\u043A \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D";
  }
  setLastYoutubeError(lastReason || "YouTube \u043F\u043E\u0442\u043E\u043A \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D");
  return null;
}
async function refreshRegisteredStream(failedEntry) {
  if (!failedEntry.videoId) return null;
  invalidateRegisteredProxyStream(failedEntry.streamId);
  return resolveDirectStreamViaInnertube(failedEntry.videoId, {
    excludeUrls: [failedEntry.upstreamUrl]
  });
}
async function getRegisteredStreamWithFallback(streamId) {
  return getRegisteredProxyStream(streamId);
}
var DATA_DIR2, STREAM_TTL_MS, MAX_REGISTERED_STREAMS, streamRegistry, videoStreamCache, CLIENT_ORDER, clientBreaker, innertubePromise, innertubeReadyFlag, lastYoutubeError, configuredPoTokenUrl, cachedCookieState, cachedPoToken, PIPED_INSTANCES, INVIDIOUS_INSTANCES;
var init_innertubeService = __esm({
  "src/server/innertubeService.ts"() {
    "use strict";
    init_coverArt();
    init_playbackMath();
    init_ytdlpService();
    Log.setLevel(Log.Level.NONE);
    try {
      Platform.shim.eval = async (data, env) => {
        if (data.output.includes("return process(")) {
          return new Function(data.output)();
        }
        const properties = [];
        if (env.n) properties.push(`n: exportedVars.nFunction(${JSON.stringify(env.n)})`);
        if (env.sig) properties.push(`sig: exportedVars.sigFunction(${JSON.stringify(env.sig)})`);
        const code = `${data.output}
return { ${properties.join(", ")} };`;
        return new Function(code)();
      };
    } catch {
    }
    DATA_DIR2 = process.env.APP_DATA_DIR || path2.resolve(process.cwd(), ".data");
    STREAM_TTL_MS = 3.5 * 60 * 60 * 1e3;
    MAX_REGISTERED_STREAMS = 400;
    streamRegistry = /* @__PURE__ */ new Map();
    videoStreamCache = /* @__PURE__ */ new Map();
    CLIENT_ORDER = [
      {
        client: "YTMUSIC",
        userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        referer: "https://music.youtube.com/",
        origin: "https://music.youtube.com"
      },
      {
        client: "TV",
        userAgent: "Mozilla/5.0 (ChromiumStylePlatform) Cobalt/Version",
        referer: "https://www.youtube.com/tv",
        origin: "https://www.youtube.com"
      },
      {
        client: "WEB_EMBEDDED",
        userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        referer: "https://www.youtube.com/",
        origin: "https://www.youtube.com"
      },
      {
        client: "MWEB",
        userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
        referer: "https://m.youtube.com/",
        origin: "https://m.youtube.com"
      },
      {
        client: "ANDROID",
        userAgent: "com.google.android.youtube/19.29.37 (Linux; U; Android 14; en_US) gzip"
      },
      {
        client: "IOS",
        userAgent: "com.google.ios.youtube/19.29.1 (iPhone16,2; U; CPU iOS 17_5_1 like Mac OS X)"
      }
    ];
    clientBreaker = new ClientBreaker(15e3, 3e4);
    innertubePromise = null;
    innertubeReadyFlag = false;
    lastYoutubeError = "";
    configuredPoTokenUrl = (process.env.YOUTUBE_POT_URL || "").trim();
    cachedCookieState = null;
    cachedPoToken = null;
    PIPED_INSTANCES = [
      "https://pipedapi.kavin.rocks",
      "https://api.piped.private.coffee"
    ];
    INVIDIOUS_INSTANCES = [
      "https://inv.nadeko.net"
    ];
  }
});

// server.ts
import express from "express";
import path6 from "path";

// src/utils/rssParser.ts
function decodeXmlEntities(text) {
  return text.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}
function extractTag(block, tagName) {
  const escaped = tagName.replace(":", "\\:");
  const regex = new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`, "i");
  const match = block.match(regex);
  return match ? decodeXmlEntities(match[1]) : "";
}
function extractAttr(block, tagName, attrName) {
  const escaped = tagName.replace(":", "\\:");
  const tagRegex = new RegExp(`<${escaped}\\s+([^>]*?)\\/?>`, "i");
  const tagMatch = block.match(tagRegex);
  if (!tagMatch) return "";
  const attrRegex = new RegExp(`${attrName}=["']([^"']+)["']`, "i");
  const attrMatch = tagMatch[1].match(attrRegex);
  return attrMatch ? attrMatch[1].trim() : "";
}
function parseItunesDuration(raw) {
  if (!raw) return 0;
  const trimmed = raw.trim();
  if (/^\d+$/.test(trimmed)) {
    return Number(trimmed);
  }
  const parts = trimmed.split(":").map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 3) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  if (parts.length === 2) {
    return parts[0] * 60 + parts[1];
  }
  return 0;
}
function parsePodcastRss(xml, fallbackCover = "") {
  const channelMatch = xml.match(/<channel\b[^>]*>([\s\S]*?)<\/channel>/i);
  const channelContent = channelMatch ? channelMatch[1] : xml;
  const firstItemIdx = channelContent.search(/<item\b/i);
  const headerPart = firstItemIdx >= 0 ? channelContent.slice(0, firstItemIdx) : channelContent;
  const feedTitle = extractTag(headerPart, "title") || "\u041F\u043E\u0434\u043A\u0430\u0441\u0442";
  const feedDescription = extractTag(headerPart, "itunes:summary") || extractTag(headerPart, "description") || "";
  const feedCover = extractAttr(headerPart, "itunes:image", "href") || extractTag(headerPart, "url") || fallbackCover;
  const itemRegex = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
  const episodes = [];
  let match;
  let idx = 0;
  while ((match = itemRegex.exec(channelContent)) !== null && idx < 40) {
    const item = match[1];
    const audioUrl = extractAttr(item, "enclosure", "url");
    if (!audioUrl) continue;
    const title = extractTag(item, "title") || `\u0412\u044B\u043F\u0443\u0441\u043A #${idx + 1}`;
    const guid = extractTag(item, "guid") || `${audioUrl}-${idx}`;
    const pubDate = extractTag(item, "pubDate") || "";
    const durationRaw = extractTag(item, "itunes:duration");
    const duration = parseItunesDuration(durationRaw) || 1800;
    const description = extractTag(item, "itunes:summary") || extractTag(item, "description") || "";
    const epCover = extractAttr(item, "itunes:image", "href") || feedCover;
    episodes.push({
      id: guid,
      title,
      audioUrl,
      duration,
      pubDate,
      description,
      coverUrl: epCover
    });
    idx += 1;
  }
  return {
    title: feedTitle,
    description: feedDescription,
    coverUrl: feedCover,
    episodes
  };
}

// server.ts
init_coverArt();

// src/utils/formatters.ts
function shuffleArray(items) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

// src/data/seedCatalog.ts
init_coverArt();
var WAVE_PRESETS = [
  {
    id: "my-wave",
    title: "\u041C\u043E\u044F \u0432\u043E\u043B\u043D\u0430",
    subtitle: "\u041F\u0435\u0440\u0441\u043E\u043D\u0430\u043B\u044C\u043D\u044B\u0439 \u043F\u043E\u0442\u043E\u043A \u043C\u0443\u0437\u044B\u043A\u0438",
    iconType: "default",
    searchQuery: "ARTIK & ASTI \u043F\u043E\u043F\u0443\u043B\u044F\u0440\u043D\u044B\u0435 \u0445\u0438\u0442\u044B",
    colors: ["#FFE600", "#EC4899", "#581C87"]
  },
  {
    id: "wave-rock",
    title: "\u0415-\u0435-\u0435, \u0440\u043E\u043A!",
    subtitle: "\u0414\u0440\u0430\u0439\u0432 \u0438 \u0436\u0438\u0432\u044B\u0435 \u0433\u0438\u0442\u0430\u0440\u044B",
    iconType: "rock",
    searchQuery: "rock alternative indie",
    colors: ["#60A5FA", "#3B82F6", "#1E1B4B"]
  },
  {
    id: "wave-rap",
    title: "\u0419\u043E, \u0440\u044D\u043F",
    subtitle: "\u0411\u0438\u0442\u044B, \u0444\u043B\u043E\u0443 \u0438 \u0431\u044D\u043D\u0433\u0435\u0440\u044B",
    iconType: "rap",
    searchQuery: "hip hop rap",
    colors: ["#2DD4BF", "#10B981", "#064E3B"]
  },
  {
    id: "wave-blues",
    title: "\u0411\u043B\u044E\u0437 \u0412\u043E\u0441\u0442\u043E\u0447\u043D\u043E\u0433\u043E \u041F\u043E\u0431\u0435\u0440\u0435\u0436\u044C\u044F",
    subtitle: "\u0413\u043B\u0443\u0431\u043E\u043A\u0438\u0439 \u0433\u0440\u0443\u0432 \u0438 \u0441\u043E\u0443\u043B",
    iconType: "blues",
    searchQuery: "blues soul jazz",
    colors: ["#4ADE80", "#16A34A", "#14532D"]
  },
  {
    id: "wave-indie",
    title: "\u0425\u043E\u0447\u0435\u0442\u0441\u044F \u0438\u043D\u0434\u0438",
    subtitle: "\u041B\u0451\u0433\u043A\u0430\u044F \u0433\u0438\u0442\u0430\u0440\u043D\u0430\u044F \u0430\u0442\u043C\u043E\u0441\u0444\u0435\u0440\u0430",
    iconType: "indie",
    searchQuery: "indie dream pop",
    colors: ["#60A5FA", "#4F46E5", "#1E1B4B"]
  },
  {
    id: "wave-artist-morgen",
    title: "\u0412 \u0441\u0442\u0438\u043B\u0435 \u0430\u0440\u0442\u0438\u0441\u0442\u0430 MORGENSHTERN",
    subtitle: "\u041F\u043E\u0445\u043E\u0436\u0438\u0435 \u0442\u0440\u0435\u043A\u0438 \u0438 \u0431\u044D\u043D\u0433\u0435\u0440\u044B",
    iconType: "artist",
    artistName: "MORGENSHTERN",
    searchQuery: "MORGENSHTERN",
    colors: ["#A1A1AA", "#52525B", "#18181B"],
    avatarUrl: createCoverDataUrl("MORGENSHTERN", "\u0412 \u0441\u0442\u0438\u043B\u0435 \u0430\u0440\u0442\u0438\u0441\u0442\u0430", ["#52525B", "#27272A", "#09090B"], 1)
  },
  {
    id: "wave-artist-daitetank",
    title: "\u0412 \u0441\u0442\u0438\u043B\u0435 \u0430\u0440\u0442\u0438\u0441\u0442\u0430 \u0414\u0430\u0439\u0442\u0435 \u0442\u0430\u043D\u043A (!)",
    subtitle: "\u0420\u0443\u0441\u0441\u043A\u0438\u0439 \u0438\u043D\u0434\u0438-\u0440\u043E\u043A \u0438 \u043F\u0430\u043D\u043A",
    iconType: "artist",
    artistName: "\u0414\u0430\u0439\u0442\u0435 \u0442\u0430\u043D\u043A (!)",
    searchQuery: "\u0414\u0430\u0439\u0442\u0435 \u0442\u0430\u043D\u043A",
    colors: ["#FBBF24", "#F97316", "#431407"],
    avatarUrl: createCoverDataUrl("\u0414\u0430\u0439\u0442\u0435 \u0442\u0430\u043D\u043A (!)", "\u0412 \u0441\u0442\u0438\u043B\u0435 \u0430\u0440\u0442\u0438\u0441\u0442\u0430", ["#F59E0B", "#D97706", "#451A03"], 2)
  },
  {
    id: "wave-raspakovka",
    title: "\u041A\u043E\u0433\u043E \u043D\u0430\u0433\u0440\u0430\u0434\u0438\u043B\u0438 \u043D\u0430 \xAB\u0420\u0430\u0441\u043F\u0430\u043A\u043E\u0432\u043A\u0435 2026\xBB",
    subtitle: "\u0421\u043F\u0435\u0446\u043F\u043E\u0434\u0431\u043E\u0440\u043A\u0430 \u0433\u043B\u0430\u0432\u043D\u044B\u0445 \u043E\u0442\u043A\u0440\u044B\u0442\u0438\u0439",
    iconType: "special",
    isSpecial: true,
    searchQuery: "new hits 2026 pop",
    colors: ["#EC4899", "#A855F7", "#3B0764"]
  },
  {
    id: "wave-happy",
    title: "\u0420\u0430\u0434\u043E\u0441\u0442\u043D\u043E \u043D\u0430 \u0434\u0443\u0448\u0435",
    subtitle: "\u0421\u0432\u0435\u0442\u043B\u044B\u0439 \u043D\u0430\u0441\u0442\u0440\u043E\u0439 \u043D\u0430 \u0446\u0435\u043B\u044B\u0439 \u0434\u0435\u043D\u044C",
    iconType: "happy",
    searchQuery: "happy upbeat summer pop",
    colors: ["#FB923C", "#F59E0B", "#7C2D12"]
  },
  {
    id: "wave-party",
    title: "\u0414\u043B\u044F \u0432\u0435\u0447\u0435\u0440\u0438\u043D\u043A\u0438",
    subtitle: "\u0422\u0430\u043D\u0446\u043F\u043E\u043B \u0438 \u044F\u0440\u043A\u0438\u0435 \u0445\u0438\u0442\u044B",
    iconType: "party",
    searchQuery: "dance club house pop",
    colors: ["#EC4899", "#A855F7", "#3B0764"]
  },
  {
    id: "wave-phonk",
    title: "\u0424\u043E\u043D\u043A \u0438 \u0434\u0440\u0430\u0439\u0432",
    subtitle: "\u041F\u043B\u043E\u0442\u043D\u044B\u0439 \u0431\u0430\u0441 \u0438 \u043D\u043E\u0447\u043D\u0430\u044F \u0442\u0440\u0430\u0441\u0441\u0430",
    iconType: "phonk",
    searchQuery: "phonk drift electronic",
    colors: ["#F43F5E", "#BE123C", "#2E1065"]
  },
  {
    id: "wave-focus",
    title: "\u0414\u043B\u044F \u0444\u043E\u043A\u0443\u0441\u0430",
    subtitle: "\u0421\u043F\u043E\u043A\u043E\u0439\u043D\u0430\u044F \u0438\u043D\u0441\u0442\u0440\u0443\u043C\u0435\u043D\u0442\u0430\u043B\u044C\u043D\u0430\u044F \u0441\u0440\u0435\u0434\u0430",
    iconType: "focus",
    searchQuery: "ambient lofi instrumental",
    colors: ["#38BDF8", "#0284C7", "#0C4A6E"]
  },
  {
    id: "wave-duo",
    title: "\u041C\u043E\u044F \u0432\u043E\u043B\u043D\u0430 \u043D\u0430 \u0434\u0432\u043E\u0438\u0445",
    subtitle: "\u0421\u043C\u0435\u0448\u0430\u0439\u0442\u0435 \u0432\u043A\u0443\u0441\u044B \u0434\u0432\u0443\u0445 \u0430\u0440\u0442\u0438\u0441\u0442\u043E\u0432 \u0438\u043B\u0438 \u0436\u0430\u043D\u0440\u043E\u0432",
    iconType: "duo",
    isDuo: true,
    searchQuery: "electronic pop indie",
    colors: ["#FACC15", "#EC4899", "#4338CA"]
  }
];
var WAVE_ANCHOR_ARTISTS = {
  "my-wave": {
    russian: ["\u0411\u0430\u0441\u0442\u0430", "ARTIK & ASTI", "Zivert", "\u0414\u0430\u0439\u0442\u0435 \u0442\u0430\u043D\u043A (!)", "MATRANG", "MORGENSHTERN"],
    foreign: ["The Weeknd", "Dua Lipa", "Billie Eilish", "Arctic Monkeys", "Travis Scott"]
  },
  "wave-rock": {
    russian: ["\u0414\u0430\u0439\u0442\u0435 \u0442\u0430\u043D\u043A (!)", "\u041A\u0438\u043D\u043E", "\u0417\u0435\u043C\u0444\u0438\u0440\u0430", "\u041A\u043E\u0440\u043E\u043B\u044C \u0438 \u0428\u0443\u0442", "\u0422\u0440\u0438 \u0434\u043D\u044F \u0434\u043E\u0436\u0434\u044F", "\u041C\u0443\u043C\u0438\u0439 \u0422\u0440\u043E\u043B\u043B\u044C"],
    foreign: ["Arctic Monkeys", "Nirvana", "Linkin Park", "Radiohead", "Muse", "Queen"]
  },
  "wave-rap": {
    russian: ["\u0411\u0430\u0441\u0442\u0430", "\u0421\u043A\u0440\u0438\u043F\u0442\u043E\u043D\u0438\u0442", "Oxxxymiron", "MORGENSHTERN", "Big Baby Tape", "Miyagi & Andy Panda"],
    foreign: ["Kendrick Lamar", "Travis Scott", "Drake", "Eminem", "A$AP Rocky", "Ice Cube"]
  },
  "wave-blues": {
    russian: ["\u0427\u0438\u0436 & Co", "\u0412\u043E\u0441\u043A\u0440\u0435\u0441\u0435\u043D\u0438\u0435", "\u0415\u0432\u0433\u0435\u043D\u0438\u0439 \u041C\u0430\u0440\u0433\u0443\u043B\u0438\u0441", "\u0411\u0440\u0430\u0432\u043E", "Billy's Band"],
    foreign: ["B.B. King", "Gary Moore", "Stevie Ray Vaughan", "Eric Clapton", "John Mayer", "Beth Hart"]
  },
  "wave-indie": {
    russian: ["\u0414\u0430\u0439\u0442\u0435 \u0442\u0430\u043D\u043A (!)", "\u0421\u0438\u0440\u043E\u0442\u043A\u0438\u043D", "\u041F\u0435\u0440\u0435\u043C\u043E\u0442\u043A\u0430", "\u041C\u043E\u043D\u0435\u0442\u043E\u0447\u043A\u0430", "\u0411\u0443\u0435\u0440\u0430\u043A", "\u041A\u043E\u043C\u0441\u043E\u043C\u043E\u043B\u044C\u0441\u043A"],
    foreign: ["Tame Impala", "Mac DeMarco", "Cigarettes After Sex", "The Neighbourhood", "Phoenix"]
  },
  "wave-raspakovka": {
    russian: ["Toxi$", "\u0414\u043E\u0440\u0430", "BEARWOLF", "MONA", "\u0412\u0430\u043D\u044F \u0414\u043C\u0438\u0442\u0440\u0438\u0435\u043D\u043A\u043E", "\u041C\u0410\u042F\u041A \u0425"],
    foreign: ["Sabrina Carpenter", "Chappell Roan", "Billie Eilish", "Benson Boone", "Charli XCX"]
  },
  "wave-happy": {
    russian: ["ARTIK & ASTI", "Zivert", "IOWA", "\u0401\u043B\u043A\u0430", "\u041A\u043B\u0430\u0432\u0430 \u041A\u043E\u043A\u0430", "JONY"],
    foreign: ["Dua Lipa", "Bruno Mars", "Harry Styles", "Pharrell Williams", "Justin Timberlake"]
  },
  "wave-party": {
    russian: ["Cream Soda", "Little Big", "\u0420\u0443\u043A\u0438 \u0412\u0432\u0435\u0440\u0445!", "Gayazov$ Brother$", "HammAli & Navai"],
    foreign: ["David Guetta", "Calvin Harris", "Fred again..", "Disclosure", "Ti\xEBsto"]
  },
  "wave-phonk": {
    russian: ["DVRST", "LXST CXNTURY", "Ghostface Playa", "Shadowraze"],
    foreign: ["Kordhell", "Pharmacist", "Hensonn", "MoonDeity", "Playaphonk"],
    allowAudius: true
  },
  "wave-focus": {
    russian: ["\u041C\u0438\u0448\u0430 \u041C\u0438\u0449\u0435\u043D\u043A\u043E", "\u041A\u0438\u0440\u0438\u043B\u043B \u0420\u0438\u0445\u0442\u0435\u0440", "Nikolay Voronov"],
    foreign: ["Nujabes", "Ludovico Einaudi", "\xD3lafur Arnalds", "Nils Frahm", "Tycho"],
    allowAudius: true
  }
};
function pickPresetAnchorArtists(waveId, language = "any", count = 4) {
  const cfg = WAVE_ANCHOR_ARTISTS[waveId] || WAVE_ANCHOR_ARTISTS["my-wave"];
  let pool;
  if (language === "russian") {
    pool = [...cfg.russian];
  } else if (language === "foreign") {
    pool = [...cfg.foreign];
  } else {
    pool = [];
    const maxLen = Math.max(cfg.russian.length, cfg.foreign.length);
    for (let i = 0; i < maxLen; i += 1) {
      if (cfg.russian[i]) pool.push(cfg.russian[i]);
      if (cfg.foreign[i]) pool.push(cfg.foreign[i]);
    }
  }
  return {
    anchors: pool.slice(0, Math.max(1, count)),
    allowAudius: Boolean(cfg.allowAudius)
  };
}
var SEED_TRACKS = [
  {
    id: "seed-1",
    title: "\u041B\u0430\u043C\u043F\u043E\u0447\u043A\u0438",
    artist: "ARTIK & ASTI",
    album: "\u041C\u0438\u043B\u043B\u0435\u043D\u0438\u0443\u043C X",
    duration: 204,
    coverUrl: createCoverDataUrl("\u041B\u0430\u043C\u043F\u043E\u0447\u043A\u0438", "ARTIK & ASTI", ["#FFE600", "#EC4899", "#581C87"], 0),
    audioUrl: "",
    source: "seed",
    genre: "\u041F\u043E\u043F",
    year: 2025,
    palette: ["#FFE600", "#EC4899", "#581C87"],
    synthSeed: 1
  },
  {
    id: "seed-2",
    title: "\u0414\u0418\u041D\u0410\u0421\u0422\u0418\u042F",
    artist: "VILLIAN, madk1d",
    album: "\u0414\u0418\u041D\u0410\u0421\u0422\u0418\u042F \u2014 Single",
    duration: 150,
    coverUrl: createCoverDataUrl("\u0414\u0418\u041D\u0410\u0421\u0422\u0418\u042F", "VILLIAN, madk1d", ["#F97316", "#B91C1C", "#18181B"], 1),
    audioUrl: "",
    source: "seed",
    explicit: true,
    genre: "\u0425\u0438\u043F-\u0445\u043E\u043F",
    year: 2026,
    palette: ["#F97316", "#EF4444", "#18181B"],
    synthSeed: 2
  },
  {
    id: "seed-3",
    title: "\u041D\u043E \u0437\u0430\u0431\u0443\u0434\u044C",
    artist: "MATRANG",
    album: "\u0421\u0438\u043D\u0433\u043B\u044B",
    duration: 167,
    coverUrl: createCoverDataUrl("\u041D\u043E \u0437\u0430\u0431\u0443\u0434\u044C", "MATRANG", ["#14B8A6", "#0F766E", "#09090B"], 2),
    audioUrl: "",
    source: "seed",
    genre: "\u0410\u043B\u044C\u0442\u0435\u0440\u043D\u0430\u0442\u0438\u0432\u0430",
    year: 2025,
    palette: ["#2DD4BF", "#0D9488", "#0F172A"],
    synthSeed: 3
  },
  {
    id: "seed-4",
    title: "\u0417\u0435\u043C\u043B\u044F\u043A",
    artist: "Koss, \u041F\u041B\u0423\u0422\u0422\u041E",
    album: "\u0421\u0435\u0432\u0435\u0440\u043D\u044B\u0439 \u0432\u0435\u0442\u0435\u0440",
    duration: 163,
    coverUrl: createCoverDataUrl("\u0417\u0435\u043C\u043B\u044F\u043A", "Koss, \u041F\u041B\u0423\u0422\u0422\u041E", ["#38BDF8", "#1D4ED8", "#0F172A"], 3),
    audioUrl: "",
    source: "seed",
    genre: "\u0420\u044D\u043F",
    year: 2026,
    palette: ["#38BDF8", "#2563EB", "#0F172A"],
    synthSeed: 4
  },
  {
    id: "seed-5",
    title: "\u041D\u0435 \u0432\u0438\u043D\u043E\u0432\u0435\u043D",
    artist: "ICEGERGERT, A-THIS 52",
    album: "52",
    duration: 165,
    coverUrl: createCoverDataUrl("\u041D\u0435 \u0432\u0438\u043D\u043E\u0432\u0435\u043D", "ICEGERGERT", ["#EF4444", "#991B1B", "#09090B"], 4),
    audioUrl: "",
    source: "seed",
    explicit: true,
    genre: "\u0420\u044D\u043F",
    year: 2026,
    palette: ["#F87171", "#B91C1C", "#09090B"],
    synthSeed: 5
  },
  {
    id: "seed-6",
    title: "\u041A\u0418\u0421 \u042E",
    artist: "NEXTIME, \u0414\u0430\u043D\u0438\u043A",
    album: "\u041A\u0418\u0421 \u042E",
    duration: 117,
    coverUrl: createCoverDataUrl("\u041A\u0418\u0421 \u042E", "NEXTIME, \u0414\u0430\u043D\u0438\u043A", ["#EC4899", "#8B5CF6", "#1E1B4B"], 5),
    audioUrl: "",
    source: "seed",
    explicit: true,
    genre: "\u041F\u043E\u043F",
    year: 2026,
    palette: ["#F472B6", "#A855F7", "#1E1B4B"],
    synthSeed: 6
  },
  {
    id: "seed-7",
    title: "\u0423\u043A\u0440\u0430\u0441\u0442\u044C \u0442\u0435\u0431\u044F",
    artist: "\u041C\u0410\u042F\u041A \u0425",
    album: "\u041E\u0433\u043D\u0438 \u043C\u0430\u044F\u043A\u0430",
    duration: 181,
    coverUrl: createCoverDataUrl("\u0423\u043A\u0440\u0430\u0441\u0442\u044C \u0442\u0435\u0431\u044F", "\u041C\u0410\u042F\u041A \u0425", ["#FACC15", "#EA580C", "#431407"], 6),
    audioUrl: "",
    source: "seed",
    genre: "\u0418\u043D\u0434\u0438",
    year: 2025,
    palette: ["#FACC15", "#EA580C", "#431407"],
    synthSeed: 7
  },
  {
    id: "seed-8",
    title: "\u0417\u041D\u0410\u041A",
    artist: "Toxi$, \u0414\u043E\u0440\u0430",
    album: "\u0421\u0438\u043D\u0433\u043B 2026",
    duration: 216,
    coverUrl: createCoverDataUrl("\u0417\u041D\u0410\u041A", "Toxi$, \u0414\u043E\u0440\u0430", ["#C084FC", "#EC4899", "#312E81"], 7),
    audioUrl: "",
    source: "seed",
    explicit: true,
    genre: "\u041F\u043E\u043F-\u0440\u043E\u043A",
    year: 2026,
    palette: ["#C084FC", "#EC4899", "#312E81"],
    synthSeed: 8
  },
  {
    id: "seed-9",
    title: "\u0428\u0430\u0434\u044D",
    artist: "By \u0418\u043D\u0434\u0438\u044F, Xcho, MOT",
    album: "\u0428\u0430\u0434\u044D",
    duration: 169,
    coverUrl: createCoverDataUrl("\u0428\u0430\u0434\u044D", "By \u0418\u043D\u0434\u0438\u044F, Xcho, MOT", ["#34D399", "#0284C7", "#1E293B"], 8),
    audioUrl: "",
    source: "seed",
    genre: "R&B",
    year: 2026,
    palette: ["#34D399", "#0284C7", "#1E293B"],
    synthSeed: 9
  },
  {
    id: "seed-10",
    title: "\u0423\u0442\u0440\u043E",
    artist: "\u0414\u0430\u0439\u0442\u0435 \u0442\u0430\u043D\u043A (!)",
    album: "\u041D\u0430 \u0432\u044B\u0440\u043E\u0441\u0442",
    duration: 192,
    coverUrl: createCoverDataUrl("\u0423\u0442\u0440\u043E", "\u0414\u0430\u0439\u0442\u0435 \u0442\u0430\u043D\u043A (!)", ["#FBBF24", "#D97706", "#27272A"], 9),
    audioUrl: "",
    source: "seed",
    genre: "\u0418\u043D\u0434\u0438-\u0440\u043E\u043A",
    year: 2024,
    palette: ["#FBBF24", "#D97706", "#27272A"],
    synthSeed: 10
  }
];
var SEED_CHART = [
  { position: 1, delta: 0, track: SEED_TRACKS[1] },
  { position: 2, delta: 2, track: SEED_TRACKS[2] },
  { position: 3, delta: -1, track: SEED_TRACKS[3] },
  { position: 4, delta: -1, track: SEED_TRACKS[4] },
  { position: 5, delta: -1, track: SEED_TRACKS[5] },
  { position: 6, delta: 1, track: SEED_TRACKS[6] },
  { position: 7, delta: 1, track: SEED_TRACKS[7] },
  { position: 8, delta: 3, track: SEED_TRACKS[8] },
  { position: 9, delta: -2, track: SEED_TRACKS[0] },
  { position: 10, delta: 4, track: SEED_TRACKS[9] }
];
var CURATED_PLAYLISTS = [
  {
    id: "curated-potracheno",
    title: "\u041F\u041E\u0422\u0420\u0410\u0427\u0415\u041D\u041E",
    description: "\u0414\u0435\u0440\u0437\u043A\u0438\u0439 \u0433\u043E\u0440\u043E\u0434\u0441\u043A\u043E\u0439 \u0440\u044D\u043F \u0438 \u0430\u043D\u0434\u0435\u0433\u0440\u0430\u0443\u043D\u0434",
    coverUrl: createCoverDataUrl("\u041F\u041E\u0422\u0420\u0410\u0427\u0415\u041D\u041E", "35 858 \u043B\u0430\u0439\u043A\u043E\u0432", ["#F472B6", "#E11D48", "#1F2937"], 1),
    trackIds: ["seed-2", "seed-4", "seed-5"],
    tracks: [SEED_TRACKS[1], SEED_TRACKS[3], SEED_TRACKS[4]],
    createdAt: Date.now() - 864e5 * 10,
    updatedAt: Date.now(),
    isSystem: true,
    likesCount: 35858,
    badgeColor: "#A3E635"
  },
  {
    id: "curated-gta",
    title: "\u041B\u0443\u0447\u0448\u0438\u0435 \u0442\u0440\u0435\u043A\u0438 \u0441 \u0440\u0430\u0434\u0438\u043E\u0441\u0442\u0430\u043D\u0446\u0438\u0439 \u0441\u0435\u0440\u0438\u0438 GTA",
    description: "\u041A\u0443\u043B\u044C\u0442\u043E\u0432\u044B\u0439 \u0441\u0430\u0443\u043D\u0434\u0442\u0440\u0435\u043A \u043D\u043E\u0447\u043D\u044B\u0445 \u0443\u043B\u0438\u0446 \u0438 \u0441\u043E\u043B\u043D\u0435\u0447\u043D\u044B\u0445 \u0448\u043E\u0441\u0441\u0435",
    coverUrl: createCoverDataUrl("GTA Radio", "\u041A\u043B\u0430\u0441\u0441\u0438\u043A\u0430 \u044D\u0444\u0438\u0440\u0430", ["#38BDF8", "#0284C7", "#1E293B"], 2),
    trackIds: ["seed-1", "seed-8", "seed-9"],
    tracks: [SEED_TRACKS[0], SEED_TRACKS[7], SEED_TRACKS[8]],
    createdAt: Date.now() - 864e5 * 9,
    updatedAt: Date.now(),
    isSystem: true,
    likesCount: 4510,
    badgeColor: "#FFDB4D"
  },
  {
    id: "curated-grammy",
    title: "\xAB\u0413\u0440\u044D\u043C\u043C\u0438-2027\xBB",
    description: "\u0413\u043B\u0430\u0432\u043D\u044B\u0435 \u043D\u043E\u043C\u0438\u043D\u0430\u043D\u0442\u044B \u0438 \u0433\u0440\u043E\u043C\u043A\u0438\u0435 \u043C\u0438\u0440\u043E\u0432\u044B\u0435 \u0445\u0438\u0442\u044B",
    coverUrl: createCoverDataUrl("\u0413\u0440\u044D\u043C\u043C\u0438-2027", "\u0417\u043E\u043B\u043E\u0442\u0430\u044F \u043A\u043E\u043B\u043B\u0435\u043A\u0446\u0438\u044F", ["#FBBF24", "#92400E", "#18181B"], 3),
    trackIds: ["seed-0", "seed-6", "seed-9"].map((_, idx) => SEED_TRACKS[idx].id),
    tracks: [SEED_TRACKS[0], SEED_TRACKS[6], SEED_TRACKS[8]],
    createdAt: Date.now() - 864e5 * 8,
    updatedAt: Date.now(),
    isSystem: true,
    likesCount: 9459,
    badgeColor: "#FFDB4D"
  },
  {
    id: "curated-dj",
    title: "\u041B\u0443\u0447\u0448\u0438\u0435 \u0434\u0438\u0434\u0436\u0435\u0438 \u043C\u0438\u0440\u0430 2026",
    description: "\u0421\u0432\u0435\u0436\u0438\u0435 \u043A\u043B\u0443\u0431\u043D\u044B\u0435 \u0441\u0435\u0442\u044B \u0438 \u0444\u0435\u0441\u0442\u0438\u0432\u0430\u043B\u0438",
    coverUrl: createCoverDataUrl("Top DJs 2026", "Electronic Mix", ["#FDE047", "#F97316", "#C2410C"], 4),
    trackIds: ["seed-6", "seed-8", "seed-1"],
    tracks: [SEED_TRACKS[5], SEED_TRACKS[7], SEED_TRACKS[0]],
    createdAt: Date.now() - 864e5 * 7,
    updatedAt: Date.now(),
    isSystem: true,
    likesCount: 133,
    badgeColor: "#FFDB4D"
  },
  {
    id: "curated-nightdrive",
    title: "\u041D\u043E\u0447\u043D\u043E\u0439 \u0434\u0440\u0430\u0439\u0432",
    description: "\u041C\u0443\u0437\u044B\u043A\u0430 \u0434\u043B\u044F \u0442\u0440\u0430\u0441\u0441\u044B \u043F\u043E\u0441\u043B\u0435 \u0437\u0430\u043A\u0430\u0442\u0430",
    coverUrl: createCoverDataUrl("\u041D\u043E\u0447\u043D\u043E\u0439 \u0434\u0440\u0430\u0439\u0432", "34 024 \u043B\u0430\u0439\u043A\u0430", ["#818CF8", "#6366F1", "#1E1B4B"], 5),
    trackIds: ["seed-3", "seed-4", "seed-7"],
    tracks: [SEED_TRACKS[2], SEED_TRACKS[3], SEED_TRACKS[6]],
    createdAt: Date.now() - 864e5 * 6,
    updatedAt: Date.now(),
    isSystem: true,
    likesCount: 34024,
    badgeColor: "#A3E635"
  },
  {
    id: "curated-rusrap",
    title: "\u0420\u0443\u0441\u0441\u043A\u0438\u0439 \u0440\u044D\u043F \u0432 \u043C\u0430\u0448\u0438\u043D\u0443",
    description: "\u041F\u043B\u043E\u0442\u043D\u044B\u0439 \u0437\u0432\u0443\u043A \u0432 \u0441\u0430\u043B\u043E\u043D \u0438 \u0433\u043E\u0440\u043E\u0434\u0441\u043A\u0438\u0435 \u0431\u0438\u0442\u044B",
    coverUrl: createCoverDataUrl("\u0420\u044D\u043F \u0432 \u043C\u0430\u0448\u0438\u043D\u0443", "18 285 \u043B\u0430\u0439\u043A\u043E\u0432", ["#22C55E", "#15803D", "#052E16"], 6),
    trackIds: ["seed-2", "seed-4", "seed-5"],
    tracks: [SEED_TRACKS[1], SEED_TRACKS[3], SEED_TRACKS[4]],
    createdAt: Date.now() - 864e5 * 5,
    updatedAt: Date.now(),
    isSystem: true,
    likesCount: 18285,
    badgeColor: "#A3E635"
  }
];
var NEW_RELEASES_ALBUMS = [
  {
    id: "album-superlaunch",
    title: "\u0421\u0443\u043F\u0435\u0440\u043B\u043E\u043D\u0447",
    artist: "\u0421\u0431\u043E\u0440\u043D\u0438\u043A \u043D\u043E\u0432\u0438\u043D\u043E\u043A",
    coverUrl: createCoverDataUrl("\u0421\u0443\u043F\u0435\u0440\u043B\u043E\u043D\u0447", "\u0413\u043B\u0430\u0432\u043D\u044B\u0435 \u043F\u0440\u0435\u043C\u044C\u0435\u0440\u044B", ["#2DD4BF", "#0284C7", "#0F172A"], 1),
    year: 2026,
    genre: "\u041F\u043E\u043F / \u042D\u043B\u0435\u043A\u0442\u0440\u043E\u043D\u0438\u043A\u0430",
    likesCount: 116185,
    tracks: SEED_TRACKS.slice(0, 5)
  },
  {
    id: "album-loudmonth",
    title: "\u0413\u0440\u043E\u043C\u043A\u0438\u0435 \u043D\u043E\u0432\u0438\u043D\u043A\u0438 \u043C\u0435\u0441\u044F\u0446\u0430",
    artist: "MATRANG, Toxi$",
    coverUrl: createCoverDataUrl("\u041D\u043E\u0432\u0438\u043D\u043A\u0438 \u043C\u0435\u0441\u044F\u0446\u0430", "\u0412\u044B\u0431\u043E\u0440 \u0440\u0435\u0434\u0430\u043A\u0446\u0438\u0438", ["#F97316", "#334155", "#09090B"], 2),
    year: 2026,
    genre: "\u0425\u0438\u043F-\u0445\u043E\u043F",
    likesCount: 658913,
    tracks: SEED_TRACKS.slice(2, 7)
  },
  {
    id: "album-expected",
    title: "\u0422\u043E\u043F \u043E\u0436\u0438\u0434\u0430\u043D\u0438\u0439",
    artist: "ARTIK & ASTI, \u0414\u043E\u0440\u0430",
    coverUrl: createCoverDataUrl("\u0422\u043E\u043F \u043E\u0436\u0438\u0434\u0430\u043D\u0438\u0439", "\u0413\u043E\u0440\u044F\u0447\u0438\u0435 \u0440\u0435\u043B\u0438\u0437\u044B", ["#FACC15", "#B45309", "#18181B"], 3),
    year: 2026,
    genre: "\u041F\u043E\u043F",
    likesCount: 7205,
    tracks: [SEED_TRACKS[0], SEED_TRACKS[7], SEED_TRACKS[8]]
  },
  {
    id: "album-loudpop",
    title: "\u0413\u0440\u043E\u043C\u043A\u0438\u0435 \u043D\u043E\u0432\u0438\u043D\u043A\u0438: \u043F\u043E\u043F",
    artist: "MOT, Xcho, \u0414\u043E\u0440\u0430",
    coverUrl: createCoverDataUrl("\u041D\u043E\u0432\u0438\u043D\u043A\u0438: \u041F\u043E\u043F", "\u0421\u0432\u0435\u0436\u0438\u0439 \u043F\u043E\u043F", ["#EC4899", "#9333EA", "#1E1B4B"], 4),
    year: 2026,
    genre: "\u041F\u043E\u043F",
    likesCount: 151891,
    tracks: [SEED_TRACKS[0], SEED_TRACKS[5], SEED_TRACKS[7], SEED_TRACKS[8]]
  },
  {
    id: "album-behind",
    title: "\u0417\u0430 \u043A\u0430\u0434\u0440\u043E\u043C",
    artist: "\u0418\u043D\u0434\u0438-\u0432\u043E\u043B\u043D\u0430",
    coverUrl: createCoverDataUrl("\u0417\u0430 \u043A\u0430\u0434\u0440\u043E\u043C", "93 180 \u043B\u0430\u0439\u043A\u043E\u0432", ["#818CF8", "#4F46E5", "#1E1B4B"], 5),
    year: 2026,
    genre: "\u0418\u043D\u0434\u0438",
    likesCount: 93180,
    tracks: [SEED_TRACKS[6], SEED_TRACKS[9], SEED_TRACKS[2]]
  },
  {
    id: "album-autumnnew",
    title: "\u041E\u0441\u0435\u043D\u043D\u0438\u0435 \u043D\u043E\u0432\u0438\u043D\u043A\u0438",
    artist: "\u0414\u0430\u0439\u0442\u0435 \u0442\u0430\u043D\u043A (!), \u041C\u0410\u042F\u041A \u0425",
    coverUrl: createCoverDataUrl("\u041E\u0441\u0435\u043D\u043D\u0438\u0435 \u043D\u043E\u0432\u0438\u043D\u043A\u0438", "235 063 \u043B\u0430\u0439\u043A\u0430", ["#FB923C", "#C2410C", "#18181B"], 6),
    year: 2026,
    genre: "\u0418\u043D\u0434\u0438-\u0440\u043E\u043A",
    likesCount: 235063,
    tracks: [SEED_TRACKS[9], SEED_TRACKS[6], SEED_TRACKS[3]]
  }
];
var CONCERTS_CATALOG = [
  {
    id: "concert-1",
    artistName: "\u0414\u0430\u0439\u0442\u0435 \u0442\u0430\u043D\u043A (!)",
    title: "\u0411\u043E\u043B\u044C\u0448\u043E\u0439 \u0441\u043E\u043B\u044C\u043D\u044B\u0439 \u043A\u043E\u043D\u0446\u0435\u0440\u0442: \u041D\u0430 \u0432\u044B\u0440\u043E\u0441\u0442",
    city: "\u041C\u043E\u0441\u043A\u0432\u0430",
    venue: "VK Stadium",
    address: "\u041B\u0435\u043D\u0438\u043D\u0433\u0440\u0430\u0434\u0441\u043A\u0438\u0439 \u043F\u0440\u043E\u0441\u043F., 80, \u043A\u043E\u0440\u043F. 17",
    date: "2026-12-05",
    time: "20:00",
    genre: "\u0418\u043D\u0434\u0438-\u0440\u043E\u043A",
    priceFrom: 2400,
    coverUrl: createCoverDataUrl("\u0414\u0430\u0439\u0442\u0435 \u0442\u0430\u043D\u043A (!)", "\u041C\u043E\u0441\u043A\u0432\u0430 \xB7 VK Stadium", ["#F59E0B", "#D97706", "#18181B"], 1),
    lineup: ["\u0414\u0430\u0439\u0442\u0435 \u0442\u0430\u043D\u043A (!)", "\u0421\u043F\u0435\u0446\u0438\u0430\u043B\u044C\u043D\u044B\u0439 \u0433\u043E\u0441\u0442\u044C: \u041F\u0435\u0440\u0435\u043C\u043E\u0442\u043A\u0430"],
    description: "\u041F\u0440\u0435\u0437\u0435\u043D\u0442\u0430\u0446\u0438\u044F \u043D\u043E\u0432\u043E\u0439 \u043A\u043E\u043D\u0446\u0435\u0440\u0442\u043D\u043E\u0439 \u043F\u0440\u043E\u0433\u0440\u0430\u043C\u043C\u044B \u0438 \u0432\u0441\u0435 \u0433\u043B\u0430\u0432\u043D\u044B\u0435 \u0445\u0438\u0442\u044B \u0433\u0440\u0443\u043F\u043F\u044B \u0441 \u0436\u0438\u0432\u044B\u043C \u0434\u0443\u0445\u043E\u0432\u044B\u043C \u0441\u043E\u0441\u0442\u0430\u0432\u043E\u043C."
  },
  {
    id: "concert-2",
    artistName: "ARTIK & ASTI",
    title: "\u0410\u0440\u0435\u043D\u0430-\u0448\u043E\u0443 \xAB\u041B\u0430\u043C\u043F\u043E\u0447\u043A\u0438\xBB",
    city: "\u0421\u0430\u043D\u043A\u0442-\u041F\u0435\u0442\u0435\u0440\u0431\u0443\u0440\u0433",
    venue: "\u041B\u0435\u0434\u043E\u0432\u044B\u0439 \u0434\u0432\u043E\u0440\u0435\u0446",
    address: "\u043F\u0440\u043E\u0441\u043F. \u041F\u044F\u0442\u0438\u043B\u0435\u0442\u043E\u043A, 1",
    date: "2026-12-12",
    time: "19:30",
    genre: "\u041F\u043E\u043F",
    priceFrom: 3200,
    coverUrl: createCoverDataUrl("ARTIK & ASTI", "\u0421\u041F\u0431 \xB7 \u041B\u0435\u0434\u043E\u0432\u044B\u0439", ["#EC4899", "#9333EA", "#09090B"], 2),
    lineup: ["ARTIK & ASTI", "DJ Set Warmup"],
    description: "\u041C\u0430\u0441\u0448\u0442\u0430\u0431\u043D\u043E\u0435 \u0441\u0432\u0435\u0442\u043E\u0432\u043E\u0435 \u0448\u043E\u0443 \u0441 \u0441\u0438\u043C\u0444\u043E\u043D\u0438\u0447\u0435\u0441\u043A\u0438\u043C\u0438 \u0430\u0440\u0430\u043D\u0436\u0438\u0440\u043E\u0432\u043A\u0430\u043C\u0438 \u0438 \u0433\u043B\u0430\u0432\u043D\u044B\u043C\u0438 \u0442\u0430\u043D\u0446\u0435\u0432\u0430\u043B\u044C\u043D\u044B\u043C\u0438 \u0445\u0438\u0442\u0430\u043C\u0438."
  },
  {
    id: "concert-3",
    artistName: "MATRANG",
    title: "\u0410\u043A\u0443\u0441\u0442\u0438\u043A\u0430 \u0438 \u044D\u043B\u0435\u043A\u0442\u0440\u043E\u043D\u0438\u043A\u0430: \u041D\u043E \u0437\u0430\u0431\u0443\u0434\u044C",
    city: "\u041C\u043E\u0441\u043A\u0432\u0430",
    venue: "Atmosphere",
    address: "\u0428\u043C\u0438\u0442\u043E\u0432\u0441\u043A\u0438\u0439 \u043F\u0440\u043E\u0435\u0437\u0434, 32\u0410",
    date: "2026-12-19",
    time: "20:00",
    genre: "\u0410\u043B\u044C\u0442\u0435\u0440\u043D\u0430\u0442\u0438\u0432\u0430",
    priceFrom: 2800,
    coverUrl: createCoverDataUrl("MATRANG", "\u041C\u043E\u0441\u043A\u0432\u0430 \xB7 Atmosphere", ["#14B8A6", "#0F766E", "#09090B"], 3),
    lineup: ["MATRANG"],
    description: "\u0413\u0438\u043F\u043D\u043E\u0442\u0438\u0447\u0435\u0441\u043A\u043E\u0435 \u0430\u0443\u0434\u0438\u043E\u0432\u0438\u0437\u0443\u0430\u043B\u044C\u043D\u043E\u0435 \u0432\u044B\u0441\u0442\u0443\u043F\u043B\u0435\u043D\u0438\u0435 \u0441 \u043F\u0440\u0435\u043C\u044C\u0435\u0440\u043E\u0439 \u043D\u043E\u0432\u044B\u0445 \u043A\u043E\u043C\u043F\u043E\u0437\u0438\u0446\u0438\u0439 \u0438 \u043B\u044E\u0431\u0438\u043C\u043E\u0439 \u043A\u043B\u0430\u0441\u0441\u0438\u043A\u043E\u0439."
  },
  {
    id: "concert-4",
    artistName: "Toxi$, \u0414\u043E\u0440\u0430",
    title: "\u0417\u0438\u043C\u043D\u0438\u0439 \u0444\u0435\u0441\u0442\u0438\u0432\u0430\u043B\u044C \xAB\u0417\u041D\u0410\u041A\xBB",
    city: "\u0415\u043A\u0430\u0442\u0435\u0440\u0438\u043D\u0431\u0443\u0440\u0433",
    venue: "\u041C\u0422\u0421 Live \u0425\u043E\u043B\u043B",
    address: "\u0431\u0443\u043B. \u042D\u043A\u0441\u043F\u043E, 2",
    date: "2026-12-26",
    time: "19:00",
    genre: "\u041F\u043E\u043F-\u0440\u043E\u043A",
    priceFrom: 2100,
    coverUrl: createCoverDataUrl("Toxi$ & \u0414\u043E\u0440\u0430", "\u0415\u043A\u0431 \xB7 Live \u0425\u043E\u043B\u043B", ["#A855F7", "#EC4899", "#1E1B4B"], 4),
    lineup: ["Toxi$", "\u0414\u043E\u0440\u0430", "\u041C\u0410\u042F\u041A \u0425"],
    description: "\u0421\u043E\u0432\u043C\u0435\u0441\u0442\u043D\u044B\u0439 \u0431\u043E\u043B\u044C\u0448\u043E\u0439 \u043D\u043E\u0432\u043E\u0433\u043E\u0434\u043D\u0438\u0439 \u043A\u043E\u043D\u0446\u0435\u0440\u0442 \u0441 \u0443\u0447\u0430\u0441\u0442\u0438\u0435\u043C \u043F\u043E\u043F\u0443\u043B\u044F\u0440\u043D\u044B\u0445 \u0438\u043D\u0434\u0438 \u0438 \u043F\u043E\u043F-\u0430\u0440\u0442\u0438\u0441\u0442\u043E\u0432."
  },
  {
    id: "concert-5",
    artistName: "MORGENSHTERN",
    title: "Live Electronics & Rap Showcase",
    city: "\u041A\u0430\u0437\u0430\u043D\u044C",
    venue: "\u0422\u0430\u0442\u043D\u0435\u0444\u0442\u044C \u0410\u0440\u0435\u043D\u0430",
    address: "\u0443\u043B. \u0427\u0438\u0441\u0442\u043E\u043F\u043E\u043B\u044C\u0441\u043A\u0430\u044F, 42",
    date: "2027-01-16",
    time: "20:00",
    genre: "\u0420\u044D\u043F",
    priceFrom: 2900,
    coverUrl: createCoverDataUrl("MORGENSHTERN", "\u041A\u0430\u0437\u0430\u043D\u044C \xB7 \u0410\u0440\u0435\u043D\u0430", ["#FACC15", "#EF4444", "#09090B"], 5),
    lineup: ["MORGENSHTERN", "Live Band"],
    description: "\u0416\u0438\u0432\u043E\u0439 \u0437\u0432\u0443\u043A \u0441 \u0440\u043E\u043A-\u0431\u044D\u043D\u0434\u043E\u043C, \u043F\u0438\u0440\u043E\u0442\u0435\u0445\u043D\u0438\u043A\u043E\u0439 \u0438 \u043E\u0431\u043D\u043E\u0432\u043B\u0451\u043D\u043D\u044B\u043C \u0441\u0435\u0442\u043B\u0438\u0441\u0442\u043E\u043C."
  },
  {
    id: "concert-6",
    artistName: "Xcho, MOT",
    title: "\u0412\u0435\u0447\u0435\u0440 \u0436\u0438\u0432\u043E\u0433\u043E R&B \u0438 \u0441\u043E\u0443\u043B\u0430",
    city: "\u0421\u043E\u0447\u0438",
    venue: "\u0420\u043E\u0437\u0430 \u0425\u043E\u043B\u043B",
    address: "\u0443\u043B. \u041D\u0430\u0431\u0435\u0440\u0435\u0436\u043D\u0430\u044F \u041B\u0430\u0432\u0430\u043D\u0434\u0430, 6",
    date: "2027-01-23",
    time: "19:30",
    genre: "R&B",
    priceFrom: 3500,
    coverUrl: createCoverDataUrl("Xcho & MOT", "\u0421\u043E\u0447\u0438 \xB7 \u0420\u043E\u0437\u0430 \u0425\u043E\u043B\u043B", ["#38BDF8", "#2563EB", "#0F172A"], 6),
    lineup: ["MOT", "Xcho", "By \u0418\u043D\u0434\u0438\u044F"],
    description: "\u0410\u0442\u043C\u043E\u0441\u0444\u0435\u0440\u043D\u044B\u0439 \u0437\u0438\u043C\u043D\u0438\u0439 \u0432\u0435\u0447\u0435\u0440 \u0443 \u043C\u043E\u0440\u044F \u0441 \u0436\u0438\u0432\u044B\u043C\u0438 \u043C\u0443\u0437\u044B\u043A\u0430\u043D\u0442\u0430\u043C\u0438 \u0438 \u0430\u043A\u0443\u0441\u0442\u0438\u0447\u0435\u0441\u043A\u0438\u043C\u0438 \u0432\u0435\u0440\u0441\u0438\u044F\u043C\u0438 \u0445\u0438\u0442\u043E\u0432."
  }
];
var CURATED_PODCASTS = [
  {
    id: "pod-kuji",
    title: "Kuji Podcast",
    author: "\u0422\u0438\u043C\u0443\u0440 \u041A\u0430\u0440\u0433\u0438\u043D\u043E\u0432 \u0438 \u0410\u043D\u0434\u0440\u0435\u0439 \u041A\u043E\u043D\u044F\u0435\u0432",
    coverUrl: createCoverDataUrl("Kuji Podcast", "\u041D\u0430\u0443\u043A\u0430 \u0438 \u044E\u043C\u043E\u0440", ["#FACC15", "#EA580C", "#18181B"], 1),
    feedUrl: "https://feeds.simplecast.com/54nAGcIl",
    genre: "\u041E\u0431\u0449\u0435\u0441\u0442\u0432\u043E \u0438 \u043A\u0443\u043B\u044C\u0442\u0443\u0440\u0430",
    description: "\u0420\u0430\u0437\u0433\u043E\u0432\u043E\u0440\u044B \u043E \u043D\u0430\u0443\u043A\u0435, \u0442\u0435\u0445\u043D\u043E\u043B\u043E\u0433\u0438\u044F\u0445, \u043A\u0443\u043B\u044C\u0442\u0443\u0440\u0435 \u0438 \u043F\u043E\u0432\u0441\u0435\u0434\u043D\u0435\u0432\u043D\u044B\u0445 \u043F\u0430\u0440\u0430\u0434\u043E\u043A\u0441\u0430\u0445."
  },
  {
    id: "pod-blitz",
    title: "Blitz and Chips",
    author: "\u0413\u0440\u0438\u0448\u0430 \u041F\u0440\u043E\u0440\u043E\u043A\u043E\u0432",
    coverUrl: createCoverDataUrl("Blitz & Chips", "\u041F\u043E\u043F-\u043A\u0443\u043B\u044C\u0442\u0443\u0440\u0430", ["#38BDF8", "#4F46E5", "#0F172A"], 2),
    feedUrl: "https://feeds.megaphone.fm/vergecast",
    genre: "\u0422\u0435\u0445\u043D\u043E\u043B\u043E\u0433\u0438\u0438",
    description: "\u041F\u043E\u0434\u043A\u0430\u0441\u0442 \u043E \u0442\u0435\u0445\u043D\u043E\u043B\u043E\u0433\u0438\u044F\u0445, \u043A\u0438\u043D\u043E, \u043C\u0443\u0437\u044B\u043A\u0435 \u0438 \u043D\u043E\u0432\u043E\u0439 \u0438\u043D\u0442\u0435\u0440\u043D\u0435\u0442-\u043A\u0443\u043B\u044C\u0442\u0443\u0440\u0435."
  },
  {
    id: "pod-arzamas",
    title: "\u0417\u0430\u043A\u0430\u0442 \u0438\u043C\u043F\u0435\u0440\u0438\u0438",
    author: "\u0410\u043D\u0434\u0440\u0435\u0439 \u0410\u043A\u0441\u0435\u043D\u043E\u0432",
    coverUrl: createCoverDataUrl("\u0417\u0430\u043A\u0430\u0442 \u0438\u043C\u043F\u0435\u0440\u0438\u0438", "\u0418\u0441\u0442\u043E\u0440\u0438\u044F", ["#DC2626", "#7F1D1D", "#18181B"], 3),
    feedUrl: "https://feeds.simplecast.com/BqbsxVfO",
    genre: "\u0418\u0441\u0442\u043E\u0440\u0438\u044F \u0438 \u043A\u043D\u0438\u0433\u0438",
    isAudiobook: true,
    description: "\u0417\u0430\u0445\u0432\u0430\u0442\u044B\u0432\u0430\u044E\u0449\u0438\u0435 \u0430\u0443\u0434\u0438\u043E\u0438\u0441\u0442\u043E\u0440\u0438\u0438 \u043E \u0441\u043E\u0431\u044B\u0442\u0438\u044F\u0445 \u043D\u0430\u0447\u0430\u043B\u0430 XX \u0432\u0435\u043A\u0430 \u0438 \u043A\u0443\u043B\u044C\u0442\u0443\u0440\u043D\u043E\u0439 \u0436\u0438\u0437\u043D\u0438."
  },
  {
    id: "pod-music",
    title: "\u0421\u0438\u043D\u0445\u0440\u043E\u043D\u0438\u0437\u0430\u0446\u0438\u044F: \u0418\u0441\u0442\u043E\u0440\u0438\u044F \u043C\u0443\u0437\u044B\u043A\u0438",
    author: "\u041B\u0435\u043A\u0442\u043E\u0440\u0438\u0439 \u0421\u0438\u043D\u0445\u0440\u043E\u043D\u0438\u0437\u0430\u0446\u0438\u044F",
    coverUrl: createCoverDataUrl("\u0418\u0441\u0442\u043E\u0440\u0438\u044F \u043C\u0443\u0437\u044B\u043A\u0438", "\u0410\u0443\u0434\u0438\u043E\u043B\u0435\u043A\u0446\u0438\u0438", ["#A855F7", "#EC4899", "#1E1B4B"], 4),
    feedUrl: "https://feeds.npr.org/510318/podcast.xml",
    genre: "\u041C\u0443\u0437\u044B\u043A\u0430 \u0438 \u0438\u0441\u043A\u0443\u0441\u0441\u0442\u0432\u043E",
    isAudiobook: true,
    description: "\u041A\u0430\u043A \u043C\u0435\u043D\u044F\u043B\u0430\u0441\u044C \u043C\u0443\u0437\u044B\u043A\u0430 \u043E\u0442 \u043A\u043B\u0430\u0441\u0441\u0438\u043A\u0438 \u0438 \u0434\u0436\u0430\u0437\u0430 \u0434\u043E \u0441\u043E\u0432\u0440\u0435\u043C\u0435\u043D\u043D\u043E\u0433\u043E \u0441\u0438\u043D\u0442-\u043F\u043E\u043F\u0430."
  }
];

// server.ts
init_playbackMath();

// src/server/playbackSources.ts
import crypto3 from "node:crypto";
import fs4 from "node:fs";
import fsp3 from "node:fs/promises";
import net4 from "node:net";
import path4 from "node:path";

// src/utils/audioMetadata.ts
function decodeTextFrame(bytes) {
  if (bytes.length === 0) return "";
  const encoding = bytes[0];
  const content = bytes.subarray(1);
  try {
    if (encoding === 0) {
      return new TextDecoder("latin1").decode(content).replace(/\0+$/g, "").trim();
    }
    if (encoding === 1 || encoding === 2) {
      const label = encoding === 2 ? "utf-16be" : "utf-16le";
      if (encoding === 1 && content.length >= 2 && content[0] === 254 && content[1] === 255) {
        return new TextDecoder("utf-16be").decode(content.subarray(2)).replace(/\0+$/g, "").trim();
      }
      if (encoding === 1 && content.length >= 2 && content[0] === 255 && content[1] === 254) {
        return new TextDecoder("utf-16le").decode(content.subarray(2)).replace(/\0+$/g, "").trim();
      }
      return new TextDecoder(label).decode(content).replace(/\0+$/g, "").trim();
    }
    return new TextDecoder("utf-8").decode(content).replace(/\0+$/g, "").trim();
  } catch {
    return new TextDecoder("utf-8", { fatal: false }).decode(content).replace(/\0+$/g, "").trim();
  }
}
function parseSyncSafeInt(bytes, offset) {
  return (bytes[offset] & 127) << 21 | (bytes[offset + 1] & 127) << 14 | (bytes[offset + 2] & 127) << 7 | bytes[offset + 3] & 127;
}
function parseUint32BE(bytes, offset) {
  return (bytes[offset] << 24 >>> 0) + (bytes[offset + 1] << 16) + (bytes[offset + 2] << 8) + bytes[offset + 3];
}
function parseApicFrame(bytes) {
  if (bytes.length < 4) return null;
  const encoding = bytes[0];
  let idx = 1;
  while (idx < bytes.length && bytes[idx] !== 0) idx += 1;
  const mime = new TextDecoder("latin1").decode(bytes.subarray(1, idx)) || "image/jpeg";
  idx += 1;
  if (idx >= bytes.length) return null;
  idx += 1;
  if (encoding === 1 || encoding === 2) {
    while (idx + 1 < bytes.length && !(bytes[idx] === 0 && bytes[idx + 1] === 0)) {
      idx += 2;
    }
    idx += 2;
  } else {
    while (idx < bytes.length && bytes[idx] !== 0) idx += 1;
    idx += 1;
  }
  if (idx >= bytes.length) return null;
  return { mime, image: bytes.subarray(idx) };
}
function parseId3v2Tags(buffer) {
  const bytes = new Uint8Array(buffer);
  const result = {};
  if (bytes.length < 10) return result;
  if (bytes[0] !== 73 || bytes[1] !== 68 || bytes[2] !== 51) {
    return result;
  }
  const majorVersion = bytes[3];
  if (majorVersion < 3 || majorVersion > 4) return result;
  const tagSize = parseSyncSafeInt(bytes, 6);
  const tagEnd = Math.min(bytes.length, 10 + tagSize);
  let offset = 10;
  if ((bytes[5] & 64) !== 0 && offset + 4 <= tagEnd) {
    const extSize = majorVersion === 4 ? parseSyncSafeInt(bytes, offset) : parseUint32BE(bytes, offset);
    offset += majorVersion === 4 ? extSize : extSize + 4;
  }
  while (offset + 10 <= tagEnd) {
    const frameId = String.fromCharCode(
      bytes[offset],
      bytes[offset + 1],
      bytes[offset + 2],
      bytes[offset + 3]
    );
    if (!/^[A-Z0-9]{4}$/.test(frameId)) break;
    const frameSize = majorVersion === 4 ? parseSyncSafeInt(bytes, offset + 4) : parseUint32BE(bytes, offset + 4);
    offset += 10;
    if (frameSize <= 0 || offset + frameSize > tagEnd) break;
    const payload = bytes.subarray(offset, offset + frameSize);
    if (frameId === "TIT2") result.title = decodeTextFrame(payload);
    else if (frameId === "TPE1") result.artist = decodeTextFrame(payload);
    else if (frameId === "TALB") result.album = decodeTextFrame(payload);
    else if (frameId === "TCON") result.genre = decodeTextFrame(payload);
    else if (frameId === "TYER" || frameId === "TDRC") {
      const y = Number(decodeTextFrame(payload).slice(0, 4));
      if (Number.isFinite(y) && y > 1900 && y < 2100) result.year = y;
    } else if (frameId === "APIC" && !result.coverBytes) {
      const pic = parseApicFrame(payload);
      if (pic && pic.image.length > 0) {
        result.coverMime = pic.mime;
        result.coverBytes = pic.image;
      }
    }
    offset += frameSize;
  }
  return result;
}
function cleanTrackFilename(fileName) {
  const base = fileName.replace(/\.[^/.]+$/, "").trim();
  const sepIdx = base.indexOf(" - ");
  if (sepIdx > 0) {
    return {
      artist: base.slice(0, sepIdx).trim() || "\u041B\u043E\u043A\u0430\u043B\u044C\u043D\u044B\u0439 \u0430\u0440\u0442\u0438\u0441\u0442",
      title: base.slice(sepIdx + 3).trim() || base
    };
  }
  return {
    artist: "\u041B\u043E\u043A\u0430\u043B\u044C\u043D\u044B\u0439 \u0430\u0440\u0442\u0438\u0441\u0442",
    title: base || "\u0411\u0435\u0437 \u043D\u0430\u0437\u0432\u0430\u043D\u0438\u044F"
  };
}

// src/server/playbackSources.ts
init_coverArt();
init_playbackMath();
init_ytdlpService();
init_innertubeService();

// src/server/soundcloudService.ts
init_coverArt();
init_playbackMath();
init_innertubeService();
init_ytdlpService();
import { execFile as execFile2 } from "node:child_process";
import fs3 from "node:fs";
import fsp2 from "node:fs/promises";
import net3 from "node:net";
import path3 from "node:path";
import { promisify as promisify2 } from "node:util";
var execFileAsync2 = promisify2(execFile2);
var CLIENT_ID_TTL_MS = 6 * 60 * 60 * 1e3;
var TRACK_META_TTL_MS = 60 * 60 * 1e3;
var SC_BUNDLE_REGEX = /https:\/\/a-v2\.sndcdn\.com\/assets\/[^"'\s]+\.js/g;
var CLIENT_ID_REGEX = /client_id\s*:\s*"([a-zA-Z0-9]{20,40})"/;
var MIN_VALID_AUDIO_BYTES2 = 10 * 1024;
var BROWSER_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
var cachedClientId = null;
var inflightClientIdPromise = null;
var scTrackMetaCache = /* @__PURE__ */ new Map();
var scResolvedStreamCache = /* @__PURE__ */ new Map();
function isPrivateOrLoopbackHost2(hostname) {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (lower === "localhost" || lower.endsWith(".local") || lower === "metadata.google.internal") {
    return true;
  }
  const ipVer = net3.isIP(lower);
  if (ipVer === 4) {
    const parts = lower.split(".").map(Number);
    if (parts[0] === 127 || parts[0] === 10 || parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    return false;
  }
  if (ipVer === 6) {
    return lower === "::1" || lower === "::" || lower.startsWith("fe80:") || lower.startsWith("fc") || lower.startsWith("fd");
  }
  return false;
}
function isSafeSoundCloudMediaUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
    if (isPrivateOrLoopbackHost2(parsed.hostname)) return false;
    return true;
  } catch {
    return false;
  }
}
async function fetchSoundCloudClientId(forceRefresh = false) {
  if (!forceRefresh && cachedClientId && Date.now() - cachedClientId.fetchedAt < CLIENT_ID_TTL_MS) {
    return cachedClientId.id;
  }
  if (inflightClientIdPromise) {
    return inflightClientIdPromise;
  }
  inflightClientIdPromise = (async () => {
    try {
      const homeRes = await fetch("https://soundcloud.com", {
        headers: { "User-Agent": BROWSER_UA },
        signal: AbortSignal.timeout(5e3)
      });
      if (!homeRes.ok) return null;
      const html = await homeRes.text();
      const scriptUrls = Array.from(new Set(html.match(SC_BUNDLE_REGEX) || [])).slice(-5).reverse();
      for (const scriptUrl of scriptUrls) {
        try {
          const jsRes = await fetch(scriptUrl, {
            signal: AbortSignal.timeout(4500)
          });
          if (!jsRes.ok) continue;
          const jsText = await jsRes.text();
          const match = jsText.match(CLIENT_ID_REGEX);
          if (match?.[1]) {
            cachedClientId = { id: match[1], fetchedAt: Date.now() };
            return match[1];
          }
        } catch {
        }
      }
      return null;
    } catch {
      return null;
    } finally {
      inflightClientIdPromise = null;
    }
  })();
  return inflightClientIdPromise;
}
function extractTranscodings(item) {
  const transcodings = (item.media?.transcodings || []).filter(
    (tr) => !tr.snipped && tr.url && tr.url.startsWith("https://api-v2.soundcloud.com/")
  );
  const progressive = transcodings.find(
    (tr) => tr.format?.protocol === "progressive" && tr.format?.mime_type === "audio/mpeg"
  ) || transcodings.find((tr) => tr.format?.protocol === "progressive");
  const hlsOptions = transcodings.filter((tr) => tr.format?.protocol === "hls" && tr.format?.mime_type !== "audio/mpegurl").sort((a, b) => {
    const rank = (tr) => {
      if (tr.preset === "aac_160k") return 4;
      if (tr.format?.mime_type?.includes("audio/mp4")) return 3;
      if (tr.format?.mime_type === "audio/mpeg") return 2;
      return 1;
    };
    return rank(b) - rank(a);
  });
  return { progressive, hlsOptions };
}
function parseArtistAndTitle(item) {
  const rawTitle = (item.title || "\u0411\u0435\u0437 \u043D\u0430\u0437\u0432\u0430\u043D\u0438\u044F").trim();
  const uploader = (item.user?.username || item.user?.full_name || "SoundCloud").trim();
  const dashSplit = rawTitle.split(/\s+[-–—]\s+/);
  if (dashSplit.length >= 2 && dashSplit[0].trim().length >= 2 && dashSplit.slice(1).join(" - ").trim().length >= 1) {
    return {
      artist: dashSplit[0].trim(),
      title: dashSplit.slice(1).join(" - ").trim()
    };
  }
  return {
    artist: uploader,
    title: rawTitle
  };
}
async function cacheSoundCloudHlsViaFfmpeg(params) {
  const diag = getYtDlpDiagnostics();
  if (!diag.ffmpegInstalled) return null;
  if (!isSafeSoundCloudMediaUrl(params.m3u8Url)) return null;
  const mimeLower = (params.sourceMime || "").toLowerCase();
  const isMpeg = mimeLower.includes("mpeg");
  const isAacMp4 = !isMpeg && (mimeLower.includes("mp4") || mimeLower.includes("aac"));
  const ext = isAacMp4 ? "m4a" : "mp3";
  const outMime = isAacMp4 ? "audio/mp4" : "audio/mpeg";
  const key = makeTrackHash(params.artist, params.title);
  const fileName = `${key}.${ext}`;
  const cacheDir = getAudioCacheDir();
  const outPath = path3.resolve(cacheDir, fileName);
  if (!outPath.startsWith(cacheDir + path3.sep)) return null;
  const primaryFfmpegArgs = isAacMp4 ? ["-y", "-loglevel", "error", "-i", params.m3u8Url, "-vn", "-c:a", "copy", "-movflags", "+faststart", outPath] : ["-y", "-loglevel", "error", "-i", params.m3u8Url, "-vn", "-f", "mp3", "-c:a", "copy", outPath];
  try {
    await fsp2.mkdir(cacheDir, { recursive: true });
    let converted = false;
    try {
      await execFileAsync2("ffmpeg", primaryFfmpegArgs, {
        timeout: 3e4,
        windowsHide: true
      });
      converted = fs3.existsSync(outPath) && (await fsp2.stat(outPath)).size > MIN_VALID_AUDIO_BYTES2;
    } catch {
      converted = false;
    }
    if (!converted && !isAacMp4) {
      await fsp2.unlink(outPath).catch(() => void 0);
      await execFileAsync2(
        "ffmpeg",
        ["-y", "-loglevel", "error", "-i", params.m3u8Url, "-vn", "-f", "mp3", "-c:a", "libmp3lame", "-b:a", "192k", outPath],
        {
          timeout: 3e4,
          windowsHide: true
        }
      );
    }
    if (!fs3.existsSync(outPath)) return null;
    const stat = await fsp2.stat(outPath);
    if (stat.size <= MIN_VALID_AUDIO_BYTES2) {
      await fsp2.unlink(outPath).catch(() => void 0);
      return null;
    }
    const entry = await registerExternalAudioCacheFile({
      artist: params.artist,
      title: params.title,
      fileName,
      ytTitle: params.displayTitle,
      mimeType: outMime,
      sizeBytes: stat.size,
      durationSec: params.durationSec
    });
    if (!entry) return null;
    return { key: entry.key, durationSec: entry.durationSec };
  } catch {
    await fsp2.unlink(outPath).catch(() => void 0);
    return null;
  }
}
async function searchSoundCloudRaw(query, limit = 25) {
  const cleanQuery = query.replace(/\s+/g, " ").trim();
  if (!cleanQuery) return null;
  let clientId = await fetchSoundCloudClientId(false);
  if (!clientId) return null;
  const runSearch = async (cid) => {
    const url = `https://api-v2.soundcloud.com/search/tracks?q=${encodeURIComponent(
      cleanQuery
    )}&client_id=${encodeURIComponent(cid)}&limit=${limit}&offset=0`;
    const res2 = await fetch(url, {
      headers: {
        "User-Agent": BROWSER_UA,
        Accept: "application/json"
      },
      signal: AbortSignal.timeout(5e3)
    });
    if (!res2.ok) return { status: res2.status, items: [] };
    const json = await res2.json();
    return { status: res2.status, items: json.collection || [] };
  };
  let res = await runSearch(clientId).catch(() => ({
    status: 0,
    items: []
  }));
  if (res.status === 401 || res.status === 403) {
    cachedClientId = null;
    clientId = await fetchSoundCloudClientId(true);
    if (!clientId) return null;
    res = await runSearch(clientId).catch(() => ({
      status: 0,
      items: []
    }));
  }
  return { clientId, items: res.items };
}
async function fetchSoundCloudRelatedRaw(trackId, limit = 20) {
  if (!/^\d{1,20}$/.test(trackId)) return null;
  let clientId = await fetchSoundCloudClientId(false);
  if (!clientId) return null;
  const runRelated = async (cid) => {
    const url = `https://api-v2.soundcloud.com/tracks/${encodeURIComponent(
      trackId
    )}/related?client_id=${encodeURIComponent(cid)}&limit=${Math.min(30, Math.max(5, limit))}`;
    const res2 = await fetch(url, {
      headers: {
        "User-Agent": BROWSER_UA,
        Accept: "application/json"
      },
      signal: AbortSignal.timeout(5e3)
    });
    if (!res2.ok) return { status: res2.status, items: [] };
    const json = await res2.json();
    return { status: res2.status, items: json.collection || [] };
  };
  let res = await runRelated(clientId).catch(() => ({
    status: 0,
    items: []
  }));
  if (res.status === 401 || res.status === 403) {
    cachedClientId = null;
    clientId = await fetchSoundCloudClientId(true);
    if (!clientId) return null;
    res = await runRelated(clientId).catch(() => ({
      status: 0,
      items: []
    }));
  }
  return { clientId, items: res.items };
}
async function resolveStreamFromRawItem(params) {
  const { item, artist, title, durSec, clientId } = params;
  const diag = getYtDlpDiagnostics();
  const { progressive, hlsOptions } = extractTranscodings(item);
  if (progressive?.url) {
    try {
      const resolveUrl = `${progressive.url}${progressive.url.includes("?") ? "&" : "?"}client_id=${encodeURIComponent(clientId)}`;
      const res = await fetch(resolveUrl, {
        headers: { "User-Agent": BROWSER_UA },
        signal: AbortSignal.timeout(4500)
      });
      if (res.ok) {
        const data = await res.json();
        if (data.url && isSafeSoundCloudMediaUrl(data.url)) {
          const check = await verifyAudioChunkReachable(data.url);
          if (check.ok) {
            return { kind: "proxy", url: data.url };
          }
        }
      }
    } catch {
    }
  }
  if (hlsOptions.length > 0 && (diag.ffmpegInstalled || diag.ytdlpInstalled)) {
    for (const hls of hlsOptions) {
      if (!hls.url) continue;
      try {
        const resolveUrl = `${hls.url}${hls.url.includes("?") ? "&" : "?"}client_id=${encodeURIComponent(clientId)}`;
        const res = await fetch(resolveUrl, {
          headers: { "User-Agent": BROWSER_UA },
          signal: AbortSignal.timeout(4500)
        });
        if (!res.ok) continue;
        const data = await res.json();
        if (!data.url || !isSafeSoundCloudMediaUrl(data.url)) continue;
        const ffmpegCached = await cacheSoundCloudHlsViaFfmpeg({
          artist,
          title,
          m3u8Url: data.url,
          sourceMime: hls.format?.mime_type,
          durationSec: durSec,
          displayTitle: item.title || `${artist} \u2014 ${title}`
        });
        if (ffmpegCached) {
          return { kind: "cache", trackKey: ffmpegCached.key };
        }
      } catch {
      }
    }
    if (diag.ytdlpInstalled && item.permalink_url) {
      const cachedViaYtDlp = await downloadUrlToCacheViaYtDlp({
        artist,
        title,
        sourceUrl: item.permalink_url,
        durationSec: durSec,
        displayTitle: item.title || `${artist} \u2014 ${title}`
      });
      if (cachedViaYtDlp) {
        return { kind: "cache", trackKey: cachedViaYtDlp.key };
      }
    }
  }
  return null;
}
function normalizeRawSoundCloudItem(item, hasFfmpegOrYtDlp, overrideArtist) {
  if (!item.id || !item.title || item.streamable === false) return null;
  if (item.policy === "SNIP" || item.policy === "BLOCK") return null;
  const durSec = Math.round((item.duration || 0) / 1e3);
  if (durSec <= 45 || durSec > 720) return null;
  const { progressive, hlsOptions } = extractTranscodings(item);
  const hasPlayableHls = hlsOptions.length > 0 && hasFfmpegOrYtDlp;
  if (!progressive && !hasPlayableHls) return null;
  const parsed = parseArtistAndTitle(item);
  const finalArtist = overrideArtist || parsed.artist;
  const candidateTrack = {
    artist: finalArtist,
    title: parsed.title,
    duration: durSec
  };
  if (isGenericStockTrack(candidateTrack)) return null;
  const idStr = String(item.id);
  const rawArt = item.artwork_url || item.user?.avatar_url || "";
  const coverUrl = rawArt ? rawArt.replace("-large", "-t500x500") : "";
  scTrackMetaCache.set(idStr, {
    item,
    artist: finalArtist,
    title: parsed.title,
    durSec,
    fetchedAt: Date.now()
  });
  return {
    id: `sc-${idStr}`,
    title: parsed.title,
    artist: finalArtist,
    duration: durSec,
    coverUrl,
    audioUrl: `/api/soundcloud/stream/${idStr}`,
    source: "soundcloud",
    resolvedSource: "soundcloud",
    soundcloudId: idStr,
    palette: extractPaletteFromTrack(parsed.title, finalArtist)
  };
}
async function searchSoundCloudTracks(query, limit = 12) {
  const searchRes = await searchSoundCloudRaw(query, 25);
  if (!searchRes) return [];
  const diag = getYtDlpDiagnostics();
  const hasHlsTool = diag.ffmpegInstalled || diag.ytdlpInstalled;
  const tracks = [];
  for (const item of searchRes.items) {
    if (!item.title || hasNonStudioStopWords(item.title, query)) continue;
    const normalized = normalizeRawSoundCloudItem(item, hasHlsTool);
    if (!normalized) continue;
    tracks.push(normalized);
    if (tracks.length >= limit) break;
  }
  return tracks;
}
function itemMatchesArtistText(item, cleanArtist) {
  const artistLower = cleanArtist.toLowerCase();
  const artistLat = transliterateToLatin(artistLower);
  const uploader = (item.user?.username || item.user?.full_name || "").toLowerCase();
  const titleLower = (item.title || "").toLowerCase();
  const parsed = parseArtistAndTitle(item);
  const parsedArtistLower = parsed.artist.toLowerCase();
  const normTarget = extractPrimaryArtist(cleanArtist);
  return titleLower.includes(artistLower) || transliterateToLatin(titleLower).includes(artistLat) || parsedArtistLower.includes(artistLower) || transliterateToLatin(parsedArtistLower).includes(artistLat) || uploader.includes(artistLower) || transliterateToLatin(uploader).includes(artistLat) || normTarget.length >= 2 && extractPrimaryArtist(parsed.artist) === normTarget;
}
async function searchSoundCloudTracksByArtist(artistName, limit = 12) {
  const cleanArtist = cleanSoundCloudArtist(artistName);
  if (!cleanArtist) return [];
  const artistLower = cleanArtist.toLowerCase();
  const artistLat = transliterateToLatin(artistLower);
  const queries = Array.from(
    new Set([cleanArtist, artistLat !== artistLower ? artistLat : ""].filter(Boolean))
  );
  const diag = getYtDlpDiagnostics();
  const hasHlsTool = diag.ffmpegInstalled || diag.ytdlpInstalled;
  const tracks = [];
  const seenIds = /* @__PURE__ */ new Set();
  for (const query of queries) {
    const searchRes = await searchSoundCloudRaw(query, 25);
    if (!searchRes) continue;
    for (const item of searchRes.items) {
      if (!item.id || !item.title || item.streamable === false) continue;
      if (item.policy === "SNIP" || item.policy === "BLOCK") continue;
      const idStr = String(item.id);
      if (seenIds.has(idStr)) continue;
      const durSec = Math.round((item.duration || 0) / 1e3);
      if (durSec <= 50 || durSec > 720) continue;
      if (hasNonStudioStopWords(item.title, cleanArtist)) continue;
      if (!itemMatchesArtistText(item, cleanArtist)) continue;
      const parsed = parseArtistAndTitle(item);
      const parsedArtistLower = parsed.artist.toLowerCase();
      const normalizedArtist = parsedArtistLower.includes(artistLower) || transliterateToLatin(parsedArtistLower).includes(artistLat) ? parsed.artist : cleanArtist;
      const normalized = normalizeRawSoundCloudItem(item, hasHlsTool, normalizedArtist);
      if (!normalized) continue;
      seenIds.add(idStr);
      tracks.push(normalized);
      if (tracks.length >= limit) return tracks;
    }
  }
  return tracks;
}
async function getSoundCloudRelatedTracks(artist, title = "", limit = 20) {
  const cleanArtist = cleanSoundCloudArtist(artist);
  const cleanTitle = title ? cleanSoundCloudTitle(title) : "";
  if (!cleanArtist) return [];
  const query = cleanTitle ? `${cleanArtist} ${cleanTitle}` : cleanArtist;
  const seedSearch = await searchSoundCloudRaw(query, 25);
  if (!seedSearch || seedSearch.items.length === 0) return [];
  let bestSeedItem = null;
  let bestSeedScore = 0;
  for (const item of seedSearch.items) {
    if (!item.id || !item.title || item.streamable === false) continue;
    if (item.policy === "SNIP" || item.policy === "BLOCK") continue;
    const durSec = Math.round((item.duration || 0) / 1e3);
    if (durSec <= 50 || durSec > 720) continue;
    if (hasNonStudioStopWords(item.title, `${cleanArtist} ${cleanTitle}`)) continue;
    if (!itemMatchesArtistText(item, cleanArtist)) continue;
    if (cleanTitle) {
      const score = scoreSoundCloudCandidate({
        targetArtist: cleanArtist,
        targetTitle: cleanTitle,
        candidateTitle: item.title,
        candidateUploader: item.user?.username || item.user?.full_name || "",
        candidateDurationSec: durSec
      });
      if (score >= 60 && score > bestSeedScore) {
        bestSeedScore = score;
        bestSeedItem = item;
      }
    } else {
      bestSeedItem = item;
      bestSeedScore = 80;
      break;
    }
  }
  if (!bestSeedItem && cleanTitle) {
    const artistOnlySearch = await searchSoundCloudRaw(cleanArtist, 25);
    for (const item of artistOnlySearch?.items || []) {
      if (!item.id || !item.title || item.streamable === false) continue;
      if (item.policy === "SNIP" || item.policy === "BLOCK") continue;
      const durSec = Math.round((item.duration || 0) / 1e3);
      if (durSec <= 50 || durSec > 720) continue;
      if (hasNonStudioStopWords(item.title, cleanArtist)) continue;
      if (!itemMatchesArtistText(item, cleanArtist)) continue;
      bestSeedItem = item;
      break;
    }
  }
  if (!bestSeedItem?.id) return [];
  const relRes = await fetchSoundCloudRelatedRaw(String(bestSeedItem.id), Math.min(25, limit + 6));
  if (!relRes || relRes.items.length === 0) return [];
  const diag = getYtDlpDiagnostics();
  const hasHlsTool = diag.ffmpegInstalled || diag.ytdlpInstalled;
  const out = [];
  const seenIds = /* @__PURE__ */ new Set();
  for (const item of relRes.items) {
    if (!item.id || !item.title) continue;
    const idStr = String(item.id);
    if (seenIds.has(idStr) || idStr === String(bestSeedItem.id)) continue;
    if (hasNonStudioStopWords(item.title, "")) continue;
    const normalized = normalizeRawSoundCloudItem(item, hasHlsTool);
    if (!normalized) continue;
    seenIds.add(idStr);
    out.push(normalized);
    if (out.length >= limit) break;
  }
  return out;
}
async function resolveSoundCloudTrackStreamById(id) {
  if (!/^\d{1,20}$/.test(id)) return null;
  const cachedStream = scResolvedStreamCache.get(id);
  if (cachedStream && Date.now() - cachedStream.fetchedAt < 25 * 60 * 1e3) {
    return cachedStream.resolved;
  }
  let clientId = await fetchSoundCloudClientId(false);
  if (!clientId) return null;
  let meta = scTrackMetaCache.get(id);
  if (!meta || Date.now() - meta.fetchedAt > TRACK_META_TTL_MS) {
    const fetchTrackInfo = async (cid) => {
      const res = await fetch(
        `https://api-v2.soundcloud.com/tracks/${encodeURIComponent(id)}?client_id=${encodeURIComponent(cid)}`,
        {
          headers: { "User-Agent": BROWSER_UA, Accept: "application/json" },
          signal: AbortSignal.timeout(5e3)
        }
      );
      if (!res.ok) return { status: res.status, item: null };
      const item = await res.json();
      return { status: res.status, item };
    };
    let infoRes = await fetchTrackInfo(clientId).catch(() => ({ status: 0, item: null }));
    if (infoRes.status === 401 || infoRes.status === 403) {
      cachedClientId = null;
      clientId = await fetchSoundCloudClientId(true);
      if (!clientId) return null;
      infoRes = await fetchTrackInfo(clientId).catch(() => ({ status: 0, item: null }));
    }
    if (!infoRes.item || !infoRes.item.id || infoRes.item.streamable === false) {
      return null;
    }
    const durSec = Math.round((infoRes.item.duration || 0) / 1e3);
    if (durSec <= 45) return null;
    const parsed = parseArtistAndTitle(infoRes.item);
    meta = {
      item: infoRes.item,
      artist: parsed.artist,
      title: parsed.title,
      durSec,
      fetchedAt: Date.now()
    };
    scTrackMetaCache.set(id, meta);
  }
  const existingDisk = getCachedAudioEntry(meta.artist, meta.title);
  if (existingDisk) {
    const resolved2 = { kind: "cache", trackKey: existingDisk.key };
    scResolvedStreamCache.set(id, { resolved: resolved2, fetchedAt: Date.now() });
    return resolved2;
  }
  const resolved = await resolveStreamFromRawItem({
    item: meta.item,
    artist: meta.artist,
    title: meta.title,
    durSec: meta.durSec,
    clientId
  });
  if (resolved) {
    scResolvedStreamCache.set(id, { resolved, fetchedAt: Date.now() });
  }
  return resolved;
}
async function findBestSoundCloudMatch(artist, title, expectedDurationSec = 0) {
  const existingCached = getCachedAudioEntry(artist, title);
  if (existingCached) {
    return {
      soundcloudId: existingCached.key,
      title: existingCached.title,
      artist: existingCached.artist,
      duration: existingCached.durationSec,
      audioUrl: `/api/audio/stream/${existingCached.key}`,
      cacheTrackKey: existingCached.key
    };
  }
  const mainArtist = cleanSoundCloudArtist(artist) || artist;
  const cleanTitle = cleanSoundCloudTitle(title) || title;
  const spaceQuery = `${mainArtist} ${cleanTitle}`.replace(/\s+/g, " ").trim();
  const reversedQuery = `${cleanTitle} ${mainArtist}`.replace(/\s+/g, " ").trim();
  const translitQuery = `${transliterateToLatin(mainArtist)} ${transliterateToLatin(cleanTitle)}`.replace(/\s+/g, " ").trim();
  if (!spaceQuery) return null;
  const queries = Array.from(new Set([spaceQuery, reversedQuery, translitQuery].filter(Boolean)));
  const diag = getYtDlpDiagnostics();
  for (const query of queries) {
    const searchResult = await searchSoundCloudRaw(query, 25);
    if (!searchResult || searchResult.items.length === 0) continue;
    const scored = [];
    for (const item of searchResult.items) {
      if (!item.id || !item.title || item.streamable === false) continue;
      if (item.policy === "SNIP" || item.policy === "BLOCK") continue;
      const durSec = Math.round((item.duration || 0) / 1e3);
      if (durSec <= 45) continue;
      const { progressive, hlsOptions } = extractTranscodings(item);
      if (!progressive && !(hlsOptions.length > 0 && (diag.ffmpegInstalled || diag.ytdlpInstalled))) {
        continue;
      }
      const candUploader = item.user?.username || item.user?.full_name || "";
      const score = scoreSoundCloudCandidate({
        targetArtist: artist,
        targetTitle: title,
        expectedDurationSec,
        candidateTitle: item.title,
        candidateUploader: candUploader,
        candidateDurationSec: durSec
      });
      if (score >= 55) {
        scored.push({ item, score, durSec });
      }
    }
    if (scored.length === 0) continue;
    scored.sort((a, b) => b.score - a.score);
    for (const candidate of scored.slice(0, 3)) {
      const rawArt = candidate.item.artwork_url || candidate.item.user?.avatar_url || "";
      const coverUrl = rawArt ? rawArt.replace("-large", "-t500x500") : void 0;
      const candArtist = candidate.item.user?.username || artist;
      const resolved = await resolveStreamFromRawItem({
        item: candidate.item,
        artist,
        title,
        durSec: candidate.durSec,
        clientId: searchResult.clientId
      });
      if (resolved?.kind === "proxy") {
        return {
          soundcloudId: String(candidate.item.id),
          title: candidate.item.title || title,
          artist: candArtist,
          duration: candidate.durSec,
          coverUrl,
          audioUrl: `/api/audio-proxy?url=${encodeURIComponent(resolved.url)}`
        };
      }
      if (resolved?.kind === "cache") {
        return {
          soundcloudId: String(candidate.item.id),
          title: candidate.item.title || title,
          artist: candArtist,
          duration: candidate.durSec,
          coverUrl,
          audioUrl: `/api/audio/stream/${resolved.trackKey}`,
          cacheTrackKey: resolved.trackKey
        };
      }
    }
  }
  return null;
}

// src/server/jiosaavnService.ts
init_coverArt();

// src/utils/desEcb.ts
var IP = [
  58,
  50,
  42,
  34,
  26,
  18,
  10,
  2,
  60,
  52,
  44,
  36,
  28,
  20,
  12,
  4,
  62,
  54,
  46,
  38,
  30,
  22,
  14,
  6,
  64,
  56,
  48,
  40,
  32,
  24,
  16,
  8,
  57,
  49,
  41,
  33,
  25,
  17,
  9,
  1,
  59,
  51,
  43,
  35,
  27,
  19,
  11,
  3,
  61,
  53,
  45,
  37,
  29,
  21,
  13,
  5,
  63,
  55,
  47,
  39,
  31,
  23,
  15,
  7
];
var FP = [
  40,
  8,
  48,
  16,
  56,
  24,
  64,
  32,
  39,
  7,
  47,
  15,
  55,
  23,
  63,
  31,
  38,
  6,
  46,
  14,
  54,
  22,
  62,
  30,
  37,
  5,
  45,
  13,
  53,
  21,
  61,
  29,
  36,
  4,
  44,
  12,
  52,
  20,
  60,
  28,
  35,
  3,
  43,
  11,
  51,
  19,
  59,
  27,
  34,
  2,
  42,
  10,
  50,
  18,
  58,
  26,
  33,
  1,
  41,
  9,
  49,
  17,
  57,
  25
];
var E = [
  32,
  1,
  2,
  3,
  4,
  5,
  4,
  5,
  6,
  7,
  8,
  9,
  8,
  9,
  10,
  11,
  12,
  13,
  12,
  13,
  14,
  15,
  16,
  17,
  16,
  17,
  18,
  19,
  20,
  21,
  20,
  21,
  22,
  23,
  24,
  25,
  24,
  25,
  26,
  27,
  28,
  29,
  28,
  29,
  30,
  31,
  32,
  1
];
var P = [
  16,
  7,
  20,
  21,
  29,
  12,
  28,
  17,
  1,
  15,
  23,
  26,
  5,
  18,
  31,
  10,
  2,
  8,
  24,
  14,
  32,
  27,
  3,
  9,
  19,
  13,
  30,
  6,
  22,
  11,
  4,
  25
];
var PC1 = [
  57,
  49,
  41,
  33,
  25,
  17,
  9,
  1,
  58,
  50,
  42,
  34,
  26,
  18,
  10,
  2,
  59,
  51,
  43,
  35,
  27,
  19,
  11,
  3,
  60,
  52,
  44,
  36,
  63,
  55,
  47,
  39,
  31,
  23,
  15,
  7,
  62,
  54,
  46,
  38,
  30,
  22,
  14,
  6,
  61,
  53,
  45,
  37,
  29,
  21,
  13,
  5,
  28,
  20,
  12,
  4
];
var PC2 = [
  14,
  17,
  11,
  24,
  1,
  5,
  3,
  28,
  15,
  6,
  21,
  10,
  23,
  19,
  12,
  4,
  26,
  8,
  16,
  7,
  27,
  20,
  13,
  2,
  41,
  52,
  31,
  37,
  47,
  55,
  30,
  40,
  51,
  45,
  33,
  48,
  44,
  49,
  39,
  56,
  34,
  53,
  46,
  42,
  50,
  36,
  29,
  32
];
var SHIFTS = [1, 1, 2, 2, 2, 2, 2, 2, 1, 2, 2, 2, 2, 2, 2, 1];
var SBOX = [
  [
    14,
    4,
    13,
    1,
    2,
    15,
    11,
    8,
    3,
    10,
    6,
    12,
    5,
    9,
    0,
    7,
    0,
    15,
    7,
    4,
    14,
    2,
    13,
    1,
    10,
    6,
    12,
    11,
    9,
    5,
    3,
    8,
    4,
    1,
    14,
    8,
    13,
    6,
    2,
    11,
    15,
    12,
    9,
    7,
    3,
    10,
    5,
    0,
    15,
    12,
    8,
    2,
    4,
    9,
    1,
    7,
    5,
    11,
    3,
    14,
    10,
    0,
    6,
    13
  ],
  [
    15,
    1,
    8,
    14,
    6,
    11,
    3,
    4,
    9,
    7,
    2,
    13,
    12,
    0,
    5,
    10,
    3,
    13,
    4,
    7,
    15,
    2,
    8,
    14,
    12,
    0,
    1,
    10,
    6,
    9,
    11,
    5,
    0,
    14,
    7,
    11,
    10,
    4,
    13,
    1,
    5,
    8,
    12,
    6,
    9,
    3,
    2,
    15,
    13,
    8,
    10,
    1,
    3,
    15,
    4,
    2,
    11,
    6,
    7,
    12,
    0,
    5,
    14,
    9
  ],
  [
    10,
    0,
    9,
    14,
    6,
    3,
    15,
    5,
    1,
    13,
    12,
    7,
    11,
    4,
    2,
    8,
    13,
    7,
    0,
    9,
    3,
    4,
    6,
    10,
    2,
    8,
    5,
    14,
    12,
    11,
    15,
    1,
    13,
    6,
    4,
    9,
    8,
    15,
    3,
    0,
    11,
    1,
    2,
    12,
    5,
    10,
    14,
    7,
    1,
    10,
    13,
    0,
    6,
    9,
    8,
    7,
    4,
    15,
    14,
    3,
    11,
    5,
    2,
    12
  ],
  [
    7,
    13,
    14,
    3,
    0,
    6,
    9,
    10,
    1,
    2,
    8,
    5,
    11,
    12,
    4,
    15,
    13,
    8,
    11,
    5,
    6,
    15,
    0,
    3,
    4,
    7,
    2,
    12,
    1,
    10,
    14,
    9,
    10,
    6,
    9,
    0,
    12,
    11,
    7,
    13,
    15,
    1,
    3,
    14,
    5,
    2,
    8,
    4,
    3,
    15,
    0,
    6,
    10,
    1,
    13,
    8,
    9,
    4,
    5,
    11,
    12,
    7,
    2,
    14
  ],
  [
    2,
    12,
    4,
    1,
    7,
    10,
    11,
    6,
    8,
    5,
    3,
    15,
    13,
    0,
    14,
    9,
    14,
    11,
    2,
    12,
    4,
    7,
    13,
    1,
    5,
    0,
    15,
    10,
    3,
    9,
    8,
    6,
    4,
    2,
    1,
    11,
    10,
    13,
    7,
    8,
    15,
    9,
    12,
    5,
    6,
    3,
    0,
    14,
    11,
    8,
    12,
    7,
    1,
    14,
    2,
    13,
    6,
    15,
    0,
    9,
    10,
    4,
    5,
    3
  ],
  [
    12,
    1,
    10,
    15,
    9,
    2,
    6,
    8,
    0,
    13,
    3,
    4,
    14,
    7,
    5,
    11,
    10,
    15,
    4,
    2,
    7,
    12,
    9,
    5,
    6,
    1,
    13,
    14,
    0,
    11,
    3,
    8,
    9,
    14,
    15,
    5,
    2,
    8,
    12,
    3,
    7,
    0,
    4,
    10,
    1,
    13,
    11,
    6,
    4,
    3,
    2,
    12,
    9,
    5,
    15,
    10,
    11,
    14,
    1,
    7,
    6,
    0,
    8,
    13
  ],
  [
    4,
    11,
    2,
    14,
    15,
    0,
    8,
    13,
    3,
    12,
    9,
    7,
    5,
    10,
    6,
    1,
    13,
    0,
    11,
    7,
    4,
    9,
    1,
    10,
    14,
    3,
    5,
    12,
    2,
    15,
    8,
    6,
    1,
    4,
    11,
    13,
    12,
    3,
    7,
    14,
    10,
    15,
    6,
    8,
    0,
    5,
    9,
    2,
    6,
    11,
    13,
    8,
    1,
    4,
    10,
    7,
    9,
    5,
    0,
    15,
    14,
    2,
    3,
    12
  ],
  [
    13,
    2,
    8,
    4,
    6,
    15,
    11,
    1,
    10,
    9,
    3,
    14,
    5,
    0,
    12,
    7,
    1,
    15,
    13,
    8,
    10,
    3,
    7,
    4,
    12,
    5,
    6,
    11,
    0,
    14,
    9,
    2,
    7,
    11,
    4,
    1,
    9,
    12,
    14,
    2,
    0,
    6,
    10,
    13,
    15,
    3,
    5,
    8,
    2,
    1,
    14,
    7,
    4,
    10,
    8,
    13,
    15,
    12,
    9,
    0,
    3,
    5,
    6,
    11
  ]
];
function bytesToBits(bytes) {
  const bits = new Uint8Array(bytes.length * 8);
  for (let i = 0; i < bytes.length; i += 1) {
    const b = bytes[i];
    for (let j = 0; j < 8; j += 1) {
      bits[i * 8 + j] = b >>> 7 - j & 1;
    }
  }
  return bits;
}
function bitsToBytes(bits) {
  const bytes = new Uint8Array(bits.length / 8);
  for (let i = 0; i < bytes.length; i += 1) {
    let val = 0;
    for (let j = 0; j < 8; j += 1) {
      val = val << 1 | bits[i * 8 + j];
    }
    bytes[i] = val;
  }
  return bytes;
}
function permute(bits, table) {
  const out = new Uint8Array(table.length);
  for (let i = 0; i < table.length; i += 1) {
    out[i] = bits[table[i] - 1];
  }
  return out;
}
function leftRotate28(half, shifts) {
  const out = new Uint8Array(28);
  for (let i = 0; i < 28; i += 1) {
    out[i] = half[(i + shifts) % 28];
  }
  return out;
}
function generateRoundKeys(keyBytes) {
  const keyBits = bytesToBits(keyBytes);
  const permuted = permute(keyBits, PC1);
  let left = permuted.slice(0, 28);
  let right = permuted.slice(28, 56);
  const keys = [];
  for (let round = 0; round < 16; round += 1) {
    left = leftRotate28(left, SHIFTS[round]);
    right = leftRotate28(right, SHIFTS[round]);
    const combined = new Uint8Array(56);
    combined.set(left, 0);
    combined.set(right, 28);
    keys.push(permute(combined, PC2));
  }
  return keys;
}
function feistel(right, roundKey) {
  const expanded = permute(right, E);
  const sOut = new Uint8Array(32);
  for (let boxIdx = 0; boxIdx < 8; boxIdx += 1) {
    const offset = boxIdx * 6;
    const b0 = expanded[offset] ^ roundKey[offset];
    const b1 = expanded[offset + 1] ^ roundKey[offset + 1];
    const b2 = expanded[offset + 2] ^ roundKey[offset + 2];
    const b3 = expanded[offset + 3] ^ roundKey[offset + 3];
    const b4 = expanded[offset + 4] ^ roundKey[offset + 4];
    const b5 = expanded[offset + 5] ^ roundKey[offset + 5];
    const row = b0 << 1 | b5;
    const col = b1 << 3 | b2 << 2 | b3 << 1 | b4;
    const val = SBOX[boxIdx][row * 16 + col];
    const outOffset = boxIdx * 4;
    sOut[outOffset] = val >>> 3 & 1;
    sOut[outOffset + 1] = val >>> 2 & 1;
    sOut[outOffset + 2] = val >>> 1 & 1;
    sOut[outOffset + 3] = val & 1;
  }
  return permute(sOut, P);
}
function processDesBlock(block8, roundKeys) {
  const permuted = permute(bytesToBits(block8), IP);
  let left = permuted.slice(0, 32);
  let right = permuted.slice(32, 64);
  for (let i = 0; i < 16; i += 1) {
    const fVal = feistel(right, roundKeys[i]);
    const nextRight = new Uint8Array(32);
    for (let j = 0; j < 32; j += 1) {
      nextRight[j] = left[j] ^ fVal[j];
    }
    left = right;
    right = nextRight;
  }
  const preFinal = new Uint8Array(64);
  preFinal.set(right, 0);
  preFinal.set(left, 32);
  return bitsToBytes(permute(preFinal, FP));
}
function decryptDesEcbBase64(base64Ciphertext, key = "38346591") {
  const cleanB64 = base64Ciphertext.trim();
  if (!cleanB64) return "";
  const keyBytes = new TextEncoder().encode(key);
  if (keyBytes.length !== 8) {
    throw new Error("DES key must be exactly 8 bytes");
  }
  const cipherBytes = Uint8Array.from(Buffer.from(cleanB64, "base64"));
  if (cipherBytes.length === 0 || cipherBytes.length % 8 !== 0) {
    return "";
  }
  const reverseRoundKeys = generateRoundKeys(keyBytes).reverse();
  const out = new Uint8Array(cipherBytes.length);
  for (let offset = 0; offset < cipherBytes.length; offset += 8) {
    out.set(processDesBlock(cipherBytes.subarray(offset, offset + 8), reverseRoundKeys), offset);
  }
  const padLen = out[out.length - 1];
  if (padLen >= 1 && padLen <= 8) {
    let validPad = true;
    for (let i = out.length - padLen; i < out.length; i += 1) {
      if (out[i] !== padLen) {
        validPad = false;
        break;
      }
    }
    if (validPad) {
      return new TextDecoder("utf-8", { fatal: false }).decode(out.subarray(0, out.length - padLen));
    }
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(out);
}

// src/server/jiosaavnService.ts
init_playbackMath();
init_innertubeService();
var DES_KEY = "38346591";
var USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
function decodeHtmlEntities(input) {
  return input.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#039;/g, "'").replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").trim();
}
function isSafeSaavnUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
    const host = parsed.hostname.toLowerCase();
    if (host === "localhost" || host.startsWith("127.") || host.startsWith("10.") || host.startsWith("192.168.") || host.startsWith("169.254.") || host === "metadata.google.internal") {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}
function extractSongArtists(raw) {
  const primaryList = raw.more_info?.artistMap?.primary_artists;
  if (Array.isArray(primaryList) && primaryList.length > 0) {
    const names = primaryList.map((a) => decodeHtmlEntities(a.name || "")).filter(Boolean);
    if (names.length > 0) return names.join(", ");
  }
  if (raw.more_info?.primary_artists) {
    return decodeHtmlEntities(raw.more_info.primary_artists);
  }
  if (raw.more_info?.singers) {
    return decodeHtmlEntities(raw.more_info.singers);
  }
  if (raw.more_info?.music) {
    return decodeHtmlEntities(raw.more_info.music);
  }
  if (raw.subtitle) {
    return decodeHtmlEntities(raw.subtitle.split(" - ")[0] || raw.subtitle);
  }
  return "JioSaavn Artist";
}
function buildQualityCandidates(decryptedUrl, has320Flag) {
  const clean = decryptedUrl.trim();
  if (!clean || !isSafeSaavnUrl(clean)) return [];
  const urls = [];
  if (clean.includes("_96.mp4")) {
    if (has320Flag) {
      urls.push(clean.replace("_96.mp4", "_320.mp4"));
    }
    urls.push(clean.replace("_96.mp4", "_160.mp4"));
    if (!has320Flag) {
      urls.push(clean.replace("_96.mp4", "_320.mp4"));
    }
    urls.push(clean);
  } else if (clean.includes("_160.mp4")) {
    if (has320Flag) urls.push(clean.replace("_160.mp4", "_320.mp4"));
    urls.push(clean);
  } else {
    urls.push(clean);
  }
  return Array.from(new Set(urls)).filter(isSafeSaavnUrl);
}
async function fetchJioSaavnSearchResults(query, limit = 10) {
  const cleanQuery = query.replace(/\s+/g, " ").trim();
  if (!cleanQuery) return [];
  const url = `https://www.jiosaavn.com/api.php?__call=search.getResults&q=${encodeURIComponent(
    cleanQuery
  )}&n=${Math.min(20, Math.max(1, limit))}&p=1&_format=json&_marker=0&ctx=web6dot0&api_version=4`;
  try {
    const res = await fetch(url, {
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "application/json"
      },
      signal: AbortSignal.timeout(4500)
    });
    if (!res.ok) return [];
    const json = await res.json();
    if (Array.isArray(json.results) && json.results.length > 0) {
      return json.results;
    }
    const autoUrl = `https://www.jiosaavn.com/api.php?__call=autocomplete.get&query=${encodeURIComponent(
      cleanQuery
    )}&_format=json&_marker=0&ctx=web6dot0&api_version=4`;
    const autoRes = await fetch(autoUrl, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
      signal: AbortSignal.timeout(3500)
    });
    if (!autoRes.ok) return [];
    const autoJson = await autoRes.json();
    const ids = (autoJson.songs?.data || []).map((s) => s.id).filter((id) => Boolean(id)).slice(0, limit);
    if (ids.length === 0) return [];
    const detailsUrl = `https://www.jiosaavn.com/api.php?__call=song.getDetails&pids=${encodeURIComponent(
      ids.join(",")
    )}&_format=json&_marker=0&ctx=web6dot0&api_version=4`;
    const detRes = await fetch(detailsUrl, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
      signal: AbortSignal.timeout(3500)
    });
    if (!detRes.ok) return [];
    const detJson = await detRes.json();
    return Array.isArray(detJson.songs) ? detJson.songs : [];
  } catch {
    return [];
  }
}
async function searchJioSaavnTracks(query, limit = 8) {
  const rawList = await fetchJioSaavnSearchResults(query, limit * 2);
  const tracks = [];
  for (const raw of rawList) {
    const id = String(raw.id || "").trim();
    const rawTitle = decodeHtmlEntities(raw.title || raw.song || "");
    const encrypted = raw.more_info?.encrypted_media_url || raw.encrypted_media_url || "";
    const durSec = Number(raw.more_info?.duration || raw.duration || 0);
    if (!id || !rawTitle || !encrypted || !Number.isFinite(durSec) || durSec <= 45) continue;
    const decrypted = decryptDesEcbBase64(encrypted, DES_KEY);
    const has320 = raw.more_info?.["320kbps"] === "true" || raw.more_info?.["320kbps"] === true || raw["320kbps"] === "true" || raw["320kbps"] === true;
    const candidates = buildQualityCandidates(decrypted, has320);
    if (candidates.length === 0) continue;
    const artist = extractSongArtists(raw);
    const coverUrl = raw.image ? raw.image.replace("150x150", "500x500").replace("50x50", "500x500") : "";
    tracks.push({
      id: `js-${id}`,
      title: rawTitle,
      artist,
      album: raw.more_info?.album ? decodeHtmlEntities(raw.more_info.album) : void 0,
      duration: Math.round(durSec),
      coverUrl,
      audioUrl: `/api/audio-proxy?url=${encodeURIComponent(candidates[0])}`,
      source: "jiosaavn",
      resolvedSource: "jiosaavn",
      jiosaavnId: id,
      palette: extractPaletteFromTrack(rawTitle, artist)
    });
    if (tracks.length >= limit) break;
  }
  return tracks;
}
async function searchJioSaavnTracksByArtist(artistName, limit = 6) {
  const cleanArtist = cleanSoundCloudArtist(artistName);
  const targetKey = extractPrimaryArtist(cleanArtist);
  if (!cleanArtist || !targetKey) return [];
  const candidates = await searchJioSaavnTracks(cleanArtist, Math.min(16, limit * 3));
  return candidates.filter((t) => {
    const candKey = extractPrimaryArtist(t.artist);
    if (candKey === targetKey) return true;
    return t.artist.toLowerCase().includes(cleanArtist.toLowerCase());
  }).slice(0, limit);
}
async function findBestJioSaavnMatch(artist, title, expectedDurationSec = 0) {
  const query = `${artist} ${title}`.replace(/\s+/g, " ").trim();
  if (!query) return null;
  const rawList = await fetchJioSaavnSearchResults(query, 10);
  if (rawList.length === 0) return null;
  const scored = [];
  for (const raw of rawList) {
    const id = String(raw.id || "").trim();
    const candTitle = decodeHtmlEntities(raw.title || raw.song || "");
    const encrypted = raw.more_info?.encrypted_media_url || raw.encrypted_media_url || "";
    const durSec = Number(raw.more_info?.duration || raw.duration || 0);
    if (!id || !candTitle || !encrypted || !Number.isFinite(durSec) || durSec <= 45) continue;
    const candLower = candTitle.toLowerCase();
    const targetLower = `${artist} ${title}`.toLowerCase();
    if ((candLower.includes("karaoke") || candLower.includes("instrumental") || candLower.includes("tribute") || candLower.includes("lofi")) && !targetLower.includes("karaoke") && !targetLower.includes("instrumental") && !targetLower.includes("lofi")) {
      continue;
    }
    const decrypted = decryptDesEcbBase64(encrypted, DES_KEY);
    const has320 = raw.more_info?.["320kbps"] === "true" || raw.more_info?.["320kbps"] === true || raw["320kbps"] === "true" || raw["320kbps"] === true;
    const candidates = buildQualityCandidates(decrypted, has320);
    if (candidates.length === 0) continue;
    const candArtist = extractSongArtists(raw);
    let score = scoreTrackMatch(artist, title, candArtist, candTitle, durSec);
    if (expectedDurationSec > 45 && Math.abs(durSec - expectedDurationSec) > 45) {
      score -= 25;
    }
    if (score >= 64) {
      scored.push({ raw, title: candTitle, artist: candArtist, durSec: Math.round(durSec), candidates, score });
    }
  }
  scored.sort((a, b) => b.score - a.score);
  for (const best of scored.slice(0, 2)) {
    for (const candidateUrl of best.candidates) {
      const check = await verifyAudioChunkReachable(candidateUrl, { userAgent: USER_AGENT });
      if (check.ok) {
        const coverUrl = best.raw.image ? best.raw.image.replace("150x150", "500x500").replace("50x50", "500x500") : void 0;
        return {
          jiosaavnId: String(best.raw.id),
          title: best.title,
          artist: best.artist,
          album: best.raw.more_info?.album ? decodeHtmlEntities(best.raw.more_info.album) : void 0,
          duration: best.durSec,
          coverUrl,
          audioUrl: `/api/audio-proxy?url=${encodeURIComponent(candidateUrl)}`
        };
      }
    }
  }
  return null;
}

// src/server/playbackSources.ts
init_playbackMath();
var DATA_DIR3 = process.env.APP_DATA_DIR || path4.resolve(process.cwd(), ".data");
var CONFIG_FILE = path4.join(DATA_DIR3, "sources-config.json");
var YT_CACHE_FILE = path4.join(DATA_DIR3, "youtube-cache.json");
var AUDIO_EXTENSIONS = {
  ".mp3": "audio/mpeg",
  ".flac": "audio/flac",
  ".m4a": "audio/mp4",
  ".aac": "audio/aac",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".opus": "audio/opus"
};
var FORBIDDEN_ROOTS = [
  "/etc",
  "/proc",
  "/sys",
  "/dev",
  "/bin",
  "/sbin",
  "/usr",
  "/boot",
  "/root"
];
var configState = {
  localMusicDir: "",
  navidromeUrl: "",
  navidromeUser: "",
  navidromePassword: "",
  youtubeApiKey: "",
  audioCacheMaxMb: 1536,
  poTokenUrl: ""
};
var ytCache = {};
var localLibraryById = /* @__PURE__ */ new Map();
var localLibraryTracks = [];
var cachedAudiusHost = null;
async function ensureDataDir() {
  await fsp3.mkdir(DATA_DIR3, { recursive: true });
}
async function initPlaybackSources() {
  try {
    await ensureDataDir();
    if (fs4.existsSync(CONFIG_FILE)) {
      const raw = await fsp3.readFile(CONFIG_FILE, "utf8");
      const parsed = JSON.parse(raw);
      configState = {
        localMusicDir: String(parsed.localMusicDir || ""),
        navidromeUrl: String(parsed.navidromeUrl || ""),
        navidromeUser: String(parsed.navidromeUser || ""),
        navidromePassword: String(parsed.navidromePassword || ""),
        youtubeApiKey: String(parsed.youtubeApiKey || ""),
        audioCacheMaxMb: typeof parsed.audioCacheMaxMb === "number" && parsed.audioCacheMaxMb >= 256 ? parsed.audioCacheMaxMb : 1536,
        poTokenUrl: String(parsed.poTokenUrl || "")
      };
    }
    if (configState.poTokenUrl) {
      setPoTokenProviderUrl(configState.poTokenUrl);
    }
    await initYtDlpAndCache(configState.audioCacheMaxMb);
    void getInnertube().catch(() => void 0);
    if (fs4.existsSync(YT_CACHE_FILE)) {
      const rawYt = await fsp3.readFile(YT_CACHE_FILE, "utf8");
      ytCache = JSON.parse(rawYt);
    }
    if (configState.localMusicDir) {
      await scanLocalMusicDirectory(configState.localMusicDir).catch(() => void 0);
    }
  } catch {
  }
}
async function persistConfig() {
  await ensureDataDir();
  await fsp3.writeFile(CONFIG_FILE, JSON.stringify(configState, null, 2), "utf8");
}
async function persistYtCache() {
  await ensureDataDir();
  await fsp3.writeFile(YT_CACHE_FILE, JSON.stringify(ytCache, null, 2), "utf8");
}
function getEffectiveYoutubeApiKey() {
  const envKey = (process.env.YOUTUBE_API_KEY || "").trim();
  if (envKey) return { key: envKey, source: "env" };
  const uiKey = configState.youtubeApiKey.trim();
  if (uiKey) return { key: uiKey, source: "ui" };
  return { key: "", source: "none" };
}
function getSourcesStatus() {
  const yt = getEffectiveYoutubeApiKey();
  const cacheStats = getAudioCacheStats();
  return {
    localMusicDir: configState.localMusicDir,
    localIndexedCount: localLibraryTracks.length,
    navidromeUrl: configState.navidromeUrl,
    navidromeUser: configState.navidromeUser,
    navidromeHasPassword: Boolean(configState.navidromePassword),
    youtubeConfigured: Boolean(yt.key),
    youtubeKeySource: yt.source,
    youtubeCacheCount: Object.keys(ytCache).length,
    ytdlpInstalled: cacheStats.diagnostics.ytdlpInstalled,
    ytdlpVersion: cacheStats.diagnostics.ytdlpVersion,
    ffmpegInstalled: cacheStats.diagnostics.ffmpegInstalled,
    ffmpegVersion: cacheStats.diagnostics.ffmpegVersion,
    jsRuntime: cacheStats.diagnostics.jsRuntime,
    jsRuntimeVersion: cacheStats.diagnostics.jsRuntimeVersion,
    audioCacheCount: cacheStats.count,
    audioCacheBytes: cacheStats.bytes,
    audioCacheMaxMb: cacheStats.maxMb,
    installHint: YTDLP_INSTALL_HINT,
    innertubeReady: isInnertubeReady(),
    youtubeError: getLastYoutubeError() || void 0,
    poTokenUrl: configState.poTokenUrl || void 0
  };
}
function isPrivateOrLoopbackHost3(hostname) {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (lower === "localhost" || lower.endsWith(".local") || lower === "metadata.google.internal") {
    return true;
  }
  const ipVer = net4.isIP(lower);
  if (ipVer === 4) {
    const parts = lower.split(".").map(Number);
    if (parts[0] === 127 || parts[0] === 10 || parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    return false;
  }
  if (ipVer === 6) {
    if (lower === "::1" || lower === "::" || lower.startsWith("fe80:") || lower.startsWith("fc") || lower.startsWith("fd")) {
      return true;
    }
    return false;
  }
  return false;
}
function isSafeExternalAudioUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    if (isPrivateOrLoopbackHost3(parsed.hostname)) return false;
    return true;
  } catch {
    return false;
  }
}
function isSafeNavidromeUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    if (host === "169.254.169.254" || host === "metadata.google.internal") return false;
    return true;
  } catch {
    return false;
  }
}
async function updateSourcesConfig(payload) {
  if (typeof payload.localMusicDir === "string") {
    const trimmedDir = payload.localMusicDir.trim();
    if (!trimmedDir) {
      configState.localMusicDir = "";
      localLibraryById.clear();
      localLibraryTracks = [];
    } else {
      const scanErr = await scanLocalMusicDirectory(trimmedDir);
      if (scanErr) {
        return { status: getSourcesStatus(), error: scanErr };
      }
      configState.localMusicDir = path4.resolve(trimmedDir);
    }
  }
  if (typeof payload.navidromeUrl === "string") {
    const trimmedUrl = payload.navidromeUrl.trim().replace(/\/+$/, "");
    if (trimmedUrl && !isSafeNavidromeUrl(trimmedUrl)) {
      return { status: getSourcesStatus(), error: "\u041D\u0435\u043A\u043E\u0440\u0440\u0435\u043A\u0442\u043D\u044B\u0439 URL Navidrome/Subsonic" };
    }
    configState.navidromeUrl = trimmedUrl;
  }
  if (typeof payload.navidromeUser === "string") {
    configState.navidromeUser = payload.navidromeUser.trim();
  }
  if (typeof payload.navidromePassword === "string" && payload.navidromePassword.length > 0) {
    configState.navidromePassword = payload.navidromePassword;
  }
  if (payload.clearYoutubeKey) {
    configState.youtubeApiKey = "";
  } else if (typeof payload.youtubeApiKey === "string" && payload.youtubeApiKey.trim()) {
    configState.youtubeApiKey = payload.youtubeApiKey.trim();
  }
  if (typeof payload.audioCacheMaxMb === "number" && payload.audioCacheMaxMb >= 256 && payload.audioCacheMaxMb <= 8192) {
    configState.audioCacheMaxMb = Math.round(payload.audioCacheMaxMb);
    setAudioCacheMaxMb(configState.audioCacheMaxMb);
  }
  if (typeof payload.poTokenUrl === "string") {
    const cleanPot = payload.poTokenUrl.trim();
    if (cleanPot && !isSafeNavidromeUrl(cleanPot)) {
      return { status: getSourcesStatus(), error: "\u041D\u0435\u043A\u043E\u0440\u0440\u0435\u043A\u0442\u043D\u044B\u0439 URL PO-Token \u0441\u0435\u0440\u0432\u0435\u0440\u0430" };
    }
    configState.poTokenUrl = cleanPot;
    setPoTokenProviderUrl(cleanPot);
  }
  await persistConfig();
  return { status: getSourcesStatus() };
}
function isAllowedLocalDirectory(resolvedDir) {
  if (resolvedDir === "/" || resolvedDir.length < 2) return false;
  return !FORBIDDEN_ROOTS.some(
    (root) => resolvedDir === root || resolvedDir.startsWith(`${root}${path4.sep}`)
  );
}
async function scanLocalMusicDirectory(rawDir) {
  const resolvedDir = path4.resolve(rawDir.trim());
  if (!isAllowedLocalDirectory(resolvedDir)) {
    return "\u0423\u043A\u0430\u0437\u0430\u043D\u043D\u0430\u044F \u0441\u0438\u0441\u0442\u0435\u043C\u043D\u0430\u044F \u043F\u0430\u043F\u043A\u0430 \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u0430 \u0434\u043B\u044F \u0441\u043A\u0430\u043D\u0438\u0440\u043E\u0432\u0430\u043D\u0438\u044F";
  }
  let stat;
  try {
    stat = await fsp3.stat(resolvedDir);
  } catch {
    return "\u041F\u0430\u043F\u043A\u0430 \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u0430 \u043D\u0430 \u0441\u0435\u0440\u0432\u0435\u0440\u0435";
  }
  if (!stat.isDirectory()) {
    return "\u0423\u043A\u0430\u0437\u0430\u043D\u043D\u044B\u0439 \u043F\u0443\u0442\u044C \u043D\u0435 \u044F\u0432\u043B\u044F\u0435\u0442\u0441\u044F \u0434\u0438\u0440\u0435\u043A\u0442\u043E\u0440\u0438\u0435\u0439";
  }
  const nextMap = /* @__PURE__ */ new Map();
  const nextTracks = [];
  const maxFiles = 2e3;
  async function walk(dir, depth) {
    if (depth > 5 || nextTracks.length >= maxFiles) return;
    let entries;
    try {
      entries = await fsp3.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (nextTracks.length >= maxFiles) break;
      if (entry.name.startsWith(".")) continue;
      const fullPath = path4.resolve(dir, entry.name);
      if (!fullPath.startsWith(resolvedDir + path4.sep)) continue;
      if (entry.isDirectory()) {
        await walk(fullPath, depth + 1);
      } else if (entry.isFile()) {
        const ext = path4.extname(entry.name).toLowerCase();
        const mimeType = AUDIO_EXTENSIONS[ext];
        if (!mimeType) continue;
        try {
          const fstat = await fsp3.stat(fullPath);
          const fh = await fsp3.open(fullPath, "r");
          const headerBuf = Buffer.alloc(Math.min(16384, fstat.size));
          await fh.read(headerBuf, 0, headerBuf.length, 0);
          await fh.close();
          const arrayBuf = headerBuf.buffer.slice(
            headerBuf.byteOffset,
            headerBuf.byteOffset + headerBuf.byteLength
          );
          const tags = parseId3v2Tags(arrayBuf);
          const fallbackMeta = cleanTrackFilename(entry.name);
          const title = tags.title || fallbackMeta.title;
          const artist = tags.artist || fallbackMeta.artist;
          const id = `srv-loc-${crypto3.createHash("sha1").update(fullPath).digest("hex").slice(0, 14)}`;
          const estDuration = Math.max(30, Math.round(fstat.size / 24e3));
          const track = {
            id,
            title,
            artist,
            album: tags.album || "\u041B\u043E\u043A\u0430\u043B\u044C\u043D\u0430\u044F \u043F\u0430\u043F\u043A\u0430",
            duration: estDuration,
            coverUrl: "",
            audioUrl: `/api/local-library/stream/${id}`,
            source: "local",
            resolvedSource: "local",
            localServerId: id,
            year: tags.year ? Number(tags.year) : void 0,
            palette: extractPaletteFromTrack(title, artist)
          };
          nextMap.set(id, {
            id,
            filePath: fullPath,
            mimeType,
            sizeBytes: fstat.size,
            track
          });
          nextTracks.push(track);
        } catch {
        }
      }
    }
  }
  await walk(resolvedDir, 0);
  localLibraryById.clear();
  for (const [k, v] of nextMap.entries()) {
    localLibraryById.set(k, v);
  }
  localLibraryTracks = nextTracks;
  return null;
}
function getIndexedLocalTracks() {
  return localLibraryTracks;
}
function findLocalServerMatch(artist, title) {
  let bestScore = 0;
  let bestTrack = null;
  for (const t of localLibraryTracks) {
    const score = scoreTrackMatch(artist, title, t.artist, t.title, t.duration);
    if (score >= 65 && score > bestScore) {
      bestScore = score;
      bestTrack = t;
    }
  }
  return bestTrack;
}
function streamLocalAudioFile(id, req, res) {
  const entry = localLibraryById.get(id);
  const baseDir = configState.localMusicDir ? path4.resolve(configState.localMusicDir) : "";
  if (!entry || !baseDir || !entry.filePath.startsWith(baseDir + path4.sep)) {
    res.status(404).send("Local audio file not found");
    return;
  }
  let stat;
  try {
    stat = fs4.statSync(entry.filePath);
  } catch {
    res.status(404).send("File missing on disk");
    return;
  }
  const total = stat.size;
  const rangeHeader = req.headers.range;
  res.setHeader("Accept-Ranges", "bytes");
  res.setHeader("Content-Type", entry.mimeType);
  res.setHeader("Cache-Control", "no-store");
  if (rangeHeader) {
    const parsed = parseHttpRangeHeader(rangeHeader, total);
    if (!parsed) {
      res.status(416).setHeader("Content-Range", `bytes */${total}`).end();
      return;
    }
    const { start, end } = parsed;
    res.status(206);
    res.setHeader("Content-Range", `bytes ${start}-${end}/${total}`);
    res.setHeader("Content-Length", String(end - start + 1));
    const stream2 = fs4.createReadStream(entry.filePath, { start, end });
    stream2.on("error", () => {
      if (!res.headersSent) res.status(500).end();
    });
    res.on("close", () => stream2.destroy());
    stream2.pipe(res);
    return;
  }
  res.status(200);
  res.setHeader("Content-Length", String(total));
  const stream = fs4.createReadStream(entry.filePath);
  stream.on("error", () => {
    if (!res.headersSent) res.status(500).end();
  });
  res.on("close", () => stream.destroy());
  stream.pipe(res);
}
function buildSubsonicParams() {
  if (!configState.navidromeUrl || !configState.navidromeUser || !configState.navidromePassword) {
    return null;
  }
  const salt = crypto3.randomBytes(6).toString("hex");
  const token = crypto3.createHash("md5").update(configState.navidromePassword + salt).digest("hex");
  return new URLSearchParams({
    u: configState.navidromeUser,
    t: token,
    s: salt,
    v: "1.16.1",
    c: "SutemiMusicLocalClient",
    f: "json"
  });
}
async function findNavidromeMatch(artist, title) {
  const params = buildSubsonicParams();
  if (!params || !isSafeNavidromeUrl(configState.navidromeUrl)) return null;
  params.set("query", `${artist} ${title}`.trim());
  params.set("songCount", "10");
  params.set("albumCount", "0");
  params.set("artistCount", "0");
  try {
    const res = await fetch(`${configState.navidromeUrl}/rest/search3.view?${params.toString()}`, {
      signal: AbortSignal.timeout(4500)
    });
    if (!res.ok) return null;
    const data = await res.json();
    const songs = data["subsonic-response"]?.searchResult3?.song || [];
    let bestScore = 0;
    let bestSong = null;
    for (const s of songs) {
      const sc = scoreTrackMatch(artist, title, s.artist || "", s.title || "", s.duration);
      if (sc >= 60 && sc > bestScore) {
        bestScore = sc;
        bestSong = s;
      }
    }
    if (!bestSong) return null;
    return {
      id: `nav-${bestSong.id}`,
      title: bestSong.title,
      artist: bestSong.artist || artist,
      album: bestSong.album,
      duration: bestSong.duration || 180,
      coverUrl: "",
      audioUrl: `/api/navidrome/stream/${encodeURIComponent(bestSong.id)}`,
      source: "navidrome",
      resolvedSource: "navidrome",
      navidromeId: bestSong.id,
      year: bestSong.year,
      palette: extractPaletteFromTrack(bestSong.title, bestSong.artist || artist)
    };
  } catch {
    return null;
  }
}
async function pipeReadableBody(body, res, isClientClosed, maxBytes) {
  const reader = body.getReader();
  let written = 0;
  try {
    while (!isClientClosed()) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      let slice = value;
      if (typeof maxBytes === "number" && written + slice.byteLength > maxBytes) {
        const remaining = Math.max(0, maxBytes - written);
        if (remaining === 0) break;
        slice = slice.subarray(0, remaining);
      }
      const ok = res.write(Buffer.from(slice));
      written += slice.byteLength;
      if (!ok && !isClientClosed()) {
        await new Promise((resolve) => {
          const onDrain = () => {
            res.off("drain", onDrain);
            res.off("close", onDrain);
            resolve();
          };
          res.once("drain", onDrain);
          res.once("close", onDrain);
        });
      }
      if (typeof maxBytes === "number" && written >= maxBytes) {
        await reader.cancel().catch(() => void 0);
        break;
      }
    }
  } finally {
    if (isClientClosed()) {
      await reader.cancel().catch(() => void 0);
    }
  }
  return written;
}
var CHUNK_CACHE_BLOCK_SIZE = 256 * 1024;
var MAX_RAM_CHUNK_CACHE_BYTES = 32 * 1024 * 1024;
var ramChunkCache = /* @__PURE__ */ new Map();
var totalRamCacheBytes = 0;
var streamTrackMetaMap = /* @__PURE__ */ new Map();
var inflightHeadPrefetch = /* @__PURE__ */ new Map();
function bindStreamTrackMetadata(streamId, meta) {
  if (!streamId) return;
  streamTrackMetaMap.set(streamId, meta);
  if (streamTrackMetaMap.size > 500) {
    const firstKey = streamTrackMetaMap.keys().next().value;
    if (firstKey) streamTrackMetaMap.delete(firstKey);
  }
}
function evictRamChunkCacheIfNeeded() {
  if (totalRamCacheBytes <= MAX_RAM_CHUNK_CACHE_BYTES) return;
  const sorted = Array.from(ramChunkCache.values()).sort((a, b) => a.lastAccess - b.lastAccess);
  for (const entry of sorted) {
    if (totalRamCacheBytes <= MAX_RAM_CHUNK_CACHE_BYTES * 0.75) break;
    totalRamCacheBytes = Math.max(0, totalRamCacheBytes - entry.bytesStored);
    ramChunkCache.delete(entry.key);
  }
}
function getOrCreateRamEntry(cacheKey, mimeType, meta) {
  let entry = ramChunkCache.get(cacheKey);
  if (!entry) {
    entry = {
      key: cacheKey,
      totalSize: null,
      mimeType,
      blocks: /* @__PURE__ */ new Map(),
      bytesStored: 0,
      lastAccess: Date.now(),
      meta
    };
    ramChunkCache.set(cacheKey, entry);
  } else {
    entry.lastAccess = Date.now();
    if (meta && !entry.meta) entry.meta = meta;
  }
  return entry;
}
function storeChunkBufferIntoRamBlocks(entry, rangeStart, chunkBuf) {
  if (!chunkBuf.byteLength) return;
  let offset = 0;
  while (offset < chunkBuf.byteLength) {
    const absPos = rangeStart + offset;
    const blockIdx = Math.floor(absPos / CHUNK_CACHE_BLOCK_SIZE);
    const blockOffset = absPos % CHUNK_CACHE_BLOCK_SIZE;
    const sliceLen = Math.min(CHUNK_CACHE_BLOCK_SIZE - blockOffset, chunkBuf.byteLength - offset);
    if (blockOffset === 0 && !entry.blocks.has(blockIdx)) {
      const expectedBlockLen = entry.totalSize !== null ? Math.min(CHUNK_CACHE_BLOCK_SIZE, Math.max(0, entry.totalSize - blockIdx * CHUNK_CACHE_BLOCK_SIZE)) : CHUNK_CACHE_BLOCK_SIZE;
      if (sliceLen === expectedBlockLen || sliceLen === CHUNK_CACHE_BLOCK_SIZE) {
        const copy = Buffer.from(chunkBuf.subarray(offset, offset + sliceLen));
        entry.blocks.set(blockIdx, copy);
        entry.bytesStored += copy.byteLength;
        totalRamCacheBytes += copy.byteLength;
      }
    }
    offset += sliceLen;
  }
  evictRamChunkCacheIfNeeded();
  if (!entry.committedToDisk && entry.meta && entry.totalSize !== null && entry.totalSize > 10 * 1024 && entry.totalSize <= 25 * 1024 * 1024) {
    const expectedBlocks = Math.ceil(entry.totalSize / CHUNK_CACHE_BLOCK_SIZE);
    if (entry.blocks.size >= expectedBlocks) {
      let complete = true;
      const parts = [];
      for (let i = 0; i < expectedBlocks; i += 1) {
        const blk = entry.blocks.get(i);
        if (!blk) {
          complete = false;
          break;
        }
        parts.push(blk);
      }
      if (complete) {
        entry.committedToDisk = true;
        const fullBuffer = Buffer.concat(parts);
        const meta = entry.meta;
        void writeBufferToDiskAudioCache({
          artist: meta.artist,
          title: meta.title,
          videoId: meta.videoId,
          ytTitle: meta.ytTitle,
          mimeType: entry.mimeType,
          durationSec: meta.durationSec || 210,
          buffer: fullBuffer
        }).catch(() => void 0);
      }
    }
  }
}
function readBufferedBytesFromRam(entry, start, maxEnd) {
  const blockIdx = Math.floor(start / CHUNK_CACHE_BLOCK_SIZE);
  const block = entry.blocks.get(blockIdx);
  if (!block) return null;
  const inBlockOffset = start % CHUNK_CACHE_BLOCK_SIZE;
  if (inBlockOffset >= block.byteLength) return null;
  const available = block.byteLength - inBlockOffset;
  const needed = maxEnd - start + 1;
  const take = Math.min(available, needed);
  entry.lastAccess = Date.now();
  return block.subarray(inBlockOffset, inBlockOffset + take);
}
async function fetchUpstreamChunkBytes(url, start, end, headersIn, activeControllers, timeoutMs = 12e3) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  activeControllers.add(ctrl);
  try {
    const headers = {
      "User-Agent": headersIn.userAgent || "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      Range: `bytes=${start}-${end}`
    };
    if (headersIn.referer) headers.Referer = headersIn.referer;
    if (headersIn.origin) headers.Origin = headersIn.origin;
    const response = await fetch(url, { headers, signal: ctrl.signal });
    if (!response.ok && response.status !== 206) {
      await response.body?.cancel().catch(() => void 0);
      return {
        status: response.status,
        ok: false,
        contentType: response.headers.get("content-type") || "",
        contentRange: response.headers.get("content-range"),
        contentLength: response.headers.get("content-length"),
        buffer: Buffer.alloc(0)
      };
    }
    const arrayBuf = await response.arrayBuffer();
    return {
      status: response.status,
      ok: true,
      contentType: response.headers.get("content-type") || "audio/mp4",
      contentRange: response.headers.get("content-range"),
      contentLength: response.headers.get("content-length"),
      buffer: Buffer.from(arrayBuf)
    };
  } finally {
    clearTimeout(timer);
    activeControllers.delete(ctrl);
  }
}
async function writeChunkToResponse(res, chunk, isClientClosed) {
  if (isClientClosed() || res.writableEnded || chunk.byteLength === 0) return false;
  const ok = res.write(chunk);
  if (!ok && !isClientClosed()) {
    await new Promise((resolve) => {
      const onDrain = () => {
        res.off("drain", onDrain);
        res.off("close", onDrain);
        resolve();
      };
      res.once("drain", onDrain);
      res.once("close", onDrain);
    });
  }
  return true;
}
async function proxyBoundedRangeStream(upstreamUrl, req, res, extraHeaders) {
  const activeControllers = /* @__PURE__ */ new Set();
  let clientClosed = false;
  const onClose = () => {
    clientClosed = true;
    for (const ctrl of activeControllers) {
      ctrl.abort();
    }
  };
  req.on("close", onClose);
  let activeUrl = upstreamUrl;
  let activeHdrs = {
    userAgent: extraHeaders?.userAgent,
    referer: extraHeaders?.referer,
    origin: extraHeaders?.origin
  };
  let activeStreamEntry = extraHeaders?.streamEntry;
  let refreshedMidStream = false;
  const cacheKey = activeStreamEntry?.videoId ? `yt:${activeStreamEntry.videoId}:${extraHeaders?.fallbackMime || "audio/mp4"}` : `url:${upstreamUrl}`;
  const trackMeta = activeStreamEntry ? streamTrackMetaMap.get(activeStreamEntry.streamId) : void 0;
  const ramEntry = getOrCreateRamEntry(
    cacheKey,
    extraHeaders?.fallbackMime || "audio/mp4",
    trackMeta
  );
  const fetchChunkWithHotRefresh = async (start, end) => {
    const attempt = await fetchUpstreamChunkBytes(
      activeUrl,
      start,
      end,
      activeHdrs,
      activeControllers
    );
    if (!attempt.ok && (attempt.status === 403 || attempt.status === 410 || attempt.status === 0) && activeStreamEntry?.videoId && !refreshedMidStream && !clientClosed) {
      refreshedMidStream = true;
      const fresh = await refreshRegisteredStream(activeStreamEntry);
      if (fresh) {
        activeStreamEntry = fresh;
        activeUrl = fresh.upstreamUrl;
        activeHdrs = {
          userAgent: fresh.userAgent,
          referer: fresh.referer,
          origin: fresh.origin
        };
        if (trackMeta) {
          bindStreamTrackMetadata(fresh.streamId, trackMeta);
        }
        return fetchUpstreamChunkBytes(activeUrl, start, end, activeHdrs, activeControllers);
      }
    }
    return attempt;
  };
  try {
    const reqRange = parseRequestedRangeWindow(req.headers.range);
    let reqStart = reqRange.start;
    let reqEnd = reqRange.end;
    let totalSize = ramEntry.totalSize;
    if (reqRange.suffixLength && reqRange.suffixLength > 0 && totalSize === null) {
      const probe = await fetchChunkWithHotRefresh(0, CHUNK_CACHE_BLOCK_SIZE - 1);
      const parsedProbe = parseContentRangeHeader(probe.contentRange);
      if (!probe.ok) {
        res.status(probe.status || 502).send("Upstream audio error");
        return;
      }
      if (parsedProbe?.total) {
        totalSize = parsedProbe.total;
        ramEntry.totalSize = totalSize;
      }
      storeChunkBufferIntoRamBlocks(ramEntry, 0, probe.buffer);
    }
    if (reqRange.suffixLength && reqRange.suffixLength > 0 && totalSize !== null) {
      reqStart = Math.max(0, totalSize - reqRange.suffixLength);
      reqEnd = totalSize - 1;
    }
    const alignedStart = Math.floor(reqStart / CHUNK_CACHE_BLOCK_SIZE) * CHUNK_CACHE_BLOCK_SIZE;
    let initialRamHit = readBufferedBytesFromRam(
      ramEntry,
      reqStart,
      typeof reqEnd === "number" ? reqEnd : reqStart + CHUNK_CACHE_BLOCK_SIZE - 1
    );
    let firstBuffer = Buffer.alloc(0);
    let firstContentType = ramEntry.mimeType;
    if (initialRamHit && totalSize !== null) {
      firstBuffer = initialRamHit;
    } else {
      const fetchWindowEnd = Math.min(
        typeof reqEnd === "number" ? reqEnd : alignedStart + BOUNDED_RANGE_CHUNK_SIZE - 1,
        alignedStart + BOUNDED_RANGE_CHUNK_SIZE - 1
      );
      const firstChunk = await fetchChunkWithHotRefresh(
        alignedStart,
        Math.max(alignedStart + CHUNK_CACHE_BLOCK_SIZE - 1, fetchWindowEnd)
      );
      if (!firstChunk.ok) {
        res.status(firstChunk.status || 502).send("Upstream audio error");
        return;
      }
      firstContentType = firstChunk.contentType || ramEntry.mimeType;
      ramEntry.mimeType = firstContentType;
      const parsedCR = parseContentRangeHeader(firstChunk.contentRange);
      if (parsedCR?.total) {
        totalSize = parsedCR.total;
        ramEntry.totalSize = totalSize;
      } else if (totalSize === null && firstChunk.contentLength) {
        const cl = Number(firstChunk.contentLength);
        if (cl > 0) {
          totalSize = alignedStart + cl;
          ramEntry.totalSize = totalSize;
        }
      }
      storeChunkBufferIntoRamBlocks(ramEntry, alignedStart, firstChunk.buffer);
      const sliceOffset = Math.max(0, reqStart - alignedStart);
      firstBuffer = firstChunk.buffer.subarray(sliceOffset);
    }
    if (totalSize !== null && reqStart >= totalSize) {
      res.status(416).setHeader("Content-Range", `bytes */${totalSize}`).end();
      return;
    }
    const clientEnd = totalSize !== null ? typeof reqEnd === "number" ? Math.min(reqEnd, totalSize - 1) : totalSize - 1 : reqStart + Math.max(0, firstBuffer.byteLength - 1);
    const totalToSend = Math.max(0, clientEnd - reqStart + 1);
    if (firstBuffer.byteLength > totalToSend) {
      firstBuffer = firstBuffer.subarray(0, totalToSend);
    }
    if (reqRange.isRangeRequest) {
      res.status(206);
      if (totalSize !== null) {
        res.setHeader("Content-Range", `bytes ${reqStart}-${clientEnd}/${totalSize}`);
      } else {
        res.setHeader("Content-Range", `bytes ${reqStart}-${clientEnd}/*`);
      }
    } else {
      res.status(200);
    }
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Content-Type", firstContentType || extraHeaders?.fallbackMime || "audio/mp4");
    if (totalSize !== null) {
      res.setHeader("Content-Length", String(totalToSend));
    }
    res.setHeader("Accept-Ranges", "bytes");
    let bytesSent = 0;
    if (firstBuffer.byteLength > 0) {
      await writeChunkToResponse(res, firstBuffer, () => clientClosed);
      bytesSent += firstBuffer.byteLength;
    }
    while (!clientClosed && reqStart + bytesSent <= clientEnd) {
      const cursor = reqStart + bytesSent;
      const ramSlice = readBufferedBytesFromRam(ramEntry, cursor, clientEnd);
      if (ramSlice && ramSlice.byteLength > 0) {
        await writeChunkToResponse(res, ramSlice, () => clientClosed);
        bytesSent += ramSlice.byteLength;
        continue;
      }
      const blockStart = Math.floor(cursor / CHUNK_CACHE_BLOCK_SIZE) * CHUNK_CACHE_BLOCK_SIZE;
      const nextRange = computeBoundedUpstreamChunkRange(
        blockStart,
        Math.max(clientEnd, blockStart + BOUNDED_RANGE_CHUNK_SIZE - 1),
        totalSize ?? void 0,
        BOUNDED_RANGE_CHUNK_SIZE
      );
      if (nextRange.start > clientEnd) break;
      let nextRes;
      try {
        nextRes = await fetchChunkWithHotRefresh(nextRange.start, nextRange.end);
      } catch {
        break;
      }
      if (!nextRes.ok || nextRes.buffer.byteLength === 0) break;
      storeChunkBufferIntoRamBlocks(ramEntry, nextRange.start, nextRes.buffer);
      const offsetInNext = Math.max(0, cursor - nextRange.start);
      const maxRemaining = clientEnd - cursor + 1;
      const toSend = nextRes.buffer.subarray(offsetInNext, offsetInNext + maxRemaining);
      if (toSend.byteLength <= 0) break;
      await writeChunkToResponse(res, toSend, () => clientClosed);
      bytesSent += toSend.byteLength;
    }
    if (!res.writableEnded) res.end();
  } catch {
    if (!res.headersSent) {
      res.status(502).send("Audio proxy failed");
    } else if (!res.writableEnded) {
      res.end();
    }
  } finally {
    req.off("close", onClose);
  }
}
async function proxyStreamWithRange(upstreamUrl, req, res, extraHeaders) {
  if (extraHeaders?.boundedRange || isGoogleVideoUrl(upstreamUrl)) {
    await proxyBoundedRangeStream(upstreamUrl, req, res, extraHeaders);
    return;
  }
  const connectController = new AbortController();
  const connectTimer = setTimeout(() => connectController.abort(), 14e3);
  let clientClosed = false;
  const onClose = () => {
    clientClosed = true;
    connectController.abort();
  };
  req.on("close", onClose);
  try {
    const headers = {
      "User-Agent": extraHeaders?.userAgent || "SutemiMusicLocalClient/1.0"
    };
    if (extraHeaders?.referer) headers.Referer = extraHeaders.referer;
    if (extraHeaders?.origin) headers.Origin = extraHeaders.origin;
    if (req.headers.range) {
      headers.Range = req.headers.range;
    }
    const upstream = await fetch(upstreamUrl, {
      headers,
      signal: connectController.signal
    });
    clearTimeout(connectTimer);
    if (!upstream.ok && upstream.status !== 206) {
      req.off("close", onClose);
      res.status(upstream.status).send("Upstream audio error");
      return;
    }
    res.status(upstream.status);
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader(
      "Content-Type",
      upstream.headers.get("content-type") || extraHeaders?.fallbackMime || "audio/mpeg"
    );
    const contentLength = upstream.headers.get("content-length");
    if (contentLength) res.setHeader("Content-Length", contentLength);
    const contentRange = upstream.headers.get("content-range");
    if (contentRange) res.setHeader("Content-Range", contentRange);
    res.setHeader("Accept-Ranges", upstream.headers.get("accept-ranges") || "bytes");
    if (upstream.body) {
      await pipeReadableBody(upstream.body, res, () => clientClosed);
    }
    if (!res.writableEnded) res.end();
  } catch {
    clearTimeout(connectTimer);
    if (!res.headersSent) {
      res.status(502).send("Audio proxy failed");
    } else if (!res.writableEnded) {
      res.end();
    }
  } finally {
    req.off("close", onClose);
  }
}
async function streamNavidromeSong(songId, req, res) {
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(songId)) {
    res.status(400).send("Invalid Navidrome song ID");
    return;
  }
  const params = buildSubsonicParams();
  if (!params || !isSafeNavidromeUrl(configState.navidromeUrl)) {
    res.status(400).send("Navidrome not configured");
    return;
  }
  params.set("id", songId);
  const url = `${configState.navidromeUrl}/rest/stream.view?${params.toString()}`;
  await proxyStreamWithRange(url, req, res);
}
async function getAudiusDiscoveryHost() {
  if (cachedAudiusHost && Date.now() - cachedAudiusHost.fetchedAt < 10 * 60 * 1e3) {
    return cachedAudiusHost.host;
  }
  try {
    const res = await fetch("https://api.audius.co", { signal: AbortSignal.timeout(4e3) });
    if (res.ok) {
      const json = await res.json();
      const picked = json.data?.find((u) => isSafeExternalAudioUrl(u));
      if (picked) {
        const clean = picked.replace(/\/+$/, "");
        cachedAudiusHost = { host: clean, fetchedAt: Date.now() };
        return clean;
      }
    }
  } catch {
  }
  return "https://discoveryprovider.audius.co";
}
async function searchAudiusTracks(query, limit = 15) {
  if (!query.trim()) return [];
  const host = await getAudiusDiscoveryHost();
  try {
    const url = `${host}/v1/tracks/search?query=${encodeURIComponent(query)}&limit=${limit}&app_name=SutemiMusicLocalClient`;
    const res = await fetch(url, { signal: AbortSignal.timeout(5e3) });
    if (!res.ok) return [];
    const data = await res.json();
    return (data.data || []).filter((t) => t.id && t.title && t.is_streamable !== false && t.duration > 35).map((raw) => {
      const artist = raw.user?.name || raw.user?.handle || "Audius Artist";
      const streamUrl = `${host}/v1/tracks/${encodeURIComponent(raw.id)}/stream?app_name=SutemiMusicLocalClient`;
      return {
        id: `aud-${raw.id}`,
        title: raw.title,
        artist,
        artistId: raw.user?.id ? `aud-art-${raw.user.id}` : void 0,
        duration: raw.duration,
        coverUrl: raw.artwork?.["480x480"] || raw.artwork?.["1000x1000"] || raw.artwork?.["150x150"] || "",
        audioUrl: streamUrl,
        source: "audius",
        resolvedSource: "audius",
        audiusId: raw.id,
        genre: raw.genre,
        palette: extractPaletteFromTrack(raw.title, artist)
      };
    });
  } catch {
    return [];
  }
}
async function findBestAudiusMatch(artist, title, expectedDuration = 0) {
  const candidates = await searchAudiusTracks(`${artist} ${title}`, 8);
  const ranked = [];
  for (const c of candidates) {
    const score = scoreAudiusOriginalCandidate({
      targetArtist: artist,
      targetTitle: title,
      expectedDurationSec: expectedDuration,
      candidateTitle: c.title,
      candidateArtist: c.artist,
      candidateDurationSec: c.duration
    });
    if (score >= 85) {
      ranked.push({ track: c, score });
    }
  }
  ranked.sort((a, b) => b.score - a.score);
  for (const item of ranked.slice(0, 2)) {
    const check = await verifyAudioChunkReachable(item.track.audioUrl, {
      userAgent: "SutemiMusicLocalClient/1.0"
    }).catch(() => ({ ok: false, status: 0 }));
    if (check.ok) {
      return item.track;
    }
  }
  return null;
}
async function findBestPreviewMatch(artist, title) {
  const query = `${artist} ${title}`.replace(/\s+/g, " ").trim();
  if (!query) return null;
  const encoded = encodeURIComponent(query);
  const [dzRes, itRes] = await Promise.all([
    fetch(`https://api.deezer.com/search/track?q=${encoded}&limit=8`, {
      signal: AbortSignal.timeout(4500)
    }).then((r) => r.ok ? r.json() : null).catch(() => null),
    fetch(`https://itunes.apple.com/search?term=${encoded}&country=ru&media=music&entity=song&limit=8`, {
      signal: AbortSignal.timeout(4500)
    }).then((r) => r.ok ? r.json() : null).catch(() => null)
  ]);
  let bestScore = 0;
  let bestMatch = null;
  for (const raw of dzRes?.data || []) {
    if (!raw.preview || !isSafeExternalAudioUrl(raw.preview)) continue;
    const score = scoreTrackMatch(
      artist,
      title,
      raw.artist?.name || artist,
      raw.title || title,
      raw.duration
    );
    if (score >= 45 && score > bestScore) {
      bestScore = score;
      bestMatch = {
        previewUrl: raw.preview,
        coverUrl: raw.album?.cover_xl || raw.album?.cover_medium
      };
    }
  }
  for (const raw of itRes?.results || []) {
    if (!raw.previewUrl || !isSafeExternalAudioUrl(raw.previewUrl)) continue;
    if (raw.previewUrl.toLowerCase().includes(".m4v")) continue;
    const dur = raw.trackTimeMillis ? Math.round(raw.trackTimeMillis / 1e3) : 30;
    const score = scoreTrackMatch(
      artist,
      title,
      raw.artistName || artist,
      raw.trackName || title,
      dur
    );
    if (score >= 45 && score > bestScore) {
      bestScore = score;
      bestMatch = {
        previewUrl: raw.previewUrl,
        coverUrl: raw.artworkUrl100 ? raw.artworkUrl100.replace("100x100bb", "600x600bb") : void 0
      };
    }
  }
  return bestMatch;
}
async function resolveYouTubeForTrack(artist, title, forceRefresh = false) {
  const trackKey = normalizeTrackKey(artist, title);
  if (!forceRefresh && ytCache[trackKey]?.videoId) {
    return ytCache[trackKey];
  }
  const { key } = getEffectiveYoutubeApiKey();
  if (!key) {
    return ytCache[trackKey] || null;
  }
  try {
    const q = `${artist} - ${title} audio`;
    const searchUrl = `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&videoCategoryId=10&maxResults=5&q=${encodeURIComponent(
      q
    )}&key=${encodeURIComponent(key)}`;
    const searchRes = await fetch(searchUrl, { signal: AbortSignal.timeout(5500) });
    if (!searchRes.ok) {
      return ytCache[trackKey] || null;
    }
    const searchData = await searchRes.json();
    const items = (searchData.items || []).filter((it) => Boolean(it.id?.videoId));
    if (items.length === 0) return null;
    const ids = items.map((it) => it.id.videoId).join(",");
    const detailsUrl = `https://www.googleapis.com/youtube/v3/videos?part=contentDetails,snippet&id=${encodeURIComponent(
      ids
    )}&key=${encodeURIComponent(key)}`;
    const detailsRes = await fetch(detailsUrl, { signal: AbortSignal.timeout(5e3) });
    const detailsMap = /* @__PURE__ */ new Map();
    if (detailsRes.ok) {
      const detailsData = await detailsRes.json();
      for (const vid of detailsData.items || []) {
        if (vid.id && vid.contentDetails?.duration) {
          detailsMap.set(vid.id, parseIso8601Duration(vid.contentDetails.duration));
        }
      }
    }
    const candidates = items.map((it) => {
      const vid = it.id.videoId;
      return {
        videoId: vid,
        title: it.snippet?.title || `${artist} \u2014 ${title}`,
        channelTitle: it.snippet?.channelTitle || "YouTube",
        durationSec: detailsMap.get(vid) || 210,
        thumbnailUrl: it.snippet?.thumbnails?.high?.url || it.snippet?.thumbnails?.medium?.url
      };
    });
    const primary = candidates[0];
    const entry = {
      trackKey,
      videoId: primary.videoId,
      title: primary.title,
      channelTitle: primary.channelTitle,
      durationSec: primary.durationSec,
      candidates,
      updatedAt: Date.now()
    };
    ytCache[trackKey] = entry;
    await persistYtCache();
    return entry;
  } catch {
    return ytCache[trackKey] || null;
  }
}
async function setManualYouTubeOverride(artist, title, videoId, customTitle) {
  const trackKey = normalizeTrackKey(artist, title);
  const existing = ytCache[trackKey];
  let resolvedTitle = customTitle || existing?.candidates?.find((c) => c.videoId === videoId)?.title || `${artist} \u2014 ${title}`;
  let channelTitle = existing?.candidates?.find((c) => c.videoId === videoId)?.channelTitle || "YouTube";
  let durationSec = existing?.candidates?.find((c) => c.videoId === videoId)?.durationSec || 0;
  const { key } = getEffectiveYoutubeApiKey();
  if (key && durationSec === 0) {
    try {
      const url = `https://www.googleapis.com/youtube/v3/videos?part=contentDetails,snippet&id=${encodeURIComponent(
        videoId
      )}&key=${encodeURIComponent(key)}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(4e3) });
      if (res.ok) {
        const json = await res.json();
        const vid = json.items?.[0];
        if (vid?.snippet?.title) resolvedTitle = vid.snippet.title;
        if (vid?.snippet?.channelTitle) channelTitle = vid.snippet.channelTitle;
        if (vid?.contentDetails?.duration) {
          durationSec = parseIso8601Duration(vid.contentDetails.duration);
        }
      }
    } catch {
    }
  }
  const prevCandidates = existing?.candidates || [];
  const mergedCandidates = [
    { videoId, title: resolvedTitle, channelTitle, durationSec },
    ...prevCandidates.filter((c) => c.videoId !== videoId)
  ].slice(0, 6);
  const entry = {
    trackKey,
    videoId,
    title: resolvedTitle,
    channelTitle,
    durationSec,
    candidates: mergedCandidates,
    updatedAt: Date.now(),
    manualOverride: true
  };
  ytCache[trackKey] = entry;
  await persistYtCache();
  return entry;
}
function getCachedYouTubeEntry(artist, title) {
  return ytCache[normalizeTrackKey(artist, title)] || null;
}
function withProviderTimeout(promise, ms) {
  let timer;
  return Promise.race([
    promise.catch(() => null),
    new Promise((resolve) => {
      timer = setTimeout(() => resolve(null), ms);
    })
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}
async function resolveUnifiedPlaybackTrack(params) {
  const {
    artist,
    title,
    previewUrl = "",
    preferredDuration = 30,
    allowYoutube = true,
    youtubeVideoId: explicitYoutubeVideoId = "",
    excludeSources = [],
    preferredSource = "auto"
  } = params;
  const excluded = new Set(excludeSources.map((s) => s.toLowerCase().trim()).filter(Boolean));
  const diag = getYtDlpDiagnostics();
  let youtubeFailureReason = "";
  if (!excluded.has("local") && (preferredSource === "auto" || preferredSource === "local")) {
    const localHit = findLocalServerMatch(artist, title);
    if (localHit) {
      return {
        resolvedSource: "local",
        audioUrl: localHit.audioUrl,
        duration: preferredDuration > 45 ? preferredDuration : localHit.duration,
        localServerId: localHit.localServerId
      };
    }
  }
  if (!excluded.has("cache") && (preferredSource === "auto" || preferredSource === "local" || preferredSource === "cache")) {
    const cachedHit = getCachedAudioEntry(artist, title);
    if (cachedHit) {
      return {
        resolvedSource: "cache",
        audioUrl: `/api/audio/stream/${cachedHit.key}`,
        duration: cachedHit.durationSec > 30 ? cachedHit.durationSec : preferredDuration,
        youtubeVideoId: cachedHit.videoId,
        youtubeTitle: cachedHit.ytTitle,
        cacheTrackKey: cachedHit.key
      };
    }
  }
  if (!excluded.has("navidrome") && (preferredSource === "auto" || preferredSource === "navidrome")) {
    const navHit = await findNavidromeMatch(artist, title);
    if (navHit) {
      return {
        resolvedSource: "navidrome",
        audioUrl: navHit.audioUrl,
        duration: navHit.duration > 30 ? navHit.duration : preferredDuration,
        navidromeId: navHit.navidromeId
      };
    }
  }
  const shouldTryYoutube = allowYoutube && !excluded.has("youtube") && (preferredSource === "auto" || preferredSource === "youtube") && !(preferredSource === "auto" && isYouTubeBotBlocked());
  const runYoutubeBranch = async () => {
    if (!shouldTryYoutube) {
      if (!allowYoutube && preferredSource === "auto") {
        youtubeFailureReason = "YouTube-\u0438\u0441\u0442\u043E\u0447\u043D\u0438\u043A \u043E\u0442\u043A\u043B\u044E\u0447\u0451\u043D \u0432 \u043D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0430\u0445";
      } else if (isYouTubeBotBlocked()) {
        youtubeFailureReason = getLastYoutubeError() || "Bot check / Sign in (YouTube \u0442\u0440\u0435\u0431\u0443\u0435\u0442 \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0435\u043D\u0438\u0435 \u0434\u043B\u044F \u043E\u0431\u043B\u0430\u0447\u043D\u043E\u0433\u043E IP)";
      }
      return null;
    }
    const trackKey = normalizeTrackKey(artist, title);
    const existingYt = ytCache[trackKey];
    const cleanExplicitVid = parseYouTubeVideoId(explicitYoutubeVideoId) || "";
    let candidates = existingYt?.candidates || [];
    let primaryVideoId = cleanExplicitVid || existingYt?.videoId;
    let primaryTitle = existingYt?.title || `${artist} \u2014 ${title}`;
    let primaryDuration = existingYt?.durationSec || preferredDuration;
    if (!primaryVideoId) {
      let ytMusicCandidates = await searchYouTubeMusicSongs(artist, title, preferredDuration);
      if (ytMusicCandidates.length === 0) {
        ytMusicCandidates = await searchStudioCandidatesWithYtDlp(artist, title, preferredDuration);
      }
      if (ytMusicCandidates.length > 0) {
        candidates = ytMusicCandidates;
        primaryVideoId = candidates[0].videoId;
        primaryTitle = candidates[0].title;
        primaryDuration = candidates[0].durationSec || preferredDuration;
        ytCache[trackKey] = {
          trackKey,
          videoId: primaryVideoId,
          title: primaryTitle,
          channelTitle: candidates[0].channelTitle,
          durationSec: primaryDuration,
          candidates,
          updatedAt: Date.now()
        };
        void persistYtCache().catch(() => void 0);
      } else {
        const apiYt = await resolveYouTubeForTrack(artist, title);
        if (apiYt?.videoId) {
          primaryVideoId = apiYt.videoId;
          primaryTitle = apiYt.title;
          primaryDuration = apiYt.durationSec || preferredDuration;
          candidates = apiYt.candidates;
        }
      }
    }
    const candidateIds = Array.from(
      new Set([cleanExplicitVid, primaryVideoId, ...candidates.map((c) => c.videoId)].filter(Boolean))
    ).slice(0, 2);
    if (!excluded.has("innertube") && !excluded.has("youtube-proxy")) {
      for (const vid of candidateIds) {
        const reg = await resolveDirectStreamViaInnertube(vid);
        if (reg) {
          const matchedCand = candidates.find((c) => c.videoId === vid);
          const resolvedDur = (reg.durationSec && reg.durationSec > 35 ? reg.durationSec : 0) || (matchedCand?.durationSec && matchedCand.durationSec > 35 ? matchedCand.durationSec : 0) || (primaryDuration > 35 ? primaryDuration : 210);
          bindStreamTrackMetadata(reg.streamId, {
            artist,
            title,
            ytTitle: matchedCand?.title || primaryTitle,
            durationSec: resolvedDur,
            videoId: vid
          });
          triggerBackgroundCacheViaYtDlp({
            artist,
            title,
            expectedDurationSec: preferredDuration,
            explicitVideoId: vid
          });
          return {
            resolvedSource: "youtube",
            audioUrl: `/api/audio/proxy-stream/${reg.streamId}`,
            duration: resolvedDur,
            youtubeVideoId: vid,
            youtubeTitle: matchedCand?.title || primaryTitle,
            youtubeCandidates: candidates
          };
        }
      }
    }
    if (diag.ytdlpInstalled && !excluded.has("youtube-proxy")) {
      const fastYtDlp = await resolveDirectStreamUrlWithYtDlp({
        artist,
        title,
        expectedDurationSec: preferredDuration,
        explicitVideoId: primaryVideoId
      });
      if (fastYtDlp) {
        const reachable = await verifyAudioChunkReachable(fastYtDlp.directUrl, fastYtDlp.httpHeaders);
        if (reachable.ok) {
          const reg = registerProxyStream({
            upstreamUrl: fastYtDlp.directUrl,
            mimeType: fastYtDlp.mimeType,
            userAgent: fastYtDlp.httpHeaders?.userAgent,
            referer: fastYtDlp.httpHeaders?.referer,
            origin: fastYtDlp.httpHeaders?.origin,
            videoId: fastYtDlp.videoId,
            durationSec: fastYtDlp.durationSec,
            boundedRange: fastYtDlp.boundedRange,
            client: "YTDLP"
          });
          if (reg) {
            bindStreamTrackMetadata(reg.streamId, {
              artist,
              title,
              ytTitle: fastYtDlp.ytTitle,
              durationSec: fastYtDlp.durationSec,
              videoId: fastYtDlp.videoId
            });
            triggerBackgroundCacheViaYtDlp({
              artist,
              title,
              expectedDurationSec: preferredDuration,
              explicitVideoId: fastYtDlp.videoId
            });
            return {
              resolvedSource: "youtube",
              audioUrl: `/api/audio/proxy-stream/${reg.streamId}`,
              duration: fastYtDlp.durationSec > 35 ? fastYtDlp.durationSec : preferredDuration,
              youtubeVideoId: fastYtDlp.videoId,
              youtubeTitle: fastYtDlp.ytTitle,
              youtubeCandidates: candidates
            };
          }
        }
      }
    }
    youtubeFailureReason = getLastYoutubeError() || getLastYtDlpError() || (candidateIds.length === 0 ? "\u0422\u0440\u0435\u043A \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D \u043D\u0430 YouTube Music" : "YouTube \u043F\u043E\u0442\u043E\u043A \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D");
    return null;
  };
  const shouldTrySoundCloud = !excluded.has("soundcloud") && (preferredSource === "auto" || preferredSource === "soundcloud");
  const runSoundCloudBranch = async () => {
    if (!shouldTrySoundCloud) return null;
    const scHit = await findBestSoundCloudMatch(artist, title, preferredDuration);
    const minScDur = preferredDuration > 0 && preferredDuration <= 60 ? 35 : 60;
    if (scHit && (scHit.duration > minScDur || preferredSource === "soundcloud")) {
      return {
        resolvedSource: "soundcloud",
        audioUrl: scHit.audioUrl,
        duration: scHit.duration,
        coverUrl: scHit.coverUrl,
        soundcloudId: scHit.soundcloudId,
        cacheTrackKey: scHit.cacheTrackKey
      };
    }
    if (diag.ytdlpInstalled) {
      const scYt = await searchAndCacheSoundCloudViaYtDlp(artist, title, preferredDuration);
      if (scYt && (scYt.durationSec > minScDur || preferredSource === "soundcloud")) {
        return {
          resolvedSource: "soundcloud",
          audioUrl: `/api/audio/stream/${scYt.key}`,
          duration: scYt.durationSec > 35 ? scYt.durationSec : preferredDuration,
          soundcloudId: scYt.key,
          cacheTrackKey: scYt.key
        };
      }
    }
    return null;
  };
  const shouldTryJioSaavn = !excluded.has("jiosaavn") && (preferredSource === "auto" || preferredSource === "jiosaavn");
  const runJioSaavnBranch = async () => {
    if (!shouldTryJioSaavn) return null;
    const jsHit = await findBestJioSaavnMatch(artist, title, preferredDuration);
    if (!jsHit) return null;
    return {
      resolvedSource: "jiosaavn",
      audioUrl: jsHit.audioUrl,
      duration: jsHit.duration,
      coverUrl: jsHit.coverUrl,
      jiosaavnId: jsHit.jiosaavnId
    };
  };
  const shouldTryAudius = !excluded.has("audius") && (preferredSource === "auto" || preferredSource === "audius");
  const runAudiusBranch = async () => {
    if (!shouldTryAudius) return null;
    const audiusHit = await findBestAudiusMatch(artist, title, preferredDuration);
    if (!audiusHit) return null;
    return {
      resolvedSource: "audius",
      audioUrl: audiusHit.audioUrl,
      duration: audiusHit.duration,
      coverUrl: audiusHit.coverUrl || void 0,
      audiusId: audiusHit.audiusId
    };
  };
  const ytPromise = shouldTryYoutube ? withProviderTimeout(runYoutubeBranch(), 9500) : runYoutubeBranch().then(() => null);
  const jsPromise = shouldTryJioSaavn ? withProviderTimeout(runJioSaavnBranch(), 3500) : Promise.resolve(null);
  const scPromise = shouldTrySoundCloud ? withProviderTimeout(runSoundCloudBranch(), 3800) : Promise.resolve(null);
  const audPromise = shouldTryAudius ? withProviderTimeout(runAudiusBranch(), 3200) : Promise.resolve(null);
  const winner = await pickFastPlaybackWinner({
    ytPromise,
    fastFallbacks: preferredSource === "youtube" ? [] : [jsPromise, scPromise],
    audiusPromise: preferredSource === "youtube" ? Promise.resolve(null) : audPromise,
    ytGraceMs: 2600
  });
  if (winner) {
    return {
      ...winner,
      fallbackReason: winner.resolvedSource === "youtube" ? void 0 : youtubeFailureReason || void 0
    };
  }
  if (!excluded.has("preview")) {
    if (previewUrl && isSafeExternalAudioUrl(previewUrl) && !previewUrl.toLowerCase().includes(".m4v")) {
      return {
        resolvedSource: "preview",
        audioUrl: previewUrl,
        duration: 30,
        fallbackReason: youtubeFailureReason || void 0
      };
    }
    const foundPreview = await findBestPreviewMatch(artist, title);
    if (foundPreview) {
      return {
        resolvedSource: "preview",
        audioUrl: foundPreview.previewUrl,
        duration: 30,
        coverUrl: foundPreview.coverUrl,
        fallbackReason: youtubeFailureReason || void 0
      };
    }
  }
  return {
    resolvedSource: "none",
    audioUrl: "",
    duration: 0,
    fallbackReason: youtubeFailureReason || void 0,
    error: `\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043D\u0430\u0439\u0442\u0438 \u0440\u0430\u0431\u043E\u0447\u0438\u0439 \u0430\u0443\u0434\u0438\u043E\u043F\u043E\u0442\u043E\u043A \u0434\u043B\u044F \xAB${title}\xBB`
  };
}
function isTrackAlreadyFullReady(t) {
  return isTrackReadyForInstantPlayback(t);
}
async function prebuildFullWaveTracks(tracks, targetFullCount = 6, options) {
  if (tracks.length === 0) return [];
  const diag = getYtDlpDiagnostics();
  const youtubeUnavailable = !diag.ytdlpInstalled && isYouTubeBotBlocked();
  const upgraded = tracks.map((t) => {
    const cached = getCachedAudioEntry(t.artist, t.title);
    if (cached && cached.durationSec > 45) {
      return {
        ...t,
        resolvedSource: "cache",
        audioUrl: `/api/audio/stream/${cached.key}`,
        duration: cached.durationSec,
        cacheTrackKey: cached.key,
        youtubeVideoId: cached.videoId || t.youtubeVideoId,
        youtubeTitle: cached.ytTitle || t.youtubeTitle
      };
    }
    return t;
  });
  const existingFullCount = upgraded.filter(isTrackAlreadyFullReady).length;
  const desiredReady = Math.min(Math.max(1, targetFullCount), 6);
  if (existingFullCount < desiredReady && (youtubeUnavailable || !diag.ytdlpInstalled)) {
    const targetKey2 = options?.targetArtist ? extractPrimaryArtist(options.targetArtist) : "";
    const unresolvedIndices = [];
    if (targetKey2) {
      for (let i = 0; i < upgraded.length && unresolvedIndices.length < 5; i += 1) {
        if (!isTrackAlreadyFullReady(upgraded[i]) && extractPrimaryArtist(upgraded[i].artist) === targetKey2) {
          unresolvedIndices.push(i);
        }
      }
    }
    for (let i = 0; i < upgraded.length && unresolvedIndices.length < 5; i += 1) {
      if (!isTrackAlreadyFullReady(upgraded[i]) && !unresolvedIndices.includes(i)) {
        unresolvedIndices.push(i);
      }
    }
    if (unresolvedIndices.length > 0) {
      const skipJioSaavn = isRussianTasteDominant(upgraded.slice(0, 8));
      await withProviderTimeout(
        Promise.all(
          unresolvedIndices.map(async (idx) => {
            const item = upgraded[idx];
            const [jsHit, scHit] = await Promise.all([
              skipJioSaavn ? Promise.resolve(null) : withProviderTimeout(findBestJioSaavnMatch(item.artist, item.title, item.duration), 2200),
              withProviderTimeout(findBestSoundCloudMatch(item.artist, item.title, item.duration), 2400)
            ]);
            const chosen = jsHit ? {
              resolvedSource: "jiosaavn",
              audioUrl: jsHit.audioUrl,
              duration: jsHit.duration > 50 ? jsHit.duration : item.duration,
              jiosaavnId: jsHit.jiosaavnId,
              coverUrl: item.coverUrl || jsHit.coverUrl || ""
            } : scHit && scHit.duration > 50 ? {
              resolvedSource: "soundcloud",
              audioUrl: scHit.audioUrl,
              duration: scHit.duration,
              soundcloudId: scHit.soundcloudId,
              cacheTrackKey: scHit.cacheTrackKey,
              coverUrl: item.coverUrl || scHit.coverUrl || ""
            } : null;
            if (chosen) {
              upgraded[idx] = { ...item, ...chosen };
            }
          })
        ),
        2500
      );
    }
  }
  if (options?.preserveOrder) {
    return prioritizeReadyWaveTracks(upgraded.slice(0, 35), options?.targetArtist);
  }
  const targetKey = options?.targetArtist ? extractPrimaryArtist(options.targetArtist) : "";
  if (targetKey) {
    const targetTracks = upgraded.filter((t) => extractPrimaryArtist(t.artist) === targetKey);
    const otherTracks = upgraded.filter((t) => extractPrimaryArtist(t.artist) !== targetKey);
    const fullTarget = targetTracks.filter(isTrackAlreadyFullReady);
    const restTarget = targetTracks.filter((t) => !isTrackAlreadyFullReady(t));
    const head = [...fullTarget, ...restTarget].slice(0, 2);
    const tailTarget = [...fullTarget, ...restTarget].slice(2);
    const fullOthers = otherTracks.filter(isTrackAlreadyFullReady);
    const restOthers = otherTracks.filter((t) => !isTrackAlreadyFullReady(t));
    return prioritizeReadyWaveTracks(
      [...head, ...fullOthers, ...tailTarget, ...restOthers].slice(0, 35),
      options?.targetArtist
    );
  }
  const fullTracks = upgraded.filter(isTrackAlreadyFullReady);
  const restTracks = upgraded.filter((t) => !isTrackAlreadyFullReady(t));
  return [...fullTracks, ...restTracks].slice(0, 35);
}
async function prefetchAudioHead(params) {
  const key = normalizeTrackKey(params.artist, params.title);
  if (!key) return { warmed: false, resolvedSource: "none" };
  const existingCached = getCachedAudioEntry(params.artist, params.title);
  if (existingCached) {
    return { warmed: true, resolvedSource: "cache" };
  }
  const existingInflight = inflightHeadPrefetch.get(key);
  if (existingInflight) return existingInflight;
  const task = (async () => {
    try {
      const resolved = await resolveUnifiedPlaybackTrack({
        artist: params.artist,
        title: params.title,
        previewUrl: params.previewUrl || "",
        preferredDuration: typeof params.duration === "number" ? params.duration : 180,
        allowYoutube: params.allowYoutube !== false,
        youtubeVideoId: params.youtubeVideoId,
        preferredSource: "auto"
      });
      if (resolved.resolvedSource === "cache" || resolved.resolvedSource === "local") {
        return { warmed: true, resolvedSource: resolved.resolvedSource };
      }
      if (resolved.audioUrl.startsWith("/api/audio/proxy-stream/")) {
        const streamId = resolved.audioUrl.replace("/api/audio/proxy-stream/", "").trim();
        const { getRegisteredProxyStream: getRegisteredProxyStream2 } = await Promise.resolve().then(() => (init_innertubeService(), innertubeService_exports));
        const entry = getRegisteredProxyStream2(streamId);
        if (entry) {
          const cacheKey = entry.videoId ? `yt:${entry.videoId}:${entry.mimeType || "audio/mp4"}` : `url:${entry.upstreamUrl}`;
          const ramEntry = getOrCreateRamEntry(
            cacheKey,
            entry.mimeType || "audio/mp4",
            streamTrackMetaMap.get(streamId)
          );
          if (!ramEntry.blocks.has(0)) {
            const controllers = /* @__PURE__ */ new Set();
            const chunk = await fetchUpstreamChunkBytes(
              entry.upstreamUrl,
              0,
              CHUNK_CACHE_BLOCK_SIZE - 1,
              {
                userAgent: entry.userAgent,
                referer: entry.referer,
                origin: entry.origin
              },
              controllers,
              6e3
            );
            if (chunk.ok && chunk.buffer.byteLength > 0) {
              const parsedCR = parseContentRangeHeader(chunk.contentRange);
              if (parsedCR?.total) ramEntry.totalSize = parsedCR.total;
              storeChunkBufferIntoRamBlocks(ramEntry, 0, chunk.buffer);
              return { warmed: true, resolvedSource: resolved.resolvedSource };
            }
          } else {
            return { warmed: true, resolvedSource: resolved.resolvedSource };
          }
        }
      }
      return { warmed: resolved.resolvedSource !== "none", resolvedSource: resolved.resolvedSource };
    } catch {
      return { warmed: false, resolvedSource: "none" };
    } finally {
      inflightHeadPrefetch.delete(key);
    }
  })();
  inflightHeadPrefetch.set(key, task);
  return task;
}

// server.ts
init_innertubeService();

// src/server/libraryStorage.ts
import fs5 from "node:fs";
import fsp4 from "node:fs/promises";
import path5 from "node:path";

// src/utils/libraryMerge.ts
function sanitizeTrackForPersistence(track) {
  const clean = { ...track };
  if (clean.audioUrl && (clean.audioUrl.startsWith("blob:") || clean.audioUrl.startsWith("/api/audio/proxy-stream"))) {
    clean.audioUrl = "";
    if (clean.resolvedSource === "youtube") {
      clean.resolvedSource = void 0;
    }
  }
  return clean;
}
function dedupTracks(tracks) {
  const seen = /* @__PURE__ */ new Set();
  const out = [];
  for (const t of tracks) {
    if (!t || !t.id || seen.has(t.id)) continue;
    seen.add(t.id);
    out.push(sanitizeTrackForPersistence(t));
  }
  return out;
}
function dedupById(items) {
  const seen = /* @__PURE__ */ new Set();
  const out = [];
  for (const item of items) {
    if (!item || !item.id || seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
  }
  return out;
}
function mergeLibrarySnapshots(primary, secondary) {
  const a = primary || {};
  const b = secondary || {};
  const likedTracks = dedupTracks([...a.likedTracks || [], ...b.likedTracks || []]);
  const dislikedSet = /* @__PURE__ */ new Set([...a.dislikedIds || [], ...b.dislikedIds || []]);
  for (const liked of likedTracks) {
    dislikedSet.delete(liked.id);
  }
  const playlistMap = /* @__PURE__ */ new Map();
  for (const pl of [...b.playlists || [], ...a.playlists || []]) {
    if (!pl || !pl.id) continue;
    const prev = playlistMap.get(pl.id);
    if (!prev || (pl.updatedAt || 0) >= (prev.updatedAt || 0)) {
      playlistMap.set(pl.id, {
        ...pl,
        tracks: pl.tracks ? pl.tracks.map(sanitizeTrackForPersistence) : void 0
      });
    }
  }
  const playlists = Array.from(playlistMap.values()).sort(
    (x, y) => (y.updatedAt || 0) - (x.updatedAt || 0)
  );
  const savedAlbums = dedupById([...a.savedAlbums || [], ...b.savedAlbums || []]);
  const savedArtists = dedupById([...a.savedArtists || [], ...b.savedArtists || []]);
  const historyMap = /* @__PURE__ */ new Map();
  const sortedHistory = [...a.history || [], ...b.history || []].sort(
    (x, y) => (y.playedAt || 0) - (x.playedAt || 0)
  );
  for (const h of sortedHistory) {
    if (!h?.track?.id) continue;
    if (!historyMap.has(h.track.id)) {
      historyMap.set(h.track.id, {
        ...h,
        track: sanitizeTrackForPersistence(h.track)
      });
    }
  }
  const history = Array.from(historyMap.values()).slice(0, 150);
  const podcastMap = /* @__PURE__ */ new Map();
  for (const pp of [...b.podcastProgress || [], ...a.podcastProgress || []]) {
    if (!pp?.episodeId) continue;
    const prev = podcastMap.get(pp.episodeId);
    if (!prev || (pp.updatedAt || 0) >= (prev.updatedAt || 0)) {
      podcastMap.set(pp.episodeId, pp);
    }
  }
  const bookmarkMap = /* @__PURE__ */ new Map();
  for (const cb of [...b.concertBookmarks || [], ...a.concertBookmarks || []]) {
    if (!cb?.concertId) continue;
    const prev = bookmarkMap.get(cb.concertId);
    if (!prev || (cb.updatedAt || 0) >= (prev.updatedAt || 0)) {
      bookmarkMap.set(cb.concertId, cb);
    }
  }
  const searchSet = /* @__PURE__ */ new Set();
  const searchHistory = [];
  for (const q of [...a.searchHistory || [], ...b.searchHistory || []]) {
    const clean = typeof q === "string" ? q.trim() : "";
    if (!clean || searchSet.has(clean)) continue;
    searchSet.add(clean);
    searchHistory.push(clean);
    if (searchHistory.length >= 25) break;
  }
  return {
    version: 1,
    updatedAt: Math.max(a.updatedAt || 0, b.updatedAt || 0, Date.now()),
    likedTracks,
    dislikedIds: Array.from(dislikedSet),
    playlists,
    savedAlbums,
    savedArtists,
    history,
    podcastProgress: Array.from(podcastMap.values()),
    concertBookmarks: Array.from(bookmarkMap.values()),
    searchHistory,
    waveSettings: a.waveSettings || b.waveSettings,
    eqSettings: a.eqSettings || b.eqSettings,
    appSettings: a.appSettings || b.appSettings
  };
}

// src/server/libraryStorage.ts
var DATA_DIR4 = process.env.APP_DATA_DIR || path5.resolve(process.cwd(), ".data");
var LIBRARY_FILE = path5.join(DATA_DIR4, "library.json");
function createEmptySnapshot() {
  return {
    version: 1,
    updatedAt: 0,
    likedTracks: [],
    dislikedIds: [],
    playlists: [],
    savedAlbums: [],
    savedArtists: [],
    history: [],
    podcastProgress: [],
    concertBookmarks: [],
    searchHistory: []
  };
}
var memorySnapshot = createEmptySnapshot();
var initialized = false;
var writeQueue = Promise.resolve();
async function ensureDir() {
  await fsp4.mkdir(DATA_DIR4, { recursive: true });
}
function enqueueDiskWrite(snapshotToPersist) {
  const payload = JSON.stringify(snapshotToPersist, null, 2);
  writeQueue = writeQueue.catch(() => void 0).then(async () => {
    await ensureDir();
    const tmpFile = `${LIBRARY_FILE}.${process.pid}.${Date.now()}.tmp`;
    await fsp4.writeFile(tmpFile, payload, "utf8");
    await fsp4.rename(tmpFile, LIBRARY_FILE);
  });
  return writeQueue;
}
async function initLibraryStorage() {
  if (initialized) return memorySnapshot;
  try {
    await ensureDir();
    if (fs5.existsSync(LIBRARY_FILE)) {
      const raw = await fsp4.readFile(LIBRARY_FILE, "utf8");
      if (raw.trim()) {
        const parsed = JSON.parse(raw);
        memorySnapshot = mergeLibrarySnapshots(parsed, createEmptySnapshot());
      }
    }
  } catch (err) {
    console.warn("[libraryStorage] Failed to load library.json, starting fresh:", err);
    memorySnapshot = createEmptySnapshot();
  }
  initialized = true;
  return memorySnapshot;
}
function getLibrarySnapshot() {
  return memorySnapshot;
}
async function saveFullLibrarySnapshot(incoming, mode = "merge") {
  await initLibraryStorage();
  if (mode === "replace") {
    memorySnapshot = mergeLibrarySnapshots(incoming, createEmptySnapshot());
  } else {
    memorySnapshot = mergeLibrarySnapshots(incoming, memorySnapshot);
  }
  await enqueueDiskWrite(memorySnapshot);
  return memorySnapshot;
}
async function upsertLikeOnServer(params) {
  await initLibraryStorage();
  const cleanTrack = sanitizeTrackForPersistence(params.track);
  const prevLiked = memorySnapshot.likedTracks.filter((t) => t.id !== cleanTrack.id);
  const nextLiked = params.liked ? [cleanTrack, ...prevLiked] : prevLiked;
  const nextDisliked = params.liked ? memorySnapshot.dislikedIds.filter((id) => id !== cleanTrack.id) : memorySnapshot.dislikedIds;
  memorySnapshot = {
    ...memorySnapshot,
    updatedAt: Date.now(),
    likedTracks: nextLiked,
    dislikedIds: nextDisliked
  };
  await enqueueDiskWrite(memorySnapshot);
  return memorySnapshot;
}
async function updatePlaylistsOnServer(playlists) {
  await initLibraryStorage();
  const sanitized = playlists.filter((pl) => pl && typeof pl.id === "string" && pl.id.trim().length > 0).map((pl) => ({
    ...pl,
    tracks: pl.tracks ? pl.tracks.map(sanitizeTrackForPersistence) : void 0
  }));
  memorySnapshot = {
    ...memorySnapshot,
    updatedAt: Date.now(),
    playlists: sanitized
  };
  await enqueueDiskWrite(memorySnapshot);
  return memorySnapshot;
}
async function recordHistoryOnServer(entry) {
  await initLibraryStorage();
  if (!entry?.track?.id) return memorySnapshot;
  const cleanEntry = {
    id: entry.id || `hist-${Date.now()}`,
    track: sanitizeTrackForPersistence(entry.track),
    playedAt: entry.playedAt || Date.now()
  };
  const nextHistory = [
    cleanEntry,
    ...memorySnapshot.history.filter((h) => h.track?.id !== cleanEntry.track.id)
  ].slice(0, 150);
  memorySnapshot = {
    ...memorySnapshot,
    updatedAt: Date.now(),
    history: nextHistory
  };
  await enqueueDiskWrite(memorySnapshot);
  return memorySnapshot;
}
async function updateSettingsOnServer(partial) {
  await initLibraryStorage();
  memorySnapshot = {
    ...memorySnapshot,
    updatedAt: Date.now(),
    ...partial.waveSettings ? { waveSettings: partial.waveSettings } : {},
    ...partial.eqSettings ? { eqSettings: partial.eqSettings } : {},
    ...partial.appSettings ? { appSettings: partial.appSettings } : {}
  };
  await enqueueDiskWrite(memorySnapshot);
  return memorySnapshot;
}

// server.ts
var app = express();
var PORT = Number(process.env.PORT) || 3e3;
app.use(express.json({ limit: "2mb" }));
async function fetchJson(url, timeoutMs = 4500) {
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        "User-Agent": "SutemiMusicLocalClient/1.0",
        Accept: "application/json"
      }
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}
function normalizeDeezerTrack(raw) {
  const title = raw.title || "\u0411\u0435\u0437 \u043D\u0430\u0437\u0432\u0430\u043D\u0438\u044F";
  const artist = raw.artist?.name || "\u041D\u0435\u0438\u0437\u0432\u0435\u0441\u0442\u043D\u044B\u0439 \u0430\u0440\u0442\u0438\u0441\u0442";
  return {
    id: `dz-${raw.id}`,
    title,
    artist,
    artistId: raw.artist?.id ? `dz-art-${raw.artist.id}` : void 0,
    album: raw.album?.title,
    albumId: raw.album?.id ? `dz-alb-${raw.album.id}` : void 0,
    duration: raw.duration || 30,
    coverUrl: raw.album?.cover_big || raw.album?.cover_xl || raw.album?.cover_medium || raw.artist?.picture_big || raw.artist?.picture_xl || "",
    audioUrl: raw.preview || "",
    previewUrl: raw.preview || "",
    source: "deezer",
    explicit: Boolean(raw.explicit_lyrics),
    palette: extractPaletteFromTrack(title, artist)
  };
}
function normalizeItunesTrack(raw) {
  if (!raw.trackId || !raw.trackName) return null;
  if (raw.previewUrl && raw.previewUrl.toLowerCase().includes(".m4v")) return null;
  const title = raw.trackName;
  const artist = raw.artistName || "\u041D\u0435\u0438\u0437\u0432\u0435\u0441\u0442\u043D\u044B\u0439 \u0430\u0440\u0442\u0438\u0441\u0442";
  const hiResArt = raw.artworkUrl100 ? raw.artworkUrl100.replace("100x100bb", "600x600bb") : "";
  return {
    id: `it-${raw.trackId}`,
    title,
    artist,
    artistId: raw.artistId ? `it-art-${raw.artistId}` : void 0,
    album: raw.collectionName,
    albumId: raw.collectionId ? `it-alb-${raw.collectionId}` : void 0,
    duration: raw.trackTimeMillis ? Math.round(raw.trackTimeMillis / 1e3) : 30,
    coverUrl: hiResArt,
    audioUrl: raw.previewUrl || "",
    previewUrl: raw.previewUrl || "",
    source: "itunes",
    explicit: raw.trackExplicitness === "explicit",
    genre: raw.primaryGenreName,
    year: raw.releaseDate ? Number(raw.releaseDate.slice(0, 4)) : void 0,
    palette: extractPaletteFromTrack(title, artist)
  };
}
app.get("/api/music/search", async (req, res) => {
  const q = String(req.query.q || "").trim();
  if (!q) {
    res.json({ tracks: [], artists: [], albums: [], playlists: [] });
    return;
  }
  const encoded = encodeURIComponent(q);
  const [dzTracks, dzArtists, dzAlbums, dzPlaylists, itTracks, ytmTracks, scTracks, audiusTracks] = await Promise.all([
    fetchJson(`https://api.deezer.com/search/track?q=${encoded}&limit=20`),
    fetchJson(`https://api.deezer.com/search/artist?q=${encoded}&limit=10`),
    fetchJson(`https://api.deezer.com/search/album?q=${encoded}&limit=12`),
    fetchJson(`https://api.deezer.com/search/playlist?q=${encoded}&limit=10`),
    fetchJson(
      `https://itunes.apple.com/search?term=${encoded}&country=ru&media=music&entity=song&limit=15`
    ),
    searchYouTubeMusicCatalog(q, 12).catch(() => []),
    searchSoundCloudTracks(q, 8).catch(() => []),
    searchAudiusTracks(q, 6).catch(() => [])
  ]);
  const tracksFromDz = (dzTracks?.data || []).map(normalizeDeezerTrack);
  const tracksFromIt = (itTracks?.results || []).map(normalizeItunesTrack).filter((t) => t !== null);
  const qLower = q.toLowerCase();
  const localMatches = getIndexedLocalTracks().filter(
    (t) => t.title.toLowerCase().includes(qLower) || t.artist.toLowerCase().includes(qLower)
  );
  const seen = /* @__PURE__ */ new Set();
  const tracks = [];
  for (const rawTrack of [
    ...localMatches,
    ...ytmTracks,
    ...tracksFromDz,
    ...tracksFromIt,
    ...scTracks,
    ...audiusTracks
  ]) {
    if (isGenericStockTrack(rawTrack)) continue;
    const key = normalizeTrackKey(rawTrack.artist, rawTrack.title);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    tracks.push({
      ...rawTrack,
      coverUrl: rawTrack.coverUrl ? upgradeArtworkUrl(rawTrack.coverUrl) : ""
    });
  }
  const artists = (dzArtists?.data || []).map((a) => ({
    id: `dz-art-${a.id}`,
    name: a.name,
    pictureUrl: a.picture_xl || a.picture_medium || "",
    fansCount: a.nb_fan
  }));
  const albums = (dzAlbums?.data || []).map((al) => ({
    id: `dz-alb-${al.id}`,
    title: al.title,
    artist: al.artist?.name || "\u0421\u0431\u043E\u0440\u043D\u0438\u043A",
    artistId: al.artist?.id ? `dz-art-${al.artist.id}` : void 0,
    coverUrl: al.cover_xl || al.cover_medium || "",
    releaseDate: al.release_date,
    year: al.release_date ? Number(al.release_date.slice(0, 4)) : void 0,
    tracksCount: al.nb_tracks
  }));
  const playlists = (dzPlaylists?.data || []).map((pl) => ({
    id: `dz-pl-${pl.id}`,
    title: pl.title,
    description: pl.user?.name ? `\u041F\u043E\u0434\u0431\u043E\u0440\u043A\u0430 \u043E\u0442 ${pl.user.name}` : "\u0420\u0435\u0434\u0430\u043A\u0446\u0438\u043E\u043D\u043D\u044B\u0439 \u043F\u043B\u0435\u0439\u043B\u0438\u0441\u0442",
    coverUrl: pl.picture_xl || pl.picture_medium || "",
    trackIds: [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
    isSystem: true,
    likesCount: (pl.nb_tracks || 15) * 124
  }));
  res.json({ tracks, artists, albums, playlists });
});
app.get("/api/music/charts", async (_req, res) => {
  const [data, ytmChartTracks] = await Promise.all([
    fetchJson("https://api.deezer.com/chart/0?limit=24"),
    getYouTubeMusicCharts(20).catch(() => [])
  ]);
  const seenChartKeys = /* @__PURE__ */ new Set();
  const chart = [];
  for (const [idx, raw] of (data?.tracks?.data || []).entries()) {
    const track = normalizeDeezerTrack(raw);
    const key = normalizeTrackKey(track.artist, track.title);
    if (!key || seenChartKeys.has(key)) continue;
    seenChartKeys.add(key);
    chart.push({
      position: raw.position || chart.length + 1,
      delta: idx % 3 === 0 ? 0 : idx % 2 === 0 ? 1 : -1,
      track
    });
  }
  for (const ytTrack of ytmChartTracks) {
    if (chart.length >= 25) break;
    const key = normalizeTrackKey(ytTrack.artist, ytTrack.title);
    if (!key || seenChartKeys.has(key)) continue;
    seenChartKeys.add(key);
    chart.push({
      position: chart.length + 1,
      delta: 1,
      track: ytTrack
    });
  }
  const albums = (data?.albums?.data || []).map((al) => ({
    id: `dz-alb-${al.id}`,
    title: al.title,
    artist: al.artist?.name || "\u0418\u0441\u043F\u043E\u043B\u043D\u0438\u0442\u0435\u043B\u044C",
    artistId: al.artist?.id ? `dz-art-${al.artist.id}` : void 0,
    coverUrl: al.cover_big || al.cover_xl || al.cover_medium || "",
    releaseDate: al.release_date,
    year: al.release_date ? Number(al.release_date.slice(0, 4)) : 2026,
    tracksCount: al.nb_tracks
  }));
  const playlists = (data?.playlists?.data || []).map((pl) => ({
    id: `dz-pl-${pl.id}`,
    title: pl.title,
    description: pl.user?.name ? `\u041F\u043B\u0435\u0439\u043B\u0438\u0441\u0442 \xB7 ${pl.user.name}` : "\u0427\u0430\u0440\u0442 \u043F\u043E\u0434\u0431\u043E\u0440\u043A\u0430",
    coverUrl: pl.picture_big || pl.picture_xl || pl.picture_medium || "",
    trackIds: [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
    isSystem: true,
    likesCount: (pl.nb_tracks || 20) * 340
  }));
  res.json({ chart, albums, playlists });
});
app.get("/api/music/artist", async (req, res) => {
  const rawId = String(req.query.id || "").trim();
  const rawName = String(req.query.name || "").trim();
  let dzArtistId = rawId.startsWith("dz-art-") ? rawId.replace("dz-art-", "") : /^\d+$/.test(rawId) ? rawId : "";
  if (!dzArtistId && rawName) {
    const search = await fetchJson(
      `https://api.deezer.com/search/artist?q=${encodeURIComponent(rawName)}&limit=1`
    );
    if (search?.data?.[0]?.id) {
      dzArtistId = String(search.data[0].id);
    }
  }
  if (dzArtistId) {
    const [artistInfo, topRes, albumsRes, relatedRes] = await Promise.all([
      fetchJson(`https://api.deezer.com/artist/${dzArtistId}`),
      fetchJson(`https://api.deezer.com/artist/${dzArtistId}/top?limit=25`),
      fetchJson(`https://api.deezer.com/artist/${dzArtistId}/albums?limit=12`),
      fetchJson(`https://api.deezer.com/artist/${dzArtistId}/related?limit=10`)
    ]);
    if (artistInfo) {
      const artist = {
        id: `dz-art-${artistInfo.id}`,
        name: artistInfo.name,
        pictureUrl: artistInfo.picture_xl || artistInfo.picture_medium || "",
        fansCount: artistInfo.nb_fan,
        topTracks: (topRes?.data || []).map(normalizeDeezerTrack),
        albums: (albumsRes?.data || []).map((al) => ({
          id: `dz-alb-${al.id}`,
          title: al.title,
          artist: artistInfo.name,
          artistId: `dz-art-${artistInfo.id}`,
          coverUrl: al.cover_xl || al.cover_medium || "",
          releaseDate: al.release_date,
          year: al.release_date ? Number(al.release_date.slice(0, 4)) : void 0
        })),
        relatedArtists: (relatedRes?.data || []).map((rel) => ({
          id: `dz-art-${rel.id}`,
          name: rel.name,
          pictureUrl: rel.picture_xl || rel.picture_medium || "",
          fansCount: rel.nb_fan
        }))
      };
      res.json({ artist });
      return;
    }
  }
  if (rawName) {
    const itRes = await fetchJson(
      `https://itunes.apple.com/search?term=${encodeURIComponent(rawName)}&country=ru&media=music&entity=song&limit=15`
    );
    const tracks = (itRes?.results || []).map(normalizeItunesTrack).filter((t) => t !== null);
    res.json({
      artist: {
        id: rawId || `art-${rawName}`,
        name: rawName,
        pictureUrl: tracks[0]?.coverUrl || "",
        topTracks: tracks,
        albums: [],
        relatedArtists: []
      }
    });
    return;
  }
  res.json({ artist: null });
});
app.get("/api/music/album", async (req, res) => {
  const rawId = String(req.query.id || "").trim();
  if (rawId.startsWith("dz-alb-")) {
    const dzId = rawId.replace("dz-alb-", "");
    const rawAlbum = await fetchJson(`https://api.deezer.com/album/${dzId}`);
    if (rawAlbum) {
      const cover = rawAlbum.cover_xl || rawAlbum.cover_medium || "";
      const tracks = (rawAlbum.tracks?.data || []).map((t) => ({
        ...normalizeDeezerTrack(t),
        coverUrl: t.album?.cover_xl || cover,
        album: rawAlbum.title,
        albumId: rawId
      }));
      const album = {
        id: rawId,
        title: rawAlbum.title,
        artist: rawAlbum.artist?.name || tracks[0]?.artist || "\u0418\u0441\u043F\u043E\u043B\u043D\u0438\u0442\u0435\u043B\u044C",
        artistId: rawAlbum.artist?.id ? `dz-art-${rawAlbum.artist.id}` : void 0,
        coverUrl: cover,
        releaseDate: rawAlbum.release_date,
        year: rawAlbum.release_date ? Number(rawAlbum.release_date.slice(0, 4)) : void 0,
        genre: rawAlbum.genres?.data?.[0]?.name,
        tracksCount: tracks.length,
        tracks
      };
      res.json({ album });
      return;
    }
  }
  res.json({ album: null });
});
app.get("/api/music/playlist", async (req, res) => {
  const rawId = String(req.query.id || "").trim();
  if (rawId.startsWith("dz-pl-")) {
    const dzId = rawId.replace("dz-pl-", "");
    const rawPl = await fetchJson(`https://api.deezer.com/playlist/${dzId}`);
    if (rawPl) {
      const tracks = (rawPl.tracks?.data || []).map(normalizeDeezerTrack);
      res.json({
        playlist: {
          id: rawId,
          title: rawPl.title,
          description: rawPl.description || "",
          coverUrl: rawPl.picture_xl || rawPl.picture_medium || "",
          trackIds: tracks.map((t) => t.id),
          tracks,
          createdAt: Date.now(),
          updatedAt: Date.now(),
          isSystem: true
        }
      });
      return;
    }
  }
  res.json({ playlist: null });
});
var serverRotorSessions = /* @__PURE__ */ new Map();
function recordServerRotorFeedback(sessionId, stationId, type, artist, playedSec = 0) {
  if (!sessionId) return;
  let session = serverRotorSessions.get(sessionId);
  if (!session) {
    if (serverRotorSessions.size > 100) {
      const oldestKey = serverRotorSessions.keys().next().value;
      if (oldestKey) serverRotorSessions.delete(oldestKey);
    }
    session = { stationId, artistAffinity: {}, updatedAt: Date.now() };
    serverRotorSessions.set(sessionId, session);
  }
  session.updatedAt = Date.now();
  const artistKey = artist ? extractPrimaryArtist(artist) : "";
  if (!artistKey) return;
  const cur = session.artistAffinity[artistKey] || 0;
  if (type === "like") session.artistAffinity[artistKey] = Math.min(8, cur + 3);
  else if (type === "trackFinished") session.artistAffinity[artistKey] = Math.min(8, cur + 1);
  else if (type === "skip") {
    session.artistAffinity[artistKey] = Math.max(-8, cur - (playedSec < 25 ? 2 : 1));
  } else if (type === "dislike") {
    session.artistAffinity[artistKey] = Math.max(-8, cur - 5);
  }
}
app.post("/api/rotor/feedback", (req, res) => {
  try {
    const body = req.body;
    const sessionId = String(body.sessionId || "").trim();
    const stationId = String(body.stationId || "user:onyourwave").trim();
    const type = String(body.type || "trackStarted").trim();
    const artist = typeof body.artist === "string" ? body.artist : "";
    const playedSec = Number(body.totalPlayedSeconds || 0);
    if (sessionId) {
      recordServerRotorFeedback(sessionId, stationId, type, artist, playedSec);
    }
    res.json({ ok: true, sessionId, stationId, receivedAt: Date.now() });
  } catch {
    res.status(400).json({ ok: false });
  }
});
app.get("/api/music/wave", async (req, res) => {
  try {
    let withWaveTimeout2 = function(promise, ms, fallback) {
      let timer;
      return Promise.race([
        promise.catch(() => fallback),
        new Promise((resolve) => {
          timer = setTimeout(() => resolve(fallback), ms);
        })
      ]).finally(() => {
        if (timer) clearTimeout(timer);
      });
    };
    var withWaveTimeout = withWaveTimeout2;
    const q = String(req.query.q || "indie pop").trim();
    const artistName = String(req.query.artist || "").trim();
    const waveId = String(req.query.waveId || "my-wave").trim();
    const sessionId = String(req.query.sessionId || "").trim();
    const rawLang = String(req.query.language || "any").trim();
    const language = rawLang === "russian" || rawLang === "foreign" ? rawLang : "any";
    const mode = String(req.query.mode || "mix").trim() === "shake" ? "shake" : "mix";
    const rawDiversity = String(req.query.diversity || "default").trim();
    const diversity = rawDiversity === "favorite" || rawDiversity === "discover" || rawDiversity === "popular" ? rawDiversity : "default";
    const moodEnergy = String(req.query.moodEnergy || "all").trim();
    const rawSeeds = parsePipeOrCommaList(String(req.query.seeds || ""), 10);
    const excludeItems = parsePipeOrCommaList(String(req.query.exclude || ""), 160).map(
      (s) => s.toLowerCase()
    );
    const excludeSet = new Set(excludeItems);
    const serverSession = sessionId ? serverRotorSessions.get(sessionId) : void 0;
    const clientExcludedArtists = parsePipeOrCommaList(
      String(req.query.excludeArtists || ""),
      20
    ).map((a) => extractPrimaryArtist(a));
    const clientBoostArtists = parsePipeOrCommaList(
      String(req.query.boostArtists || ""),
      8
    );
    const excludedArtistSet = new Set(clientExcludedArtists.filter(Boolean));
    const serverBoostArtists = [];
    if (serverSession) {
      for (const [art, score] of Object.entries(serverSession.artistAffinity)) {
        if (score <= -2) excludedArtistSet.add(art);
        else if (score >= 2) serverBoostArtists.push(art);
      }
    }
    const boostArtists = Array.from(/* @__PURE__ */ new Set([...clientBoostArtists, ...serverBoostArtists])).slice(
      0,
      4
    );
    const isArtistWave = Boolean(artistName);
    const presetAnchors = pickPresetAnchorArtists(waveId, language, 4);
    const tasteProbe = [...rawSeeds.map((s) => ({ artist: s, title: q })), { artist: artistName, title: q }];
    const russianDominant = language === "russian" || isRussianTasteDominant(tasteProbe);
    const allowAudius = !isArtistWave && !russianDominant && (presetAnchors.allowAudius || /phonk|ambient|lofi|instrumental|electronic/i.test(q));
    const effectiveSeeds = isArtistWave ? [artistName] : diversity === "discover" ? shuffleArray(Array.from(/* @__PURE__ */ new Set([...presetAnchors.anchors]))).slice(0, 4) : rawSeeds.length > 0 || boostArtists.length > 0 ? shuffleArray(
      Array.from(/* @__PURE__ */ new Set([...boostArtists, ...rawSeeds, ...presetAnchors.anchors]))
    ).filter((s) => !excludedArtistSet.has(extractPrimaryArtist(s))).slice(0, 4) : presetAnchors.anchors;
    const effectiveSeedList = effectiveSeeds.length > 0 ? effectiveSeeds : presetAnchors.anchors;
    const favoriteBucket = [];
    const relatedBucket = [];
    const freshBucket = [];
    async function fetchArtistBranch(name, pushToFavorite) {
      const cleanName = cleanSoundCloudArtist(name) || name;
      const [dzArtistRes, ytmHits, ytmRadio, scSelf, jsSelf] = await Promise.all([
        fetchJson(
          `https://api.deezer.com/search/artist?q=${encodeURIComponent(cleanName)}&limit=1`,
          3e3
        ),
        withWaveTimeout2(
          searchYouTubeMusicCatalog(cleanName, isArtistWave ? 10 : 6),
          3200,
          []
        ),
        withWaveTimeout2(
          getYouTubeMusicRadioTracks(cleanName, isArtistWave ? 14 : 8),
          3200,
          []
        ),
        withWaveTimeout2(
          searchSoundCloudTracksByArtist(cleanName, isArtistWave ? 10 : 6),
          3e3,
          []
        ),
        russianDominant ? Promise.resolve([]) : withWaveTimeout2(
          searchJioSaavnTracksByArtist(cleanName, isArtistWave ? 10 : 5),
          2800,
          []
        )
      ]);
      const matchedYtmHits = ytmHits.filter((t) => artistMatchesTargetLoose(t.artist, cleanName));
      const matchedYtmRadio = ytmRadio.filter((t) => {
        if (artistMatchesTargetLoose(t.artist, cleanName)) return true;
        return !artistMatchesTargetLoose(t.title, cleanName);
      });
      const targetBucket = pushToFavorite ? favoriteBucket : relatedBucket;
      targetBucket.push(...matchedYtmHits, ...scSelf, ...jsSelf);
      relatedBucket.push(...matchedYtmRadio);
      const dzId = dzArtistRes?.data?.[0]?.id;
      const scRelatedPromise = scSelf[0]?.title || cleanName ? withWaveTimeout2(
        getSoundCloudRelatedTracks(cleanName, scSelf[0]?.title || "", 8),
        2400,
        []
      ) : Promise.resolve([]);
      if (!dzId) {
        relatedBucket.push(...await scRelatedPromise);
        return;
      }
      const [scRelated, top, related] = await Promise.all([
        scRelatedPromise,
        fetchJson(
          `https://api.deezer.com/artist/${dzId}/top?limit=12`,
          2800
        ),
        fetchJson(
          `https://api.deezer.com/artist/${dzId}/related?limit=6`,
          2800
        )
      ]);
      relatedBucket.push(...scRelated);
      targetBucket.push(...(top?.data || []).map(normalizeDeezerTrack));
      const relArtists = shuffleArray(related?.data || []).slice(0, 2);
      const relBatches = await withWaveTimeout2(
        Promise.all(
          relArtists.map(async (rel) => {
            const [relTop, relYtm, relSc] = await Promise.all([
              fetchJson(
                `https://api.deezer.com/artist/${rel.id}/top?limit=6`,
                1800
              ),
              withWaveTimeout2(searchYouTubeMusicCatalog(rel.name, 5), 1800, []),
              withWaveTimeout2(searchSoundCloudTracksByArtist(rel.name, 5), 1800, [])
            ]);
            return [...relYtm, ...relSc, ...(relTop?.data || []).map(normalizeDeezerTrack)];
          })
        ),
        2e3,
        []
      );
      for (const relItems of relBatches) {
        relatedBucket.push(...relItems);
      }
    }
    async function fetchSearchBranch(term, bucket) {
      const encoded = encodeURIComponent(term);
      const termWantsRemix = /remix|slowed|mashup/i.test(term);
      const [dz, ytm, sc, js, aud] = await Promise.all([
        fetchJson(
          `https://api.deezer.com/search/track?q=${encoded}&limit=24`,
          2500
        ),
        withWaveTimeout2(searchYouTubeMusicCatalog(term, 12), 2600, []),
        withWaveTimeout2(searchSoundCloudTracks(term, 10), 2500, []),
        russianDominant ? Promise.resolve([]) : withWaveTimeout2(searchJioSaavnTracks(term, 8), 2200, []),
        allowAudius ? withWaveTimeout2(searchAudiusTracks(term, 6), 2200, []) : Promise.resolve([])
      ]);
      const merged = [
        ...ytm,
        ...sc,
        ...js,
        ...aud,
        ...(dz?.data || []).map(normalizeDeezerTrack)
      ].filter((t) => {
        if (isGenericStockTrack(t)) return false;
        if (!termWantsRemix && /\b(remix|slowed|sped\s*up|reverb|nightcore|8d)\b/i.test(t.title) && t.source !== "deezer") {
          return false;
        }
        return true;
      });
      bucket.push(...merged);
    }
    const moodHintQuery = moodEnergy === "fun" ? russianDominant ? "\u0432\u0435\u0441\u0451\u043B\u044B\u0435 \u0440\u0443\u0441\u0441\u043A\u0438\u0435 \u0445\u0438\u0442\u044B" : "upbeat pop hits" : moodEnergy === "active" ? russianDominant ? "\u044D\u043D\u0435\u0440\u0433\u0438\u0447\u043D\u0430\u044F \u043C\u0443\u0437\u044B\u043A\u0430 \u0442\u0440\u0435\u043D\u0438\u0440\u043E\u0432\u043A\u0430" : "workout dance energy" : moodEnergy === "calm" ? russianDominant ? "\u0441\u043F\u043E\u043A\u043E\u0439\u043D\u0430\u044F \u043C\u0443\u0437\u044B\u043A\u0430 \u0438\u043D\u0434\u0438" : "chill acoustic calm" : moodEnergy === "sad" ? russianDominant ? "\u0433\u0440\u0443\u0441\u0442\u043D\u044B\u0435 \u0440\u0443\u0441\u0441\u043A\u0438\u0435 \u043F\u0435\u0441\u043D\u0438" : "sad ballad indie" : "";
    const searchQueries = isArtistWave ? [] : shuffleArray(
      Array.from(
        new Set([q, moodHintQuery, ...rawSeeds, ...presetAnchors.anchors].filter(Boolean))
      )
    ).slice(0, 2);
    const chartPromise = isArtistWave ? Promise.resolve([]) : Promise.all([
      withWaveTimeout2(getYouTubeMusicCharts(16), 2500, []),
      fetchJson(
        "https://api.deezer.com/chart/0/tracks?limit=35",
        2500
      ).then((d) => (d?.data || []).map(normalizeDeezerTrack))
    ]).then(
      ([ytmCharts, dzCharts]) => shuffleArray([...ytmCharts, ...dzCharts]).filter((t) => !isGenericStockTrack(t))
    );
    const [, , chartTracks] = await Promise.all([
      withWaveTimeout2(
        Promise.all(
          effectiveSeedList.slice(0, isArtistWave ? 1 : 3).map(
            (seed, idx) => fetchArtistBranch(
              seed,
              idx === 0 || rawSeeds.includes(seed) || boostArtists.includes(seed)
            )
          )
        ),
        3400,
        []
      ),
      searchQueries.length > 0 ? withWaveTimeout2(
        Promise.all(
          searchQueries.map(
            (term, idx) => fetchSearchBranch(term, idx === 0 ? relatedBucket : freshBucket)
          )
        ),
        2800,
        []
      ) : Promise.resolve([]),
      withWaveTimeout2(chartPromise, 2600, [])
    ]);
    if (!isArtistWave) {
      freshBucket.push(...chartTracks);
    }
    if (isArtistWave && favoriteBucket.length + relatedBucket.length < 8) {
      await withWaveTimeout2(fetchSearchBranch(artistName, relatedBucket), 2200, void 0);
    } else if (!isArtistWave && favoriteBucket.length + relatedBucket.length < 16) {
      const extraQuery = moodHintQuery || (russianDominant ? "\u0440\u0443\u0441\u0441\u043A\u0438\u0435 \u0445\u0438\u0442\u044B 2025" : "top global hits 2025");
      await withWaveTimeout2(fetchSearchBranch(extraQuery, freshBucket), 2400, void 0);
    }
    const filterExcludedArtists = (items) => {
      if (excludedArtistSet.size === 0) return items;
      const kept = items.filter((t) => {
        const primary = extractPrimaryArtist(t.artist);
        if (!primary) return true;
        if (excludedArtistSet.has(primary)) return false;
        for (const ex of excludedArtistSet) {
          if (artistMatchesTargetLoose(t.artist, ex)) return false;
        }
        return true;
      });
      return kept.length >= 6 ? kept : items;
    };
    const mixedRaw = buildProportionalTasteMix({
      favoriteBucket: shuffleArray(filterExcludedArtists(favoriteBucket)),
      relatedBucket: shuffleArray(filterExcludedArtists(relatedBucket)),
      freshBucket: shuffleArray(filterExcludedArtists(freshBucket)),
      excludeSet,
      targetCount: 35,
      mode,
      diversity,
      targetArtistName: isArtistWave ? artistName : void 0
    }).map((t) => ({
      ...t,
      coverUrl: t.coverUrl ? upgradeArtworkUrl(t.coverUrl) : ""
    }));
    const nonNoise = mixedRaw.filter(
      (t) => !isNonMusicNoiseTrack({
        title: t.title,
        duration: t.duration,
        explicitDuration: t.duration > 0
      })
    );
    const cleanedMix = nonNoise.length >= 8 ? nonNoise : mixedRaw;
    const prebuilt = await prebuildFullWaveTracks(cleanedMix, 6, {
      preserveOrder: !isArtistWave,
      targetArtist: isArtistWave ? artistName : void 0
    });
    const interleaved = interleaveDiverseTracks(prebuilt);
    const ordered = prioritizeReadyWaveTracks(
      interleaved,
      isArtistWave ? artistName : void 0
    );
    res.json({ tracks: ordered });
  } catch (err) {
    console.warn("[wave] Failed to build wave batch:", err);
    res.json({ tracks: [] });
  }
});
app.get("/api/podcasts/search", async (req, res) => {
  const q = String(req.query.q || "\u0442\u0435\u0445\u043D\u043E\u043B\u043E\u0433\u0438\u0438 \u043C\u0443\u0437\u044B\u043A\u0430").trim();
  const encoded = encodeURIComponent(q);
  const [ruData, usData] = await Promise.all([
    fetchJson(
      `https://itunes.apple.com/search?term=${encoded}&media=podcast&country=ru&limit=16`
    ),
    fetchJson(
      `https://itunes.apple.com/search?term=${encoded}&media=podcast&country=us&limit=10`
    )
  ]);
  const seen = /* @__PURE__ */ new Set();
  const shows = [];
  for (const item of [...ruData?.results || [], ...usData?.results || []]) {
    if (!item.feedUrl || !item.collectionName) continue;
    const id = `pod-${item.collectionId || item.feedUrl}`;
    if (seen.has(id)) continue;
    seen.add(id);
    shows.push({
      id,
      title: item.collectionName,
      author: item.artistName || "\u041F\u043E\u0434\u043A\u0430\u0441\u0442",
      coverUrl: item.artworkUrl100 ? item.artworkUrl100.replace("100x100bb", "600x600bb") : "",
      feedUrl: item.feedUrl,
      genre: item.primaryGenreName || "\u041F\u043E\u0434\u043A\u0430\u0441\u0442\u044B",
      episodeCount: item.trackCount
    });
  }
  res.json({ shows });
});
app.get("/api/podcasts/episodes", async (req, res) => {
  const feedUrl = String(req.query.feedUrl || "").trim();
  const showId = String(req.query.showId || "pod").trim();
  const showTitle = String(req.query.showTitle || "\u041F\u043E\u0434\u043A\u0430\u0441\u0442").trim();
  const fallbackCover = String(req.query.cover || "").trim();
  if (!feedUrl || !/^https?:\/\//i.test(feedUrl)) {
    res.status(400).json({ error: "\u041D\u0435\u043A\u043E\u0440\u0440\u0435\u043A\u0442\u043D\u044B\u0439 URL RSS-\u043B\u0435\u043D\u0442\u044B", episodes: [] });
    return;
  }
  try {
    const response = await fetch(feedUrl, {
      signal: AbortSignal.timeout(6500),
      headers: {
        "User-Agent": "SutemiMusicLocalClient/1.0",
        Accept: "application/rss+xml, application/xml, text/xml"
      }
    });
    if (!response.ok) {
      res.status(502).json({ error: "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0437\u0430\u0433\u0440\u0443\u0437\u0438\u0442\u044C RSS", episodes: [] });
      return;
    }
    const xml = await response.text();
    const parsed = parsePodcastRss(xml, fallbackCover);
    const episodes = parsed.episodes.map((ep) => ({
      ...ep,
      showId,
      showTitle: parsed.title || showTitle,
      coverUrl: ep.coverUrl || parsed.coverUrl || fallbackCover
    }));
    res.json({ title: parsed.title, description: parsed.description, episodes });
  } catch {
    res.status(504).json({ error: "\u0422\u0430\u0439\u043C\u0430\u0443\u0442 \u0437\u0430\u0433\u0440\u0443\u0437\u043A\u0438 RSS", episodes: [] });
  }
});
app.get("/api/lyrics", async (req, res) => {
  const artist = String(req.query.artist || "").trim();
  const title = String(req.query.title || "").trim();
  if (!title) {
    res.json({ syncedLyrics: "", plainLyrics: "", source: "none" });
    return;
  }
  const url = `https://lrclib.net/api/search?track_name=${encodeURIComponent(
    title
  )}&artist_name=${encodeURIComponent(artist)}`;
  const results = await fetchJson(url, 5e3);
  const best = results?.find((r) => r.syncedLyrics || r.plainLyrics) || results?.[0];
  res.json({
    syncedLyrics: best?.syncedLyrics || "",
    plainLyrics: best?.plainLyrics || "",
    source: best ? "LRCLIB" : "none"
  });
});
app.get("/api/artist-bio", async (req, res) => {
  const name = String(req.query.name || "").trim();
  if (!name) {
    res.json({ bio: null });
    return;
  }
  const cleanName = name.split(",")[0].split("&")[0].trim();
  async function fetchWikiSummary(lang, pageTitle) {
    return fetchJson(
      `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(pageTitle)}`,
      4e3
    );
  }
  async function tryWiki(lang, query) {
    const disambigSuffixes = lang === "ru" ? ["", " (\u043C\u0443\u0437\u044B\u043A\u0430\u043D\u0442)", " (\u0440\u044D\u043F\u0435\u0440)", " (\u043F\u0435\u0432\u0435\u0446)", " (\u043F\u0435\u0432\u0438\u0446\u0430)", " (\u0433\u0440\u0443\u043F\u043F\u0430)"] : ["", " (musician)", " (singer)", " (rapper)", " (band)"];
    for (const suffix of disambigSuffixes) {
      const candidateQuery = `${query}${suffix}`;
      const direct = await fetchWikiSummary(lang, candidateQuery);
      const cleanedDirect = direct?.extract ? cleanWikiExtract(direct.extract) : "";
      if (direct && cleanedDirect && direct.type !== "disambiguation" && isValidArtistWikiArticle(query, direct.title || candidateQuery, cleanedDirect, "direct")) {
        return {
          name: direct.title || query,
          summary: cleanedDirect,
          thumbnailUrl: direct.thumbnail?.source,
          wikiUrl: direct.content_urls?.desktop?.page,
          source: lang === "ru" ? "\u0412\u0438\u043A\u0438\u043F\u0435\u0434\u0438\u044F" : "Wikipedia"
        };
      }
    }
    const searchRes = await fetchJson(
      `https://${lang}.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(
        query
      )}&limit=3&namespace=0&format=json`,
      4e3
    );
    for (const matchedTitle of searchRes?.[1] || []) {
      const page = await fetchWikiSummary(lang, matchedTitle);
      const cleanedPage = page?.extract ? cleanWikiExtract(page.extract) : "";
      if (!page || !cleanedPage || page.type === "disambiguation") continue;
      if (!isValidArtistWikiArticle(query, page.title || matchedTitle, cleanedPage, "opensearch")) {
        continue;
      }
      return {
        name: page.title || query,
        summary: cleanedPage,
        thumbnailUrl: page.thumbnail?.source,
        wikiUrl: page.content_urls?.desktop?.page,
        source: lang === "ru" ? "\u0412\u0438\u043A\u0438\u043F\u0435\u0434\u0438\u044F" : "Wikipedia"
      };
    }
    return null;
  }
  const ruBio = await tryWiki("ru", cleanName);
  if (ruBio) {
    res.json({ bio: ruBio });
    return;
  }
  const enBio = await tryWiki("en", cleanName);
  res.json({ bio: enBio });
});
app.get("/api/library/state", (_req, res) => {
  res.json({ snapshot: getLibrarySnapshot() });
});
app.post("/api/library/state", async (req, res) => {
  try {
    const body = req.body || {};
    const incoming = body.snapshot ? body.snapshot : body;
    const mode = body.mode === "replace" ? "replace" : "merge";
    const snapshot = await saveFullLibrarySnapshot(incoming, mode);
    res.json({ snapshot });
  } catch {
    res.status(400).json({ error: "Invalid library payload" });
  }
});
app.post("/api/library/like", async (req, res) => {
  try {
    const body = req.body || {};
    if (!body.track?.id) {
      res.status(400).json({ error: "Missing track payload" });
      return;
    }
    const snapshot = await upsertLikeOnServer({
      track: body.track,
      liked: body.liked !== false
    });
    res.json({ snapshot });
  } catch {
    res.status(400).json({ error: "Failed to update like state" });
  }
});
app.post("/api/library/playlists", async (req, res) => {
  try {
    const body = req.body || {};
    if (!Array.isArray(body.playlists)) {
      res.status(400).json({ error: "Missing playlists array" });
      return;
    }
    const snapshot = await updatePlaylistsOnServer(body.playlists);
    res.json({ snapshot });
  } catch {
    res.status(400).json({ error: "Failed to update playlists" });
  }
});
app.post("/api/library/history", async (req, res) => {
  try {
    const body = req.body || {};
    if (!body.entry?.track?.id) {
      res.status(400).json({ error: "Missing history entry" });
      return;
    }
    const snapshot = await recordHistoryOnServer(body.entry);
    res.json({ snapshot });
  } catch {
    res.status(400).json({ error: "Failed to update history" });
  }
});
app.post("/api/library/settings", async (req, res) => {
  try {
    const body = req.body || {};
    const snapshot = await updateSettingsOnServer(body);
    res.json({ snapshot });
  } catch {
    res.status(400).json({ error: "Failed to update settings" });
  }
});
app.get("/api/sources/status", (_req, res) => {
  res.json({ status: getSourcesStatus() });
});
app.post("/api/sources/config", async (req, res) => {
  const body = req.body || {};
  const result = await updateSourcesConfig(body);
  if (result.error) {
    res.status(400).json(result);
    return;
  }
  res.json(result);
});
app.post("/api/sources/refresh-diagnostics", async (_req, res) => {
  await detectBinaries();
  res.json({ status: getSourcesStatus() });
});
app.post("/api/audio/cache/clear", async (_req, res) => {
  const cleared = await clearDiskAudioCache();
  res.json({ ...cleared, status: getSourcesStatus() });
});
app.get("/api/audio/stream/:trackKey", (req, res) => {
  streamCachedAudioFile(String(req.params.trackKey || ""), req, res);
});
app.get("/api/audio/proxy-stream/:streamId", async (req, res) => {
  const entry = getRegisteredProxyStream(String(req.params.streamId || "").trim());
  if (!entry) {
    res.status(404).send("Audio stream expired or not found");
    return;
  }
  await proxyStreamWithRange(entry.upstreamUrl, req, res, {
    userAgent: entry.userAgent,
    referer: entry.referer,
    origin: entry.origin,
    fallbackMime: entry.mimeType,
    boundedRange: entry.boundedRange,
    streamEntry: entry
  });
});
app.get("/api/audio/proxy-stream", async (req, res) => {
  const streamId = String(req.query.streamId || "").trim();
  if (streamId) {
    const entry = getRegisteredProxyStream(streamId);
    if (!entry) {
      res.status(404).send("Audio stream expired or not found");
      return;
    }
    await proxyStreamWithRange(entry.upstreamUrl, req, res, {
      userAgent: entry.userAgent,
      referer: entry.referer,
      origin: entry.origin,
      fallbackMime: entry.mimeType,
      boundedRange: entry.boundedRange,
      streamEntry: entry
    });
    return;
  }
  const target = String(req.query.url || "").trim();
  if (!target || !isSafeExternalAudioUrl(target)) {
    res.status(400).send("Invalid or restricted audio URL");
    return;
  }
  await proxyStreamWithRange(target, req, res);
});
app.get("/api/soundcloud/stream/:id", async (req, res) => {
  const scId = String(req.params.id || "").trim();
  if (!/^\d{1,20}$/.test(scId)) {
    res.status(400).send("Invalid SoundCloud track ID");
    return;
  }
  const resolved = await resolveSoundCloudTrackStreamById(scId);
  if (!resolved) {
    res.status(404).send("SoundCloud stream unavailable");
    return;
  }
  if (resolved.kind === "cache") {
    streamCachedAudioFile(resolved.trackKey, req, res);
    return;
  }
  await proxyStreamWithRange(resolved.url, req, res, { fallbackMime: "audio/mpeg" });
});
app.get("/api/local-library/tracks", (_req, res) => {
  res.json({ tracks: getIndexedLocalTracks(), status: getSourcesStatus() });
});
app.post("/api/local-library/scan", async (req, res) => {
  const rawDir = String(req.body?.dir || getSourcesStatus().localMusicDir || "").trim();
  if (!rawDir) {
    res.status(400).json({ error: "\u0423\u043A\u0430\u0436\u0438\u0442\u0435 \u043F\u0443\u0442\u044C \u043A \u043B\u043E\u043A\u0430\u043B\u044C\u043D\u043E\u0439 \u043F\u0430\u043F\u043A\u0435 \u043D\u0430 \u0441\u0435\u0440\u0432\u0435\u0440\u0435", tracks: [] });
    return;
  }
  const updateRes = await updateSourcesConfig({ localMusicDir: rawDir });
  if (updateRes.error) {
    res.status(400).json({ error: updateRes.error, tracks: [], status: updateRes.status });
    return;
  }
  const scanErr = await scanLocalMusicDirectory(rawDir);
  if (scanErr) {
    res.status(400).json({ error: scanErr, tracks: [], status: getSourcesStatus() });
    return;
  }
  res.json({ tracks: getIndexedLocalTracks(), status: getSourcesStatus() });
});
app.get("/api/local-library/stream/:id", (req, res) => {
  streamLocalAudioFile(String(req.params.id || ""), req, res);
});
app.get("/api/navidrome/stream/:id", async (req, res) => {
  await streamNavidromeSong(String(req.params.id || ""), req, res);
});
app.get("/api/audius/search", async (req, res) => {
  const q = String(req.query.q || "").trim();
  const tracks = await searchAudiusTracks(q, 15);
  res.json({ tracks });
});
app.post("/api/playback/resolve", async (req, res) => {
  const body = req.body || {};
  const artist = String(body.artist || "").trim();
  const title = String(body.title || "").trim();
  if (!title) {
    res.status(400).json({ error: "Missing track title" });
    return;
  }
  const excludeSources = Array.isArray(body.excludeSources) ? body.excludeSources.filter((s) => typeof s === "string").map((s) => s.trim()).filter(Boolean).slice(0, 10) : [];
  const resolved = await resolveUnifiedPlaybackTrack({
    artist,
    title,
    previewUrl: body.previewUrl ? String(body.previewUrl) : "",
    preferredDuration: typeof body.duration === "number" ? body.duration : 30,
    allowYoutube: body.allowYoutube !== false,
    youtubeVideoId: body.youtubeVideoId ? String(body.youtubeVideoId).trim() : void 0,
    excludeSources,
    preferredSource: body.preferredSource || "auto"
  });
  res.json(resolved);
});
app.post("/api/playback/prefetch", (req, res) => {
  const body = req.body || {};
  const artist = String(body.artist || "").trim();
  const title = String(body.title || "").trim();
  if (!title) {
    res.json({ queued: false });
    return;
  }
  void resolveUnifiedPlaybackTrack({
    artist,
    title,
    previewUrl: body.previewUrl ? String(body.previewUrl) : "",
    preferredDuration: typeof body.duration === "number" ? body.duration : 30,
    allowYoutube: body.allowYoutube !== false,
    youtubeVideoId: body.youtubeVideoId ? String(body.youtubeVideoId).trim() : void 0,
    preferredSource: "auto"
  }).catch(() => void 0);
  res.json({ queued: true });
});
app.post("/api/playback/prefetch-head", async (req, res) => {
  const body = req.body || {};
  const artist = String(body.artist || "").trim();
  const title = String(body.title || "").trim();
  if (!title) {
    res.json({ warmed: false, resolvedSource: "none" });
    return;
  }
  const result = await prefetchAudioHead({
    artist,
    title,
    previewUrl: body.previewUrl ? String(body.previewUrl) : "",
    duration: typeof body.duration === "number" ? body.duration : 180,
    allowYoutube: body.allowYoutube !== false,
    youtubeVideoId: body.youtubeVideoId ? String(body.youtubeVideoId).trim() : void 0
  });
  res.json(result);
});
app.get("/api/playback/youtube-candidates", (req, res) => {
  const artist = String(req.query.artist || "").trim();
  const title = String(req.query.title || "").trim();
  const entry = getCachedYouTubeEntry(artist, title);
  res.json({ entry });
});
app.post("/api/playback/youtube-override", async (req, res) => {
  const body = req.body || {};
  const artist = String(body.artist || "").trim();
  const title = String(body.title || "").trim();
  const videoId = parseYouTubeVideoId(String(body.youtubeUrlOrId || ""));
  if (!artist || !title || !videoId) {
    res.status(400).json({ error: "\u0423\u043A\u0430\u0436\u0438\u0442\u0435 \u043A\u043E\u0440\u0440\u0435\u043A\u0442\u043D\u0443\u044E \u0441\u0441\u044B\u043B\u043A\u0443 \u043D\u0430 YouTube \u0438\u043B\u0438 Video ID" });
    return;
  }
  const entry = await setManualYouTubeOverride(artist, title, videoId, body.customTitle);
  res.json({ entry });
});
var FALLBACK_COVER_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#27272a"/><stop offset="100%" stop-color="#141418"/></linearGradient></defs><rect width="200" height="200" fill="url(#g)"/><circle cx="100" cy="100" r="36" fill="none" stroke="#FFE000" stroke-opacity="0.35" stroke-width="6"/><circle cx="100" cy="100" r="10" fill="#FFE000" fill-opacity="0.5"/></svg>';
var COVER_PROXY_MAX_ENTRIES = 200;
var COVER_PROXY_TTL_MS = 30 * 60 * 1e3;
var coverProxyCache = /* @__PURE__ */ new Map();
var coverProxyInFlight = /* @__PURE__ */ new Map();
async function fetchCoverUpstream(target) {
  try {
    const headers = {
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8"
    };
    try {
      const host = new URL(target).hostname.toLowerCase();
      if (host.endsWith("googleusercontent.com") || host.endsWith("ggpht.com") || host.endsWith("ytimg.com") || host.endsWith("youtube.com")) {
        headers.Referer = "https://music.youtube.com/";
      }
    } catch {
    }
    const upstream = await fetch(target, {
      headers,
      signal: AbortSignal.timeout(7e3)
    });
    const contentType = upstream.headers.get("content-type") || "";
    if (!upstream.ok || !contentType.toLowerCase().startsWith("image/")) {
      return null;
    }
    const buffer = Buffer.from(await upstream.arrayBuffer());
    return { buffer, contentType };
  } catch {
    return null;
  }
}
app.get("/api/cover-proxy", async (req, res) => {
  const rawTarget = String(req.query.url || "").trim();
  const target = rawTarget ? upgradeArtworkUrl(rawTarget) : "";
  if (!target || !isSafeExternalAudioUrl(target)) {
    res.setHeader("Content-Type", "image/svg+xml");
    res.setHeader("Cache-Control", "public, max-age=3600");
    res.send(FALLBACK_COVER_SVG);
    return;
  }
  const cached = coverProxyCache.get(target);
  if (cached && Date.now() - cached.cachedAt < COVER_PROXY_TTL_MS) {
    coverProxyCache.delete(target);
    coverProxyCache.set(target, cached);
    res.setHeader("Content-Type", cached.contentType);
    res.setHeader("Cache-Control", "public, max-age=86400");
    res.send(cached.buffer);
    return;
  }
  let pending = coverProxyInFlight.get(target);
  if (!pending) {
    pending = fetchCoverUpstream(target).finally(() => {
      coverProxyInFlight.delete(target);
    });
    coverProxyInFlight.set(target, pending);
  }
  const result = await pending;
  if (!result) {
    res.setHeader("Content-Type", "image/svg+xml");
    res.setHeader("Cache-Control", "public, max-age=300");
    res.send(FALLBACK_COVER_SVG);
    return;
  }
  if (coverProxyCache.size >= COVER_PROXY_MAX_ENTRIES) {
    const oldestKey = coverProxyCache.keys().next().value;
    if (oldestKey) coverProxyCache.delete(oldestKey);
  }
  coverProxyCache.set(target, {
    buffer: result.buffer,
    contentType: result.contentType,
    cachedAt: Date.now()
  });
  res.setHeader("Content-Type", result.contentType);
  res.setHeader("Cache-Control", "public, max-age=86400");
  res.send(result.buffer);
});
app.get("/favicon.ico", (_req, res) => {
  res.status(204).end();
});
app.get("/api/audio-proxy", async (req, res) => {
  const target = String(req.query.url || "").trim();
  if (!target || !isSafeExternalAudioUrl(target)) {
    res.status(400).send("Invalid or restricted audio URL");
    return;
  }
  await proxyStreamWithRange(target, req, res);
});
async function startServer() {
  await Promise.all([initLibraryStorage(), initPlaybackSources()]);
  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distPath = process.env.APP_DIST_DIR || path6.resolve(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path6.join(distPath, "index.html"));
    });
  }
  const host = process.env.APP_HOST || "0.0.0.0";
  app.listen(PORT, host, () => {
    console.log(`Server listening on http://${host}:${PORT}`);
  });
}
startServer();
