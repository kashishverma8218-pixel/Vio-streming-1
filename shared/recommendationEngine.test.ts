import assert from 'node:assert/strict';
import {
  applySignalToProfile,
  assignExperimentVariant,
  clearHistoryFromProfile,
  computeFeedMetrics,
  createDefaultRecommendationProfile,
  EXPERIMENT_VARIANTS,
  INITIAL_EXPERIMENTAL_WEIGHTS,
  normalizeWeights,
  paginateRankedFeed,
  RankableContent,
  rankExploreFeed,
  rankFollowingFeed,
  rankHomeFeed,
  rankReelsFeed,
  rankSearchResults,
  resetRecommendationProfile,
} from './recommendationEngine';

const NOW = 1_767_200_000_000;
const DAY = 86_400_000;

function makeVideo(overrides: Partial<RankableContent> & { id: string }): RankableContent {
  return {
    contentType: 'video',
    channelId: `ch-${overrides.id}`,
    channelName: `Creator ${overrides.id}`,
    channelSubscribers: 10000,
    title: `Video ${overrides.id}`,
    description: 'General entertainment video',
    category: 'Tech',
    tags: ['tech'],
    durationSeconds: 180,
    views: 5000,
    likes: 300,
    dislikes: 5,
    shares: 40,
    saves: 50,
    commentsCount: 25,
    visibility: 'public',
    createdAtMs: NOW - 2 * DAY,
    ...overrides,
  };
}

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`  PASS  ${name}`);
}

console.log('Running recommendationEngine.test.ts...');

test('initial experimental weights sum to 1.0 with 30/25/20/15/10 split', () => {
  assert.equal(INITIAL_EXPERIMENTAL_WEIGHTS.watchAndCompletion, 0.30);
  assert.equal(INITIAL_EXPERIMENTAL_WEIGHTS.interestAndSimilarity, 0.25);
  assert.equal(INITIAL_EXPERIMENTAL_WEIGHTS.engagementActions, 0.20);
  assert.equal(INITIAL_EXPERIMENTAL_WEIGHTS.rewatchAndFollow, 0.15);
  assert.equal(INITIAL_EXPERIMENTAL_WEIGHTS.freshness, 0.10);
  const sum = Object.values(INITIAL_EXPERIMENTAL_WEIGHTS).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sum - 1) < 1e-9);
});

test('normalizeWeights handles arbitrary positive weights and zero fallback', () => {
  const custom = normalizeWeights({
    watchAndCompletion: 3,
    interestAndSimilarity: 1,
    engagementActions: 0,
    rewatchAndFollow: 0,
    freshness: 0,
  });
  assert.ok(Math.abs(custom.watchAndCompletion - 0.75) < 1e-6);
  assert.ok(Math.abs(custom.interestAndSimilarity - 0.25) < 1e-6);

  const zero = normalizeWeights({
    watchAndCompletion: 0,
    interestAndSimilarity: 0,
    engagementActions: 0,
    rewatchAndFollow: 0,
    freshness: 0,
  });
  assert.deepEqual(zero, INITIAL_EXPERIMENTAL_WEIGHTS);
});

test('experiment assignment is deterministic across repeated calls', () => {
  const v1 = assignExperimentVariant('user-abc-123');
  const v2 = assignExperimentVariant('user-abc-123');
  assert.equal(v1, v2);
  assert.ok(v1 in EXPERIMENT_VARIANTS);
  assert.equal(assignExperimentVariant(''), 'baseline_v1');
});

test('home feed does not rank by raw views alone — quality & retention win', () => {
  const profile = createDefaultRecommendationProfile('viewer-1');
  const clickbaitHighViews = makeVideo({
    id: 'clickbait',
    views: 500_000,
    likes: 120,
    dislikes: 350,
    shares: 2,
    saves: 1,
    aggregate: {
      validatedViews: 1000,
      totalWatchSeconds: 12_000,
      avgCompletionRatio: 0.10,
      rewatchCount: 1,
      shareCount: 2,
      saveCount: 1,
      skipCount: 500,
      notInterestedCount: 80,
      reportCount: 4,
    },
  });
  const qualityVideo = makeVideo({
    id: 'quality',
    views: 1_200,
    likes: 220,
    dislikes: 2,
    shares: 65,
    saves: 95,
    aggregate: {
      validatedViews: 800,
      totalWatchSeconds: 115_000,
      avgCompletionRatio: 0.86,
      rewatchCount: 140,
      shareCount: 65,
      saveCount: 95,
      skipCount: 15,
      notInterestedCount: 0,
      reportCount: 0,
    },
  });

  const ranked = rankHomeFeed([clickbaitHighViews, qualityVideo], { profile, nowMs: NOW });
  assert.equal(ranked[0].item.id, 'quality');
  assert.ok(ranked[0].score > ranked[1].score);
});

