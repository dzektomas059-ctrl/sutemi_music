import crypto from 'node:crypto';
import type { Track } from '../types/music';
import { scoreCandidateMatch } from '../utils/trackMatcher';
import { getEffectiveYandexMusicToken } from './providersConfig';
import { isSafePublicMediaUrl } from './streamProxy';

const YM_API_BASE = 'https://api.music.yandex.net';
const YM_SIGN_SALT = 'XGRlBW9FXlekgbPrRHuSiA';

export interface YandexPlaybackMatch {
  audioUrl: string;
  mimeType: string;
  duration: number;
  coverUrl?: string;
  yandexId: string;
  bitrateKbps: number;
  codec: string;
}

interface YandexDownloadInfoItem {
  codec: string;
  bitrateInKbps: number;
  downloadInfoUrl: string;
  direct: boolean;
}

function buildYandexCoverUrl(coverUri: unknown, size = '400x400'): string {
  if (typeof coverUri !== 'string' || !coverUri.trim()) return '';
  const clean = coverUri.replace('%%', size);
  return clean.startsWith('http') ? clean : `https://${clean}`;
}

function extractXmlTag(xml: string, tag: string): string {
  const m = new RegExp(`<${tag}>([^<]+)</${tag}>`, 'i').exec(xml);
  return m ? m[1].trim() : '';
}

async function ymFetchJson(
  url: string,
  token: string,
  timeoutMs = 3500,
  signal?: AbortSignal
): Promise<unknown | null> {
  if (!token) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const onAbort = () => ctrl.abort();
  signal?.addEventListener('abort', onAbort, { once: true });

  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        Authorization: `OAuth ${token}`,
        Accept: 'application/json',
        'X-Yandex-Music-Client': 'YandexMusicAndroid/24023621',
        'User-Agent': 'Yandex-Music-API',
      },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

export async function searchYandexMusicTracks(
  query: string,
  limit = 15,
  signal?: AbortSignal
): Promise<Track[]> {
  const token = getEffectiveYandexMusicToken();
  if (!token || !query.trim()) return [];

  const json = (await ymFetchJson(
    `${YM_API_BASE}/search?text=${encodeURIComponent(query.trim())}&type=track&page=0&nocorrect=false`,
    token,
    3000,
    signal
  )) as { result?: { tracks?: { results?: Array<Record<string, unknown>> } } } | null;

  const items = json?.result?.tracks?.results;
  if (!Array.isArray(items)) return [];

  const tracks: Track[] = [];
  for (const item of items.slice(0, limit)) {
    const id = item.id ? String(item.id) : '';
    const title = typeof item.title === 'string' ? item.title.trim() : '';
    if (!id || !title) continue;

    const artistsArr = Array.isArray(item.artists) ? item.artists : [];
    const artist = artistsArr
      .map((a) => (typeof a === 'object' && a && typeof (a as Record<string, unknown>).name === 'string'
        ? ((a as Record<string, unknown>).name as string).trim()
        : ''))
      .filter(Boolean)
      .join(', ');
    if (!artist) continue;

    const albumsArr = Array.isArray(item.albums) ? item.albums : [];
    const firstAlbum = (albumsArr[0] && typeof albumsArr[0] === 'object'
      ? albumsArr[0]
      : null) as Record<string, unknown> | null;

    const coverUrl = buildYandexCoverUrl(item.coverUri || firstAlbum?.coverUri, '600x600');
    const coverSmall = buildYandexCoverUrl(item.coverUri || firstAlbum?.coverUri, '200x200');
    const durationMs = Number(item.durationMs || 0);
    const durationSec = durationMs > 0 ? Math.round(durationMs / 1000) : 180;

    tracks.push({
      id: `ym-${id}`,
      title,
      artist,
      album: (typeof firstAlbum?.title === 'string' ? firstAlbum.title : '') || title,
      albumId: firstAlbum?.id ? `ym-album-${firstAlbum.id}` : undefined,
      duration: durationSec,
      coverUrl,
      coverUrlSmall: coverSmall || coverUrl,
      previewUrl: '',
      audioUrl: '',
      source: 'yandex',
      isFullTrack: true,
      yandexId: id,
      explicit: item.contentWarning === 'explicit',
    });
  }

  return tracks;
}

