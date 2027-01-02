import {
  DM_ALLOWED_AUDIO_TYPES,
  DM_ALLOWED_DOCUMENT_TYPES,
  DM_ALLOWED_IMAGE_TYPES,
  DM_ALLOWED_VIDEO_TYPES,
  DM_MAX_AUDIO_BYTES,
  DM_MAX_DOCUMENT_BYTES,
  DM_MAX_IMAGE_BYTES,
  DM_MAX_TEXT_LENGTH,
  DM_MAX_VIDEO_BYTES,
  DM_ONLINE_WINDOW_MS,
  DM_TYPING_ACTIVE_WINDOW_MS,
  DmConversation,
  DmDeliveryState,
  DmMessage,
  DmMessageType,
  DmParticipantProfile,
  DmPresenceSettings,
} from '../types/messages';

const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,200}$/;

/**
 * Deterministic 1-to-1 conversation ID so two users always share one unique thread.
 */
export function getDirectConversationId(uidA: string, uidB: string): string {
  const a = uidA.trim();
  const b = uidB.trim();
  if (!a || !b) throw new Error('Both participant user IDs are required.');
  if (a === b) throw new Error('You cannot start a direct message with yourself.');
  const [first, second] = [a, b].sort();
  return `dm_${first}_${second}`;
}

export function getDmBlockDocId(blockerId: string, blockedId: string): string {
  return `${blockerId.trim()}__${blockedId.trim()}`;
}

export function isValidDmId(id: string): boolean {
  return SAFE_ID_RE.test(id);
}

/**
 * Validates uploaded DM image or video file before hitting Storage.
 */
export function validateDmMediaFile(
  file: Pick<File, 'name' | 'type' | 'size'>
): { ok: true; kind: 'image' | 'video'; contentType: string } | { ok: false; error: string } {
  const mime = (file.type || '').toLowerCase();
  const ext = file.name.split('.').pop()?.toLowerCase() || '';

  let resolvedMime = mime;
  if (!resolvedMime) {
    if (['jpg', 'jpeg'].includes(ext)) resolvedMime = 'image/jpeg';
    else if (ext === 'png') resolvedMime = 'image/png';
    else if (ext === 'webp') resolvedMime = 'image/webp';
    else if (ext === 'gif') resolvedMime = 'image/gif';
    else if (ext === 'mp4') resolvedMime = 'video/mp4';
    else if (ext === 'mov') resolvedMime = 'video/quicktime';
    else if (ext === 'webm') resolvedMime = 'video/webm';
    else if (ext === 'm4v') resolvedMime = 'video/x-m4v';
  }

  const isImage = (DM_ALLOWED_IMAGE_TYPES as readonly string[]).includes(resolvedMime);
  const isVideo = (DM_ALLOWED_VIDEO_TYPES as readonly string[]).includes(resolvedMime);

  if (!isImage && !isVideo) {
    return {
      ok: false,
      error: 'Unsupported file type. Share JPG, PNG, WebP, GIF images or MP4, MOV, WebM videos.',
    };
  }
  if (file.size <= 0) {
    return { ok: false, error: 'Selected file is empty.' };
  }
  if (isImage && file.size > DM_MAX_IMAGE_BYTES) {
    return { ok: false, error: 'Image exceeds the 5 MB limit for Direct Messages.' };
  }
  if (isVideo && file.size > DM_MAX_VIDEO_BYTES) {
    return { ok: false, error: 'Video exceeds the 50 MB limit for Direct Messages.' };
  }

  return { ok: true, kind: isImage ? 'image' : 'video', contentType: resolvedMime };
}

/**
 * Validates uploaded DM voice/audio file matching Firebase Storage rules (<= 10 MB).
 */
export function validateDmAudioFile(
  file: Pick<File, 'name' | 'type' | 'size'>
): { ok: true; kind: 'audio'; contentType: string } | { ok: false; error: string } {
  const mime = (file.type || '').toLowerCase().split(';')[0].trim();
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  let resolvedMime = mime;
  if (!resolvedMime) {
    if (ext === 'webm') resolvedMime = 'audio/webm';
    else if (ext === 'm4a' || ext === 'mp4') resolvedMime = 'audio/mp4';
    else if (ext === 'mp3') resolvedMime = 'audio/mpeg';
    else if (ext === 'ogg') resolvedMime = 'audio/ogg';
    else if (ext === 'wav') resolvedMime = 'audio/wav';
  }
  if (!(DM_ALLOWED_AUDIO_TYPES as readonly string[]).includes(resolvedMime)) {
    return { ok: false, error: 'Unsupported audio format. Use WebM, MP4/M4A, MP3, OGG, or WAV.' };
  }
  if (file.size <= 0) return { ok: false, error: 'Audio recording is empty.' };
  if (file.size > DM_MAX_AUDIO_BYTES) {
    return { ok: false, error: 'Voice note exceeds the 10 MB limit.' };
  }
  return { ok: true, kind: 'audio', contentType: resolvedMime };
}

