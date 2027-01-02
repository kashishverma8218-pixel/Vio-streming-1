import { CallSessionDocument } from '../../types/calls';
import { DmMessage } from '../../types/messages';

export type DmChatThemeId =
  | 'vio_classic'
  | 'electric_cyan'
  | 'sage_calm'
  | 'rose_quartz'
  | 'royal_aurora'
  | 'midnight_navy'
  | 'light_minimal'
  | 'sunset_pulse'
  | 'custom';

export interface DmChatTheme {
  id: DmChatThemeId;
  name: string;
  description: string;
  gradientClass: string;
  swatchStyle: string;
  accentHex: string;
  headerTintClass: string;
  threadBgClass: string;
  incomingBubbleClass: string;
}

export const DM_CHAT_THEMES: readonly DmChatTheme[] = [
  {
    id: 'vio_classic',
    name: 'VIO Classic',
    description: 'Clean Royal Blue',
    gradientClass: 'bg-[#155EEF] text-white',
    swatchStyle: 'linear-gradient(135deg, #155EEF 0%, #3B7BFF 100%)',
    accentHex: '#155EEF',
    headerTintClass: '',
    threadBgClass: 'bg-[var(--bg)]',
    incomingBubbleClass: 'bg-[var(--surface)] text-[var(--ink)] border border-[var(--border-subtle)]/70',
  },
  {
    id: 'electric_cyan',
    name: 'Ocean',
    description: 'Calm Blue & Teal',
    gradientClass: 'bg-[#0E7490] text-white',
    swatchStyle: 'linear-gradient(135deg, #155EEF 0%, #00B8D4 100%)',
    accentHex: '#0E7490',
    headerTintClass: '',
    threadBgClass: 'bg-cyan-50/45 dark:bg-[#08151B]',
    incomingBubbleClass: 'bg-white dark:bg-[#10222A] text-[var(--ink)] border border-cyan-500/15',
  },
  {
    id: 'sage_calm',
    name: 'Sage',
    description: 'Soft Forest Green',
    gradientClass: 'bg-[#2F6F5E] text-white',
    swatchStyle: 'linear-gradient(135deg, #2F6F5E 0%, #569B86 100%)',
    accentHex: '#2F6F5E',
    headerTintClass: '',
    threadBgClass: 'bg-emerald-50/40 dark:bg-[#0A1512]',
    incomingBubbleClass: 'bg-white dark:bg-[#12221D] text-[var(--ink)] border border-emerald-600/15',
  },
  {
    id: 'rose_quartz',
    name: 'Rose',
    description: 'Muted Warm Berry',
    gradientClass: 'bg-[#BE3B69] text-white',
    swatchStyle: 'linear-gradient(135deg, #BE3B69 0%, #E07A9A 100%)',
    accentHex: '#BE3B69',
    headerTintClass: '',
    threadBgClass: 'bg-rose-50/45 dark:bg-[#180E13]',
    incomingBubbleClass: 'bg-white dark:bg-[#24151C] text-[var(--ink)] border border-rose-500/15',
  },
  {
    id: 'royal_aurora',
    name: 'Violet',
    description: 'VIO Purple & Indigo',
    gradientClass: 'bg-[#6333E5] text-white',
    swatchStyle: 'linear-gradient(135deg, #5238D9 0%, #7B52FF 100%)',
    accentHex: '#6333E5',
    headerTintClass: '',
    threadBgClass: 'bg-violet-50/45 dark:bg-[#100D1D]',
    incomingBubbleClass: 'bg-white dark:bg-[#19152B] text-[var(--ink)] border border-violet-500/15',
  },
  {
    id: 'midnight_navy',
    name: 'Dark Navy',
    description: 'Deep VIO Navy',
    gradientClass: 'bg-[#1E293B] text-white',
    swatchStyle: 'linear-gradient(135deg, #080D1C 0%, #24344D 100%)',
    accentHex: '#080D1C',
    headerTintClass: '',
    threadBgClass: 'bg-[#0C1324] text-[#F5F7FC]',
    incomingBubbleClass: 'bg-[#161F36] text-[#F5F7FC] border border-white/10',
  },
  {
    id: 'light_minimal',
    name: 'Light',
    description: 'Crisp Bright Slate',
    gradientClass: 'bg-[#0F172A] text-white',
    swatchStyle: 'linear-gradient(135deg, #F8FAFC 0%, #CBD5E1 100%)',
    accentHex: '#334155',
    headerTintClass: '',
    threadBgClass: 'bg-[#F8FAFC] text-[#0B0F1A]',
    incomingBubbleClass: 'bg-white text-[#0B0F1A] border border-slate-200 shadow-2xs',
  },
  {
    id: 'sunset_pulse',
    name: 'Terracotta',
    description: 'Warm Amber & Coral',
    gradientClass: 'bg-[#C2410C] text-white',
    swatchStyle: 'linear-gradient(135deg, #C2410C 0%, #EA580C 100%)',
    accentHex: '#C2410C',
    headerTintClass: '',
    threadBgClass: 'bg-orange-50/45 dark:bg-[#170F0B]',
    incomingBubbleClass: 'bg-white dark:bg-[#231711] text-[var(--ink)] border border-orange-500/15',
  },
  {
    id: 'custom',
    name: 'Custom',
    description: 'Your Accent Color',
    gradientClass: 'bg-[#155EEF] text-white',
    swatchStyle: 'conic-gradient(#155EEF, #713BFF, #00CFE8, #155EEF)',
    accentHex: '#155EEF',
    headerTintClass: '',
    threadBgClass: 'bg-[var(--bg)]',
    incomingBubbleClass: 'bg-[var(--surface)] text-[var(--ink)] border border-[var(--border-subtle)]/70',
  },
] as const;

export const DM_CUSTOM_THEME_SWATCHES: readonly string[] = [
  '#155EEF',
  '#713BFF',
  '#00CFE8',
  '#0F766E',
  '#BE3B69',
  '#B45309',
  '#4338CA',
  '#1E293B',
];

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function isValidHexColor(hex?: string | null): hex is string {
  return typeof hex === 'string' && HEX_COLOR_RE.test(hex.trim());
}

export function getReadableTextColor(hex: string): '#FFFFFF' | '#080D1C' {
  if (!isValidHexColor(hex)) return '#FFFFFF';
  const clean = hex.trim().slice(1);
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.62 ? '#080D1C' : '#FFFFFF';
}

