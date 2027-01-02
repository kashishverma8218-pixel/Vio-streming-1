# VIO Streaming — DM 6.0 Backend, Security Rules & Native Rollout Specification

> **Status:** Reviewable specification only. **Zero** live rules, Storage buckets, IAM permissions, Cloud Functions, billing plans, or Android signing configs were modified or deployed in Upgrade 6.0.

- **App Name:** VIO Streaming
- **Package ID:** `com.viostreaming.app`
- **Firebase Project ID:** `gen-lang-client-0261415020`
- **Firestore Named Database:** `ai-studio-lumentubevideost-c37b5f45-474f-48b4-9ce1-a2efcf683527`
- **Current Plan Constraint:** Firebase Spark Free Plan (TLS transport only; no Cloud Storage bucket; no Cloud Functions runtime).

---

## 1. Proposed `firestore.rules` Diffs (Do NOT Deploy Until Reviewed)

### 1.1 Allow 30-day Disappearing Messages (Currently Capped at 8 Days)
```diff
- (!('expiresAt' in d) || d.expiresAt == null || (d.expiresAt is timestamp && d.expiresAt > request.time && d.expiresAt <= request.time + duration.value(8, 'd')))
+ (!('expiresAt' in d) || d.expiresAt == null || (d.expiresAt is timestamp && d.expiresAt > request.time && d.expiresAt <= request.time + duration.value(31, 'd')))
```
**Security implication:** Prevents clients from pinning messages indefinitely while enabling 24h, 7d, and 30d disappearing timers. Requires server-side TTL or scheduled cleanup (Section 2) so expired documents are physically purged, not merely hidden by the client UI.

### 1.2 Allow Cross-Device `private/preferences` Sync Keys
Current live allowlist: `['uid', 'drafts', 'themes', 'note', 'updatedAt']`
```diff
- request.resource.data.keys().hasOnly(['uid', 'drafts', 'themes', 'note', 'updatedAt'])
+ request.resource.data.keys().hasOnly([
+   'uid', 'drafts', 'themes', 'note', 'recentStickers',
+   'pinnedConversationIds', 'archivedConversationIds',
+   'perChatPrivacy', 'wallpapers', 'updatedAt'
+ ])
```
Add strict type and size guards (matching `src/services/dmSyncSchema.ts`):
- `recentStickers`: list, max 8 string IDs.
- `pinnedConversationIds`: list, max 5 valid `dm_` conversation IDs.
- `archivedConversationIds`: list, max 100 valid `dm_` conversation IDs.
- `perChatPrivacy`: map, max 100 entries.
- `wallpapers`: map, max 100 entries matching `DM_CHAT_WALLPAPERS` IDs.

**Security implication:** Keeps preferences strictly owner-readable/writable (`request.auth.uid == uid`), prevents unbounded document growth, and syncs pin/archive/theme/privacy choices across devices.

### 1.3 Allow `allowCallsFrom` & E2EE Public Key Directory on `dmPresence/{uid}`
- Add `allowCallsFrom` string enum validation: `in ['everyone', 'following', 'nobody']`.
- Add optional `e2eePublicKey` map (public JWK `{ kty: 'EC', crv: 'P-256', x, y }` ONLY — **explicitly reject any `'d'` private scalar field**):
  ```
  !('e2eePublicKey' in d) || (
    d.e2eePublicKey is map &&
    d.e2eePublicKey.keys().hasOnly(['kty', 'crv', 'x', 'y', 'keyId', 'epoch', 'rotatedAt']) &&
    d.e2eePublicKey.kty == 'EC' &&
    d.e2eePublicKey.crv == 'P-256'
  )
  ```
- **Call authorization enforcement:** Move follower-only call checking from client-side `useCallManager` to a server-verified rule or Cloud Function reading the authoritative follow relationship document (`follows/{calleeUid}__{callerUid}`) before creating a ringing `calls/{callId}` document.

### 1.4 Allow Encrypted Message Envelopes (`e2ee`) on `messages`
```
(!('e2ee' in d) || (
  d.e2ee is map &&
  d.e2ee.keys().hasOnly(['v', 'alg', 'kdf', 'iv', 'ct', 'senderKeyId']) &&
  d.e2ee.v == 'vio-e2ee-v1' &&
  d.e2ee.alg == 'AES-256-GCM' &&
  d.e2ee.kdf == 'ECDH-P256-HKDF-SHA256' &&
  d.e2ee.iv is string && d.e2ee.iv.size() >= 16 && d.e2ee.iv.size() <= 24 &&
  d.e2ee.ct is string && d.e2ee.ct.size() >= 22 && d.e2ee.ct.size() <= 16384
))
```
**Security implication:** Never relax `senderId == request.auth.uid`, participant membership checks, or block checks (`dmBlocks`). Clients must use `requireEncryptedPayloadOrThrow()` so encrypted mode never falls back to plaintext.

---

## 2. Disappearing Message & Media Cleanup Architecture (Blaze Required)

1. Enable **Firestore TTL Policy** on collection group `messages`, field `expiresAt`.
   - Note: Firestore TTL deletion typically runs within 24 hours after expiration (not instantaneous). Client UI continues to filter expired messages immediately using `isMessageExpired()`.