/**
 * Validates uploaded DM document attachment (strict allowlist; blocks HTML/SVG/JS/executables).
 */
export function validateDmDocumentFile(
  file: Pick<File, 'name' | 'type' | 'size'>
): { ok: true; kind: 'document'; contentType: string } | { ok: false; error: string } {
  const mime = (file.type || '').toLowerCase().trim();
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  const blockedExts = new Set(['exe', 'bat', 'sh', 'js', 'mjs', 'cjs', 'html', 'htm', 'svg', 'php', 'apk', 'zip', 'rar']);
  if (blockedExts.has(ext)) {
    return { ok: false, error: 'For your safety, executable, archive, HTML, and script files are blocked.' };
  }
  let resolvedMime = mime;
  if (!resolvedMime) {
    if (ext === 'pdf') resolvedMime = 'application/pdf';
    else if (ext === 'txt') resolvedMime = 'text/plain';
    else if (ext === 'csv') resolvedMime = 'text/csv';
    else if (ext === 'doc') resolvedMime = 'application/msword';
    else if (ext === 'docx') resolvedMime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    else if (ext === 'xls') resolvedMime = 'application/vnd.ms-excel';
    else if (ext === 'xlsx') resolvedMime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    else if (ext === 'ppt') resolvedMime = 'application/vnd.ms-powerpoint';
    else if (ext === 'pptx') resolvedMime = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
  }
  if (!(DM_ALLOWED_DOCUMENT_TYPES as readonly string[]).includes(resolvedMime)) {
    return { ok: false, error: 'Unsupported document. Share PDF, TXT, CSV, Word, Excel, or PowerPoint files.' };
  }
  if (file.size <= 0) return { ok: false, error: 'Selected document is empty.' };
  if (file.size > DM_MAX_DOCUMENT_BYTES) {
    return { ok: false, error: 'Document exceeds the 15 MB limit.' };
  }
  return { ok: true, kind: 'document', contentType: resolvedMime };
}

export function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Sliding-window client-side rate limiter to curb DM spam / accidental double-bursts.
 * Server-side enforcement should also run in production rules / Cloud Functions.
 */
export class DmRateLimiter {
  private timestamps: number[] = [];
  private readonly maxPerWindow: number;
  private readonly windowMs: number;
  private readonly minIntervalMs: number;

  constructor(maxPerWindow = 12, windowMs = 10_000, minIntervalMs = 350) {
    this.maxPerWindow = maxPerWindow;
    this.windowMs = windowMs;
    this.minIntervalMs = minIntervalMs;
  }

  check(now = Date.now()): { allowed: true } | { allowed: false; retryAfterMs: number; reason: string } {
    this.timestamps = this.timestamps.filter((ts) => now - ts < this.windowMs);
    const last = this.timestamps[this.timestamps.length - 1];
    if (last !== undefined && now - last < this.minIntervalMs) {
      return {
        allowed: false,
        retryAfterMs: this.minIntervalMs - (now - last),
        reason: 'Please slow down a moment before sending another message.',
      };
    }
    if (this.timestamps.length >= this.maxPerWindow) {
      const oldest = this.timestamps[0];
      return {
        allowed: false,
        retryAfterMs: Math.max(500, this.windowMs - (now - oldest)),
        reason: 'Too many messages sent quickly. Please wait a few seconds.',
      };
    }
    this.timestamps.push(now);
    return { allowed: true };
  }

  reset(): void {
    this.timestamps = [];
  }
}

export const defaultDmRateLimiter = new DmRateLimiter();

export function deriveMessageDeliveryState(
  message: DmMessage,
  conversation: DmConversation | null,
  currentUserId: string
): DmDeliveryState {
  if (message.localStatus === 'failed') return 'failed';
  if (message.localStatus === 'queued') return 'queued';
  if (message.localStatus === 'sending') return 'sending';
  if (message.senderId !== currentUserId || !conversation) return 'sent';

  const otherId = conversation.participantIds.find((id) => id !== currentUserId);
  if (!otherId) return 'sent';

  const otherReadAt = conversation.lastReadAt?.[otherId] || 0;
  if (otherReadAt >= message.createdAt) return 'seen';

  const otherDeliveredAt = conversation.lastDeliveredAt?.[otherId] || 0;
  if (otherDeliveredAt >= message.createdAt) return 'delivered';

  return 'sent';
}

export function isOtherUserTyping(
  conversation: DmConversation | null,
  currentUserId: string,
  now = Date.now()
): boolean {
  if (!conversation) return false;
  const otherId = conversation.participantIds.find((id) => id !== currentUserId);
  if (!otherId) return false;
  const typedAt = conversation.typing?.[otherId] || 0;
  return typedAt > 0 && now - typedAt < DM_TYPING_ACTIVE_WINDOW_MS;
}