test('personalization learns watch completion, likes, shares, saves, search & skip behavior', () => {
  let profile = createDefaultRecommendationProfile('viewer-learn');
  profile = applySignalToProfile(profile, {
    signal: 'watch',
    contentId: 'v-cook-1',
    creatorId: 'ch-cook',
    category: 'Cooking',
    tags: ['biryani', 'recipe'],
    watchDurationSeconds: 170,
    contentDurationSeconds: 180,
    nowMs: NOW,
  });
  profile = applySignalToProfile(profile, {
    signal: 'like',
    contentId: 'v-cook-1',
    creatorId: 'ch-cook',
    category: 'Cooking',
    tags: ['biryani'],
    nowMs: NOW,
  });
  profile = applySignalToProfile(profile, {
    signal: 'share',
    contentId: 'v-cook-1',
    creatorId: 'ch-cook',
    category: 'Cooking',
    nowMs: NOW,
  });
  profile = applySignalToProfile(profile, {
    signal: 'save',
    contentId: 'v-cook-1',
    creatorId: 'ch-cook',
    category: 'Cooking',
    nowMs: NOW,
  });
  profile = applySignalToProfile(profile, {
    signal: 'search',
    searchQuery: 'street food recipe',
    nowMs: NOW,
  });
  profile = applySignalToProfile(profile, {
    signal: 'skip',
    contentId: 'v-crypto-1',
    creatorId: 'ch-crypto',
    category: 'Crypto',
    nowMs: NOW,
  });

  assert.ok((profile.categoryScores['cooking'] || 0) > 4);
  assert.ok((profile.categoryScores['crypto'] || 0) < 0);
  assert.ok(profile.recentSearchTerms.includes('street food recipe'));

  const cooking = makeVideo({
    id: 'cooking-new',
    channelId: 'ch-cook-2',
    category: 'Cooking',
    tags: ['recipe', 'food'],
    title: 'Easy street food recipe',
  });
  const crypto = makeVideo({
    id: 'crypto-new',
    channelId: 'ch-crypto',
    category: 'Crypto',
    tags: ['coins'],
    title: 'Coin hype',
  });
  const ranked = rankHomeFeed([crypto, cooking], { profile, nowMs: NOW });
  assert.equal(ranked[0].item.id, 'cooking-new');
});

test('following feed is strictly chronological from followed creators only', () => {
  const profile = createDefaultRecommendationProfile('viewer-follow');
  const older = makeVideo({ id: 'old', channelId: 'ch-a', views: 999_999, createdAtMs: NOW - 5 * DAY });
  const newest = makeVideo({ id: 'new', channelId: 'ch-b', views: 10, createdAtMs: NOW - 1 * DAY });
  const middle = makeVideo({ id: 'mid', channelId: 'ch-a', views: 50, createdAtMs: NOW - 3 * DAY });
  const unfollowed = makeVideo({ id: 'other', channelId: 'ch-stranger', views: 999_999, createdAtMs: NOW });

  const ranked = rankFollowingFeed([older, newest, middle, unfollowed], ['ch-a', 'ch-b'], {
    profile,
    nowMs: NOW,
  });
  assert.deepEqual(ranked.map((r) => r.item.id), ['new', 'mid', 'old']);
});

test('reels feed penalizes quickly skipped reels and supports discovery', () => {
  let profile = createDefaultRecommendationProfile('viewer-reels');
  profile = applySignalToProfile(profile, {
    signal: 'skip',
    contentId: 'r-skip',
    creatorId: 'ch-big',
    category: 'Comedy',
    nowMs: NOW,
  });

  const skippedReel = makeVideo({
    id: 'r-skip',
    contentType: 'reel',
    channelId: 'ch-big',
    channelSubscribers: 500_000,
    durationSeconds: 18,
    views: 100_000,
    likes: 4000,
    createdAtMs: NOW - 2 * DAY,
  });
  const freshSmallReel = makeVideo({
    id: 'r-fresh',
    contentType: 'reel',
    channelId: 'ch-new',
    channelSubscribers: 180,
    durationSeconds: 20,
    views: 350,
    likes: 90,
    shares: 18,
    saves: 25,
    createdAtMs: NOW - 3_600_000,
  });

  const ranked = rankReelsFeed([skippedReel, freshSmallReel], { profile, nowMs: NOW });
  assert.equal(ranked[0].item.id, 'r-fresh');
  assert.equal(ranked[0].isNewCreatorDiscovery, true);
});

