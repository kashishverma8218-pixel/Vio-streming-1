import assert from 'node:assert/strict';
import {
  canUserSendMessageRequest,
  classifyDmStorageError,
  classifyDmStorageErrorDetail,
  computeTotalUnreadDmCount,
  createDefaultPresence,
  deriveMessageDeliveryState,
  DmRateLimiter,
  DmStorageUploadError,
  formatExpiryCountdown,
  formatMessagePreview,
  formatPresenceLabel,
  getDirectConversationId,
  getDmBlockDocId,
  getDocumentTypeLabel,
  getMessageExpiresAtMs,
  groupMessageReactions,
  isMessageExpired,
  isOtherUserTyping,
  isSafeMediaUrl,
  isValidDmId,
  sanitizeDmText,
  validateDmAudioFile,
  validateDmDocumentFile,
  validateDmMediaFile,
  formatFileSize,
} from './dmHelpers';
import { DmConversation, DmMessage, DmPresenceSettings } from '../types/messages';
import {
  DM_MAX_AUDIO_BYTES,
  DM_MAX_DOCUMENT_BYTES,
  DM_MAX_IMAGE_BYTES,
  DM_MAX_TEXT_LENGTH,
  DM_MAX_VIDEO_BYTES,
  DM_ONLINE_WINDOW_MS,
  DM_TYPING_ACTIVE_WINDOW_MS,
} from '../types/messages';