export const DM_STICKER_LIST: readonly string[] = [
  '❤️',
  '🔥',
  '😂',
  '😍',
  '🙌',
  '💯',
  '🎬',
  '✨',
  '🥳',
  '🤩',
  '😎',
  '👏',
  '💜',
  '💙',
  '🫶',
  '🚀',
];

export type DisappearingMode = 'off' | '24h' | '7d' | '30d';
export type DmInboxFilter = 'all' | 'unread' | 'unanswered';

export const DM_DISAPPEARING_OPTIONS: readonly {
  id: DisappearingMode;
  label: string;
  shortLabel: string;
  durationMs: number | null;
  serverRuleSupported: boolean;
}[] = [
  { id: 'off', label: 'Off', shortLabel: 'Off', durationMs: null, serverRuleSupported: true },
  { id: '24h', label: '24 hours', shortLabel: '24h', durationMs: 24 * 60 * 60 * 1000, serverRuleSupported: true },
  { id: '7d', label: '7 days', shortLabel: '7d', durationMs: 7 * 24 * 60 * 60 * 1000, serverRuleSupported: true },
  { id: '30d', label: '30 days', shortLabel: '30d', durationMs: 30 * 24 * 60 * 60 * 1000, serverRuleSupported: false },
];

export function getDisappearingDurationMs(mode: DisappearingMode): number | null {
  return DM_DISAPPEARING_OPTIONS.find((o) => o.id === mode)?.durationMs ?? null;
}

export interface LocalDmNote {
  text: string;
  updatedAt: number;
}

export const DM_LOCAL_NOTE_MAX_LENGTH = 60;
export const DM_LOCAL_NOTE_TTL_MS = 24 * 60 * 60 * 1000;
const DM_DRAFT_MAX_LENGTH = 2000;

export interface DmSharedLink {
  id: string;
  url: string;
  host: string;
  messageText: string;
  senderId: string;
  createdAt: number;
}

export type DmTimelineItem =
  | { kind: 'message'; id: string; createdAt: number; message: DmMessage }
  | { kind: 'call'; id: string; createdAt: number; call: CallSessionDocument };

export interface CallCardDisplay {
  direction: 'outgoing' | 'incoming';
  mode: 'audio' | 'video';
  title: string;
  subtitle: string;
  isMissed: boolean;
  canCallBack: boolean;
  durationSec: number;
}

const THEME_STORAGE_PREFIX = 'vio_dm_theme_';
const THEME_CUSTOM_STORAGE_PREFIX = 'vio_dm_theme_custom_';
const DISAPPEARING_STORAGE_PREFIX = 'vio_dm_disappear_';
const RESTRICTED_STORAGE_PREFIX = 'vio_dm_restricted_';
const DRAFTS_STORAGE_PREFIX = 'vio_dm_drafts_';
const LOCAL_NOTE_STORAGE_PREFIX = 'vio_dm_local_note_';

export function getDmChatTheme(themeId?: string | null, customHex?: string | null): DmChatTheme {
  const base = DM_CHAT_THEMES.find((t) => t.id === themeId) || DM_CHAT_THEMES[0];
  if (base.id === 'custom' && isValidHexColor(customHex)) {
    const cleanHex = customHex.trim().toUpperCase();
    return {
      ...base,
      accentHex: cleanHex,
      swatchStyle: `linear-gradient(135deg, ${cleanHex} 0%, ${cleanHex}CC 100%)`,
    };
  }
  return base;
}

export function loadChatThemeId(conversationId: string): DmChatThemeId {
  try {
    const raw = localStorage.getItem(`${THEME_STORAGE_PREFIX}${conversationId}`);
    if (DM_CHAT_THEMES.some((t) => t.id === raw)) return raw as DmChatThemeId;
  } catch {
    // storage unavailable
  }
  return 'vio_classic';
}

export function saveChatThemeId(conversationId: string, themeId: DmChatThemeId): void {
  try {
    localStorage.setItem(`${THEME_STORAGE_PREFIX}${conversationId}`, themeId);
  } catch {
    // storage unavailable
  }
}

export function loadCustomChatThemeColor(conversationId: string): string {
  try {
    const raw = localStorage.getItem(`${THEME_CUSTOM_STORAGE_PREFIX}${conversationId}`);
    if (isValidHexColor(raw)) return raw.trim().toUpperCase();
  } catch {
    // storage unavailable
  }
  return '#155EEF';
}

export function saveCustomChatThemeColor(conversationId: string, hex: string): void {
  if (!isValidHexColor(hex)) return;
  try {
    localStorage.setItem(`${THEME_CUSTOM_STORAGE_PREFIX}${conversationId}`, hex.trim().toUpperCase());
  } catch {
    // storage unavailable
  }
}

export function loadDisappearingSetting(conversationId: string): DisappearingMode {
  try {
    const raw = localStorage.getItem(`${DISAPPEARING_STORAGE_PREFIX}${conversationId}`);
    if (raw === '24h' || raw === '7d' || raw === '30d' || raw === 'off') return raw;
  } catch {
    // storage unavailable
  }
  return 'off';
}

export function saveDisappearingSetting(conversationId: string, mode: DisappearingMode): void {
  try {
    localStorage.setItem(`${DISAPPEARING_STORAGE_PREFIX}${conversationId}`, mode);
  } catch {
    // storage unavailable
  }
}

export function loadRestrictedUserIds(ownerUid: string): Set<string> {
  try {
    const raw = localStorage.getItem(`${RESTRICTED_STORAGE_PREFIX}${ownerUid}`);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return new Set(parsed.filter((v): v is string => typeof v === 'string' && v.length > 0));
    }
  } catch {
    // ignore malformed local value
  }
  return new Set();
}

export function saveRestrictedUserIds(ownerUid: string, ids: Set<string>): void {
  try {
    localStorage.setItem(`${RESTRICTED_STORAGE_PREFIX}${ownerUid}`, JSON.stringify(Array.from(ids)));
  } catch {
    // storage unavailable
  }
}

