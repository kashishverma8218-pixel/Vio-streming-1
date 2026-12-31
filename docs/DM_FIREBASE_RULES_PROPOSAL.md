# VIO Direct Messages — Proposed Firebase Rules Update

> **Status:** Proposal only — **NOT deployed**. Live `/firestore.rules` and `/storage.rules` were intentionally left untouched pending your explicit approval.

This document specifies the exact, non-weakening security rule additions required to unlock the server-backed DM features implemented in the app (audio messages, document attachments, message editing, shared pinning, owner-only cross-device preferences sync, and server-enforced disappearing message expiry).

---

## 1. Firestore Rules (`/firestore.rules`)

### A. Expand `isValidDmMessageCreate` (Lines ~1543–1561)
Allows `'audio'` and `'document'` message types plus optional `audioDurationSec`, `forwarded`, and `expiresAt` fields while keeping strict participant-only and size/length validation.

```js
function isValidDmMessageCreate(data, conversationId) {
  return data.keys().hasAll([
      'id', 'conversationId', 'senderId', 'recipientId', 'type', 'text',
      'reactions', 'deletedFor', 'unsent', 'createdAt', 'updatedAt'
    ])
    && data.keys().hasOnly([
      'id', 'conversationId', 'senderId', 'recipientId', 'type', 'text',
      'mediaUrl', 'mediaStoragePath', 'mediaMimeType', 'mediaName', 'mediaSize',
      'audioDurationSec', 'sharedContent', 'replyTo', 'forwarded', 'expiresAt',
      'reactions', 'deletedFor', 'unsent', 'clientId', 'createdAt', 'updatedAt'
    ])
    && data.conversationId == conversationId
    && data.senderId == request.auth.uid
    && data.type in ['text', 'image', 'video', 'audio', 'document', 'video_share', 'reel_share']
    && data.text is string && data.text.size() <= 2000
    && (!('mediaSize' in data) || (data.mediaSize is int && data.mediaSize > 0 && data.mediaSize <= 52428800))
    && (!('audioDurationSec' in data) || (data.audioDurationSec is int && data.audioDurationSec >= 0 && data.audioDurationSec <= 300))
    && (!('forwarded' in data) || data.forwarded is bool)
    && (!('expiresAt' in data) || (data.expiresAt is timestamp))
    && data.unsent == false;
}
```

> **Note:** Until this rule is deployed, `sendDmMessage` omits `forwarded` and `audioDurationSec` for standard messages so **Forward** works 100% live today without `PERMISSION_DENIED`.

### B. Allow Sender Text Edits & Participant Pinning (`messages` `allow update`, Lines ~1588–1608)
Keeps sender-only authorization for edits and unsends, prevents unauthorized editing of peer messages, and allows either participant to pin/unpin a message.

```js
allow update: if isDmParticipant(conversationId) && (
  // 1. Existing: sender unsend
  (resource.data.senderId == request.auth.uid
    && request.resource.data.diff(resource.data).affectedKeys()
      .hasOnly(['unsent', 'text', 'mediaUrl', 'mediaStoragePath', 'mediaMimeType', 'mediaName', 'mediaSize', 'sharedContent', 'reactions', 'updatedAt'])
    && request.resource.data.unsent == true
    && request.resource.data.text == '')
  // 2. Existing: per-user reaction toggle
  || (request.resource.data.diff(resource.data).affectedKeys().hasOnly(['reactions', 'updatedAt'])
    && request.resource.data.reactions.diff(resource.data.reactions).affectedKeys().hasOnly([request.auth.uid]))
  // 3. Existing: delete for me
  || (request.resource.data.diff(resource.data).affectedKeys().hasOnly(['deletedFor', 'updatedAt'])
    && request.resource.data.deletedFor.hasAll(resource.data.deletedFor)
    && request.resource.data.deletedFor.hasOnly(resource.data.deletedFor.concat([request.auth.uid])))
  // 4. NEW: sender-only text edit (cannot change sender, media, or unsend status)
  || (resource.data.senderId == request.auth.uid
    && resource.data.unsent == false
    && resource.data.type == 'text'
    && request.resource.data.diff(resource.data).affectedKeys()
      .hasOnly(['text', 'isEdited', 'editedAt', 'updatedAt'])
    && request.resource.data.text is string
    && request.resource.data.text.size() > 0
    && request.resource.data.text.size() <= 2000
    && request.resource.data.isEdited == true)
  // 5. NEW: participant pin / unpin
  || (request.resource.data.diff(resource.data).affectedKeys()
    .hasOnly(['pinnedAt', 'pinnedBy', 'updatedAt'])
    && (!('pinnedBy' in request.resource.data) || request.resource.data.pinnedBy == request.auth.uid))
);
```

### C. Owner-Only Cross-Device Preferences (`dmPresence/{uid}/private/preferences`, Lines ~1640–1655)
Unlocks cloud sync for per-conversation **Drafts**, **Chat Themes**, and **Your Note** strictly readable and writable by the account owner (`request.auth.uid == uid`).

```js
match /dmPresence/{uid}/private/preferences {
  allow read: if request.auth != null && request.auth.uid == uid;
  allow create, update: if request.auth != null
    && request.auth.uid == uid
    && request.resource.data.uid == uid
    && request.resource.data.keys().hasOnly(['uid', 'drafts', 'themes', 'note', 'updatedAt'])
    && (!('drafts' in request.resource.data) || request.resource.data.drafts is map)
    && (!('themes' in request.resource.data) || request.resource.data.themes is map)
    && (!('note' in request.resource.data) || request.resource.data.note == null || request.resource.data.note is map);
}
```

---

## 2. Storage Rules (`/storage.rules`, Lines ~103–107)

Audio uploads (`audio/(webm|mp4|mpeg|ogg|wav) <= 10 MB`) are **already allowed** in `storage.rules`. To enable **Document attachments** inside `dmMedia/{conversationId}/{uid}/`, add the strict MIME + 15 MB size rule:

```js
|| (
  request.resource.contentType.matches('application/pdf|text/plain|text/csv|application/msword|application/vnd\\.openxmlformats-officedocument\\.(wordprocessingml\\.document|spreadsheetml\\.sheet|presentationml\\.presentation)|application/vnd\\.ms-excel|application/vnd\\.ms-powerpoint')
  && request.resource.size <= 15 * 1024 * 1024
)
```

---

## 3. Server-Enforced Disappearing Messages (Backend TTL)

Client timers alone cannot delete server data. To enforce real expiring messages:
1. Enable a **Firestore TTL policy** on collection group `messages` for field `expiresAt` (Firestore `Timestamp`).
2. Update `sendDmMessage` to set `expiresAt: Timestamp.fromMillis(now + ttlMs)` when the conversation has disappearing mode enabled (`24h` or `7d`).
3. Keep the existing client disclaimer until the TTL policy is active and verified in Firebase Console.

---

## 4. Security Note on Encryption

VIO Direct Messages uses **HTTPS/TLS transport encryption** and **participant-only Firestore/Storage rules**. It does **not** currently implement end-to-end encryption (E2EE), and the UI states this clearly in both the Info Drawer and Privacy modal.
