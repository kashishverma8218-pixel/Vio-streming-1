import assert from 'node:assert/strict';
import {
  DEFAULT_PER_CHAT_PRIVACY,
  DM_LOCAL_NOTE_MAX_LENGTH,
  DM_LOCAL_NOTE_TTL_MS,
  buildDmTimelineItems,
  canDeleteAllForEveryone,
  checkDisappearingExpiryCompatibility,
  classifyMicPermissionError,
  clearDmDraft,
  extractSharedLinksFromMessages,
  filterDmEmojis,
  formatCallCardMeta,
  formatDateSeparator,
  formatExactTimestamp,
  formatRecordingSeconds,
  formatSelectedMessagesForCopy,
  getDisappearingDurationMs,
  getDmChatTheme,
  getReadableTextColor,
  getShortDisplayName,
  isSingleEmojiMessage,
  isValidHexColor,
  loadAllDmDrafts,
  loadArchivedConversationIds,
  loadBlockedCallConversationIds,
  loadCallPrivacySetting,
  loadCustomChatThemeColor,
  loadDisappearingSetting,
  loadDmDraft,
  loadLocalDmNote,
  loadMessageEditHistory,
  loadPerChatPrivacy,
  loadPinnedConversationIds,
  loadPinnedMessageId,
  loadPinnedMessageIds,
  loadRecentStickers,
  matchesDmInboxFilter,
  mergeStringRecord,
  recordMessageEditHistory,
  recordRecentSticker,
  saveArchivedConversationIds,
  saveCallPrivacySetting,
  saveCustomChatThemeColor,
  saveDisappearingSetting,
  saveDmDraft,
  saveLocalDmNote,
  savePerChatPrivacy,
  savePinnedConversationIds,
  savePinnedMessageId,
  savePinnedMessageIds,
  shouldShowDateSeparator,
  sortConversationsWithPins,
  sortConversationsWithPinsAndMode,
  validateSafeGifUrl,
} from './dmUiHelpers';
import { DmMessage } from '../../types/messages';
import { CallSessionDocument } from '../../types/calls';

// In-memory localStorage shim for Node test runner
const memStore = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (k: string) => (memStore.has(k) ? memStore.get(k)! : null),
    setItem: (k: string, v: string) => { memStore.set(k, String(v)); },
    removeItem: (k: string) => { memStore.delete(k); },
    clear: () => { memStore.clear(); },
  },
});

const baseMsg = (overrides: Partial<DmMessage>): DmMessage => ({
  id: 'm1',
  conversationId: 'dm_a_b',
  senderId: 'a',
  recipientId: 'b',
  type: 'text',
  text: '',
  reactions: {},
  deletedFor: [],
  unsent: false,
  createdAt: 1_700_000_000_000,
  updatedAt: 1_700_000_000_000,
  ...overrides,
});

const baseCall = (overrides: Partial<CallSessionDocument>): CallSessionDocument => ({
  id: 'c1',
  conversationId: 'dm_a_b',
  participantIds: ['a', 'b'],
  callerId: 'a',
  calleeId: 'b',
  callerProfile: { uid: 'a', name: 'Alice', handle: '@alice', avatar: '' },
  calleeProfile: { uid: 'b', name: 'Bob', handle: '@bob', avatar: '' },
  mode: 'video',
  status: 'ended',
  offer: { type: 'offer', sdp: 'v=0' },
  answer: null,
  endReason: 'completed',
  createdAt: 1_700_000_000_000,
  updatedAt: 1_700_000_000_000,
  answeredAt: null,
  endedAt: null,
  expiresAt: 1_700_000_120_000,
  ...overrides,
});

// 1. Themes fallback & new themes
assert.equal(getDmChatTheme('unknown').id, 'vio_classic');
assert.equal(getDmChatTheme('electric_cyan').id, 'electric_cyan');
assert.equal(getDmChatTheme('sage_calm').id, 'sage_calm');
assert.equal(getDmChatTheme('rose_quartz').id, 'rose_quartz');
assert.ok(getDmChatTheme('sage_calm').threadBgClass.length > 0);

// 2. Date separators
const now = new Date(2026, 11, 27, 15, 0, 0).getTime();
const sameDayEarlier = new Date(2026, 11, 27, 9, 0, 0).getTime();
const yesterday = new Date(2026, 11, 26, 22, 0, 0).getTime();
const older = new Date(2025, 0, 5, 12, 0, 0).getTime();