export function formatPresenceLabel(
  presence: DmPresenceSettings | null,
  now = Date.now()
): { online: boolean; text: string } {
  if (!presence || presence.showActivityStatus === false) {
    return { online: false, text: '' };
  }
  const allowOnline = presence.showOnlineStatus !== false;
  const allowLastActive = presence.showLastActive !== false;
  if (!allowOnline && !allowLastActive) {
    return { online: false, text: '' };
  }
  if (presence.online && now - presence.lastSeen < DM_ONLINE_WINDOW_MS) {
    if (!allowOnline) return { online: false, text: '' };
    return { online: true, text: 'Active now' };
  }
  if (!allowLastActive || !presence.lastSeen) return { online: false, text: '' };
  const diffMs = Math.max(0, now - presence.lastSeen);
  const diffMin = Math.floor(diffMs / 60_000);
  if (diffMin < 1) return { online: false, text: 'Active just now' };
  if (diffMin < 60) return { online: false, text: `Active ${diffMin}m ago` };
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return { online: false, text: `Active ${diffHr}h ago` };
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return { online: false, text: `Active ${diffDay}d ago` };
  return { online: false, text: '' };
}

export function canUserSendMessageRequest(
  recipientPrivacy: DmPresenceSettings | null,
  isRecipientFollowingSender: boolean,
  recipientName = 'This user'
): { allowed: true } | { allowed: false; reason: string } {
  if (!recipientPrivacy) return { allowed: true };
  if (recipientPrivacy.allowMessageRequests === 'none') {
    return {
      allowed: false,
      reason: `${recipientName} is not accepting new message requests right now.`,
    };
  }
  if (recipientPrivacy.allowMessageRequests === 'following' && !isRecipientFollowingSender) {
    return {
      allowed: false,
      reason: `${recipientName} only accepts messages from people they follow.`,
    };
  }
  if (recipientPrivacy.allowUnknownRequests === false && !isRecipientFollowingSender) {
    return {
      allowed: false,
      reason: `${recipientName} has disabled message requests from unknown users.`,
    };
  }
  return { allowed: true };
}

export function formatMessagePreview(type: DmMessageType | 'unsent' | 'none', text: string): string {
  const snippet = text.trim().slice(0, 120);
  if (type === 'unsent') return 'Message unsent';
  if (type === 'image') return snippet ? `📷 ${snippet}` : '📷 Photo';
  if (type === 'video') return snippet ? `🎬 ${snippet}` : '🎬 Video';
  if (type === 'audio') return snippet ? `🎤 ${snippet}` : '🎤 Voice message';
  if (type === 'document') return snippet ? `📎 ${snippet}` : '📎 Document';
  if (type === 'video_share') return snippet ? `▶️ ${snippet}` : '▶️ Shared a video';
  if (type === 'reel_share') return snippet ? `✨ ${snippet}` : '✨ Shared a Reel';
  return snippet;
}

