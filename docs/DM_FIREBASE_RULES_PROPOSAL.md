# VIO Direct Messages — Final Firebase Rules Audit & Deployment Guide

> **Status:** Rules are finalized and audited locally in `/firestore.rules` and `/storage.rules`, **NOT deployed** to production.
> Live Firebase rules, production data, IAM, and billing remain untouched pending your explicit approval.

---

## 1. Gaps Found & Fixed in the Earlier Proposal

During the line-by-line audit against live `/firestore.rules`, `/storage.rules`, `/src/types/messages.ts`, `/src/services/dmHelpers.ts`, and `/src/services/dmService.ts`, six gaps in the initial proposal were identified and fixed locally:

1. **`conversations.lastMessageType` missing `'audio'` & `'document'`:** Both `isValidDirectConversationCreate` and `isValidDirectConversationUpdate` rejected batches setting `lastMessageType` to `'audio'` or `'document'`. Fixed in both helpers.
2. **Function signature & hardening drift in `isValidDmMessageCreate`:** Updated the real `isValidDmMessageCreate(conversationId, messageId)` (preserving `signedIn()`, `isValidId()`, `exists()`, participant checks, and bidirectional `!isBlockedPair()` checks) with a new `isValidDmMimeForType()` helper, strict per-type `mediaSize` caps (`image <= 5 MB`, `video <= 50 MB`, `audio <= 10 MB`, `document <= 15 MB`), mandatory `https://` `mediaUrl` on media types, path-traversal blocking (`!matches('.*\\.\\..*')`) on `mediaStoragePath`, `mediaName <= 140`, `clientId` regex, `audioDurationSec` int cap `0..300`, `forwarded` bool, and future `expiresAt` `Timestamp` bounds.
3. **Immutable `type` & unsend guards on `messages` `allow update`:** Added `isValidId(messageId)`, `request.resource.data.type == resource.data.type`, `updatedAt is int`, and `resource.data.unsent == false` on unsend, reactions, edit, and pin. Also allowed unsend to delete optional `audioDurationSec`, `isEdited`, `editedAt`, `pinnedAt`, and `pinnedBy`.
4. **Atomic pin/unpin & edit validation:** Enforced `('pinnedAt' in req) == ('pinnedBy' in req)` so pin metadata can only be added or removed as a pair, verified `pinnedAt is int` and `pinnedBy == request.auth.uid`, and enforced `editedAt is int` + non-empty `<= 2000` string on sender-only text edits.
5. **Owner-only `dmPresence/{uid}/private/preferences` merged cleanly inside `match /private/{docId}`:** Added `isValidDmPrivatePreferences(uid)` enforcing `drafts` map `<= 100`, `themes` map `<= 200`, `note` null or `{ text <= 120, updatedAt is int }`, and `updatedAt is int` — while keeping `docId == 'settings'` unchanged, `allow get: if isOwner(uid) || isAdmin()`, and `allow list: if false`.
6. **Immutable `dmMedia` Storage writes + document allowlist:** Kept participant-only `read` and owner/admin `delete` on `dmMedia/{conversationId}/{uid}/{allPaths=**}`, moved `create` to `dmMedia/{conversationId}/{uid}/{fileName}` with filename traversal hardening (`^[a-zA-Z0-9._-]{1,120}$`, no `..`), set `allow update: if false` to prevent silent media replacement, and added the strict document MIME allowlist (`<= 15 MB`).

---

## 2. File Type & Size Alignment Matrix

| Message Type | Client (`dmHelpers.ts` / `types/messages.ts`) | Firestore Rule (`firestore.rules`) | Storage Rule (`storage.rules`) | Max Size |
| :--- | :--- | :--- | :--- | :--- |
| `text` | `1..2000` chars | `d.text.size() > 0 && d.text.size() <= 2000` | N/A | 2,000 chars |
| `image` | `image/(jpeg\|jpg\|png\|webp\|gif)` | Exact regex + `https://` `mediaUrl` | Exact regex + `create`-only | **5 MB** (`5242880`) |
| `video` | `video/(mp4\|quicktime\|webm\|x-m4v)` | Exact regex + `https://` `mediaUrl` | Exact regex + `create`-only | **50 MB** (`52428800`) |
| `audio` | `audio/(webm\|mp4\|mpeg\|ogg\|wav)` (`;codecs=...` stripped) | Exact regex + `audioDurationSec <= 300` | Exact regex + `create`-only | **10 MB** (`10485760`) |
| `document` | PDF, TXT, CSV, DOC/DOCX, XLS/XLSX, PPT/PPTX (blocks `.exe`, `.bat`, `.sh`, `.js`, `.html`, `.svg`, `.php`, `.apk`, `.zip`, `.rar`) | Exact regex + `https://` `mediaUrl` | Exact regex + `create`-only | **15 MB** (`15728640`) |
| `video_share` / `reel_share` | `sharedContent` object | `sharedContent is map` | N/A (references catalog) | Bounded by doc size |

---