export function loadAllDmDrafts(ownerUid: string): Record<string, string> {
  if (!ownerUid) return {};
  try {
    const raw = localStorage.getItem(`${DRAFTS_STORAGE_PREFIX}${ownerUid}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const cleaned: Record<string, string> = {};
      for (const [convId, value] of Object.entries(parsed)) {
        if (typeof value === 'string' && value.trim().length > 0) {
          cleaned[convId] = value.slice(0, DM_DRAFT_MAX_LENGTH);
        }
      }
      return cleaned;
    }
  } catch {
    // ignore malformed storage value
  }
  return {};
}

export function loadDmDraft(ownerUid: string, conversationId: string): string {
  if (!ownerUid || !conversationId) return '';
  return loadAllDmDrafts(ownerUid)[conversationId] || '';
}

export function saveDmDraft(ownerUid: string, conversationId: string, text: string): Record<string, string> {
  if (!ownerUid || !conversationId) return {};
  const next = loadAllDmDrafts(ownerUid);
  const capped = text.slice(0, DM_DRAFT_MAX_LENGTH);
  if (capped.trim().length === 0) {
    delete next[conversationId];
  } else {
    next[conversationId] = capped;
  }
  try {
    if (Object.keys(next).length === 0) {
      localStorage.removeItem(`${DRAFTS_STORAGE_PREFIX}${ownerUid}`);
    } else {
      localStorage.setItem(`${DRAFTS_STORAGE_PREFIX}${ownerUid}`, JSON.stringify(next));
    }
  } catch {
    // storage unavailable
  }
  return next;
}

export function clearDmDraft(ownerUid: string, conversationId: string): Record<string, string> {
  return saveDmDraft(ownerUid, conversationId, '');
}

export function loadLocalDmNote(ownerUid: string, now = Date.now()): LocalDmNote | null {
  if (!ownerUid) return null;
  try {
    const raw = localStorage.getItem(`${LOCAL_NOTE_STORAGE_PREFIX}${ownerUid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LocalDmNote>;
    if (
      typeof parsed?.text !== 'string' ||
      typeof parsed?.updatedAt !== 'number' ||
      !Number.isFinite(parsed.updatedAt)
    ) {
      return null;
    }
    const clean = parsed.text.trim().slice(0, DM_LOCAL_NOTE_MAX_LENGTH);
    if (!clean || now - parsed.updatedAt > DM_LOCAL_NOTE_TTL_MS) {
      localStorage.removeItem(`${LOCAL_NOTE_STORAGE_PREFIX}${ownerUid}`);
      return null;
    }
    return { text: clean, updatedAt: parsed.updatedAt };
  } catch {
    return null;
  }
}

export function saveLocalDmNote(
  ownerUid: string,
  text: string,
  now = Date.now()
): LocalDmNote | null {
  if (!ownerUid) return null;
  const clean = text.replace(/\s+/g, ' ').trim().slice(0, DM_LOCAL_NOTE_MAX_LENGTH);
  try {
    if (!clean) {
      localStorage.removeItem(`${LOCAL_NOTE_STORAGE_PREFIX}${ownerUid}`);
      return null;
    }
    const note: LocalDmNote = { text: clean, updatedAt: now };
    localStorage.setItem(`${LOCAL_NOTE_STORAGE_PREFIX}${ownerUid}`, JSON.stringify(note));
    return note;
  } catch {
    return clean ? { text: clean, updatedAt: now } : null;
  }
}

export function matchesDmInboxFilter(
  conv: {
    unreadCounts?: Record<string, number>;
    lastMessageSenderId?: string;
    lastMessageAt?: number;
  },
  currentUserId: string,
  filter: DmInboxFilter
): boolean {
  if (filter === 'all') return true;
  if (filter === 'unread') {
    return (conv.unreadCounts?.[currentUserId] || 0) > 0;
  }
  return Boolean(
    conv.lastMessageAt &&
      conv.lastMessageSenderId &&
      conv.lastMessageSenderId !== currentUserId
  );
}

export function getShortDisplayName(name: string, maxLen = 12): string {
  const first = (name || '').trim().split(/\s+/)[0] || 'User';
  return first.length > maxLen ? `${first.slice(0, maxLen - 1)}…` : first;
}

export const DM_NOTE_QUICK_CHIPS: readonly string[] = [
  '🎬 Editing',
  '🎧 Chilling',
  '🔥 New drop',
  '☕ Break',
  '💬 Free to chat',
  '🚀 Working',
];

const PINNED_STORAGE_PREFIX = 'vio_dm_pinned_';
const PINNED_LIST_STORAGE_PREFIX = 'vio_dm_pinned_list_';

export function loadPinnedMessageIds(conversationId: string): string[] {
  if (!conversationId) return [];
  try {
    const raw = localStorage.getItem(`${PINNED_LIST_STORAGE_PREFIX}${conversationId}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter((v): v is string => typeof v === 'string' && v.trim().length > 0).slice(0, 20);
      }
    }
    const legacy = localStorage.getItem(`${PINNED_STORAGE_PREFIX}${conversationId}`);
    if (legacy && legacy.trim().length > 0) return [legacy.trim()];
  } catch {
    // ignore malformed value
  }
  return [];
}

export function savePinnedMessageIds(conversationId: string, messageIds: string[]): void {
  if (!conversationId) return;
  const deduped = Array.from(new Set(messageIds.map((id) => id.trim()).filter(Boolean))).slice(0, 20);
  try {
    if (deduped.length === 0) {
      localStorage.removeItem(`${PINNED_LIST_STORAGE_PREFIX}${conversationId}`);
      localStorage.removeItem(`${PINNED_STORAGE_PREFIX}${conversationId}`);
    } else {
      localStorage.setItem(`${PINNED_LIST_STORAGE_PREFIX}${conversationId}`, JSON.stringify(deduped));
      localStorage.setItem(`${PINNED_STORAGE_PREFIX}${conversationId}`, deduped[0]);
    }
  } catch {
    // storage unavailable
  }
}

export function loadPinnedMessageId(conversationId: string): string | null {
  return loadPinnedMessageIds(conversationId)[0] || null;
}

export function savePinnedMessageId(conversationId: string, messageId: string | null): void {
  savePinnedMessageIds(conversationId, messageId ? [messageId] : []);
}

export function loadAllChatThemeIds(conversationIds: string[]): Record<string, DmChatThemeId> {
  const map: Record<string, DmChatThemeId> = {};
  for (const id of conversationIds) {
    const loaded = loadChatThemeId(id);
    if (loaded !== 'vio_classic') map[id] = loaded;
  }
  return map;
}

/**
 * Conflict-safe shallow merge for draft/theme maps favoring non-empty remote values
 * when the local device doesn't have a newer active edit.
 */
export function mergeStringRecord(
  localMap: Record<string, string>,
  remoteMap: Record<string, string> | undefined,
  preferRemote = true
): Record<string, string> {
  if (!remoteMap || typeof remoteMap !== 'object') return { ...localMap };
  if (preferRemote) {
    return { ...localMap, ...remoteMap };
  }
  return { ...remoteMap, ...localMap };
}

export function formatExactTimestamp(ts: number): string {
  try {
    return new Date(ts).toLocaleString([], {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function startOfLocalDay(ts: number): number {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function shouldShowDateSeparator(prevTs: number | null | undefined, currTs: number): boolean {
  if (!prevTs) return true;
  return startOfLocalDay(prevTs) !== startOfLocalDay(currTs);
}

export function formatDateSeparator(ts: number, now = Date.now()): string {
  const dayStart = startOfLocalDay(ts);
  const todayStart = startOfLocalDay(now);
  const diffDays = Math.round((todayStart - dayStart) / 86_400_000);
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  const target = new Date(ts);
  const sameYear = target.getFullYear() === new Date(now).getFullYear();
  if (diffDays > 1 && diffDays < 7) {
    return target.toLocaleDateString(undefined, { weekday: 'long' });
  }
  return target.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
}

const SAFE_URL_RE = /https?:\/\/[^\s<>"{}|\\^`[\]]+/gi;

function trimTrailingPunctuation(raw: string): string {
  return raw.replace(/[),.;!?]+$/, '');
}

export function extractSharedLinksFromMessages(messages: DmMessage[]): DmSharedLink[] {
  const links: DmSharedLink[] = [];
  const seen = new Set<string>();
  for (const msg of messages) {
    if (msg.unsent || !msg.text) continue;
    const matches = msg.text.match(SAFE_URL_RE);
    if (!matches) continue;
    for (const raw of matches) {
      const cleaned = trimTrailingPunctuation(raw);
      try {
        const parsed = new URL(cleaned);
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') continue;
        const normalized = parsed.toString();
        const key = `${msg.id}_${normalized}`;
        if (seen.has(key)) continue;
        seen.add(key);
        links.push({
          id: key,
          url: normalized,
          host: parsed.hostname.replace(/^www\./i, ''),
          messageText: msg.text.slice(0, 140),
          senderId: msg.senderId,
          createdAt: msg.createdAt,
        });
      } catch {
        // skip invalid URLs
      }
    }
  }
  return links.sort((a, b) => b.createdAt - a.createdAt);
}

export function formatRecordingSeconds(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatCallCardMeta(
  call: CallSessionDocument,
  currentUserId: string
): CallCardDisplay {
  const isOutgoing = call.callerId === currentUserId;
  const modeLabel = call.mode === 'video' ? 'Video call' : 'Audio call';
  const durationSec =
    call.answeredAt && call.endedAt && call.endedAt > call.answeredAt
      ? Math.floor((call.endedAt - call.answeredAt) / 1000)
      : 0;

  const isMissed =
    call.status === 'missed' ||
    call.status === 'rejected' ||
    call.status === 'failed' ||
    call.endReason === 'missed' ||
    call.endReason === 'rejected' ||
    call.endReason === 'cancelled' ||
    call.endReason === 'busy' ||
    (call.status === 'ended' && !call.answeredAt);

  if (call.status === 'ringing') {
    return {
      direction: isOutgoing ? 'outgoing' : 'incoming',
      mode: call.mode,
      title: isOutgoing ? `Calling (${modeLabel})` : `Incoming ${modeLabel}`,
      subtitle: 'Ringing...',
      isMissed: false,
      canCallBack: false,
      durationSec: 0,
    };
  }

  if (call.status === 'accepted') {
    return {
      direction: isOutgoing ? 'outgoing' : 'incoming',
      mode: call.mode,
      title: `${modeLabel} in progress`,
      subtitle: 'Connected',
      isMissed: false,
      canCallBack: false,
      durationSec,
    };
  }

  if (isMissed) {
    const wasDeclined = call.status === 'rejected' || call.endReason === 'rejected';
    const wasFailed = call.status === 'failed' || call.endReason === 'network_error';
    const title = wasFailed
      ? `${modeLabel} failed`
      : isOutgoing
      ? wasDeclined
        ? `${modeLabel} declined`
        : call.endReason === 'busy'
        ? 'Line busy'
        : `No answer · ${modeLabel}`
      : `Missed ${call.mode === 'video' ? 'video' : 'audio'} call`;
    const subtitle = wasFailed
      ? 'Connection lost · Tap to retry'
      : wasDeclined
      ? 'Tap to call back'
      : isOutgoing
      ? 'Recipient did not answer'
      : 'Tap to call back';
    return {
      direction: isOutgoing ? 'outgoing' : 'incoming',
      mode: call.mode,
      title,
      subtitle,
      isMissed: true,
      canCallBack: true,
      durationSec: 0,
    };
  }

  const mm = Math.floor(durationSec / 60);
  const ss = durationSec % 60;
  const durLabel =
    durationSec >= 60 ? `${mm}m ${ss}s` : durationSec > 0 ? `${ss}s` : 'Ended';

  return {
    direction: isOutgoing ? 'outgoing' : 'incoming',
    mode: call.mode,
    title: `${isOutgoing ? 'Outgoing' : 'Incoming'} ${modeLabel.toLowerCase()}`,
    subtitle: durLabel,
    isMissed: false,
    canCallBack: true,
    durationSec,
  };
}

export function buildDmTimelineItems(
  messages: DmMessage[],
  calls: CallSessionDocument[]
): DmTimelineItem[] {
  const items: DmTimelineItem[] = [
    ...messages.map((message) => ({
      kind: 'message' as const,
      id: `m_${message.id}`,
      createdAt: message.createdAt,
      message,
    })),
    ...calls.map((call) => ({
      kind: 'call' as const,
      id: `c_${call.id}`,
      createdAt: call.createdAt,
      call,
    })),
  ];
  items.sort((a, b) => a.createdAt - b.createdAt);
  return items;
}

export function isSingleEmojiMessage(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 10) return false;
  return /^(?:\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*){1,2}$/u.test(trimmed);
}

export type MicPermissionErrorKind =
  | 'unsupported'
  | 'insecure'
  | 'dismissed'
  | 'denied'
  | 'unavailable'
  | 'busy'
  | 'empty'
  | 'unknown';

export interface MicPermissionErrorDetail {
  kind: MicPermissionErrorKind;
  title: string;
  message: string;
  canRetry: boolean;
  showSettingsHint: boolean;
}

export function classifyMicPermissionError(
  err: unknown,
  options?: {
    permissionState?: 'granted' | 'prompt' | 'denied' | 'unknown';
    attemptCount?: number;
  }
): MicPermissionErrorDetail {
  const rawName = String((err as { name?: unknown } | null)?.name || '');
  const rawMessage =
    err instanceof Error ? err.message : typeof err === 'string' ? err : String(err || '');
  const msgLower = rawMessage.toLowerCase();
  const permState = options?.permissionState ?? 'unknown';
  const attempts = options?.attemptCount ?? 0;

  if (rawName === 'UnsupportedBrowserError' || msgLower.includes('not supported')) {
    return {
      kind: 'unsupported',
      title: 'Voice recording unavailable',
      message:
        'This browser or device does not support microphone recording (MediaDevices / MediaRecorder).',
      canRetry: false,
      showSettingsHint: false,
    };
  }

  if (
    rawName === 'SecurityError' ||
    msgLower.includes('secure context') ||
    msgLower.includes('https')
  ) {
    return {
      kind: 'insecure',
      title: 'Secure connection required',
      message:
        'Microphone recording requires HTTPS or a trusted Android app origin. Open VIO Streaming over HTTPS and try again.',
      canRetry: false,
      showSettingsHint: false,
    };
  }

  if (rawName === 'NotAllowedError' || rawName === 'PermissionDeniedError') {
    const looksDismissed =
      msgLower.includes('dismissed') ||
      msgLower.includes('canceled') ||
      msgLower.includes('cancelled') ||
      (permState === 'prompt' && !msgLower.includes('system') && attempts <= 1);

    if (looksDismissed && permState !== 'denied') {
      return {
        kind: 'dismissed',
        title: 'Microphone prompt dismissed',
        message:
          'You closed the microphone permission dialog before choosing Allow. Tap Retry when you are ready to record.',
        canRetry: true,
        showSettingsHint: false,
      };
    }

    return {
      kind: 'denied',
      title: 'Microphone access blocked',
      message:
        'Microphone permission is denied. Enable Microphone in your browser Site settings or Android App info → Permissions → Microphone, then tap Retry.',
      canRetry: attempts < 3,
      showSettingsHint: true,
    };
  }

  if (
    rawName === 'NotFoundError' ||
    rawName === 'DevicesNotFoundError' ||
    rawName === 'OverconstrainedError'
  ) {
    return {
      kind: 'unavailable',
      title: 'No microphone available',
      message:
        'No working microphone was detected on this device. Connect or enable a microphone and try again.',
      canRetry: true,
      showSettingsHint: false,
    };
  }

  if (
    rawName === 'NotReadableError' ||
    rawName === 'TrackStartError' ||
    rawName === 'AbortError'
  ) {
    return {
      kind: 'busy',
      title: 'Microphone is busy',
      message:
        'Another app, call, or tab is currently using the microphone. Close it and tap Retry.',
      canRetry: true,
      showSettingsHint: false,
    };
  }

  if (rawName === 'EmptyAudioError') {
    return {
      kind: 'empty',
      title: 'No audio captured',
      message:
        'No audio was recorded. Hold on a moment after tapping Record and make sure the microphone is not muted.',
      canRetry: true,
      showSettingsHint: false,
    };
  }

  return {
    kind: 'unknown',
    title: 'Could not start recording',
    message: rawMessage.trim() || 'Could not start voice recording on this device.',
    canRetry: attempts < 3,
    showSettingsHint: false,
  };
}

// ============================================================
// DM Upgrade 2.0 Pure Helpers
// ============================================================

export const DM_MAX_PINNED_CONVERSATIONS = 5;
export const DM_MAX_RECENT_STICKERS = 8;

const PINNED_CONVS_STORAGE_PREFIX = 'vio_dm_pinned_convs_';
const ARCHIVED_CONVS_STORAGE_PREFIX = 'vio_dm_archived_convs_';
const RECENT_STICKERS_STORAGE_PREFIX = 'vio_dm_recent_stickers_';

function loadStringIdList(key: string, maxLen: number): string[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return Array.from(
        new Set(parsed.filter((v): v is string => typeof v === 'string' && v.trim().length > 0))
      ).slice(0, maxLen);
    }
  } catch {
    // ignore malformed storage value
  }
  return [];
}

function saveStringIdList(key: string, ids: string[], maxLen: number): string[] {
  const deduped = Array.from(new Set(ids.map((id) => id.trim()).filter(Boolean))).slice(0, maxLen);
  try {
    if (deduped.length === 0) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, JSON.stringify(deduped));
    }
  } catch {
    // storage unavailable
  }
  return deduped;
}