export function formatRelativeMessageTime(ts?: number): string {
  if (!ts) return '';
  const diffMs = Date.now() - ts;
  if (diffMs < 45_000) return 'now';
  const min = Math.floor(diffMs / 60_000);
  if (min < 60) return `${min}m`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h`;
  const day = Math.floor(hr / 24);
  if (day < 7) return `${day}d`;
  return new Date(ts).toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export function sanitizeDmText(input: string): string {
  return input.replace(/\u0000/g, '').trim().slice(0, DM_MAX_TEXT_LENGTH);
}

export function computeTotalUnreadDmCount(
  conversations: DmConversation[],
  currentUserId: string,
  blockedUserIds: Set<string> = new Set()
): number {
  return conversations.reduce((total, conv) => {
    const otherId = conv.participantIds.find((id) => id !== currentUserId);
    if (otherId && blockedUserIds.has(otherId)) return total;
    if (conv.mutedBy?.includes(currentUserId)) return total;
    return total + Math.max(0, conv.unreadCounts?.[currentUserId] || 0);
  }, 0);
}

export function getParticipantOtherThan(
  conv: DmConversation,
  currentUserId: string
): DmParticipantProfile | null {
  const otherId = conv.participantIds.find((id) => id !== currentUserId);
  if (!otherId) return null;
  return (
    conv.participantProfiles?.[otherId] || {
      uid: otherId,
      name: 'VIO User',
      handle: '',
      avatar: '',
    }
  );
}

export function createDefaultPresence(uid: string): DmPresenceSettings {
  return {
    uid,
    online: true,
    lastSeen: Date.now(),
    showActivityStatus: true,
    showOnlineStatus: true,
    showLastActive: true,
    showTypingIndicators: true,
    showReadReceipts: true,
    allowMessageRequests: 'everyone',
    allowUnknownRequests: true,
    allowGroupInvites: 'everyone',
    dmNotificationsEnabled: true,
    updatedAt: Date.now(),
  };
}

export interface GroupedReaction {
  emoji: string;
  count: number;
  reactedByMe: boolean;
  userIds: string[];
}

/**
 * Groups per-user reaction map (uid -> emoji) into emoji pills with counts.
 */
export function groupMessageReactions(
  reactions: Record<string, string> | undefined,
  currentUserId: string
): GroupedReaction[] {
  if (!reactions || typeof reactions !== 'object') return [];
  const byEmoji = new Map<string, string[]>();
  for (const [uid, emoji] of Object.entries(reactions)) {
    if (!uid || typeof emoji !== 'string' || !emoji.trim()) continue;
    const list = byEmoji.get(emoji) || [];
    list.push(uid);
    byEmoji.set(emoji, list);
  }
  const result: GroupedReaction[] = [];
  for (const [emoji, userIds] of byEmoji.entries()) {
    result.push({
      emoji,
      count: userIds.length,
      reactedByMe: userIds.includes(currentUserId),
      userIds,
    });
  }
  return result.sort((a, b) => {
    if (b.count !== a.count) return b.count - a.count;
    if (a.reactedByMe !== b.reactedByMe) return a.reactedByMe ? -1 : 1;
    return a.emoji.localeCompare(b.emoji);
  });
}

/**
 * Normalizes a message `expiresAt` field (Firestore Timestamp or epoch ms) into epoch ms.
 */
export function getMessageExpiresAtMs(msg: Pick<DmMessage, 'expiresAt'> | null | undefined): number | null {
  const raw = msg?.expiresAt;
  if (raw == null) return null;
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) return raw;
  if (typeof raw === 'object') {
    if (typeof raw.toMillis === 'function') {
      const ms = raw.toMillis();
      return Number.isFinite(ms) && ms > 0 ? ms : null;
    }
    if (typeof raw.seconds === 'number' && Number.isFinite(raw.seconds) && raw.seconds > 0) {
      return raw.seconds * 1000;
    }
  }
  return null;
}

export function isMessageExpired(
  msg: Pick<DmMessage, 'expiresAt'> | null | undefined,
  now = Date.now()
): boolean {
  const expMs = getMessageExpiresAtMs(msg);
  return expMs !== null && expMs <= now;
}

export function formatExpiryCountdown(expiresAtMs: number | null, now = Date.now()): string {
  if (!expiresAtMs) return '';
  const remainingMs = expiresAtMs - now;
  if (remainingMs <= 0) return 'Expired';
  const mins = Math.ceil(remainingMs / 60_000);
  if (mins < 60) return `${mins}m left`;
  const hrs = Math.ceil(remainingMs / 3_600_000);
  if (hrs < 48) return `${hrs}h left`;
  const days = Math.ceil(remainingMs / 86_400_000);
  return `${days}d left`;
}

/**
 * Validates that a dynamic media or document URL uses a safe scheme (`https:` or local `blob:`).
 */
export function isSafeMediaUrl(url: string | undefined | null, allowBlob = false): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (allowBlob && trimmed.startsWith('blob:')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Produces a concise human-readable document type label (e.g. PDF, DOCX, CSV).
 */
export function getDocumentTypeLabel(mimeType?: string, fileName?: string): string {
  const mime = (mimeType || '').toLowerCase().trim();
  if (mime === 'application/pdf') return 'PDF';
  if (mime === 'text/plain') return 'TXT';
  if (mime === 'text/csv') return 'CSV';
  if (mime === 'application/msword') return 'DOC';
  if (mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') return 'DOCX';
  if (mime === 'application/vnd.ms-excel') return 'XLS';
  if (mime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') return 'XLSX';
  if (mime === 'application/vnd.ms-powerpoint') return 'PPT';
  if (mime === 'application/vnd.openxmlformats-officedocument.presentationml.presentation') return 'PPTX';
  if (fileName && fileName.includes('.')) {
    const ext = fileName.split('.').pop()?.toUpperCase();
    if (ext && /^[A-Z0-9]{2,5}$/.test(ext)) return ext;
  }
  return 'FILE';
}

export type DmStorageErrorCategory =
  | 'bucket_unavailable'
  | 'permission_denied'
  | 'quota_exceeded'
  | 'cancelled'
  | 'validation'
  | 'network'
  | 'unknown';

export interface DmStorageErrorDetail {
  category: DmStorageErrorCategory;
  message: string;
  retryable: boolean;
  code?: string;
}

export class DmStorageUploadError extends Error {
  readonly detail: DmStorageErrorDetail;
  readonly code?: string;
  readonly retryable: boolean;
  readonly category: DmStorageErrorCategory;

  constructor(detail: DmStorageErrorDetail) {
    super(detail.message);
    this.name = 'DmStorageUploadError';
    this.detail = detail;
    this.code = detail.code;
    this.retryable = detail.retryable;
    this.category = detail.category;
  }
}

/**
 * Classifies Firebase Storage errors into structured metadata including whether a manual retry can reasonably succeed.
 */
export function classifyDmStorageErrorDetail(
  error: unknown,
  kind: 'media' | 'audio' | 'document' = 'media',
  options?: { isOnline?: boolean }
): DmStorageErrorDetail {
  const label = kind === 'audio' ? 'Voice message' : kind === 'document' ? 'Document' : 'Media';

  if (error instanceof DmStorageUploadError) {
    // Re-evaluate retry-limit-exceeded if the caller knows the device is actually online
    // (on Spark Free Plan, a missing Storage bucket often fails CORS preflight until retry limit).
    if (
      options?.isOnline === true &&
      error.detail.category === 'network' &&
      (error.detail.code || '').toLowerCase().includes('retry-limit-exceeded')
    ) {
      return {
        category: 'bucket_unavailable',
        code: error.detail.code,
        retryable: false,
        message: `${label} upload is currently unavailable: Firebase Storage could not be reached (bucket is not provisioned on the Spark Free Plan). Local preview remains available, and nothing was uploaded.`,
      };
    }
    return error.detail;
  }

  const rawCode = String((error as { code?: unknown } | null)?.code || '').trim();
  const code = rawCode.toLowerCase();
  const rawMsg = error instanceof Error ? error.message : String(error || '');
  const msg = rawMsg.toLowerCase();

  if (
    code.includes('bucket-not-found') ||
    code.includes('no-default-bucket') ||
    code.includes('project-not-found') ||
    code.includes('storage/unknown') ||
    msg.includes('storage/unknown') ||
    msg.includes('does not exist') ||
    msg.includes('no bucket') ||
    msg.includes('bucket not found') ||
    msg.includes('not provisioned') ||
    msg.includes('spark free plan') ||
    msg.includes('billing') ||
    msg.includes('cors') ||
    msg.includes('status 404') ||
    msg.includes('http 404')
  ) {
    return {
      category: 'bucket_unavailable',
      code: rawCode || undefined,
      retryable: false,
      message: `${label} upload is currently unavailable: Firebase Storage is not provisioned on the Spark Free Plan. Local preview remains available, and nothing was uploaded.`,
    };
  }

  if (
    code.includes('unauthorized') ||
    code.includes('unauthenticated') ||
    code.includes('permission-denied') ||
    msg.includes('storage permissions') ||
    msg.includes('permission')
  ) {
    return {
      category: 'permission_denied',
      code: rawCode || undefined,
      retryable: false,
      message: `${label} upload blocked by Firebase Storage permissions. Verify your sign-in and Storage rules (nothing was uploaded).`,
    };
  }

  if (code.includes('quota-exceeded') || msg.includes('quota')) {
    return {
      category: 'quota_exceeded',
      code: rawCode || undefined,
      retryable: false,
      message: `${label} upload stopped: Firebase Storage quota exceeded. Nothing was uploaded.`,
    };
  }

  if (code.includes('canceled') || msg.includes('cancel')) {
    return {
      category: 'cancelled',
      code: rawCode || undefined,
      retryable: false,
      message: `${label} upload cancelled.`,
    };
  }

  if (
    msg.includes('too large') ||
    msg.includes('unsupported') ||
    msg.includes('file type') ||
    msg.includes('must be under') ||
    msg.includes('please sign in')
  ) {
    return {
      category: 'validation',
      code: rawCode || undefined,
      retryable: false,
      message: rawMsg.trim() || `${label} file could not be validated for upload.`,
    };
  }

  if (code.includes('retry-limit-exceeded') && options?.isOnline === true) {
    return {
      category: 'bucket_unavailable',
      code: rawCode || undefined,
      retryable: false,
      message: `${label} upload is currently unavailable: Firebase Storage could not be reached (bucket is not provisioned on the Spark Free Plan). Local preview remains available, and nothing was uploaded.`,
    };
  }

  if (
    msg.includes('offline') ||
    msg.includes('network') ||
    msg.includes('failed to fetch') ||
    msg.includes('timeout') ||
    msg.includes('active internet') ||
    code.includes('retry-limit-exceeded')
  ) {
    return {
      category: 'network',
      code: rawCode || undefined,
      retryable: true,
      message: `${label} upload needs an active internet connection. Please retry when online.`,
    };
  }

  if (rawMsg.trim().length > 0) {
    const looksPermanent =
      msg.includes('unavailable') || msg.includes('not found') || msg.includes('not configured');
    return {
      category: 'unknown',
      code: rawCode || undefined,
      retryable: !looksPermanent,
      message: rawMsg.trim(),
    };
  }

  return {
    category: 'unknown',
    code: rawCode || undefined,
    retryable: false,
    message: `${label} upload is currently unavailable because cloud storage could not be reached.`,
  };
}

/**
 * Translates Firebase Storage errors into honest, user-friendly messages for the Spark Free Plan.
 */
export function classifyDmStorageError(error: unknown, kind: 'media' | 'audio' | 'document' = 'media'): string {
  return classifyDmStorageErrorDetail(error, kind).message;
}

export interface LiveChannelDirectoryEntry {
  id: string;
  ownerId?: string;
  name?: string;
  handle?: string;
  avatar?: string;
  verified?: boolean;
}

/**
 * Resolves the other DM participant using the live `channels` map while strictly
 * enforcing owner-ID isolation so one user's avatar can never bleed into another chat.
 * Accepts only safe HTTPS avatar URLs (blocks javascript:/data:/http:).
 */
export function resolveLiveParticipantProfile(
  conv: DmConversation,
  currentUserId: string,
  channels?: Record<string, LiveChannelDirectoryEntry> | null
): DmParticipantProfile | null {
  const base = getParticipantOtherThan(conv, currentUserId);
  if (!base) return null;

  const sanitizeAvatar = (raw?: string | null): string =>
    raw && isSafeMediaUrl(raw, false) ? raw.trim() : '';

  let matchedChannel: LiveChannelDirectoryEntry | null = null;
  if (channels && typeof channels === 'object') {
    // 1. Exact channelId match ONLY when ownerId is missing or explicitly equals base.uid
    if (base.channelId) {
      const byId = channels[base.channelId];
      if (byId && (!byId.ownerId || byId.ownerId === base.uid)) {
        matchedChannel = byId;
      }
    }
    // 2. Deterministic legacy channel key `channel-${uid}` if owner matches
    if (!matchedChannel) {
      const legacy = channels[`channel-${base.uid}`];
      if (legacy && (!legacy.ownerId || legacy.ownerId === base.uid)) {
        matchedChannel = legacy;
      }
    }
    // 3. Scan strictly for ownerId === base.uid
    if (!matchedChannel) {
      for (const ch of Object.values(channels)) {
        if (ch && ch.ownerId === base.uid) {
          matchedChannel = ch;
          break;
        }
      }
    }
  }

  const liveAvatar = sanitizeAvatar(matchedChannel?.avatar);
  const fallbackAvatar = sanitizeAvatar(base.avatar);

  return {
    uid: base.uid,
    channelId: matchedChannel?.id || base.channelId,
    name: matchedChannel?.name?.trim() || base.name,
    handle: matchedChannel?.handle?.trim() || base.handle,
    avatar: liveAvatar || fallbackAvatar,
    verified:
      matchedChannel?.verified !== undefined ? Boolean(matchedChannel.verified) : base.verified,
  };
}

export interface DmSafeLinkPreview {
  href: string;
  hostname: string;
  displayPath: string;
  isVioLink: boolean;
}

const DM_URL_MATCH_RE = /https:\/\/[^\s<>()"'\\]+/gi;

function isPrivateOrLoopbackHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!h) return true;
  if (h === 'localhost' || h === '::1' || h.endsWith('.local') || h.endsWith('.internal')) {
    return true;
  }
  const ipv4 = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
  }
  return false;
}

/**
 * Extracts up to 2 safe HTTPS link previews from DM message text without any
 * server fetch (zero SSRF risk, zero paid APIs). Blocks credentials-in-URL
 * phishing tricks, non-HTTPS schemes, and loopback/private/link-local hosts.
 */
export function extractSafeLinksFromText(text: string, maxLinks = 2): DmSafeLinkPreview[] {
  if (!text || typeof text !== 'string') return [];
  const matches = text.match(DM_URL_MATCH_RE);
  if (!matches) return [];

  const seen = new Set<string>();
  const results: DmSafeLinkPreview[] = [];

  for (const raw of matches) {
    const cleaned = raw.replace(/[.,;:!?)\]]+$/, '');
    try {
      const parsed = new URL(cleaned);
      if (parsed.protocol !== 'https:') continue;
      if (parsed.username || parsed.password) continue;
      if (isPrivateOrLoopbackHost(parsed.hostname)) continue;
      const href = parsed.toString();
      if (seen.has(href)) continue;
      seen.add(href);

      const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
      const rawPath = `${parsed.pathname}${parsed.search}`;
      const displayPath =
        rawPath && rawPath !== '/' ? rawPath.slice(0, 64) + (rawPath.length > 64 ? '…' : '') : '';
      const isVioLink =
        host === 'viostreaming.app' ||
        host.endsWith('.viostreaming.app') ||
        host.includes('viostreaming');

      results.push({ href, hostname: host, displayPath, isVioLink });
      if (results.length >= maxLinks) break;
    } catch {
      // skip malformed URLs
    }
  }
  return results;
}

export type DmMagicByteMatch =
  | 'jpeg'
  | 'png'
  | 'webp'
  | 'gif'
  | 'mp4_mov'
  | 'webm_mkv'
  | 'ogg'
  | 'wav'
  | 'mp3'
  | 'pdf'
  | 'ole_office'
  | 'zip_ooxml'
  | 'dangerous_executable'
  | 'dangerous_markup'
  | 'unknown';

function matchesPrefix(bytes: Uint8Array, sig: number[], offset = 0): boolean {
  if (bytes.length < offset + sig.length) return false;
  for (let i = 0; i < sig.length; i += 1) {
    if (bytes[offset + i] !== sig[i]) return false;
  }
  return true;
}

function asciiSlice(bytes: Uint8Array, start: number, end: number): string {
  if (bytes.length < end) return '';
  let out = '';
  for (let i = start; i < end; i += 1) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

/**
 * Inspects actual leading magic bytes of a file header to detect spoofed extensions
 * or MIME types (e.g., an executable, HTML page, or SVG disguised as `.jpg` or `.pdf`).
 */
export function inspectFileMagicBytes(bytes: Uint8Array): DmMagicByteMatch {
  if (!(bytes instanceof Uint8Array) || bytes.length === 0) return 'unknown';

  // Block Windows PE (MZ), Linux ELF, Mach-O, and shell scripts immediately
  if (matchesPrefix(bytes, [0x4d, 0x5a])) return 'dangerous_executable'; // MZ
  if (matchesPrefix(bytes, [0x7f, 0x45, 0x4c, 0x46])) return 'dangerous_executable'; // ELF
  if (
    matchesPrefix(bytes, [0xfe, 0xed, 0xfa, 0xce]) ||
    matchesPrefix(bytes, [0xfe, 0xed, 0xfa, 0xcf]) ||
    matchesPrefix(bytes, [0xcf, 0xfa, 0xed, 0xfe]) ||
    matchesPrefix(bytes, [0xca, 0xfe, 0xba, 0xbe])
  ) {
    return 'dangerous_executable';
  }
  if (matchesPrefix(bytes, [0x23, 0x21])) return 'dangerous_executable'; // #!

  // Block HTML, SVG, XML, and script markup disguised as media/documents
  const headText = asciiSlice(bytes, 0, Math.min(bytes.length, 160))
    .replace(/^\uFEFF/, '')
    .trimStart()
    .toLowerCase();
  if (
    headText.startsWith('<!doctype html') ||
    headText.startsWith('<html') ||
    headText.startsWith('<script') ||
    headText.startsWith('<svg') ||
    (headText.startsWith('<?xml') && headText.includes('<svg')) ||
    headText.startsWith('<?php')
  ) {
    return 'dangerous_markup';
  }

  // Images
  if (matchesPrefix(bytes, [0xff, 0xd8, 0xff])) return 'jpeg';
  if (matchesPrefix(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
  if (asciiSlice(bytes, 0, 6) === 'GIF87a' || asciiSlice(bytes, 0, 6) === 'GIF89a') return 'gif';
  if (asciiSlice(bytes, 0, 4) === 'RIFF' && asciiSlice(bytes, 8, 12) === 'WEBP') return 'webp';

  // Audio / Video
  if (asciiSlice(bytes, 4, 8) === 'ftyp') return 'mp4_mov';
  if (matchesPrefix(bytes, [0x1a, 0x45, 0xdf, 0xa3])) return 'webm_mkv';
  if (asciiSlice(bytes, 0, 4) === 'OggS') return 'ogg';
  if (asciiSlice(bytes, 0, 4) === 'RIFF' && asciiSlice(bytes, 8, 12) === 'WAVE') return 'wav';
  if (
    asciiSlice(bytes, 0, 3) === 'ID3' ||
    matchesPrefix(bytes, [0xff, 0xfb]) ||
    matchesPrefix(bytes, [0xff, 0xf3]) ||
    matchesPrefix(bytes, [0xff, 0xf2])
  ) {
    return 'mp3';
  }

  // Documents
  if (asciiSlice(bytes, 0, 5) === '%PDF-') return 'pdf';
  if (matchesPrefix(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) return 'ole_office';
  if (matchesPrefix(bytes, [0x50, 0x4b, 0x03, 0x04])) return 'zip_ooxml';

  return 'unknown';
}

const MIME_EXPECTED_MAGIC: Record<string, readonly DmMagicByteMatch[]> = {
  'image/jpeg': ['jpeg'],
  'image/png': ['png'],
  'image/webp': ['webp'],
  'image/gif': ['gif'],
  'video/mp4': ['mp4_mov'],
  'video/quicktime': ['mp4_mov'],
  'video/x-m4v': ['mp4_mov'],
  'video/webm': ['webm_mkv'],
  'audio/webm': ['webm_mkv'],
  'audio/mp4': ['mp4_mov'],
  'audio/mpeg': ['mp3'],
  'audio/ogg': ['ogg'],
  'audio/wav': ['wav'],
  'application/pdf': ['pdf'],
  'application/msword': ['ole_office'],
  'application/vnd.ms-excel': ['ole_office'],
  'application/vnd.ms-powerpoint': ['ole_office'],
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['zip_ooxml'],
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['zip_ooxml'],
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': ['zip_ooxml'],
};

/**
 * Verifies that a file's actual leading magic bytes match its declared MIME type
 * and contain no executable or active HTML/SVG/PHP payload signatures.
 */
export function validateDmFileContentSignature(
  bytes: Uint8Array,
  declaredMimeType: string
): { ok: true; detected: DmMagicByteMatch } | { ok: false; detected: DmMagicByteMatch; error: string } {
  const detected = inspectFileMagicBytes(bytes);
  if (detected === 'dangerous_executable') {
    return {
      ok: false,
      detected,
      error: 'Blocked file: executable or script signature detected.',
    };
  }
  if (detected === 'dangerous_markup') {
    return {
      ok: false,
      detected,
      error: 'Blocked file: active HTML, SVG, or script markup detected.',
    };
  }

  const normalizedMime = (declaredMimeType || '').toLowerCase().split(';')[0].trim();
  // Plain text / CSV have no fixed binary magic header; executable & markup checks above still apply.
  if (normalizedMime === 'text/plain' || normalizedMime === 'text/csv') {
    return { ok: true, detected };
  }

  const expected = MIME_EXPECTED_MAGIC[normalizedMime];
  if (!expected) {
    return {
      ok: false,
      detected,
      error: 'Unsupported file MIME type for signature verification.',
    };
  }
  if (!expected.includes(detected)) {
    return {
      ok: false,
      detected,
      error: `File content does not match declared type (${normalizedMime}).`,
    };
  }
  return { ok: true, detected };
}

/**
 * Merges paginated older messages, live real-time messages, and optimistic local messages
 * with strict deduplication by both `id` and `clientId`.
 * Live snapshot copies ALWAYS take precedence over older paginated snapshots so edits,
 * reactions, pins, and unsends never revert to stale cached versions.
 */
export function mergeConversationMessages(
  olderMessages: DmMessage[],
  liveMessages: DmMessage[],
  optimisticMessages: DmMessage[],
  currentUserId: string,
  now = Date.now()
): DmMessage[] {
  const byId = new Map<string, DmMessage>();
  // Insert older first, then live snapshot so live updates overwrite stale older copies.
  for (const m of olderMessages) {
    if (m?.id) byId.set(m.id, m);
  }
  for (const m of liveMessages) {
    if (m?.id) byId.set(m.id, m);
  }

  const confirmedClientIds = new Set<string>();
  const visibleConfirmed: DmMessage[] = [];
  for (const m of byId.values()) {
    if (m.clientId) confirmedClientIds.add(m.clientId);
    if (!m.deletedFor?.includes(currentUserId) && !isMessageExpired(m, now)) {
      visibleConfirmed.push(m);
    }
  }
  visibleConfirmed.sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));

  const seenOptimisticClientIds = new Set<string>();
  const visibleLocal: DmMessage[] = [];
  for (const m of optimisticMessages) {
    if (!m?.id) continue;
    if (byId.has(m.id)) continue;
    if (m.clientId && (confirmedClientIds.has(m.clientId) || seenOptimisticClientIds.has(m.clientId))) {
      continue;
    }
    if (isMessageExpired(m, now)) continue;
    if (m.clientId) seenOptimisticClientIds.add(m.clientId);
    visibleLocal.push(m);
  }
  visibleLocal.sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));

  return [...visibleConfirmed, ...visibleLocal];
}

/**
 * Returns an HTTPS-only avatar URL or falls back cleanly (blocks http:, javascript:, data:).
 */
export function resolveSafeAvatarUrl(url: string | undefined | null, fallbackUrl = ''): string {
  return isSafeMediaUrl(url, false) ? String(url).trim() : fallbackUrl;
}

/**
 * Converts raw Firestore errors (including serialized JSON from `handleFirestoreError`)
 * into clean, user-friendly messages without leaking email/UID/auth metadata to the UI.
 */
export function formatFriendlyDmError(
  error: unknown,
  fallback = 'Something went wrong. Please try again.'
): string {
  const rawMessage =
    error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  const trimmed = rawMessage.trim();
  let extracted = trimmed;
  let code = String((error as { code?: unknown } | null)?.code || '').toLowerCase();

  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsed = JSON.parse(trimmed) as { error?: unknown; code?: unknown };
      if (typeof parsed.error === 'string') extracted = parsed.error;
      if (typeof parsed.code === 'string') code = parsed.code.toLowerCase();
    } catch {
      // treat as regular message
    }
  }

  const lower = extracted.toLowerCase();
  if (
    code.includes('permission-denied') ||
    lower.includes('missing or insufficient permissions') ||
    lower.includes('permission-denied')
  ) {
    return 'You do not have permission to perform this action right now.';
  }
  if (code.includes('unauthenticated') || lower.includes('unauthenticated')) {
    return 'Please sign in again to continue.';
  }
  if (
    code.includes('unavailable') ||
    code.includes('deadline-exceeded') ||
    lower.includes('client is offline') ||
    lower.includes('backend didn\'t respond') ||
    lower.includes('network')
  ) {
    return 'Connection is weak right now. Please try again when online.';
  }
  if (code.includes('resource-exhausted') || lower.includes('quota')) {
    return 'Too many requests right now. Please wait a moment and retry.';
  }
  if (!extracted || extracted.startsWith('{')) {
    return fallback;
  }
  return extracted.slice(0, 220);
}

