import crypto from 'crypto';
import path from 'path';
import { serverConfig } from './config';

export type R2MediaFolder = 'videos' | 'reels' | 'thumbnails' | 'avatars' | 'app-backup';

export interface R2Config {
  configured: boolean;
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucketName: string;
  endpointOrigin: string;
  publicBaseUrl: string;
  configError?: string;
}

export interface R2ObjectSummary {
  key: string;
  folder: R2MediaFolder | 'other';
  fileName: string;
  sizeBytes: number;
  lastModified: string;
  etag?: string;
  publicUrl?: string | null;
}

export interface R2UserStorageUsage {
  configured: boolean;
  bucketName: string;
  totalFiles: number;
  totalBytes: number;
  truncated: boolean;
  breakdown: Record<R2MediaFolder | 'other', { files: number; bytes: number }>;
  objects: R2ObjectSummary[];
}

export interface R2HealthStatus {
  configured: boolean;
  accessible: boolean;
  bucketName: string;
  publicCdnConfigured: boolean;
  error?: string;
}

export const R2_MAX_VIDEO_BYTES = Math.min(serverConfig.maxVideoUploadBytes, 500 * 1024 * 1024); // 500 MiB
export const R2_MAX_IMAGE_BYTES = Math.min(serverConfig.maxImageUploadBytes, 5 * 1024 * 1024); // 5 MiB
export const R2_MAX_BACKUP_BYTES = 512 * 1024; // 512 KiB
export const R2_SINGLE_PUT_THRESHOLD_BYTES = 32 * 1024 * 1024; // 32 MiB
export const R2_MULTIPART_CHUNK_BYTES = 8 * 1024 * 1024; // 8 MiB (R2 requires >= 5 MiB except last part)

const R2_ACCOUNT_ID_REGEX = /^[a-f0-9]{32}$/i;
const R2_BUCKET_NAME_REGEX = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;
const R2_SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

const ALLOWED_VIDEO_MIMES = new Set([
  'video/mp4',
  'video/quicktime',
  'video/webm',
  'video/x-m4v',
]);

const ALLOWED_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
]);

function normalizePublicBaseUrl(raw: string | undefined): string {
  const trimmed = (raw || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return '';
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host === '[::1]' ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return '';
    }
    return parsed.origin + (parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/+$/, ''));
  } catch {
    return '';
  }
}

export function loadR2Config(env: NodeJS.ProcessEnv = process.env): R2Config {
  const accountId = (env.R2_ACCOUNT_ID || '').trim();
  const accessKeyId = (env.R2_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = (env.R2_SECRET_ACCESS_KEY || '').trim();
  const bucketName = (env.R2_BUCKET_NAME || '').trim().toLowerCase();
  const publicBaseUrl = normalizePublicBaseUrl(env.R2_PUBLIC_BASE_URL);

  if (!accountId && !accessKeyId && !secretAccessKey && !bucketName) {
    return {
      configured: false,
      accountId: '',
      accessKeyId: '',
      secretAccessKey: '',
      bucketName: '',
      endpointOrigin: '',
      publicBaseUrl,
    };
  }

  if (!R2_ACCOUNT_ID_REGEX.test(accountId)) {
    return {
      configured: false,
      accountId: '',
      accessKeyId: '',
      secretAccessKey: '',
      bucketName,
      endpointOrigin: '',
      publicBaseUrl,
      configError: 'R2_ACCOUNT_ID must be a valid 32-character hexadecimal Cloudflare account ID.',
    };
  }

  if (!R2_BUCKET_NAME_REGEX.test(bucketName)) {
    return {
      configured: false,
      accountId,
      accessKeyId: '',
      secretAccessKey: '',
      bucketName,
      endpointOrigin: '',
      publicBaseUrl,
      configError: 'R2_BUCKET_NAME must be a valid lowercase bucket name (3–63 chars, alphanumeric and hyphens).',
    };
  }

  if (!accessKeyId || !secretAccessKey) {
    return {
      configured: false,
      accountId,
      accessKeyId: '',
      secretAccessKey: '',
      bucketName,
      endpointOrigin: '',
      publicBaseUrl,
      configError: 'Both R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY must be set on the server.',
    };
  }

  return {
    configured: true,
    accountId,
    accessKeyId,
    secretAccessKey,
    bucketName,
    // Deterministic Cloudflare R2 host prevents SSRF from untrusted env overrides
    endpointOrigin: `https://${accountId.toLowerCase()}.r2.cloudflarestorage.com`,
    publicBaseUrl,
  };
}

export function sanitizeR2FileName(rawName: string): string {
  const base = rawName.split(/[/\\]/).pop() || 'upload.bin';
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^\.+/, '');
  return cleaned.slice(0, 120) || 'upload.bin';
}