export function loadPinnedConversationIds(ownerUid: string): string[] {
  if (!ownerUid) return [];
  return loadStringIdList(`${PINNED_CONVS_STORAGE_PREFIX}${ownerUid}`, DM_MAX_PINNED_CONVERSATIONS);
}

export function savePinnedConversationIds(ownerUid: string, ids: string[]): string[] {
  if (!ownerUid) return [];
  return saveStringIdList(
    `${PINNED_CONVS_STORAGE_PREFIX}${ownerUid}`,
    ids,
    DM_MAX_PINNED_CONVERSATIONS
  );
}

export function loadArchivedConversationIds(ownerUid: string): string[] {
  if (!ownerUid) return [];
  return loadStringIdList(`${ARCHIVED_CONVS_STORAGE_PREFIX}${ownerUid}`, 200);
}

export function saveArchivedConversationIds(ownerUid: string, ids: string[]): string[] {
  if (!ownerUid) return [];
  return saveStringIdList(`${ARCHIVED_CONVS_STORAGE_PREFIX}${ownerUid}`, ids, 200);
}

export function sortConversationsWithPins<T extends { id: string; lastMessageAt?: number }>(
  conversations: T[],
  pinnedIds: string[]
): T[] {
  const pinOrder = new Map<string, number>();
  pinnedIds.forEach((id, idx) => pinOrder.set(id, idx));
  return [...conversations].sort((a, b) => {
    const aPin = pinOrder.has(a.id);
    const bPin = pinOrder.has(b.id);
    if (aPin && !bPin) return -1;
    if (!aPin && bPin) return 1;
    if (aPin && bPin) {
      const aDiff = (b.lastMessageAt || 0) - (a.lastMessageAt || 0);
      if (aDiff !== 0) return aDiff;
      return (pinOrder.get(a.id) ?? 0) - (pinOrder.get(b.id) ?? 0);
    }
    return (b.lastMessageAt || 0) - (a.lastMessageAt || 0);
  });
}