function makeConversation(overrides: Partial<DmConversation> = {}): DmConversation {
  const now = 1_700_000_000_000;
  return {
    id: getDirectConversationId('userA', 'userB'),
    participantIds: ['userA', 'userB'],
    participantProfiles: {
      userA: { uid: 'userA', name: 'Alice', handle: '@alice', avatar: '' },
      userB: { uid: 'userB', name: 'Bob', handle: '@bob', avatar: '' },
    },
    status: 'active',
    initiatorId: 'userA',
    requestAcceptedBy: ['userA', 'userB'],
    lastMessageText: 'Hello',
    lastMessageType: 'text',
    lastMessageAt: now,
    unreadCounts: { userA: 0, userB: 1 },
    lastReadAt: { userA: now, userB: 0 },
    lastDeliveredAt: { userA: now, userB: 0 },
    typing: {},
    mutedBy: [],
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function makeMessage(overrides: Partial<DmMessage> = {}): DmMessage {
  const now = 1_700_000_000_000;
  return {
    id: 'msg_1',
    conversationId: getDirectConversationId('userA', 'userB'),
    senderId: 'userA',
    recipientId: 'userB',
    type: 'text',
    text: 'Hey!',
    reactions: {},
    deletedFor: [],
    unsent: false,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

// 1. Deterministic conversation & block IDs
assert.equal(
  getDirectConversationId('uid_b', 'uid_a'),
  getDirectConversationId('uid_a', 'uid_b'),
  'Conversation ID must be order-independent'
);
assert.equal(getDirectConversationId('userA', 'userB'), 'dm_userA_userB');
assert.throws(() => getDirectConversationId('userA', 'userA'), /yourself/i);
assert.throws(() => getDirectConversationId('userA', '   '), /required/i);
assert.equal(getDmBlockDocId('blocker1', 'blocked2'), 'blocker1__blocked2');
assert.equal(isValidDmId('dm_userA_userB'), true);
assert.equal(isValidDmId('bad/id'), false);
assert.equal(isValidDmId(''), false);

// 2. Media validation
assert.deepEqual(
  validateDmMediaFile({ name: 'photo.jpg', type: 'image/jpeg', size: 1024 }),
  { ok: true, kind: 'image', contentType: 'image/jpeg' }
);
assert.deepEqual(
  validateDmMediaFile({ name: 'clip.mp4', type: '', size: 2048 }),
  { ok: true, kind: 'video', contentType: 'video/mp4' }
);
assert.equal(
  validateDmMediaFile({ name: 'script.exe', type: 'application/octet-stream', size: 512 }).ok,
  false
);
assert.equal(
  validateDmMediaFile({ name: 'empty.png', type: 'image/png', size: 0 }).ok,
  false
);
assert.equal(
  validateDmMediaFile({ name: 'huge.png', type: 'image/png', size: DM_MAX_IMAGE_BYTES + 1 }).ok,
  false
);
assert.equal(
  validateDmMediaFile({ name: 'huge.mp4', type: 'video/mp4', size: DM_MAX_VIDEO_BYTES + 1 }).ok,
  false
);

// 3. Rate limiter (min interval + sliding window + reset)
const limiter = new DmRateLimiter(3, 10_000, 350);
assert.equal(limiter.check(1000).allowed, true);
assert.equal(limiter.check(1100).allowed, false, 'Should block burst below min interval');
assert.equal(limiter.check(1500).allowed, true);
assert.equal(limiter.check(2000).allowed, true);
assert.equal(limiter.check(2500).allowed, false, 'Should block above window cap');
assert.equal(limiter.check(11_100).allowed, true, 'Should allow once window expires');
limiter.reset();
assert.equal(limiter.check(11_200).allowed, true, 'Should allow immediately after reset');

// 4. Delivery states
const baseConv = makeConversation();
const baseMsg = makeMessage({ createdAt: 5000 });
assert.equal(deriveMessageDeliveryState(makeMessage({ localStatus: 'sending' }), baseConv, 'userA'), 'sending');
assert.equal(deriveMessageDeliveryState(makeMessage({ localStatus: 'failed' }), baseConv, 'userA'), 'failed');
assert.equal(deriveMessageDeliveryState(baseMsg, makeConversation({ lastDeliveredAt: { userA: 5000, userB: 4000 }, lastReadAt: { userA: 5000, userB: 0 } }), 'userA'), 'sent');
assert.equal(deriveMessageDeliveryState(baseMsg, makeConversation({ lastDeliveredAt: { userA: 5000, userB: 5000 }, lastReadAt: { userA: 5000, userB: 4000 } }), 'userA'), 'delivered');
assert.equal(deriveMessageDeliveryState(baseMsg, makeConversation({ lastDeliveredAt: { userA: 5000, userB: 5000 }, lastReadAt: { userA: 5000, userB: 5001 } }), 'userA'), 'seen');

// 5. Typing indicator
assert.equal(isOtherUserTyping(makeConversation({ typing: { userB: 10_000 } }), 'userA', 10_000 + DM_TYPING_ACTIVE_WINDOW_MS - 100), true);
assert.equal(isOtherUserTyping(makeConversation({ typing: { userB: 10_000 } }), 'userA', 10_000 + DM_TYPING_ACTIVE_WINDOW_MS + 100), false);
assert.equal(isOtherUserTyping(makeConversation({ typing: { userA: 10_000 } }), 'userA', 10_100), false);

// 6. Presence formatting & privacy toggle
const now = 1_700_000_000_000;
const presenceBase: DmPresenceSettings = {
  uid: 'userB',
  online: true,
  lastSeen: now - 10_000,
  showActivityStatus: true,
  showReadReceipts: true,
  allowMessageRequests: 'everyone',
  dmNotificationsEnabled: true,
  updatedAt: now,
};
assert.deepEqual(formatPresenceLabel(presenceBase, now), { online: true, text: 'Active now' });
assert.deepEqual(formatPresenceLabel({ ...presenceBase, showActivityStatus: false }, now), { online: false, text: '' });
assert.deepEqual(
  formatPresenceLabel({ ...presenceBase, online: false, lastSeen: now - 5 * 60_000 }, now),
  { online: false, text: 'Active 5m ago' }
);
assert.deepEqual(
  formatPresenceLabel({ ...presenceBase, online: true, lastSeen: now - DM_ONLINE_WINDOW_MS - 1000 }, now),
  { online: false, text: 'Active 2m ago' }
);

// 7. Preview & sanitization
assert.equal(formatMessagePreview('unsent', 'secret'), 'Message unsent');
assert.equal(formatMessagePreview('image', ''), '📷 Photo');
assert.equal(formatMessagePreview('video', ''), '🎬 Video');
assert.equal(formatMessagePreview('video_share', 'My VIO Video'), '▶️ My VIO Video');
assert.equal(formatMessagePreview('reel_share', 'Cool Reel'), '✨ Cool Reel');
assert.equal(sanitizeDmText('  hello\u0000world  '), 'helloworld');
assert.equal(sanitizeDmText('a'.repeat(DM_MAX_TEXT_LENGTH + 50)).length, DM_MAX_TEXT_LENGTH);

// 8. Total unread count excluding muted & blocked conversations
const convs: DmConversation[] = [
  makeConversation({ id: 'dm_userA_userB', participantIds: ['userA', 'userB'], unreadCounts: { userA: 3, userB: 0 }, mutedBy: [] }),
  makeConversation({ id: 'dm_userA_userC', participantIds: ['userA', 'userC'], unreadCounts: { userA: 5, userB: 0 }, mutedBy: ['userA'] }),
  makeConversation({ id: 'dm_userA_userD', participantIds: ['userA', 'userD'], unreadCounts: { userA: 7, userB: 0 }, mutedBy: [] }),
  makeConversation({ id: 'dm_userA_userE', participantIds: ['userA', 'userE'], unreadCounts: { userA: 2, userB: 0 }, mutedBy: [] }),
];
assert.equal(computeTotalUnreadDmCount(convs, 'userA', new Set(['userD'])), 5);

// 9. Independent online & last active privacy toggles
assert.deepEqual(
  formatPresenceLabel({ ...presenceBase, online: true, showOnlineStatus: false, showLastActive: true }, now),
  { online: false, text: '' },
  'Hiding online status should hide Active now even when last active is enabled'
);
assert.deepEqual(
  formatPresenceLabel({ ...presenceBase, online: false, lastSeen: now - 5 * 60_000, showOnlineStatus: true, showLastActive: false }, now),
  { online: false, text: '' },
  'Hiding last active should hide Active Xm ago when offline'
);
assert.deepEqual(
  formatPresenceLabel({ ...presenceBase, online: true, showOnlineStatus: true, showLastActive: false }, now),
  { online: true, text: 'Active now' },
  'Online status should still show when only last active is hidden'
);
assert.deepEqual(
  formatPresenceLabel({ ...presenceBase, online: false, lastSeen: now - 5 * 60_000, showOnlineStatus: false, showLastActive: true }, now),
  { online: false, text: 'Active 5m ago' },
  'Last active should still show offline timestamp when only online status is hidden'
);

// 10. Message request privacy & unknown-user request blocking
assert.deepEqual(canUserSendMessageRequest(null, false, 'Alex'), { allowed: true });
assert.deepEqual(canUserSendMessageRequest({ ...presenceBase, allowMessageRequests: 'everyone', allowUnknownRequests: true }, false, 'Alex'), { allowed: true });
assert.equal(canUserSendMessageRequest({ ...presenceBase, allowMessageRequests: 'none' }, true, 'Alex').allowed, false);
assert.equal(canUserSendMessageRequest({ ...presenceBase, allowMessageRequests: 'following' }, false, 'Alex').allowed, false);
assert.deepEqual(canUserSendMessageRequest({ ...presenceBase, allowMessageRequests: 'following' }, true, 'Alex'), { allowed: true });
assert.equal(canUserSendMessageRequest({ ...presenceBase, allowMessageRequests: 'everyone', allowUnknownRequests: false }, false, 'Alex').allowed, false);
assert.deepEqual(canUserSendMessageRequest({ ...presenceBase, allowMessageRequests: 'everyone', allowUnknownRequests: false }, true, 'Alex'), { allowed: true });

// 11. Default privacy object & preview length cap under Firestore 200-char limit
const defaults = createDefaultPresence('userX');
assert.equal(defaults.showOnlineStatus, true);
assert.equal(defaults.showLastActive, true);
assert.equal(defaults.showTypingIndicators, true);
assert.equal(defaults.showReadReceipts, true);
assert.equal(defaults.allowMessageRequests, 'everyone');
assert.equal(defaults.allowUnknownRequests, true);
assert.equal(defaults.allowGroupInvites, 'everyone');
assert.equal('restrictedUserIds' in defaults, false, 'Restricted list must not live in public-to-signed-in presence doc');
assert.ok(formatMessagePreview('image', 'x'.repeat(500)).length <= 140, 'Preview must stay well below Firestore 200-char limit');
assert.ok(formatMessagePreview('video_share', 'y'.repeat(500)).length <= 140, 'Share preview must stay well below Firestore 200-char limit');

// 12. Audio & Document validation, file size formatting, and previews
assert.deepEqual(
  validateDmAudioFile({ name: 'voice.webm', type: 'audio/webm', size: 120_000 }),
  { ok: true, kind: 'audio', contentType: 'audio/webm' }
);
assert.equal(
  validateDmAudioFile({ name: 'huge.webm', type: 'audio/webm', size: DM_MAX_AUDIO_BYTES + 1 }).ok,
  false
);
assert.equal(
  validateDmAudioFile({ name: 'empty.mp3', type: 'audio/mpeg', size: 0 }).ok,
  false
);
assert.deepEqual(
  validateDmDocumentFile({ name: 'notes.pdf', type: 'application/pdf', size: 50_000 }),
  { ok: true, kind: 'document', contentType: 'application/pdf' }
);
assert.deepEqual(
  validateDmDocumentFile({ name: 'sheet.csv', type: '', size: 4_096 }),
  { ok: true, kind: 'document', contentType: 'text/csv' }
);
assert.equal(
  validateDmDocumentFile({ name: 'virus.exe', type: 'application/octet-stream', size: 1000 }).ok,
  false
);
assert.equal(
  validateDmDocumentFile({ name: 'page.html', type: 'text/html', size: 1000 }).ok,
  false
);
assert.equal(
  validateDmDocumentFile({ name: 'vector.svg', type: 'image/svg+xml', size: 1000 }).ok,
  false
);
assert.equal(
  validateDmDocumentFile({ name: 'script.js', type: 'application/javascript', size: 1000 }).ok,
  false
);
assert.equal(
  validateDmDocumentFile({ name: 'big.pdf', type: 'application/pdf', size: DM_MAX_DOCUMENT_BYTES + 1 }).ok,
  false
);
assert.equal(formatFileSize(512), '512 B');
assert.equal(formatFileSize(2048), '2.0 KB');
assert.equal(formatFileSize(2 * 1024 * 1024), '2.0 MB');
assert.equal(formatMessagePreview('audio', ''), '🎤 Voice message');
assert.equal(formatMessagePreview('document', 'report.pdf'), '📎 report.pdf');

// 13. Grouped reactions with counts & current user flag
const grouped = groupMessageReactions(
  { userA: '❤️', userB: '❤️', userC: '🔥', userD: '' },
  'userA'
);
assert.deepEqual(grouped, [
  { emoji: '❤️', count: 2, reactedByMe: true, userIds: ['userA', 'userB'] },
  { emoji: '🔥', count: 1, reactedByMe: false, userIds: ['userC'] },
]);
assert.deepEqual(groupMessageReactions(undefined, 'userA'), []);

// 14. Disappearing message expiry parsing & countdown
const expNow = 1_700_000_000_000;
assert.equal(getMessageExpiresAtMs({ expiresAt: undefined }), null);
assert.equal(getMessageExpiresAtMs({ expiresAt: expNow + 5000 }), expNow + 5000);
assert.equal(
  getMessageExpiresAtMs({ expiresAt: { toMillis: () => expNow + 10_000 } }),
  expNow + 10_000
);
assert.equal(isMessageExpired({ expiresAt: expNow - 1 }, expNow), true);
assert.equal(isMessageExpired({ expiresAt: expNow + 60_000 }, expNow), false);
assert.equal(formatExpiryCountdown(expNow - 10, expNow), 'Expired');
assert.equal(formatExpiryCountdown(expNow + 30 * 60_000, expNow), '30m left');
assert.equal(formatExpiryCountdown(expNow + 5 * 3_600_000, expNow), '5h left');
assert.equal(formatExpiryCountdown(expNow + 4 * 86_400_000, expNow), '4d left');

// 15. Safe media URLs, document type labels & Spark Storage error classification
assert.equal(isSafeMediaUrl('https://firebasestorage.googleapis.com/v0/b/x/o/y.png'), true);
assert.equal(isSafeMediaUrl('http://insecure.example.com/a.png'), false);
assert.equal(isSafeMediaUrl('javascript:alert(1)'), false);
assert.equal(isSafeMediaUrl('data:text/html,<script>alert(1)</script>'), false);
assert.equal(isSafeMediaUrl('blob:https://app.local/123', false), false);
assert.equal(isSafeMediaUrl('blob:https://app.local/123', true), true);

assert.equal(getDocumentTypeLabel('application/pdf', 'a.pdf'), 'PDF');
assert.equal(
  getDocumentTypeLabel('application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'doc.docx'),
  'DOCX'
);
assert.equal(getDocumentTypeLabel('', 'notes.csv'), 'CSV');
assert.equal(getDocumentTypeLabel('', 'noext'), 'FILE');

assert.match(
  classifyDmStorageError({ code: 'storage/bucket-not-found' }, 'audio'),
  /spark free plan|not provisioned/i
);
assert.match(
  classifyDmStorageError({ code: 'storage/unauthorized' }, 'document'),
  /permissions/i
);
assert.match(
  classifyDmStorageError({ code: 'storage/quota-exceeded' }, 'media'),
  /quota/i
);
assert.match(
  classifyDmStorageError(new Error('network offline'), 'audio'),
  /internet connection/i
);

// 16. Structured storage error classification & retryable gating
const bucketErr = classifyDmStorageErrorDetail({ code: 'storage/bucket-not-found' }, 'media');
assert.equal(bucketErr.category, 'bucket_unavailable');
assert.equal(bucketErr.retryable, false);

const unknownStorageErr = classifyDmStorageErrorDetail(
  { code: 'storage/unknown', message: 'Firebase Storage: An unknown error occurred.' },
  'media'
);
assert.equal(unknownStorageErr.category, 'bucket_unavailable');
assert.equal(unknownStorageErr.retryable, false);

const corsErr = classifyDmStorageErrorDetail(new Error('CORS policy blocked upload'), 'document');
assert.equal(corsErr.category, 'bucket_unavailable');
assert.equal(corsErr.retryable, false);

const authErr = classifyDmStorageErrorDetail({ code: 'storage/unauthorized' }, 'document');
assert.equal(authErr.category, 'permission_denied');
assert.equal(authErr.retryable, false);

const quotaErr = classifyDmStorageErrorDetail({ code: 'storage/quota-exceeded' }, 'media');
assert.equal(quotaErr.category, 'quota_exceeded');
assert.equal(quotaErr.retryable, false);

const cancelErr = classifyDmStorageErrorDetail({ code: 'storage/canceled' }, 'media');
assert.equal(cancelErr.category, 'cancelled');
assert.equal(cancelErr.retryable, false);

const netErr = classifyDmStorageErrorDetail({ code: 'storage/retry-limit-exceeded' }, 'media');
assert.equal(netErr.category, 'network');
assert.equal(netErr.retryable, true);

const offlineRetryErr = classifyDmStorageErrorDetail(
  { code: 'storage/retry-limit-exceeded' },
  'media',
  { isOnline: false }
);
assert.equal(offlineRetryErr.category, 'network');
assert.equal(offlineRetryErr.retryable, true);

const onlineRetryErr = classifyDmStorageErrorDetail(
  { code: 'storage/retry-limit-exceeded' },
  'media',
  { isOnline: true }
);
assert.equal(onlineRetryErr.category, 'bucket_unavailable');
assert.equal(onlineRetryErr.retryable, false);

const wrappedRetry = new DmStorageUploadError(netErr);
assert.equal(
  classifyDmStorageErrorDetail(wrappedRetry, 'media', { isOnline: true }).category,
  'bucket_unavailable'
);
assert.equal(
  classifyDmStorageErrorDetail(wrappedRetry, 'media', { isOnline: true }).retryable,
  false
);

const wrapped = new DmStorageUploadError(bucketErr);
assert.deepEqual(classifyDmStorageErrorDetail(wrapped, 'media'), bucketErr);

console.log('All dmService unit tests passed.');
