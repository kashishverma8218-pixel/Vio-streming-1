/**
 * VIO Streaming Direct Messages — Web Crypto E2EE Foundation (v1)
 *
 * Uses ONLY standard, platform-audited Web Crypto API primitives (`crypto.subtle`):
 * - Identity / agreement keys: ECDH P-256
 * - Key derivation: HKDF-SHA-256 (domain-separated per conversationId)
 * - Authenticated encryption: AES-256-GCM with fresh 96-bit random IV per message
 *   and Additional Authenticated Data (AAD) binding conversationId, senderId, messageId, and version.
 *
 * IMPORTANT SECURITY & ROLLOUT NOTE:
 * - Private keys MUST remain non-extractable (`extractable: false`) in device-local IndexedDB
 *   and are NEVER written to Firestore, localStorage, logs, or backend servers.
 * - Live Firestore transport currently uses TLS only because deployed `firestore.rules` uses a
 *   strict field allowlist that does not yet accept encrypted envelopes (`e2ee`) or public-key
 *   directory entries (`e2eePublicKey`). Do NOT present chats as "End-to-End Encrypted" in UI
 *   until multi-device key management, key rotation/ratchet, server rules rollout, and an
 *   independent cryptographic review are completed.
 */

export const DM_E2EE_VERSION = 'vio-e2ee-v1' as const;
export const DM_E2EE_HKDF_INFO = 'VIO-STREAMING-DM-E2EE-V1';
export const DM_E2EE_IV_BYTES = 12;
export const DM_E2EE_TAG_BITS = 128;

export interface DmE2eeRolloutStatus {
  foundationImplemented: true;
  enabledInFirestore: false;
  independentAuditComplete: false;
  transportMode: 'tls_only';
  blockers: readonly string[];
}

export const DM_E2EE_ROLLOUT_STATUS: DmE2eeRolloutStatus = {
  foundationImplemented: true,
  enabledInFirestore: false,
  independentAuditComplete: false,
  transportMode: 'tls_only',
  blockers: [
    'Firestore rules must be updated to allow public-key directory docs and encrypted message envelopes.',
    'Multi-device identity key transfer/backup and per-message forward-secrecy ratchet require backend coordination.',
    'Independent cryptographic audit is required before marking chats as End-to-End Encrypted.',
  ],
};

export interface DmPublicIdentityJwk {
  kty: 'EC';
  crv: 'P-256';
  x: string;
  y: string;
}

export interface DmEncryptedEnvelope {
  v: typeof DM_E2EE_VERSION;
  alg: 'AES-256-GCM';
  kdf: 'ECDH-P256-HKDF-SHA256';
  iv: string; // base64url, 12 bytes
  ct: string; // base64url, ciphertext + 128-bit GCM auth tag
  senderKeyId: string; // truncated SHA-256 thumbprint of sender public key
}

export interface DmE2eeAadContext {
  conversationId: string;
  senderId: string;
  messageId: string;
}

function getSubtleCrypto(): SubtleCrypto {
  const c = globalThis.crypto;
  if (!c || !c.subtle) {
    throw new Error('Web Crypto API (crypto.subtle) is not available in this environment.');
  }
  return c.subtle;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

function utf8Encode(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function utf8Decode(bytes: ArrayBuffer | Uint8Array): string {
  return new TextDecoder().decode(bytes);
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  const base64 =
    typeof btoa === 'function'
      ? btoa(binary)
      : Buffer.from(bytes).toString('base64');
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function base64UrlToBytes(input: string): Uint8Array {
  if (!input || typeof input !== 'string' || !/^[A-Za-z0-9_-]+$/.test(input)) {
    throw new Error('Invalid base64url payload.');
  }
  const padded = input.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(input.length / 4) * 4, '=');
  if (typeof atob === 'function') {
    const binary = atob(padded);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  }
  return new Uint8Array(Buffer.from(padded, 'base64'));
}

export function isValidPublicIdentityJwk(value: unknown): value is DmPublicIdentityJwk {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    v.kty === 'EC' &&
    v.crv === 'P-256' &&
    typeof v.x === 'string' &&
    v.x.length >= 40 &&
    v.x.length <= 64 &&
    /^[A-Za-z0-9_-]+$/.test(v.x) &&
    typeof v.y === 'string' &&
    v.y.length >= 40 &&
    v.y.length <= 64 &&
    /^[A-Za-z0-9_-]+$/.test(v.y)
  );
}

/**
 * Generates an ECDH P-256 identity key pair with a non-extractable private key
 * so plaintext private key material cannot be exported to localStorage or Firestore.
 */
export async function generateIdentityKeyPair(): Promise<CryptoKeyPair> {
  const subtle = getSubtleCrypto();
  return subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    false, // private key stays non-extractable
    ['deriveBits']
  );
}

