import assert from 'node:assert/strict';
import {
  buildUserR2ObjectKey,
  createR2PresignedUrl,
  isOwnedR2ObjectKey,
  loadR2Config,
  parseR2ListObjectsXml,
  sanitizeR2FileName,
  validateR2UploadInput,
} from './r2StorageService';

// 1. Unconfigured env returns configured:false safely
const emptyCfg = loadR2Config({});
assert.equal(emptyCfg.configured, false);
assert.equal(emptyCfg.endpointOrigin, '');

// 2. Rejects malformed account ID (prevents SSRF)
const badAccountCfg = loadR2Config({
  R2_ACCOUNT_ID: 'evil.com/path',
  R2_ACCESS_KEY_ID: 'abc',
  R2_SECRET_ACCESS_KEY: 'def',
  R2_BUCKET_NAME: 'vio-media',
});
assert.equal(badAccountCfg.configured, false);
assert.match(badAccountCfg.configError || '', /32-character/);

// 3. Valid config builds deterministic Cloudflare R2 HTTPS endpoint
const validCfg = loadR2Config({
  R2_ACCOUNT_ID: '0123456789abcdef0123456789abcdef',
  R2_ACCESS_KEY_ID: 'test-access-key',
  R2_SECRET_ACCESS_KEY: 'test-secret-key',
  R2_BUCKET_NAME: 'vio-streaming-media',
  R2_PUBLIC_BASE_URL: 'https://media.viostreaming.example/',
});
assert.equal(validCfg.configured, true);
assert.equal(
  validCfg.endpointOrigin,
  'https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com'
);
assert.equal(validCfg.publicBaseUrl, 'https://media.viostreaming.example');

// 4. Rejects private/loopback/http public base URL
const badCdnCfg = loadR2Config({
  R2_ACCOUNT_ID: '0123456789abcdef0123456789abcdef',
  R2_ACCESS_KEY_ID: 'test-access-key',
  R2_SECRET_ACCESS_KEY: 'test-secret-key',
  R2_BUCKET_NAME: 'vio-streaming-media',
  R2_PUBLIC_BASE_URL: 'http://127.0.0.1:8080',
});
assert.equal(badCdnCfg.publicBaseUrl, '');

// 5. Key building & strict per-user ownership isolation
assert.equal(sanitizeR2FileName('../../secret video?.mp4'), 'secret_video_.mp4');
const videoKey = buildUserR2ObjectKey('user_abc123', 'videos', 'my clip.mp4', 'vid_01');
assert.ok(videoKey.startsWith('users/user_abc123/videos/vid_01/'));
assert.equal(isOwnedR2ObjectKey(videoKey, 'user_abc123'), videoKey);
assert.equal(isOwnedR2ObjectKey(videoKey, 'other_user'), null);
assert.equal(isOwnedR2ObjectKey('users/user_abc123/../other_user/videos/a.mp4', 'user_abc123'), null);
assert.equal(isOwnedR2ObjectKey('users/user_abc123/../../etc/passwd', 'user_abc123'), null);

// 6. Backup key always stays pinned to latest.json inside user's own namespace
assert.equal(
  buildUserR2ObjectKey('user_abc123', 'app-backup', '../../hack.json'),
  'users/user_abc123/app-backup/latest.json'
);

// 7. Upload MIME and size validation
const okVideo = validateR2UploadInput({
  folder: 'videos',
  fileName: 'vlog.mp4',
  contentType: 'video/mp4',
  fileSizeBytes: 1024 * 1024,
});
assert.equal(okVideo.normalizedMime, 'video/mp4');

assert.throws(
  () =>
    validateR2UploadInput({
      folder: 'videos',
      fileName: 'script.exe',
      contentType: 'application/x-msdownload',
      fileSizeBytes: 1000,
    }),
  /Unsupported video format/
);

assert.throws(
  () =>
    validateR2UploadInput({
      folder: 'thumbnails',
      fileName: 'huge.png',
      contentType: 'image/png',
      fileSizeBytes: 10 * 1024 * 1024,
    }),
  /exceeds/
);

// 8. SigV4 presigned URL structure (PUT & GET)
const fixedDate = new Date('2026-12-31T10:00:00.000Z');
const putUrl = createR2PresignedUrl({
  config: validCfg,
  method: 'PUT',
  key: 'users/user_abc123/videos/v1/demo.mp4',
  contentType: 'video/mp4',
  expiresInSeconds: 600,
  now: fixedDate,
});
assert.ok(putUrl.startsWith(`${validCfg.endpointOrigin}/vio-streaming-media/users/user_abc123/videos/v1/demo.mp4?`));
assert.ok(putUrl.includes('X-Amz-Algorithm=AWS4-HMAC-SHA256'));
assert.ok(putUrl.includes('X-Amz-SignedHeaders=content-type%3Bhost'));
assert.ok(putUrl.includes('X-Amz-Signature='));
assert.ok(!putUrl.includes('test-secret-key'));

// 9. ListObjectsV2 XML parsing
const sampleXml = `
<ListBucketResult>
  <IsTruncated>false</IsTruncated>
  <Contents>
    <Key>users/user_abc123/videos/v1/1700_clip.mp4</Key>
    <LastModified>2026-12-31T08:00:00.000Z</LastModified>
    <ETag>&quot;abc123&quot;</ETag>
    <Size>204800</Size>
  </Contents>
  <Contents>
    <Key>users/user_abc123/app-backup/latest.json</Key>
    <LastModified>2026-12-31T09:00:00.000Z</LastModified>
    <ETag>&quot;def456&quot;</ETag>
    <Size>512</Size>
  </Contents>
</ListBucketResult>`;
const parsed = parseR2ListObjectsXml(sampleXml, validCfg.publicBaseUrl);
assert.equal(parsed.truncated, false);
assert.equal(parsed.objects.length, 2);
assert.equal(parsed.objects[0].folder, 'videos');
assert.equal(parsed.objects[0].sizeBytes, 204800);
assert.equal(
  parsed.objects[0].publicUrl,
  'https://media.viostreaming.example/users/user_abc123/videos/v1/1700_clip.mp4'
);
assert.equal(parsed.objects[1].folder, 'app-backup');
assert.equal(parsed.objects[1].publicUrl, null); // backups are never exposed via public CDN URL

console.log('r2StorageService tests passed');
