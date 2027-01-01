/**
 * VIO Streaming — Smart Recommendation & Ranking Engine
 *
 * Pure, deterministic, shared module used by both the React client and the
 * Express backend so ranking logic, experimental weights, safety filters, and
 * metrics stay consistent and fully testable.
 *
 * Never ranks content by raw views alone. Balances:
 *   - Watch time & completion:       30% (configurable)
 *   - User interest & similarity:    25% (configurable)
 *   - Likes, shares & saves:         20% (configurable)
 *   - Rewatch & creator follow:      15% (configurable)
 *   - Content freshness:             10% (configurable)
 */

export type RecommendationFeedType = 'home' | 'reels' | 'following' | 'explore' | 'search';

export type RecommendationContentType = 'video' | 'reel';

export type RecommendationSignalType =
  | 'impression'
  | 'watch'
  | 'rewatch'
  | 'like'
  | 'dislike'
  | 'share'
  | 'save'
  | 'follow'
  | 'skip'
  | 'search'
  | 'not_interested'
  | 'show_less'
  | 'show_more'
  | 'hide_creator'
  | 'block_creator'
  | 'report';

export type ExperimentVariantId = 'baseline_v1' | 'discovery_boost_v1' | 'depth_retention_v1';

export interface RecommendationWeights {
  /** Watch time & completion percentage (initial default: 0.30) */
  watchAndCompletion: number;
  /** User interest, category/tag & search similarity (initial default: 0.25) */
  interestAndSimilarity: number;
  /** Likes, shares & saves quality rate (initial default: 0.20) */
  engagementActions: number;
  /** Rewatch frequency & creator follow signals (initial default: 0.15) */
  rewatchAndFollow: number;
  /** Content freshness exponential decay (initial default: 0.10) */
  freshness: number;
}

export const INITIAL_EXPERIMENTAL_WEIGHTS: Readonly<RecommendationWeights> = Object.freeze({
  watchAndCompletion: 0.30,
  interestAndSimilarity: 0.25,
  engagementActions: 0.20,
  rewatchAndFollow: 0.15,
  freshness: 0.10,
});

export interface ExperimentVariantConfig {
  id: ExperimentVariantId;
  label: string;
  description: string;
  weights: RecommendationWeights;
  discoveryShare: number;
}

export const EXPERIMENT_VARIANTS: Readonly<Record<ExperimentVariantId, ExperimentVariantConfig>> =
  Object.freeze({
    baseline_v1: {
      id: 'baseline_v1',
      label: 'Balanced V1 (Default)',
      description: '30% watch, 25% interest, 20% actions, 15% rewatch/follow, 10% freshness',
      weights: { ...INITIAL_EXPERIMENTAL_WEIGHTS },
      discoveryShare: 0.20,
    },
    discovery_boost_v1: {
      id: 'discovery_boost_v1',
      label: 'Discovery Boost V1',
      description: 'Tests stronger freshness and fair new-creator exposure',
      weights: {
        watchAndCompletion: 0.28,
        interestAndSimilarity: 0.22,
        engagementActions: 0.18,
        rewatchAndFollow: 0.12,
        freshness: 0.20,
      },
      discoveryShare: 0.30,
    },
    depth_retention_v1: {
      id: 'depth_retention_v1',
      label: 'Depth Retention V1',
      description: 'Tests higher weight on watch completion and meaningful interest match',
      weights: {
        watchAndCompletion: 0.36,
        interestAndSimilarity: 0.26,
        engagementActions: 0.16,
        rewatchAndFollow: 0.14,
        freshness: 0.08,
      },
      discoveryShare: 0.15,
    },
  });

export interface UserRecommendationProfile {
  version: number;
  uid?: string;
  personalizationEnabled: boolean;
  experimentVariant: ExperimentVariantId;
  categoryScores: Record<string, number>;
  tagScores: Record<string, number>;
  creatorAffinity: Record<string, number>;
  watchCompletionByContent: Record<string, number>;
  rewatchCounts: Record<string, number>;
  skippedIds: string[];
  notInterestedIds: string[];
  hiddenCreatorIds: string[];
  showLessCategories: string[];
  showMoreCategories: string[];
  recentSearchTerms: string[];
  likedIds: string[];
  dislikedIds: string[];
  savedIds: string[];
  sharedIds: string[];
  followedCreatorIds: string[];
  reportedIds: string[];
  updatedAt: number;
}

export interface ContentEngagementAggregate {
  validatedViews: number;
  totalWatchSeconds: number;
  avgCompletionRatio: number; // 0..1
  rewatchCount: number;
  shareCount: number;
  saveCount: number;
  skipCount: number;
  notInterestedCount: number;
  reportCount: number;
}

export interface RankableContent {
  id: string;
  contentType: RecommendationContentType;
  ownerId?: string;
  channelId: string;
  channelName?: string;
  channelSubscribers?: number;
  channelSuspended?: boolean;
  title: string;
  description?: string;
  category?: string;
  tags?: string[];
  hashtags?: string[];
  language?: string;
  durationSeconds?: number;
  views: number;
  likes: number;
  dislikes?: number;
  shares?: number;
  saves?: number;
  commentsCount?: number;
  isTrending?: boolean;
  visibility?: 'public' | 'unlisted' | 'private';
  ageRestricted?: boolean;
  createdAtMs?: number;
  aggregate?: ContentEngagementAggregate;
}

export interface ScoreBreakdown {
  watchAndCompletion: number;
  interestAndSimilarity: number;
  engagementActions: number;
  rewatchAndFollow: number;
  freshness: number;
  penalty: number;
  discoveryBoost: number;
  queryRelevance: number;
}

export interface RankedItem<T extends RankableContent = RankableContent> {
  item: T;
  score: number;
  reason: string;
  isNewCreatorDiscovery: boolean;
  breakdown: ScoreBreakdown;
}

export interface RankOptions {
  profile: UserRecommendationProfile;
  viewerUid?: string;
  blockedCreatorIds?: string[];
  restrictedMode?: boolean;
  nowMs?: number;
  weightsOverride?: Partial<RecommendationWeights>;
  contextItem?: Pick<RankableContent, 'id' | 'category' | 'tags' | 'hashtags' | 'channelId' | 'language'>;
  categoryFilter?: string;
  exploreMode?: 'smart' | 'viral' | 'fresh' | 'underrated';
  searchQuery?: string;
  maxConsecutiveSameCreator?: number;
  preferredLanguage?: string;
}

export interface PaginatedFeedResult<T> {
  items: T[];
  nextCursor: string | null;
  hasMore: boolean;
  total: number;
}