export function loadRecentStickers(ownerUid: string): string[] {
  if (!ownerUid) return [];
  return loadStringIdList(
    `${RECENT_STICKERS_STORAGE_PREFIX}${ownerUid}`,
    DM_MAX_RECENT_STICKERS
  );
}

export function recordRecentSticker(ownerUid: string, sticker: string): string[] {
  if (!ownerUid || !sticker.trim()) return [];
  const current = loadRecentStickers(ownerUid).filter((s) => s !== sticker);
  return saveStringIdList(
    `${RECENT_STICKERS_STORAGE_PREFIX}${ownerUid}`,
    [sticker, ...current],
    DM_MAX_RECENT_STICKERS
  );
}

export interface EmojiCatalogItem {
  emoji: string;
  keywords: string;
}

export const DM_EMOJI_CATALOG: readonly EmojiCatalogItem[] = [
  { emoji: '😀', keywords: 'smile happy grin face' },
  { emoji: '😂', keywords: 'laugh lol funny tears joy' },
  { emoji: '🤣', keywords: 'rofl laugh hilarious funny' },
  { emoji: '😊', keywords: 'blush smile warm happy' },
  { emoji: '😍', keywords: 'love heart eyes crush' },
  { emoji: '🥰', keywords: 'love hearts smiling affectionate' },
  { emoji: '😘', keywords: 'kiss love heart' },
  { emoji: '😎', keywords: 'cool sunglasses chill' },
  { emoji: '🤩', keywords: 'star excited wow amazing' },
  { emoji: '🥳', keywords: 'party celebrate birthday congrats' },
  { emoji: '🤔', keywords: 'think hmm question' },
  { emoji: '😮', keywords: 'wow surprised omg shocked' },
  { emoji: '😢', keywords: 'sad cry tear' },
  { emoji: '😭', keywords: 'sob cry sad' },
  { emoji: '😡', keywords: 'angry mad upset' },
  { emoji: '👍', keywords: 'thumbs up yes ok good like' },
  { emoji: '👎', keywords: 'thumbs down no bad dislike' },
  { emoji: '👏', keywords: 'clap applause congrats' },
  { emoji: '🙌', keywords: 'hands celebrate praise yay' },
  { emoji: '🙏', keywords: 'please thanks pray namaste' },
  { emoji: '❤️', keywords: 'heart love red' },
  { emoji: '💜', keywords: 'purple heart vio love' },
  { emoji: '💙', keywords: 'blue heart vio love' },
  { emoji: '🔥', keywords: 'fire hot lit trending' },
  { emoji: '✨', keywords: 'sparkles shine magic new' },
  { emoji: '💯', keywords: 'hundred perfect agree real' },
  { emoji: '🎉', keywords: 'party confetti celebration' },
  { emoji: '🎬', keywords: 'video movie film cinema vio' },
  { emoji: '🎵', keywords: 'music song audio note' },
  { emoji: '🚀', keywords: 'rocket launch fast go' },
  { emoji: '🫶', keywords: 'heart hands love care' },
  { emoji: '💬', keywords: 'chat message talk bubble' },
];

