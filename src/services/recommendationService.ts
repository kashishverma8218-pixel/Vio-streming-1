import { auth, getOptionalAppCheckToken } from '../firebase';
import { parseSafeJsonResponse, resolveApiUrl } from '../config/apiConfig';
import { Channel, ReelItem, VideoItem } from '../types/video';
import {
  applySignalToProfile,
  clearHistoryFromProfile,
  createDefaultRecommendationProfile,
  RankableContent,
  RecommendationContentType,
  RecommendationFeedType,
  RecommendationSignalType,
  resetRecommendationProfile,
  SignalUpdateInput,
  UserRecommendationProfile,
} from '../../shared/recommendationEngine';

export * from '../../shared/recommendationEngine';

const PROFILE_STORAGE_PREFIX = 'vio_rec_profile_v1_';
const CLIENT_DEDUPE_MS = 4_000;
const clientSignalDedupeMap = new Map<string, number>();

function getStorageKey(uid?: string): string {
  return `${PROFILE_STORAGE_PREFIX}${uid && uid.trim() ? uid.trim() : 'guest'}`;
}

export function loadLocalRecommendationProfile(uid?: string): UserRecommendationProfile {
  if (typeof localStorage === 'undefined') return createDefaultRecommendationProfile(uid);
  try {
    const raw = localStorage.getItem(getStorageKey(uid));
    if (!raw) return createDefaultRecommendationProfile(uid);
    const parsed = JSON.parse(raw) as Partial<UserRecommendationProfile>;
    return {
      ...createDefaultRecommendationProfile(uid),
      ...parsed,
      uid,
      categoryScores: parsed.categoryScores && typeof parsed.categoryScores === 'object' ? parsed.categoryScores : {},
      tagScores: parsed.tagScores && typeof parsed.tagScores === 'object' ? parsed.tagScores : {},
      creatorAffinity: parsed.creatorAffinity && typeof parsed.creatorAffinity === 'object' ? parsed.creatorAffinity : {},
      watchCompletionByContent:
        parsed.watchCompletionByContent && typeof parsed.watchCompletionByContent === 'object'
          ? parsed.watchCompletionByContent
          : {},
      rewatchCounts: parsed.rewatchCounts && typeof parsed.rewatchCounts === 'object' ? parsed.rewatchCounts : {},
      skippedIds: Array.isArray(parsed.skippedIds) ? parsed.skippedIds.slice(0, 250) : [],
      notInterestedIds: Array.isArray(parsed.notInterestedIds) ? parsed.notInterestedIds.slice(0, 250) : [],
      hiddenCreatorIds: Array.isArray(parsed.hiddenCreatorIds) ? parsed.hiddenCreatorIds.slice(0, 250) : [],
      showLessCategories: Array.isArray(parsed.showLessCategories) ? parsed.showLessCategories.slice(0, 50) : [],
      showMoreCategories: Array.isArray(parsed.showMoreCategories) ? parsed.showMoreCategories.slice(0, 50) : [],
      recentSearchTerms: Array.isArray(parsed.recentSearchTerms) ? parsed.recentSearchTerms.slice(0, 25) : [],
      likedIds: Array.isArray(parsed.likedIds) ? parsed.likedIds.slice(0, 250) : [],
      dislikedIds: Array.isArray(parsed.dislikedIds) ? parsed.dislikedIds.slice(0, 250) : [],
      savedIds: Array.isArray(parsed.savedIds) ? parsed.savedIds.slice(0, 250) : [],
      sharedIds: Array.isArray(parsed.sharedIds) ? parsed.sharedIds.slice(0, 250) : [],
      followedCreatorIds: Array.isArray(parsed.followedCreatorIds) ? parsed.followedCreatorIds.slice(0, 500) : [],
      reportedIds: Array.isArray(parsed.reportedIds) ? parsed.reportedIds.slice(0, 250) : [],
      personalizationEnabled: parsed.personalizationEnabled !== false,
    };
  } catch {
    return createDefaultRecommendationProfile(uid);
  }
}