export function buildUserR2ObjectKey(
  uid: string,
  folder: R2MediaFolder,
  fileName: string,
  itemId?: string
): string {
  if (!R2_SAFE_ID_REGEX.test(uid)) {
    throw Object.assign(new Error('Invalid user account identifier.'), { statusCode: 400 });
  }
  if (folder === 'app-backup') {
    return `users/${uid}/app-backup/latest.json`;
  }
  const safeName = sanitizeR2FileName(fileName);
  const safeItemId = itemId && R2_SAFE_ID_REGEX.test(itemId) ? itemId : `item_${Date.now()}`;
  const ts = Date.now();
  if (folder === 'videos' || folder === 'reels') {
    return `users/${uid}/${folder}/${safeItemId}/${ts}_${safeName}`;
  }
  if (folder === 'thumbnails') {
    return `users/${uid}/thumbnails/${safeItemId}_${ts}_${safeName}`;
  }
  return `users/${uid}/avatars/${ts}_${safeName}`;
}

export function isOwnedR2ObjectKey(rawKey: unknown, uid: string | undefined | null): string | null {
  if (typeof rawKey !== 'string' || typeof uid !== 'string') return null;
  const cleanUid = uid.trim();
  if (!R2_SAFE_ID_REGEX.test(cleanUid)) return null;
  const trimmed = rawKey.trim();
  if (!trimmed || trimmed.length > 512 || /[\r\n\0\\]/.test(trimmed)) return null;
  const normalized = path.posix.normalize(trimmed).replace(/^\/+/, '');
  if (!normalized || normalized.includes('..') || normalized.startsWith('/')) return null;
  const expectedPrefix = `users/${cleanUid}/`;
  if (!normalized.startsWith(expectedPrefix)) return null;
  return normalized;
}

