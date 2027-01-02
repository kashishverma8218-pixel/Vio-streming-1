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

// =========================================================================
// Upgrade 6.0 Extensions:
// 1. Binary attachment encryption (AES-256-GCM + AAD bound to metadata)
// 2. Passphrase-wrapped key backup / recovery (PBKDF2-SHA-256 + AES-256-GCM)
// 3. Key rotation epoch metadata
// 4. Fail-closed guard preventing silent plaintext fallback
// =========================================================================

export const DM_E2EE_ATTACHMENT_VERSION = 'vio-e2ee-att-v1' as const;
export const DM_E2EE_BACKUP_VERSION = 'vio-e2ee-backup-v1' as const;
export const DM_E2EE_BACKUP_MIN_PASSPHRASE_LENGTH = 10;
export const DM_E2EE_BACKUP_PBKDF2_ITERATIONS = 120_000;
export const DM_E2EE_BACKUP_SALT_BYTES = 16;

export interface DmAttachmentAadContext extends DmE2eeAadContext {
  mediaName: string;
  mimeType: string;
}

export interface DmEncryptedAttachmentEnvelope {
  v: typeof DM_E2EE_ATTACHMENT_VERSION;
  alg: 'AES-256-GCM';
  iv: string; // base64url, 12 bytes
  ciphertext: Uint8Array; // encrypted bytes + 128-bit GCM auth tag
  originalSize: number;
  senderKeyId: string;
}

function buildAttachmentAadBytes(ctx: DmAttachmentAadContext): Uint8Array {
  if (!ctx.conversationId || !ctx.senderId || !ctx.messageId || !ctx.mimeType) {
    throw new Error('Complete attachment AAD context is required.');
  }
  return utf8Encode(
    JSON.stringify({
      v: DM_E2EE_ATTACHMENT_VERSION,
      c: ctx.conversationId,
      s: ctx.senderId,
      m: ctx.messageId,
      n: (ctx.mediaName || '').slice(0, 128),
      t: ctx.mimeType.toLowerCase().trim(),
    })
  );
}

/**
 * Encrypts binary attachment bytes (photo, video, voice note, document) with AES-256-GCM
 * using a fresh 96-bit IV and AAD binding conversation/sender/message/filename/MIME type.
 */
export async function encryptDmAttachment(params: {
  key: CryptoKey;
  plaintextBytes: Uint8Array;
  aad: DmAttachmentAadContext;
  senderKeyId: string;
}): Promise<DmEncryptedAttachmentEnvelope> {
  if (!(params.plaintextBytes instanceof Uint8Array) || params.plaintextBytes.byteLength === 0) {
    throw new Error('Non-empty attachment bytes are required for encryption.');
  }
  const subtle = getSubtleCrypto();
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(DM_E2EE_IV_BYTES));
  const aadBytes = buildAttachmentAadBytes(params.aad);
  const cipherBuffer = await subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: toArrayBuffer(iv),
      additionalData: toArrayBuffer(aadBytes),
      tagLength: DM_E2EE_TAG_BITS,
    },
    params.key,
    toArrayBuffer(params.plaintextBytes)
  );
  return {
    v: DM_E2EE_ATTACHMENT_VERSION,
    alg: 'AES-256-GCM',
    iv: bytesToBase64Url(iv),
    ciphertext: new Uint8Array(cipherBuffer),
    originalSize: params.plaintextBytes.byteLength,
    senderKeyId: params.senderKeyId.slice(0, 32),
  };
}

/**
 * Decrypts and authenticates an encrypted DM attachment envelope.
 * Rejects tampered bytes, wrong keys, or mismatched AAD metadata.
 */
export async function decryptDmAttachment(params: {
  key: CryptoKey;
  envelope: DmEncryptedAttachmentEnvelope;
  aad: DmAttachmentAadContext;
}): Promise<Uint8Array> {
  const env = params.envelope;
  if (
    !env ||
    env.v !== DM_E2EE_ATTACHMENT_VERSION ||
    env.alg !== 'AES-256-GCM' ||
    !(env.ciphertext instanceof Uint8Array) ||
    env.ciphertext.byteLength < 17
  ) {
    throw new Error('Unsupported or malformed encrypted attachment envelope.');
  }
  const iv = base64UrlToBytes(env.iv);
  if (iv.length !== DM_E2EE_IV_BYTES) {
    throw new Error('Invalid attachment AES-GCM IV length.');
  }
  const subtle = getSubtleCrypto();
  const aadBytes = buildAttachmentAadBytes(params.aad);
  const plainBuffer = await subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: toArrayBuffer(iv),
      additionalData: toArrayBuffer(aadBytes),
      tagLength: DM_E2EE_TAG_BITS,
    },
    params.key,
    toArrayBuffer(env.ciphertext)
  );
  return new Uint8Array(plainBuffer);
}

export interface DmWrappedKeyBackup {
  v: typeof DM_E2EE_BACKUP_VERSION;
  kdf: 'PBKDF2-SHA-256';
  iterations: number;
  salt: string; // base64url, 16 bytes
  alg: 'AES-256-GCM';
  iv: string; // base64url, 12 bytes
  ct: string; // base64url, encrypted backup payload + auth tag
  createdAt: number;
}