export function saveLocalRecommendationProfile(profile: UserRecommendationProfile): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(getStorageKey(profile.uid), JSON.stringify(profile));
  } catch {
    // Non-fatal if storage quota is tight
  }
}

async function getAuthHeaders(includeJson = false): Promise<Record<string, string> | null> {
  const user = auth.currentUser;
  if (!user) return null;
  const idToken = await user.getIdToken();
  const appCheckToken = await getOptionalAppCheckToken();
  const headers: Record<string, string> = {
    Authorization: `Bearer ${idToken}`,
  };
  if (includeJson) headers['Content-Type'] = 'application/json';
  if (appCheckToken) headers['X-Firebase-AppCheck'] = appCheckToken;
  return headers;
}

/**
 * Fetches owner's private recommendation profile from server once on sign-in
 * and merges smoothly with local state (single read — quota efficient).
 */
export async function syncRecommendationProfileFromServer(
  uid: string
): Promise<UserRecommendationProfile> {
  const local = loadLocalRecommendationProfile(uid);
  try {
    const headers = await getAuthHeaders(false);
    if (!headers) return local;
    const res = await fetch(resolveApiUrl('/api/recommendations/preferences'), { headers });
    const data = await parseSafeJsonResponse<{ persisted?: boolean; profile?: UserRecommendationProfile }>(
      res,
      'Recommendation preferences'
    );
    if (data?.persisted && data.profile) {
      const merged: UserRecommendationProfile = {
        ...local,
        ...data.profile,
        uid,
        updatedAt: Math.max(local.updatedAt || 0, data.profile.updatedAt || 0),
      };
      saveLocalRecommendationProfile(merged);
      return merged;
    }
  } catch {
    // Fall back silently to local cached profile
  }
  return local;
}

/**
 * Sends a validated signal to the backend in the background while keeping
 * client-side profile updates instantaneous and deduplicated.
 */
export async function sendRecommendationEventToServer(params: {
  signal: RecommendationSignalType;
  contentType?: RecommendationContentType;
  feedType?: RecommendationFeedType;
  contentId?: string;
  creatorId?: string;
  category?: string;
  tags?: string[];
  searchQuery?: string;
  watchDurationSeconds?: number;
  contentDurationSeconds?: number;
}): Promise<void> {
  const dedupeKey = `${params.signal}:${params.contentId || params.creatorId || params.searchQuery || 'none'}`;
  const now = Date.now();
  const prevTs = clientSignalDedupeMap.get(dedupeKey);
  if (prevTs && now - prevTs < CLIENT_DEDUPE_MS) return;
  clientSignalDedupeMap.set(dedupeKey, now);
  if (clientSignalDedupeMap.size > 500) {
    for (const [k, ts] of clientSignalDedupeMap.entries()) {
      if (now - ts > 60_000) clientSignalDedupeMap.delete(k);
    }
  }

  try {
    const headers = await getAuthHeaders(true);
    if (!headers) return;
    await fetch(resolveApiUrl('/api/recommendations/events'), {
      method: 'POST',
      headers,
      body: JSON.stringify({
        signal: params.signal,
        contentType: params.contentType || 'video',
        feedType: params.feedType || 'home',
        contentId: params.contentId,
        creatorId: params.creatorId,
        category: params.category,
        tags: params.tags?.slice(0, 12),
        searchQuery: params.searchQuery,
        watchDurationSeconds: params.watchDurationSeconds,
        contentDurationSeconds: params.contentDurationSeconds,
      }),
    });
  } catch {
    // Non-fatal offline/network failure — local profile remains responsive
  }
}

export async function saveRecommendationPreferencesToServer(
  profile: UserRecommendationProfile
): Promise<void> {
  saveLocalRecommendationProfile(profile);
  try {
    const headers = await getAuthHeaders(true);
    if (!headers) return;
    await fetch(resolveApiUrl('/api/recommendations/preferences'), {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        personalizationEnabled: profile.personalizationEnabled,
        notInterestedIds: profile.notInterestedIds,
        hiddenCreatorIds: profile.hiddenCreatorIds,
        showLessCategories: profile.showLessCategories,
        showMoreCategories: profile.showMoreCategories,
      }),
    });
  } catch {
    // Local cache remains source of truth offline
  }
}

