/**
 * On-Device Video Vault (IndexedDB — Zero Server Needed)
 *
 * Stores user-selected videos directly inside the app on the current phone/browser
 * using two separate IndexedDB object stores:
 *   - `meta`: lightweight video metadata & small JPEG poster thumbnail (loads instantly, low RAM)
 *   - `blobs`: actual video File/Blob payload (loaded only when the user taps Play or Export)
 *
 * Data persists every time the app is reopened — even completely offline — with zero server cost.
 */

export interface LocalVaultVideoMeta {
  id: string;
  title: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  durationSeconds: number;
  width?: number;
  height?: number;
  thumbnailDataUrl?: string;
  createdAt: number;
  ownerUid?: string;
}

export interface LocalVaultStats {
  supported: boolean;
  count: number;
  totalBytes: number;
  persisted: boolean;
  quotaBytes: number | null;
  usageBytes: number | null;
}

const DB_NAME = 'vio_local_vault_db';
const DB_VERSION = 1;
const META_STORE = 'meta';
const BLOB_STORE = 'blobs';

const ALLOWED_VIDEO_EXTENSIONS = /\.(mp4|mov|webm|m4v|3gp|mkv)$/i;
const ALLOWED_VIDEO_MIMES = new Set([
  'video/mp4',
  'video/quicktime',
  'video/webm',
  'video/x-m4v',
  'video/3gpp',
  'video/x-matroska',
]);

export function isLocalVaultSupported(): boolean {
  return typeof indexedDB !== 'undefined' && indexedDB !== null;
}

export function validateLocalVaultVideoFile(file: Pick<File, 'name' | 'type' | 'size'>): {
  valid: boolean;
  normalizedMime?: string;
  error?: string;
} {
  const mime = (file.type || '').toLowerCase().split(';')[0].trim();
  const name = (file.name || '').trim();

  const extOk = ALLOWED_VIDEO_EXTENSIONS.test(name);
  const mimeOk = ALLOWED_VIDEO_MIMES.has(mime);

  if (!mimeOk && !extOk) {
    return {
      valid: false,
      error: 'Unsupported video format. Please choose an MP4, MOV, WebM, M4V, 3GP, or MKV video.',
    };
  }

  if (!Number.isFinite(file.size) || file.size <= 0) {
    return {
      valid: false,
      error: 'Selected video file is empty.',
    };
  }

  const normalizedMime = mimeOk
    ? mime
    : name.toLowerCase().endsWith('.webm')
    ? 'video/webm'
    : name.toLowerCase().endsWith('.mov')
    ? 'video/quicktime'
    : 'video/mp4';

  return { valid: true, normalizedMime };
}

export function deriveVaultTitleFromFileName(fileName: string): string {
  const base = (fileName || 'Saved Video').split(/[/\\]/).pop() || 'Saved Video';
  const withoutExt = base.replace(/\.[a-zA-Z0-9]{1,8}$/, '').replace(/[_-]+/g, ' ').trim();
  return (withoutExt || 'Saved Video').slice(0, 100);
}

export function sanitizeVaultExportName(title: string, originalFileName: string): string {
  const extMatch = /\.[a-zA-Z0-9]{1,6}$/.exec(originalFileName || '');
  const ext = extMatch ? extMatch[0].toLowerCase() : '.mp4';
  const safeBase = (title || 'vio_video')
    .replace(/[^a-zA-Z0-9._ -]/g, '_')
    .trim()
    .slice(0, 80) || 'vio_video';
  return safeBase.toLowerCase().endsWith(ext) ? safeBase : `${safeBase}${ext}`;
}

