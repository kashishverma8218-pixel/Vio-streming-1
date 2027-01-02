export interface PendingVoiceDraft {
  clientId: string;
  ownerUid: string;
  conversationId: string;
  blob: Blob;
  mimeType: string;
  durationSec: number;
  sizeBytes: number;
  createdAt: number;
  attempts: number;
  lastError: string;
}

export type VoiceDraftPersistTarget = 'indexeddb' | 'memory';

const DB_NAME = 'vio_dm_voice_drafts_v1';
const DB_VERSION = 1;
const STORE_NAME = 'drafts';
const MAX_DRAFTS_PER_USER = 20;

// In-memory fallback for environments without IndexedDB (private WebViews / Node tests).
const memoryDrafts = new Map<string, PendingVoiceDraft>();

function makeKey(ownerUid: string, conversationId: string, clientId: string): string {
  return `${ownerUid}::${conversationId}::${clientId}`;
}

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined' && typeof indexedDB.open === 'function';
}

function openVoiceDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'storageKey' });
        store.createIndex('by_owner_conv', ['ownerUid', 'conversationId'], { unique: false });
        store.createIndex('by_owner', 'ownerUid', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open voice draft storage.'));
  });
}

type StoredVoiceDraft = Omit<PendingVoiceDraft, 'blob'> & {
  storageKey: string;
  audioBytes?: ArrayBuffer;
  blob?: Blob;
};

export function normalizeVoiceDurationSec(rawDuration: number | null | undefined, elapsedSec: number): number {
  if (typeof rawDuration === 'number' && Number.isFinite(rawDuration) && rawDuration > 0) {
    return Math.max(1, Math.min(600, Math.round(rawDuration)));
  }
  if (typeof elapsedSec === 'number' && Number.isFinite(elapsedSec) && elapsedSec > 0) {
    return Math.max(1, Math.min(600, Math.round(elapsedSec)));
  }
  return 1;
}

/**
 * Persists a failed/pending voice recording scoped strictly to (ownerUid, conversationId, clientId).
 * Stores raw ArrayBuffer bytes in IndexedDB (instead of fragile Blob objects) so Android 12–15
 * WebViews recover recordings reliably across full app restarts.
 */
export async function savePendingVoiceDraft(draft: PendingVoiceDraft): Promise<VoiceDraftPersistTarget> {
  if (!draft.ownerUid || !draft.conversationId || !draft.clientId || !draft.blob || draft.blob.size <= 0) {
    return 'memory';
  }
  const storageKey = makeKey(draft.ownerUid, draft.conversationId, draft.clientId);

  if (!hasIndexedDb()) {
    memoryDrafts.set(storageKey, draft);
    pruneMemoryDrafts(draft.ownerUid);
    return 'memory';
  }

  try {
    const audioBytes = await draft.blob.arrayBuffer();
    const record: StoredVoiceDraft = {
      clientId: draft.clientId,
      ownerUid: draft.ownerUid,
      conversationId: draft.conversationId,
      mimeType: draft.mimeType || draft.blob.type || 'audio/webm',
      durationSec: normalizeVoiceDurationSec(draft.durationSec, 1),
      sizeBytes: audioBytes.byteLength,
      createdAt: draft.createdAt,
      attempts: draft.attempts,
      lastError: draft.lastError,
      storageKey,
      audioBytes,
    };
    const db = await openVoiceDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Could not save pending voice draft.'));
    });
    db.close();
    await pruneIdbDrafts(draft.ownerUid);
    // Remove stale in-memory fallback copy now that IndexedDB succeeded
    memoryDrafts.delete(storageKey);
    return 'indexeddb';
  } catch {
    memoryDrafts.set(storageKey, draft);
    pruneMemoryDrafts(draft.ownerUid);
    return 'memory';
  }
}

function hydrateDraft(row: StoredVoiceDraft): PendingVoiceDraft | null {
  const mime = (row.mimeType || 'audio/webm').split(';')[0].trim() || 'audio/webm';
  let blob: Blob | null = null;
  if (row.audioBytes && row.audioBytes.byteLength > 0) {
    blob = new Blob([row.audioBytes], { type: mime });
  } else if (row.blob && row.blob.size > 0) {
    blob = row.blob;
  }
  if (!blob || blob.size <= 0) return null;
  return {
    clientId: row.clientId,
    ownerUid: row.ownerUid,
    conversationId: row.conversationId,
    blob,
    mimeType: mime,
    durationSec: normalizeVoiceDurationSec(row.durationSec, 1),
    sizeBytes: blob.size,
    createdAt: row.createdAt,
    attempts: row.attempts,
    lastError: row.lastError,
  };
}