export function filterDmEmojis(query: string): readonly EmojiCatalogItem[] {
  const clean = query.trim().toLowerCase();
  if (!clean) return DM_EMOJI_CATALOG;
  return DM_EMOJI_CATALOG.filter(
    (item) => item.keywords.includes(clean) || item.emoji.includes(clean)
  );
}

export function validateSafeGifUrl(
  rawUrl: string
): { ok: true; url: string } | { ok: false; error: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { ok: false, error: 'Paste an HTTPS .gif URL to preview and send.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Please enter a valid GIF URL starting with https://.' };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'Only secure HTTPS GIF links are allowed for safety.' };
  }
  if (/\s/.test(trimmed)) {
    return { ok: false, error: 'GIF URL cannot contain spaces.' };
  }
  const pathLower = parsed.pathname.toLowerCase();
  const hostLower = parsed.hostname.toLowerCase();
  const looksLikeGif =
    pathLower.endsWith('.gif') ||
    pathLower.includes('.gif/') ||
    parsed.searchParams.get('fm')?.toLowerCase() === 'gif' ||
    hostLower.includes('giphy.com') ||
    hostLower.includes('tenor.com');
  if (!looksLikeGif) {
    return {
      ok: false,
      error: 'Link does not look like a direct .gif image URL. Use a link ending in .gif.',
    };
  }
  return { ok: true, url: parsed.toString() };
}

export function canDeleteAllForEveryone(
  messages: DmMessage[],
  currentUserId: string
): boolean {
  if (!currentUserId || messages.length === 0) return false;
  return messages.every(
    (m) => m.senderId === currentUserId && !m.unsent && !m.localStatus
  );
}

export function formatSelectedMessagesForCopy(
  messages: DmMessage[],
  currentUserId: string,
  peerName: string
): string {
  return [...messages]
    .sort((a, b) => a.createdAt - b.createdAt)
    .filter((m) => !m.unsent)
    .map((m) => {
      const who = m.senderId === currentUserId ? 'You' : peerName || 'User';
      const body =
        m.text?.trim() ||
        m.sharedContent?.title ||
        (m.type === 'audio'
          ? '[Voice message]'
          : m.type === 'image'
          ? '[Photo]'
          : m.type === 'video'
          ? '[Video]'
          : m.type === 'document'
          ? `[Document: ${m.mediaName || 'file'}]`
          : '[Message]');
      return `${who}: ${body}`;
    })
    .join('\n');
}

// ============================================================
// DM Upgrade 3.0 Pure Helpers
// ============================================================