export function sortVaultVideosNewestFirst(items: LocalVaultVideoMeta[]): LocalVaultVideoMeta[] {
  return [...items].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

function openVaultDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!isLocalVaultSupported()) {
      reject(new Error('On-device storage (IndexedDB) is not available in this browser.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(META_STORE)) {
        db.createObjectStore(META_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(BLOB_STORE)) {
        db.createObjectStore(BLOB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Could not open on-device video vault.'));
  });
}

async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage?.persist) {
      return false;
    }
    if (navigator.storage.persisted && (await navigator.storage.persisted())) {
      return true;
    }
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

async function captureVideoMetaAndPoster(
  file: File
): Promise<{ durationSeconds: number; width?: number; height?: number; thumbnailDataUrl?: string }> {
  return new Promise((resolve) => {
    if (typeof document === 'undefined' || typeof URL === 'undefined') {
      resolve({ durationSeconds: 0 });
      return;
    }
    const objectUrl = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;

    let done = false;
    const finish = (result: {
      durationSeconds: number;
      width?: number;
      height?: number;
      thumbnailDataUrl?: string;
    }) => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      video.onloadedmetadata = null;
      video.onseeked = null;
      video.onerror = null;
      video.removeAttribute('src');
      try {
        video.load();
      } catch {
        // ignore
      }
      URL.revokeObjectURL(objectUrl);
      resolve(result);
    };

    const timer = window.setTimeout(() => finish({ durationSeconds: 0 }), 8000);

    video.onerror = () => finish({ durationSeconds: 0 });

    video.onloadedmetadata = () => {
      const durationSeconds = Number.isFinite(video.duration) && video.duration > 0
        ? Math.round(video.duration * 10) / 10
        : 0;
      const width = video.videoWidth || undefined;
      const height = video.videoHeight || undefined;

      const seekTarget = durationSeconds > 1 ? Math.min(1, durationSeconds * 0.15) : 0;
      video.onseeked = () => {
        let thumbnailDataUrl: string | undefined;
        try {
          if (video.videoWidth > 0 && video.videoHeight > 0) {
            const maxW = 360;
            const scale = Math.min(1, maxW / video.videoWidth);
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
            canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
            const ctx = canvas.getContext('2d');
            if (ctx) {
              ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
              thumbnailDataUrl = canvas.toDataURL('image/jpeg', 0.68);
            }
          }
        } catch {
          thumbnailDataUrl = undefined;
        }
        finish({ durationSeconds, width, height, thumbnailDataUrl });
      };

      try {
        video.currentTime = seekTarget;
      } catch {
        finish({ durationSeconds, width, height });
      }
    };

    video.src = objectUrl;
  });
}

export async function listLocalVaultVideos(): Promise<LocalVaultVideoMeta[]> {
  if (!isLocalVaultSupported()) return [];
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(META_STORE, 'readonly');
    const req = tx.objectStore(META_STORE).getAll();
    req.onsuccess = () => {
      const rows = (req.result as LocalVaultVideoMeta[]) || [];
      resolve(sortVaultVideosNewestFirst(rows));
    };
    req.onerror = () => reject(req.error || new Error('Could not read local video vault.'));
    tx.oncomplete = () => db.close();
  });
}

export async function getLocalVaultStats(): Promise<LocalVaultStats> {
  if (!isLocalVaultSupported()) {
    return {
      supported: false,
      count: 0,
      totalBytes: 0,
      persisted: false,
      quotaBytes: null,
      usageBytes: null,
    };
  }

  const items = await listLocalVaultVideos();
  const totalBytes = items.reduce((sum, item) => sum + (item.sizeBytes || 0), 0);

  let persisted = false;
  let quotaBytes: number | null = null;
  let usageBytes: number | null = null;

  try {
    if (typeof navigator !== 'undefined' && navigator.storage) {
      if (navigator.storage.persisted) {
        persisted = await navigator.storage.persisted();
      }
      if (navigator.storage.estimate) {
        const est = await navigator.storage.estimate();
        quotaBytes = typeof est.quota === 'number' ? est.quota : null;
        usageBytes = typeof est.usage === 'number' ? est.usage : null;
      }
    }
  } catch {
    // ignore restricted WebViews
  }

  return {
    supported: true,
    count: items.length,
    totalBytes,
    persisted,
    quotaBytes,
    usageBytes,
  };
}