assert.equal(shouldShowDateSeparator(null, sameDayEarlier), true);
assert.equal(shouldShowDateSeparator(sameDayEarlier, now), false);
assert.equal(shouldShowDateSeparator(yesterday, sameDayEarlier), true);
assert.equal(formatDateSeparator(sameDayEarlier, now), 'Today');
assert.equal(formatDateSeparator(yesterday, now), 'Yesterday');
assert.match(formatDateSeparator(older, now), /2025/);

// 3. Safe link extraction (must ignore javascript: and unsent messages)
const links = extractSharedLinksFromMessages([
  baseMsg({ id: '1', text: 'Check https://www.viostreaming.app/watch?v=1, cool!', createdAt: 200 }),
  baseMsg({ id: '2', text: 'javascript:alert(1) and http://example.org/docs.', createdAt: 300 }),
  baseMsg({ id: '3', text: 'https://unsent.example.com', unsent: true, createdAt: 400 }),
]);
assert.equal(links.length, 2);
assert.equal(links[0].host, 'example.org');
assert.equal(links[0].url, 'http://example.org/docs');
assert.equal(links[1].host, 'viostreaming.app');
assert.equal(links[1].url, 'https://www.viostreaming.app/watch?v=1');

// 4. Call card metadata
const missedIncoming = formatCallCardMeta(
  baseCall({ callerId: 'b', calleeId: 'a', status: 'missed', endReason: 'missed', mode: 'audio' }),
  'a'
);
assert.equal(missedIncoming.isMissed, true);
assert.equal(missedIncoming.canCallBack, true);
assert.equal(missedIncoming.title, 'Missed audio call');

const connectedVideo = formatCallCardMeta(
  baseCall({ callerId: 'a', calleeId: 'b', status: 'ended', answeredAt: 1000, endedAt: 95_000, mode: 'video' }),
  'a'
);
assert.equal(connectedVideo.isMissed, false);
assert.equal(connectedVideo.subtitle, '1m 34s');

// 5. Timeline merge
const timeline = buildDmTimelineItems(
  [baseMsg({ id: 'm1', createdAt: 100 }), baseMsg({ id: 'm2', createdAt: 300 })],
  [baseCall({ id: 'c1', createdAt: 200 })]
);
assert.deepEqual(
  timeline.map((i) => i.id),
  ['m_m1', 'c_c1', 'm_m2']
);

// 6. Recording timer & single emoji detection
assert.equal(formatRecordingSeconds(0), '00:00');
assert.equal(formatRecordingSeconds(75), '01:15');
assert.equal(isSingleEmojiMessage('❤️'), true);
assert.equal(isSingleEmojiMessage('🔥🔥'), true);
assert.equal(isSingleEmojiMessage('hello'), false);

// 7. Per-conversation drafts (save, load, whitespace clear, length cap)
memStore.clear();
saveDmDraft('u1', 'dm_1', 'Hey, call later?');
assert.equal(loadDmDraft('u1', 'dm_1'), 'Hey, call later?');
assert.equal(loadAllDmDrafts('u1').dm_1, 'Hey, call later?');
saveDmDraft('u1', 'dm_2', 'a'.repeat(2500));
assert.equal(loadDmDraft('u1', 'dm_2').length, 2000);
saveDmDraft('u1', 'dm_1', '   ');
assert.equal(loadDmDraft('u1', 'dm_1'), '');
clearDmDraft('u1', 'dm_2');
assert.deepEqual(loadAllDmDrafts('u1'), {});

// 8. Local personal note (sanitization, length cap, 24h expiry)
const baseTime = 1_750_000_000_000;
const savedNote = saveLocalDmNote('u1', '  Editing   new vlog\n' + 'x'.repeat(80), baseTime);
assert.ok(savedNote);
assert.equal(savedNote.text.length, DM_LOCAL_NOTE_MAX_LENGTH);
assert.ok(savedNote.text.startsWith('Editing new vlog'));
assert.equal(loadLocalDmNote('u1', baseTime + 1000)?.text, savedNote.text);
assert.equal(loadLocalDmNote('u1', baseTime + DM_LOCAL_NOTE_TTL_MS + 1), null);
saveLocalDmNote('u1', '   ', baseTime);
assert.equal(loadLocalDmNote('u1', baseTime), null);

// 9. Inbox filters (all / unread / unanswered)
const unreadFromPeer = { unreadCounts: { a: 2 }, lastMessageSenderId: 'b', lastMessageAt: 500 };
const readFromPeer = { unreadCounts: { a: 0 }, lastMessageSenderId: 'b', lastMessageAt: 500 };
const sentByMe = { unreadCounts: { a: 0 }, lastMessageSenderId: 'a', lastMessageAt: 500 };
assert.equal(matchesDmInboxFilter(unreadFromPeer, 'a', 'all'), true);
assert.equal(matchesDmInboxFilter(unreadFromPeer, 'a', 'unread'), true);
assert.equal(matchesDmInboxFilter(readFromPeer, 'a', 'unread'), false);
assert.equal(matchesDmInboxFilter(readFromPeer, 'a', 'unanswered'), true);
assert.equal(matchesDmInboxFilter(sentByMe, 'a', 'unanswered'), false);
assert.equal(matchesDmInboxFilter({ unreadCounts: {} }, 'a', 'unanswered'), false);