export type DmInboxSortMode = 'recent' | 'unread' | 'name';

export function sortConversationsWithPinsAndMode<
  T extends {
    id: string;
    lastMessageAt?: number;
    unreadCounts?: Record<string, number>;
    participantIds?: string[];
    participantProfiles?: Record<string, { name?: string }>;
  }
>(
  conversations: T[],
  pinnedIds: string[],
  mode: DmInboxSortMode,
  currentUserId: string
): T[] {
  const pinOrder = new Map<string, number>();
  pinnedIds.forEach((id, idx) => pinOrder.set(id, idx));

  const getName = (c: T): string => {
    const otherId = c.participantIds?.find((id) => id !== currentUserId);
    return (otherId ? c.participantProfiles?.[otherId]?.name : '')?.toLowerCase() || '';
  };

  return [...conversations].sort((a, b) => {
    const aPin = pinOrder.has(a.id);
    const bPin = pinOrder.has(b.id);
    if (aPin && !bPin) return -1;
    if (!aPin && bPin) return 1;

    if (mode === 'unread' && (!aPin || !bPin)) {
      const aUnread = (a.unreadCounts?.[currentUserId] || 0) > 0 ? 1 : 0;
      const bUnread = (b.unreadCounts?.[currentUserId] || 0) > 0 ? 1 : 0;
      if (bUnread !== aUnread) return bUnread - aUnread;
    }

    if (mode === 'name' && !aPin && !bPin) {
      const cmp = getName(a).localeCompare(getName(b));
      if (cmp !== 0) return cmp;
    }

    const timeDiff = (b.lastMessageAt || 0) - (a.lastMessageAt || 0);
    if (timeDiff !== 0) return timeDiff;
    if (aPin && bPin) return (pinOrder.get(a.id) ?? 0) - (pinOrder.get(b.id) ?? 0);
    return 0;
  });
}

export interface DmPerChatPrivacy {
  hideReadReceipts: boolean;
  hideTyping: boolean;
  allowCalls: boolean;
}

export const DEFAULT_PER_CHAT_PRIVACY: DmPerChatPrivacy = {
  hideReadReceipts: false,
  hideTyping: false,
  allowCalls: true,
};

const PER_CHAT_PRIVACY_PREFIX = 'vio_dm_chat_privacy_';
const CALL_PRIVACY_PREFIX = 'vio_dm_call_privacy_';
const EDIT_HISTORY_PREFIX = 'vio_dm_edit_history_';
export const DM_MAX_EDIT_HISTORY_ENTRIES = 10;

export function loadPerChatPrivacy(ownerUid: string, conversationId: string): DmPerChatPrivacy {
  if (!ownerUid || !conversationId) return { ...DEFAULT_PER_CHAT_PRIVACY };
  try {
    const raw = localStorage.getItem(`${PER_CHAT_PRIVACY_PREFIX}${ownerUid}_${conversationId}`);
    if (!raw) return { ...DEFAULT_PER_CHAT_PRIVACY };
    const parsed = JSON.parse(raw) as Partial<DmPerChatPrivacy>;
    return {
      hideReadReceipts: Boolean(parsed.hideReadReceipts),
      hideTyping: Boolean(parsed.hideTyping),
      allowCalls: parsed.allowCalls !== false,
    };
  } catch {
    return { ...DEFAULT_PER_CHAT_PRIVACY };
  }
}

export function savePerChatPrivacy(
  ownerUid: string,
  conversationId: string,
  settings: DmPerChatPrivacy
): DmPerChatPrivacy {
  const normalized: DmPerChatPrivacy = {
    hideReadReceipts: Boolean(settings.hideReadReceipts),
    hideTyping: Boolean(settings.hideTyping),
    allowCalls: settings.allowCalls !== false,
  };
  if (!ownerUid || !conversationId) return normalized;
  try {
    const isDefault =
      !normalized.hideReadReceipts && !normalized.hideTyping && normalized.allowCalls;
    const key = `${PER_CHAT_PRIVACY_PREFIX}${ownerUid}_${conversationId}`;
    if (isDefault) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, JSON.stringify(normalized));
    }
  } catch {
    // storage unavailable
  }
  return normalized;
}

export type DmCallPrivacySetting = 'everyone' | 'following' | 'none';

export function loadCallPrivacySetting(ownerUid: string): DmCallPrivacySetting {
  if (!ownerUid) return 'everyone';
  try {
    const raw = localStorage.getItem(`${CALL_PRIVACY_PREFIX}${ownerUid}`);
    if (raw === 'following' || raw === 'none' || raw === 'everyone') return raw;
  } catch {
    // storage unavailable
  }
  return 'everyone';
}

export function saveCallPrivacySetting(
  ownerUid: string,
  setting: DmCallPrivacySetting
): DmCallPrivacySetting {
  const safe: DmCallPrivacySetting =
    setting === 'following' || setting === 'none' ? setting : 'everyone';
  if (!ownerUid) return safe;
  try {
    localStorage.setItem(`${CALL_PRIVACY_PREFIX}${ownerUid}`, safe);
  } catch {
    // storage unavailable
  }
  return safe;
}

export function loadBlockedCallConversationIds(ownerUid: string): Set<string> {
  const blocked = new Set<string>();
  if (!ownerUid) return blocked;
  try {
    const prefix = `${PER_CHAT_PRIVACY_PREFIX}${ownerUid}_`;
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith(prefix)) continue;
      const convId = k.slice(prefix.length);
      const raw = localStorage.getItem(k);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as Partial<DmPerChatPrivacy>;
      if (parsed.allowCalls === false && convId) {
        blocked.add(convId);
      }
    }
  } catch {
    // storage unavailable
  }
  return blocked;
}

export interface DmEditHistoryEntry {
  text: string;
  editedAt: number;
}

export function loadMessageEditHistory(
  ownerUid: string,
  conversationId: string,
  messageId: string
): DmEditHistoryEntry[] {
  if (!ownerUid || !conversationId || !messageId) return [];
  try {
    const raw = localStorage.getItem(`${EDIT_HISTORY_PREFIX}${ownerUid}_${conversationId}`);
    if (!raw) return [];
    const map = JSON.parse(raw) as Record<string, DmEditHistoryEntry[]>;
    const list = map?.[messageId];
    if (!Array.isArray(list)) return [];
    return list
      .filter((e) => e && typeof e.text === 'string' && typeof e.editedAt === 'number')
      .slice(-DM_MAX_EDIT_HISTORY_ENTRIES);
  } catch {
    return [];
  }
}

