import assert from 'node:assert/strict';
import {
  inspectFileMagicBytes,
  validateDmFileContentSignature,
  resolveLiveParticipantProfile,
  extractSafeLinksFromText,
} from './dmHelpers';
import {
  FCM_ROLLOUT_STATUS,
  buildCallNotificationPayload,
  buildDmNotificationPayload,
} from './dmNotifications';
import { DmConversation } from '../types/messages';

const enc = (s: string) => new TextEncoder().encode(s);

// 1. Magic-byte detection — valid formats
assert.equal(inspectFileMagicBytes(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10])), 'jpeg');
assert.equal(
  inspectFileMagicBytes(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00])),
  'png'
);
assert.equal(inspectFileMagicBytes(enc('GIF89a\x01\x00')), 'gif');
assert.equal(inspectFileMagicBytes(enc('RIFF\x24\x00\x00\x00WEBP')), 'webp');
assert.equal(inspectFileMagicBytes(enc('RIFF\x24\x00\x00\x00WAVE')), 'wav');
assert.equal(inspectFileMagicBytes(enc('OggS\x00\x02\x00\x00')), 'ogg');
assert.equal(inspectFileMagicBytes(enc('%PDF-1.7\n')), 'pdf');
assert.equal(inspectFileMagicBytes(new Uint8Array([0x00, 0x00, 0x00, 0x20, 0x66, 0x74, 0x79, 0x70])), 'mp4_mov');
assert.equal(inspectFileMagicBytes(new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x01])), 'webm_mkv');
assert.equal(inspectFileMagicBytes(enc('ID3\x03\x00\x00')), 'mp3');

// 2. Magic-byte spoofing rejection (executables, ELF, shell, HTML, SVG, PHP)
const mzExe = new Uint8Array([0x4d, 0x5a, 0x90, 0x00]);
const elfBin = new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 0x02]);
const htmlBytes = enc('<!DOCTYPE html><html><script>alert(1)</script></html>');
const svgBytes = enc('  <svg xmlns="http://www.w3.org/2000/svg"><script>x()</script></svg>');
const phpBytes = enc('<?php system($_GET["c"]); ?>');
const shebangBytes = enc('#!/bin/sh\nrm -rf /');

assert.equal(validateDmFileContentSignature(mzExe, 'image/jpeg').ok, false);
assert.equal(validateDmFileContentSignature(elfBin, 'application/pdf').ok, false);
assert.equal(validateDmFileContentSignature(htmlBytes, 'image/png').ok, false);
assert.equal(validateDmFileContentSignature(svgBytes, 'image/png').ok, false);
assert.equal(validateDmFileContentSignature(phpBytes, 'text/plain').ok, false);
assert.equal(validateDmFileContentSignature(shebangBytes, 'text/plain').ok, false);

// Declared MIME mismatch (PDF bytes uploaded as JPEG)
assert.equal(validateDmFileContentSignature(enc('%PDF-1.7'), 'image/jpeg').ok, false);
assert.equal(validateDmFileContentSignature(enc('%PDF-1.7'), 'application/pdf').ok, true);
assert.equal(validateDmFileContentSignature(enc('hello,world\n1,2'), 'text/csv').ok, true);

// 3. Notification privacy & honest FCM rollout status
assert.equal(FCM_ROLLOUT_STATUS.payloadPrivacyReady, true);
assert.equal(FCM_ROLLOUT_STATUS.configured, false);
assert.equal(FCM_ROLLOUT_STATUS.backgroundDeliveryActive, false);

const secretMsg = 'Meet me at gate 4B code 9921';
assert.equal(
  buildDmNotificationPayload({
    recipientPresence: { dmNotificationsEnabled: false },
    isConversationMuted: false,
    isSenderBlocked: false,
    hideMessagePreview: false,
    senderName: 'Alice',
    conversationId: 'dm_a_b',
    messageType: 'text',
    messageText: secretMsg,
  }),
  null,
  'must suppress push when notifications disabled'
);
assert.equal(
  buildDmNotificationPayload({
    recipientPresence: { dmNotificationsEnabled: true },
    isConversationMuted: true,
    isSenderBlocked: false,
    hideMessagePreview: false,
    senderName: 'Alice',
    conversationId: 'dm_a_b',
    messageType: 'text',
    messageText: secretMsg,
  }),
  null,
  'must suppress push for muted conversations'
);
assert.equal(
  buildDmNotificationPayload({
    recipientPresence: { dmNotificationsEnabled: true },
    isConversationMuted: false,
    isSenderBlocked: true,
    hideMessagePreview: false,
    senderName: 'Alice',
    conversationId: 'dm_a_b',
    messageType: 'text',
    messageText: secretMsg,
  }),
  null,
  'must suppress push for blocked senders'
);

