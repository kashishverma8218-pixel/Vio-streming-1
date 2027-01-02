import assert from 'node:assert/strict';
import {
  formatFriendlyDmError,
  mergeConversationMessages,
  resolveSafeAvatarUrl,
} from './dmHelpers';
import { DmMessage } from '../types/messages';

function makeMessage(overrides: Partial<DmMessage> & { id: string; createdAt: number }): DmMessage {
  return {
    conversationId: 'dm_a_b',
    senderId: 'a',
    recipientId: 'b',
    type: 'text',
    text: 'hello',
    reactions: {},
    deletedFor: [],
    unsent: false,
    updatedAt: overrides.createdAt,
    ...overrides,
  };
}

// 1. Regression: Live snapshot messages MUST override stale paginated olderMessages copies
const olderEdited = makeMessage({
  id: 'm1',
  createdAt: 1000,
  text: 'old stale text',
  reactions: {},
});
const liveEdited = makeMessage({
  id: 'm1',
  createdAt: 1000,
  text: 'updated live text',
  isEdited: true,
  editedAt: 2000,
  reactions: { b: '❤️' },
});
const mergedEdit = mergeConversationMessages([olderEdited], [liveEdited], [], 'a', 5000);
assert.equal(mergedEdit.length, 1);
assert.equal(mergedEdit[0].text, 'updated live text', 'live message must overwrite stale older copy');
assert.equal(mergedEdit[0].reactions.b, '❤️', 'live reactions must overwrite stale older copy');

// 2. Regression: Deduplicate optimistic messages matching confirmed clientId even with different id
const confirmed = makeMessage({ id: 'srv_99', clientId: 'cid_42', createdAt: 2000, text: 'confirmed' });
const localDup = makeMessage({
  id: 'msg_cid_42',
  clientId: 'cid_42',
  createdAt: 2000,
  text: 'confirmed',
  localStatus: 'sending',
});
const mergedDedup = mergeConversationMessages([], [confirmed], [localDup, localDup], 'a', 5000);
assert.equal(mergedDedup.length, 1, 'confirmed message clientId must suppress duplicate optimistic copy');
assert.equal(mergedDedup[0].id, 'srv_99');

// 3. Regression: Deterministic sort order when multiple messages share the exact same createdAt ms
const mB = makeMessage({ id: 'msg_b', createdAt: 3000, text: 'B' });
const mA = makeMessage({ id: 'msg_a', createdAt: 3000, text: 'A' });
const sortedTie = mergeConversationMessages([mB], [mA], [], 'a', 5000);
assert.deepEqual(
  sortedTie.map((m) => m.id),
  ['msg_a', 'msg_b'],
  'same-millisecond messages must sort deterministically by id'
);

// 4. Regression: Deleted-for-me and expired messages stay hidden
const deletedForMe = makeMessage({ id: 'del_1', createdAt: 100, deletedFor: ['a'] });
const expired = makeMessage({ id: 'exp_1', createdAt: 150, expiresAt: 4000 });
const kept = makeMessage({ id: 'keep_1', createdAt: 200 });
const filtered = mergeConversationMessages([deletedForMe, expired, kept], [], [], 'a', 5000);
assert.deepEqual(
  filtered.map((m) => m.id),
  ['keep_1']
);

// 5. Regression: formatFriendlyDmError never leaks raw handleFirestoreError JSON or user email/UID
const rawJsonError = new Error(
  JSON.stringify({
    error: 'Missing or insufficient permissions.',
    operationType: 'write',
    path: 'conversations/dm_a_b/messages/msg_1',
    authInfo: { userId: 'secret_uid', email: 'private@example.com' },
  })
);
const friendlyPerm = formatFriendlyDmError(rawJsonError);
assert.ok(!friendlyPerm.includes('private@example.com'), 'must never leak user email to UI');
assert.ok(!friendlyPerm.includes('secret_uid'), 'must never leak user UID to UI');
assert.ok(!friendlyPerm.startsWith('{'), 'must never expose raw JSON in UI toast');
assert.equal(friendlyPerm, 'You do not have permission to perform this action right now.');

assert.equal(
  formatFriendlyDmError({ code: 'unavailable', message: 'Backend didn\'t respond within 10 seconds.' }),
  'Connection is weak right now. Please try again when online.'
);
assert.equal(
  formatFriendlyDmError({ code: 'unauthenticated', message: '' }),
  'Please sign in again to continue.'
);
assert.equal(
  formatFriendlyDmError(new Error('Message cannot be empty.')),
  'Message cannot be empty.'
);
assert.equal(
  formatFriendlyDmError(new Error('{corrupt json')),
  'Something went wrong. Please try again.'
);

// 6. Regression: resolveSafeAvatarUrl blocks http:, javascript:, data:, and accepts https:
assert.equal(resolveSafeAvatarUrl('https://cdn.example.com/u.jpg', '/assets/default.png'), 'https://cdn.example.com/u.jpg');
assert.equal(resolveSafeAvatarUrl('http://insecure.example.com/u.jpg', '/assets/default.png'), '/assets/default.png');
assert.equal(resolveSafeAvatarUrl('javascript:alert(1)', '/assets/default.png'), '/assets/default.png');
assert.equal(resolveSafeAvatarUrl('data:image/svg+xml,<svg/>', '/assets/default.png'), '/assets/default.png');
assert.equal(resolveSafeAvatarUrl('', '/assets/default.png'), '/assets/default.png');

console.log('dmStability7 tests passed');