export function validateR2UploadInput(params: {
  folder: R2MediaFolder;
  fileName: string;
  contentType: string;
  fileSizeBytes: number;
}): { normalizedMime: string; maxBytes: number } {
  const { folder, fileName, contentType, fileSizeBytes } = params;
  const normalizedMime = (contentType || '').toLowerCase().split(';')[0].trim();
  const lowerName = (fileName || '').toLowerCase();

  if (!Number.isFinite(fileSizeBytes) || fileSizeBytes <= 0) {
    throw Object.assign(new Error('File size must be a positive number.'), { statusCode: 400 });
  }

  if (folder === 'videos' || folder === 'reels') {
    const validExt = /\.(mp4|mov|webm|m4v)$/i.test(lowerName);
    if (!ALLOWED_VIDEO_MIMES.has(normalizedMime) && !(normalizedMime === 'application/octet-stream' && validExt)) {
      throw Object.assign(
        new Error('Unsupported video format. Allowed formats: MP4, MOV, WebM, and M4V.'),
        { statusCode: 400 }
      );
    }
    if (fileSizeBytes > R2_MAX_VIDEO_BYTES) {
      throw Object.assign(
        new Error(`Video size exceeds the ${Math.round(R2_MAX_VIDEO_BYTES / (1024 * 1024))} MB limit.`),
        { statusCode: 400 }
      );
    }
    return {
      normalizedMime: normalizedMime === 'application/octet-stream' ? 'video/mp4' : normalizedMime,
      maxBytes: R2_MAX_VIDEO_BYTES,
    };
  }

  if (folder === 'thumbnails' || folder === 'avatars') {
    if (!ALLOWED_IMAGE_MIMES.has(normalizedMime)) {
      throw Object.assign(
        new Error('Unsupported image format. Allowed formats: JPG, PNG, WebP, or GIF.'),
        { statusCode: 400 }
      );
    }
    if (fileSizeBytes > R2_MAX_IMAGE_BYTES) {
      throw Object.assign(
        new Error(`Image size exceeds the ${Math.round(R2_MAX_IMAGE_BYTES / (1024 * 1024))} MB limit.`),
        { statusCode: 400 }
      );
    }
    return { normalizedMime, maxBytes: R2_MAX_IMAGE_BYTES };
  }

  if (normalizedMime !== 'application/json') {
    throw Object.assign(new Error('Backup uploads must use application/json.'), { statusCode: 400 });
  }
  if (fileSizeBytes > R2_MAX_BACKUP_BYTES) {
    throw Object.assign(
      new Error(`Backup snapshot exceeds the ${Math.round(R2_MAX_BACKUP_BYTES / 1024)} KB limit.`),
      { statusCode: 400 }
    );
  }
  return { normalizedMime: 'application/json', maxBytes: R2_MAX_BACKUP_BYTES };
}

function sha256Hex(data: Buffer | string): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data, 'utf8').digest();
}

function encodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (ch) =>
    `%${ch.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

function encodeS3Path(bucketName: string, key?: string): string {
  const parts = [encodeRfc3986(bucketName)];
  if (key) {
    for (const seg of key.replace(/^\/+/, '').split('/')) {
      parts.push(encodeRfc3986(seg));
    }
  }
  return `/${parts.join('/')}`;
}

function formatAmzDate(date: Date): { amzDate: string; dateStamp: string } {
  const iso = date.toISOString().replace(/[:-]|\.\d{3}/g, '');
  return {
    amzDate: iso,
    dateStamp: iso.slice(0, 8),
  };
}

function deriveSigningKey(secretAccessKey: string, dateStamp: string, region = 'auto', service = 's3'): Buffer {
  const kDate = hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, service);
  return hmacSha256(kService, 'aws4_request');
}

export function buildCanonicalQueryString(params: Record<string, string | number | undefined>): string {
  const pairs: Array<[string, string]> = [];
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined) continue;
    pairs.push([encodeRfc3986(k), encodeRfc3986(String(v))]);
  }
  pairs.sort((a, b) => (a[0] === b[0] ? a[1].localeCompare(b[1]) : a[0].localeCompare(b[0])));
  return pairs.map(([k, v]) => `${k}=${v}`).join('&');
}

/**
 * Generates an AWS Signature V4 presigned URL for Cloudflare R2 (region="auto").
 * No third-party AWS SDK dependency required; uses pure Node.js crypto.
 */
export function createR2PresignedUrl(params: {
  config: R2Config;
  method: 'GET' | 'PUT' | 'DELETE' | 'HEAD';
  key: string;
  expiresInSeconds?: number;
  queryParams?: Record<string, string | number | undefined>;
  contentType?: string;
  now?: Date;
}): string {
  const { config, method, key, queryParams = {}, contentType, now = new Date() } = params;
  if (!config.configured) {
    throw Object.assign(new Error(config.configError || 'Cloudflare R2 is not configured.'), {
      statusCode: 503,
      code: 'R2_NOT_CONFIGURED',
    });
  }

  const expiresIn = Math.max(60, Math.min(3600, Math.floor(params.expiresInSeconds ?? 900)));
  const { amzDate, dateStamp } = formatAmzDate(now);
  const region = 'auto';
  const service = 's3';
  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const host = new URL(config.endpointOrigin).host;
  const canonicalUri = encodeS3Path(config.bucketName, key);

  const signedHeaderEntries: Array<[string, string]> = [['host', host]];
  if (contentType && method === 'PUT') {
    signedHeaderEntries.push(['content-type', contentType.trim()]);
  }
  signedHeaderEntries.sort((a, b) => a[0].localeCompare(b[0]));

  const canonicalHeaders = signedHeaderEntries.map(([k, v]) => `${k}:${v}\n`).join('');
  const signedHeaders = signedHeaderEntries.map(([k]) => k).join(';');

  const allQuery: Record<string, string | number | undefined> = {
    ...queryParams,
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${config.accessKeyId}/${credentialScope}`,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': expiresIn,
    'X-Amz-SignedHeaders': signedHeaders,
  };

  const canonicalQuery = buildCanonicalQueryString(allQuery);
  const canonicalRequest = [
    method,
    canonicalUri,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    'UNSIGNED-PAYLOAD',
  ].join('\n');

  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const signingKey = deriveSigningKey(config.secretAccessKey, dateStamp, region, service);
  const signature = hmacSha256(signingKey, stringToSign).toString('hex');

  return `${config.endpointOrigin}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}

export async function signedR2Fetch(params: {
  config: R2Config;
  method: 'GET' | 'PUT' | 'POST' | 'DELETE' | 'HEAD';
  key?: string;
  queryParams?: Record<string, string | number | undefined>;
  body?: Buffer | string;
  contentType?: string;
  now?: Date;
}): Promise<Response> {
  const { config, method, key, queryParams = {}, body, contentType, now = new Date() } = params;
  if (!config.configured) {
    throw Object.assign(new Error(config.configError || 'Cloudflare R2 is not configured.'), {
      statusCode: 503,
      code: 'R2_NOT_CONFIGURED',
    });
  }

  const bodyBuf =
    body === undefined ? Buffer.alloc(0) : Buffer.isBuffer(body) ? body : Buffer.from(body, 'utf8');
  const payloadHash = sha256Hex(bodyBuf);
  const { amzDate, dateStamp } = formatAmzDate(now);
  const region = 'auto';
  const service = 's3';
  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const host = new URL(config.endpointOrigin).host;
  const canonicalUri = encodeS3Path(config.bucketName, key);
  const canonicalQuery = buildCanonicalQueryString(queryParams);

  const headerMap: Record<string, string> = {
    host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  if (contentType) {
    headerMap['content-type'] = contentType;
  }

  const sortedHeaderKeys = Object.keys(headerMap).sort();
  const canonicalHeaders = sortedHeaderKeys.map((k) => `${k}:${headerMap[k]}\n`).join('');
  const signedHeaders = sortedHeaderKeys.join(';');

  const canonicalRequest = [
    method,
    canonicalUri,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const signingKey = deriveSigningKey(config.secretAccessKey, dateStamp, region, service);
  const signature = hmacSha256(signingKey, stringToSign).toString('hex');
  const authorization = `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const fetchHeaders: Record<string, string> = {
    Authorization: authorization,
    'x-amz-date': amzDate,
    'x-amz-content-sha256': payloadHash,
  };
  if (contentType) {
    fetchHeaders['Content-Type'] = contentType;
  }

  const url = `${config.endpointOrigin}${canonicalUri}${canonicalQuery ? `?${canonicalQuery}` : ''}`;
  return fetch(url, {
    method,
    headers: fetchHeaders,
    body: method === 'GET' || method === 'HEAD' || bodyBuf.length === 0 ? undefined : new Uint8Array(bodyBuf),
  });
}

function unescapeXml(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function extractXmlTag(xml: string, tag: string): string | null {
  const regex = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'i');
  const match = regex.exec(xml);
  return match ? unescapeXml(match[1].trim()) : null;
}

