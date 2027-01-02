import assert from 'node:assert/strict';
import {
  DEPLOYED_PRIVATE_PREFS_KEYS,
  DM_SYNC_LIMITS,
  SCREENSHOT_PROTECTION_AUDIT,
  getDisappearingExpiryPlan,
  sanitizeAllowCallsFrom,
  sanitizeArchivedConversationIds,
  sanitizePerChatPrivacyMap,
  sanitizePinnedConversationIds,
  sanitizeRecentStickers,
  validateProposedCrossDevicePrefs,
} from './dmSyncSchema';

// 1. Pinned conversation IDs sanitized, deduplicated, capped at 5
assert.deepEqual(
  sanitizePinnedConversationIds(['dm_1', 'dm_1', 'bad/id', '../x', 'dm_2', 'dm_3', 'dm_4', 'dm_5', 'dm_6']),
  ['dm_1', 'dm_2', 'dm_3', 'dm_4', 'dm_5']
);

// 2. Archived conversation IDs capped and filtered
const manyIds = Array.from({ length: 220 }, (_, i) => `dm_${i}`);
assert.equal(sanitizeArchivedConversationIds(manyIds).length, DM_SYNC_LIMITS.MAX_ARCHIVED_CONVERSATIONS);

// 3. Recent stickers bounded & trimmed
assert.deepEqual(
  sanitizeRecentStickers([' 🔥 ', '🔥', '', 'x'.repeat(30), '❤️', '😂', '😮', '😢', '👍', '🎉', '✨', '🚀']),
  ['🔥', '❤️', '😂', '😮', '😢', '👍', '🎉', '✨']
);

// 4. Per-chat privacy map drops default entries & invalid IDs
assert.deepEqual(
  sanitizePerChatPrivacyMap({
    dm_default: { hideReadReceipts: false, hideTyping: false, allowCalls: true },
    dm_private: { hideReadReceipts: true, hideTyping: false, allowCalls: false },
    'bad/conv': { hideReadReceipts: true, hideTyping: true, allowCalls: false },
  }),
  {
    dm_private: { hideReadReceipts: true, hideTyping: false, allowCalls: false },
  }
);

// 5. Call privacy enum sanitization
assert.equal(sanitizeAllowCallsFrom('following'), 'following');
assert.equal(sanitizeAllowCallsFrom('none'), 'none');
assert.equal(sanitizeAllowCallsFrom('admin_bypass'), 'everyone');

// 6. Proposed cross-device preferences payload validation enforces owner UID & key allowlist
const ok = validateProposedCrossDevicePrefs(
  {
    uid: 'userA',
    pinnedConversationIds: ['dm_userA_userB'],
    recentStickers: ['❤️'],
    allowCallsFrom: 'following',
    updatedAt: 1700000000000,
  },
  'userA'
);
assert.equal(ok.ok, true);
if (ok.ok) {
  assert.deepEqual(ok.value.pinnedConversationIds, ['dm_userA_userB']);
  assert.equal(ok.value.allowCallsFrom, 'following');
}

// Wrong UID rejected
assert.equal(
  validateProposedCrossDevicePrefs({ uid: 'userB', updatedAt: 1700000000000 }, 'userA').ok,
  false
);
// Extra/unapproved key rejected
assert.equal(
  validateProposedCrossDevicePrefs({ uid: 'userA', isAdmin: true, updatedAt: 1700000000000 }, 'userA').ok,
  false
);
// Deployed keys strictly exclude proposed extended keys
assert.equal(DEPLOYED_PRIVATE_PREFS_KEYS.has('pinnedConversationIds'), false);
assert.equal(DEPLOYED_PRIVATE_PREFS_KEYS.has('allowCallsFrom'), false);

// 7. Disappearing message plans match Firestore 8-day rule cap honestly
assert.equal(getDisappearingExpiryPlan('off').supportedByCurrentRules, true);
assert.equal(getDisappearingExpiryPlan('24h').supportedByCurrentRules, true);
assert.equal(getDisappearingExpiryPlan('7d').supportedByCurrentRules, true);
assert.equal(getDisappearingExpiryPlan('30d').supportedByCurrentRules, false);
assert.equal(getDisappearingExpiryPlan('30d').requiresServerTtlCleanup, true);

// 8. Honest screenshot protection audit metadata
assert.equal(SCREENSHOT_PROTECTION_AUDIT.webBrowserDetectionPossible, false);
assert.equal(SCREENSHOT_PROTECTION_AUDIT.webBrowserBlockingPossible, false);
assert.ok(SCREENSHOT_PROTECTION_AUDIT.androidNativeBlockingMechanism.includes('FLAG_SECURE'));

console.log('dmSyncSchema tests passed');
