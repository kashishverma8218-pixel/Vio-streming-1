import {
  CALL_STALE_RINGING_MS,
  CallMode,
  CallSessionDocument,
  CallStatus,
} from '../types/calls';

const ALLOWED_TRANSITIONS: Record<CallStatus, readonly CallStatus[]> = {
  ringing: ['accepted', 'rejected', 'missed', 'ended', 'failed'],
  accepted: ['ended', 'failed'],
  rejected: [],
  missed: [],
  ended: [],
  failed: [],
};

export function isValidCallTransition(from: CallStatus, to: CallStatus): boolean {
  if (from === to) return false;
  return ALLOWED_TRANSITIONS[from].includes(to);
}

export function isTerminalCallStatus(status: CallStatus): boolean {
  return status === 'rejected' || status === 'missed' || status === 'ended' || status === 'failed';
}

export function isCallStale(
  call: Pick<CallSessionDocument, 'status' | 'createdAt' | 'expiresAt'>,
  now = Date.now()
): boolean {
  if (call.status !== 'ringing') return false;
  if (typeof call.expiresAt === 'number' && call.expiresAt > 0 && now > call.expiresAt) {
    return true;
  }
  return now - call.createdAt > CALL_STALE_RINGING_MS;
}

export function formatCallDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hrs > 0) {
    return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
  }
  return `${pad(mins)}:${pad(secs)}`;
}

const REVERSE_TS_CEILING = 9_999_999_999_999;

export function generateCallId(conversationId: string, now = Date.now()): string {
  const safeConv = conversationId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
  const rand = Math.random().toString(36).slice(2, 10);
  // Zero-prefixed inverted timestamp ensures newest calls always sort FIRST under
  // Firestore's default ascending document ID order (even before legacy call_17... IDs).
  const rev = String(Math.max(0, REVERSE_TS_CEILING - now)).padStart(13, '0');
  return `call_0${rev}_${rand}_${safeConv.slice(-8)}`;
}

export function canStartCall(params: {
  callerId?: string | null;
  calleeId?: string | null;
  conversationId?: string | null;
  hasActiveCall: boolean;
  isBlocked: boolean;
  isOnline: boolean;
}): { ok: true } | { ok: false; reason: string } {
  if (!params.callerId) {
    return { ok: false, reason: 'Please sign in to place a call.' };
  }
  if (!params.calleeId || !params.conversationId) {
    return { ok: false, reason: 'Select a valid conversation before calling.' };
  }
  if (params.callerId === params.calleeId) {
    return { ok: false, reason: 'You cannot call your own account.' };
  }
  if (params.isBlocked) {
    return { ok: false, reason: 'Unblock this user before placing a call.' };
  }
  if (!params.isOnline) {
    return { ok: false, reason: 'You appear to be offline. Reconnect to place a call.' };
  }
  if (params.hasActiveCall) {
    return { ok: false, reason: 'You are already in another call.' };
  }
  return { ok: true };
}

export function shouldSurfaceIncomingCall(params: {
  call: CallSessionDocument;
  currentUserId: string;
  activeCallId: string | null;
  blockedUserIds: Set<string>;
  callPrivacySetting?: 'everyone' | 'following' | 'none';
  isCallerFollowed?: boolean;
  isConversationCallMuted?: boolean;
  now?: number;
}): 'ring' | 'busy' | 'ignore' {
  const {
    call,
    currentUserId,
    activeCallId,
    blockedUserIds,
    callPrivacySetting = 'everyone',
    isCallerFollowed = false,
    isConversationCallMuted = false,
    now = Date.now(),
  } = params;
  if (call.calleeId !== currentUserId) return 'ignore';
  if (call.callerId === currentUserId) return 'ignore';
  if (call.status !== 'ringing') return 'ignore';
  if (isCallStale(call, now)) return 'ignore';
  if (blockedUserIds.has(call.callerId)) return 'ignore';
  if (isConversationCallMuted) return 'ignore';
  if (callPrivacySetting === 'none') return 'ignore';
  if (callPrivacySetting === 'following' && !isCallerFollowed) return 'ignore';
  if (activeCallId && activeCallId !== call.id) return 'busy';
  return 'ring';
}