export async function saveVideoToLocalVault(
  file: File,
  options?: { title?: string; ownerUid?: string }
): Promise<LocalVaultVideoMeta> {
  const validation = validateLocalVaultVideoFile(file);
  if (!validation.valid) {
    throw new Error(validation.error || 'Invalid video file.');
  }

  // Check real device free space before writing large blobs
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      if (typeof est.quota === 'number' && typeof est.usage === 'number') {
        const free = est.quota - est.usage;
        if (free > 0 && file.size > free * 0.95) {
          throw new Error(
            'Not enough free app storage on this device for this video. Delete older local videos or clear cache first.'
          );
        }
      }
    }
  } catch (err: any) {
    if (err?.message?.includes('Not enough free app storage')) throw err;
  }

  // Ask the browser/WebView to protect stored videos from automatic cleanup
  void requestPersistentStorage();

  const mediaInfo = await captureVideoMetaAndPoster(file);
  const id = `local_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const meta: LocalVaultVideoMeta = {
    id,
    title: (options?.title || '').trim().slice(0, 100) || deriveVaultTitleFromFileName(file.name),
    fileName: file.name || `${id}.mp4`,
    mimeType: validation.normalizedMime || 'video/mp4',
    sizeBytes: file.size,
    durationSeconds: mediaInfo.durationSeconds,
    ...(mediaInfo.width ? { width: mediaInfo.width } : {}),
    ...(mediaInfo.height ? { height: mediaInfo.height } : {}),
    ...(mediaInfo.thumbnailDataUrl ? { thumbnailDataUrl: mediaInfo.thumbnailDataUrl } : {}),
    createdAt: Date.now(),
    ...(options?.ownerUid ? { ownerUid: options.ownerUid } : {}),
  };

  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([META_STORE, BLOB_STORE], 'readwrite');
    tx.objectStore(META_STORE).put(meta);
    tx.objectStore(BLOB_STORE).put(file, id);
    tx.oncomplete = () => {
      db.close();
      resolve(meta);
    };
    tx.onerror = () => {
      db.close();
      const err = tx.error;
      if (err && err.name === 'QuotaExceededError') {
        reject(new Error('Device storage quota is full. Free some space and try again.'));
        return;
      }
      reject(err || new Error('Could not save video inside app storage.'));
    };
  });
}

export async function getLocalVaultVideoBlob(id: string): Promise<Blob | null> {
  if (!isLocalVaultSupported() || !id) return null;
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(BLOB_STORE, 'readonly');
    const req = tx.objectStore(BLOB_STORE).get(id);
    req.onsuccess = () => resolve((req.result as Blob) || null);
    req.onerror = () => reject(req.error || new Error('Could not read video from device vault.'));
    tx.oncomplete = () => db.close();
  });
}

export async function renameLocalVaultVideo(id: string, newTitle: string): Promise<LocalVaultVideoMeta | null> {
  const cleanTitle = (newTitle || '').trim().slice(0, 100);
  if (!cleanTitle || !isLocalVaultSupported()) return null;
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(META_STORE, 'readwrite');
    const store = tx.objectStore(META_STORE);
    const getReq = store.get(id);
    let updated: LocalVaultVideoMeta | null = null;
    getReq.onsuccess = () => {
      const existing = getReq.result as LocalVaultVideoMeta | undefined;
      if (!existing) return;
      updated = { ...existing, title: cleanTitle };
      store.put(updated);
    };
    tx.oncomplete = () => {
      db.close();
      resolve(updated);
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Could not rename video.'));
    };
  });
}

export async function deleteLocalVaultVideo(id: string): Promise<void> {
  if (!isLocalVaultSupported() || !id) return;
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([META_STORE, BLOB_STORE], 'readwrite');
    tx.objectStore(META_STORE).delete(id);
    tx.objectStore(BLOB_STORE).delete(id);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Could not delete video from device vault.'));
    };
  });
}

export async function exportLocalVaultVideo(meta: LocalVaultVideoMeta): Promise<boolean> {
  const blob = await getLocalVaultVideoBlob(meta.id);
  if (!blob) return false;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = sanitizeVaultExportName(meta.title, meta.fileName);
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
  return true;
}
