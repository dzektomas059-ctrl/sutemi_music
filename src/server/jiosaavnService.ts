import type { Track } from '../types/music';
import { extractPaletteFromTrack } from '../utils/coverArt';
import { decryptDesEcbBase64 } from '../utils/desEcb';
import { cleanSoundCloudArtist, extractPrimaryArtist, scoreTrackMatch } from '../utils/playbackMath';
import { generateSearchQueries } from '../utils/trackMatcher';
import { verifyAudioChunkReachable } from './innertubeService';

const DES_KEY = '38346591';
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

interface JioSaavnArtistItem {
  id?: string;
  name?: string;
}

interface JioSaavnSongRaw {
  id?: string;
  title?: string;
  song?: string;
  subtitle?: string;
  image?: string;
  duration?: string | number;
  encrypted_media_url?: string;
  '320kbps'?: string | boolean;
  more_info?: {
    encrypted_media_url?: string;
    '320kbps'?: string | boolean;
    duration?: string | number;
    album?: string;
    album_id?: string;
    music?: string;
    primary_artists?: string;
    singers?: string;
    artistMap?: {
      primary_artists?: JioSaavnArtistItem[];
      artists?: JioSaavnArtistItem[];
    };
  };
}

export interface JioSaavnMatch {
  jiosaavnId: string;
  title: string;
  artist: string;
  album?: string;
  duration: number;
  coverUrl?: string;
  audioUrl: string;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .trim();
}

function isSafeSaavnUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host.startsWith('127.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      host === 'metadata.google.internal'
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function extractSongArtists(raw: JioSaavnSongRaw): string {
  const primaryList = raw.more_info?.artistMap?.primary_artists;
  if (Array.isArray(primaryList) && primaryList.length > 0) {
    const names = primaryList.map((a) => decodeHtmlEntities(a.name || '')).filter(Boolean);
    if (names.length > 0) return names.join(', ');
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
    return decodeHtmlEntities(raw.subtitle.split(' - ')[0] || raw.subtitle);
  }
  return 'JioSaavn Artist';
}

function buildQualityCandidates(decryptedUrl: string, has320Flag: boolean): string[] {
  const clean = decryptedUrl.trim();
  if (!clean || !isSafeSaavnUrl(clean)) return [];

  const urls: string[] = [];
  if (clean.includes('_96.mp4')) {
    if (has320Flag) {
      urls.push(clean.replace('_96.mp4', '_320.mp4'));
    }
    urls.push(clean.replace('_96.mp4', '_160.mp4'));
    if (!has320Flag) {
      urls.push(clean.replace('_96.mp4', '_320.mp4'));
    }
    urls.push(clean);
  } else if (clean.includes('_160.mp4')) {
    if (has320Flag) urls.push(clean.replace('_160.mp4', '_320.mp4'));
    urls.push(clean);
  } else {
    urls.push(clean);
  }

  return Array.from(new Set(urls)).filter(isSafeSaavnUrl);
}

async function fetchJioSaavnSearchResults(
  query: string,
  limit = 10,
  signal?: AbortSignal
): Promise<JioSaavnSongRaw[]> {
  const cleanQuery = query.replace(/\s+/g, ' ').trim();
  if (!cleanQuery || signal?.aborted) return [];

  const url = `https://www.jiosaavn.com/api.php?__call=search.getResults&q=${encodeURIComponent(
    cleanQuery
  )}&n=${Math.min(20, Math.max(1, limit))}&p=1&_format=json&_marker=0&ctx=web6dot0&api_version=4`;

  const timeoutSignal = AbortSignal.timeout(4500);
  const fetchSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;

  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/json',
      },
      signal: fetchSignal,
    });
    if (!res.ok) return [];
    const json = (await res.json()) as { results?: JioSaavnSongRaw[] };
    if (Array.isArray(json.results) && json.results.length > 0) {
      return json.results;
    }

    if (signal?.aborted) return [];
    const autoTimeout = AbortSignal.timeout(3500);
    const autoSignal = signal ? AbortSignal.any([signal, autoTimeout]) : autoTimeout;

    const autoUrl = `https://www.jiosaavn.com/api.php?__call=autocomplete.get&query=${encodeURIComponent(
      cleanQuery
    )}&_format=json&_marker=0&ctx=web6dot0&api_version=4`;
    const autoRes = await fetch(autoUrl, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: autoSignal,
    });
    if (!autoRes.ok) return [];
    const autoJson = (await autoRes.json()) as {
      songs?: { data?: { id?: string }[] };
    };
    const ids = (autoJson.songs?.data || [])
      .map((s) => s.id)
      .filter((id): id is string => Boolean(id))
      .slice(0, limit);
    if (ids.length === 0 || signal?.aborted) return [];

    const detTimeout = AbortSignal.timeout(3500);
    const detSignal = signal ? AbortSignal.any([signal, detTimeout]) : detTimeout;
    const detailsUrl = `https://www.jiosaavn.com/api.php?__call=song.getDetails&pids=${encodeURIComponent(
      ids.join(',')
    )}&_format=json&_marker=0&ctx=web6dot0&api_version=4`;
    const detRes = await fetch(detailsUrl, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: detSignal,
    });
    if (!detRes.ok) return [];
    const detJson = (await detRes.json()) as { songs?: JioSaavnSongRaw[] };
    return Array.isArray(detJson.songs) ? detJson.songs : [];
  } catch {
    return [];
  }
}