export interface FeedQualityMetrics {
  totalItems: number;
  uniqueCreators: number;
  uniqueCategories: number;
  creatorDiversityRatio: number; // 0..1
  categoryDiversityRatio: number; // 0..1
  newCreatorDiscoveryRatio: number; // 0..1
  avgPredictedCompletion: number; // 0..1
  avgScore: number;
  reportExposureRate: number;
  hiddenOrBlockedLeaked: number;
}

const MAX_LIST_ITEMS = 250;
const MAX_SCORE_KEYS = 80;
const MAX_AFFINITY_VALUE = 10;
const MIN_AFFINITY_VALUE = -10;
const NEW_CREATOR_MAX_SUBSCRIBERS = 2500;
const NEW_CREATOR_MAX_VIEWS = 5000;
const NEW_CREATOR_MAX_AGE_DAYS = 45;

export function normalizeKey(raw: string | undefined | null): string {
  if (!raw || typeof raw !== 'string') return '';
  return raw
    .trim()
    .toLowerCase()
    .replace(/^#+/, '')
    .replace(/\s+/g, ' ')
    .slice(0, 64);
}

function clamp(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

function hashStringDeterministic(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * Deterministic A/B experiment assignment by user ID (or anonymous seed).
 */
export function assignExperimentVariant(seed?: string | null): ExperimentVariantId {
  if (!seed || !seed.trim()) return 'baseline_v1';
  const bucket = hashStringDeterministic(seed.trim()) % 100;
  if (bucket < 70) return 'baseline_v1';
  if (bucket < 85) return 'discovery_boost_v1';
  return 'depth_retention_v1';
}

export function normalizeWeights(raw?: Partial<RecommendationWeights>): RecommendationWeights {
  const merged: RecommendationWeights = {
    watchAndCompletion: Math.max(0, raw?.watchAndCompletion ?? INITIAL_EXPERIMENTAL_WEIGHTS.watchAndCompletion),
    interestAndSimilarity: Math.max(0, raw?.interestAndSimilarity ?? INITIAL_EXPERIMENTAL_WEIGHTS.interestAndSimilarity),
    engagementActions: Math.max(0, raw?.engagementActions ?? INITIAL_EXPERIMENTAL_WEIGHTS.engagementActions),
    rewatchAndFollow: Math.max(0, raw?.rewatchAndFollow ?? INITIAL_EXPERIMENTAL_WEIGHTS.rewatchAndFollow),
    freshness: Math.max(0, raw?.freshness ?? INITIAL_EXPERIMENTAL_WEIGHTS.freshness),
  };
  const sum =
    merged.watchAndCompletion +
    merged.interestAndSimilarity +
    merged.engagementActions +
    merged.rewatchAndFollow +
    merged.freshness;

  if (sum <= 0) return { ...INITIAL_EXPERIMENTAL_WEIGHTS };
  return {
    watchAndCompletion: merged.watchAndCompletion / sum,
    interestAndSimilarity: merged.interestAndSimilarity / sum,
    engagementActions: merged.engagementActions / sum,
    rewatchAndFollow: merged.rewatchAndFollow / sum,
    freshness: merged.freshness / sum,
  };
}

export function createDefaultRecommendationProfile(uid?: string): UserRecommendationProfile {
  return {
    version: 1,
    uid,
    personalizationEnabled: true,
    experimentVariant: assignExperimentVariant(uid),
    categoryScores: {},
    tagScores: {},
    creatorAffinity: {},
    watchCompletionByContent: {},
    rewatchCounts: {},
    skippedIds: [],
    notInterestedIds: [],
    hiddenCreatorIds: [],
    showLessCategories: [],
    showMoreCategories: [],
    recentSearchTerms: [],
    likedIds: [],
    dislikedIds: [],
    savedIds: [],
    sharedIds: [],
    followedCreatorIds: [],
    reportedIds: [],
    updatedAt: Date.now(),
  };
}

function addUniqueCapped(list: string[], id: string, max = MAX_LIST_ITEMS): string[] {
  const clean = id.trim();
  if (!clean) return list;
  const filtered = list.filter((x) => x !== clean);
  return [clean, ...filtered].slice(0, max);
}

function adjustScoreMap(
  map: Record<string, number>,
  rawKey: string | undefined | null,
  delta: number,
  maxKeys = MAX_SCORE_KEYS
): Record<string, number> {
  const key = normalizeKey(rawKey);
  if (!key || !Number.isFinite(delta)) return map;
  const next = { ...map };
  next[key] = clamp((next[key] || 0) + delta, MIN_AFFINITY_VALUE, MAX_AFFINITY_VALUE);

  const keys = Object.keys(next);
  if (keys.length > maxKeys) {
    // Keep strongest signals by magnitude
    keys
      .sort((a, b) => Math.abs(next[b]) - Math.abs(next[a]))
      .slice(maxKeys)
      .forEach((dropKey) => delete next[dropKey]);
  }
  return next;
}

export interface SignalUpdateInput {
  signal: RecommendationSignalType;
  contentId?: string;
  creatorId?: string;
  category?: string;
  tags?: string[];
  searchQuery?: string;
  watchDurationSeconds?: number;
  contentDurationSeconds?: number;
  nowMs?: number;
}

/**
 * Pure state transition applying a single user interaction signal to the
 * recommendation profile. Used client-side for immediate responsiveness and
 * server-side with validated payloads.
 */
export function applySignalToProfile(
  profile: UserRecommendationProfile,
  input: SignalUpdateInput
): UserRecommendationProfile {
  const now = input.nowMs ?? Date.now();
  const next: UserRecommendationProfile = {
    ...profile,
    categoryScores: { ...profile.categoryScores },
    tagScores: { ...profile.tagScores },
    creatorAffinity: { ...profile.creatorAffinity },
    watchCompletionByContent: { ...profile.watchCompletionByContent },
    rewatchCounts: { ...profile.rewatchCounts },
    skippedIds: [...profile.skippedIds],
    notInterestedIds: [...profile.notInterestedIds],
    hiddenCreatorIds: [...profile.hiddenCreatorIds],
    showLessCategories: [...profile.showLessCategories],
    showMoreCategories: [...profile.showMoreCategories],
    recentSearchTerms: [...profile.recentSearchTerms],
    likedIds: [...profile.likedIds],
    dislikedIds: [...profile.dislikedIds],
    savedIds: [...profile.savedIds],
    sharedIds: [...profile.sharedIds],
    followedCreatorIds: [...profile.followedCreatorIds],
    reportedIds: [...profile.reportedIds],
    updatedAt: now,
  };

  const cid = input.contentId?.trim() || '';
  const creatorId = input.creatorId?.trim() || '';
  const cat = normalizeKey(input.category);
  const tags = (input.tags || []).map(normalizeKey).filter(Boolean).slice(0, 12);

  // Explicit safety/control actions ALWAYS apply even if personalization is paused
  if (input.signal === 'not_interested' && cid) {
    next.notInterestedIds = addUniqueCapped(next.notInterestedIds, cid);
    if (cat) next.categoryScores = adjustScoreMap(next.categoryScores, cat, -0.8);
    if (creatorId) next.creatorAffinity = adjustScoreMap(next.creatorAffinity, creatorId, -1.0);
    return next;
  }
  if (input.signal === 'hide_creator' && creatorId) {
    next.hiddenCreatorIds = addUniqueCapped(next.hiddenCreatorIds, creatorId);
    next.creatorAffinity = adjustScoreMap(next.creatorAffinity, creatorId, -4.0);
    return next;
  }
  if (input.signal === 'block_creator' && creatorId) {
    next.hiddenCreatorIds = addUniqueCapped(next.hiddenCreatorIds, creatorId);
    next.followedCreatorIds = next.followedCreatorIds.filter((x) => x !== creatorId);
    next.creatorAffinity = adjustScoreMap(next.creatorAffinity, creatorId, -10.0);
    return next;
  }
  if (input.signal === 'report' && cid) {
    next.reportedIds = addUniqueCapped(next.reportedIds, cid);
    next.notInterestedIds = addUniqueCapped(next.notInterestedIds, cid);
    return next;
  }
  if (input.signal === 'show_less' && cat) {
    next.showLessCategories = addUniqueCapped(next.showLessCategories, cat, 50);
    next.showMoreCategories = next.showMoreCategories.filter((x) => x !== cat);
    next.categoryScores = adjustScoreMap(next.categoryScores, cat, -2.5);
    if (creatorId) next.creatorAffinity = adjustScoreMap(next.creatorAffinity, creatorId, -1.0);
    return next;
  }
  if (input.signal === 'show_more' && cat) {
    next.showMoreCategories = addUniqueCapped(next.showMoreCategories, cat, 50);
    next.showLessCategories = next.showLessCategories.filter((x) => x !== cat);
    next.categoryScores = adjustScoreMap(next.categoryScores, cat, 2.5);
    if (creatorId) next.creatorAffinity = adjustScoreMap(next.creatorAffinity, creatorId, 1.2);
    return next;
  }

  // If personalization is paused, skip implicit behavioral learning
  if (!next.personalizationEnabled) return next;

  switch (input.signal) {
    case 'watch': {
      const duration = Math.max(0, input.watchDurationSeconds || 0);
      const total = Math.max(0, input.contentDurationSeconds || 0);
      const completion = total > 0 ? clamp(duration / total, 0, 1) : clamp(duration / 60, 0, 1);

      if (cid && completion > (next.watchCompletionByContent[cid] || 0)) {
        next.watchCompletionByContent[cid] = Number(completion.toFixed(3));
        const wcKeys = Object.keys(next.watchCompletionByContent);
        if (wcKeys.length > 150) {
          delete next.watchCompletionByContent[wcKeys[0]];
        }
      }

      if (completion >= 0.7) {
        if (cat) next.categoryScores = adjustScoreMap(next.categoryScores, cat, 1.1);
        if (creatorId) next.creatorAffinity = adjustScoreMap(next.creatorAffinity, creatorId, 0.9);
        tags.forEach((t) => {
          next.tagScores = adjustScoreMap(next.tagScores, t, 0.55);
        });
      } else if (completion >= 0.35) {
        if (cat) next.categoryScores = adjustScoreMap(next.categoryScores, cat, 0.55);
        if (creatorId) next.creatorAffinity = adjustScoreMap(next.creatorAffinity, creatorId, 0.4);
        tags.forEach((t) => {
          next.tagScores = adjustScoreMap(next.tagScores, t, 0.25);
        });
      } else if (duration > 0 && duration < 5 && completion < 0.15) {
        if (cid) next.skippedIds = addUniqueCapped(next.skippedIds, cid, 120);
        if (cat) next.categoryScores = adjustScoreMap(next.categoryScores, cat, -0.35);
      }
      break;
    }
    case 'rewatch': {
      if (cid) {
        next.rewatchCounts[cid] = Math.min(20, (next.rewatchCounts[cid] || 0) + 1);
      }
      if (cat) next.categoryScores = adjustScoreMap(next.categoryScores, cat, 1.3);
      if (creatorId) next.creatorAffinity = adjustScoreMap(next.creatorAffinity, creatorId, 1.1);
      tags.forEach((t) => {
        next.tagScores = adjustScoreMap(next.tagScores, t, 0.6);
      });
      break;
    }
    case 'like': {
      if (cid) {
        next.likedIds = addUniqueCapped(next.likedIds, cid);
        next.dislikedIds = next.dislikedIds.filter((x) => x !== cid);
      }
      if (cat) next.categoryScores = adjustScoreMap(next.categoryScores, cat, 1.2);
      if (creatorId) next.creatorAffinity = adjustScoreMap(next.creatorAffinity, creatorId, 1.0);
      tags.forEach((t) => {
        next.tagScores = adjustScoreMap(next.tagScores, t, 0.5);
      });
      break;
    }
    case 'dislike': {
      if (cid) {
        next.dislikedIds = addUniqueCapped(next.dislikedIds, cid);
        next.likedIds = next.likedIds.filter((x) => x !== cid);
      }
      if (cat) next.categoryScores = adjustScoreMap(next.categoryScores, cat, -0.9);
      if (creatorId) next.creatorAffinity = adjustScoreMap(next.creatorAffinity, creatorId, -0.7);
      break;
    }
    case 'share': {
      if (cid) next.sharedIds = addUniqueCapped(next.sharedIds, cid);
      if (cat) next.categoryScores = adjustScoreMap(next.categoryScores, cat, 1.8);
      if (creatorId) next.creatorAffinity = adjustScoreMap(next.creatorAffinity, creatorId, 1.5);
      tags.forEach((t) => {
        next.tagScores = adjustScoreMap(next.tagScores, t, 0.7);
      });
      break;
    }
    case 'save': {
      if (cid) next.savedIds = addUniqueCapped(next.savedIds, cid);
      if (cat) next.categoryScores = adjustScoreMap(next.categoryScores, cat, 1.6);
      if (creatorId) next.creatorAffinity = adjustScoreMap(next.creatorAffinity, creatorId, 1.2);
      tags.forEach((t) => {
        next.tagScores = adjustScoreMap(next.tagScores, t, 0.65);
      });
      break;
    }
    case 'follow': {
      if (creatorId) {
        next.followedCreatorIds = addUniqueCapped(next.followedCreatorIds, creatorId, 500);
        next.creatorAffinity = adjustScoreMap(next.creatorAffinity, creatorId, 3.0);
      }
      if (cat) next.categoryScores = adjustScoreMap(next.categoryScores, cat, 0.9);
      break;
    }
    case 'skip': {
      if (cid) next.skippedIds = addUniqueCapped(next.skippedIds, cid, 120);
      if (cat) next.categoryScores = adjustScoreMap(next.categoryScores, cat, -0.55);
      if (creatorId) next.creatorAffinity = adjustScoreMap(next.creatorAffinity, creatorId, -0.35);
      break;
    }
    case 'search': {
      const q = normalizeKey(input.searchQuery);
      if (q && q.length >= 2) {
        next.recentSearchTerms = addUniqueCapped(next.recentSearchTerms, q, 25);
        q.split(' ')
          .filter((tok) => tok.length >= 3)
          .slice(0, 6)
          .forEach((tok) => {
            next.tagScores = adjustScoreMap(next.tagScores, tok, 0.7);
          });
      }
      break;
    }
    case 'impression':
    default:
      break;
  }

  return next;
}

/**
 * Clears behavioral history while keeping explicit blocks/safety settings intact.
 */
export function clearHistoryFromProfile(profile: UserRecommendationProfile): UserRecommendationProfile {
  return {
    ...profile,
    categoryScores: {},
    tagScores: {},
    watchCompletionByContent: {},
    rewatchCounts: {},
    skippedIds: [],
    recentSearchTerms: [],
    updatedAt: Date.now(),
  };
}

/**
 * Full personalization reset (clears affinities, Not Interested, Show Less/More,
 * search signals, and watch history). Caller keeps account-level blocks separate.
 */
export function resetRecommendationProfile(profile: UserRecommendationProfile): UserRecommendationProfile {
  return createDefaultRecommendationProfile(profile.uid);
}

export function isContentEligible(
  item: RankableContent,
  options: RankOptions,
  blockedSet: Set<string>,
  hiddenSet: Set<string>,
  notInterestedSet: Set<string>,
  reportedSet: Set<string>
): boolean {
  if (item.channelSuspended) return false;
  if (blockedSet.has(item.channelId)) return false;
  if (hiddenSet.has(item.channelId)) return false;
  if (notInterestedSet.has(item.id)) return false;
  if (reportedSet.has(item.id)) return false;
  if (options.restrictedMode && item.ageRestricted) return false;

  const vis = item.visibility || 'public';
  if (vis === 'private') {
    const isSelf = Boolean(
      options.viewerUid && item.ownerId && item.ownerId === options.viewerUid
    );
    if (!isSelf) return false;
  }
  return true;
}

export function isEligibleNewCreator(item: RankableContent, nowMs: number): boolean {
  if (item.channelSuspended) return false;
  const subs = item.channelSubscribers ?? 0;
  const views = item.views ?? 0;
  const reportCount = item.aggregate?.reportCount ?? 0;
  if (reportCount >= 3) return false;

  const ageDays = item.createdAtMs ? Math.max(0, (nowMs - item.createdAtMs) / 86_400_000) : 14;
  const isSmallOrNew = subs <= NEW_CREATOR_MAX_SUBSCRIBERS || views <= NEW_CREATOR_MAX_VIEWS;
  const isFreshWindow = ageDays <= NEW_CREATOR_MAX_AGE_DAYS;
  const dislikes = item.dislikes ?? 0;
  const likes = item.likes ?? 0;
  const healthySentiment = likes + dislikes < 10 || likes >= dislikes * 1.2;

  return isSmallOrNew && isFreshWindow && healthySentiment;
}

function computeFreshnessScore(createdAtMs: number | undefined, nowMs: number, halfLifeDays: number): number {
  if (!createdAtMs || !Number.isFinite(createdAtMs) || createdAtMs <= 0) return 0.35;
  const ageDays = Math.max(0, (nowMs - createdAtMs) / 86_400_000);
  return Math.exp((-Math.LN2 * ageDays) / Math.max(1, halfLifeDays));
}

function computeWatchCompletionComponent(
  item: RankableContent,
  profile: UserRecommendationProfile
): number {
  const userCompletion = profile.personalizationEnabled
    ? profile.watchCompletionByContent[item.id]
    : undefined;

  if (item.aggregate && item.aggregate.validatedViews > 0) {
    const globalRatio = clamp(item.aggregate.avgCompletionRatio, 0, 1);
    const watchDepthBoost = clamp(
      Math.log10(1 + Math.max(0, item.aggregate.totalWatchSeconds) / 60) / 3,
      0,
      1
    );
    const baseGlobal = globalRatio * 0.78 + watchDepthBoost * 0.22;
    if (userCompletion !== undefined) {
      return clamp(baseGlobal * 0.65 + userCompletion * 0.35, 0, 1);
    }
    return clamp(baseGlobal, 0, 1);
  }

  // Honest fallback when server aggregates aren't populated yet:
  // smoothed completion proxy from user watch history + safe neutral prior (NOT raw views)
  const durationSec = item.durationSeconds ?? (item.contentType === 'reel' ? 20 : 180);
  const views = Math.max(0, item.views || 0);
  const likes = Math.max(0, item.likes || 0);
  const qualityProxy = clamp((likes + 3) / (views + 25) * 4.2, 0.2, 0.85);
  const lengthFairness = item.contentType === 'reel'
    ? durationSec >= 5 && durationSec <= 30 ? 0.65 : 0.45
    : durationSec >= 30 && durationSec <= 300 ? 0.6 : 0.45;

  if (userCompletion !== undefined) {
    return clamp(userCompletion * 0.5 + qualityProxy * 0.3 + lengthFairness * 0.2, 0, 1);
  }
  return clamp(qualityProxy * 0.6 + lengthFairness * 0.4, 0, 1);
}

function computeInterestAndSimilarityComponent(
  item: RankableContent,
  profile: UserRecommendationProfile,
  options: RankOptions
): number {
  const catKey = normalizeKey(item.category);
  const itemTokens = new Set<string>(
    [
      ...(item.tags || []),
      ...(item.hashtags || []),
      ...(item.title || '').split(/\s+/),
    ]
      .map(normalizeKey)
      .filter((t) => t.length >= 2)
  );

  let score = 0.25; // Neutral baseline so cold-start users get fair diversity

  if (profile.personalizationEnabled) {
    const catAffinity = catKey ? profile.categoryScores[catKey] || 0 : 0;
    score += clamp(catAffinity / 5, -0.25, 0.42);

    let tagHitSum = 0;
    itemTokens.forEach((tok) => {
      if (profile.tagScores[tok]) tagHitSum += profile.tagScores[tok];
    });
    score += clamp(tagHitSum / 6, -0.15, 0.25);

    if (catKey && profile.showMoreCategories.includes(catKey)) {
      score += 0.25;
    }

    // Match recent search history
    let searchOverlap = 0;
    for (const term of profile.recentSearchTerms.slice(0, 10)) {
      const toks = term.split(' ').filter((t) => t.length >= 3);
      if (toks.some((t) => itemTokens.has(t) || (catKey && catKey.includes(t)))) {
        searchOverlap += 0.12;
      }
    }
    score += clamp(searchOverlap, 0, 0.24);
  }

  // Context similarity (e.g. Up Next recommendations on WatchView)
  if (options.contextItem) {
    const ctxCat = normalizeKey(options.contextItem.category);
    if (catKey && ctxCat && catKey === ctxCat) score += 0.30;
    const ctxTags = new Set(
      [...(options.contextItem.tags || []), ...(options.contextItem.hashtags || [])]
        .map(normalizeKey)
        .filter(Boolean)
    );
    let sharedTags = 0;
    ctxTags.forEach((t) => {
      if (itemTokens.has(t)) sharedTags += 1;
    });
    score += clamp(sharedTags * 0.09, 0, 0.27);
    if (options.contextItem.channelId === item.channelId) score += 0.08;
  }

  if (
    options.preferredLanguage &&
    item.language &&
    normalizeKey(options.preferredLanguage) === normalizeKey(item.language)
  ) {
    score += 0.08;
  }

  return clamp(score, 0, 1);
}

/**
 * Laplace-smoothed engagement quality rate (likes, shares, saves) so raw views
 * alone never overpower genuinely loved content.
 */
function computeEngagementActionsComponent(item: RankableContent): number {
  const views = Math.max(0, item.views || 0);
  const likes = Math.max(0, item.likes || 0);
  const dislikes = Math.max(0, item.dislikes || 0);
  const shares = Math.max(0, item.aggregate?.shareCount ?? item.shares ?? 0);
  const saves = Math.max(0, item.aggregate?.saveCount ?? item.saves ?? 0);
  const comments = Math.max(0, item.commentsCount || 0);

  // Weighted meaningful actions normalized by smoothed impressions/views
  const positiveWeighted = likes * 1.0 + comments * 1.2 + saves * 2.2 + shares * 3.0;
  const smoothedRate = positiveWeighted / (views + 25);
  const rateScore = clamp(Math.log10(1 + smoothedRate * 25) / 1.4, 0, 1);

  // Sentiment safety guard (prevents controversy/rage-bait from ranking high)
  const totalSentiment = likes + dislikes;
  const sentimentFactor =
    totalSentiment >= 5 ? clamp(likes / totalSentiment, 0.2, 1.0) : 0.85;

  // Mild log-scale popularity stability factor (never dominates!)
  const logPop = clamp(Math.log10(1 + views) / 7, 0, 0.18);

  return clamp(rateScore * sentimentFactor * 0.85 + logPop, 0, 1);
}

function computeRewatchAndFollowComponent(
  item: RankableContent,
  profile: UserRecommendationProfile
): number {
  const globalViews = Math.max(1, item.aggregate?.validatedViews || item.views || 1);
  const globalRewatchRate = clamp((item.aggregate?.rewatchCount ?? 0) / globalViews, 0, 1);
  const userRewatch = profile.personalizationEnabled
    ? clamp((profile.rewatchCounts[item.id] || 0) / 3, 0, 1)
    : 0;

  const isFollowed = profile.followedCreatorIds.includes(item.channelId);
  const creatorAff = profile.personalizationEnabled
    ? clamp((profile.creatorAffinity[item.channelId] || 0) / 5, 0, 1)
    : 0;

  const followScore = isFollowed ? 0.65 : creatorAff * 0.45;
  const rewatchScore = Math.max(userRewatch, Math.min(1, globalRewatchRate * 3));
  return clamp(followScore * 0.6 + rewatchScore * 0.4, 0, 1);
}

function computeSafetyAndNegativePenalty(
  item: RankableContent,
  profile: UserRecommendationProfile
): number {
  let penalty = 0;
  const catKey = normalizeKey(item.category);

  if (profile.dislikedIds.includes(item.id)) penalty += 0.45;
  if (profile.skippedIds.includes(item.id)) penalty += 0.20;
  if (catKey && profile.showLessCategories.includes(catKey)) penalty += 0.35;

  // Anti-controversy & moderation safety dampener
  const views = Math.max(20, item.views || 0);
  const reportRate = (item.aggregate?.reportCount ?? 0) / views;
  if (reportRate > 0.01) penalty += Math.min(0.6, reportRate * 25);

  const notInterestedRate = (item.aggregate?.notInterestedCount ?? 0) / views;
  if (notInterestedRate > 0.03) penalty += Math.min(0.35, notInterestedRate * 6);

  const likes = item.likes || 0;
  const dislikes = item.dislikes || 0;
  if (likes + dislikes >= 10 && dislikes > likes) {
    penalty += 0.25;
  }

  return clamp(penalty, 0, 0.9);
}

function buildReasonLabel(
  item: RankableContent,
  profile: UserRecommendationProfile,
  breakdown: ScoreBreakdown,
  isNewCreator: boolean,
  feedType: RecommendationFeedType
): string {
  if (feedType === 'following') return 'From a creator you follow';
  if (feedType === 'search') return 'Matches your search';
  if (isNewCreator) return 'New creator to discover';
  if (profile.followedCreatorIds.includes(item.channelId)) return 'Because you follow this creator';
  const catKey = normalizeKey(item.category);
  if (catKey && profile.showMoreCategories.includes(catKey)) return `More ${item.category}`;
  if (breakdown.rewatchAndFollow >= 0.55) return 'High rewatch & creator love';
  if (breakdown.interestAndSimilarity >= 0.62 && item.category) return `Based on your interest in ${item.category}`;
  if (breakdown.watchAndCompletion >= 0.72) return 'Strong viewer retention';
  if (breakdown.freshness >= 0.75) return 'Fresh release';
  return 'Recommended for you';
}

/**
 * Interleaves items so the same creator never floods consecutive feed slots.
 */
function applyDiversityInterleaving<T extends RankableContent>(
  ranked: RankedItem<T>[],
  maxConsecutiveSameCreator: number
): RankedItem<T>[] {
  if (ranked.length <= 2 || maxConsecutiveSameCreator <= 0) return ranked;
  const pool = [...ranked];
  const result: RankedItem<T>[] = [];

  while (pool.length > 0) {
    let pickIdx = 0;
    if (result.length >= maxConsecutiveSameCreator) {
      const recentCreators = result
        .slice(-maxConsecutiveSameCreator)
        .map((r) => r.item.channelId);
      const allSame = recentCreators.every((c) => c === recentCreators[0]);
      if (allSame) {
        const altIdx = pool.findIndex((p) => p.item.channelId !== recentCreators[0]);
        if (altIdx >= 0) pickIdx = altIdx;
      }
    }
    result.push(pool.splice(pickIdx, 1)[0]);
  }
  return result;
}

/**
 * Ensures eligible new creators receive controlled discovery slots instead of
 * being buried beneath popular accounts.
 */
function weaveDiscoverySlots<T extends RankableContent>(
  ordered: RankedItem<T>[],
  discoveryShare: number
): RankedItem<T>[] {
  if (ordered.length < 4 || discoveryShare <= 0) return ordered;
  const interval = Math.max(3, Math.round(1 / clamp(discoveryShare, 0.05, 0.45)));
  const main: RankedItem<T>[] = [];
  const discovery: RankedItem<T>[] = [];

  for (const r of ordered) {
    if (r.isNewCreatorDiscovery) {
      discovery.push(r);
    } else {
      main.push(r);
    }
  }
  if (discovery.length === 0 || main.length === 0) return ordered;

  const merged: RankedItem<T>[] = [];
  let m = 0;
  let d = 0;
  let slot = 1;
  while (m < main.length || d < discovery.length) {
    if (d < discovery.length && (m >= main.length || slot % interval === 0)) {
      merged.push(discovery[d++]);
    } else if (m < main.length) {
      merged.push(main[m++]);
    }
    slot += 1;
  }
  return merged;
}

function getActiveWeights(options: RankOptions): {
  weights: RecommendationWeights;
  discoveryShare: number;
} {
  const variant =
    EXPERIMENT_VARIANTS[options.profile.experimentVariant] || EXPERIMENT_VARIANTS.baseline_v1;
  const weights = normalizeWeights({
    ...variant.weights,
    ...options.weightsOverride,
  });
  return { weights, discoveryShare: variant.discoveryShare };
}

function createExclusionSets(options: RankOptions) {
  return {
    blockedSet: new Set(options.blockedCreatorIds || []),
    hiddenSet: new Set(options.profile.hiddenCreatorIds || []),
    notInterestedSet: new Set(options.profile.notInterestedIds || []),
    reportedSet: new Set(options.profile.reportedIds || []),
  };
}

/**
 * A. HOME FEED — Personalized long-form videos using configurable weights
 * (30/25/20/15/10 default), fairness discovery slots, and creator diversity.
 */
export function rankHomeFeed<T extends RankableContent>(
  candidates: T[],
  options: RankOptions
): RankedItem<T>[] {
  const nowMs = options.nowMs ?? Date.now();
  const { weights, discoveryShare } = getActiveWeights(options);
  const { blockedSet, hiddenSet, notInterestedSet, reportedSet } = createExclusionSets(options);

  const scored: RankedItem<T>[] = [];
  for (const item of candidates) {
    if (!isContentEligible(item, options, blockedSet, hiddenSet, notInterestedSet, reportedSet)) {
      continue;
    }

    const watchAndCompletion = computeWatchCompletionComponent(item, options.profile);
    const interestAndSimilarity = computeInterestAndSimilarityComponent(item, options.profile, options);
    const engagementActions = computeEngagementActionsComponent(item);
    const rewatchAndFollow = computeRewatchAndFollowComponent(item, options.profile);
    const freshness = computeFreshnessScore(item.createdAtMs, nowMs, 14);
    const penalty = computeSafetyAndNegativePenalty(item, options.profile);
    const newCreator = isEligibleNewCreator(item, nowMs);
    const discoveryBoost = newCreator ? 0.08 : 0;

    const rawScore =
      watchAndCompletion * weights.watchAndCompletion +
      interestAndSimilarity * weights.interestAndSimilarity +
      engagementActions * weights.engagementActions +
      rewatchAndFollow * weights.rewatchAndFollow +
      freshness * weights.freshness +
      discoveryBoost -
      penalty;

    const breakdown: ScoreBreakdown = {
      watchAndCompletion,
      interestAndSimilarity,
      engagementActions,
      rewatchAndFollow,
      freshness,
      penalty,
      discoveryBoost,
      queryRelevance: 0,
    };

    scored.push({
      item,
      score: Number(clamp(rawScore, 0, 1.5).toFixed(4)),
      reason: buildReasonLabel(item, options.profile, breakdown, newCreator, 'home'),
      isNewCreatorDiscovery: newCreator,
      breakdown,
    });
  }

  scored.sort((a, b) => b.score - a.score || (b.item.createdAtMs || 0) - (a.item.createdAtMs || 0));
  const diversified = applyDiversityInterleaving(scored, options.maxConsecutiveSameCreator ?? 2);
  return weaveDiscoverySlots(diversified, discoveryShare);
}

/**
 * B. REELS FEED — Fast-discovery vertical shorts prioritizing completion,
 * rewatch loops, saves/shares, freshness, and stronger creator exploration.
 */
export function rankReelsFeed<T extends RankableContent>(
  candidates: T[],
  options: RankOptions
): RankedItem<T>[] {
  const nowMs = options.nowMs ?? Date.now();
  const base = getActiveWeights(options);
  // Reels shift slightly faster toward freshness & completion loops while respecting overrides
  const reelsWeights = normalizeWeights(
    options.weightsOverride
      ? { ...base.weights, ...options.weightsOverride }
      : {
          watchAndCompletion: base.weights.watchAndCompletion + 0.03,
          interestAndSimilarity: Math.max(0.15, base.weights.interestAndSimilarity - 0.03),
          engagementActions: base.weights.engagementActions,
          rewatchAndFollow: base.weights.rewatchAndFollow + 0.02,
          freshness: base.weights.freshness + 0.03,
        }
  );
  const { blockedSet, hiddenSet, notInterestedSet, reportedSet } = createExclusionSets(options);

  const scored: RankedItem<T>[] = [];
  for (const item of candidates) {
    if (!isContentEligible(item, options, blockedSet, hiddenSet, notInterestedSet, reportedSet)) {
      continue;
    }

    const watchAndCompletion = computeWatchCompletionComponent(item, options.profile);
    const interestAndSimilarity = computeInterestAndSimilarityComponent(item, options.profile, options);
    const engagementActions = computeEngagementActionsComponent(item);
    const rewatchAndFollow = computeRewatchAndFollowComponent(item, options.profile);
    const freshness = computeFreshnessScore(item.createdAtMs, nowMs, 7);
    const penalty = computeSafetyAndNegativePenalty(item, options.profile);
    const newCreator = isEligibleNewCreator(item, nowMs);
    const discoveryBoost = newCreator ? 0.11 : 0;

    // Penalize quickly skipped reels harder inside the fast vertical feed
    const skipExtra = options.profile.skippedIds.includes(item.id) ? 0.25 : 0;

    const rawScore =
      watchAndCompletion * reelsWeights.watchAndCompletion +
      interestAndSimilarity * reelsWeights.interestAndSimilarity +
      engagementActions * reelsWeights.engagementActions +
      rewatchAndFollow * reelsWeights.rewatchAndFollow +
      freshness * reelsWeights.freshness +
      discoveryBoost -
      penalty -
      skipExtra;

    const breakdown: ScoreBreakdown = {
      watchAndCompletion,
      interestAndSimilarity,
      engagementActions,
      rewatchAndFollow,
      freshness,
      penalty: penalty + skipExtra,
      discoveryBoost,
      queryRelevance: 0,
    };

    scored.push({
      item,
      score: Number(clamp(rawScore, 0, 1.5).toFixed(4)),
      reason: buildReasonLabel(item, options.profile, breakdown, newCreator, 'reels'),
      isNewCreatorDiscovery: newCreator,
      breakdown,
    });
  }

  scored.sort((a, b) => b.score - a.score || (b.item.createdAtMs || 0) - (a.item.createdAtMs || 0));
  const diversified = applyDiversityInterleaving(scored, options.maxConsecutiveSameCreator ?? 1);
  return weaveDiscoverySlots(diversified, Math.min(0.35, base.discoveryShare + 0.08));
}

/**
 * C. FOLLOWING FEED — Strictly chronological order from followed creators only.
 */
export function rankFollowingFeed<T extends RankableContent>(
  candidates: T[],
  followedCreatorIds: Iterable<string>,
  options: RankOptions
): RankedItem<T>[] {
  const followedSet = new Set(followedCreatorIds);
  const { blockedSet, hiddenSet, notInterestedSet, reportedSet } = createExclusionSets(options);

  const items: RankedItem<T>[] = [];
  for (const item of candidates) {
    if (!followedSet.has(item.channelId)) continue;
    if (!isContentEligible(item, options, blockedSet, hiddenSet, notInterestedSet, reportedSet)) {
      continue;
    }

    items.push({
      item,
      score: item.createdAtMs || 0,
      reason: 'From a creator you follow',
      isNewCreatorDiscovery: false,
      breakdown: {
        watchAndCompletion: 0,
        interestAndSimilarity: 0,
        engagementActions: 0,
        rewatchAndFollow: 1,
        freshness: 1,
        penalty: 0,
        discoveryBoost: 0,
        queryRelevance: 0,
      },
    });
  }

  return items.sort((a, b) => (b.item.createdAtMs || 0) - (a.item.createdAtMs || 0));
}

/**
 * D. EXPLORE FEED — Discovery-first ranking spotlighting eligible new creators,
 * rising quality ratio (never raw views alone), freshness, and category variety.
 */
export function rankExploreFeed<T extends RankableContent>(
  candidates: T[],
  options: RankOptions
): RankedItem<T>[] {
  const nowMs = options.nowMs ?? Date.now();
  const mode = options.exploreMode || 'smart';
  const catFilter = normalizeKey(options.categoryFilter);
  const { blockedSet, hiddenSet, notInterestedSet, reportedSet } = createExclusionSets(options);

  const scored: RankedItem<T>[] = [];
  for (const item of candidates) {
    if (!isContentEligible(item, options, blockedSet, hiddenSet, notInterestedSet, reportedSet)) {
      continue;
    }
    if (catFilter && catFilter !== 'all') {
      const matchesCat = normalizeKey(item.category) === catFilter;
      const matchesTag = (item.tags || []).some((t) => normalizeKey(t).includes(catFilter));
      if (!matchesCat && !matchesTag) continue;
    }

    const watchAndCompletion = computeWatchCompletionComponent(item, options.profile);
    const interestAndSimilarity = computeInterestAndSimilarityComponent(item, options.profile, options);
    const engagementActions = computeEngagementActionsComponent(item);
    const freshness = computeFreshnessScore(item.createdAtMs, nowMs, 10);
    const penalty = computeSafetyAndNegativePenalty(item, options.profile);
    const newCreator = isEligibleNewCreator(item, nowMs);

    let score = 0;
    let discoveryBoost = 0;

    if (mode === 'fresh') {
      score = freshness * 0.55 + watchAndCompletion * 0.2 + engagementActions * 0.15 + (newCreator ? 0.1 : 0) - penalty;
      discoveryBoost = newCreator ? 0.1 : 0;
    } else if (mode === 'underrated') {
      discoveryBoost = newCreator ? 0.28 : item.views < 15000 ? 0.14 : 0;
      score = watchAndCompletion * 0.35 + engagementActions * 0.35 + freshness * 0.12 + discoveryBoost - penalty;
    } else if (mode === 'viral') {
      // Trending velocity = engagement quality × freshness (NOT raw views alone)
      const trendBonus = item.isTrending ? 0.16 : 0;
      score = engagementActions * 0.42 + watchAndCompletion * 0.28 + freshness * 0.2 + trendBonus - penalty;
    } else {
      discoveryBoost = newCreator ? 0.16 : 0;
      score =
        watchAndCompletion * 0.26 +
        engagementActions * 0.26 +
        interestAndSimilarity * 0.20 +
        freshness * 0.18 +
        discoveryBoost -
        penalty;
    }

    const breakdown: ScoreBreakdown = {
      watchAndCompletion,
      interestAndSimilarity,
      engagementActions,
      rewatchAndFollow: 0,
      freshness,
      penalty,
      discoveryBoost,
      queryRelevance: 0,
    };

    scored.push({
      item,
      score: Number(clamp(score, 0, 1.5).toFixed(4)),
      reason: buildReasonLabel(item, options.profile, breakdown, newCreator, 'explore'),
      isNewCreatorDiscovery: newCreator,
      breakdown,
    });
  }

  scored.sort((a, b) => b.score - a.score || (b.item.createdAtMs || 0) - (a.item.createdAtMs || 0));
  return applyDiversityInterleaving(scored, options.maxConsecutiveSameCreator ?? 1);
}

/**
 * E. SEARCH — Query relevance, content quality, freshness, and mild personalization.
 */
export function rankSearchResults<T extends RankableContent>(
  candidates: T[],
  options: RankOptions
): RankedItem<T>[] {
  const nowMs = options.nowMs ?? Date.now();
  const query = normalizeKey(options.searchQuery);
  if (!query) return rankHomeFeed(candidates, options);

  const tokens = query.split(' ').filter((t) => t.length >= 2);
  const { blockedSet, hiddenSet, notInterestedSet, reportedSet } = createExclusionSets(options);
  const scored: RankedItem<T>[] = [];

  for (const item of candidates) {
    if (!isContentEligible(item, options, blockedSet, hiddenSet, notInterestedSet, reportedSet)) {
      continue;
    }

    const title = normalizeKey(item.title);
    const desc = normalizeKey(item.description);
    const cat = normalizeKey(item.category);
    const channelName = normalizeKey(item.channelName);
    const tags = [...(item.tags || []), ...(item.hashtags || [])].map(normalizeKey).filter(Boolean);

    let relevance = 0;
    if (title === query) relevance += 1.0;
    else if (title.startsWith(query)) relevance += 0.85;
    else if (title.includes(query)) relevance += 0.72;

    if (channelName && channelName.includes(query)) relevance += 0.45;
    if (cat && cat.includes(query)) relevance += 0.38;
    if (tags.some((t) => t === query)) relevance += 0.55;
    else if (tags.some((t) => t.includes(query))) relevance += 0.36;
    if (desc && desc.includes(query)) relevance += 0.22;

    if (tokens.length > 0) {
      let matchedTokens = 0;
      for (const tok of tokens) {
        if (
          title.includes(tok) ||
          cat.includes(tok) ||
          channelName.includes(tok) ||
          tags.some((t) => t.includes(tok)) ||
          desc.includes(tok)
        ) {
          matchedTokens += 1;
        }
      }
      relevance += (matchedTokens / tokens.length) * 0.45;
    }

    if (relevance <= 0) continue;

    const queryNorm = clamp(relevance / 1.6, 0, 1);
    const quality =
      computeWatchCompletionComponent(item, options.profile) * 0.55 +
      computeEngagementActionsComponent(item) * 0.45;
    const freshness = computeFreshnessScore(item.createdAtMs, nowMs, 21);
    const personal = computeInterestAndSimilarityComponent(item, options.profile, options);
    const penalty = computeSafetyAndNegativePenalty(item, options.profile);

    const score = queryNorm * 0.58 + quality * 0.22 + freshness * 0.12 + personal * 0.08 - penalty * 0.5;

    scored.push({
      item,
      score: Number(clamp(score, 0, 1.5).toFixed(4)),
      reason: 'Matches your search',
      isNewCreatorDiscovery: isEligibleNewCreator(item, nowMs),
      breakdown: {
        watchAndCompletion: quality,
        interestAndSimilarity: personal,
        engagementActions: computeEngagementActionsComponent(item),
        rewatchAndFollow: 0,
        freshness,
        penalty: penalty * 0.5,
        discoveryBoost: 0,
        queryRelevance: queryNorm,
      },
    });
  }

  return scored.sort((a, b) => b.score - a.score || (b.item.createdAtMs || 0) - (a.item.createdAtMs || 0));
}

/**
 * Deterministic cursor pagination so lazy loading never duplicates or skips items.
 */
export function paginateRankedFeed<T>(
  items: T[],
  pageSize: number,
  cursor?: string | null
): PaginatedFeedResult<T> {
  const safeSize = Math.max(1, Math.min(50, Math.floor(pageSize || 12)));
  const startOffset = cursor ? Math.max(0, parseInt(cursor, 10) || 0) : 0;
  const sliced = items.slice(startOffset, startOffset + safeSize);
  const nextOffset = startOffset + sliced.length;
  const hasMore = nextOffset < items.length;
  return {
    items: sliced,
    nextCursor: hasMore ? String(nextOffset) : null,
    hasMore,
    total: items.length,
  };
}

/**
 * Computes quality, diversity, fairness discovery, and safety exposure metrics
 * for controlled experiments and regression testing.
 */
export function computeFeedMetrics<T extends RankableContent>(
  ranked: RankedItem<T>[],
  blockedCreatorIds: string[] = [],
  hiddenCreatorIds: string[] = []
): FeedQualityMetrics {
  const totalItems = ranked.length;
  if (totalItems === 0) {
    return {
      totalItems: 0,
      uniqueCreators: 0,
      uniqueCategories: 0,
      creatorDiversityRatio: 0,
      categoryDiversityRatio: 0,
      newCreatorDiscoveryRatio: 0,
      avgPredictedCompletion: 0,
      avgScore: 0,
      reportExposureRate: 0,
      hiddenOrBlockedLeaked: 0,
    };
  }

  const creators = new Set<string>();
  const categories = new Set<string>();
  const blockedSet = new Set(blockedCreatorIds);
  const hiddenSet = new Set(hiddenCreatorIds);
  let discoveryCount = 0;
  let completionSum = 0;
  let scoreSum = 0;
  let reportedExposure = 0;
  let leaked = 0;

  for (const r of ranked) {
    creators.add(r.item.channelId);
    if (r.item.category) categories.add(normalizeKey(r.item.category));
    if (r.isNewCreatorDiscovery) discoveryCount += 1;
    completionSum += r.breakdown.watchAndCompletion;
    scoreSum += r.score;
    if ((r.item.aggregate?.reportCount ?? 0) >= 3) reportedExposure += 1;
    if (blockedSet.has(r.item.channelId) || hiddenSet.has(r.item.channelId)) leaked += 1;
  }

  return {
    totalItems,
    uniqueCreators: creators.size,
    uniqueCategories: categories.size,
    creatorDiversityRatio: Number((creators.size / totalItems).toFixed(3)),
    categoryDiversityRatio: Number((categories.size / totalItems).toFixed(3)),
    newCreatorDiscoveryRatio: Number((discoveryCount / totalItems).toFixed(3)),
    avgPredictedCompletion: Number((completionSum / totalItems).toFixed(3)),
    avgScore: Number((scoreSum / totalItems).toFixed(3)),
    reportExposureRate: Number((reportedExposure / totalItems).toFixed(3)),
    hiddenOrBlockedLeaked: leaked,
  };
}