// 10. Short display name helper
assert.equal(getShortDisplayName('Rahul Sharma'), 'Rahul');
assert.equal(getShortDisplayName('Superlongusername', 10), 'Superlong…');
assert.equal(getShortDisplayName(''), 'User');

// 11. Pinned messages, string record merge & exact timestamps
memStore.clear();
assert.equal(loadPinnedMessageId('dm_1'), null);
savePinnedMessageId('dm_1', 'msg_99');
assert.equal(loadPinnedMessageId('dm_1'), 'msg_99');
savePinnedMessageId('dm_1', null);
assert.equal(loadPinnedMessageId('dm_1'), null);

assert.deepEqual(
  mergeStringRecord({ a: 'localA', b: 'localB' }, { b: 'remoteB', c: 'remoteC' }, false),
  { a: 'localA', b: 'localB', c: 'remoteC' }
);
assert.deepEqual(
  mergeStringRecord({ a: 'localA', b: 'localB' }, { b: 'remoteB', c: 'remoteC' }, true),
  { a: 'localA', b: 'remoteB', c: 'remoteC' }
);
assert.ok(formatExactTimestamp(baseTime).length > 5);

// 12. Light & Custom themes, hex validation, readable contrast
assert.equal(getDmChatTheme('light_minimal').name, 'Light');
assert.equal(getDmChatTheme('midnight_navy').name, 'Dark Navy');
assert.equal(getDmChatTheme('custom', '#713bff').accentHex, '#713BFF');
assert.equal(isValidHexColor('#155EEF'), true);
assert.equal(isValidHexColor('blue'), false);
assert.equal(getReadableTextColor('#080D1C'), '#FFFFFF');
assert.equal(getReadableTextColor('#FFFFFF'), '#080D1C');
memStore.clear();
saveCustomChatThemeColor('dm_c', '#00cfe8');
assert.equal(loadCustomChatThemeColor('dm_c'), '#00CFE8');
saveCustomChatThemeColor('dm_c', 'not-a-color');
assert.equal(loadCustomChatThemeColor('dm_c'), '#00CFE8');

// 13. Disappearing 24h / 7d / 30d settings
saveDisappearingSetting('dm_d', '30d');
assert.equal(loadDisappearingSetting('dm_d'), '30d');
assert.equal(getDisappearingDurationMs('off'), null);
assert.equal(getDisappearingDurationMs('24h'), 86_400_000);
assert.equal(getDisappearingDurationMs('7d'), 7 * 86_400_000);
assert.equal(getDisappearingDurationMs('30d'), 30 * 86_400_000);

// 14. Multi-pin persistence
memStore.clear();
savePinnedMessageIds('dm_p', ['m1', 'm2', 'm1', 'm3']);
assert.deepEqual(loadPinnedMessageIds('dm_p'), ['m1', 'm2', 'm3']);
assert.equal(loadPinnedMessageId('dm_p'), 'm1');
savePinnedMessageIds('dm_p', []);
assert.deepEqual(loadPinnedMessageIds('dm_p'), []);

// 15. Microphone permission & recorder error classification
const unsupportedMic = classifyMicPermissionError({ name: 'UnsupportedBrowserError' });
assert.equal(unsupportedMic.kind, 'unsupported');
assert.equal(unsupportedMic.canRetry, false);

const insecureMic = classifyMicPermissionError({ name: 'SecurityError' });
assert.equal(insecureMic.kind, 'insecure');
assert.equal(insecureMic.canRetry, false);

const dismissedByMsg = classifyMicPermissionError(
  { name: 'NotAllowedError', message: 'Permission dismissed' },
  { permissionState: 'prompt', attemptCount: 1 }
);
assert.equal(dismissedByMsg.kind, 'dismissed');
assert.equal(dismissedByMsg.canRetry, true);
assert.equal(dismissedByMsg.showSettingsHint, false);

const dismissedByState = classifyMicPermissionError(
  { name: 'NotAllowedError', message: 'User aborted' },
  { permissionState: 'prompt', attemptCount: 1 }
);
assert.equal(dismissedByState.kind, 'dismissed');
assert.equal(dismissedByState.canRetry, true);