async function deriveBackupWrappingKey(
  passphrase: string,
  salt: Uint8Array,
  iterations: number
): Promise<CryptoKey> {
  if (typeof passphrase !== 'string' || passphrase.trim().length < DM_E2EE_BACKUP_MIN_PASSPHRASE_LENGTH) {
    throw new Error(
      `Recovery passphrase must be at least ${DM_E2EE_BACKUP_MIN_PASSPHRASE_LENGTH} characters.`
    );
  }
  if (iterations < 100_000 || iterations > 1_000_000) {
    throw new Error('Unsupported PBKDF2 iteration count for key backup.');
  }
  const subtle = getSubtleCrypto();
  const baseKey = await subtle.importKey(
    'raw',
    toArrayBuffer(utf8Encode(passphrase)),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt: toArrayBuffer(salt),
      iterations,
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false, // non-extractable wrapping key
    ['encrypt', 'decrypt']
  );
}

/**
 * Encrypts a recovery secret / key-material blob using a user passphrase (never plaintext).
 * Keeps zero unencrypted key material in the returned backup envelope.
 */
export async function wrapKeyBackupWithPassphrase(params: {
  secretBytes: Uint8Array;
  passphrase: string;
  iterations?: number;
  now?: number;
}): Promise<DmWrappedKeyBackup> {
  if (!(params.secretBytes instanceof Uint8Array) || params.secretBytes.byteLength === 0) {
    throw new Error('Non-empty secret bytes are required for encrypted key backup.');
  }
  const iterations = params.iterations ?? DM_E2EE_BACKUP_PBKDF2_ITERATIONS;
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(DM_E2EE_BACKUP_SALT_BYTES));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(DM_E2EE_IV_BYTES));
  const wrapKey = await deriveBackupWrappingKey(params.passphrase, salt, iterations);
  const aad = utf8Encode(`${DM_E2EE_BACKUP_VERSION}|${iterations}|${bytesToBase64Url(salt)}`);
  const subtle = getSubtleCrypto();
  const cipherBuffer = await subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: toArrayBuffer(iv),
      additionalData: toArrayBuffer(aad),
      tagLength: DM_E2EE_TAG_BITS,
    },
    wrapKey,
    toArrayBuffer(params.secretBytes)
  );
  return {
    v: DM_E2EE_BACKUP_VERSION,
    kdf: 'PBKDF2-SHA-256',
    iterations,
    salt: bytesToBase64Url(salt),
    alg: 'AES-256-GCM',
    iv: bytesToBase64Url(iv),
    ct: bytesToBase64Url(new Uint8Array(cipherBuffer)),
    createdAt: params.now ?? Date.now(),
  };
}

/**
 * Unwraps a passphrase-encrypted key backup. Fails on wrong passphrase or any tampering.
 */
export async function unwrapKeyBackupWithPassphrase(params: {
  backup: DmWrappedKeyBackup;
  passphrase: string;
}): Promise<Uint8Array> {
  const b = params.backup;
  if (
    !b ||
    b.v !== DM_E2EE_BACKUP_VERSION ||
    b.kdf !== 'PBKDF2-SHA-256' ||
    b.alg !== 'AES-256-GCM'
  ) {
    throw new Error('Unsupported or malformed key backup envelope.');
  }
  const salt = base64UrlToBytes(b.salt);
  const iv = base64UrlToBytes(b.iv);
  if (salt.length !== DM_E2EE_BACKUP_SALT_BYTES || iv.length !== DM_E2EE_IV_BYTES) {
    throw new Error('Invalid key backup salt or IV length.');
  }
  const ct = base64UrlToBytes(b.ct);
  const wrapKey = await deriveBackupWrappingKey(params.passphrase, salt, b.iterations);
  const aad = utf8Encode(`${DM_E2EE_BACKUP_VERSION}|${b.iterations}|${b.salt}`);
  const subtle = getSubtleCrypto();
  const plainBuffer = await subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: toArrayBuffer(iv),
      additionalData: toArrayBuffer(aad),
      tagLength: DM_E2EE_TAG_BITS,
    },
    wrapKey,
    toArrayBuffer(ct)
  );
  return new Uint8Array(plainBuffer);
}

export interface DmKeyRotationRecord {
  epoch: number;
  activeKeyId: string;
  previousKeyId?: string;
  rotatedAt: number;
}

/**
 * Advances a participant's key-rotation epoch monotonically with audit metadata.
 */
export function createNextKeyEpochRecord(
  current: DmKeyRotationRecord | null,
  newKeyId: string,
  now = Date.now()
): DmKeyRotationRecord {
  const trimmedNew = newKeyId.trim().slice(0, 32);
  if (!trimmedNew) {
    throw new Error('A valid newKeyId is required to rotate the key epoch.');
  }
  if (current && current.activeKeyId === trimmedNew) {
    throw new Error('Key rotation must use a new public key ID.');
  }
  return {
    epoch: current ? current.epoch + 1 : 1,
    activeKeyId: trimmedNew,
    previousKeyId: current?.activeKeyId,
    rotatedAt: now,
  };
}

/**
 * Fail-closed guard: when encryption is required for a message, refuses to send
 * or silently fall back to plaintext if a valid encrypted envelope is missing.
 */
export function requireEncryptedPayloadOrThrow(
  encryptionRequired: boolean,
  envelope: unknown
): asserts envelope is DmEncryptedEnvelope {
  if (!encryptionRequired) return;
  if (!isEncryptedDmEnvelope(envelope)) {
    throw new Error(
      'Message encryption failed. Refusing to fall back to plaintext transport.'
    );
  }
}

