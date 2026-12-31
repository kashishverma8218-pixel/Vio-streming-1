import express, { Response } from 'express';
import rateLimit from 'express-rate-limit';
import {
  AuthenticatedRequest,
  requireFirebaseAuth,
  verifyFirebaseAppCheck,
} from './firebaseAdmin';
import { sanitizeLogError } from './securityHelpers';
import {
  abortR2MultipartUpload,
  buildUserR2ObjectKey,
  checkR2Health,
  completeR2MultipartUpload,
  createR2MultipartUpload,
  createR2PresignedUrl,
  deleteR2Object,
  getR2JsonObject,
  headR2Object,
  isOwnedR2ObjectKey,
  listUserR2Storage,
  loadR2Config,
  putR2JsonObject,
  R2_MULTIPART_CHUNK_BYTES,
  R2_SINGLE_PUT_THRESHOLD_BYTES,
  R2MediaFolder,
  signR2MultipartToken,
  validateR2UploadInput,
  verifyR2MultipartToken,
} from './r2StorageService';

const VALID_FOLDERS = new Set<R2MediaFolder>(['videos', 'reels', 'thumbnails', 'avatars', 'app-backup']);

export function createR2Router() {
  const router = express.Router();

  const r2UploadLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 60,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      error: 'Too many Cloudflare R2 upload requests. Please wait a few minutes and retry.',
      code: 'R2_RATE_LIMITED',
    },
  });

  // All R2 endpoints require authenticated Firebase user (Gmail / Account UID isolation)
  router.use(verifyFirebaseAppCheck, requireFirebaseAuth);

  // 1. Real Cloudflare R2 readiness status (never reveals secrets)
  router.get('/status', async (_req: AuthenticatedRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const health = await checkR2Health();
    return res.json(health);
  });

  // 2. Per-user storage breakdown (strictly scoped to users/{uid}/)
  router.get('/my-storage', async (req: AuthenticatedRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const uid = req.user?.uid;
    if (!uid) return res.status(401).json({ error: 'Authentication required.' });

    const config = loadR2Config();
    if (!config.configured) {
      return res.json({
        configured: false,
        bucketName: '',
        totalFiles: 0,
        totalBytes: 0,
        truncated: false,
        breakdown: {
          videos: { files: 0, bytes: 0 },
          reels: { files: 0, bytes: 0 },
          thumbnails: { files: 0, bytes: 0 },
          avatars: { files: 0, bytes: 0 },
          'app-backup': { files: 0, bytes: 0 },
          other: { files: 0, bytes: 0 },
        },
        objects: [],
        setupHint:
          'Set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, and R2_BUCKET_NAME on the server to activate Cloudflare R2 cloud storage.',
      });
    }

    try {
      const usage = await listUserR2Storage(uid, config);
      return res.json(usage);
    } catch (err: any) {
      console.error('[R2 my-storage]', sanitizeLogError(err));
      return res.status(502).json({
        error: 'Could not read your Cloudflare R2 storage usage right now.',
        code: 'R2_LIST_FAILED',
      });
    }
  });

  // 3. Create direct presigned PUT session (<= 32 MiB) or Multipart Upload (> 32 MiB)
  router.post('/upload-session', r2UploadLimiter, async (req: AuthenticatedRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const uid = req.user?.uid;
    if (!uid) return res.status(401).json({ error: 'Authentication required.' });

    const config = loadR2Config();
    if (!config.configured) {
      return res.status(503).json({
        error: config.configError || 'Cloudflare R2 is not configured on the server yet.',
        code: 'R2_NOT_CONFIGURED',
      });
    }

    const { folder = 'videos', fileName, contentType, fileSizeBytes, itemId } = req.body || {};
    if (!VALID_FOLDERS.has(folder)) {
      return res.status(400).json({ error: 'Invalid upload folder.', code: 'INVALID_FOLDER' });
    }
    if (typeof fileName !== 'string' || !fileName.trim() || fileName.length > 255) {
      return res.status(400).json({ error: 'fileName must be a non-empty string (max 255 chars).' });
    }
    if (typeof contentType !== 'string' || !contentType.trim() || contentType.length > 128) {
      return res.status(400).json({ error: 'contentType must be a valid MIME type string.' });
    }
    if (typeof fileSizeBytes !== 'number' || !Number.isFinite(fileSizeBytes)) {
      return res.status(400).json({ error: 'fileSizeBytes must be a valid number.' });
    }

    try {
      const { normalizedMime } = validateR2UploadInput({
        folder,
        fileName,
        contentType,
        fileSizeBytes,
      });

      const objectKey = buildUserR2ObjectKey(
        uid,
        folder,
        fileName,
        typeof itemId === 'string' ? itemId : undefined
      );

      if (fileSizeBytes <= R2_SINGLE_PUT_THRESHOLD_BYTES) {
        const uploadUrl = createR2PresignedUrl({
          config,
          method: 'PUT',
          key: objectKey,
          contentType: normalizedMime,
          expiresInSeconds: 900,
        });
        return res.status(201).json({
          mode: 'single',
          key: objectKey,
          contentType: normalizedMime,
          uploadUrl,
          publicUrl:
            config.publicBaseUrl && folder !== 'app-backup'
              ? `${config.publicBaseUrl}/${objectKey}`
              : null,
          expiresInSeconds: 900,
        });
      }

      const uploadId = await createR2MultipartUpload({
        config,
        key: objectKey,
        contentType: normalizedMime,
      });
      const exp = Date.now() + 24 * 60 * 60 * 1000;
      const multipartToken = signR2MultipartToken({
        uid,
        key: objectKey,
        uploadId,
        contentType: normalizedMime,
        fileSizeBytes,
        exp,
      });

      return res.status(201).json({
        mode: 'multipart',
        key: objectKey,
        contentType: normalizedMime,
        chunkSizeBytes: R2_MULTIPART_CHUNK_BYTES,
        multipartToken,
        publicUrl:
          config.publicBaseUrl && folder !== 'app-backup'
            ? `${config.publicBaseUrl}/${objectKey}`
            : null,
        expiresAt: exp,
      });
    } catch (err: any) {
      const status = typeof err?.statusCode === 'number' ? err.statusCode : 502;
      console.error('[R2 upload-session]', sanitizeLogError(err));
      return res.status(status).json({
        error: status < 500 ? err?.message || 'Invalid upload request.' : 'Failed to initialize Cloudflare R2 upload.',
        code: err?.code || 'R2_UPLOAD_SESSION_ERROR',
      });
    }
  });

  // 4. Sign a single part URL for an active R2 multipart upload
  router.post('/multipart/part-url', r2UploadLimiter, (req: AuthenticatedRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const uid = req.user?.uid;
    const { multipartToken, partNumber } = req.body || {};
    const session = verifyR2MultipartToken(multipartToken);
    if (!session || session.uid !== uid) {
      return res.status(403).json({ error: 'Invalid or expired multipart upload session.' });
    }
    const parsedPart = Number(partNumber);
    if (!Number.isInteger(parsedPart) || parsedPart < 1 || parsedPart > 10000) {
      return res.status(400).json({ error: 'partNumber must be an integer between 1 and 10000.' });
    }

    const config = loadR2Config();
    if (!config.configured) {
      return res.status(503).json({ error: 'Cloudflare R2 is not configured.', code: 'R2_NOT_CONFIGURED' });
    }

    const uploadUrl = createR2PresignedUrl({
      config,
      method: 'PUT',
      key: session.key,
      expiresInSeconds: 900,
      queryParams: {
        partNumber: parsedPart,
        uploadId: session.uploadId,
      },
    });
    return res.json({ partNumber: parsedPart, uploadUrl });
  });

  // 5. Complete R2 multipart upload and confirm object metadata
  router.post('/multipart/complete', r2UploadLimiter, async (req: AuthenticatedRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const uid = req.user?.uid;
    const { multipartToken, parts } = req.body || {};
    const session = verifyR2MultipartToken(multipartToken);
    if (!session || session.uid !== uid) {
      return res.status(403).json({ error: 'Invalid or expired multipart upload session.' });
    }
    if (!Array.isArray(parts) || parts.length === 0) {
      return res.status(400).json({ error: 'parts array with ETags is required.' });
    }

    const config = loadR2Config();
    if (!config.configured) {
      return res.status(503).json({ error: 'Cloudflare R2 is not configured.', code: 'R2_NOT_CONFIGURED' });
    }

    try {
      await completeR2MultipartUpload({
        config,
        key: session.key,
        uploadId: session.uploadId,
        parts,
      });
      const verified = await headR2Object({ config, key: session.key });
      return res.json({
        success: true,
        key: session.key,
        sizeBytes: verified.sizeBytes,
        contentType: verified.contentType,
        publicUrl: config.publicBaseUrl ? `${config.publicBaseUrl}/${session.key}` : null,
      });
    } catch (err: any) {
      console.error('[R2 multipart/complete]', sanitizeLogError(err));
      return res.status(502).json({
        error: 'Could not finalize Cloudflare R2 multipart upload.',
        code: err?.code || 'R2_MULTIPART_COMPLETE_FAILED',
      });
    }
  });

  // 6. Abort an interrupted multipart upload to avoid orphaned R2 storage
  router.post('/multipart/abort', async (req: AuthenticatedRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const uid = req.user?.uid;
    const { multipartToken } = req.body || {};
    const session = verifyR2MultipartToken(multipartToken);
    if (!session || session.uid !== uid) {
      return res.status(403).json({ error: 'Invalid or expired multipart upload session.' });
    }
    const config = loadR2Config();
    if (!config.configured) {
      return res.status(503).json({ error: 'Cloudflare R2 is not configured.' });
    }
    try {
      await abortR2MultipartUpload({ config, key: session.key, uploadId: session.uploadId });
      return res.json({ success: true });
    } catch (err: any) {
      console.error('[R2 multipart/abort]', sanitizeLogError(err));
      return res.status(502).json({ error: 'Failed to abort R2 multipart upload.' });
    }
  });

  // 7. Verify user-owned R2 object exists
  router.get('/verify', async (req: AuthenticatedRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const uid = req.user?.uid;
    const safeKey = isOwnedR2ObjectKey(req.query.key, uid);
    if (!safeKey) {
      return res.status(403).json({ error: 'Forbidden R2 object key.' });
    }
    const config = loadR2Config();
    if (!config.configured) {
      return res.status(503).json({ error: 'Cloudflare R2 is not configured.' });
    }
    try {
      const info = await headR2Object({ config, key: safeKey });
      if (!info.exists) return res.status(404).json({ exists: false, error: 'Object not found in R2.' });
      return res.json({ ...info, key: safeKey });
    } catch (err: any) {
      console.error('[R2 verify]', sanitizeLogError(err));
      return res.status(502).json({ error: 'Could not verify R2 object.' });
    }
  });

  // 8. Generate a short-lived signed GET URL strictly for the signed-in user's own object
  router.get('/signed-url', async (req: AuthenticatedRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const uid = req.user?.uid;
    const safeKey = isOwnedR2ObjectKey(req.query.key, uid);
    if (!safeKey) {
      return res.status(403).json({ error: 'Forbidden R2 object key.' });
    }
    const config = loadR2Config();
    if (!config.configured) {
      return res.status(503).json({ error: 'Cloudflare R2 is not configured.' });
    }
    try {
      const url = createR2PresignedUrl({
        config,
        method: 'GET',
        key: safeKey,
        expiresInSeconds: 900,
      });
      return res.json({ url, expiresInSeconds: 900 });
    } catch (err: any) {
      console.error('[R2 signed-url]', sanitizeLogError(err));
      return res.status(502).json({ error: 'Failed to sign Cloudflare R2 read URL.' });
    }
  });

  // 9. Delete a user-owned object from Cloudflare R2
  router.delete('/object', async (req: AuthenticatedRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const uid = req.user?.uid;
    const rawKey = typeof req.query.key === 'string' ? req.query.key : req.body?.key;
    const safeKey = isOwnedR2ObjectKey(rawKey, uid);
    if (!safeKey) {
      return res.status(403).json({ error: 'Forbidden R2 object key.' });
    }
    const config = loadR2Config();
    if (!config.configured) {
      return res.status(503).json({ error: 'Cloudflare R2 is not configured.' });
    }
    try {
      await deleteR2Object({ config, key: safeKey });
      return res.json({ success: true, key: safeKey });
    } catch (err: any) {
      console.error('[R2 delete]', sanitizeLogError(err));
      return res.status(502).json({ error: 'Failed to delete object from Cloudflare R2.' });
    }
  });

  // 10. Save compact Gmail-linked app preference backup to R2 (users/{uid}/app-backup/latest.json)
  router.post('/account-backup', r2UploadLimiter, async (req: AuthenticatedRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const uid = req.user?.uid;
    if (!uid) return res.status(401).json({ error: 'Authentication required.' });

    const config = loadR2Config();
    if (!config.configured) {
      return res.status(503).json({
        error: config.configError || 'Cloudflare R2 is not configured on the server yet.',
        code: 'R2_NOT_CONFIGURED',
      });
    }

    const { snapshot } = req.body || {};
    if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
      return res.status(400).json({ error: 'A valid backup snapshot object is required.' });
    }

    const sanitizedPayload = {
      version: 1,
      uid,
      email: typeof req.user?.email === 'string' ? req.user.email : null,
      savedAt: Date.now(),
      preferences: snapshot.preferences && typeof snapshot.preferences === 'object' ? snapshot.preferences : {},
    };

    try {
      const key = buildUserR2ObjectKey(uid, 'app-backup', 'latest.json');
      const result = await putR2JsonObject({ config, key, data: sanitizedPayload });
      return res.status(200).json({
        success: true,
        key,
        sizeBytes: result.sizeBytes,
        savedAt: sanitizedPayload.savedAt,
      });
    } catch (err: any) {
      const status = typeof err?.statusCode === 'number' ? err.statusCode : 502;
      console.error('[R2 account-backup POST]', sanitizeLogError(err));
      return res.status(status).json({
        error: status < 500 ? err?.message || 'Backup rejected.' : 'Failed to save backup to Cloudflare R2.',
      });
    }
  });

  // 11. Restore Gmail-linked app preference backup from R2
  router.get('/account-backup', async (req: AuthenticatedRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const uid = req.user?.uid;
    if (!uid) return res.status(401).json({ error: 'Authentication required.' });

    const config = loadR2Config();
    if (!config.configured) {
      return res.status(503).json({
        error: 'Cloudflare R2 is not configured on the server yet.',
        code: 'R2_NOT_CONFIGURED',
      });
    }

    try {
      const key = buildUserR2ObjectKey(uid, 'app-backup', 'latest.json');
      const backup = await getR2JsonObject<{
        version: number;
        uid: string;
        email: string | null;
        savedAt: number;
        preferences: Record<string, unknown>;
      }>({ config, key });
      if (!backup || backup.uid !== uid) {
        return res.status(404).json({ exists: false, error: 'No cloud backup found for this account yet.' });
      }
      return res.json({ exists: true, backup });
    } catch (err: any) {
      console.error('[R2 account-backup GET]', sanitizeLogError(err));
      return res.status(502).json({ error: 'Failed to load backup from Cloudflare R2.' });
    }
  });

  return router;
}
