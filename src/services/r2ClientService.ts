import { auth, getOptionalAppCheckToken } from '../firebase';
import { ApiRequestError, parseSafeJsonResponse, resolveApiUrl } from '../config/apiConfig';

export type R2ClientFolder = 'videos' | 'reels' | 'thumbnails' | 'avatars' | 'app-backup';

export interface R2StatusResponse {
  configured: boolean;
  accessible: boolean;
  bucketName: string;
  publicCdnConfigured: boolean;
  error?: string;
}

export interface R2ClientObject {
  key: string;
  folder: R2ClientFolder | 'other';
  fileName: string;
  sizeBytes: number;
  lastModified: string;
  etag?: string;
  publicUrl?: string | null;
}

export interface R2MyStorageResponse {
  configured: boolean;
  bucketName: string;
  totalFiles: number;
  totalBytes: number;
  truncated: boolean;
  breakdown: Record<R2ClientFolder | 'other', { files: number; bytes: number }>;
  objects: R2ClientObject[];
  setupHint?: string;
}

export interface R2UploadProgress {
  pct: number;
  bytesTransferred: number;
  totalBytes: number;
  mode: 'single' | 'multipart';
  partNumber?: number;
  totalParts?: number;
}

export interface R2UploadResult {
  key: string;
  contentType: string;
  sizeBytes: number;
  publicUrl: string | null;
  mode: 'single' | 'multipart';
}

export interface R2AccountBackup {
  version: number;
  uid: string;
  email: string | null;
  savedAt: number;
  preferences: Record<string, string>;
}

async function getAuthHeaders(extra: Record<string, string> = {}): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in with your Google/Gmail account to access your cloud vault.');
  }
  const idToken = await user.getIdToken();
  const appCheckToken = await getOptionalAppCheckToken();
  const headers: Record<string, string> = {
    Authorization: `Bearer ${idToken}`,
    ...extra,
  };
  if (appCheckToken) {
    headers['X-Firebase-AppCheck'] = appCheckToken;
  }
  return headers;
}

async function r2ApiJson<T>(path: string, init: RequestInit = {}, label = 'Cloudflare R2 request'): Promise<T> {
  const isJsonBody = typeof init.body === 'string';
  const headers = await getAuthHeaders({
    ...(isJsonBody ? { 'Content-Type': 'application/json' } : {}),
    ...((init.headers as Record<string, string>) || {}),
  });
  const res = await fetch(resolveApiUrl(path), { ...init, headers });
  try {
    return await parseSafeJsonResponse<T>(res, label);
  } catch (err) {
    if (err instanceof ApiRequestError) throw err;
    throw new Error((err as Error)?.message || `${label} failed.`);
  }
}

export async function fetchR2Status(): Promise<R2StatusResponse> {
  return r2ApiJson<R2StatusResponse>('/api/r2/status', { method: 'GET' }, 'R2 status');
}

export async function fetchMyR2Storage(): Promise<R2MyStorageResponse> {
  return r2ApiJson<R2MyStorageResponse>('/api/r2/my-storage', { method: 'GET' }, 'R2 storage list');
}

export async function getSignedR2ReadUrl(key: string): Promise<string> {
  const data = await r2ApiJson<{ url: string }>(
    `/api/r2/signed-url?key=${encodeURIComponent(key)}`,
    { method: 'GET' },
    'R2 signed URL'
  );
  return data.url;
}

export async function deleteMyR2Object(key: string): Promise<void> {
  await r2ApiJson<{ success: boolean }>(
    `/api/r2/object?key=${encodeURIComponent(key)}`,
    { method: 'DELETE' },
    'R2 delete'
  );
}

export async function saveR2AccountBackup(preferences: Record<string, string>): Promise<{
  success: boolean;
  key: string;
  sizeBytes: number;
  savedAt: number;
}> {
  return r2ApiJson(
    '/api/r2/account-backup',
    {
      method: 'POST',
      body: JSON.stringify({ snapshot: { preferences } }),
    },
    'R2 account backup'
  );
}