export async function resolveYandexMusicStreamById(
  yandexTrackId: string,
  signal?: AbortSignal
): Promise<{
  streamUrl: string;
  mimeType: string;
  bitrateKbps: number;
  codec: string;
} | null> {
  const token = getEffectiveYandexMusicToken();
  if (!token || !yandexTrackId) return null;

  const infoJson = (await ymFetchJson(
    `${YM_API_BASE}/tracks/${encodeURIComponent(yandexTrackId)}/download-info`,
    token,
    3500,
    signal
  )) as { result?: YandexDownloadInfoItem[] } | null;

  const infos = Array.isArray(infoJson?.result) ? infoJson.result : [];
  if (infos.length === 0) return null;

  // Pick best MP3 / AAC / FLAC (prefer highest bitrate mp3 or aac for instant HTML5 Audio playback)
  const sorted = [...infos].sort((a, b) => (b.bitrateInKbps || 0) - (a.bitrateInKbps || 0));
  const best = sorted[0];
  if (!best?.downloadInfoUrl || !isSafePublicMediaUrl(best.downloadInfoUrl)) return null;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 3500);
  const onAbort = () => ctrl.abort();
  signal?.addEventListener('abort', onAbort, { once: true });

  try {
    const xmlRes = await fetch(best.downloadInfoUrl, {
      signal: ctrl.signal,
      headers: {
        Authorization: `OAuth ${token}`,
        'User-Agent': 'Yandex-Music-API',
      },
    });
    if (!xmlRes.ok) return null;
    const xml = await xmlRes.text();
    const host = extractXmlTag(xml, 'host');
    const pathPart = extractXmlTag(xml, 'path');
    const ts = extractXmlTag(xml, 'ts');
    const s = extractXmlTag(xml, 's');
    if (!host || !pathPart || !ts || !s) return null;

    const cleanPath = pathPart.startsWith('/') ? pathPart.slice(1) : pathPart;
    const sign = crypto
      .createHash('md5')
      .update(`${YM_SIGN_SALT}${cleanPath}${s}`)
      .digest('hex');

    const streamUrl = `https://${host}/get-${best.codec || 'mp3'}/${sign}/${ts}/${cleanPath}`;
    if (!isSafePublicMediaUrl(streamUrl)) return null;

    const codecLower = (best.codec || 'mp3').toLowerCase();
    const mimeType =
      codecLower.includes('flac')
        ? 'audio/flac'
        : codecLower.includes('aac')
        ? 'audio/mp4'
        : 'audio/mpeg';

    return {
      streamUrl,
      mimeType,
      bitrateKbps: best.bitrateInKbps || 320,
      codec: codecLower.toUpperCase(),
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

export async function findBestYandexMusicMatch(params: {
  artist: string;
  title: string;
  duration?: number;
  yandexId?: string;
  signal?: AbortSignal;
}): Promise<YandexPlaybackMatch | null> {
  const token = getEffectiveYandexMusicToken();
  if (!token) return null;

  let chosenId = params.yandexId || '';
  let chosenDuration = params.duration || 180;
  let chosenCover: string | undefined;

  if (!chosenId) {
    const candidates = await searchYandexMusicTracks(
      `${params.artist} ${params.title}`,
      8,
      params.signal
    );
    let best: { item: Track; score: number } | null = null;
    for (const c of candidates) {
      const scored = scoreCandidateMatch({
        title: c.title,
        artistOrChannel: c.artist,
        durationSec: c.duration,
        targetArtist: params.artist,
        targetTitle: params.title,
        targetDurationSec: params.duration,
      });
      if (!scored.rejected && (!best || scored.score > best.score)) {
        best = { item: c, score: scored.score };
      }
    }
    if (!best?.item.yandexId) return null;
    chosenId = best.item.yandexId;
    chosenDuration = best.item.duration;
    chosenCover = best.item.coverUrl || undefined;
  }

  const stream = await resolveYandexMusicStreamById(chosenId, params.signal);
  if (!stream) return null;

  return {
    audioUrl: stream.streamUrl,
    mimeType: stream.mimeType,
    duration: chosenDuration,
    coverUrl: chosenCover,
    yandexId: chosenId,
    bitrateKbps: stream.bitrateKbps,
    codec: stream.codec,
  };
}
