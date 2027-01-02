/**
 * Pure validation, sanitization, and compatibility helpers for proposed
 * cross-device DM preference synchronization (`dmPresence/{uid}/private/preferences`),
 * disappearing message expiry plans (`24h` / `7d` / `30d`), and screenshot audit metadata.
 *
 * NOTE: Deployed `firestore.rules` currently allows ONLY:
 *   ['uid', 'drafts', 'themes', 'note', 'updatedAt']
 * under `dmPresence/{uid}/private/preferences`.
 * Do NOT write extended keys (`pinnedConversationIds`, `archivedConversationIds`,
 * `recentStickers`, `perChatPrivacy`, `allowCallsFrom`) to Firestore until the
 * corresponding rules update is explicitly approved and deployed.
 */

import { DisappearingMode } from '../components/messages/dmUiHelpers';

const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,160}$/;

export const DM_SYNC_LIMITS = {
  MAX_PINNED_CONVERSATIONS: 5,
  MAX_ARCHIVED_CONVERSATIONS: 200,
  MAX_RECENT_STICKERS: 8,
  MAX_STICKER_LENGTH: 16,
  MAX_PER_CHAT_PRIVACY_ENTRIES: 200,
} as const;

export const DEPLOYED_PRIVATE_PREFS_KEYS = new Set([
  'uid',
  'drafts',
  'themes',
  'note',
  'updatedAt',
]);

export const PROPOSED_PRIVATE_PREFS_KEYS = new Set([
  'uid',
  'drafts',
  'themes',
  'note',
  'pinnedConversationIds',
  'archivedConversationIds',
  'recentStickers',
  'perChatPrivacy',
  'allowCallsFrom',
  'updatedAt',
]);

export interface ProposedCrossDeviceDmPrefs {
  uid: string;
  pinnedConversationIds?: string[];
  archivedConversationIds?: string[];
  recentStickers?: string[];
  perChatPrivacy?: Record<string, { hideReadReceipts: boolean; hideTyping: boolean; allowCalls: boolean }>;
  allowCallsFrom?: 'everyone' | 'following' | 'none';
  updatedAt: number;
}

export function sanitizePinnedConversationIds(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of input) {
    if (typeof item !== 'string' || !SAFE_ID_RE.test(item) || seen.has(item)) continue;
    seen.add(item);
    out.push(item);
    if (out.length >= DM_SYNC_LIMITS.MAX_PINNED_CONVERSATIONS) break;
  }
  return out;
}

export function sanitizeArchivedConversationIds(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of input) {
    if (typeof item !== 'string' || !SAFE_ID_RE.test(item) || seen.has(item)) continue;
    seen.add(item);
    out.push(item);
    if (out.length >= DM_SYNC_LIMITS.MAX_ARCHIVED_CONVERSATIONS) break;
  }
  return out;
}

export function sanitizeRecentStickers(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of input) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed || trimmed.length > DM_SYNC_LIMITS.MAX_STICKER_LENGTH || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
    if (out.length >= DM_SYNC_LIMITS.MAX_RECENT_STICKERS) break;
  }
  return out;
}

export function sanitizePerChatPrivacyMap(
  input: unknown
): Record<string, { hideReadReceipts: boolean; hideTyping: boolean; allowCalls: boolean }> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
  const result: Record<string, { hideReadReceipts: boolean; hideTyping: boolean; allowCalls: boolean }> = {};
  let count = 0;
  for (const [convId, raw] of Object.entries(input as Record<string, unknown>)) {
    if (count >= DM_SYNC_LIMITS.MAX_PER_CHAT_PRIVACY_ENTRIES) break;
    if (!SAFE_ID_RE.test(convId) || !raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const r = raw as Record<string, unknown>;
    const normalized = {
      hideReadReceipts: Boolean(r.hideReadReceipts),
      hideTyping: Boolean(r.hideTyping),
      allowCalls: r.allowCalls !== false,
    };
    if (!normalized.hideReadReceipts && !normalized.hideTyping && normalized.allowCalls) continue;
    result[convId] = normalized;
    count += 1;
  }
  return result;
}

export function sanitizeAllowCallsFrom(input: unknown): 'everyone' | 'following' | 'none' {
  return input === 'following' || input === 'none' ? input : 'everyone';
}