export async function loadR2AccountBackup(): Promise<{
  exists: boolean;
  backup?: R2AccountBackup;
}> {
  try {
    return await r2ApiJson('/api/r2/account-backup', { method: 'GET' }, 'R2 restore backup');
  } catch (err: any) {
    if (err instanceof ApiRequestError && err.statusCode === 404) {
      return { exists: false };
    }
    throw err;
  }
}

function uploadBlobWithProgress(
  url: string,
  body: Blob,
  contentType: string | null,
  signal: AbortSignal | undefined,
  onProgress: (loaded: number) => void,
  timeoutMs: number = 90_000
): Promise<{ etag: string | null }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url, true);
    xhr.timeout = timeoutMs;
    if (contentType) {
      xhr.setRequestHeader('Content-Type', contentType);
    }

    const onAbort = () => xhr.abort();
    if (signal) {
      if (signal.aborted) {
        reject(new DOMException('Upload canceled', 'AbortError'));
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }

    const cleanup = () => {
      if (signal) signal.removeEventListener('abort', onAbort);
    };

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable) onProgress(ev.loaded);
    };
    xhr.onload = () => {
      cleanup();
      if (xhr.status >= 200 && xhr.status < 300) {
        const etag = xhr.getResponseHeader('ETag') || xhr.getResponseHeader('etag');
        resolve({ etag });
      } else {
        reject(
          Object.assign(
            new Error(`Cloudflare R2 upload rejected (HTTP ${xhr.status}). Check R2 bucket CORS policy.`),
            { statusCode: xhr.status }
          )
        );
      }
    };
    xhr.onerror = () => {
      cleanup();
      reject(new Error('Network or CORS error uploading directly to Cloudflare R2.'));
    };
    xhr.ontimeout = () => {
      cleanup();
      reject(
        Object.assign(new Error('Cloudflare R2 upload chunk timed out. Check your connection and retry.'), {
          statusCode: 408,
        })
      );
    };
    xhr.onabort = () => {
      cleanup();
      reject(new DOMException('Upload canceled', 'AbortError'));
    };
    xhr.send(body);
  });
}

async function uploadBlobWithRetry(
  url: string,
  body: Blob,
  contentType: string | null,
  signal: AbortSignal | undefined,
  onProgress: (loaded: number) => void
): Promise<{ etag: string | null }> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await uploadBlobWithProgress(url, body, contentType, signal, onProgress);
    } catch (err: any) {
      if (err?.name === 'AbortError' || signal?.aborted) {
        throw err;
      }
      const status = typeof err?.statusCode === 'number' ? err.statusCode : 0;
      if (status >= 400 && status < 500 && status !== 408 && status !== 429) {
        throw err;
      }
      lastErr = err;
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
      }
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Cloudflare R2 upload interrupted after retries.');
}

/**
 * Streams a video or image directly from the phone/browser to Cloudflare R2
 * (single PUT <= 32 MB, 8 MiB chunked Multipart Upload > 32 MB) so the file is
 * never buffered in backend RAM or stored permanently on the phone.
 */
