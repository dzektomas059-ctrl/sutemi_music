import type { Track } from '../types/music';
import { getEffectiveSpotifyCredentials } from './providersConfig';

let cachedSpotifyToken: { token: string; expiresAt: number } | null = null;

async function getSpotifyAccessToken(signal?: AbortSignal): Promise<string | null> {
  const { clientId, clientSecret } = getEffectiveSpotifyCredentials();
  if (!clientId || !clientSecret) return null;

  if (cachedSpotifyToken && Date.now() < cachedSpotifyToken.expiresAt - 60_000) {
    return cachedSpotifyToken.token;
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 3000);
  const onAbort = () => ctrl.abort();
  signal?.addEventListener('abort', onAbort, { once: true });

  try {
    const auth = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
    const res = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      signal: ctrl.signal,
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: 'grant_type=client_credentials',
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { access_token?: string; expires_in?: number };
    if (!json.access_token) return null;
    cachedSpotifyToken = {
      token: json.access_token,
      expiresAt: Date.now() + Math.max(60, Number(json.expires_in || 1800)) * 1000,
    };
    return cachedSpotifyToken.token;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

export async function searchSpotifyCatalogTracks(
  query: string,
  limit = 12,
  signal?: AbortSignal
): Promise<Track[]> {
  if (!query.trim()) return [];
  const token = await getSpotifyAccessToken(signal);
  if (!token) return [];

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 2800);
  const onAbort = () => ctrl.abort();
  signal?.addEventListener('abort', onAbort, { once: true });

  try {
    const res = await fetch(
      `https://api.spotify.com/v1/search?q=${encodeURIComponent(query.trim())}&type=track&limit=${Math.min(20, limit)}&market=RU`,
      {
        signal: ctrl.signal,
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
        },
      }
    );
    if (!res.ok) return [];
    const data = (await res.json()) as {
      tracks?: { items?: Array<Record<string, unknown>> };
    };
    const items = data.tracks?.items;
    if (!Array.isArray(items)) return [];

    const out: Track[] = [];
    for (const item of items) {
      const id = typeof item.id === 'string' ? item.id : '';
      const title = typeof item.name === 'string' ? item.name.trim() : '';
      if (!id || !title) continue;

      const artists = Array.isArray(item.artists) ? item.artists : [];
      const artist = artists
        .map((a) => (typeof a === 'object' && a && typeof (a as Record<string, unknown>).name === 'string'
          ? ((a as Record<string, unknown>).name as string).trim()
          : ''))
        .filter(Boolean)
        .join(', ');
      if (!artist) continue;

      const albumObj = (item.album && typeof item.album === 'object' ? item.album : null) as Record<
        string,
        unknown
      > | null;
      const images = Array.isArray(albumObj?.images) ? (albumObj!.images as Array<Record<string, unknown>>) : [];
      const coverLarge = typeof images[0]?.url === 'string' ? (images[0].url as string) : '';
      const coverSmall =
        typeof images[images.length - 1]?.url === 'string'
          ? (images[images.length - 1].url as string)
          : coverLarge;
      const extIds = (item.external_ids && typeof item.external_ids === 'object'
        ? item.external_ids
        : null) as Record<string, unknown> | null;

      out.push({
        id: `sp-${id}`,
        title,
        artist,
        album: (typeof albumObj?.name === 'string' ? albumObj.name : '') || title,
        duration: Math.max(1, Math.round(Number(item.duration_ms || 0) / 1000)),
        coverUrl: coverLarge,
        coverUrlSmall: coverSmall,
        previewUrl: typeof item.preview_url === 'string' ? item.preview_url : '',
        audioUrl: typeof item.preview_url === 'string' ? item.preview_url : '',
        source: 'spotify',
        spotifyId: id,
        isrc: typeof extIds?.isrc === 'string' ? extIds.isrc.trim() : undefined,
        explicit: Boolean(item.explicit),
      });
    }
    return out;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}