2. Deploy a scheduled **Cloud Function (Gen 2)** running hourly (`cleanupExpiredDmMedia`) that:
   - Queries expired messages with `mediaStoragePath != null`.
   - Deletes the referenced Firebase Storage object under `dmMedia/{conversationId}/{senderId}/...`.
   - Deletes the message document after media cleanup.
3. Also delete orphaned media objects when a user triggers **Delete for Everyone / Unsend**.

---

## 3. Firebase Storage Limitations & Requirements

- Storage bucket `gen-lang-client-0261415020.firebasestorage.app` is currently **not provisioned** on the Spark Free Plan.
- Because VIO Streaming uses a **named Firestore database**, `storage.rules` **cannot** execute `firestore.get()` to verify conversation membership directly.
- **Recommended production design:** Route media/voice/document uploads through an authenticated backend endpoint or Cloud Function issuing short-lived V4 signed URLs after verifying:
  1. Firebase Auth ID token & App Check token.
  2. Conversation membership in `ai-studio-lumentubevideost-c37b5f45-474f-48b4-9ce1-a2efcf683527`.
  3. Block list check (`dmBlocks`).
  4. Size caps (5 MB image, 50 MB video, 10 MB audio, 15 MB document) and server-side magic-byte check matching `validateDmFileContentSignature()`.
  5. Optional virus/malware scan (Cloud Run ClamAV or equivalent) before marking the attachment available.
- **Never** use Base64 strings inside Firestore documents or fake placeholder URLs.

---

## 4. Push Notifications (FCM) Server Trigger Architecture

Client privacy formatting is implemented in `src/services/dmNotifications.ts` (`buildDmNotificationPayload` and `buildCallNotificationPayload`). **Background push is currently inactive.**

To activate background push:
1. Upgrade to Blaze Plan and enable Firebase Cloud Messaging.
2. Store device FCM tokens under `dmPresence/{uid}/private/pushTokens/{tokenId}` (owner-only read/write, deleted on logout).
3. Deploy Firestore triggers:
   - `onMessageCreated`: Reads recipient `dmPresence/{recipientId}`, mute list, block list, and `hideMessagePreview` preference; builds payload matching `buildDmNotificationPayload()`. When `isEncrypted` or `hideMessagePreview` is true, sends generic `"New message"` only.
   - `onCallCreated`: Reads recipient `allowCallsFrom`, follow relationship, mute state, and block list; sends high-priority data message only when authorized.
4. Wire Android native `FirebaseMessagingService`, notification channels (`dm_messages`, `incoming_calls`), and Android 13+ `POST_NOTIFICATIONS` permission.

---

## 5. WebRTC / TURN Server Configuration

STUN-only WebRTC fails across symmetric NATs and many mobile carrier networks. Configure short-lived HMAC TURN credentials via backend environment variables (never hardcoded in client JS):
- `TURN_URLS` (comma-separated `turn:` / `turns:` URIs, e.g. `turns:turn.viostreaming.app:5349`)
- `TURN_SHARED_SECRET` (high-entropy secret for `coturn` `use-auth-secret` REST API)
- `TURN_TTL_SECONDS` (recommended: `3600`)

---

## 6. Android Native Security & Verification Checklist (`com.viostreaming.app`)

Already present in `MainActivity.java` / `AndroidManifest.xml`:
- `android:allowBackup="false"`, `android:fullBackupContent="false"`
- `android:allowMixedContent="false"` in `capacitor.config.json`
- Trusted-origin WebRTC `onPermissionRequest` guard + non-looping `RECORD_AUDIO`/`CAMERA` runtime permission flow
- Hardware back handler delegation (`__vioHandleAndroidBack`)

Requires native Android implementation (not possible in browser JS alone):
1. **Screenshot & Recents Protection (`FLAG_SECURE`):** Capacitor native plugin toggling `WindowManager.LayoutParams.FLAG_SECURE` on sensitive DM screens (note: browser/WebView JS cannot block OS screenshots).
2. **Android 14+ Screenshot Detection:** Register `Activity.ScreenCaptureCallback` (API 34+) and emit an opt-in event to JS.
3. **Android Keystore Key Wrapping:** Hardware-backed AES key wrapping for E2EE local identity key backups.
4. **Background Incoming Calls:** Native `ConnectionService` / Telecom framework + foreground service notification (`FOREGROUND_SERVICE_MICROPHONE` / `CAMERA` on Android 14+).
5. **Real-Device Matrix Testing:** Android 12, 13, 14, 15 across Wi-Fi ↔ 4G/5G handoff, denied/revoked mic & camera permissions, WebView process kill recovery, and multi-account logout/login cache isolation.

---

## 7. Independent Security & E2EE Readiness Gate

Before displaying **"End-to-End Encrypted"** in the UI or enabling `DM_E2EE_ROLLOUT_STATUS.enabledInFirestore = true`:
1. Deploy proposed `firestore.rules` diffs in a staging project and pass Firebase Emulator unit tests.
2. Implement multi-device key backup/recovery UI using `wrapKeyBackupWithPassphrase` / `unwrapKeyBackupWithPassphrase` and verify key-rotation epoch handling.
3. Add a per-message forward-secrecy ratchet (e.g., Double Ratchet / audited MLS library) rather than relying solely on a static conversation ECDH key.
4. Complete an independent third-party cryptographic and application security audit.
5. Verify App Check enforcement (`VITE_FIREBASE_APP_CHECK_SITE_KEY` configured + Firestore enforcement enabled).
