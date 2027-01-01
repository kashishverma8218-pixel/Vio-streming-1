import {
  normalizeKey,
  RecommendationContentType,
  RecommendationFeedType,
  RecommendationSignalType,
} from '../shared/recommendationEngine';

export const ALLOWED_SIGNALS = new Set<RecommendationSignalType>([
  'impression',
  'watch',
  'rewatch',
  'like',
  'dislike',
  'share',
  'save',
  'follow',
  'skip',
  'search',
  'not_interested',
  'show_less',
  'show_more',
  'hide_creator',
  'block_creator',
  'report',
]);

export const ALLOWED_CONTENT_TYPES = new Set<RecommendationContentType>(['video', 'reel']);
export const ALLOWED_FEED_TYPES = new Set<RecommendationFeedType>([
  'home',
  'reels',
  'following',
  'explore',
  'search',
]);

const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

export interface ValidatedRecommendationEvent {
  uid: string;
  contentId?: string;
  contentType: RecommendationContentType;
  creatorId?: string;
  signal: RecommendationSignalType;
  feedType: RecommendationFeedType;
  category?: string;
  tags: string[];
  searchQuery?: string;
  watchDurationSeconds: number;
  contentDurationSeconds: number;
  serverCompletionRatio: number;
  createdAt: number;
  dedupeKey: string;
  flaggedSuspicious: boolean;
  flagReason?: string;
}

export interface EventValidationResult {
  valid: boolean;
  statusCode?: number;
  code?: string;
  error?: string;
  event?: ValidatedRecommendationEvent;
}

export interface AntiSpamGuardConfig {
  duplicateWindowMs: number;
  burstWindowMs: number;
  maxEventsPerWindow: number;
  maxDistinctContentPerMinute: number;
  maxWatchSecondsPerEvent: number;
}

const DEFAULT_GUARD_CONFIG: AntiSpamGuardConfig = {
  duplicateWindowMs: 15_000, // 15s dedupe for identical signal+content
  burstWindowMs: 60_000, // 1 minute burst window
  maxEventsPerWindow: 45, // max 45 events/min per user
  maxDistinctContentPerMinute: 35,
  maxWatchSecondsPerEvent: 600, // hard cap 10 min per ping
};

/**
 * In-memory bounded anti-spam & duplicate detection tracker.
 * Prevents bots, replay floods, and forged rapid watch-time inflation.
 */
export class RecommendationAntiSpamGuard {
  private readonly cfg: AntiSpamGuardConfig;
  private readonly recentDedupe = new Map<string, number>();
  private readonly userWindows = new Map<string, Array<{ ts: number; contentId?: string; watchSec: number }>>();

  constructor(config: Partial<AntiSpamGuardConfig> = {}) {
    this.cfg = { ...DEFAULT_GUARD_CONFIG, ...config };
  }

  private prune(nowMs: number) {
    if (this.recentDedupe.size > 5000) {
      for (const [k, ts] of this.recentDedupe.entries()) {
        if (nowMs - ts > this.cfg.duplicateWindowMs) {
          this.recentDedupe.delete(k);
        }
      }
    }
    if (this.userWindows.size > 2000) {
      for (const [uid, list] of this.userWindows.entries()) {
        const fresh = list.filter((e) => nowMs - e.ts <= this.cfg.burstWindowMs);
        if (fresh.length === 0) this.userWindows.delete(uid);
        else this.userWindows.set(uid, fresh);
      }
    }
  }

