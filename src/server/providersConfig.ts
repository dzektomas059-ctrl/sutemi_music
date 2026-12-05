import fs from 'node:fs';
import fsp from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import type { BrowserCookiesSource, InstanceHealthResult } from '../types/music';

export const APP_DATA_DIR = process.env.APP_DATA_DIR || path.resolve(process.cwd(), '.data');
const CONFIG_FILE = path.join(APP_DATA_DIR, 'sources-config.json');
const COOKIES_FILE = path.join(APP_DATA_DIR, 'youtube-cookies.txt');

export const DEFAULT_HIFI_INSTANCES = [
  'https://hifi-one.spotisaver.net',
  'https://hifi-two.spotisaver.net',
  'https://tidal.kinoplus.online',
  'https://triton.squid.wtf',
  'https://wolf.qqdl.site',
  'https://vogel.qqdl.site',
];

export const DEFAULT_PIPED_INSTANCES = [
  'https://pipedapi.kavin.rocks',
  'https://pipedapi.tokhmi.xyz',
  'https://pipedapi.moomoo.me',
  'https://pipedapi.syncpundit.io',
];

export const DEFAULT_INVIDIOUS_INSTANCES = [
  'https://inv.nadeko.net',
  'https://invidious.nerdvpn.de',
  'https://yewtu.be',
];

export interface PersistedSourcesConfig {
  localMusicDir?: string;
  localFolderPath?: string;
  navidromeUrl?: string;
  navidromeUser?: string;
  navidromeUsername?: string;
  navidromePassword?: string;
  youtubeApiKey?: string;
  youtubeEnabled?: boolean;
  youtubePoTokenUrl?: string;
  poTokenUrl?: string;
  youtubeProxyUrl?: string;
  cookiesFromBrowser?: BrowserCookiesSource;
  yandexMusicToken?: string;
  spotifyClientId?: string;
  spotifyClientSecret?: string;
  hifiInstances?: string[];
  pipedInstances?: string[];
  invidiousInstances?: string[];
  cacheLimitMb?: number;
  audioCacheMaxMb?: number;
}

const VALID_BROWSER_COOKIES = new Set<BrowserCookiesSource>([
  '',
  'chrome',
  'edge',
  'firefox',
  'brave',
  'opera',
  'chromium',
]);