test('explore feed supports smart, fresh, viral, underrated modes and category filtering', () => {
  const profile = createDefaultRecommendationProfile('viewer-explore');
  const established = makeVideo({
    id: 'est',
    channelId: 'ch-est',
    channelSubscribers: 200_000,
    category: 'Music',
    views: 80_000,
    likes: 3_000,
    createdAtMs: NOW - 8 * DAY,
  });
  const underrated = makeVideo({
    id: 'under',
    channelId: 'ch-tiny',
    channelSubscribers: 120,
    category: 'Music',
    views: 450,
    likes: 95,
    shares: 25,
    saves: 40,
    createdAtMs: NOW - 2 * DAY,
  });
  const gaming = makeVideo({
    id: 'game',
    channelId: 'ch-g',
    channelSubscribers: 200_000,
    category: 'Gaming',
    views: 80_000,
    likes: 3_000,
    createdAtMs: NOW - 1 * 3_600_000,
  });

  const musicOnly = rankExploreFeed([established, underrated, gaming], {
    profile,
    nowMs: NOW,
    categoryFilter: 'Music',
    exploreMode: 'underrated',
  });
  assert.equal(musicOnly.length, 2);
  assert.equal(musicOnly[0].item.id, 'under');

  const fresh = rankExploreFeed([established, gaming], {
    profile,
    nowMs: NOW,
    exploreMode: 'fresh',
  });
  assert.equal(fresh[0].item.id, 'game');
});

test('search ranks by query relevance, quality, and freshness over unrelated high-view videos', () => {
  const profile = createDefaultRecommendationProfile('viewer-search');
  const exact = makeVideo({
    id: 'exact',
    title: 'React Hooks Guide',
    category: 'Coding',
    tags: ['react', 'hooks'],
    views: 500,
    likes: 80,
  });
  const partial = makeVideo({
    id: 'partial',
    title: 'Frontend Basics',
    description: 'Includes a brief note about react hooks',
    views: 50_000,
    likes: 500,
  });
  const unrelated = makeVideo({
    id: 'unrelated',
    title: 'Top Cricket Moments',
    category: 'Sports',
    tags: ['cricket'],
    views: 900_000,
    likes: 60_000,
  });

  const ranked = rankSearchResults([unrelated, partial, exact], {
    profile,
    searchQuery: 'react hooks',
    nowMs: NOW,
  });
  assert.deepEqual(ranked.map((r) => r.item.id), ['exact', 'partial']);
});

test('new creators receive fair discovery slots instead of being buried by popular channels', () => {
  const profile = createDefaultRecommendationProfile('viewer-fair');
  const popular = Array.from({ length: 8 }, (_, i) =>
    makeVideo({
      id: `pop-${i}`,
      channelId: `ch-pop-${i}`,
      channelSubscribers: 1_000_000,
      views: 500_000,
      likes: 25_000,
      shares: 2_000,
      saves: 3_000,
      createdAtMs: NOW - 1 * DAY,
    })
  );
  const newCreators = Array.from({ length: 3 }, (_, i) =>
    makeVideo({
      id: `new-${i}`,
      channelId: `ch-new-${i}`,
      channelSubscribers: 150,
      views: 220,
      likes: 35,
      shares: 6,
      saves: 10,
      createdAtMs: NOW - 2 * DAY,
    })
  );

  const ranked = rankHomeFeed([...popular, ...newCreators], { profile, nowMs: NOW });
  const top10NewCount = ranked.slice(0, 10).filter((r) => r.isNewCreatorDiscovery).length;
  assert.ok(top10NewCount >= 2, `Expected >=2 new creators in top 10, got ${top10NewCount}`);
});