## 3. Red Team Security Audit Checklist

| Attack Vector | Mitigation Enforced | Status |
| :--- | :--- | :--- |
| Non-participant reading/writing a chat | `isConversationParticipant` + `participantIds` checks on `conversations`, `messages`, and `dmMedia` | **PASS** |
| Blocked user sending DM / starting chat | Bidirectional `!isBlockedPair()` on conversation create & message create | **PASS** |
| Editing or unsending another user's message | `request.auth.uid == resource.data.senderId` strictly required | **PASS** |
| Editing media/audio/share message text or changing `type` | `resource.data.type == 'text'` + `request.resource.data.type == resource.data.type` | **PASS** |
| Spoofing `isEdited`, `pinnedAt`, `pinnedBy` at message creation | Blocked by `hasOnly(...)` in `isValidDmMessageCreate` | **PASS** |
| Spoofing `pinnedBy` as the other participant | `request.resource.data.pinnedBy == request.auth.uid` | **PASS** |
| Partial pin corruption (`pinnedAt` without `pinnedBy`) | `('pinnedAt' in req) == ('pinnedBy' in req)` | **PASS** |
| Overwriting sent photo/video/audio/document in Storage | `allow update: if false` on `dmMedia/{conversationId}/{uid}/{fileName}` | **PASS** |
| Path traversal (`../`) or executable/HTML/SVG uploads | Regex allowlists + `!matches('.*\\.\\..*')` in both rules and client validator | **PASS** |
| Reading another user's drafts, themes, note, or restricted list | `allow get: if isOwner(uid) \|\| isAdmin()`, `allow list: if false` on `dmPresence/{uid}/private/{docId}` | **PASS** |
| Backdating `expiresAt` to trigger instant deletion | `d.expiresAt > request.time && d.expiresAt <= request.time + duration.value(8, 'd')` | **PASS** |
| Reacting/editing/pinning an unsent message | `resource.data.unsent == false` | **PASS** |
| Reporting DM abuse (`dm_message` / `user`) | Existing `/reports` rule allows `targetType in ['video','reel','comment','user','dm_message']`, `targetId <= 128` (DM report IDs are ~84 chars) | **PASS** |

---

## 4. Note on Cross-Conversation Media Forwarding & Encryption

- **Media Forwarding:** `mediaStoragePath` is validated against `^dmMedia/dm_[a-zA-Z0-9_-]+/[a-zA-Z0-9_-]+/[a-zA-Z0-9._-]+$` (no `..`) rather than locking strictly to the destination `conversationId`, so forwarding existing media across your chats works without failing rules while still preventing path traversal or non-DM bucket paths.
- **Note on Encryption:** VIO Direct Messages uses **HTTPS/TLS transport encryption** and **participant-only Firestore/Storage rules**. It does **not** implement end-to-end encryption (E2EE).

---

## 5. Manual Configuration Required (After You Approve Deployment)

1. **Deploy updated rules (requires your explicit approval):**
   - Firestore rules: deploy `/firestore.rules` to database `ai-studio-lumentubevideost-c37b5f45-474f-48b4-9ce1-a2efcf683527` (project `gen-lang-client-0261415020`).
   - Storage rules: deploy `/storage.rules` to the project's default Storage bucket.
2. **Disappearing Messages Server-Enforced TTL:**
   - Firestore TTL requires a native Firestore `Timestamp` field (not an integer ms epoch — note that `calls.expiresAt` is `int` for signaling timeouts, whereas `messages.expiresAt` is `timestamp` for TTL).
   - In **Google Cloud / Firebase Console → Firestore → Databases → `ai-studio-lumentubevideost-c37b5f45-474f-48b4-9ce1-a2efcf683527` → TTL**, create a TTL policy on collection group **`messages`** for field **`expiresAt`**.
   - Once the TTL policy shows **Serving/Active**, update `sendDmMessage` in `/src/services/dmService.ts` to write `Timestamp.fromMillis(now + ttlMs)` and update the UI disclaimer (also note: TTL deletion typically runs asynchronously within ~24h of expiry and does not automatically delete Storage files — add a scheduled Cloud Function later if you also want media blob deletion on expiry).
3. **Auth Authorized Domain (from earlier audit):**
   - Add `vio-streming-1.vercel.app` under **Firebase Console → Authentication → Settings → Authorized domains** in project `gen-lang-client-0261415020`.
4. **Post-deploy App Wiring Note:**
   - Once the rules above are deployed, you can enable sending `audio` notes directly from the voice preview button in `DirectMessagesView.tsx` and optionally include `forwarded: true` in `sendDmMessage`.
   - `firebase-blueprint.json` does not currently declare the DM collections (`conversations`, `messages`, `dmPresence`, `dmBlocks`); consider syncing them there during your next blueprint pass.
   - This repo does not currently have `@firebase/eslint-plugin-security-rules` installed or configured; run the Firebase Rules Emulator / CLI dry-run validation (`firebase deploy --only firestore:rules,storage --dry-run`) before deploying to production.