const deniedMic = classifyMicPermissionError(
  { name: 'NotAllowedError', message: 'Permission denied' },
  { permissionState: 'denied', attemptCount: 1 }
);
assert.equal(deniedMic.kind, 'denied');
assert.equal(deniedMic.showSettingsHint, true);
assert.equal(deniedMic.canRetry, true);

const deniedLoopGuard = classifyMicPermissionError(
  { name: 'NotAllowedError', message: 'Permission denied' },
  { permissionState: 'denied', attemptCount: 3 }
);
assert.equal(deniedLoopGuard.kind, 'denied');
assert.equal(deniedLoopGuard.canRetry, false);

assert.equal(classifyMicPermissionError({ name: 'NotFoundError' }).kind, 'unavailable');
assert.equal(classifyMicPermissionError({ name: 'NotReadableError' }).kind, 'busy');
assert.equal(classifyMicPermissionError({ name: 'TrackStartError' }).kind, 'busy');
assert.equal(classifyMicPermissionError({ name: 'EmptyAudioError' }).kind, 'empty');

// 16. DM Upgrade 2.0: pinned & archived conversations (dedupe, cap, sort)
memStore.clear();
savePinnedConversationIds('u1', ['c1', 'c2', 'c1', 'c3', 'c4', 'c5', 'c6']);
assert.deepEqual(loadPinnedConversationIds('u1'), ['c1', 'c2', 'c3', 'c4', 'c5']);
assert.deepEqual(loadPinnedConversationIds('u2'), []);

saveArchivedConversationIds('u1', ['a1', 'a2', 'a1']);
assert.deepEqual(loadArchivedConversationIds('u1'), ['a1', 'a2']);
saveArchivedConversationIds('u1', []);
assert.deepEqual(loadArchivedConversationIds('u1'), []);

const sortedConvs = sortConversationsWithPins(
  [
    { id: 'c_new', lastMessageAt: 900 },
    { id: 'c_pin_old', lastMessageAt: 100 },
    { id: 'c_mid', lastMessageAt: 500 },
    { id: 'c_pin_new', lastMessageAt: 400 },
  ],
  ['c_pin_old', 'c_pin_new']
);
assert.deepEqual(
  sortedConvs.map((c) => c.id),
  ['c_pin_new', 'c_pin_old', 'c_new', 'c_mid']
);

// 17. DM Upgrade 2.0: recent stickers (MRU order, dedupe, max 8)
memStore.clear();
for (const s of ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8', 's9']) {
  recordRecentSticker('u1', s);
}
recordRecentSticker('u1', 's5');
const recents = loadRecentStickers('u1');
assert.equal(recents.length, 8);
assert.equal(recents[0], 's5');
assert.equal(recents[1], 's9');
assert.equal(recents.includes('s1'), false);

// 18. DM Upgrade 2.0: emoji search catalog
assert.ok(filterDmEmojis('').length >= 20);
assert.ok(filterDmEmojis('fire').some((e) => e.emoji === '🔥'));
assert.ok(filterDmEmojis('love').some((e) => e.emoji === '❤️'));
assert.equal(filterDmEmojis('zzzz_no_match').length, 0);

// 19. DM Upgrade 2.0: safe GIF URL validation
assert.equal(validateSafeGifUrl('https://media.giphy.com/media/abc/giphy.gif').ok, true);
assert.equal(validateSafeGifUrl('https://example.com/reaction.gif').ok, true);
assert.equal(validateSafeGifUrl('http://example.com/reaction.gif').ok, false);
assert.equal(validateSafeGifUrl('javascript:alert(1)').ok, false);
assert.equal(validateSafeGifUrl('data:image/gif;base64,R0lGODlh').ok, false);
assert.equal(validateSafeGifUrl('https://example.com/not-a-gif.png').ok, false);
assert.equal(validateSafeGifUrl('https://example.com/has space.gif').ok, false);

// 20. DM Upgrade 2.0: bulk delete-for-everyone guard & copy formatter
assert.equal(
  canDeleteAllForEveryone([baseMsg({ id: '1', senderId: 'a' }), baseMsg({ id: '2', senderId: 'a' })], 'a'),
  true
);
assert.equal(
  canDeleteAllForEveryone([baseMsg({ id: '1', senderId: 'a' }), baseMsg({ id: '2', senderId: 'b' })], 'a'),
  false
);
assert.equal(
  canDeleteAllForEveryone([baseMsg({ id: '1', senderId: 'a', unsent: true })], 'a'),
  false
);
assert.equal(
  canDeleteAllForEveryone([baseMsg({ id: '1', senderId: 'a', localStatus: 'sending' })], 'a'),
  false
);
assert.equal(canDeleteAllForEveryone([], 'a'), false);

