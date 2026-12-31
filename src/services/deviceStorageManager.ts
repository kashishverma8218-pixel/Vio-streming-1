/**
 * Lightweight Device Storage Manager ("Zero-Phone-Load" Engine)
 * Keeps VIO Streaming ultra-light on Android/mobile storage by measuring real
 * browser/WebView quota, pruning expired temporary caches automatically, and
 * allowing 1-tap safe cache clearing without ever deleting cloud data.
 */

export const LOW_LOAD_MODE_KEY = 'vio_pref_low_load_mode';

const SAFE_BACKUP_PREF_KEYS = [
  'vio_pref_autoplay',
  'vio_pref_quality',
  'vio_pref_ambient',
  'vio_pref_subtitles',
  'vio_streaming_subtitles_enabled',
  'vio_pref_notify_uploads',
  'vio_pref_notify_replies',
  'vio_pref_notify_milestones',
  'vio_pref_save_history',
  'vio_pref_restricted_mode',
  LOW_LOAD_MODE_KEY,
  'vio_theme',
  'vio_language',
  'vio_sound_prefs',
] as const;

const TEMP_LOCAL_CACHE_PREFIXES = ['vio_feed_', 'vio_cache_', 'vio_thumb_cache_'];
const TEMP_SW_CACHE_NAMES = ['vio-images-v1'];

export interface DeviceStorageReport {
  supportedEstimate: boolean;
  usageBytes: number | null;
  quotaBytes: number | null;
  localStorageBytes: number;
  tempCacheKeysCount: number;
  imageCacheEntries: number;
}

export function formatStorageBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes <= 0) {
    return '0 B';
  }
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 10 || unit === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[unit]}`;
}

export function getLowLoadMode(): boolean {
  try {
    return localStorage.getItem(LOW_LOAD_MODE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setLowLoadMode(enabled: boolean): void {
  try {
    localStorage.setItem(LOW_LOAD_MODE_KEY, String(enabled));
    if (enabled) {
      pruneExpiredLocalCaches(true);
    }
  } catch {
    // ignore storage errors in restricted WebViews
  }
}

export function isTempLocalCacheKey(key: string): boolean {
  return TEMP_LOCAL_CACHE_PREFIXES.some((prefix) => key.startsWith(prefix));
}

export async function measureDeviceStorage(): Promise<DeviceStorageReport> {
  let usageBytes: number | null = null;
  let quotaBytes: number | null = null;
  let supportedEstimate = false;

  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      if (typeof est.usage === 'number') {
        usageBytes = est.usage;
        supportedEstimate = true;
      }
      if (typeof est.quota === 'number') {
        quotaBytes = est.quota;
      }
    }
  } catch {
    // unsupported WebView
  }

  let localStorageBytes = 0;
  let tempCacheKeysCount = 0;
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      const v = localStorage.getItem(k) || '';
      localStorageBytes += (k.length + v.length) * 2;
      if (isTempLocalCacheKey(k)) {
        tempCacheKeysCount += 1;
      }
    }
  } catch {
    // ignore
  }

  let imageCacheEntries = 0;
  try {
    if (typeof caches !== 'undefined') {
      for (const cacheName of TEMP_SW_CACHE_NAMES) {
        const exists = await caches.has(cacheName);
        if (exists) {
          const cache = await caches.open(cacheName);
          const keys = await cache.keys();
          imageCacheEntries += keys.length;
        }
      }
    }
  } catch {
    // ignore
  }

  return {
    supportedEstimate,
    usageBytes,
    quotaBytes,
    localStorageBytes,
    tempCacheKeysCount,
    imageCacheEntries,
  };
}

/**
 * Removes expired temporary feed cache entries on startup without touching
 * login sessions, user preferences, or cloud data.
 */
export function pruneExpiredLocalCaches(aggressive = false): number {
  let removed = 0;
  try {
    const now = Date.now();
    const keysToDelete: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !isTempLocalCacheKey(k)) continue;
      if (aggressive) {
        keysToDelete.push(k);
        continue;
      }
      const raw = localStorage.getItem(k);
      if (!raw) {
        keysToDelete.push(k);
        continue;
      }
      try {
        const parsed = JSON.parse(raw) as { savedAt?: number; ttlMs?: number };
        if (
          typeof parsed.savedAt === 'number' &&
          typeof parsed.ttlMs === 'number' &&
          now - parsed.savedAt > parsed.ttlMs
        ) {
          keysToDelete.push(k);
        }
      } catch {
        keysToDelete.push(k);
      }
    }
    for (const k of keysToDelete) {
      localStorage.removeItem(k);
      removed += 1;
    }
  } catch {
    // ignore
  }
  return removed;
}

/**
 * Clears ONLY temporary device caches (cached images + feed cache).
 * NEVER removes Firebase login session, user preferences, or cloud videos/data.
 */
export async function clearSafeDeviceCaches(): Promise<{
  removedLocalKeys: number;
  removedImageCaches: number;
}> {
  const removedLocalKeys = pruneExpiredLocalCaches(true);
  let removedImageCaches = 0;
  try {
    if (typeof caches !== 'undefined') {
      for (const cacheName of TEMP_SW_CACHE_NAMES) {
        if (await caches.has(cacheName)) {
          const cache = await caches.open(cacheName);
          const keys = await cache.keys();
          removedImageCaches += keys.length;
          await caches.delete(cacheName);
        }
      }
    }
  } catch {
    // ignore
  }
  return { removedLocalKeys, removedImageCaches };
}

/**
 * Exports only safe non-sensitive user preferences for Gmail-linked cloud backup.
 * Never exports auth tokens, passwords, drafts, or secrets.
 */
export function buildAccountPreferencesSnapshot(): Record<string, string> {
  const out: Record<string, string> = {};
  try {
    for (const key of SAFE_BACKUP_PREF_KEYS) {
      const val = localStorage.getItem(key);
      if (typeof val === 'string' && val.length <= 4096) {
        out[key] = val;
      }
    }
  } catch {
    // ignore
  }
  return out;
}

/**
 * Applies a restored preference snapshot strictly limited to the allowlisted keys.
 */
export function applyAccountPreferencesSnapshot(preferences: Record<string, unknown>): number {
  const allowSet = new Set<string>(SAFE_BACKUP_PREF_KEYS);
  let applied = 0;
  try {
    for (const [k, v] of Object.entries(preferences)) {
      if (!allowSet.has(k) || typeof v !== 'string' || v.length > 4096) continue;
      localStorage.setItem(k, v);
      applied += 1;
    }
  } catch {
    // ignore
  }
  return applied;
}