export async function uploadFileToR2WithProgress(params: {
  file: File;
  folder: Exclude<R2ClientFolder, 'app-backup'>;
  itemId?: string;
  signal?: AbortSignal;
  onProgress?: (progress: R2UploadProgress) => void;
}): Promise<R2UploadResult> {
  const { file, folder, itemId, signal, onProgress } = params;
  const fallbackMime = folder === 'videos' || folder === 'reels' ? 'video/mp4' : 'image/jpeg';
  const contentType = file.type || fallbackMime;

  const session = await r2ApiJson<
    | {
        mode: 'single';
        key: string;
        contentType: string;
        uploadUrl: string;
        publicUrl: string | null;
      }
    | {
        mode: 'multipart';
        key: string;
        contentType: string;
        chunkSizeBytes: number;
        multipartToken: string;
        publicUrl: string | null;
      }
  >(
    '/api/r2/upload-session',
    {
      method: 'POST',
      body: JSON.stringify({
        folder,
        fileName: file.name,
        contentType,
        fileSizeBytes: file.size,
        itemId,
      }),
    },
    'R2 upload session'
  );

  if (session.mode === 'single') {
    await uploadBlobWithRetry(
      session.uploadUrl,
      file,
      session.contentType,
      signal,
      (loaded) => {
        onProgress?.({
          pct: file.size > 0 ? Math.min(100, Math.round((loaded / file.size) * 100)) : 100,
          bytesTransferred: loaded,
          totalBytes: file.size,
          mode: 'single',
        });
      }
    );
    return {
      key: session.key,
      contentType: session.contentType,
      sizeBytes: file.size,
      publicUrl: session.publicUrl,
      mode: 'single',
    };
  }

  const chunkSize = Math.max(5 * 1024 * 1024, session.chunkSizeBytes || 8 * 1024 * 1024);
  const totalParts = Math.ceil(file.size / chunkSize);
  const completedParts: Array<{ partNumber: number; etag: string }> = [];
  let bytesCommitted = 0;

  try {
    for (let partNumber = 1; partNumber <= totalParts; partNumber++) {
      if (signal?.aborted) {
        throw new DOMException('Upload canceled', 'AbortError');
      }
      const start = (partNumber - 1) * chunkSize;
      const end = Math.min(start + chunkSize, file.size);
      const blobSlice = file.slice(start, end);

      const { uploadUrl } = await r2ApiJson<{ partNumber: number; uploadUrl: string }>(
        '/api/r2/multipart/part-url',
        {
          method: 'POST',
          body: JSON.stringify({
            multipartToken: session.multipartToken,
            partNumber,
          }),
        },
        'R2 part URL'
      );

      const { etag } = await uploadBlobWithRetry(
        uploadUrl,
        blobSlice,
        null,
        signal,
        (loaded) => {
          const totalLoaded = Math.min(file.size, bytesCommitted + loaded);
          onProgress?.({
            pct: file.size > 0 ? Math.min(99, Math.round((totalLoaded / file.size) * 100)) : 99,
            bytesTransferred: totalLoaded,
            totalBytes: file.size,
            mode: 'multipart',
            partNumber,
            totalParts,
          });
        }
      );

      if (!etag) {
        throw new Error(
          'Cloudflare R2 did not expose the ETag header. Add "ETag" to ExposeHeaders in your R2 bucket CORS policy.'
        );
      }
      completedParts.push({ partNumber, etag });
      bytesCommitted = end;
    }

    const done = await r2ApiJson<{
      success: boolean;
      key: string;
      sizeBytes: number;
      contentType: string;
      publicUrl: string | null;
    }>(
      '/api/r2/multipart/complete',
      {
        method: 'POST',
        body: JSON.stringify({
          multipartToken: session.multipartToken,
          parts: completedParts,
        }),
      },
      'R2 complete upload'
    );

    onProgress?.({
      pct: 100,
      bytesTransferred: file.size,
      totalBytes: file.size,
      mode: 'multipart',
      partNumber: totalParts,
      totalParts,
    });

    return {
      key: done.key,
      contentType: done.contentType,
      sizeBytes: done.sizeBytes || file.size,
      publicUrl: done.publicUrl,
      mode: 'multipart',
    };
  } catch (err) {
    // Always abort incomplete multipart uploads so orphaned parts never waste R2 quota
    void r2ApiJson(
      '/api/r2/multipart/abort',
      {
        method: 'POST',
        body: JSON.stringify({ multipartToken: session.multipartToken }),
      },
      'R2 abort upload'
    ).catch(() => {});
    throw err;
  }
}