const hiddenPreview = buildDmNotificationPayload({
  recipientPresence: { dmNotificationsEnabled: true },
  isConversationMuted: false,
  isSenderBlocked: false,
  hideMessagePreview: true,
  senderName: 'Alice',
  conversationId: 'dm_a_b',
  messageType: 'text',
  messageText: secretMsg,
});
assert.ok(hiddenPreview);
assert.equal(hiddenPreview.body, 'New message');
assert.equal(hiddenPreview.data.previewHidden, 'true');
assert.ok(!hiddenPreview.body.includes('9921'));

const encryptedPreview = buildDmNotificationPayload({
  recipientPresence: { dmNotificationsEnabled: true },
  isConversationMuted: false,
  isSenderBlocked: false,
  hideMessagePreview: false,
  senderName: 'Alice',
  conversationId: 'dm_a_b',
  messageType: 'text',
  messageText: secretMsg,
  isEncrypted: true,
});
assert.equal(encryptedPreview?.body, 'New message');
assert.equal(encryptedPreview?.data.previewHidden, 'true');

const visiblePreview = buildDmNotificationPayload({
  recipientPresence: { dmNotificationsEnabled: true },
  isConversationMuted: false,
  isSenderBlocked: false,
  hideMessagePreview: false,
  senderName: 'Alice',
  conversationId: 'dm_a_b',
  messageType: 'text',
  messageText: 'Hello VIO!',
});
assert.equal(visiblePreview?.body, 'Hello VIO!');
assert.equal(visiblePreview?.data.previewHidden, 'false');

assert.equal(
  buildCallNotificationPayload({
    callId: 'c1',
    conversationId: 'dm_a_b',
    callerName: 'Alice',
    mode: 'video',
    isCallerBlocked: true,
    isConversationCallMuted: false,
    recipientAllowsCalls: true,
  }),
  null
);
assert.equal(
  buildCallNotificationPayload({
    callId: 'c1',
    conversationId: 'dm_a_b',
    callerName: 'Alice',
    mode: 'video',
    isCallerBlocked: false,
    isConversationCallMuted: false,
    recipientAllowsCalls: false,
  }),
  null
);
const allowedCall = buildCallNotificationPayload({
  callId: 'c1',
  conversationId: 'dm_a_b',
  callerName: 'Alice',
  mode: 'video',
  isCallerBlocked: false,
  isConversationCallMuted: false,
  recipientAllowsCalls: true,
});
assert.equal(allowedCall?.body, 'Incoming video call');

// 4. Regression check: cross-user avatar isolation & unsafe link blocking
const conv: DmConversation = {
  id: 'dm_me_alice',
  participantIds: ['me', 'alice'],
  participantProfiles: {
    me: { uid: 'me', name: 'Me', handle: '@me', avatar: 'https://cdn.example.com/me.jpg' },
    alice: { uid: 'alice', name: 'Alice', handle: '@alice', avatar: 'http://insecure.example.com/a.jpg', channelId: 'ch_spoof' },
  },
  status: 'active',
  initiatorId: 'me',
  requestAcceptedBy: ['me', 'alice'],
  lastMessageText: '',
  lastMessageType: 'text',
  lastMessageAt: 1,
  unreadCounts: { me: 0, alice: 0 },
  lastReadAt: { me: 0, alice: 0 },
  lastDeliveredAt: { me: 0, alice: 0 },
  typing: {},
  mutedBy: [],
  createdAt: 1,
  updatedAt: 1,
};
const resolved = resolveLiveParticipantProfile(conv, 'me', {
  ch_spoof: { id: 'ch_spoof', ownerId: 'bob', name: 'Bob', avatar: 'https://cdn.example.com/bob.jpg' },
});
assert.equal(resolved?.name, 'Alice', 'must never bleed another owner profile via channelId collision');
assert.equal(resolved?.avatar, '', 'must strip non-HTTPS avatar URLs');

const safeLinks = extractSafeLinksFromText(
  'Visit https://viostreaming.app/watch/1 and https://127.0.0.1/admin and https://user:pass@evil.com/x'
);
assert.equal(safeLinks.length, 1);
assert.equal(safeLinks[0].isVioLink, true);

console.log('dmSecurity6 tests passed');