test('user controls suppress Not Interested, Hidden, Blocked, Reported, Show Less & respect pause/clear/reset', () => {
  let profile = createDefaultRecommendationProfile('viewer-ctrl');
  profile = applySignalToProfile(profile, { signal: 'not_interested', contentId: 'v-ni', creatorId: 'c1', category: 'News', nowMs: NOW });
  profile = applySignalToProfile(profile, { signal: 'hide_creator', creatorId: 'ch-hidden', nowMs: NOW });
  profile = applySignalToProfile(profile, { signal: 'report', contentId: 'v-rep', creatorId: 'c2', nowMs: NOW });
  profile = applySignalToProfile(profile, { signal: 'show_less', category: 'Drama', nowMs: NOW });
  profile = applySignalToProfile(profile, { signal: 'show_more', category: 'Science', nowMs: NOW });

  const candidates = [
    makeVideo({ id: 'v-ni', channelId: 'c1', category: 'News' }),
    makeVideo({ id: 'v-hid', channelId: 'ch-hidden', category: 'Tech' }),
    makeVideo({ id: 'v-blk', channelId: 'ch-blocked', category: 'Tech' }),
    makeVideo({ id: 'v-rep', channelId: 'c2', category: 'Tech' }),
    makeVideo({ id: 'v-drama', channelId: 'c3', category: 'Drama' }),
    makeVideo({ id: 'v-sci', channelId: 'c4', category: 'Science' }),
  ];

  const ranked = rankHomeFeed(candidates, {
    profile,
    blockedCreatorIds: ['ch-blocked'],
    nowMs: NOW,
  });
  const ids = ranked.map((r) => r.item.id);
  assert.deepEqual(ids, ['v-sci', 'v-drama']);

  // Paused personalization ignores implicit learning but still applies explicit controls
  const paused = { ...profile, personalizationEnabled: false };
  const afterImplicit = applySignalToProfile(paused, {
    signal: 'like',
    contentId: 'v-sci',
    category: 'Gaming',
    nowMs: NOW,
  });
  assert.equal(afterImplicit.categoryScores['gaming'], undefined);
  const afterExplicit = applySignalToProfile(paused, {
    signal: 'hide_creator',
    creatorId: 'ch-new-hide',
    nowMs: NOW,
  });
  assert.ok(afterExplicit.hiddenCreatorIds.includes('ch-new-hide'));

  // Clear history clears learned scores while preserving explicit hides/not-interested
  const cleared = clearHistoryFromProfile(profile);
  assert.deepEqual(cleared.categoryScores, {});
  assert.ok(cleared.hiddenCreatorIds.includes('ch-hidden'));
  assert.ok(cleared.notInterestedIds.includes('v-ni'));

  // Full reset clears recommendation profile back to defaults
  const reset = resetRecommendationProfile(profile);
  assert.deepEqual(reset.hiddenCreatorIds, []);
  assert.deepEqual(reset.notInterestedIds, []);
  assert.deepEqual(reset.showLessCategories, []);
  assert.deepEqual(reset.showMoreCategories, []);
});

test('privacy filters block private videos of other users and age-restricted content in Restricted Mode', () => {
  const profile = createDefaultRecommendationProfile('viewer-priv');
  const candidates = [
    makeVideo({ id: 'public-ok', ownerId: 'owner-1', visibility: 'public' }),
    makeVideo({ id: 'private-other', ownerId: 'owner-2', visibility: 'private' }),
    makeVideo({ id: 'private-self', ownerId: 'viewer-priv', visibility: 'private' }),
    makeVideo({ id: 'age-18', ownerId: 'owner-3', visibility: 'public', ageRestricted: true }),
    makeVideo({ id: 'suspended', ownerId: 'owner-4', visibility: 'public', channelSuspended: true }),
  ];

  const ranked = rankHomeFeed(candidates, {
    profile,
    viewerUid: 'viewer-priv',
    restrictedMode: true,
    nowMs: NOW,
  });
  assert.deepEqual(ranked.map((r) => r.item.id).sort(), ['private-self', 'public-ok']);
});

test('pagination yields zero duplicates and computeFeedMetrics flags zero leaks', () => {
  const profile = createDefaultRecommendationProfile('viewer-page');
  const candidates = Array.from({ length: 14 }, (_, i) =>
    makeVideo({
      id: `v-${i}`,
      channelId: `ch-${i % 5}`,
      category: ['Tech', 'Music', 'Sports'][i % 3],
      channelSubscribers: i < 3 ? 200 : 50_000,
      views: i < 3 ? 400 : 12_000,
      createdAtMs: NOW - i * 3_600_000,
    })
  );

  const ranked = rankHomeFeed(candidates, { profile, nowMs: NOW });
  const seen = new Set<string>();
  let cursor: string | null = null;
  let pages = 0;

  do {
    const page: ReturnType<typeof paginateRankedFeed<(typeof ranked)[number]>> =
      paginateRankedFeed(ranked, 5, cursor);
    for (const entry of page.items) {
      assert.ok(!seen.has(entry.item.id), `Duplicate item ${entry.item.id}`);
      seen.add(entry.item.id);
    }
    cursor = page.nextCursor;
    pages += 1;
  } while (cursor);

  assert.equal(seen.size, 14);
  assert.equal(pages, 3);

  const metrics = computeFeedMetrics(ranked, ['ch-blocked'], ['ch-hidden']);
  assert.equal(metrics.totalItems, 14);
  assert.equal(metrics.hiddenOrBlockedLeaked, 0);
  assert.ok(metrics.creatorDiversityRatio > 0);
  assert.ok(metrics.categoryDiversityRatio > 0);
  assert.ok(metrics.newCreatorDiscoveryRatio > 0);
});

console.log(`ALL ${passed} recommendation engine tests passed.`);