export function parseR2ListObjectsXml(xml: string, publicBaseUrl = ''): {
  objects: R2ObjectSummary[];
  truncated: boolean;
} {
  const objects: R2ObjectSummary[] = [];
  const truncatedRaw = extractXmlTag(xml, 'IsTruncated');
  const truncated = truncatedRaw === 'true';
  const blockRegex = /<Contents>([\s\S]*?)<\/Contents>/gi;
  let match: RegExpExecArray | null;
  while ((match = blockRegex.exec(xml)) !== null) {
    const block = match[1];
    const key = extractXmlTag(block, 'Key');
    if (!key) continue;
    const sizeBytes = Math.max(0, Number.parseInt(extractXmlTag(block, 'Size') || '0', 10) || 0);
    const lastModified = extractXmlTag(block, 'LastModified') || '';
    const etag = (extractXmlTag(block, 'ETag') || '').replace(/"/g, '');
    const parts = key.split('/');
    const maybeFolder = parts[2] as R2MediaFolder;
    const folder: R2MediaFolder | 'other' =
      maybeFolder === 'videos' ||
      maybeFolder === 'reels' ||
      maybeFolder === 'thumbnails' ||
      maybeFolder === 'avatars' ||
      maybeFolder === 'app-backup'
        ? maybeFolder
        : 'other';
    const fileName = parts[parts.length - 1] || key;
    const publicUrl =
      publicBaseUrl && folder !== 'app-backup'
        ? `${publicBaseUrl}/${key.split('/').map(encodeRfc3986).join('/')}`
        : null;
    objects.push({ key, folder, fileName, sizeBytes, lastModified, etag, publicUrl });
  }
  return { objects, truncated };
}

export function signR2MultipartToken(payload: {
  uid: string;
  key: string;
  uploadId: string;
  contentType: string;
  fileSizeBytes: number;
  exp: number;
}): string {
  if (!serverConfig.playbackTokenSecret) {
    throw Object.assign(
      new Error('Upload session signing is unavailable: PLAYBACK_TOKEN_SECRET is not configured.'),
      { statusCode: 503, code: 'PLAYBACK_SECRET_UNCONFIGURED' }
    );
  }
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', serverConfig.playbackTokenSecret)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyR2MultipartToken(token: string): {
  uid: string;
  key: string;
  uploadId: string;
  contentType: string;
  fileSizeBytes: number;
  exp: number;
} | null {
  if (!serverConfig.playbackTokenSecret || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', serverConfig.playbackTokenSecret)
    .update(encoded)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!parsed.exp || Date.now() > parsed.exp) return null;
    if (typeof parsed.uid !== 'string' || typeof parsed.key !== 'string' || typeof parsed.uploadId !== 'string') {
      return null;
    }
    if (!isOwnedR2ObjectKey(parsed.key, parsed.uid)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function checkR2Health(config: R2Config = loadR2Config()): Promise<R2HealthStatus> {
  if (!config.configured) {
    return {
      configured: false,
      accessible: false,
      bucketName: config.bucketName,
      publicCdnConfigured: Boolean(config.publicBaseUrl),
      error: config.configError || 'Cloudflare R2 credentials are not set on the server yet.',
    };
  }
  try {
    const res = await signedR2Fetch({
      config,
      method: 'GET',
      queryParams: { 'list-type': 2, 'max-keys': 1 },
    });
    if (!res.ok) {
      return {
        configured: true,
        accessible: false,
        bucketName: config.bucketName,
        publicCdnConfigured: Boolean(config.publicBaseUrl),
        error: `Cloudflare R2 responded with HTTP ${res.status}. Check bucket name and API token permissions.`,
      };
    }
    return {
      configured: true,
      accessible: true,
      bucketName: config.bucketName,
      publicCdnConfigured: Boolean(config.publicBaseUrl),
    };
  } catch (err: any) {
    return {
      configured: true,
      accessible: false,
      bucketName: config.bucketName,
      publicCdnConfigured: Boolean(config.publicBaseUrl),
      error: err?.message || 'Unable to reach Cloudflare R2 endpoint.',
    };
  }
}

export async function listUserR2Storage(uid: string, config: R2Config = loadR2Config()): Promise<R2UserStorageUsage> {
  const emptyBreakdown: R2UserStorageUsage['breakdown'] = {
    videos: { files: 0, bytes: 0 },
    reels: { files: 0, bytes: 0 },
    thumbnails: { files: 0, bytes: 0 },
    avatars: { files: 0, bytes: 0 },
    'app-backup': { files: 0, bytes: 0 },
    other: { files: 0, bytes: 0 },
  };

  if (!config.configured) {
    return {
      configured: false,
      bucketName: '',
      totalFiles: 0,
      totalBytes: 0,
      truncated: false,
      breakdown: emptyBreakdown,
      objects: [],
    };
  }

  const res = await signedR2Fetch({
    config,
    method: 'GET',
    queryParams: {
      'list-type': 2,
      prefix: `users/${uid}/`,
      'max-keys': 500,
    },
  });

  if (!res.ok) {
    throw Object.assign(new Error(`Could not list R2 storage (HTTP ${res.status}).`), {
      statusCode: 502,
      code: 'R2_LIST_FAILED',
    });
  }

  const xml = await res.text();
  const { objects, truncated } = parseR2ListObjectsXml(xml, config.publicBaseUrl);
  let totalBytes = 0;
  for (const obj of objects) {
    totalBytes += obj.sizeBytes;
    emptyBreakdown[obj.folder].files += 1;
    emptyBreakdown[obj.folder].bytes += obj.sizeBytes;
  }

  objects.sort((a, b) => (b.lastModified || '').localeCompare(a.lastModified || ''));

  return {
    configured: true,
    bucketName: config.bucketName,
    totalFiles: objects.length,
    totalBytes,
    truncated,
    breakdown: emptyBreakdown,
    objects,
  };
}

export async function createR2MultipartUpload(params: {
  config: R2Config;
  key: string;
  contentType: string;
}): Promise<string> {
  const res = await signedR2Fetch({
    config: params.config,
    method: 'POST',
    key: params.key,
    queryParams: { uploads: '' },
    contentType: params.contentType,
  });
  if (!res.ok) {
    throw Object.assign(new Error(`Failed to initiate Cloudflare R2 multipart upload (HTTP ${res.status}).`), {
      statusCode: 502,
      code: 'R2_MULTIPART_INIT_FAILED',
    });
  }
  const xml = await res.text();
  const uploadId = extractXmlTag(xml, 'UploadId');
  if (!uploadId) {
    throw Object.assign(new Error('Cloudflare R2 did not return an UploadId.'), {
      statusCode: 502,
      code: 'R2_MISSING_UPLOAD_ID',
    });
  }
  return uploadId;
}

export async function completeR2MultipartUpload(params: {
  config: R2Config;
  key: string;
  uploadId: string;
  parts: Array<{ partNumber: number; etag: string }>;
}): Promise<{ etag: string | null }> {
  const sortedParts = [...params.parts]
    .filter((p) => Number.isInteger(p.partNumber) && p.partNumber >= 1 && p.partNumber <= 10000 && typeof p.etag === 'string' && p.etag.trim().length > 0)
    .sort((a, b) => a.partNumber - b.partNumber);

  if (sortedParts.length === 0) {
    throw Object.assign(new Error('At least one uploaded part ETag is required.'), { statusCode: 400 });
  }

  const xmlBody = [
    '<CompleteMultipartUpload>',
    ...sortedParts.map((part) => {
      const cleanEtag = part.etag.trim().replace(/^"+|"+$/g, '');
      return `<Part><PartNumber>${part.partNumber}</PartNumber><ETag>"${escapeXml(cleanEtag)}"</ETag></Part>`;
    }),
    '</CompleteMultipartUpload>',
  ].join('');

  const res = await signedR2Fetch({
    config: params.config,
    method: 'POST',
    key: params.key,
    queryParams: { uploadId: params.uploadId },
    contentType: 'application/xml',
    body: xmlBody,
  });

  if (!res.ok) {
    throw Object.assign(new Error(`Failed to complete R2 multipart upload (HTTP ${res.status}).`), {
      statusCode: 502,
      code: 'R2_MULTIPART_COMPLETE_FAILED',
    });
  }

  const xml = await res.text();
  return { etag: extractXmlTag(xml, 'ETag') };
}

export async function abortR2MultipartUpload(params: {
  config: R2Config;
  key: string;
  uploadId: string;
}): Promise<void> {
  await signedR2Fetch({
    config: params.config,
    method: 'DELETE',
    key: params.key,
    queryParams: { uploadId: params.uploadId },
  });
}

export async function headR2Object(params: {
  config: R2Config;
  key: string;
}): Promise<{ exists: boolean; sizeBytes: number; contentType: string; etag?: string }> {
  const res = await signedR2Fetch({
    config: params.config,
    method: 'HEAD',
    key: params.key,
  });
  if (res.status === 404) {
    return { exists: false, sizeBytes: 0, contentType: '' };
  }
  if (!res.ok) {
    throw Object.assign(new Error(`R2 object check failed (HTTP ${res.status}).`), {
      statusCode: 502,
      code: 'R2_HEAD_FAILED',
    });
  }
  return {
    exists: true,
    sizeBytes: Number.parseInt(res.headers.get('content-length') || '0', 10) || 0,
    contentType: res.headers.get('content-type') || 'application/octet-stream',
    etag: (res.headers.get('etag') || '').replace(/"/g, '') || undefined,
  };
}

export async function deleteR2Object(params: {
  config: R2Config;
  key: string;
}): Promise<void> {
  const res = await signedR2Fetch({
    config: params.config,
    method: 'DELETE',
    key: params.key,
  });
  if (!res.ok && res.status !== 404) {
    throw Object.assign(new Error(`Failed to delete R2 object (HTTP ${res.status}).`), {
      statusCode: 502,
      code: 'R2_DELETE_FAILED',
    });
  }
}

export async function putR2JsonObject(params: {
  config: R2Config;
  key: string;
  data: unknown;
}): Promise<{ sizeBytes: number }> {
  const payload = JSON.stringify(params.data);
  const buf = Buffer.from(payload, 'utf8');
  if (buf.byteLength > R2_MAX_BACKUP_BYTES) {
    throw Object.assign(
      new Error(`Backup snapshot exceeds the ${Math.round(R2_MAX_BACKUP_BYTES / 1024)} KB limit.`),
      { statusCode: 413, code: 'R2_BACKUP_TOO_LARGE' }
    );
  }
  const res = await signedR2Fetch({
    config: params.config,
    method: 'PUT',
    key: params.key,
    contentType: 'application/json; charset=utf-8',
    body: buf,
  });
  if (!res.ok) {
    throw Object.assign(new Error(`Failed to save backup to Cloudflare R2 (HTTP ${res.status}).`), {
      statusCode: 502,
      code: 'R2_PUT_FAILED',
    });
  }
  return { sizeBytes: buf.byteLength };
}

export async function getR2JsonObject<T = unknown>(params: {
  config: R2Config;
  key: string;
}): Promise<T | null> {
  const res = await signedR2Fetch({
    config: params.config,
    method: 'GET',
    key: params.key,
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    throw Object.assign(new Error(`Failed to load backup from Cloudflare R2 (HTTP ${res.status}).`), {
      statusCode: 502,
      code: 'R2_GET_FAILED',
    });
  }
  const text = await res.text();
  if (text.length > R2_MAX_BACKUP_BYTES * 2) {
    throw Object.assign(new Error('Backup payload exceeds safe size limit.'), { statusCode: 502 });
  }
  return JSON.parse(text) as T;
}