export function loadConversationEditHistoryMap(
  ownerUid: string,
  conversationId: string
): Record<string, DmEditHistoryEntry[]> {
  if (!ownerUid || !conversationId) return {};
  try {
    const raw = localStorage.getItem(`${EDIT_HISTORY_PREFIX}${ownerUid}_${conversationId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as Record<string, DmEditHistoryEntry[]>;
  } catch {
    return {};
  }
}

export function recordMessageEditHistory(
  ownerUid: string,
  conversationId: string,
  messageId: string,
  previousText: string,
  editedAt = Date.now()
): DmEditHistoryEntry[] {
  if (!ownerUid || !conversationId || !messageId || !previousText.trim()) return [];
  const existingMap = loadConversationEditHistoryMap(ownerUid, conversationId);
  const current = Array.isArray(existingMap[messageId]) ? existingMap[messageId] : [];
  const next = [
    ...current,
    { text: previousText.slice(0, 2000), editedAt },
  ].slice(-DM_MAX_EDIT_HISTORY_ENTRIES);
  existingMap[messageId] = next;

  // Keep storage bounded to the 60 most recently edited messages per chat
  const keys = Object.keys(existingMap);
  if (keys.length > 60) {
    for (const k of keys.slice(0, keys.length - 60)) {
      delete existingMap[k];
    }
  }
  try {
    localStorage.setItem(
      `${EDIT_HISTORY_PREFIX}${ownerUid}_${conversationId}`,
      JSON.stringify(existingMap)
    );
  } catch {
    // storage unavailable
  }
  return next;
}

export const FIRESTORE_RULE_MAX_EXPIRY_MS = 8 * 24 * 60 * 60 * 1000;

export function checkDisappearingExpiryCompatibility(mode: DisappearingMode): {
  mode: DisappearingMode;
  durationMs: number | null;
  serverCompatible: boolean;
  reason: string;
} {
  const durationMs = getDisappearingDurationMs(mode);
  if (durationMs === null) {
    return {
      mode,
      durationMs: null,
      serverCompatible: true,
      reason: 'Disappearing timer is off.',
    };
  }
  if (durationMs <= FIRESTORE_RULE_MAX_EXPIRY_MS) {
    return {
      mode,
      durationMs,
      serverCompatible: true,
      reason: 'Compatible with Firestore 8-day maximum expiry timestamp rule.',
    };
  }
  return {
    mode,
    durationMs,
    serverCompatible: false,
    reason: 'Exceeds the current 8-day Firestore rule limit; acts as a device-local preview only.',
  };
}

export type DmChatWallpaperId = 'none' | 'aurora' | 'dots' | 'grid' | 'midnight';

export interface DmChatWallpaper {
  id: DmChatWallpaperId;
  name: string;
  previewClass: string;
  canvasStyle: { backgroundImage: string; backgroundSize?: string } | undefined;
}

export const DM_CHAT_WALLPAPERS: readonly DmChatWallpaper[] = [
  {
    id: 'none',
    name: 'Default',
    previewClass: 'bg-[var(--bg)]',
    canvasStyle: undefined,
  },
  {
    id: 'aurora',
    name: 'VIO Aurora',
    previewClass: 'bg-gradient-to-br from-[#155EEF]/20 via-[#713BFF]/15 to-[#00CFE8]/20',
    canvasStyle: {
      backgroundImage:
        'radial-gradient(circle at 15% 18%, rgba(21,94,239,0.14), transparent 48%), radial-gradient(circle at 86% 24%, rgba(113,59,255,0.13), transparent 45%), radial-gradient(circle at 50% 90%, rgba(0,207,232,0.11), transparent 50%)',
    },
  },
  {
    id: 'dots',
    name: 'Soft Dots',
    previewClass: 'bg-[#155EEF]/10',
    canvasStyle: {
      backgroundImage: 'radial-gradient(rgba(113,59,255,0.22) 1px, transparent 1px)',
      backgroundSize: '18px 18px',
    },
  },
  {
    id: 'grid',
    name: 'Subtle Grid',
    previewClass: 'bg-[#00CFE8]/10',
    canvasStyle: {
      backgroundImage:
        'linear-gradient(rgba(21,94,239,0.08) 1px, transparent 1px), linear-gradient(90deg, rgba(21,94,239,0.08) 1px, transparent 1px)',
      backgroundSize: '24px 24px',
    },
  },
  {
    id: 'midnight',
    name: 'Deep Navy',
    previewClass: 'bg-[#080D1C]',
    canvasStyle: {
      backgroundImage:
        'linear-gradient(180deg, rgba(8,13,28,0.86) 0%, rgba(21,94,239,0.12) 55%, rgba(113,59,255,0.12) 100%)',
    },
  },
];

const CHAT_WALLPAPER_PREFIX = 'vio_dm_wallpaper_';

export function getDmChatWallpaper(id: DmChatWallpaperId): DmChatWallpaper {
  return DM_CHAT_WALLPAPERS.find((w) => w.id === id) || DM_CHAT_WALLPAPERS[0];
}

export function loadChatWallpaperId(ownerUid: string, conversationId: string): DmChatWallpaperId {
  if (!ownerUid || !conversationId) return 'none';
  try {
    const raw = localStorage.getItem(`${CHAT_WALLPAPER_PREFIX}${ownerUid}_${conversationId}`);
    if (DM_CHAT_WALLPAPERS.some((w) => w.id === raw)) {
      return raw as DmChatWallpaperId;
    }
  } catch {
    // storage unavailable
  }
  return 'none';
}

export function saveChatWallpaperId(
  ownerUid: string,
  conversationId: string,
  wallpaperId: DmChatWallpaperId
): DmChatWallpaperId {
  const safe: DmChatWallpaperId = DM_CHAT_WALLPAPERS.some((w) => w.id === wallpaperId)
    ? wallpaperId
    : 'none';
  if (!ownerUid || !conversationId) return safe;
  try {
    const key = `${CHAT_WALLPAPER_PREFIX}${ownerUid}_${conversationId}`;
    if (safe === 'none') {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, safe);
    }
  } catch {
    // storage unavailable
  }
  return safe;
}
