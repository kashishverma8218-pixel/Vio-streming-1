import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';
import {
  RecommendationAntiSpamGuard,
  sanitizePreferencesPayload,
  validateRecommendationEventPayload,
} from './recommendationValidation';
import { createRecommendationRouter } from './recommendationRoutes';

let passed = 0;
function testSync(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`  PASS  ${name}`);
}

async function testAsync(name: string, fn: () => Promise<void>) {
  await fn();
  passed += 1;
  console.log(`  PASS  ${name}`);
}

async function run() {
  console.log('Running recommendationRoutes.test.ts...');

  testSync('validateRecommendationEventPayload rejects invalid ids, signals, and missing fields', () => {
    assert.equal(validateRecommendationEventPayload('', { signal: 'watch', contentId: 'v1' }).valid, false);
    assert.equal(validateRecommendationEventPayload('user1', { signal: 'hack_score', contentId: 'v1' }).valid, false);
    assert.equal(validateRecommendationEventPayload('user1', { signal: 'watch', contentId: '../etc/passwd' }).valid, false);
    assert.equal(validateRecommendationEventPayload('user1', { signal: 'watch' }).valid, false);
    assert.equal(validateRecommendationEventPayload('user1', { signal: 'hide_creator' }).valid, false);
    assert.equal(validateRecommendationEventPayload('user1', { signal: 'search', searchQuery: 'a' }).valid, false);
  });

  testSync('validateRecommendationEventPayload clamps forged watch duration and computes completion server-side', () => {
    const res = validateRecommendationEventPayload(
      'user1',
      {
        signal: 'watch',
        contentType: 'reel',
        feedType: 'reels',
        contentId: 'reel-123',
        creatorId: 'ch-1',
        watchDurationSeconds: 99_999,
        contentDurationSeconds: 20,
        completionRatio: 1.0, // attacker-supplied field must be ignored
        score: 999, // attacker-supplied field must be ignored
      },
      1_000_000
    );
    assert.equal(res.valid, true);
    assert.equal(res.event?.flaggedSuspicious, true);
    assert.equal(res.event?.flagReason, 'FORGED_WATCH_DURATION');
    assert.ok((res.event?.watchDurationSeconds || 0) <= 30);
    assert.equal(res.event?.serverCompletionRatio, 1);
  });

  testSync('RecommendationAntiSpamGuard suppresses duplicates, burst floods, and bot scans', () => {
    const guard = new RecommendationAntiSpamGuard({
      duplicateWindowMs: 10_000,
      burstWindowMs: 60_000,
      maxEventsPerWindow: 6,
      maxDistinctContentPerMinute: 4,
    });

    const t0 = 1_000_000;
    const first = guard.checkAndRecord({
      uid: 'u1',
      dedupeKey: 'u1:like:v1',
      contentId: 'v1',
      signal: 'like',
      watchDurationSeconds: 0,
      nowMs: t0,
    });
    assert.equal(first.allowed, true);

    const dup = guard.checkAndRecord({
      uid: 'u1',
      dedupeKey: 'u1:like:v1',
      contentId: 'v1',
      signal: 'like',
      watchDurationSeconds: 0,
      nowMs: t0 + 1000,
    });
    assert.equal(dup.allowed, false);
    assert.equal(dup.duplicate, true);

    // Distinct video bot scan
    for (let i = 2; i <= 4; i++) {
      const ok = guard.checkAndRecord({
        uid: 'u1',
        dedupeKey: `u1:impression:v${i}`,
        contentId: `v${i}`,
        signal: 'impression',
        watchDurationSeconds: 0,
        nowMs: t0 + i * 200,
      });
      assert.equal(ok.allowed, true);
    }
    const scanBlocked = guard.checkAndRecord({
      uid: 'u1',
      dedupeKey: 'u1:impression:v5',
      contentId: 'v5',
      signal: 'impression',
      watchDurationSeconds: 0,
      nowMs: t0 + 1200,
    });
    assert.equal(scanBlocked.allowed, false);
    assert.equal(scanBlocked.reason, 'BOT_SCAN_DETECTED');
  });

  testSync('sanitizePreferencesPayload strips unsafe IDs, deduplicates, and ignores unknown fields', () => {
    const clean = sanitizePreferencesPayload({
      personalizationEnabled: false,
      notInterestedIds: ['v1', 'v1', 'bad/id', 'v2'],
      hiddenCreatorIds: ['ch-1', '<script>'],
      showLessCategories: ['  Drama  ', 'drama'],
      showMoreCategories: ['Tech'],
      injectedAdminFlag: true,
      categoryScores: { tech: 999 },
    });
    assert.deepEqual(clean, {
      personalizationEnabled: false,
      notInterestedIds: ['v1', 'v2'],
      hiddenCreatorIds: ['ch-1'],
      showLessCategories: ['drama'],
      showMoreCategories: ['tech'],
    });
  });

  // Live Express HTTP integration checks (persistDisabled: true — zero cloud mutations)
  const app = express();
  app.use(express.json());
  app.use(
    '/api/recommendations',
    createRecommendationRouter({
      persistDisabled: true,
      verifyAppCheckMiddleware: (_req, _res, next) => next(),
      requireAuthMiddleware: (req: any, res, next) => {
        const hdr = req.headers.authorization;
        if (!hdr || !hdr.startsWith('Bearer test-')) {
          return res.status(401).json({ error: 'Authentication required.' });
        }
        req.user = { uid: hdr.replace('Bearer test-', '') };
        next();
      },
      isAdminFn: async (req: any) => req.user?.uid === 'admin-uid',
    })
  );

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;

  try {
    await testAsync('GET /api/recommendations/config returns experimental weights & 5 feeds', async () => {
      const resp = await fetch(`${baseUrl}/api/recommendations/config`);
      assert.equal(resp.status, 200);
      const data = await resp.json() as any;
      assert.equal(data.initialWeights.watchAndCompletion, 0.30);
      assert.deepEqual(data.feeds, ['home', 'reels', 'following', 'explore', 'search']);
      assert.ok(Array.isArray(data.experiments) && data.experiments.length === 3);
    });

    await testAsync('POST /api/recommendations/events rejects unauthenticated requests with 401', async () => {
      const resp = await fetch(`${baseUrl}/api/recommendations/events`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ signal: 'watch', contentId: 'vid-1' }),
      });
      assert.equal(resp.status, 401);
    });

    await testAsync('POST /api/recommendations/events validates payload, accepts valid signal, and suppresses duplicate', async () => {
      const bad = await fetch(`${baseUrl}/api/recommendations/events`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer test-user-1',
        },
        body: JSON.stringify({ signal: 'invalid_signal', contentId: 'vid-1' }),
      });
      assert.equal(bad.status, 400);

      const ok = await fetch(`${baseUrl}/api/recommendations/events`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer test-user-1',
        },
        body: JSON.stringify({
          signal: 'like',
          contentType: 'video',
          feedType: 'home',
          contentId: 'vid-100',
          creatorId: 'ch-1',
          category: 'Tech',
        }),
      });
      assert.equal(ok.status, 200);
      const okData = await ok.json() as any;
      assert.equal(okData.accepted, true);

      const dup = await fetch(`${baseUrl}/api/recommendations/events`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer test-user-1',
        },
        body: JSON.stringify({
          signal: 'like',
          contentType: 'video',
          feedType: 'home',
          contentId: 'vid-100',
          creatorId: 'ch-1',
        }),
      });
      assert.equal(dup.status, 202);
      const dupData = await dup.json() as any;
      assert.equal(dupData.duplicate, true);
    });

    await testAsync('PUT /api/recommendations/preferences sanitizes updates and /reset accepts history|full', async () => {
      const prefResp = await fetch(`${baseUrl}/api/recommendations/preferences`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer test-user-2',
        },
        body: JSON.stringify({
          personalizationEnabled: true,
          hiddenCreatorIds: ['ch-x', '../bad'],
          showLessCategories: ['Clickbait'],
        }),
      });
      assert.equal(prefResp.status, 200);
      const prefData = await prefResp.json() as any;
      assert.deepEqual(prefData.preferences.hiddenCreatorIds, ['ch-x']);
      assert.deepEqual(prefData.preferences.showLessCategories, ['clickbait']);

      const resetResp = await fetch(`${baseUrl}/api/recommendations/reset`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer test-user-2',
        },
        body: JSON.stringify({ mode: 'history' }),
      });
      assert.equal(resetResp.status, 200);
      const resetData = await resetResp.json() as any;
      assert.equal(resetData.mode, 'history');
    });

    await testAsync('GET /api/recommendations/metrics enforces admin-only access (403 vs 200)', async () => {
      const nonAdmin = await fetch(`${baseUrl}/api/recommendations/metrics`, {
        headers: { Authorization: 'Bearer test-regular-user' },
      });
      assert.equal(nonAdmin.status, 403);

      const admin = await fetch(`${baseUrl}/api/recommendations/metrics`, {
        headers: { Authorization: 'Bearer test-admin-uid' },
      });
      assert.equal(admin.status, 200);
      const adminData = await admin.json() as any;
      assert.ok(adminData.totals && typeof adminData.totals.validatedViews === 'number');
    });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  console.log(`ALL ${passed} recommendation route & security tests passed.`);
}

run().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});