  checkAndRecord(event: {
    uid: string;
    dedupeKey: string;
    contentId?: string;
    signal: RecommendationSignalType;
    watchDurationSeconds: number;
    nowMs: number;
  }): { allowed: boolean; duplicate?: boolean; suspicious?: boolean; reason?: string } {
    this.prune(event.nowMs);

    // 1. Duplicate event suppression (except explicit watch heartbeats with >= 5s gap)
    const dedupeWindow =
      event.signal === 'watch'
        ? 5_000
        : event.signal === 'like' || event.signal === 'save' || event.signal === 'share'
        ? 30_000
        : this.cfg.duplicateWindowMs;

    const lastSeen = this.recentDedupe.get(event.dedupeKey);
    if (lastSeen && event.nowMs - lastSeen < dedupeWindow) {
      return { allowed: false, duplicate: true, reason: 'DUPLICATE_EVENT' };
    }

    // 2. Per-user burst rate limit
    const existing = (this.userWindows.get(event.uid) || []).filter(
      (item) => event.nowMs - item.ts <= this.cfg.burstWindowMs
    );
    if (existing.length >= this.cfg.maxEventsPerWindow) {
      return { allowed: false, suspicious: true, reason: 'RATE_BURST_DETECTED' };
    }

    // 3. Impossible watch-time velocity detection (e.g., claiming 500s watched in < 5s)
    const totalRecentWatchSec = existing.reduce((sum, item) => sum + item.watchSec, 0);
    let suspicious = false;
    let flagReason: string | undefined;

    if (
      event.signal === 'watch' &&
      totalRecentWatchSec + event.watchDurationSeconds > 240 &&
      existing.length > 0
    ) {
      const oldestTs = existing[0].ts;
      const elapsedSec = Math.max(1, (event.nowMs - oldestTs) / 1000);
      // Allow up to 2.25x playback speed + small buffering slack
      if (totalRecentWatchSec + event.watchDurationSeconds > elapsedSec * 2.5 + 45) {
        suspicious = true;
        flagReason = 'WATCH_VELOCITY_ANOMALY';
      }
    }

    // 4. Rapid distinct-video bot scan check
    const distinctIds = new Set(existing.map((e) => e.contentId).filter(Boolean));
    if (event.contentId) distinctIds.add(event.contentId);
    if (distinctIds.size > this.cfg.maxDistinctContentPerMinute) {
      return { allowed: false, suspicious: true, reason: 'BOT_SCAN_DETECTED' };
    }

    this.recentDedupe.set(event.dedupeKey, event.nowMs);
    existing.push({
      ts: event.nowMs,
      contentId: event.contentId,
      watchSec: event.signal === 'watch' ? event.watchDurationSeconds : 0,
    });
    this.userWindows.set(event.uid, existing);

    return { allowed: true, suspicious, reason: flagReason };
  }
}

export function validateRecommendationEventPayload(
  uid: string,
  body: any,
  nowMs: number = Date.now()
): EventValidationResult {
  if (!uid || !SAFE_ID_REGEX.test(uid)) {
    return { valid: false, statusCode: 401, code: 'AUTH_REQUIRED', error: 'Valid authenticated user required.' };
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { valid: false, statusCode: 400, code: 'INVALID_BODY', error: 'Request body must be a JSON object.' };
  }

  const signal = body.signal as RecommendationSignalType;
  if (!ALLOWED_SIGNALS.has(signal)) {
    return { valid: false, statusCode: 400, code: 'INVALID_SIGNAL', error: 'Unsupported recommendation signal.' };
  }

  const contentType: RecommendationContentType =
    body.contentType === undefined ? 'video' : body.contentType;
  if (!ALLOWED_CONTENT_TYPES.has(contentType)) {
    return { valid: false, statusCode: 400, code: 'INVALID_CONTENT_TYPE', error: 'contentType must be "video" or "reel".' };
  }

  const feedType: RecommendationFeedType =
    body.feedType === undefined ? 'home' : body.feedType;
  if (!ALLOWED_FEED_TYPES.has(feedType)) {
    return { valid: false, statusCode: 400, code: 'INVALID_FEED_TYPE', error: 'Unsupported feedType.' };
  }

  let contentId: string | undefined;
  if (body.contentId !== undefined && body.contentId !== null && body.contentId !== '') {
    if (typeof body.contentId !== 'string' || !SAFE_ID_REGEX.test(body.contentId.trim())) {
      return { valid: false, statusCode: 400, code: 'INVALID_CONTENT_ID', error: 'Invalid contentId format.' };
    }
    contentId = body.contentId.trim();
  }

  let creatorId: string | undefined;
  if (body.creatorId !== undefined && body.creatorId !== null && body.creatorId !== '') {
    if (typeof body.creatorId !== 'string' || !SAFE_ID_REGEX.test(body.creatorId.trim())) {
      return { valid: false, statusCode: 400, code: 'INVALID_CREATOR_ID', error: 'Invalid creatorId format.' };
    }
    creatorId = body.creatorId.trim();
  }

  if (
    signal !== 'search' &&
    signal !== 'hide_creator' &&
    signal !== 'block_creator' &&
    signal !== 'follow' &&
    !contentId
  ) {
    return { valid: false, statusCode: 400, code: 'MISSING_CONTENT_ID', error: 'contentId is required for this signal.' };
  }

  if ((signal === 'hide_creator' || signal === 'block_creator' || signal === 'follow') && !creatorId) {
    return { valid: false, statusCode: 400, code: 'MISSING_CREATOR_ID', error: 'creatorId is required for this signal.' };
  }

  let searchQuery: string | undefined;
  if (signal === 'search') {
    if (typeof body.searchQuery !== 'string' || body.searchQuery.trim().length < 2) {
      return { valid: false, statusCode: 400, code: 'INVALID_SEARCH_QUERY', error: 'searchQuery must be at least 2 characters.' };
    }
    searchQuery = body.searchQuery.trim().slice(0, 100);
  }

  const category =
    typeof body.category === 'string' && body.category.trim()
      ? body.category.trim().slice(0, 64)
      : undefined;

  const tags: string[] = Array.isArray(body.tags)
    ? body.tags
        .filter((t: unknown): t is string => typeof t === 'string')
        .map(normalizeKey)
        .filter(Boolean)
        .slice(0, 12)
    : [];

  // Never trust client-provided score or completionRatio — compute server-side from clamped durations
  const rawDuration = Number(body.contentDurationSeconds);
  const contentDurationSeconds =
    Number.isFinite(rawDuration) && rawDuration > 0
      ? Math.min(rawDuration, contentType === 'reel' ? 60 : 600)
      : contentType === 'reel'
      ? 30
      : 180;

  const rawWatch = Number(body.watchDurationSeconds);
  let watchDurationSeconds = 0;
  let flaggedSuspicious = false;
  let flagReason: string | undefined;

  if (Number.isFinite(rawWatch) && rawWatch > 0) {
    const hardCap = Math.min(contentDurationSeconds * 1.5, DEFAULT_GUARD_CONFIG.maxWatchSecondsPerEvent);
    if (rawWatch > hardCap * 2) {
      flaggedSuspicious = true;
      flagReason = 'FORGED_WATCH_DURATION';
    }
    watchDurationSeconds = Number(Math.max(0, Math.min(rawWatch, hardCap)).toFixed(2));
  }

  const serverCompletionRatio = Number(
    Math.max(0, Math.min(1, contentDurationSeconds > 0 ? watchDurationSeconds / contentDurationSeconds : 0)).toFixed(3)
  );

  const dedupeKey = `${uid}:${signal}:${contentId || creatorId || normalizeKey(searchQuery) || 'none'}`;

  return {
    valid: true,
    event: {
      uid,
      contentId,
      contentType,
      creatorId,
      signal,
      feedType,
      category,
      tags,
      searchQuery,
      watchDurationSeconds,
      contentDurationSeconds,
      serverCompletionRatio,
      createdAt: nowMs,
      dedupeKey,
      flaggedSuspicious,
      flagReason,
    },
  };
}

