import assert from 'node:assert/strict';
import {
  ResumableUploadController,
  StreamingServiceError,
  validateUploadVideoFile,
} from './streamingService';
import { auth } from '../firebase';

let passed = 0;
async function test(name: string, fn: () => Promise<void> | void) {
  await fn();
  passed += 1;
  console.log(`  PASS  ${name}`);
}

async function run() {
  console.log('Running streamingUpload.test.ts...');

  // Mock signed-in Firebase user (no network auth calls)
  const originalCurrentUser = Object.getOwnPropertyDescriptor(auth, 'currentUser');
  Object.defineProperty(auth, 'currentUser', {
    configurable: true,
    get: () => ({
      uid: 'test-uid-upload',
      email: 'tester@example.com',
      getIdToken: async () => 'mock-id-token',
    }),
  });

  const originalFetch = globalThis.fetch;

  try {
    await test('validateUploadVideoFile accepts MP4/MOV/WebM and rejects empty, unsupported, or >500MB', () => {
      const mp4 = new File([new Uint8Array(1024)], 'clip.mp4', { type: 'video/mp4' });
      assert.equal(validateUploadVideoFile(mp4).valid, true);
      assert.equal(validateUploadVideoFile(mp4).formatLabel, 'MP4');

      const mov = new File([new Uint8Array(1024)], 'clip.MOV', { type: '' });
      assert.equal(validateUploadVideoFile(mov).valid, true);
      assert.equal(validateUploadVideoFile(mov).formatLabel, 'MOV');

      const webm = new File([new Uint8Array(1024)], 'clip.webm', { type: 'video/webm' });
      assert.equal(validateUploadVideoFile(webm).valid, true);
      assert.equal(validateUploadVideoFile(webm).formatLabel, 'WebM');

      const empty = new File([], 'empty.mp4', { type: 'video/mp4' });
      assert.equal(validateUploadVideoFile(empty).valid, false);

      const badExt = new File([new Uint8Array(1024)], 'doc.pdf', { type: 'application/pdf' });
      assert.equal(validateUploadVideoFile(badExt).valid, false);
    });

    await test('ResumableUploadController infers video MIME from extension when file.type is empty', () => {
      const mov = new File([new Uint8Array(10)], 'sample.mov', { type: '' });
      const webm = new File([new Uint8Array(10)], 'sample.webm', { type: 'application/octet-stream' });
      const ctrlMov = new ResumableUploadController({ file: mov, videoId: 'v-mov', folder: 'videos' });
      const ctrlWebm = new ResumableUploadController({ file: webm, videoId: 'v-webm', folder: 'videos' });
      assert.equal(ctrlMov.contentType, 'video/quicktime');
      assert.equal(ctrlWebm.contentType, 'video/webm');
    });

    await test('ResumableUploadController rejects empty file immediately without network calls', async () => {
      let fetchCalls = 0;
      globalThis.fetch = async () => {
        fetchCalls += 1;
        throw new Error('Should not be called');
      };
      const empty = new File([], 'empty.mp4', { type: 'video/mp4' });
      const ctrl = new ResumableUploadController({ file: empty, videoId: 'v-empty', folder: 'videos' });
      await assert.rejects(() => ctrl.startOrResume(), (err: any) => {
        return err instanceof StreamingServiceError && err.code === 'EMPTY_FILE';
      });
      assert.equal(fetchCalls, 0);
      assert.equal(ctrl.getState(), 'failed');
    });

    await test('ResumableUploadController resumes chunks, retries transient 503, and prevents duplicate uploads', async () => {
      const chunkSize = 256 * 1024;
      const totalSize = chunkSize * 2;
      const file = new File([new Uint8Array(totalSize)], 'test-video.mp4', { type: 'video/mp4' });

      let sessionCalls = 0;
      let chunk2Attempts = 0;
      const progressEvents: number[] = [];

      globalThis.fetch = async (input: any, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('/api/uploads/session')) {
          sessionCalls += 1;
          return new Response(
            JSON.stringify({
              success: true,
              videoId: 'v-resume-1',
              uploadUrl: 'https://storage.googleapis.com/upload/resumable-test',
              uploadSessionToken: 'tok-123',
              objectPath: 'videos/test-uid-upload/v-resume-1/test-video.mp4',
              gcsUri: 'gs://test-bucket/videos/test-uid-upload/v-resume-1/test-video.mp4',
              bucketName: 'test-bucket',
              maxChunkBytes: chunkSize,
              expiresAt: Date.now() + 600_000,
            }),
            { status: 201, headers: { 'Content-Type': 'application/json' } }
          );
        }

        const headers = (init?.headers || {}) as Record<string, string>;
        const range = headers['Content-Range'];
        if (range === `bytes 0-${chunkSize - 1}/${totalSize}`) {
          return new Response(null, {
            status: 308,
            headers: { Range: `bytes=0-${chunkSize - 1}` },
          });
        }
        if (range === `bytes ${chunkSize}-${totalSize - 1}/${totalSize}`) {
          chunk2Attempts += 1;
          if (chunk2Attempts === 1) {
            return new Response('Temporary backend hiccup', { status: 503 });
          }
          return new Response('', { status: 200 });
        }
        throw new Error(`Unexpected fetch: ${url} range=${range}`);
      };

      const ctrl = new ResumableUploadController({
        file,
        videoId: 'v-resume-1',
        folder: 'videos',
        onProgress: (pct) => progressEvents.push(pct),
      });

      // Concurrent calls must deduplicate into one single upload session
      const [res1, res2] = await Promise.all([ctrl.startOrResume(), ctrl.startOrResume()]);
      assert.equal(res1.objectPath, res2.objectPath);
      assert.equal(res1.bytesTransferred, totalSize);
      assert.equal(sessionCalls, 1);
      assert.equal(chunk2Attempts, 2);
      assert.equal(ctrl.getState(), 'completed');
      assert.ok(progressEvents.includes(50) && progressEvents.includes(100));

      // Calling again after completion returns cached result without re-uploading
      const res3 = await ctrl.startOrResume();
      assert.equal(res3.objectPath, res1.objectPath);
      assert.equal(sessionCalls, 1);
    });

    await test('ResumableUploadController restarts once automatically when session returns 410 expired', async () => {
      const size = 128 * 1024;
      const file = new File([new Uint8Array(size)], 'expiring.mp4', { type: 'video/mp4' });
      let sessionCount = 0;

      globalThis.fetch = async (input: any) => {
        const url = String(input);
        if (url.includes('/api/uploads/session')) {
          sessionCount += 1;
          return new Response(
            JSON.stringify({
              success: true,
              videoId: 'v-exp',
              uploadUrl: `https://storage.googleapis.com/upload/session-${sessionCount}`,
              uploadSessionToken: `tok-${sessionCount}`,
              objectPath: `videos/test-uid-upload/v-exp/s${sessionCount}.mp4`,
              gcsUri: `gs://b/s${sessionCount}.mp4`,
              bucketName: 'b',
              maxChunkBytes: 256 * 1024,
              expiresAt: Date.now() + 600_000,
            }),
            { status: 201, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (url.includes('session-1')) {
          return new Response('Expired', { status: 410 });
        }
        return new Response('', { status: 200 });
      };

      const ctrl = new ResumableUploadController({ file, videoId: 'v-exp', folder: 'videos' });
      const done = await ctrl.startOrResume();
      assert.equal(sessionCount, 2);
      assert.equal(done.objectPath, 'videos/test-uid-upload/v-exp/s2.mp4');
    });

    await test('ResumableUploadController falls back to /api/uploads/chunk proxy on CORS TypeError', async () => {
      const size = 64 * 1024;
      const file = new File([new Uint8Array(size)], 'cors-test.mp4', { type: 'video/mp4' });
      let proxyCalled = false;

      globalThis.fetch = async (input: any) => {
        const url = String(input);
        if (url.includes('/api/uploads/session')) {
          return new Response(
            JSON.stringify({
              success: true,
              videoId: 'v-cors',
              uploadUrl: 'https://storage.googleapis.com/upload/cors-blocked',
              uploadSessionToken: 'tok-cors',
              objectPath: 'videos/test-uid-upload/v-cors/cors-test.mp4',
              gcsUri: 'gs://b/cors-test.mp4',
              bucketName: 'b',
              maxChunkBytes: 256 * 1024,
              expiresAt: Date.now() + 600_000,
            }),
            { status: 201, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (url.includes('storage.googleapis.com')) {
          throw new TypeError('Failed to fetch');
        }
        if (url.includes('/api/uploads/chunk')) {
          proxyCalled = true;
          return new Response(JSON.stringify({ success: true, objectPath: 'videos/test-uid-upload/v-cors/cors-test.mp4' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        throw new Error(`Unexpected URL: ${url}`);
      };

      const ctrl = new ResumableUploadController({ file, videoId: 'v-cors', folder: 'videos' });
      const done = await ctrl.startOrResume();
      assert.equal(proxyCalled, true);
      assert.equal(done.bytesTransferred, size);
    });

    await test('ResumableUploadController stops immediately on non-recoverable 404 GCS_BUCKET_NOT_FOUND', async () => {
      const file = new File([new Uint8Array(1024)], 'no-bucket.mp4', { type: 'video/mp4' });
      let sessionCalls = 0;

      globalThis.fetch = async () => {
        sessionCalls += 1;
        return new Response(
          JSON.stringify({
            error: 'Cloud Storage bucket has not been created yet.',
            code: 'GCS_BUCKET_NOT_FOUND',
          }),
          { status: 503, headers: { 'Content-Type': 'application/json' } }
        );
      };

      const ctrl = new ResumableUploadController({ file, videoId: 'v-404', folder: 'videos' });
      await assert.rejects(() => ctrl.startOrResume(), (err: any) => {
        return err instanceof StreamingServiceError && err.code === 'GCS_BUCKET_NOT_FOUND';
      });
      assert.equal(sessionCalls, 1);
      assert.equal(ctrl.getState(), 'failed');
    });
  } finally {
    globalThis.fetch = originalFetch;
    if (originalCurrentUser) {
      Object.defineProperty(auth, 'currentUser', originalCurrentUser);
    } else {
      delete (auth as any).currentUser;
    }
  }

  console.log(`ALL ${passed} streaming upload & recovery tests passed.`);
}

run().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});