export async function searchJioSaavnTracks(query: string, limit = 8): Promise<Track[]> {
  const rawList = await fetchJioSaavnSearchResults(query, limit * 2);
  const tracks: Track[] = [];

  for (const raw of rawList) {
    const id = String(raw.id || '').trim();
    const rawTitle = decodeHtmlEntities(raw.title || raw.song || '');
    const encrypted = raw.more_info?.encrypted_media_url || raw.encrypted_media_url || '';
    const durSec = Number(raw.more_info?.duration || raw.duration || 0);
    if (!id || !rawTitle || !encrypted || !Number.isFinite(durSec) || durSec <= 45) continue;

    const decrypted = decryptDesEcbBase64(encrypted, DES_KEY);
    const has320 =
      raw.more_info?.['320kbps'] === 'true' ||
      raw.more_info?.['320kbps'] === true ||
      raw['320kbps'] === 'true' ||
      raw['320kbps'] === true;
    const candidates = buildQualityCandidates(decrypted, has320);
    if (candidates.length === 0) continue;

    const artist = extractSongArtists(raw);
    const coverUrl = raw.image ? raw.image.replace('150x150', '500x500').replace('50x50', '500x500') : '';

    tracks.push({
      id: `js-${id}`,
      title: rawTitle,
      artist,
      album: raw.more_info?.album ? decodeHtmlEntities(raw.more_info.album) : undefined,
      duration: Math.round(durSec),
      coverUrl,
      audioUrl: `/api/audio-proxy?url=${encodeURIComponent(candidates[0])}`,
      source: 'jiosaavn',
      resolvedSource: 'jiosaavn',
      jiosaavnId: id,
      palette: extractPaletteFromTrack(rawTitle, artist),
    });

    if (tracks.length >= limit) break;
  }

  return tracks;
}

export async function searchJioSaavnTracksByArtist(artistName: string, limit = 6): Promise<Track[]> {
  const cleanArtist = cleanSoundCloudArtist(artistName);
  const targetKey = extractPrimaryArtist(cleanArtist);
  if (!cleanArtist || !targetKey) return [];

  const candidates = await searchJioSaavnTracks(cleanArtist, Math.min(16, limit * 3));
  return candidates
    .filter((t) => {
      const candKey = extractPrimaryArtist(t.artist);
      if (candKey === targetKey) return true;
      return t.artist.toLowerCase().includes(cleanArtist.toLowerCase());
    })
    .slice(0, limit);
}

export async function findBestJioSaavnMatch(
  artist: string,
  title: string,
  expectedDurationSec = 0,
  signal?: AbortSignal
): Promise<JioSaavnMatch | null> {
  const queries = generateSearchQueries({ artist, title }).slice(0, 2);
  if (queries.length === 0) return null;

  for (const query of queries) {
    if (signal?.aborted) return null;
    const rawList = await fetchJioSaavnSearchResults(query, 10, signal);
    if (rawList.length === 0) continue;

    const scored: {
      raw: JioSaavnSongRaw;
      title: string;
      artist: string;
      durSec: number;
      candidates: string[];
      score: number;
    }[] = [];

    for (const raw of rawList) {
      const id = String(raw.id || '').trim();
      const candTitle = decodeHtmlEntities(raw.title || raw.song || '');
      const encrypted = raw.more_info?.encrypted_media_url || raw.encrypted_media_url || '';
      const durSec = Number(raw.more_info?.duration || raw.duration || 0);
      if (!id || !candTitle || !encrypted || !Number.isFinite(durSec) || durSec <= 45) continue;

      const candLower = candTitle.toLowerCase();
      const targetLower = `${artist} ${title}`.toLowerCase();
      if (
        (candLower.includes('karaoke') ||
          candLower.includes('instrumental') ||
          candLower.includes('tribute') ||
          candLower.includes('lofi')) &&
        !targetLower.includes('karaoke') &&
        !targetLower.includes('instrumental') &&
        !targetLower.includes('lofi')
      ) {
        continue;
      }

      const decrypted = decryptDesEcbBase64(encrypted, DES_KEY);
      const has320 =
        raw.more_info?.['320kbps'] === 'true' ||
        raw.more_info?.['320kbps'] === true ||
        raw['320kbps'] === 'true' ||
        raw['320kbps'] === true;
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
      if (signal?.aborted) return null;
      for (const candidateUrl of best.candidates) {
        const check = await verifyAudioChunkReachable(candidateUrl, { userAgent: USER_AGENT }, signal);
        if (check.ok) {
          const coverUrl = best.raw.image
            ? best.raw.image.replace('150x150', '500x500').replace('50x50', '500x500')
            : undefined;
          return {
            jiosaavnId: String(best.raw.id),
            title: best.title,
            artist: best.artist,
            album: best.raw.more_info?.album ? decodeHtmlEntities(best.raw.more_info.album) : undefined,
            duration: best.durSec,
            coverUrl,
            audioUrl: `/api/audio-proxy?url=${encodeURIComponent(candidateUrl)}`,
          };
        }
      }
    }
  }

  return null;
}
