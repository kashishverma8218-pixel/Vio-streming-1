import express, { Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import { FieldValue } from 'firebase-admin/firestore';
import {
  adminDb,
  AuthenticatedRequest,
  extractBearerToken,
  requireFirebaseAuth,
  resolveVerifiedAdminEligibility,
  verifyFirebaseAppCheck,
} from './firebaseAdmin';
import { isPermissionDeniedErr, sanitizeLogError } from './securityHelpers';
import {
  applySignalToProfile,
  assignExperimentVariant,
  clearHistoryFromProfile,
  createDefaultRecommendationProfile,
  EXPERIMENT_VARIANTS,
  INITIAL_EXPERIMENTAL_WEIGHTS,
  resetRecommendationProfile,
  UserRecommendationProfile,
} from '../shared/recommendationEngine';
import {
  RecommendationAntiSpamGuard,
  sanitizePreferencesPayload,
  validateRecommendationEventPayload,
} from './recommendationValidation';

export interface RecommendationRouterDeps {
  guard?: RecommendationAntiSpamGuard;
  requireAuthMiddleware?: express.RequestHandler;
  verifyAppCheckMiddleware?: express.RequestHandler;
  isAdminFn?: (req: AuthenticatedRequest) => Promise<boolean>;
  persistDisabled?: boolean;
}

export function createRecommendationRouter(deps: RecommendationRouterDeps = {}) {
  const router = express.Router();
  const guard = deps.guard ?? new RecommendationAntiSpamGuard();
  const authMw = deps.requireAuthMiddleware ?? requireFirebaseAuth;
  const appCheckMw = deps.verifyAppCheckMiddleware ?? verifyFirebaseAppCheck;
  const checkAdmin =
    deps.isAdminFn ??
    (async (req: AuthenticatedRequest) => {
      if (!req.user?.uid) return false;
      const eligibility = await resolveVerifiedAdminEligibility(req.user, extractBearerToken(req));
      return eligibility.isAdmin;
    });

  const eventLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 60,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      error: 'Too many recommendation signals sent. Please slow down.',
      code: 'REC_RATE_LIMITED',
    },
  });

  const prefLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      error: 'Too many preference updates. Please try again shortly.',
      code: 'REC_PREF_RATE_LIMITED',
    },
  });

  // 1. Public read-only experiment & initial weights metadata (no PII, no secrets)
  router.get('/config', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'public, max-age=300');
    return res.json({
      initialWeights: INITIAL_EXPERIMENTAL_WEIGHTS,
      experiments: Object.values(EXPERIMENT_VARIANTS),
      feeds: ['home', 'reels', 'following', 'explore', 'search'],
      version: 1,
    });
  });

  // 2. Private owner-only recommendation preferences read
  router.get('/preferences', appCheckMw, authMw, async (req: AuthenticatedRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const uid = req.user?.uid;
    if (!uid) return res.status(401).json({ error: 'Authentication required.' });

    if (deps.persistDisabled) {
      return res.json({
        persisted: false,
        profile: createDefaultRecommendationProfile(uid),
      });
    }

    try {
      const snap = await adminDb.collection('recommendationProfiles').doc(uid).get();
      if (!snap.exists) {
        return res.json({
          persisted: false,
          profile: createDefaultRecommendationProfile(uid),
        });
      }
      return res.json({
        persisted: true,
        profile: { ...createDefaultRecommendationProfile(uid), ...(snap.data() as Partial<UserRecommendationProfile>), uid },
      });
    } catch (err: any) {
      if (isPermissionDeniedErr(err)) {
        return res.json({
          persisted: false,
          profile: createDefaultRecommendationProfile(uid),
          mode: 'client-fallback',
        });
      }
      console.error('[recommendations/preferences GET]', sanitizeLogError(err));
      return res.status(503).json({ error: 'Unable to load recommendation preferences.' });
    }
  });

  // 3. Private owner-only recommendation preferences update
  router.put(
    '/preferences',
    prefLimiter,
    appCheckMw,
    authMw,
    async (req: AuthenticatedRequest, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const uid = req.user?.uid;
      if (!uid) return res.status(401).json({ error: 'Authentication required.' });

      const clean = sanitizePreferencesPayload(req.body);
      if (!clean) {
        return res.status(400).json({ error: 'Invalid preferences payload.', code: 'INVALID_PREFS' });
      }

      const updatedAt = Date.now();
      const experimentVariant = assignExperimentVariant(uid);

      if (deps.persistDisabled) {
        return res.json({ success: true, persisted: false, preferences: clean, updatedAt });
      }

      try {
        await adminDb
          .collection('recommendationProfiles')
          .doc(uid)
          .set(
            {
              uid,
              experimentVariant,
              ...clean,
              updatedAt,
            },
            { merge: true }
          );
        return res.json({ success: true, persisted: true, preferences: clean, updatedAt });
      } catch (err: any) {
        if (isPermissionDeniedErr(err)) {
          return res.status(202).json({
            success: true,
            persisted: false,
            mode: 'client-fallback',
            preferences: clean,
            updatedAt,
          });
        }
        console.error('[recommendations/preferences PUT]', sanitizeLogError(err));
        return res.status(503).json({ error: 'Failed to save recommendation preferences.' });
      }
    }
  );

  // 4. Server-validated recommendation event ingestion (anti-spam + dedupe + watch validation)
  router.post(
    '/events',
    eventLimiter,
    appCheckMw,
    authMw,
    async (req: AuthenticatedRequest, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const uid = req.user?.uid;
      if (!uid) return res.status(401).json({ error: 'Authentication required.' });

      const validation = validateRecommendationEventPayload(uid, req.body);
      if (!validation.valid || !validation.event) {
        return res.status(validation.statusCode || 400).json({
          error: validation.error || 'Invalid recommendation event.',
          code: validation.code || 'INVALID_EVENT',
        });
      }

      const event = validation.event;
      const spamCheck = guard.checkAndRecord({
        uid,
        dedupeKey: event.dedupeKey,
        contentId: event.contentId,
        signal: event.signal,
        watchDurationSeconds: event.watchDurationSeconds,
        nowMs: event.createdAt,
      });

      if (!spamCheck.allowed) {
        const status = spamCheck.duplicate ? 202 : 429;
        return res.status(status).json({
          accepted: false,
          duplicate: Boolean(spamCheck.duplicate),
          code: spamCheck.reason || 'REJECTED',
          error: spamCheck.duplicate
            ? 'Duplicate event suppressed.'
            : 'Event throttled by anti-spam protection.',
        });
      }

      const suspicious = event.flaggedSuspicious || Boolean(spamCheck.suspicious);
      const flagReason = event.flagReason || spamCheck.reason;

      if (deps.persistDisabled || suspicious) {
        return res.status(suspicious ? 202 : 200).json({
          accepted: !suspicious,
          persisted: false,
          flaggedSuspicious: suspicious,
          ...(flagReason ? { flagReason } : {}),
          serverCompletionRatio: event.serverCompletionRatio,
          watchDurationSeconds: event.watchDurationSeconds,
        });
      }

      try {
        // Optional visibility check: never leak private other-user content into global aggregates
        let canUpdateAggregate = Boolean(event.contentId && event.signal !== 'search' && event.signal !== 'impression');
        if (canUpdateAggregate && event.contentId) {
          const col = event.contentType === 'reel' ? 'reels' : 'videos';
          const contentSnap = await adminDb.collection(col).doc(event.contentId).get();
          if (contentSnap.exists) {
            const cData = contentSnap.data() || {};
            if (cData.visibility === 'private' && cData.ownerId && cData.ownerId !== uid) {
              return res.status(403).json({
                error: 'Cannot record engagement for private content.',
                code: 'PRIVATE_CONTENT_FORBIDDEN',
              });
            }
          } else {
            canUpdateAggregate = false;
          }
        }

        // Persist immutable validated event (server-only collection)
        const eventDocRef = adminDb.collection('recommendationEvents').doc();
        const writes: Promise<unknown>[] = [
          eventDocRef.set({
            id: eventDocRef.id,
            uid,
            contentId: event.contentId || null,
            contentType: event.contentType,
            creatorId: event.creatorId || null,
            signal: event.signal,
            feedType: event.feedType,
            category: event.category || null,
            watchDurationSeconds: event.watchDurationSeconds,
            contentDurationSeconds: event.contentDurationSeconds,
            serverCompletionRatio: event.serverCompletionRatio,
            flaggedSuspicious: false,
            createdAt: event.createdAt,
          }),
        ];

        // Atomically update user's private profile
        const profileRef = adminDb.collection('recommendationProfiles').doc(uid);
        writes.push(
          adminDb.runTransaction(async (tx) => {
            const snap = await tx.get(profileRef);
            const current = snap.exists
              ? { ...createDefaultRecommendationProfile(uid), ...(snap.data() as Partial<UserRecommendationProfile>), uid }
              : createDefaultRecommendationProfile(uid);
            const updated = applySignalToProfile(current, {
              signal: event.signal,
              contentId: event.contentId,
              creatorId: event.creatorId,
              category: event.category,
              tags: event.tags,
              searchQuery: event.searchQuery,
              watchDurationSeconds: event.watchDurationSeconds,
              contentDurationSeconds: event.contentDurationSeconds,
              nowMs: event.createdAt,
            });
            tx.set(profileRef, updated, { merge: true });
          })
        );

        // Atomically update server-only content aggregate (never trusted from client!)
        if (canUpdateAggregate && event.contentId) {
          const aggRef = adminDb.collection('recommendationAggregates').doc(event.contentId);
          const aggPatch: Record<string, unknown> = {
            contentId: event.contentId,
            contentType: event.contentType,
            updatedAt: event.createdAt,
          };
          if (event.signal === 'watch') {
            aggPatch.validatedViews = FieldValue.increment(1);
            aggPatch.totalWatchSeconds = FieldValue.increment(Math.round(event.watchDurationSeconds));
          } else if (event.signal === 'rewatch') {
            aggPatch.rewatchCount = FieldValue.increment(1);
          } else if (event.signal === 'share') {
            aggPatch.shareCount = FieldValue.increment(1);
          } else if (event.signal === 'save') {
            aggPatch.saveCount = FieldValue.increment(1);
          } else if (event.signal === 'skip') {
            aggPatch.skipCount = FieldValue.increment(1);
          } else if (event.signal === 'not_interested') {
            aggPatch.notInterestedCount = FieldValue.increment(1);
          } else if (event.signal === 'report') {
            aggPatch.reportCount = FieldValue.increment(1);
          }
          writes.push(aggRef.set(aggPatch, { merge: true }));
        }

        await Promise.all(writes);

        return res.status(200).json({
          accepted: true,
          persisted: true,
          serverCompletionRatio: event.serverCompletionRatio,
          watchDurationSeconds: event.watchDurationSeconds,
        });
      } catch (err: any) {
        if (isPermissionDeniedErr(err)) {
          return res.status(202).json({
            accepted: true,
            persisted: false,
            mode: 'client-fallback',
            serverCompletionRatio: event.serverCompletionRatio,
            watchDurationSeconds: event.watchDurationSeconds,
          });
        }
        console.error('[recommendations/events POST]', sanitizeLogError(err));
        return res.status(503).json({ error: 'Unable to record recommendation signal right now.' });
      }
    }
  );

  // 5. Clear recommendation history or reset full personalization (owner-only)
  router.post(
    '/reset',
    prefLimiter,
    appCheckMw,
    authMw,
    async (req: AuthenticatedRequest, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const uid = req.user?.uid;
      if (!uid) return res.status(401).json({ error: 'Authentication required.' });

      const mode = req.body?.mode === 'history' ? 'history' : 'full';
      if (deps.persistDisabled) {
        return res.json({ success: true, persisted: false, mode });
      }

      try {
        const profileRef = adminDb.collection('recommendationProfiles').doc(uid);
        const snap = await profileRef.get();
        const existing = snap.exists
          ? { ...createDefaultRecommendationProfile(uid), ...(snap.data() as Partial<UserRecommendationProfile>), uid }
          : createDefaultRecommendationProfile(uid);

        const nextProfile =
          mode === 'history'
            ? clearHistoryFromProfile(existing)
            : resetRecommendationProfile(existing);

        await profileRef.set(nextProfile);
        return res.json({ success: true, persisted: true, mode, profile: nextProfile });
      } catch (err: any) {
        if (isPermissionDeniedErr(err)) {
          return res.status(202).json({ success: true, persisted: false, mode: 'client-fallback' });
        }
        console.error('[recommendations/reset POST]', sanitizeLogError(err));
        return res.status(503).json({ error: 'Failed to reset recommendation profile.' });
      }
    }
  );

  // 6. Admin-only platform-level aggregate experiment telemetry (never exposes private user data)
  router.get(
    '/metrics',
    appCheckMw,
    authMw,
    async (req: AuthenticatedRequest, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const isAdmin = await checkAdmin(req);
      if (!isAdmin) {
        return res.status(403).json({ error: 'Admin access required.', code: 'ADMIN_REQUIRED' });
      }

      if (deps.persistDisabled) {
        return res.json({
          experiments: EXPERIMENT_VARIANTS,
          aggregatesCount: 0,
          totals: {
            validatedViews: 0,
            totalWatchSeconds: 0,
            rewatchCount: 0,
            shareCount: 0,
            saveCount: 0,
            skipCount: 0,
            notInterestedCount: 0,
            reportCount: 0,
          },
        });
      }

      try {
        const snap = await adminDb.collection('recommendationAggregates').limit(200).get();
        const totals = {
          validatedViews: 0,
          totalWatchSeconds: 0,
          rewatchCount: 0,
          shareCount: 0,
          saveCount: 0,
          skipCount: 0,
          notInterestedCount: 0,
          reportCount: 0,
        };
        snap.forEach((doc) => {
          const d = doc.data() || {};
          totals.validatedViews += Number(d.validatedViews || 0);
          totals.totalWatchSeconds += Number(d.totalWatchSeconds || 0);
          totals.rewatchCount += Number(d.rewatchCount || 0);
          totals.shareCount += Number(d.shareCount || 0);
          totals.saveCount += Number(d.saveCount || 0);
          totals.skipCount += Number(d.skipCount || 0);
          totals.notInterestedCount += Number(d.notInterestedCount || 0);
          totals.reportCount += Number(d.reportCount || 0);
        });
        return res.json({
          experiments: EXPERIMENT_VARIANTS,
          aggregatesCount: snap.size,
          totals,
        });
      } catch (err: any) {
        if (isPermissionDeniedErr(err)) {
          return res.json({
            experiments: EXPERIMENT_VARIANTS,
            aggregatesCount: 0,
            mode: 'admin-sdk-limited',
            totals: null,
          });
        }
        console.error('[recommendations/metrics GET]', sanitizeLogError(err));
        return res.status(503).json({ error: 'Unable to fetch recommendation metrics.' });
      }
    }
  );

  return router;
}