export interface SanitizedRecommendationPreferences {
  personalizationEnabled?: boolean;
  notInterestedIds?: string[];
  hiddenCreatorIds?: string[];
  showLessCategories?: string[];
  showMoreCategories?: string[];
}

function sanitizeIdArray(raw: unknown, max: number): string[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw)) return [];
  const unique = new Set<string>();
  for (const item of raw) {
    if (typeof item === 'string') {
      const clean = item.trim();
      if (SAFE_ID_REGEX.test(clean)) unique.add(clean);
    }
    if (unique.size >= max) break;
  }
  return Array.from(unique);
}

function sanitizeCategoryArray(raw: unknown, max: number): string[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw)) return [];
  const unique = new Set<string>();
  for (const item of raw) {
    if (typeof item === 'string') {
      const clean = normalizeKey(item);
      if (clean && clean.length <= 64) unique.add(clean);
    }
    if (unique.size >= max) break;
  }
  return Array.from(unique);
}

export function sanitizePreferencesPayload(body: any): SanitizedRecommendationPreferences | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const out: SanitizedRecommendationPreferences = {};
  if (typeof body.personalizationEnabled === 'boolean') {
    out.personalizationEnabled = body.personalizationEnabled;
  }
  const notInterestedIds = sanitizeIdArray(body.notInterestedIds, 250);
  if (notInterestedIds !== undefined) out.notInterestedIds = notInterestedIds;
  const hiddenCreatorIds = sanitizeIdArray(body.hiddenCreatorIds, 250);
  if (hiddenCreatorIds !== undefined) out.hiddenCreatorIds = hiddenCreatorIds;
  const showLessCategories = sanitizeCategoryArray(body.showLessCategories, 50);
  if (showLessCategories !== undefined) out.showLessCategories = showLessCategories;
  const showMoreCategories = sanitizeCategoryArray(body.showMoreCategories, 50);
  if (showMoreCategories !== undefined) out.showMoreCategories = showMoreCategories;
  return out;
}