export async function exportPublicIdentityJwk(publicKey: CryptoKey): Promise<DmPublicIdentityJwk> {
  const subtle = getSubtleCrypto();
  const jwk = await subtle.exportKey('jwk', publicKey);
  const minimal: DmPublicIdentityJwk = {
    kty: 'EC',
    crv: 'P-256',
    x: String(jwk.x || ''),
    y: String(jwk.y || ''),
  };
  if (!isValidPublicIdentityJwk(minimal)) {
    throw new Error('Exported public key is not a valid P-256 JWK.');
  }
  return minimal;
}

export async function importPeerPublicKey(jwk: DmPublicIdentityJwk): Promise<CryptoKey> {
  if (!isValidPublicIdentityJwk(jwk)) {
    throw new Error('Invalid peer public identity key.');
  }
  const subtle = getSubtleCrypto();
  return subtle.importKey(
    'jwk',
    { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y, ext: true },
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    []
  );
}

export async function computePublicKeyId(jwk: DmPublicIdentityJwk): Promise<string> {
  if (!isValidPublicIdentityJwk(jwk)) {
    throw new Error('Invalid public identity key.');
  }
  const subtle = getSubtleCrypto();
  const canonical = `P-256:${jwk.x}:${jwk.y}`;
  const digest = await subtle.digest('SHA-256', toArrayBuffer(utf8Encode(canonical)));
  return bytesToBase64Url(new Uint8Array(digest).slice(0, 12));
}

/**
 * Derives a Signal-style 60-digit safety number (12 groups of 5 digits) from
 * two participants' public keys sorted canonically so both users see the exact same code.
 */
export async function computeSafetyNumber(
  keyA: DmPublicIdentityJwk,
  keyB: DmPublicIdentityJwk
): Promise<string> {
  if (!isValidPublicIdentityJwk(keyA) || !isValidPublicIdentityJwk(keyB)) {
    throw new Error('Valid P-256 public keys are required to compute a safety number.');
  }
  const subtle = getSubtleCrypto();
  const a = `${keyA.x}:${keyA.y}`;
  const b = `${keyB.x}:${keyB.y}`;
  const ordered = [a, b].sort().join('|');
  const hashBytes = new Uint8Array(
    await subtle.digest('SHA-256', toArrayBuffer(utf8Encode(`VIO-SAFETY-V1|${ordered}`)))
  );
  const groups: string[] = [];
  for (let i = 0; i < 12; i += 1) {
    const offset = (i * 2) % (hashBytes.length - 1);
    const val = ((hashBytes[offset] << 8) | hashBytes[offset + 1]) ^ (i * 131);
    groups.push(String(Math.abs(val) % 100000).padStart(5, '0'));
  }
  return groups.join(' ');
}

function buildAadBytes(ctx: DmE2eeAadContext): Uint8Array {
  if (!ctx.conversationId || !ctx.senderId || !ctx.messageId) {
    throw new Error('Complete AAD context (conversationId, senderId, messageId) is required.');
  }
  return utf8Encode(
    JSON.stringify({
      v: DM_E2EE_VERSION,
      c: ctx.conversationId,
      s: ctx.senderId,
      m: ctx.messageId,
    })
  );
}

/**
 * Derives a conversation-scoped AES-256-GCM key via ECDH P-256 + HKDF-SHA-256.
 * The derived key is non-extractable so raw symmetric key bytes never leave Web Crypto.
 */
export async function deriveConversationKey(params: {
  ownPrivateKey: CryptoKey;
  peerPublicKey: CryptoKey;
  conversationId: string;
}): Promise<CryptoKey> {
  if (!params.conversationId || params.conversationId.length < 4) {
    throw new Error('Valid conversationId is required for key derivation.');
  }
  const subtle = getSubtleCrypto();
  const sharedBits = await subtle.deriveBits(
    { name: 'ECDH', public: params.peerPublicKey },
    params.ownPrivateKey,
    256
  );
  const hkdfBaseKey = await subtle.importKey('raw', sharedBits, 'HKDF', false, ['deriveKey']);
  const saltDigest = await subtle.digest(
    'SHA-256',
    toArrayBuffer(utf8Encode(`VIO-DM-SALT-V1|${params.conversationId}`))
  );

  return subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: saltDigest,
      info: toArrayBuffer(utf8Encode(DM_E2EE_HKDF_INFO)),
    },
    hkdfBaseKey,
    { name: 'AES-GCM', length: 256 },
    false, // non-extractable
    ['encrypt', 'decrypt']
  );
}

