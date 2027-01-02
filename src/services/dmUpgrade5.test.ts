import assert from 'node:assert/strict';
import {
  extractSafeLinksFromText,
  resolveLiveParticipantProfile,
  LiveChannelDirectoryEntry,
} from './dmHelpers';
import {
  DM_CHAT_WALLPAPERS,
  getDmChatWallpaper,
  loadChatWallpaperId,
  saveChatWallpaperId,
} from '../components/messages/dmUiHelpers';
import { DmConversation } from '../types/messages';

// Memory localStorage shim for Node test runner
const memStore = new Map<string, string>();
const mockLocalStorage = {
  getItem: (k: string) => (memStore.has(k) ? memStore.get(k)! : null),
  setItem: (k: string, v: string) => {
    memStore.set(k, v);
  },
  removeItem: (k: string) => {
    memStore.delete(k);
  },
  get length() {
    return memStore.size;
  },
  key: (i: number) => Array.from(memStore.keys())[i] ?? null,
};
Object.defineProperty(globalThis, 'localStorage', { value: mockLocalStorage, configurable: true });

function makeConv(
  otherUid: string,
  otherName: string,
  otherAvatar: string,
  otherChannelId?: string
): DmConversation {
  return {
    id: ['me', otherUid].sort().reduce((a, b) => `dm_${a}_${b}`),
    participantIds: ['me', otherUid].sort(),
    participantProfiles: {
      me: { uid: 'me', name: 'Me', handle: '@me', avatar: 'https://cdn.example.com/me.jpg' },
      [otherUid]: {
        uid: otherUid,
        channelId: otherChannelId,
        name: otherName,
        handle: `@${otherUid}`,
        avatar: otherAvatar,
      },
    },
    status: 'active',
    initiatorId: 'me',
    requestAcceptedBy: ['me', otherUid],
    lastMessageText: 'Hello',
    lastMessageType: 'text',
    lastMessageAt: 1000,
    unreadCounts: { me: 0, [otherUid]: 0 },
    lastReadAt: { me: 1000, [otherUid]: 1000 },
    lastDeliveredAt: { me: 1000, [otherUid]: 1000 },
    typing: {},
    mutedBy: [],
    createdAt: 1000,
    updatedAt: 1000,
  };
}

// 1. Live profile photo updates immediately & stays strictly isolated per user
const channels: Record<string, LiveChannelDirectoryEntry> = {
  ch_alice: {
    id: 'ch_alice',
    ownerId: 'alice',
    name: 'Alice Updated',
    handle: '@alice_new',
    avatar: 'https://cdn.example.com/alice_v2.jpg',
    verified: true,
  },
  ch_bob: {
    id: 'ch_bob',
    ownerId: 'bob',
    name: 'Bob',
    handle: '@bob',
    avatar: 'https://cdn.example.com/bob_v2.jpg',
  },
};

const convAlice = makeConv('alice', 'Alice Old', 'https://cdn.example.com/alice_v1.jpg', 'ch_alice');
const convBob = makeConv('bob', 'Bob Old', 'https://cdn.example.com/bob_v1.jpg', 'ch_bob');

const aliceResolved = resolveLiveParticipantProfile(convAlice, 'me', channels);
const bobResolved = resolveLiveParticipantProfile(convBob, 'me', channels);
assert.equal(aliceResolved?.avatar, 'https://cdn.example.com/alice_v2.jpg');
assert.equal(aliceResolved?.name, 'Alice Updated');
assert.equal(aliceResolved?.verified, true);
assert.equal(bobResolved?.avatar, 'https://cdn.example.com/bob_v2.jpg');
assert.notEqual(aliceResolved?.avatar, bobResolved?.avatar, 'avatars must stay isolated per chat');

// 2. Cross-account avatar spoofing guard: if channelId belongs to another owner, refuse it!
const spoofedConv = makeConv('mallory', 'Mallory', 'https://cdn.example.com/mallory.jpg', 'ch_alice');
const malloryResolved = resolveLiveParticipantProfile(spoofedConv, 'me', channels);
assert.equal(
  malloryResolved?.avatar,
  'https://cdn.example.com/mallory.jpg',
  'must NEVER show Alice avatar in Mallory chat even if channelId collided'
);

// 3. Unsafe avatar URL schemes blocked
const unsafeConv = makeConv('evil', 'Evil', 'javascript:alert(1)', 'ch_evil');
const unsafeResolved = resolveLiveParticipantProfile(unsafeConv, 'me', {
  ch_evil: { id: 'ch_evil', ownerId: 'evil', avatar: 'data:image/svg+xml;base64,PHN2Zz4=' },
});
assert.equal(unsafeResolved?.avatar, '', 'javascript: and data: avatars must be stripped');

// 4. Safe HTTPS link previews block phishing, HTTP, and private/SSRF hosts
const links = extractSafeLinksFromText(
  'Check https://viostreaming.app/watch/123, and https://example.com/docs. ' +
    'Bad: http://insecure.example.com javascript:alert(1) https://user:pass@phish.example.com ' +
    'https://localhost/admin https://127.0.0.1/x https://169.254.169.254/latest https://192.168.1.1/r ' +
    'https://third.example.com/ignored-due-to-cap'
);
assert.equal(links.length, 2, 'must cap at 2 safe previews per message');
assert.equal(links[0].hostname, 'viostreaming.app');
assert.equal(links[0].isVioLink, true);
assert.equal(links[0].displayPath, '/watch/123');
assert.equal(links[1].hostname, 'example.com');
assert.equal(links[1].isVioLink, false);

// Block-only message yields zero previews
assert.deepEqual(
  extractSafeLinksFromText(
    'http://a.com https://admin:secret@bank.com https://10.0.0.1/x https://172.16.0.5/y'
  ),
  []
);

// 5. Per-chat wallpaper persistence & user isolation
memStore.clear();
assert.equal(loadChatWallpaperId('u1', 'dm_1'), 'none');
saveChatWallpaperId('u1', 'dm_1', 'aurora');
assert.equal(loadChatWallpaperId('u1', 'dm_1'), 'aurora');
assert.equal(loadChatWallpaperId('u2', 'dm_1'), 'none', 'wallpaper must be isolated per user');
assert.equal(loadChatWallpaperId('u1', 'dm_2'), 'none', 'wallpaper must be isolated per chat');
assert.equal(getDmChatWallpaper('aurora').id, 'aurora');
assert.ok(DM_CHAT_WALLPAPERS.length >= 4);
saveChatWallpaperId('u1', 'dm_1', 'none');
assert.equal(memStore.size, 0, 'reverting to default wallpaper should clean storage key');

console.log('dmUpgrade5 tests passed');