export function validateProposedCrossDevicePrefs(
  payload: unknown,
  expectedUid: string
): { ok: true; value: ProposedCrossDeviceDmPrefs } | { ok: false; reason: string } {
  if (!expectedUid || !SAFE_ID_RE.test(expectedUid)) {
    return { ok: false, reason: 'Valid owner UID required.' };
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { ok: false, reason: 'Payload must be an object.' };
  }
  const obj = payload as Record<string, unknown>;
  if (obj.uid !== expectedUid) {
    return { ok: false, reason: 'Payload UID does not match authenticated owner.' };
  }
  for (const key of Object.keys(obj)) {
    if (!PROPOSED_PRIVATE_PREFS_KEYS.has(key)) {
      return { ok: false, reason: `Unexpected field "${key}" in preferences payload.` };
    }
  }
  if (typeof obj.updatedAt !== 'number' || !Number.isFinite(obj.updatedAt) || obj.updatedAt <= 0) {
    return { ok: false, reason: 'updatedAt must be a positive epoch timestamp.' };
  }

  const value: ProposedCrossDeviceDmPrefs = {
    uid: expectedUid,
    updatedAt: Math.floor(obj.updatedAt),
  };
  if ('pinnedConversationIds' in obj) {
    value.pinnedConversationIds = sanitizePinnedConversationIds(obj.pinnedConversationIds);
  }
  if ('archivedConversationIds' in obj) {
    value.archivedConversationIds = sanitizeArchivedConversationIds(obj.archivedConversationIds);
  }
  if ('recentStickers' in obj) {
    value.recentStickers = sanitizeRecentStickers(obj.recentStickers);
  }
  if ('perChatPrivacy' in obj) {
    value.perChatPrivacy = sanitizePerChatPrivacyMap(obj.perChatPrivacy);
  }
  if ('allowCallsFrom' in obj) {
    value.allowCallsFrom = sanitizeAllowCallsFrom(obj.allowCallsFrom);
  }
  return { ok: true, value };
}

export interface DisappearingExpiryPlan {
  mode: DisappearingMode;
  durationMs: number | null;
  supportedByCurrentRules: boolean;
  requiresServerTtlCleanup: boolean;
  note: string;
}

export function getDisappearingExpiryPlan(mode: DisappearingMode): DisappearingExpiryPlan {
  switch (mode) {
    case 'off':
      return {
        mode,
        durationMs: null,
        supportedByCurrentRules: true,
        requiresServerTtlCleanup: false,
        note: 'Messages do not expire automatically.',
      };
    case '24h':
      return {
        mode,
        durationMs: 24 * 60 * 60 * 1000,
        supportedByCurrentRules: true,
        requiresServerTtlCleanup: true,
        note: 'Compatible with Firestore 8-day rule cap; physical deletion & Storage cleanup require a TTL policy or scheduled backend job.',
      };
    case '7d':
      return {
        mode,
        durationMs: 7 * 24 * 60 * 60 * 1000,
        supportedByCurrentRules: true,
        requiresServerTtlCleanup: true,
        note: 'Compatible with Firestore 8-day rule cap; physical deletion & Storage cleanup require a TTL policy or scheduled backend job.',
      };
    case '30d':
      return {
        mode,
        durationMs: 30 * 24 * 60 * 60 * 1000,
        supportedByCurrentRules: false,
        requiresServerTtlCleanup: true,
        note: 'Requires updating Firestore rules expiresAt cap from 8d to 31d plus Firestore TTL / scheduled backend cleanup.',
      };
  }
}

export const SCREENSHOT_PROTECTION_AUDIT = {
  webBrowserDetectionPossible: false,
  webBrowserBlockingPossible: false,
  androidNativeBlockingMechanism: 'Capacitor plugin setting WindowManager.LayoutParams.FLAG_SECURE',
  androidNativeDetectionMechanism: 'Android 14+ Activity.ScreenCaptureCallback via Capacitor plugin',
  iosNativeDetectionMechanism: 'UIApplication.userDidTakeScreenshotNotification via Capacitor plugin',
  notes:
    'Web browsers and PWAs cannot reliably detect or prevent OS screenshots. Fake web alerts are intentionally avoided; real protection requires native mobile plugin integration.',
} as const;