const copied = formatSelectedMessagesForCopy(
  [
    baseMsg({ id: '2', senderId: 'b', text: 'Hey there', createdAt: 200 }),
    baseMsg({ id: '1', senderId: 'a', type: 'audio', text: '', createdAt: 100 }),
    baseMsg({ id: '3', senderId: 'a', text: 'hidden', unsent: true, createdAt: 300 }),
  ],
  'a',
  'Bob'
);
assert.equal(copied, 'You: [Voice message]\nBob: Hey there');

// 21. DM Upgrade 3.0: inbox sorting modes (recent / unread / name) with pins first
const sortItems: Array<{
  id: string;
  lastMessageAt: number;
  unreadCounts: Record<string, number>;
  participantIds: string[];
  participantProfiles: Record<string, { name?: string }>;
}> = [
  {
    id: 'c_z',
    lastMessageAt: 900,
    unreadCounts: { me: 0 },
    participantIds: ['me', 'z'],
    participantProfiles: { z: { name: 'Zara' } },
  },
  {
    id: 'c_a',
    lastMessageAt: 300,
    unreadCounts: { me: 2 },
    participantIds: ['me', 'a'],
    participantProfiles: { a: { name: 'Aman' } },
  },
  {
    id: 'c_pin',
    lastMessageAt: 100,
    unreadCounts: { me: 0 },
    participantIds: ['me', 'p'],
    participantProfiles: { p: { name: 'Priya' } },
  },
];
assert.deepEqual(
  sortConversationsWithPinsAndMode(sortItems, ['c_pin'], 'recent', 'me').map((c) => c.id),
  ['c_pin', 'c_z', 'c_a']
);
assert.deepEqual(
  sortConversationsWithPinsAndMode(sortItems, ['c_pin'], 'unread', 'me').map((c) => c.id),
  ['c_pin', 'c_a', 'c_z']
);
assert.deepEqual(
  sortConversationsWithPinsAndMode(sortItems, ['c_pin'], 'name', 'me').map((c) => c.id),
  ['c_pin', 'c_a', 'c_z']
);

// 22. DM Upgrade 3.0: per-chat privacy & global call privacy
memStore.clear();
assert.deepEqual(loadPerChatPrivacy('u1', 'dm_1'), DEFAULT_PER_CHAT_PRIVACY);
savePerChatPrivacy('u1', 'dm_1', {
  hideReadReceipts: true,
  hideTyping: true,
  allowCalls: false,
});
assert.deepEqual(loadPerChatPrivacy('u1', 'dm_1'), {
  hideReadReceipts: true,
  hideTyping: true,
  allowCalls: false,
});
// Verify reverting to default removes override
savePerChatPrivacy('u1', 'dm_1', DEFAULT_PER_CHAT_PRIVACY);
assert.deepEqual(loadPerChatPrivacy('u1', 'dm_1'), DEFAULT_PER_CHAT_PRIVACY);
assert.equal(loadCallPrivacySetting('u1'), 'everyone');
saveCallPrivacySetting('u1', 'following');
assert.equal(loadCallPrivacySetting('u1'), 'following');
saveCallPrivacySetting('u1', 'none');
assert.equal(loadCallPrivacySetting('u1'), 'none');

// 23. DM Upgrade 3.0: device-local message edit history (bounded to 10)
memStore.clear();
for (let i = 1; i <= 12; i += 1) {
  recordMessageEditHistory('u1', 'dm_1', 'm1', `v${i}`, 1000 + i);
}
const hist = loadMessageEditHistory('u1', 'dm_1', 'm1');
assert.equal(hist.length, 10);
assert.equal(hist[0].text, 'v3');
assert.equal(hist[9].text, 'v12');
assert.equal(recordMessageEditHistory('u1', 'dm_1', 'm2', '   ', 2000).length, 0);

// 24. DM Upgrade 3.0: disappearing-message expiry rule compatibility
assert.equal(checkDisappearingExpiryCompatibility('off').serverCompatible, true);
assert.equal(checkDisappearingExpiryCompatibility('24h').serverCompatible, true);
assert.equal(checkDisappearingExpiryCompatibility('7d').serverCompatible, true);
assert.equal(checkDisappearingExpiryCompatibility('30d').serverCompatible, false);

// 25. loadBlockedCallConversationIds returns empty safely when storage.key isn't shimmed
assert.ok(loadBlockedCallConversationIds('u1') instanceof Set);

console.log('dmUiHelpers.test.ts: ALL PASSED');