function isPrivateOrBlockedHost(hostname: string): boolean {
  const lower = hostname.toLowerCase().trim();
  if (!lower) return true;
  if (
    lower === 'localhost' ||
    lower === 'metadata.google.internal' ||
    lower === '169.254.169.254' ||
    lower === '0.0.0.0' ||
    lower === '::1' ||
    lower.endsWith('.internal') ||
    lower.endsWith('.local')
  ) {
    return true;
  }
  const ipVersion = net.isIP(lower);
  if (ipVersion === 4) {
    const parts = lower.split('.').map(Number);
    if (parts[0] === 10 || parts[0] === 127 || parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
  } else if (ipVersion === 6) {
    if (lower === '::1' || lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80:')) {
      return true;
    }
  }
  return false;
}

export function sanitizePublicInstanceUrl(rawUrl: string): string {
  try {
    const trimmed = (rawUrl || '').trim().replace(/\/+$/, '');
    if (!trimmed) return '';
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    if (isPrivateOrBlockedHost(parsed.hostname)) return '';
    return parsed.origin + (parsed.pathname === '/' ? '' : parsed.pathname);
  } catch {
    return '';
  }
}

export function normalizeInstanceList(rawList: unknown, fallback: string[]): string[] {
  if (!Array.isArray(rawList)) return [...fallback];
  const cleaned = rawList
    .map((u) => (typeof u === 'string' ? sanitizePublicInstanceUrl(u) : ''))
    .filter(Boolean);
  const unique = Array.from(new Set(cleaned));
  return unique.length > 0 ? unique.slice(0, 12) : [...fallback];
}

export function normalizeBrowserCookiesSource(raw: unknown): BrowserCookiesSource {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim().toLowerCase() as BrowserCookiesSource;
  return VALID_BROWSER_COOKIES.has(cleaned) ? cleaned : '';
}

let cachedConfig: PersistedSourcesConfig | null = null;

export function loadSourcesConfigSync(): PersistedSourcesConfig {
  if (cachedConfig) return cachedConfig;
  try {
    fs.mkdirSync(APP_DATA_DIR, { recursive: true });
    if (fs.existsSync(CONFIG_FILE)) {
      const raw = fs.readFileSync(CONFIG_FILE, 'utf8');
      const parsed = JSON.parse(raw) as PersistedSourcesConfig;
      cachedConfig = {
        ...parsed,
        cookiesFromBrowser: normalizeBrowserCookiesSource(parsed.cookiesFromBrowser),
        hifiInstances: normalizeInstanceList(parsed.hifiInstances, DEFAULT_HIFI_INSTANCES),
        pipedInstances: normalizeInstanceList(parsed.pipedInstances, DEFAULT_PIPED_INSTANCES),
        invidiousInstances: normalizeInstanceList(parsed.invidiousInstances, DEFAULT_INVIDIOUS_INSTANCES),
      };
      return cachedConfig;
    }
  } catch {
    // ignore corrupt config
  }
  cachedConfig = {
    hifiInstances: [...DEFAULT_HIFI_INSTANCES],
    pipedInstances: [...DEFAULT_PIPED_INSTANCES],
    invidiousInstances: [...DEFAULT_INVIDIOUS_INSTANCES],
  };
  return cachedConfig;
}

export async function saveSourcesConfig(next: PersistedSourcesConfig): Promise<PersistedSourcesConfig> {
  await fsp.mkdir(APP_DATA_DIR, { recursive: true });
  const merged: PersistedSourcesConfig = {
    ...loadSourcesConfigSync(),
    ...next,
    cookiesFromBrowser: normalizeBrowserCookiesSource(
      next.cookiesFromBrowser !== undefined
        ? next.cookiesFromBrowser
        : loadSourcesConfigSync().cookiesFromBrowser
    ),
    hifiInstances: normalizeInstanceList(
      next.hifiInstances !== undefined ? next.hifiInstances : loadSourcesConfigSync().hifiInstances,
      DEFAULT_HIFI_INSTANCES
    ),
    pipedInstances: normalizeInstanceList(
      next.pipedInstances !== undefined ? next.pipedInstances : loadSourcesConfigSync().pipedInstances,
      DEFAULT_PIPED_INSTANCES
    ),
    invidiousInstances: normalizeInstanceList(
      next.invidiousInstances !== undefined
        ? next.invidiousInstances
        : loadSourcesConfigSync().invidiousInstances,
      DEFAULT_INVIDIOUS_INSTANCES
    ),
  };
  cachedConfig = merged;
  const tmpFile = `${CONFIG_FILE}.${process.pid}.${Date.now()}.tmp`;
  await fsp.writeFile(tmpFile, JSON.stringify(merged, null, 2), 'utf8');
  await fsp.rename(tmpFile, CONFIG_FILE);
  return merged;
}

export function getYoutubeCookiesFilePath(): string | null {
  try {
    const resolved = path.resolve(COOKIES_FILE);
    const resolvedBase = path.resolve(APP_DATA_DIR);
    if (!resolved.startsWith(resolvedBase + path.sep)) return null;
    if (fs.existsSync(resolved)) {
      const stat = fs.statSync(resolved);
      if (stat.size > 16) return resolved;
    }
  } catch {
    // ignore
  }
  return null;
}

export async function saveYoutubeCookiesTxt(content: string): Promise<boolean> {
  await fsp.mkdir(APP_DATA_DIR, { recursive: true });
  const resolved = path.resolve(COOKIES_FILE);
  const resolvedBase = path.resolve(APP_DATA_DIR);
  if (!resolved.startsWith(resolvedBase + path.sep)) {
    throw new Error('Invalid cookies path');
  }
  const trimmed = (content || '').trim();
  if (!trimmed) {
    await fsp.rm(resolved, { force: true });
    return false;
  }
  // Enforce reasonable size (< 2 MB)
  if (Buffer.byteLength(trimmed, 'utf8') > 2 * 1024 * 1024) {
    throw new Error('Cookies file is too large (max 2 MB)');
  }
  const tmpFile = `${resolved}.${process.pid}.${Date.now()}.tmp`;
  await fsp.writeFile(tmpFile, trimmed + '\n', { encoding: 'utf8', mode: 0o600 });
  await fsp.rename(tmpFile, resolved);
  return true;
}

export async function clearYoutubeCookiesTxt(): Promise<void> {
  const resolved = path.resolve(COOKIES_FILE);
  await fsp.rm(resolved, { force: true });
}

export function getEffectiveYandexMusicToken(): string {
  return (loadSourcesConfigSync().yandexMusicToken || process.env.YANDEX_MUSIC_TOKEN || '').trim();
}

export function getEffectiveSpotifyCredentials(): { clientId: string; clientSecret: string } {
  const cfg = loadSourcesConfigSync();
  return {
    clientId: (cfg.spotifyClientId || process.env.SPOTIFY_CLIENT_ID || '').trim(),
    clientSecret: (cfg.spotifyClientSecret || process.env.SPOTIFY_CLIENT_SECRET || '').trim(),
  };
}

export function getEffectiveBrowserCookiesSource(): BrowserCookiesSource {
  return normalizeBrowserCookiesSource(
    loadSourcesConfigSync().cookiesFromBrowser || process.env.YT_COOKIES_FROM_BROWSER || ''
  );
}

export function getEffectiveHifiInstances(): string[] {
  return loadSourcesConfigSync().hifiInstances || DEFAULT_HIFI_INSTANCES;
}

export function getEffectivePipedInstances(): string[] {
  return loadSourcesConfigSync().pipedInstances || DEFAULT_PIPED_INSTANCES;
}

export function getEffectiveInvidiousInstances(): string[] {
  return loadSourcesConfigSync().invidiousInstances || DEFAULT_INVIDIOUS_INSTANCES;
}

// ---------- Circuit Breaker ----------

interface CircuitEntry {
  openUntil: number;
  failures: number;
  reason: string;
}

export class ProviderCircuitBreaker {
  private readonly entries = new Map<string, CircuitEntry>();
  private readonly defaultCooldownMs: number;
  private readonly failureThreshold: number;

  constructor(options?: { defaultCooldownMs?: number; failureThreshold?: number }) {
    this.defaultCooldownMs = options?.defaultCooldownMs ?? 10 * 60 * 1000;
    this.failureThreshold = options?.failureThreshold ?? 1;
  }

  isOpen(key: string): boolean {
    const entry = this.entries.get(key);
    if (!entry) return false;
    if (Date.now() >= entry.openUntil) {
      this.entries.delete(key);
      return false;
    }
    return true;
  }

  getOpenUntil(key: string): number {
    const entry = this.entries.get(key);
    if (!entry || Date.now() >= entry.openUntil) return 0;
    return entry.openUntil;
  }

  recordFailure(key: string, reason: string, cooldownMs?: number): void {
    const prev = this.entries.get(key);
    const failures = (prev?.failures ?? 0) + 1;
    const openUntil =
      failures >= this.failureThreshold
        ? Date.now() + (cooldownMs ?? this.defaultCooldownMs)
        : 0;
    this.entries.set(key, {
      failures,
      openUntil,
      reason,
    });
  }

  recordSuccess(key: string): void {
    this.entries.delete(key);
  }

  resetAll(): void {
    this.entries.clear();
  }

  listOpen(): Array<{ key: string; openUntil: number; reason: string }> {
    const now = Date.now();
    const out: Array<{ key: string; openUntil: number; reason: string }> = [];
    for (const [key, entry] of this.entries.entries()) {
      if (entry.openUntil > now) {
        out.push({ key, openUntil: entry.openUntil, reason: entry.reason });
      }
    }
    return out;
  }
}

export const instanceCircuitBreaker = new ProviderCircuitBreaker({
  defaultCooldownMs: 10 * 60 * 1000,
  failureThreshold: 1,
});

export async function probeConfiguredInstances(): Promise<InstanceHealthResult[]> {
  const hifi = getEffectiveHifiInstances().map((url) => ({
    type: 'hifi' as const,
    url,
    probePath: '/search/?s=linkin%20park',
  }));
  const piped = getEffectivePipedInstances().map((url) => ({
    type: 'piped' as const,
    url,
    probePath: '/search?q=kizaru&filter=music_songs',
  }));
  const invidious = getEffectiveInvidiousInstances().map((url) => ({
    type: 'invidious' as const,
    url,
    probePath: '/api/v1/search?q=kizaru&type=video',
  }));

  const targets = [...hifi, ...piped, ...invidious];
  const results = await Promise.all(
    targets.map(async (item): Promise<InstanceHealthResult> => {
      const started = Date.now();
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 3500);
      try {
        const res = await fetch(`${item.url}${item.probePath}`, {
          signal: ctrl.signal,
          headers: {
            Accept: 'application/json',
            'User-Agent': 'SutemiMusic/2.0',
          },
        });
        const latencyMs = Date.now() - started;
        if (!res.ok) {
          const reason = `HTTP ${res.status}`;
          instanceCircuitBreaker.recordFailure(item.url, reason);
          return {
            type: item.type,
            url: item.url,
            ok: false,
            latencyMs,
            error: reason,
            circuitOpenUntil: instanceCircuitBreaker.getOpenUntil(item.url) || undefined,
          };
        }
        const text = await res.text();
        if (!text.trim().startsWith('{') && !text.trim().startsWith('[')) {
          const reason = 'Non-JSON response';
          instanceCircuitBreaker.recordFailure(item.url, reason);
          return {
            type: item.type,
            url: item.url,
            ok: false,
            latencyMs,
            error: reason,
            circuitOpenUntil: instanceCircuitBreaker.getOpenUntil(item.url) || undefined,
          };
        }
        instanceCircuitBreaker.recordSuccess(item.url);
        return {
          type: item.type,
          url: item.url,
          ok: true,
          latencyMs,
        };
      } catch (err) {
        const latencyMs = Date.now() - started;
        const msg = err instanceof Error ? err.message : 'Timeout/Network error';
        instanceCircuitBreaker.recordFailure(item.url, msg);
        return {
          type: item.type,
          url: item.url,
          ok: false,
          latencyMs,
          error: msg,
          circuitOpenUntil: instanceCircuitBreaker.getOpenUntil(item.url) || undefined,
        };
      } finally {
        clearTimeout(timer);
      }
    })
  );

  return results;
}