export function getCallErrorMessage(err: unknown, mode: CallMode): string {
  const raw = err as { name?: string; message?: string; code?: string } | null;
  const name = raw?.name || '';
  const code = raw?.code || '';
  const msg = raw?.message || '';

  if (code === 'permission-denied' || /Missing or insufficient permissions/i.test(msg)) {
    return 'Call signaling rules are not yet enabled on Firestore. Please approve and deploy the proposed call rules first.';
  }
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return mode === 'video'
      ? 'Camera and microphone access was denied. Enable permissions in your browser or Android app settings.'
      : 'Microphone access was denied. Enable microphone permission in your browser or Android app settings.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return mode === 'video'
      ? 'No camera or microphone was found on this device.'
      : 'No microphone was found on this device.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Your camera or microphone is currently in use by another app.';
  }
  if (name === 'OverconstrainedError') {
    return 'The requested camera mode is not supported on this device.';
  }
  if (msg) return msg;
  return 'Unable to connect the call. Please check your connection and try again.';
}

/**
 * Public STUN fallback only — NEVER place private TURN credentials in frontend code.
 * Production TURN relays must be configured on the server via environment variables
 * and fetched from GET /api/rtc/ice-servers.
 */
export function buildDefaultIceServers(): RTCIceServer[] {
  return [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun3.l.google.com:19302' },
  ];
}

/**
 * Checks whether the callee genuinely follows the caller using authenticated
 * `followers` document creator IDs (channel ID or owner UID). Fails closed (`false`).
 */
export function isCallerFollowedByUser(
  call: Pick<CallSessionDocument, 'callerId' | 'callerProfile'>,
  followedIds: ReadonlySet<string> | null | undefined
): boolean {
  if (!followedIds || followedIds.size === 0) return false;
  if (call.callerId && followedIds.has(call.callerId)) return true;
  const channelId = call.callerProfile?.channelId?.trim();
  if (channelId && followedIds.has(channelId)) return true;
  if (call.callerId && followedIds.has(`channel-${call.callerId}`)) return true;
  return false;
}

const ALLOWED_ICE_SCHEMES = ['stun:', 'stuns:', 'turn:', 'turns:'];
const MAX_SDP_BYTES = 65_536;
const MAX_ICE_CANDIDATE_CHARS = 4_096;

/**
 * Filters ICE server entries to safe WebRTC schemes only (stun/stuns/turn/turns)
 * and caps the list length to prevent untrusted server configuration injection.
 */
export function validateIceServers(input: unknown): RTCIceServer[] {
  if (!Array.isArray(input)) return [];
  const valid: RTCIceServer[] = [];
  for (const entry of input) {
    if (!entry || typeof entry !== 'object') continue;
    const raw = entry as { urls?: unknown; username?: unknown; credential?: unknown };
    const urlsList = typeof raw.urls === 'string'
      ? [raw.urls]
      : Array.isArray(raw.urls)
        ? raw.urls.filter((u): u is string => typeof u === 'string')
        : [];
    const safeUrls = urlsList
      .map((u) => u.trim())
      .filter((u) => {
        const lower = u.toLowerCase();
        return u.length > 5 && u.length <= 256 && ALLOWED_ICE_SCHEMES.some((p) => lower.startsWith(p));
      });
    if (safeUrls.length === 0) continue;
    const server: RTCIceServer = { urls: safeUrls.length === 1 ? safeUrls[0] : safeUrls };
    if (typeof raw.username === 'string' && raw.username.length <= 256) {
      server.username = raw.username;
    }
    if (typeof raw.credential === 'string' && raw.credential.length <= 512) {
      server.credential = raw.credential;
    }
    valid.push(server);
    if (valid.length >= 12) break;
  }
  return valid;
}

export function isValidSdpDescription(
  desc: unknown,
  expectedType: 'offer' | 'answer'
): desc is RTCSessionDescriptionInit {
  if (!desc || typeof desc !== 'object') return false;
  const d = desc as { type?: unknown; sdp?: unknown };
  if (d.type !== expectedType) return false;
  if (typeof d.sdp !== 'string' || d.sdp.length === 0 || d.sdp.length > MAX_SDP_BYTES) return false;
  if (d.sdp.includes('\u0000')) return false;
  return d.sdp.includes('v=0') && d.sdp.includes('m=');
}

export function isValidIceCandidatePayload(candidate: unknown): candidate is RTCIceCandidateInit {
  if (!candidate || typeof candidate !== 'object') return false;
  const c = candidate as { candidate?: unknown };
  if (
    typeof c.candidate !== 'string' ||
    c.candidate.length === 0 ||
    c.candidate.length > MAX_ICE_CANDIDATE_CHARS ||
    c.candidate.includes('\u0000')
  ) {
    return false;
  }
  return c.candidate.startsWith('candidate:');
}