export async function encryptDmPlaintext(params: {
  key: CryptoKey;
  plaintext: string;
  aad: DmE2eeAadContext;
  senderKeyId: string;
}): Promise<DmEncryptedEnvelope> {
  if (typeof params.plaintext !== 'string') {
    throw new Error('Plaintext must be a string.');
  }
  const subtle = getSubtleCrypto();
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(DM_E2EE_IV_BYTES));
  const aadBytes = buildAadBytes(params.aad);
  const cipherBuffer = await subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: toArrayBuffer(iv),
      additionalData: toArrayBuffer(aadBytes),
      tagLength: DM_E2EE_TAG_BITS,
    },
    params.key,
    toArrayBuffer(utf8Encode(params.plaintext))
  );

  return {
    v: DM_E2EE_VERSION,
    alg: 'AES-256-GCM',
    kdf: 'ECDH-P256-HKDF-SHA256',
    iv: bytesToBase64Url(iv),
    ct: bytesToBase64Url(new Uint8Array(cipherBuffer)),
    senderKeyId: params.senderKeyId.slice(0, 32),
  };
}

export async function decryptDmEnvelope(params: {
  key: CryptoKey;
  envelope: DmEncryptedEnvelope;
  aad: DmE2eeAadContext;
}): Promise<string> {
  if (!isEncryptedDmEnvelope(params.envelope)) {
    throw new Error('Unsupported or malformed encrypted message envelope.');
  }
  const subtle = getSubtleCrypto();
  const iv = base64UrlToBytes(params.envelope.iv);
  if (iv.length !== DM_E2EE_IV_BYTES) {
    throw new Error('Invalid AES-GCM IV length.');
  }
  const ct = base64UrlToBytes(params.envelope.ct);
  const aadBytes = buildAadBytes(params.aad);
  const plainBuffer = await subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: toArrayBuffer(iv),
      additionalData: toArrayBuffer(aadBytes),
      tagLength: DM_E2EE_TAG_BITS,
    },
    params.key,
    toArrayBuffer(ct)
  );
  return utf8Decode(plainBuffer);
}

export function isEncryptedDmEnvelope(value: unknown): value is DmEncryptedEnvelope {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    v.v === DM_E2EE_VERSION &&
    v.alg === 'AES-256-GCM' &&
    v.kdf === 'ECDH-P256-HKDF-SHA256' &&
    typeof v.iv === 'string' &&
    v.iv.length >= 16 &&
    v.iv.length <= 24 &&
    /^[A-Za-z0-9_-]+$/.test(v.iv) &&
    typeof v.ct === 'string' &&
    v.ct.length >= 22 &&
    v.ct.length <= 16_384 &&
    /^[A-Za-z0-9_-]+$/.test(v.ct) &&
    typeof v.senderKeyId === 'string' &&
    v.senderKeyId.length > 0 &&
    v.senderKeyId.length <= 32
  );
}

/**
 * Safe migration classifier for legacy plaintext vs. future encrypted DM records.
 * Never mutates or discards legacy messages.
 */
export function classifyMessageEncryptionState(message: {
  text?: string;
  e2ee?: unknown;
}): 'encrypted' | 'legacy_plaintext' {
  return isEncryptedDmEnvelope(message?.e2ee) ? 'encrypted' : 'legacy_plaintext';
}

// =========================================================================
// IndexedDB Non-Extractable CryptoKey Storage (browser/Android WebView only)
// Never falls back to localStorage or Firestore for private keys.
// =========================================================================

const KEY_DB_NAME = 'vio_dm_e2ee_keystore_v1';
const KEY_STORE_NAME = 'identity_keys';

function openKeyStore(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB is unavailable for secure key storage.'));
  }
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(KEY_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(KEY_STORE_NAME)) {
        db.createObjectStore(KEY_STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open local keystore.'));
  });
}

export async function saveLocalIdentityKeyPair(uid: string, pair: CryptoKeyPair): Promise<void> {
  if (!uid) throw new Error('Authenticated user ID required.');
  if (pair.privateKey.extractable) {
    throw new Error('Refusing to store an extractable private identity key.');
  }
  const db = await openKeyStore();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(KEY_STORE_NAME, 'readwrite');
      tx.objectStore(KEY_STORE_NAME).put(pair, `id_${uid}`);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Could not persist identity key.'));
    });
  } finally {
    db.close();
  }
}

export async function loadLocalIdentityKeyPair(uid: string): Promise<CryptoKeyPair | null> {
  if (!uid || typeof indexedDB === 'undefined') return null;
  const db = await openKeyStore();
  try {
    return await new Promise<CryptoKeyPair | null>((resolve, reject) => {
      const tx = db.transaction(KEY_STORE_NAME, 'readonly');
      const req = tx.objectStore(KEY_STORE_NAME).get(`id_${uid}`);
      req.onsuccess = () => {
        const res = req.result as CryptoKeyPair | undefined;
        resolve(res?.privateKey && res?.publicKey ? res : null);
      };
      req.onerror = () => reject(req.error || new Error('Could not read identity key.'));
    });
  } finally {
    db.close();
  }
}