export async function listPendingVoiceDrafts(
  ownerUid: string,
  conversationId: string
): Promise<PendingVoiceDraft[]> {
  if (!ownerUid || !conversationId) return [];

  if (!hasIndexedDb()) {
    return Array.from(memoryDrafts.values())
      .filter((d) => d.ownerUid === ownerUid && d.conversationId === conversationId)
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  try {
    const db = await openVoiceDb();
    const rows = await new Promise<StoredVoiceDraft[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const index = tx.objectStore(STORE_NAME).index('by_owner_conv');
      const req = index.getAll([ownerUid, conversationId]);
      req.onsuccess = () => resolve((req.result as StoredVoiceDraft[]) || []);
      req.onerror = () => reject(req.error || new Error('Could not read pending voice drafts.'));
    });
    db.close();
    const results: PendingVoiceDraft[] = [];
    for (const row of rows) {
      if (row.ownerUid !== ownerUid || row.conversationId !== conversationId) continue;
      const hydrated = hydrateDraft(row);
      if (hydrated) results.push(hydrated);
    }
    for (const mem of memoryDrafts.values()) {
      if (
        mem.ownerUid === ownerUid &&
        mem.conversationId === conversationId &&
        !results.some((r) => r.clientId === mem.clientId)
      ) {
        results.push(mem);
      }
    }
    return results.sort((a, b) => b.createdAt - a.createdAt);
  } catch {
    return Array.from(memoryDrafts.values())
      .filter((d) => d.ownerUid === ownerUid && d.conversationId === conversationId)
      .sort((a, b) => b.createdAt - a.createdAt);
  }
}

/**
 * Deletes a pending voice draft ONLY after upload + Firestore message creation are confirmed
 * or when the user explicitly taps Discard.
 */
export async function deletePendingVoiceDraft(
  ownerUid: string,
  conversationId: string,
  clientId: string
): Promise<void> {
  if (!ownerUid || !conversationId || !clientId) return;
  const storageKey = makeKey(ownerUid, conversationId, clientId);
  memoryDrafts.delete(storageKey);

  if (!hasIndexedDb()) return;
  try {
    const db = await openVoiceDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(storageKey);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Could not delete voice draft.'));
    });
    db.close();
  } catch {
    // ignore cleanup failure
  }
}

export async function clearOwnerVoiceDrafts(ownerUid: string): Promise<void> {
  if (!ownerUid) return;
  for (const [key, val] of memoryDrafts.entries()) {
    if (val.ownerUid === ownerUid) memoryDrafts.delete(key);
  }
  if (!hasIndexedDb()) return;
  try {
    const db = await openVoiceDb();
    const rows = await new Promise<StoredVoiceDraft[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).index('by_owner').getAll(ownerUid);
      req.onsuccess = () => resolve((req.result as StoredVoiceDraft[]) || []);
      req.onerror = () => reject(req.error);
    });
    if (rows.length > 0) {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        for (const item of rows) store.delete(item.storageKey);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    }
    db.close();
  } catch {
    // ignore
  }
}

export function clearMemoryVoiceDraftsForTests(): void {
  memoryDrafts.clear();
}

function pruneMemoryDrafts(ownerUid: string): void {
  const owned = Array.from(memoryDrafts.entries())
    .filter(([, d]) => d.ownerUid === ownerUid)
    .sort((a, b) => b[1].createdAt - a[1].createdAt);
  for (const [key] of owned.slice(MAX_DRAFTS_PER_USER)) {
    memoryDrafts.delete(key);
  }
}

async function pruneIdbDrafts(ownerUid: string): Promise<void> {
  try {
    const db = await openVoiceDb();
    const rows = await new Promise<StoredVoiceDraft[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).index('by_owner').getAll(ownerUid);
      req.onsuccess = () => resolve((req.result as StoredVoiceDraft[]) || []);
      req.onerror = () => reject(req.error);
    });
    if (rows.length > MAX_DRAFTS_PER_USER) {
      const toRemove = rows
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(MAX_DRAFTS_PER_USER);
      await new Promise<void>((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        for (const item of toRemove) {
          store.delete(item.storageKey);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    }
    db.close();
  } catch {
    // non-fatal pruning failure
  }
}