export async function resetRecommendationOnServer(
  mode: 'history' | 'full',
  current: UserRecommendationProfile
): Promise<UserRecommendationProfile> {
  const next = mode === 'history' ? clearHistoryFromProfile(current) : resetRecommendationProfile(current);
  saveLocalRecommendationProfile(next);
  try {
    const headers = await getAuthHeaders(true);
    if (!headers) return next;
    await fetch(resolveApiUrl('/api/recommendations/reset'), {
      method: 'POST',
      headers,
      body: JSON.stringify({ mode }),
    });
  } catch {
    // Local reset already completed
  }
  return next;
}

export function applyAndPersistLocalSignal(
  current: UserRecommendationProfile,
  input: SignalUpdateInput
): UserRecommendationProfile {
  const next = applySignalToProfile(current, input);
  saveLocalRecommendationProfile(next);
  return next;
}

/**
 * Adapters turning existing VIO VideoItem & ReelItem into RankableContent.
 */
export function videoToRankable(
  video: VideoItem,
  channels: Record<string, Channel>
): RankableContent & { _video: VideoItem } {
  const ch = channels[video.channelId];
  return {
    id: video.id,
    contentType: 'video',
    ownerId: video.ownerId || video.uploaderId || video.userId,
    channelId: video.channelId,
    channelName: ch?.name,
    channelSubscribers: ch?.subscribersCount ?? 0,
    channelSuspended: Boolean(ch?.suspended),
    title: video.title,
    description: video.description,
    category: video.category,
    tags: video.tags,
    hashtags: video.hashtags,
    language: video.language,
    durationSeconds: video.duration,
    views: video.views || 0,
    likes: video.likes || 0,
    dislikes: video.dislikes || 0,
    isTrending: Boolean(video.isTrending),
    visibility: video.visibility || 'public',
    ageRestricted: Boolean(video.ageRestricted),
    createdAtMs: typeof video.createdAt === 'number' ? video.createdAt : parseRelativeDateFallback(video.publishedAt),
    _video: video,
  };
}

export function reelToRankable(
  reel: ReelItem,
  channels: Record<string, Channel>
): RankableContent & { _reel: ReelItem } {
  const ch = channels[reel.channelId];
  const parsedCreatedAt = reel.createdAt ? Date.parse(reel.createdAt) : NaN;
  return {
    id: reel.id,
    contentType: 'reel',
    ownerId: reel.ownerId || reel.uploaderId,
    channelId: reel.channelId,
    channelName: ch?.name,
    channelSubscribers: ch?.subscribersCount ?? 0,
    channelSuspended: Boolean(ch?.suspended),
    title: reel.title,
    description: reel.description,
    category: reel.category || 'Reels',
    tags: reel.tags,
    hashtags: reel.hashtags,
    language: reel.language,
    durationSeconds: reel.duration ?? 20,
    views: reel.views || 0,
    likes: reel.likes || 0,
    visibility: reel.visibility || 'public',
    createdAtMs: Number.isFinite(parsedCreatedAt)
      ? parsedCreatedAt
      : parseRelativeDateFallback(reel.createdAt),
    _reel: reel,
  };
}

function parseRelativeDateFallback(label?: string): number {
  const now = Date.now();
  if (!label || typeof label !== 'string') return now - 14 * 86_400_000;
  const lower = label.toLowerCase();
  if (lower.includes('just now') || lower.includes('sec') || lower.includes('min')) return now;
  const numMatch = /(\d+)/.exec(lower);
  const qty = numMatch ? parseInt(numMatch[1], 10) : 1;
  if (lower.includes('hour')) return now - qty * 3_600_000;
  if (lower.includes('day')) return now - qty * 86_400_000;
  if (lower.includes('week')) return now - qty * 7 * 86_400_000;
  if (lower.includes('month')) return now - qty * 30 * 86_400_000;
  if (lower.includes('year')) return now - qty * 365 * 86_400_000;
  return now - 14 * 86_400_000;
}
