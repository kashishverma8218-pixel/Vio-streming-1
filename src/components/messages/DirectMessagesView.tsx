import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  MessageCircle,
  Search,
  SquarePen,
  Send,
  Image as ImageIcon,
  Film,
  Smile,
  Reply,
  Copy,
  Trash2,
  RotateCcw,
  Ban,
  Flag,
  BellOff,
  Shield,
  ArrowLeft,
  Check,
  CheckCheck,
  CheckCircle2,
  X,
  Loader2,
  WifiOff,
  Sparkles,
  Play,
  Pause,
  AlertCircle,
  Phone,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  Video,
  Camera,
  Mic,
  Plus,
  Heart,
  ChevronUp,
  ChevronDown,
  Info,
  Clock,
  SlidersHorizontal,
  FileText,
  Forward,
  Pencil,
  Pin,
  PinOff,
  RefreshCw,
  Archive,
  ArchiveRestore,
  Bell,
  CheckSquare,
  MoreVertical,
  Square,
} from 'lucide-react';
import {
  QueuedDmMessage,
  MAX_OUTBOX_AUTO_ATTEMPTS,
  computeOutboxBackoffMs,
  enqueueDmOutbox,
  isTransientNetworkError,
  loadDmMessagesCache,
  loadDmOutbox,
  queuedItemToOptimisticMessage,
  recoverStuckSendingOutboxItems,
  removeDmOutboxItem,
  saveDmMessagesCache,
  shouldRetryOutboxItem,
  updateDmOutboxStatus,
} from '../../services/dmOfflineQueue';
import { CallMode, CallSessionDocument } from '../../types/calls';
import { subscribeConversationCallHistory } from '../../services/callService';
import { SmartZoomImage } from '../SmartZoomImage';
import { DmChatInfoDrawer } from './DmChatInfoDrawer';
import { DmPrivacyModal, DmPrivacyUserSummary } from './DmPrivacyModal';
import { DmSwipeableMessage } from './DmSwipeableMessage';
import { DmVoiceMessagePlayer } from './DmVoiceMessagePlayer';
import { DmVoiceRecorder } from './DmVoiceRecorder';
import {
  PendingVoiceDraft,
  deletePendingVoiceDraft,
  listPendingVoiceDrafts,
  savePendingVoiceDraft,
} from '../../services/dmVoiceStore';
import {
  DEFAULT_PER_CHAT_PRIVACY,
  DM_LOCAL_NOTE_MAX_LENGTH,
  DM_MAX_PINNED_CONVERSATIONS,
  DM_NOTE_QUICK_CHIPS,
  DM_STICKER_LIST,
  DisappearingMode,
  DmCallPrivacySetting,
  DmChatThemeId,
  DmChatWallpaperId,
  DmEditHistoryEntry,
  DmInboxFilter,
  DmInboxSortMode,
  DmPerChatPrivacy,
  LocalDmNote,
  buildDmTimelineItems,
  canDeleteAllForEveryone,
  clearDmDraft,
  filterDmEmojis,
  formatCallCardMeta,
  formatDateSeparator,
  formatExactTimestamp,
  formatSelectedMessagesForCopy,
  getDisappearingDurationMs,
  getDmChatTheme,
  getDmChatWallpaper,
  getReadableTextColor,
  getShortDisplayName,
  isSingleEmojiMessage,
  loadAllChatThemeIds,
  loadAllDmDrafts,
  loadArchivedConversationIds,
  loadCallPrivacySetting,
  loadChatThemeId,
  loadChatWallpaperId,
  loadConversationEditHistoryMap,
  loadCustomChatThemeColor,
  loadDisappearingSetting,
  loadLocalDmNote,
  loadPerChatPrivacy,
  loadPinnedConversationIds,
  loadPinnedMessageIds,
  loadRecentStickers,
  loadRestrictedUserIds,
  matchesDmInboxFilter,
  mergeStringRecord,
  recordMessageEditHistory,
  recordRecentSticker,
  saveArchivedConversationIds,
  saveCallPrivacySetting,
  saveChatThemeId,
  saveChatWallpaperId,
  saveCustomChatThemeColor,
  saveDisappearingSetting,
  saveDmDraft,
  saveLocalDmNote,
  savePerChatPrivacy,
  savePinnedConversationIds,
  savePinnedMessageIds,
  saveRestrictedUserIds,
  shouldShowDateSeparator,
  sortConversationsWithPinsAndMode,
  validateSafeGifUrl,
} from './dmUiHelpers';
import {
  DM_MAX_TEXT_LENGTH,
  DM_QUICK_REACTIONS,
  DmConversation,
  DmDirectoryUser,
  DmMessage,
  DmParticipantProfile,
  DmPresenceSettings,
  DmReplyPreview,
  DmSharedContent,
} from '../../types/messages';
import {
  acceptMessageRequest,
  blockUserDm,
  classifyDmStorageErrorDetail,
  createDefaultPresence,
  declineMessageRequest,
  deleteConversationForMe,
  deleteMessageForMe,
  deriveMessageDeliveryState,
  editDmMessage,
  extractSafeLinksFromText,
  fetchMessageableUsers,
  fetchOlderMessages,
  formatExpiryCountdown,
  formatFileSize,
  formatFriendlyDmError,
  formatPresenceLabel,
  formatRelativeMessageTime,
  getDocumentTypeLabel,
  getMessageExpiresAtMs,
  getOrCreateConversation,
  groupMessageReactions,
  isMessageExpired,
  isOtherUserTyping,
  isSafeMediaUrl,
  markConversationDelivered,
  markConversationRead,
  mergeConversationMessages,
  reportDmTarget,
  resolveLiveParticipantProfile,
  resolveSafeAvatarUrl,
  saveDmPresenceAndPrivacy,
  sendDmMessage,
  setTypingStatus,
  subscribeMessages,
  subscribePrivateDmPreferences,
  subscribeRestrictedUsers,
  subscribeUserPresence,
  syncPrivateDmPreferences,
  syncRestrictedUsers,
  toggleMessageReaction,
  toggleMuteConversation,
  togglePinDmMessage,
  unblockUserDm,
  unsendDmMessage,
  uploadDmAudioNote,
  uploadDmDocument,
  uploadDmMedia,
  validateDmDocumentFile,
  validateDmMediaFile,
} from '../../services/dmService';
import { Channel, ReelItem, VideoItem } from '../../types/video';
import { DEFAULT_AVATAR_URL } from '../../utils/defaultAssets';

interface DirectMessagesViewProps {
  currentUser: DmParticipantProfile | null;
  conversations: DmConversation[];
  loadingConversations: boolean;
  conversationsError: string | null;
  blockedUserIds: Set<string>;
  myPresence: DmPresenceSettings | null;
  videos: VideoItem[];
  reels: ReelItem[];
  channels: Record<string, Channel>;
  initialConversationId?: string | null;
  onClearInitialConversation?: () => void;
  onOpenAuth: () => void;
  onOpenChannel: (channelId: string) => void;
  onPlayVideo: (videoId: string) => void;
  onPlayReel: (reelId: string) => void;
  onStartCall?: (params: {
    conversationId: string;
    callee: DmParticipantProfile;
    mode: CallMode;
  }) => void;
  onToggleFollow?: (channelId: string) => void;
  embedded?: boolean;
  onThreadOpenChange?: (open: boolean) => void;
  onRegisterBackHandler?: (handler: (() => boolean) | null) => void;
}

type InboxTab = 'all' | 'primary' | 'requests' | 'archived';

function formatBubbleTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export const DirectMessagesView: React.FC<DirectMessagesViewProps> = ({
  currentUser,
  conversations,
  loadingConversations,
  conversationsError,
  blockedUserIds,
  myPresence,
  videos,
  reels,
  channels,
  initialConversationId,
  onClearInitialConversation,
  onOpenAuth,
  onOpenChannel,
  onPlayVideo,
  onPlayReel,
  onStartCall,
  onToggleFollow,
  embedded = false,
  onThreadOpenChange,
  onRegisterBackHandler,
}) => {
  const [inboxTab, setInboxTab] = useState<InboxTab>('primary');
  const [inboxFilter, setInboxFilter] = useState<DmInboxFilter>('all');
  const [inboxSortMode, setInboxSortMode] = useState<DmInboxSortMode>('recent');
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [pinnedConvIds, setPinnedConvIds] = useState<string[]>([]);
  const [archivedConvIds, setArchivedConvIds] = useState<string[]>([]);
  const [openConvMenuId, setOpenConvMenuId] = useState<string | null>(null);
  const [callPrivacy, setCallPrivacy] = useState<DmCallPrivacySetting>('everyone');
  const [perChatPrivacy, setPerChatPrivacy] = useState<DmPerChatPrivacy>(() => ({
    ...DEFAULT_PER_CHAT_PRIVACY,
  }));
  const [editHistoryMap, setEditHistoryMap] = useState<Record<string, DmEditHistoryEntry[]>>({});
  const [expandedEditHistoryMsgId, setExpandedEditHistoryMsgId] = useState<string | null>(null);
  const [selectedConvId, setSelectedConvId] = useState<string | null>(initialConversationId || null);
  const [messages, setMessages] = useState<DmMessage[]>([]);
  const [olderMessages, setOlderMessages] = useState<DmMessage[]>([]);
  const [hasMoreHistory, setHasMoreHistory] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [optimisticMessages, setOptimisticMessages] = useState<DmMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [messagesError, setMessagesError] = useState<string | null>(null);
  const [otherPresence, setOtherPresence] = useState<DmPresenceSettings | null>(null);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedMsgIds, setSelectedMsgIds] = useState<Set<string>>(() => new Set());
  const messagesScrollRef = useRef<HTMLDivElement>(null);

  const [draft, setDraft] = useState('');
  const [draftsByConv, setDraftsByConv] = useState<Record<string, string>>({});
  const [localNote, setLocalNote] = useState<LocalDmNote | null>(null);
  const [noteModalOpen, setNoteModalOpen] = useState(false);
  const [noteInput, setNoteInput] = useState('');
  const [replyTarget, setReplyTarget] = useState<DmReplyPreview | null>(null);
  const [editingMsg, setEditingMsg] = useState<DmMessage | null>(null);
  const [forwardingMsg, setForwardingMsg] = useState<DmMessage | null>(null);
  const [forwardSearch, setForwardSearch] = useState('');
  const [forwardingToConvId, setForwardingToConvId] = useState<string | null>(null);
  const [pinnedMsgIds, setPinnedMsgIds] = useState<string[]>([]);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [emojiTab, setEmojiTab] = useState<'emoji' | 'stickers' | 'gifs'>('emoji');
  const [emojiSearch, setEmojiSearch] = useState('');
  const [recentStickers, setRecentStickers] = useState<string[]>([]);
  const [gifUrlInput, setGifUrlInput] = useState('');
  const [gifSearchInput, setGifSearchInput] = useState('');
  const [gifPreviewError, setGifPreviewError] = useState<string | null>(null);
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [showSharePicker, setShowSharePicker] = useState(false);
  const [sharePickerTab, setSharePickerTab] = useState<'videos' | 'reels'>('videos');
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [pendingMedia, setPendingMedia] = useState<{
    file: File;
    previewUrl: string;
    kind: 'image' | 'video';
  } | null>(null);
  const pendingMediaRef = useRef<{
    file: File;
    previewUrl: string;
    kind: 'image' | 'video';
  } | null>(null);
  pendingMediaRef.current = pendingMedia;
  const [failedUpload, setFailedUpload] = useState<{
    file: File;
    kind: 'media' | 'document';
    error: string;
    retryable: boolean;
    clientId: string;
    previewUrl?: string;
    mediaKind?: 'image' | 'video';
    caption?: string;
  } | null>(null);
  const failedUploadRef = useRef<{
    previewUrl?: string;
  } | null>(null);
  failedUploadRef.current = failedUpload;
  const uploadInFlightRef = useRef(false);
  const [brokenImageIds, setBrokenImageIds] = useState<Set<string>>(() => new Set());
  const [activeActionMsgId, setActiveActionMsgId] = useState<string | null>(null);
  const [chatInfoOpen, setChatInfoOpen] = useState(false);
  const [lightboxMedia, setLightboxMedia] = useState<{ url: string; kind: 'image' | 'video' } | null>(null);

  // Per-chat local visual customization & cross-device safety state
  const [chatThemeId, setChatThemeId] = useState<DmChatThemeId>('vio_classic');
  const [customThemeColor, setCustomThemeColor] = useState<string>('#155EEF');
  const [chatWallpaperId, setChatWallpaperId] = useState<DmChatWallpaperId>('none');
  const [disappearingMode, setDisappearingMode] = useState<DisappearingMode>('off');
  const [restrictedUserIds, setRestrictedUserIds] = useState<Set<string>>(() => new Set());
  const [safetyConfirm, setSafetyConfirm] = useState<{
    action: 'restrict' | 'unrestrict' | 'block' | 'unblock' | 'delete_conversation';
    uid: string;
    name: string;
    conversationId?: string;
  } | null>(null);

  // Call history (read-only from existing calls collection)
  const [callHistory, setCallHistory] = useState<CallSessionDocument[]>([]);

  // In-chat search
  const [inChatSearchOpen, setInChatSearchOpen] = useState(false);
  const [inChatSearchQuery, setInChatSearchQuery] = useState('');
  const [inChatSearchIdx, setInChatSearchIdx] = useState(0);

  // Double-tap heart burst animation & jump highlight
  const [heartBurstMsgId, setHeartBurstMsgId] = useState<string | null>(null);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);

  // Inline voice recorder open toggle (managed by DmVoiceRecorder component)
  const [voiceRecorderOpen, setVoiceRecorderOpen] = useState(false);
  const [voiceUploadProgress, setVoiceUploadProgress] = useState<number | null>(null);
  const [pendingVoiceDrafts, setPendingVoiceDrafts] = useState<PendingVoiceDraft[]>([]);
  const [retryingVoiceDraftId, setRetryingVoiceDraftId] = useState<string | null>(null);
  const [playingVoiceDraftId, setPlayingVoiceDraftId] = useState<string | null>(null);
  const inFlightVoiceIdsRef = useRef<Set<string>>(new Set());
  const draftAudioRef = useRef<HTMLAudioElement | null>(null);
  const draftAudioUrlRef = useRef<string | null>(null);

  // VisualViewport height for Android soft keyboard adaptation
  const [viewportMetrics, setViewportMetrics] = useState<{
    height: number | null;
    keyboardOpen: boolean;
  }>({ height: null, keyboardOpen: false });

  const [newChatOpen, setNewChatOpen] = useState(false);
  const [directoryUsers, setDirectoryUsers] = useState<DmDirectoryUser[]>([]);
  const [directorySearch, setDirectorySearch] = useState('');
  const [loadingDirectory, setLoadingDirectory] = useState(false);

  const [privacyModalOpen, setPrivacyModalOpen] = useState(false);
  const [privacyDraft, setPrivacyDraft] = useState<DmPresenceSettings | null>(null);
  const [savingPrivacy, setSavingPrivacy] = useState(false);

  const [reportTarget, setReportTarget] = useState<{ id: string; type: 'dm_message' | 'user'; label: string } | null>(null);
  const [reportReason, setReportReason] = useState('Harassment or bullying');
  const [reportDetails, setReportDetails] = useState('');
  const [submittingReport, setSubmittingReport] = useState(false);

  const [unsendConfirmMsg, setUnsendConfirmMsg] = useState<DmMessage | null>(null);
  const [toast, setToast] = useState<{ text: string; tone: 'info' | 'error' } | null>(null);
  const [isOnline, setIsOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));
  const [, setTick] = useState(0);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const docInputRef = useRef<HTMLInputElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const attachMenuRef = useRef<HTMLDivElement>(null);
  const typingTimeoutRef = useRef<number | null>(null);
  const draftSyncTimerRef = useRef<number | null>(null);
  const pendingDraftSyncRef = useRef<{ uid: string; drafts: Record<string, string> } | null>(null);
  const lastSyncedDraftsSigRef = useRef<string>('');
  const selectedConvIdRef = useRef<string | null>(selectedConvId);
  selectedConvIdRef.current = selectedConvId;
  const lastTypingSentRef = useRef<number>(0);

  const flushPendingDraftSync = useCallback(() => {
    if (draftSyncTimerRef.current) {
      window.clearTimeout(draftSyncTimerRef.current);
      draftSyncTimerRef.current = null;
    }
    const pending = pendingDraftSyncRef.current;
    if (!pending) return;
    pendingDraftSyncRef.current = null;
    const sig = `${pending.uid}:${JSON.stringify(pending.drafts)}`;
    if (sig === lastSyncedDraftsSigRef.current) return;
    lastSyncedDraftsSigRef.current = sig;
    void syncPrivateDmPreferences(pending.uid, { drafts: pending.drafts });
  }, []);
  const lastTapRef = useRef<{ msgId: string; ts: number }>({ msgId: '', ts: 0 });
  const longPressTimerRef = useRef<number | null>(null);
  const longPressTriggeredRef = useRef(false);
  const msgRefsMap = useRef<Map<string, HTMLDivElement>>(new Map());
  const flushingOutboxRef = useRef(false);
  const [queuedTotalCount, setQueuedTotalCount] = useState(0);
  const [isFlushingQueue, setIsFlushingQueue] = useState(false);

  useEffect(() => {
    if (!showAttachMenu) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (attachMenuRef.current && !attachMenuRef.current.contains(e.target as Node)) {
        setShowAttachMenu(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [showAttachMenu]);

  // Adapt height to Android soft keyboard using VisualViewport API
  useEffect(() => {
    if (typeof window === 'undefined' || !window.visualViewport) return;
    const vv = window.visualViewport;
    const update = () => {
      const keyboardOpen = vv.height < window.innerHeight - 120;
      setViewportMetrics({ height: Math.round(vv.height), keyboardOpen });
    };
    update();
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    return () => {
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
    };
  }, []);

  // Load & sync restricted users, saved drafts, themes, and personal note per signed-in user
  useEffect(() => {
    if (!currentUser?.uid) {
      setRestrictedUserIds(new Set());
      setDraftsByConv({});
      setLocalNote(null);
      return;
    }
    const uid = currentUser.uid;
    setRestrictedUserIds(loadRestrictedUserIds(uid));
    setDraftsByConv(loadAllDmDrafts(uid));
    setLocalNote(loadLocalDmNote(uid));
    const unsubRestricted = subscribeRestrictedUsers(uid, (remoteIds) => {
      setRestrictedUserIds(remoteIds);
      saveRestrictedUserIds(uid, remoteIds);
    });
    const unsubPrefs = subscribePrivateDmPreferences(uid, (prefs) => {
      if (prefs.drafts) {
        setDraftsByConv((prev) => {
          const merged = mergeStringRecord(prev, prefs.drafts, false);
          Object.entries(merged).forEach(([cid, val]) => saveDmDraft(uid, cid, val));
          return merged;
        });
      }
      if (prefs.themes) {
        Object.entries(prefs.themes).forEach(([cid, tid]) => {
          if (tid) saveChatThemeId(cid, tid as DmChatThemeId);
        });
        const activeId = selectedConvIdRef.current;
        if (activeId && prefs.themes[activeId]) {
          setChatThemeId(prefs.themes[activeId] as DmChatThemeId);
        }
      }
      if (prefs.note && typeof prefs.note.text === 'string' && typeof prefs.note.updatedAt === 'number') {
        const synced = saveLocalDmNote(uid, prefs.note.text, prefs.note.updatedAt);
        if (synced) setLocalNote(synced);
      }
    });
    return () => {
      unsubRestricted();
      unsubPrefs();
    };
  }, [currentUser?.uid]);

  // Notify parent when an active chat thread opens/closes on mobile (so bottom nav won't cover composer)
  useEffect(() => {
    onThreadOpenChange?.(Boolean(selectedConvId));
  }, [selectedConvId, onThreadOpenChange]);

  useEffect(() => {
    return () => {
      onThreadOpenChange?.(false);
    };
  }, [onThreadOpenChange]);

  // Load per-conversation theme, disappearing preference, pinned message, and auto-saved draft
  useEffect(() => {
    if (pendingMediaRef.current) {
      URL.revokeObjectURL(pendingMediaRef.current.previewUrl);
      setPendingMedia(null);
    }
    if (failedUploadRef.current?.previewUrl) {
      URL.revokeObjectURL(failedUploadRef.current.previewUrl);
    }
    if (!selectedConvId) {
      setDraft('');
      setEditingMsg(null);
      setPinnedMsgIds([]);
      setFailedUpload(null);
      setVoiceRecorderOpen(false);
      return;
    }
    setChatThemeId(loadChatThemeId(selectedConvId));
    setCustomThemeColor(loadCustomChatThemeColor(selectedConvId));
    setDisappearingMode(loadDisappearingSetting(selectedConvId));
    setPinnedMsgIds(loadPinnedMessageIds(selectedConvId));
    const saved = currentUser?.uid ? loadAllDmDrafts(currentUser.uid)[selectedConvId] || '' : '';
    setDraft(saved);
    setEditingMsg(null);
    setFailedUpload(null);
    setVoiceRecorderOpen(false);
    window.requestAnimationFrame(() => {
      if (composerRef.current) {
        composerRef.current.style.height = 'auto';
        if (saved) {
          composerRef.current.style.height = `${Math.min(110, composerRef.current.scrollHeight)}px`;
        }
      }
    });
    setInChatSearchOpen(false);
    setInChatSearchQuery('');
    setInChatSearchIdx(0);
    setChatInfoOpen(false);
    setShowAttachMenu(false);
    setShowEmojiPicker(false);
    setActiveActionMsgId(null);
    setOpenConvMenuId(null);
    setOlderMessages([]);
    setHasMoreHistory(false);
    setLoadingOlder(false);
    setSelectMode(false);
    setSelectedMsgIds(new Set());
    setExpandedEditHistoryMsgId(null);
    if (currentUser?.uid && selectedConvId) {
      setPerChatPrivacy(loadPerChatPrivacy(currentUser.uid, selectedConvId));
      setEditHistoryMap(loadConversationEditHistoryMap(currentUser.uid, selectedConvId));
      setChatWallpaperId(loadChatWallpaperId(currentUser.uid, selectedConvId));
    } else {
      setPerChatPrivacy({ ...DEFAULT_PER_CHAT_PRIVACY });
      setEditHistoryMap({});
      setChatWallpaperId('none');
    }
    return () => {
      flushPendingDraftSync();
    };
  }, [selectedConvId, currentUser?.uid, flushPendingDraftSync]);

  // Load account-scoped pinned/archived conversations, recent stickers, and call privacy on sign-in / account switch
  useEffect(() => {
    const uid = currentUser?.uid || '';
    if (!uid) {
      setPinnedConvIds([]);
      setArchivedConvIds([]);
      setRecentStickers([]);
      setCallPrivacy('everyone');
      setOpenConvMenuId(null);
      return;
    }
    setPinnedConvIds(loadPinnedConversationIds(uid));
    setArchivedConvIds(loadArchivedConversationIds(uid));
    setRecentStickers(loadRecentStickers(uid));
    setCallPrivacy(loadCallPrivacySetting(uid));
    setOpenConvMenuId(null);
  }, [currentUser?.uid]);

  const showToast = useCallback((text: string, tone: 'info' | 'error' = 'info') => {
    setToast({ text, tone });
    window.setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 3400);
  }, []);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Re-evaluate typing / active-now labels periodically
  useEffect(() => {
    const id = window.setInterval(() => setTick((t) => t + 1), 3000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (initialConversationId) {
      setSelectedConvId(initialConversationId);
      onClearInitialConversation?.();
    }
  }, [initialConversationId, onClearInitialConversation]);

  const selectedConv = useMemo(
    () => conversations.find((c) => c.id === selectedConvId) || null,
    [conversations, selectedConvId]
  );

  const otherParticipant = useMemo(
    () =>
      selectedConv && currentUser
        ? resolveLiveParticipantProfile(selectedConv, currentUser.uid, channels)
        : null,
    [selectedConv, currentUser, channels]
  );

  const activeWallpaper = useMemo(
    () => getDmChatWallpaper(chatWallpaperId),
    [chatWallpaperId]
  );

  const isOtherBlocked = Boolean(otherParticipant && blockedUserIds.has(otherParticipant.uid));
  const isOtherRestricted = Boolean(otherParticipant && restrictedUserIds.has(otherParticipant.uid));
  const isIncomingRequest = Boolean(
    selectedConv &&
      currentUser &&
      selectedConv.status === 'request' &&
      selectedConv.initiatorId !== currentUser.uid
  );
  const isMuted = Boolean(selectedConv && currentUser && selectedConv.mutedBy?.includes(currentUser.uid));
  const otherTyping = Boolean(
    currentUser &&
      otherPresence?.showTypingIndicators !== false &&
      isOtherUserTyping(selectedConv, currentUser.uid)
  );
  const activeTheme = useMemo(
    () => getDmChatTheme(chatThemeId, customThemeColor),
    [chatThemeId, customThemeColor]
  );
  const outgoingBubbleInlineStyle: React.CSSProperties | undefined = useMemo(() => {
    if (activeTheme.id !== 'custom') return undefined;
    return {
      backgroundColor: activeTheme.accentHex,
      color: getReadableTextColor(activeTheme.accentHex),
    };
  }, [activeTheme.id, activeTheme.accentHex]);

  // Subscribe to active conversation messages with instant offline cache + outbox hydration
  useEffect(() => {
    if (!selectedConvId || !currentUser?.uid) {
      setMessages([]);
      setOptimisticMessages([]);
      return;
    }
    const uid = currentUser.uid;
    const cachedMsgs = loadDmMessagesCache(uid, selectedConvId);
    const outboxForConv = loadDmOutbox(uid)
      .filter((item) => item.conversationId === selectedConvId)
      .map(queuedItemToOptimisticMessage);

    setMessages(cachedMsgs);
    setOptimisticMessages(outboxForConv);
    setLoadingMessages(cachedMsgs.length === 0);
    setMessagesError(null);

    const unsub = subscribeMessages(
      selectedConvId,
      (items) => {
        setMessages(items);
        if (items.length >= 80) {
          setHasMoreHistory(true);
        }
        saveDmMessagesCache(uid, selectedConvId, items);
        setLoadingMessages(false);
        setMessagesError(null);
        // Clear optimistic & queued outbox items once confirmed in Firestore snapshot
        const confirmedClientIds = new Set(items.map((m) => m.clientId).filter(Boolean));
        for (const cid of confirmedClientIds) {
          if (cid) removeDmOutboxItem(uid, cid);
        }
        setOptimisticMessages((prev) =>
          prev.filter((m) => !m.clientId || !confirmedClientIds.has(m.clientId))
        );
        setQueuedTotalCount(
          loadDmOutbox(uid).filter((i) => i.status === 'queued' || i.status === 'sending').length
        );
      },
      (err) => {
        setLoadingMessages(false);
        if (cachedMsgs.length === 0 && !isTransientNetworkError(err)) {
          setMessagesError(formatFriendlyDmError(err, 'Unable to load messages. Check permissions or connection.'));
        }
      }
    );
    return unsub;
  }, [selectedConvId, currentUser?.uid]);

  // Keep queued badge count synced and auto-flush pending outbox messages when online
  const flushOutboxQueue = useCallback(async () => {
    if (!currentUser?.uid || flushingOutboxRef.current) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;

    const uid = currentUser.uid;
    const { items: recoveredOutbox } = recoverStuckSendingOutboxItems(uid);
    const pending = recoveredOutbox.filter((item) => shouldRetryOutboxItem(item));
    setQueuedTotalCount(
      recoveredOutbox.filter((item) => item.status === 'queued' || item.status === 'sending').length
    );
    if (pending.length === 0) return;

    flushingOutboxRef.current = true;
    setIsFlushingQueue(true);
    try {
      for (let i = 0; i < pending.length; i++) {
        if (typeof navigator !== 'undefined' && !navigator.onLine) break;
        const item = pending[i];
        const conv = conversations.find((c) => c.id === item.conversationId);
        if (!conv) continue;

        updateDmOutboxStatus(uid, item.clientId, 'sending', { incrementAttempt: true });
        if (selectedConvId === item.conversationId) {
          setOptimisticMessages((prev) =>
            prev.map((m) => (m.clientId === item.clientId ? { ...m, localStatus: 'sending', localError: undefined } : m))
          );
        }

        try {
          await sendDmMessage({
            conversation: conv,
            senderId: item.senderId,
            type: item.type,
            text: item.text,
            mediaUrl: item.mediaUrl,
            mediaStoragePath: item.mediaStoragePath,
            mediaMimeType: item.mediaMimeType,
            mediaName: item.mediaName,
            mediaSize: item.mediaSize,
            audioDurationSec: item.audioDurationSec,
            sharedContent: item.sharedContent,
            replyTo: item.replyTo,
            clientId: item.clientId,
          });
          removeDmOutboxItem(uid, item.clientId);
          // Respect client-side DM rate limiter interval between sequential sends
          if (i < pending.length - 1) {
            await new Promise((resolve) => window.setTimeout(resolve, 450));
          }
        } catch (err) {
          const nextAttempts = (item.attempts || 0) + 1;
          if (isTransientNetworkError(err) && nextAttempts < MAX_OUTBOX_AUTO_ATTEMPTS) {
            const backoffMs = computeOutboxBackoffMs(nextAttempts);
            updateDmOutboxStatus(uid, item.clientId, 'queued', {
              nextRetryAt: Date.now() + backoffMs,
            });
            if (selectedConvId === item.conversationId) {
              setOptimisticMessages((prev) =>
                prev.map((m) => (m.clientId === item.clientId ? { ...m, localStatus: 'queued' } : m))
              );
            }
            break;
          }
          const msg = formatFriendlyDmError(err, 'Failed to send');
          updateDmOutboxStatus(uid, item.clientId, 'failed', {
            lastError: msg,
            nextRetryAt: null,
          });
          if (selectedConvId === item.conversationId) {
            setOptimisticMessages((prev) =>
              prev.map((m) =>
                m.clientId === item.clientId ? { ...m, localStatus: 'failed', localError: msg } : m
              )
            );
          }
        }
      }
    } finally {
      flushingOutboxRef.current = false;
      setIsFlushingQueue(false);
      setQueuedTotalCount(
        loadDmOutbox(uid).filter((i) => i.status === 'queued' || i.status === 'sending').length
      );
    }
  }, [currentUser?.uid, conversations, selectedConvId]);

  useEffect(() => {
    if (!currentUser?.uid) {
      setQueuedTotalCount(0);
      return;
    }
    setQueuedTotalCount(
      loadDmOutbox(currentUser.uid).filter((i) => i.status === 'queued' || i.status === 'sending').length
    );
    if (isOnline && conversations.length > 0) {
      void flushOutboxQueue();
    }
  }, [isOnline, currentUser?.uid, conversations.length, flushOutboxQueue]);

  // Subscribe to real call history for active conversation (read-only, participant-scoped)
  useEffect(() => {
    if (!selectedConvId || !currentUser?.uid) {
      setCallHistory([]);
      return;
    }
    const unsub = subscribeConversationCallHistory(
      currentUser.uid,
      selectedConvId,
      setCallHistory,
      () => {
        // Silently degrade if calls rules aren't deployed yet
        setCallHistory([]);
      }
    );
    return unsub;
  }, [selectedConvId, currentUser?.uid]);

  // Mark conversation delivered & read when opened (skip redundant Firestore writes when already delivered)
  useEffect(() => {
    if (!selectedConv || !currentUser?.uid) return;
    const shareReceipt =
      myPresence?.showReadReceipts !== false && !perChatPrivacy.hideReadReceipts;
    const hasIncomingMessage =
      Boolean(selectedConv.lastMessageSenderId) &&
      selectedConv.lastMessageSenderId !== currentUser.uid;
    const alreadyDelivered =
      (selectedConv.lastDeliveredAt?.[currentUser.uid] || 0) >=
      (selectedConv.lastMessageAt || 0);
    if (hasIncomingMessage && !alreadyDelivered) {
      void markConversationDelivered(selectedConv.id, currentUser.uid);
    }
    if ((selectedConv.unreadCounts?.[currentUser.uid] || 0) > 0) {
      void markConversationRead(selectedConv.id, currentUser.uid, shareReceipt);
    }
  }, [
    selectedConv?.id,
    selectedConv?.lastMessageId,
    selectedConv?.lastMessageSenderId,
    selectedConv?.lastMessageAt,
    currentUser?.uid,
    myPresence?.showReadReceipts,
    perChatPrivacy.hideReadReceipts,
  ]);

  // Register Android back button handler to close DM layers in proper order
  useEffect(() => {
    if (!onRegisterBackHandler) return;
    onRegisterBackHandler(() => {
      if (lightboxMedia) {
        setLightboxMedia(null);
        return true;
      }
      if (safetyConfirm) {
        setSafetyConfirm(null);
        return true;
      }
      if (unsendConfirmMsg) {
        setUnsendConfirmMsg(null);
        return true;
      }
      if (reportTarget) {
        setReportTarget(null);
        return true;
      }
      if (forwardingMsg) {
        setForwardingMsg(null);
        return true;
      }
      if (noteModalOpen) {
        setNoteModalOpen(false);
        return true;
      }
      if (newChatOpen) {
        setNewChatOpen(false);
        return true;
      }
      if (filterSheetOpen) {
        setFilterSheetOpen(false);
        return true;
      }
      if (showSharePicker) {
        setShowSharePicker(false);
        return true;
      }
      if (privacyModalOpen) {
        setPrivacyModalOpen(false);
        return true;
      }
      if (chatInfoOpen) {
        setChatInfoOpen(false);
        return true;
      }
      if (voiceRecorderOpen) {
        setVoiceRecorderOpen(false);
        return true;
      }
      if (openConvMenuId) {
        setOpenConvMenuId(null);
        return true;
      }
      if (activeActionMsgId) {
        setActiveActionMsgId(null);
        return true;
      }
      if (expandedEditHistoryMsgId) {
        setExpandedEditHistoryMsgId(null);
        return true;
      }
      if (showEmojiPicker) {
        setShowEmojiPicker(false);
        return true;
      }
      if (showAttachMenu) {
        setShowAttachMenu(false);
        return true;
      }
      if (editingMsg) {
        setEditingMsg(null);
        setDraft('');
        return true;
      }
      if (selectMode) {
        setSelectMode(false);
        setSelectedMsgIds(new Set());
        return true;
      }
      if (inChatSearchOpen) {
        setInChatSearchOpen(false);
        setInChatSearchQuery('');
        return true;
      }
      if (selectedConvId) {
        setSelectedConvId(null);
        return true;
      }
      return false;
    });
    return () => {
      onRegisterBackHandler(null);
    };
  }, [
    onRegisterBackHandler,
    lightboxMedia,
    safetyConfirm,
    unsendConfirmMsg,
    reportTarget,
    forwardingMsg,
    noteModalOpen,
    newChatOpen,
    filterSheetOpen,
    showSharePicker,
    privacyModalOpen,
    chatInfoOpen,
    voiceRecorderOpen,
    openConvMenuId,
    activeActionMsgId,
    expandedEditHistoryMsgId,
    showEmojiPicker,
    showAttachMenu,
    editingMsg,
    selectMode,
    inChatSearchOpen,
    selectedConvId,
  ]);

  // Subscribe to peer presence
  useEffect(() => {
    if (!otherParticipant?.uid) {
      setOtherPresence(null);
      return;
    }
    return subscribeUserPresence(otherParticipant.uid, setOtherPresence);
  }, [otherParticipant?.uid]);

  // Scroll to bottom when messages or calls change
  useEffect(() => {
    if (inChatSearchOpen && inChatSearchQuery.trim()) return;
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, optimisticMessages.length, callHistory.length, selectedConvId, inChatSearchOpen, inChatSearchQuery]);

  // Cleanup pending long-press timer on unmount
  useEffect(() => {
    return () => {
      if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
    };
  }, []);

  // Flush pending DM draft cloud sync safely when leaving tab/app or unmounting
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flushPendingDraftSync();
    };
    const onPageExit = () => flushPendingDraftSync();
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageExit);
    window.addEventListener('beforeunload', onPageExit);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageExit);
      window.removeEventListener('beforeunload', onPageExit);
      flushPendingDraftSync();
    };
  }, [flushPendingDraftSync]);

  useEffect(() => {
    return () => {
      if (pendingMediaRef.current) {
        URL.revokeObjectURL(pendingMediaRef.current.previewUrl);
      }
      if (failedUploadRef.current?.previewUrl) {
        URL.revokeObjectURL(failedUploadRef.current.previewUrl);
      }
    };
  }, []);

  // Load directory for New Message modal
  useEffect(() => {
    if (!newChatOpen || !currentUser?.uid) return;
    let active = true;
    setLoadingDirectory(true);
    fetchMessageableUsers(currentUser.uid, directorySearch)
      .then((list) => {
        if (active) setDirectoryUsers(list);
      })
      .finally(() => {
        if (active) setLoadingDirectory(false);
      });
    return () => {
      active = false;
    };
  }, [newChatOpen, directorySearch, currentUser?.uid]);

  // Filtered conversations + real peers for quick-access strip
  const {
    allCount,
    primaryCount,
    requestsCount,
    archivedCount,
    archivedUnreadCount,
    unreadCount,
    activeTabCount,
    activeTabUnreadCount,
    activeTabUnansweredCount,
    recentPeers,
    filteredConversations,
  } = useMemo(() => {
    if (!currentUser) {
      return {
        allCount: 0,
        primaryCount: 0,
        requestsCount: 0,
        archivedCount: 0,
        archivedUnreadCount: 0,
        unreadCount: 0,
        activeTabCount: 0,
        activeTabUnreadCount: 0,
        activeTabUnansweredCount: 0,
        recentPeers: [] as { convId: string; profile: DmParticipantProfile; unread: number }[],
        filteredConversations: [] as DmConversation[],
      };
    }
    const allVisible: DmConversation[] = [];
    const primary: DmConversation[] = [];
    const requests: DmConversation[] = [];
    const archived: DmConversation[] = [];
    const archivedSet = new Set(archivedConvIds);
    let primaryUnreadTotal = 0;
    let archivedUnreadTotal = 0;
    const peers: { convId: string; profile: DmParticipantProfile; unread: number }[] = [];

    for (const c of conversations) {
      if (c.hiddenFor?.includes(currentUser.uid)) continue;
      const other = resolveLiveParticipantProfile(c, currentUser.uid, channels);
      if (other && blockedUserIds.has(other.uid)) continue;
      const unreadVal = c.unreadCounts?.[currentUser.uid] || 0;
      if (archivedSet.has(c.id)) {
        archived.push(c);
        if (unreadVal > 0) archivedUnreadTotal++;
        continue;
      }
      allVisible.push(c);
      const isReq =
        (c.status === 'request' && c.initiatorId !== currentUser.uid) ||
        Boolean(other && restrictedUserIds.has(other.uid));
      if (isReq) {
        requests.push(c);
      } else {
        primary.push(c);
        if (unreadVal > 0) primaryUnreadTotal++;
        if (other && peers.length < 12) {
          peers.push({ convId: c.id, profile: other, unread: unreadVal });
        }
      }
    }

    const base =
      inboxTab === 'requests'
        ? requests
        : inboxTab === 'archived'
        ? archived
        : inboxTab === 'all'
        ? allVisible
        : primary;
    const filterCountBase =
      inboxTab === 'all' ? allVisible : inboxTab === 'archived' ? archived : primary;
    let tabUnread = 0;
    let tabUnanswered = 0;
    for (const c of filterCountBase) {
      if ((c.unreadCounts?.[currentUser.uid] || 0) > 0) tabUnread++;
      if (matchesDmInboxFilter(c, currentUser.uid, 'unanswered')) tabUnanswered++;
    }

    const byFilter =
      inboxTab === 'requests' || inboxTab === 'archived'
        ? base
        : base.filter((c) => matchesDmInboxFilter(c, currentUser.uid, inboxFilter));
    const q = searchQuery.trim().toLowerCase();
    const filteredRaw = q
      ? byFilter.filter((c) => {
          const other = resolveLiveParticipantProfile(c, currentUser.uid, channels);
          const draftText = draftsByConv[c.id] || '';
          return (
            other?.name.toLowerCase().includes(q) ||
            other?.handle.toLowerCase().includes(q) ||
            c.lastMessageText.toLowerCase().includes(q) ||
            draftText.toLowerCase().includes(q)
          );
        })
      : byFilter;
    const filtered = sortConversationsWithPinsAndMode(
      filteredRaw,
      pinnedConvIds,
      inboxSortMode,
      currentUser.uid
    );

    return {
      allCount: allVisible.length,
      primaryCount: primary.length,
      requestsCount: requests.length,
      archivedCount: archived.length,
      archivedUnreadCount: archivedUnreadTotal,
      unreadCount: primaryUnreadTotal,
      activeTabCount: filterCountBase.length,
      activeTabUnreadCount: tabUnread,
      activeTabUnansweredCount: tabUnanswered,
      recentPeers: peers,
      filteredConversations: filtered,
    };
  }, [
    conversations,
    currentUser,
    channels,
    inboxTab,
    inboxFilter,
    inboxSortMode,
    searchQuery,
    blockedUserIds,
    restrictedUserIds,
    draftsByConv,
    pinnedConvIds,
    archivedConvIds,
  ]);

  const combinedMessages = useMemo(() => {
    if (!currentUser) return [];
    return mergeConversationMessages(olderMessages, messages, optimisticMessages, currentUser.uid);
  }, [olderMessages, messages, optimisticMessages, currentUser]);

  const filteredEmojis = useMemo(() => filterDmEmojis(emojiSearch), [emojiSearch]);

  const gifValidation = useMemo(() => {
    if (!gifUrlInput.trim()) return null;
    return validateSafeGifUrl(gifUrlInput);
  }, [gifUrlInput]);

  const selectedMessagesList = useMemo(
    () => combinedMessages.filter((m) => selectedMsgIds.has(m.id)),
    [combinedMessages, selectedMsgIds]
  );

  const canBulkUnsend = useMemo(
    () => Boolean(currentUser && canDeleteAllForEveryone(selectedMessagesList, currentUser.uid)),
    [selectedMessagesList, currentUser]
  );

  const handleTogglePinConv = useCallback(
    (convId: string) => {
      if (!currentUser?.uid) return;
      setPinnedConvIds((prev) => {
        const isPinned = prev.includes(convId);
        if (!isPinned && prev.length >= DM_MAX_PINNED_CONVERSATIONS) {
          showToast(`You can pin up to ${DM_MAX_PINNED_CONVERSATIONS} conversations.`, 'error');
          return prev;
        }
        const next = isPinned ? prev.filter((id) => id !== convId) : [convId, ...prev];
        const saved = savePinnedConversationIds(currentUser.uid, next);
        showToast(isPinned ? 'Conversation unpinned.' : 'Conversation pinned to top.');
        return saved;
      });
      setOpenConvMenuId(null);
    },
    [currentUser?.uid, showToast]
  );

  const handleToggleArchiveConv = useCallback(
    (convId: string) => {
      if (!currentUser?.uid) return;
      setArchivedConvIds((prev) => {
        const isArchived = prev.includes(convId);
        const next = isArchived ? prev.filter((id) => id !== convId) : [...prev, convId];
        const saved = saveArchivedConversationIds(currentUser.uid, next);
        showToast(isArchived ? 'Moved back to Primary inbox.' : 'Conversation archived.');
        return saved;
      });
      setOpenConvMenuId(null);
    },
    [currentUser?.uid, showToast]
  );

  const handleLoadOlderMessages = useCallback(async () => {
    if (!selectedConvId || loadingOlder || !hasMoreHistory) return;
    const allLoaded = [...olderMessages, ...messages];
    if (allLoaded.length === 0) {
      setHasMoreHistory(false);
      return;
    }
    const earliest = Math.min(...allLoaded.map((m) => m.createdAt));
    const scrollEl = messagesScrollRef.current;
    const prevScrollHeight = scrollEl?.scrollHeight ?? 0;
    const prevScrollTop = scrollEl?.scrollTop ?? 0;

    setLoadingOlder(true);
    try {
      const res = await fetchOlderMessages(selectedConvId, earliest, 50);
      setHasMoreHistory(res.hasMore);
      if (res.messages.length > 0) {
        setOlderMessages((prev) => {
          const map = new Map<string, DmMessage>();
          for (const m of res.messages) map.set(m.id, m);
          for (const m of prev) map.set(m.id, m);
          return Array.from(map.values()).sort(
            (a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id)
          );
        });
        window.requestAnimationFrame(() => {
          if (messagesScrollRef.current) {
            const delta = messagesScrollRef.current.scrollHeight - prevScrollHeight;
            messagesScrollRef.current.scrollTop = prevScrollTop + delta;
          }
        });
      }
    } catch (err) {
      showToast(formatFriendlyDmError(err, 'Could not load older messages.'), 'error');
    } finally {
      setLoadingOlder(false);
    }
  }, [selectedConvId, loadingOlder, hasMoreHistory, olderMessages, messages, showToast]);

  const toggleMessageSelection = useCallback((msgId: string) => {
    setSelectedMsgIds((prev) => {
      const next = new Set(prev);
      if (next.has(msgId)) next.delete(msgId);
      else next.add(msgId);
      return next;
    });
  }, []);

  const exitSelectMode = useCallback(() => {
    setSelectMode(false);
    setSelectedMsgIds(new Set());
  }, []);

  const timelineItems = useMemo(
    () => buildDmTimelineItems(combinedMessages, callHistory),
    [combinedMessages, callHistory]
  );

  const searchMatches = useMemo(() => {
    const q = inChatSearchQuery.trim().toLowerCase();
    if (!q) return [] as string[];
    return combinedMessages
      .filter(
        (m) =>
          !m.unsent &&
          (m.text?.toLowerCase().includes(q) ||
            m.sharedContent?.title?.toLowerCase().includes(q) ||
            m.mediaName?.toLowerCase().includes(q))
      )
      .map((m) => m.id);
  }, [combinedMessages, inChatSearchQuery]);

  const searchMatchMessages = useMemo(() => {
    if (searchMatches.length === 0) return [] as DmMessage[];
    const idSet = new Set(searchMatches);
    return combinedMessages.filter((m) => idSet.has(m.id)).slice(-30).reverse();
  }, [combinedMessages, searchMatches]);

  const scrollToMessageById = useCallback((messageId: string) => {
    const node = msgRefsMap.current.get(messageId);
    if (!node) return;
    node.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightedMsgId(messageId);
    window.setTimeout(() => {
      setHighlightedMsgId((prev) => (prev === messageId ? null : prev));
    }, 1600);
  }, []);

  const jumpToMatch = useCallback(
    (index: number) => {
      if (searchMatches.length === 0) return;
      const wrapped = ((index % searchMatches.length) + searchMatches.length) % searchMatches.length;
      setInChatSearchIdx(wrapped);
      scrollToMessageById(searchMatches[wrapped]);
    },
    [searchMatches, scrollToMessageById]
  );

  const pinnedMessages = useMemo(() => {
    const remotePinned = combinedMessages.filter((m) => !m.unsent && m.pinnedAt);
    const localIds = new Set(pinnedMsgIds);
    const seen = new Set<string>();
    const merged: DmMessage[] = [];
    for (const m of [...remotePinned].sort((a, b) => (b.pinnedAt || 0) - (a.pinnedAt || 0))) {
      if (!seen.has(m.id)) {
        seen.add(m.id);
        merged.push(m);
      }
    }
    for (const m of combinedMessages) {
      if (!m.unsent && localIds.has(m.id) && !seen.has(m.id)) {
        seen.add(m.id);
        merged.push(m);
      }
    }
    return merged;
  }, [combinedMessages, pinnedMsgIds]);

  const pinnedMessage = pinnedMessages[0] || null;

  const handleSelectTheme = useCallback(
    (nextTheme: DmChatThemeId, customHex?: string) => {
      if (!selectedConvId) return;
      setChatThemeId(nextTheme);
      saveChatThemeId(selectedConvId, nextTheme);
      if (nextTheme === 'custom' && customHex) {
        setCustomThemeColor(customHex.toUpperCase());
        saveCustomChatThemeColor(selectedConvId, customHex);
      }
      if (currentUser?.uid) {
        const themeMap = loadAllChatThemeIds(conversations.map((c) => c.id));
        themeMap[selectedConvId] = nextTheme;
        void syncPrivateDmPreferences(currentUser.uid, { themes: themeMap }).then((status) => {
          showToast(
            status === 'synced'
              ? 'Chat theme applied and synced.'
              : 'Chat theme applied (saved on this device).'
          );
        });
      } else {
        showToast('Chat theme applied.');
      }
    },
    [selectedConvId, currentUser?.uid, conversations, showToast]
  );

  const handleTogglePin = useCallback(
    async (msg: DmMessage) => {
      if (!selectedConvId || !currentUser?.uid || msg.unsent) return;
      const isCurrentlyPinned = pinnedMessages.some((pm) => pm.id === msg.id);
      const nextIds = isCurrentlyPinned
        ? pinnedMsgIds.filter((id) => id !== msg.id)
        : [msg.id, ...pinnedMsgIds.filter((id) => id !== msg.id)];
      setPinnedMsgIds(nextIds);
      savePinnedMessageIds(selectedConvId, nextIds);
      setActiveActionMsgId(null);
      const status = await togglePinDmMessage(selectedConvId, msg.id, currentUser.uid, !isCurrentlyPinned);
      if (isCurrentlyPinned) {
        showToast(status === 'synced' ? 'Message unpinned.' : 'Message unpinned on this device.');
      } else {
        showToast(
          status === 'synced'
            ? 'Message pinned for both participants.'
            : 'Pinned on this device (rules update needed to share).'
        );
      }
    },
    [selectedConvId, currentUser?.uid, pinnedMessages, pinnedMsgIds, showToast]
  );

  const handleForwardToConversation = useCallback(
    async (targetConv: DmConversation) => {
      if (!forwardingMsg || !currentUser?.uid) return;
      const targetOther = resolveLiveParticipantProfile(targetConv, currentUser.uid, channels);
      setForwardingToConvId(targetConv.id);
      try {
        await sendDmMessage({
          conversation: targetConv,
          senderId: currentUser.uid,
          type: forwardingMsg.type,
          text: forwardingMsg.text,
          mediaUrl: forwardingMsg.mediaUrl,
          mediaStoragePath: forwardingMsg.mediaStoragePath,
          mediaMimeType: forwardingMsg.mediaMimeType,
          mediaName: forwardingMsg.mediaName,
          mediaSize: forwardingMsg.mediaSize,
          sharedContent: forwardingMsg.sharedContent,
          forwarded: true,
        });
        setForwardingMsg(null);
        setForwardSearch('');
        showToast(`Forwarded to ${targetOther?.name || 'chat'}.`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Could not forward message.', 'error');
      } finally {
        setForwardingToConvId(null);
      }
    },
    [forwardingMsg, currentUser?.uid, channels, showToast]
  );

  const handleSelectDisappearing = useCallback(
    (nextMode: DisappearingMode) => {
      if (!selectedConvId) return;
      setDisappearingMode(nextMode);
      saveDisappearingSetting(selectedConvId, nextMode);
      showToast(
        nextMode === 'off'
          ? 'Disappearing messages turned off.'
          : nextMode === '30d'
          ? '30-day disappearing set (local preview — current rules cap server expiry at 8 days).'
          : `Disappearing messages set to ${nextMode}. New messages include an expiry timestamp.`
      );
    },
    [selectedConvId, showToast]
  );

  const handleConfirmSafetyAction = useCallback(async () => {
    if (!safetyConfirm || !currentUser?.uid) return;
    const { action, uid, name, conversationId } = safetyConfirm;
    setSafetyConfirm(null);
    if (action === 'restrict') {
      const next = new Set(restrictedUserIds);
      next.add(uid);
      setRestrictedUserIds(next);
      saveRestrictedUserIds(currentUser.uid, next);
      try {
        await syncRestrictedUsers(currentUser.uid, next);
        showToast(`${name} restricted privately and moved to Requests.`);
      } catch {
        showToast(`${name} restricted on this device (sync pending).`);
      }
    } else if (action === 'unrestrict') {
      const next = new Set(restrictedUserIds);
      next.delete(uid);
      setRestrictedUserIds(next);
      saveRestrictedUserIds(currentUser.uid, next);
      try {
        await syncRestrictedUsers(currentUser.uid, next);
        showToast(`${name} unrestricted.`);
      } catch {
        showToast(`${name} unrestricted on this device (sync pending).`);
      }
    } else if (action === 'block') {
      await blockUserDm(currentUser.uid, uid);
      setChatInfoOpen(false);
      showToast(`Blocked ${name}.`);
    } else if (action === 'unblock') {
      await unblockUserDm(currentUser.uid, uid);
      showToast(`Unblocked ${name}.`);
    } else if (action === 'delete_conversation' && conversationId) {
      try {
        await deleteConversationForMe(conversationId, currentUser.uid);
        setChatInfoOpen(false);
        setSelectedConvId(null);
        showToast('Conversation deleted from your inbox.');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Could not delete conversation.', 'error');
      }
    }
  }, [safetyConfirm, currentUser?.uid, restrictedUserIds, showToast]);

  const handleTriggerHeartReact = useCallback(
    (msg: DmMessage) => {
      if (!selectedConv || !currentUser?.uid || msg.unsent || msg.localStatus) return;
      setHeartBurstMsgId(msg.id);
      window.setTimeout(() => {
        setHeartBurstMsgId((prev) => (prev === msg.id ? null : prev));
      }, 720);
      const myReaction = msg.reactions?.[currentUser.uid];
      if (myReaction !== '❤️') {
        void toggleMessageReaction(selectedConv.id, msg.id, currentUser.uid, '❤️', myReaction);
      }
    },
    [selectedConv, currentUser?.uid]
  );

  const handleBubbleTap = useCallback(
    (e: React.MouseEvent, msg: DmMessage) => {
      e.stopPropagation();
      if (longPressTriggeredRef.current) {
        longPressTriggeredRef.current = false;
        return;
      }
      if (msg.unsent) return;
      const now = Date.now();
      if (lastTapRef.current.msgId === msg.id && now - lastTapRef.current.ts < 310) {
        lastTapRef.current = { msgId: '', ts: 0 };
        handleTriggerHeartReact(msg);
        return;
      }
      lastTapRef.current = { msgId: msg.id, ts: now };
      setActiveActionMsgId((prev) => (prev === msg.id ? null : msg.id));
    },
    [handleTriggerHeartReact]
  );

  const handleBubbleTouchStart = useCallback((msg: DmMessage) => {
    if (msg.unsent) return;
    longPressTriggeredRef.current = false;
    if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTriggeredRef.current = true;
      setActiveActionMsgId(msg.id);
    }, 450);
  }, []);

  const handleBubbleTouchEnd = useCallback(() => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }, []);

  const handleSendVoiceBlob = useCallback(
    async (
      blob: Blob,
      durationSec: number,
      mimeType: string,
      clientId?: string
    ): Promise<{ ok: boolean; error?: string; retryable?: boolean }> => {
      if (!selectedConv || !currentUser?.uid) {
        return {
          ok: false,
          error: 'Open a conversation before sending a voice message.',
          retryable: false,
        };
      }
      const effectiveClientId =
        clientId || `voice_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      if (inFlightVoiceIdsRef.current.has(effectiveClientId)) {
        return { ok: false, error: 'Upload already in progress for this voice note.', retryable: false };
      }
      const cleanMime = (mimeType || blob.type || 'audio/webm').split(';')[0].trim() || 'audio/webm';
      const persistDraft = async (lastError: string): Promise<'indexeddb' | 'memory'> => {
        const existing = pendingVoiceDrafts.find((d) => d.clientId === effectiveClientId);
        const draft: PendingVoiceDraft = {
          clientId: effectiveClientId,
          ownerUid: currentUser.uid,
          conversationId: selectedConv.id,
          blob,
          mimeType: cleanMime,
          durationSec: Math.max(1, Math.round(durationSec || 1)),
          sizeBytes: blob.size,
          createdAt: existing?.createdAt ?? Date.now(),
          attempts: (existing?.attempts ?? 0) + 1,
          lastError,
        };
        const target = await savePendingVoiceDraft(draft);
        setPendingVoiceDrafts((prev) => [
          draft,
          ...prev.filter((d) => d.clientId !== effectiveClientId),
        ]);
        return target;
      };

      const onlineNow = isOnline && (typeof navigator === 'undefined' || navigator.onLine);
      if (!onlineNow) {
        const target = await persistDraft(
          'Voice messages need an internet connection to upload.'
        );
        const msg =
          target === 'indexeddb'
            ? 'Offline — recording saved on this device to retry when back online.'
            : 'Offline — recording kept temporarily in memory while this chat stays open.';
        return { ok: false, error: msg, retryable: true };
      }
      inFlightVoiceIdsRef.current.add(effectiveClientId);
      setVoiceUploadProgress(0);
      try {
        const ext = cleanMime.includes('mp4')
          ? 'm4a'
          : cleanMime.includes('ogg')
          ? 'ogg'
          : cleanMime.includes('mpeg')
          ? 'mp3'
          : cleanMime.includes('wav')
          ? 'wav'
          : 'webm';
        const fileName = `voice_${Math.round(durationSec)}s.${ext}`;
        const audioFile = new File([blob], fileName, { type: cleanMime });
        const uploaded = await uploadDmAudioNote({
          conversationId: selectedConv.id,
          file: audioFile,
          onProgress: (pct) => setVoiceUploadProgress(pct),
        });
        const sendOutcome = await executeSend({
          type: 'audio',
          text: '',
          mediaUrl: uploaded.downloadUrl,
          mediaStoragePath: uploaded.storagePath,
          mediaMimeType: uploaded.contentType,
          mediaName: fileName,
          mediaSize: audioFile.size,
          audioDurationSec: Math.max(1, Math.round(durationSec)),
          retryClientId: effectiveClientId,
        });
        // Delete local pending recording ONLY after confirmed remote upload AND confirmed Firestore send.
        if (sendOutcome === 'sent') {
          await deletePendingVoiceDraft(currentUser.uid, selectedConv.id, effectiveClientId);
          setPendingVoiceDrafts((prev) => prev.filter((d) => d.clientId !== effectiveClientId));
          showToast('Voice message sent.');
          return { ok: true };
        }
        const msg =
          sendOutcome === 'queued'
            ? 'Upload succeeded, message queued for delivery. Local copy kept until confirmed.'
            : 'Message could not be delivered yet. Your recording is kept safely to retry.';
        await persistDraft(msg);
        return { ok: false, error: msg, retryable: true };
      } catch (err) {
        const detail = classifyDmStorageErrorDetail(err, 'audio', { isOnline: onlineNow });
        await persistDraft(detail.message);
        showToast(detail.message, 'error');
        return { ok: false, error: detail.message, retryable: detail.retryable };
      } finally {
        inFlightVoiceIdsRef.current.delete(effectiveClientId);
        setVoiceUploadProgress(null);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selectedConv, currentUser?.uid, isOnline, showToast, pendingVoiceDrafts]
  );

  const stopPendingVoicePreview = useCallback(() => {
    if (draftAudioRef.current) {
      draftAudioRef.current.pause();
      draftAudioRef.current.src = '';
      draftAudioRef.current = null;
    }
    if (draftAudioUrlRef.current) {
      URL.revokeObjectURL(draftAudioUrlRef.current);
      draftAudioUrlRef.current = null;
    }
    setPlayingVoiceDraftId(null);
  }, []);

  // Restore any failed/pending local voice recordings when switching conversations.
  useEffect(() => {
    stopPendingVoicePreview();
    const uid = currentUser?.uid;
    const convId = selectedConvId;
    if (!uid || !convId) {
      setPendingVoiceDrafts([]);
      return;
    }
    let active = true;
    void listPendingVoiceDrafts(uid, convId).then((drafts) => {
      if (active) setPendingVoiceDrafts(drafts);
    });
    return () => {
      active = false;
      stopPendingVoicePreview();
    };
  }, [currentUser?.uid, selectedConvId, stopPendingVoicePreview]);

  const handleTogglePlayPendingVoiceDraft = useCallback(
    (draft: PendingVoiceDraft) => {
      if (playingVoiceDraftId === draft.clientId) {
        stopPendingVoicePreview();
        return;
      }
      stopPendingVoicePreview();
      try {
        const url = URL.createObjectURL(draft.blob);
        const audio = new Audio(url);
        draftAudioUrlRef.current = url;
        draftAudioRef.current = audio;
        audio.onended = () => stopPendingVoicePreview();
        audio.onerror = () => {
          stopPendingVoicePreview();
          showToast('Could not play this saved voice note.', 'error');
        };
        setPlayingVoiceDraftId(draft.clientId);
        void audio.play().catch(() => {
          stopPendingVoicePreview();
          showToast('Tap again to play the saved voice note.', 'error');
        });
      } catch {
        stopPendingVoicePreview();
        showToast('Could not open this saved voice note.', 'error');
      }
    },
    [playingVoiceDraftId, stopPendingVoicePreview, showToast]
  );

  const handleDiscardPendingVoiceDraft = useCallback(
    async (clientId: string) => {
      if (playingVoiceDraftId === clientId) {
        stopPendingVoicePreview();
      }
      if (!currentUser?.uid || !selectedConvId) return;
      await deletePendingVoiceDraft(currentUser.uid, selectedConvId, clientId);
      setPendingVoiceDrafts((prev) => prev.filter((d) => d.clientId !== clientId));
    },
    [currentUser?.uid, selectedConvId, playingVoiceDraftId, stopPendingVoicePreview]
  );

  const handleRetryPendingVoiceDraft = useCallback(
    async (draft: PendingVoiceDraft) => {
      setRetryingVoiceDraftId(draft.clientId);
      try {
        await handleSendVoiceBlob(draft.blob, draft.durationSec, draft.mimeType, draft.clientId);
      } finally {
        setRetryingVoiceDraftId(null);
      }
    },
    [handleSendVoiceBlob]
  );

  const handleDraftChange = (value: string) => {
    const capped = value.slice(0, DM_MAX_TEXT_LENGTH);
    setDraft(capped);
    if (!editingMsg && currentUser?.uid && selectedConvId) {
      const nextDrafts = saveDmDraft(currentUser.uid, selectedConvId, capped);
      setDraftsByConv(nextDrafts);
      pendingDraftSyncRef.current = { uid: currentUser.uid, drafts: nextDrafts };
      if (draftSyncTimerRef.current) window.clearTimeout(draftSyncTimerRef.current);
      draftSyncTimerRef.current = window.setTimeout(() => {
        flushPendingDraftSync();
      }, 6000);
    }
    if (composerRef.current) {
      composerRef.current.style.height = 'auto';
      composerRef.current.style.height = `${Math.min(110, composerRef.current.scrollHeight)}px`;
    }
    if (!selectedConv || !currentUser?.uid || isOtherBlocked) return;
    if (myPresence?.showTypingIndicators === false || perChatPrivacy.hideTyping) return;
    const now = Date.now();
    if (value.trim() && now - lastTypingSentRef.current > 2500) {
      lastTypingSentRef.current = now;
      void setTypingStatus(selectedConv.id, currentUser.uid, true);
    }
    if (typingTimeoutRef.current) window.clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = window.setTimeout(() => {
      void setTypingStatus(selectedConv.id, currentUser.uid, false);
    }, 3500);
  };

  const handleStartChatWithUser = async (targetUser: DmDirectoryUser) => {
    if (!currentUser) return;
    try {
      const conv = await getOrCreateConversation({
        sender: currentUser,
        recipient: {
          uid: targetUser.uid,
          channelId: targetUser.channelId,
          name: targetUser.name,
          handle: targetUser.handle,
          avatar: targetUser.avatar,
          verified: targetUser.verified,
        },
      });
      setSelectedConvId(conv.id);
      setNewChatOpen(false);
      setDirectorySearch('');
      setInboxTab(conv.status === 'request' && conv.initiatorId !== currentUser.uid ? 'requests' : 'primary');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not open conversation.', 'error');
    }
  };

  const executeSend = async (params: {
    type: DmMessage['type'];
    text: string;
    mediaUrl?: string;
    mediaStoragePath?: string;
    mediaMimeType?: string;
    mediaName?: string;
    mediaSize?: number;
    audioDurationSec?: number;
    sharedContent?: DmSharedContent;
    retryClientId?: string;
  }): Promise<'sent' | 'queued' | 'failed'> => {
    if (!selectedConv || !currentUser?.uid) return 'failed';
    if (isOtherBlocked) {
      showToast('Unblock this user to send messages.', 'error');
      return 'failed';
    }

    const uid = currentUser.uid;
    const clientId = params.retryClientId || `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const recipientId = selectedConv.participantIds.find((id) => id !== uid) || '';
    const offlineNow = !isOnline || (typeof navigator !== 'undefined' && !navigator.onLine);
    const createdAt = Date.now();
    const currentReply = replyTarget;
    setReplyTarget(null);

    const disappearDurationMs = getDisappearingDurationMs(disappearingMode);
    const expiresAtMs =
      (disappearingMode === '24h' || disappearingMode === '7d') && disappearDurationMs
        ? createdAt + disappearDurationMs
        : undefined;

    const queuePayload: QueuedDmMessage = {
      clientId,
      conversationId: selectedConv.id,
      senderId: uid,
      recipientId,
      type: params.type,
      text: params.text,
      mediaUrl: params.mediaUrl,
      mediaStoragePath: params.mediaStoragePath,
      mediaMimeType: params.mediaMimeType,
      mediaName: params.mediaName,
      mediaSize: params.mediaSize,
      audioDurationSec: params.audioDurationSec,
      sharedContent: params.sharedContent,
      replyTo: currentReply || undefined,
      createdAt,
      attempts: 0,
      status: offlineNow ? 'queued' : 'sending',
    };

    const optimistic: DmMessage = {
      id: `msg_${clientId}`,
      conversationId: selectedConv.id,
      senderId: uid,
      recipientId,
      type: params.type,
      text: params.text,
      mediaUrl: params.mediaUrl,
      mediaMimeType: params.mediaMimeType,
      mediaName: params.mediaName,
      mediaSize: params.mediaSize,
      audioDurationSec: params.audioDurationSec,
      sharedContent: params.sharedContent,
      replyTo: currentReply || undefined,
      reactions: {},
      deletedFor: [],
      unsent: false,
      clientId,
      expiresAt: expiresAtMs,
      createdAt,
      updatedAt: createdAt,
      localStatus: offlineNow ? 'queued' : 'sending',
    };

    setOptimisticMessages((prev) => [...prev.filter((m) => m.clientId !== clientId), optimistic]);

    if (offlineNow) {
      enqueueDmOutbox(uid, queuePayload);
      setQueuedTotalCount(
        loadDmOutbox(uid).filter((i) => i.status === 'queued' || i.status === 'sending').length
      );
      showToast('Saved offline — will auto-send when internet returns.');
      return 'queued';
    }

    try {
      await sendDmMessage({
        conversation: selectedConv,
        senderId: uid,
        type: params.type,
        text: params.text,
        mediaUrl: params.mediaUrl,
        mediaStoragePath: params.mediaStoragePath,
        mediaMimeType: params.mediaMimeType,
        mediaName: params.mediaName,
        mediaSize: params.mediaSize,
        audioDurationSec: params.audioDurationSec,
        sharedContent: params.sharedContent,
        replyTo: currentReply || undefined,
        expiresAtMs,
        clientId,
      });
      removeDmOutboxItem(uid, clientId);
      setQueuedTotalCount(
        loadDmOutbox(uid).filter((i) => i.status === 'queued' || i.status === 'sending').length
      );
      return 'sent';
    } catch (err) {
      if (isTransientNetworkError(err)) {
        enqueueDmOutbox(uid, { ...queuePayload, status: 'queued' });
        setOptimisticMessages((prev) =>
          prev.map((m) =>
            m.clientId === clientId ? { ...m, localStatus: 'queued', localError: undefined } : m
          )
        );
        setQueuedTotalCount(
          loadDmOutbox(uid).filter((i) => i.status === 'queued' || i.status === 'sending').length
        );
        showToast('Network weak — message queued & will auto-send online.');
        return 'queued';
      }
      const msg = formatFriendlyDmError(err, 'Failed to send');
      enqueueDmOutbox(uid, { ...queuePayload, status: 'failed', attempts: 1, lastError: msg });
      setOptimisticMessages((prev) =>
        prev.map((m) =>
          m.clientId === clientId ? { ...m, localStatus: 'failed', localError: msg } : m
        )
      );
      showToast(msg, 'error');
      return 'failed';
    }
  };

  const handleSendText = async () => {
    const clean = draft.trim();
    if (!clean) return;
    if (editingMsg && selectedConv && currentUser?.uid) {
      const target = editingMsg;
      const previousDraft = draft;
      setEditingMsg(null);
      setDraft('');
      if (composerRef.current) composerRef.current.style.height = 'auto';
      try {
        const res = await editDmMessage(selectedConv, target, currentUser.uid, clean);
        if (res === 'synced') {
          if (target.text && target.text !== clean) {
            const updatedHistory = recordMessageEditHistory(
              currentUser.uid,
              selectedConv.id,
              target.id,
              target.text,
              Date.now()
            );
            setEditHistoryMap((prev) => ({ ...prev, [target.id]: updatedHistory }));
          }
          showToast('Message updated.');
        } else {
          // Restore draft & edit state so the user never loses what they typed
          setEditingMsg(target);
          setDraft(previousDraft);
          showToast(
            'Unable to save this edit right now. Check your connection or permissions.',
            'error'
          );
        }
      } catch (err) {
        setEditingMsg(target);
        setDraft(previousDraft);
        showToast(formatFriendlyDmError(err, 'Could not edit message.'), 'error');
      }
      return;
    }
    setDraft('');
    if (currentUser?.uid && selectedConvId) {
      if (draftSyncTimerRef.current) {
        window.clearTimeout(draftSyncTimerRef.current);
        draftSyncTimerRef.current = null;
      }
      pendingDraftSyncRef.current = null;
      const nextDrafts = clearDmDraft(currentUser.uid, selectedConvId);
      setDraftsByConv(nextDrafts);
      const sig = `${currentUser.uid}:${JSON.stringify(nextDrafts)}`;
      if (sig !== lastSyncedDraftsSigRef.current) {
        lastSyncedDraftsSigRef.current = sig;
        void syncPrivateDmPreferences(currentUser.uid, { drafts: nextDrafts });
      }
    }
    if (composerRef.current) composerRef.current.style.height = 'auto';
    setShowEmojiPicker(false);
    setShowAttachMenu(false);
    await executeSend({ type: 'text', text: clean });
  };

  const handleDismissFailedUpload = useCallback(() => {
    setFailedUpload((prev) => {
      if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
      return null;
    });
  }, []);

  const performMediaUpload = async (
    file: File,
    opts?: {
      previewUrl?: string;
      mediaKind?: 'image' | 'video';
      caption?: string;
      clientId?: string;
    }
  ) => {
    if (!selectedConv || !currentUser?.uid || uploadInFlightRef.current) return;
    const validation = validateDmMediaFile(file);
    if (!validation.ok) {
      if (opts?.previewUrl) URL.revokeObjectURL(opts.previewUrl);
      showToast(validation.error, 'error');
      return;
    }
    const clientId = opts?.clientId || `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const caption = opts?.caption ?? draft.trim();
    const previewUrl = opts?.previewUrl;
    const mediaKind = opts?.mediaKind ?? validation.kind;

    if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      const msg = 'Photos & videos need internet to upload. Your local preview is preserved below.';
      setFailedUpload({
        file,
        kind: 'media',
        error: msg,
        retryable: true,
        clientId,
        previewUrl,
        mediaKind,
        caption,
      });
      showToast('Photos & videos need internet. Text messages queue automatically offline.', 'error');
      return;
    }

    uploadInFlightRef.current = true;
    setFailedUpload((prev) => {
      if (prev?.previewUrl && prev.previewUrl !== previewUrl) {
        URL.revokeObjectURL(prev.previewUrl);
      }
      return null;
    });
    setUploadProgress(0);
    try {
      const uploaded = await uploadDmMedia({
        conversationId: selectedConv.id,
        file,
        onProgress: (pct) => setUploadProgress(pct),
      });
      await executeSend({
        type: uploaded.kind,
        text: caption,
        mediaUrl: uploaded.downloadUrl,
        mediaStoragePath: uploaded.storagePath,
        mediaMimeType: uploaded.contentType,
        mediaName: file.name,
        mediaSize: file.size,
        retryClientId: clientId,
      });
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setDraft('');
      setDraftsByConv(clearDmDraft(currentUser.uid, selectedConv.id));
    } catch (err) {
      const onlineNow = isOnline && (typeof navigator === 'undefined' || navigator.onLine);
      const detail = classifyDmStorageErrorDetail(err, 'media', { isOnline: onlineNow });
      setFailedUpload({
        file,
        kind: 'media',
        error: detail.message,
        retryable: detail.retryable,
        clientId,
        previewUrl,
        mediaKind,
        caption,
      });
      showToast(detail.message, 'error');
    } finally {
      uploadInFlightRef.current = false;
      setUploadProgress(null);
    }
  };

  const performDocumentUpload = async (
    file: File,
    opts?: { caption?: string; clientId?: string }
  ) => {
    if (!selectedConv || !currentUser?.uid || uploadInFlightRef.current) return;
    const validation = validateDmDocumentFile(file);
    if (!validation.ok) {
      showToast(validation.error, 'error');
      return;
    }
    const clientId = opts?.clientId || `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const caption = opts?.caption ?? draft.trim();

    if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      const msg = 'Documents need internet to upload.';
      setFailedUpload({
        file,
        kind: 'document',
        error: msg,
        retryable: true,
        clientId,
        caption,
      });
      showToast(msg, 'error');
      return;
    }

    uploadInFlightRef.current = true;
    setFailedUpload((prev) => {
      if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
      return null;
    });
    setUploadProgress(0);
    try {
      const uploaded = await uploadDmDocument({
        conversationId: selectedConv.id,
        file,
        onProgress: (pct) => setUploadProgress(pct),
      });
      await executeSend({
        type: 'document',
        text: caption,
        mediaUrl: uploaded.downloadUrl,
        mediaStoragePath: uploaded.storagePath,
        mediaMimeType: uploaded.contentType,
        mediaName: file.name,
        mediaSize: file.size,
        retryClientId: clientId,
      });
      setDraft('');
      setDraftsByConv(clearDmDraft(currentUser.uid, selectedConv.id));
    } catch (err) {
      const onlineNow = isOnline && (typeof navigator === 'undefined' || navigator.onLine);
      const detail = classifyDmStorageErrorDetail(err, 'document', { isOnline: onlineNow });
      setFailedUpload({
        file,
        kind: 'document',
        error: detail.message,
        retryable: detail.retryable,
        clientId,
        caption,
      });
      showToast(detail.message, 'error');
    } finally {
      uploadInFlightRef.current = false;
      setUploadProgress(null);
    }
  };

  const handleClearPendingMedia = useCallback(() => {
    setPendingMedia((prev) => {
      if (prev) URL.revokeObjectURL(prev.previewUrl);
      return null;
    });
  }, []);

  const handleSendPendingMedia = async () => {
    const staged = pendingMedia;
    if (!staged || uploadProgress !== null || uploadInFlightRef.current) return;
    // Transfer previewUrl ownership to performMediaUpload so local preview stays intact on failure.
    setPendingMedia(null);
    const caption = draft.trim();
    const clientId = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    if (composerRef.current) composerRef.current.style.height = 'auto';
    await performMediaUpload(staged.file, {
      previewUrl: staged.previewUrl,
      mediaKind: staged.kind,
      caption,
      clientId,
    });
  };

  const handleMediaSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const validation = validateDmMediaFile(file);
    if (!validation.ok) {
      showToast(validation.error, 'error');
      return;
    }
    const kind = validation.kind;
    const previewUrl = URL.createObjectURL(file);
    setPendingMedia((prev) => {
      if (prev) URL.revokeObjectURL(prev.previewUrl);
      return { file, previewUrl, kind };
    });
    setEditingMsg(null);
    setShowEmojiPicker(false);
    setShowAttachMenu(false);
    window.requestAnimationFrame(() => composerRef.current?.focus());
  };

  const handleDocumentSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    await performDocumentUpload(file);
  };

  const handleCopyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showToast('Message copied.');
    } catch {
      showToast('Could not copy message.', 'error');
    }
    setActiveActionMsgId(null);
  };

  const handleOpenPrivacyModal = () => {
    if (!currentUser) return;
    const defaults = createDefaultPresence(currentUser.uid);
    setPrivacyDraft(myPresence ? { ...defaults, ...myPresence } : defaults);
    setPrivacyModalOpen(true);
  };

  const handleSavePrivacy = async () => {
    if (!currentUser || !privacyDraft) return;
    setSavingPrivacy(true);
    try {
      const showOnline = privacyDraft.showOnlineStatus !== false;
      const showLastActive = privacyDraft.showLastActive !== false;
      await saveDmPresenceAndPrivacy(currentUser.uid, {
        online: showOnline ? document.visibilityState === 'visible' : false,
        showActivityStatus: showOnline || showLastActive,
        showOnlineStatus: showOnline,
        showLastActive,
        showTypingIndicators: privacyDraft.showTypingIndicators !== false,
        showReadReceipts: privacyDraft.showReadReceipts,
        allowMessageRequests: privacyDraft.allowMessageRequests,
        allowUnknownRequests: privacyDraft.allowUnknownRequests !== false,
        allowGroupInvites: privacyDraft.allowGroupInvites || 'everyone',
        dmNotificationsEnabled: privacyDraft.dmNotificationsEnabled,
      });
      if (privacyDraft.showTypingIndicators === false && selectedConv) {
        void setTypingStatus(selectedConv.id, currentUser.uid, false);
      }
      setPrivacyModalOpen(false);
      showToast('Privacy settings saved across your devices.');
    } catch (err) {
      showToast(formatFriendlyDmError(err, 'Could not save settings.'), 'error');
    } finally {
      setSavingPrivacy(false);
    }
  };

  const handleSubmitReport = async () => {
    if (!reportTarget) return;
    setSubmittingReport(true);
    try {
      await reportDmTarget({
        targetId: reportTarget.id,
        targetType: reportTarget.type,
        reason: reportReason,
        details: reportDetails,
      });
      setReportTarget(null);
      setReportDetails('');
      showToast('Report submitted for moderation review.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not submit report.', 'error');
    } finally {
      setSubmittingReport(false);
    }
  };

  const privacyUserLookup = useMemo(() => {
    const map = new Map<string, DmPrivacyUserSummary>();
    if (currentUser) {
      for (const c of conversations) {
        const other = resolveLiveParticipantProfile(c, currentUser.uid, channels);
        if (other && !map.has(other.uid)) {
          map.set(other.uid, { uid: other.uid, name: other.name, handle: other.handle });
        }
      }
    }
    return map;
  }, [conversations, currentUser, channels]);

  const blockedUserSummaries = useMemo(
    () =>
      Array.from(blockedUserIds).map(
        (uid) =>
          privacyUserLookup.get(uid) || {
            uid,
            name: `User ${uid.slice(0, 6)}`,
          }
      ),
    [blockedUserIds, privacyUserLookup]
  );

  const restrictedUserSummaries = useMemo(
    () =>
      Array.from(restrictedUserIds).map(
        (uid) =>
          privacyUserLookup.get(uid) || {
            uid,
            name: `User ${uid.slice(0, 6)}`,
          }
      ),
    [restrictedUserIds, privacyUserLookup]
  );

  // Signed-out gate
  if (!currentUser) {
    return (
      <div
        className={
          embedded
            ? 'h-full w-full flex items-center justify-center px-4 overflow-hidden bg-[var(--bg)]'
            : 'mx-auto max-w-xl px-4 py-16'
        }
      >
        <div className="w-full max-w-md rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface)] p-7 sm:p-8 text-center space-y-5">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#155EEF]/10 text-[#155EEF] dark:text-[#00CFE8]">
            <MessageCircle className="h-7 w-7" />
          </div>
          <div className="space-y-1.5">
            <h1 className="font-display text-xl font-bold text-[var(--ink)]">
              VIO Direct Messages
            </h1>
            <p className="text-sm text-[var(--ink-medium)] max-w-sm mx-auto leading-relaxed">
              Sign in to chat privately with creators and friends, share VIO videos and Reels, and
              manage your messaging privacy.
            </p>
          </div>
          <button
            type="button"
            data-no-swipe="true"
            onClick={onOpenAuth}
            className="inline-flex h-11 items-center gap-2 rounded-full bg-[#155EEF] hover:bg-[#1049C6] px-6 text-sm font-semibold text-white transition-colors cursor-pointer"
          >
            Sign in to Message
          </button>
        </div>
      </div>
    );
  }

  const peerStatus = otherTyping
    ? { online: true, text: 'Typing...' }
    : formatPresenceLabel(otherPresence);

  const containerStyle: React.CSSProperties | undefined =
    viewportMetrics.keyboardOpen && viewportMetrics.height
      ? { height: `${Math.max(240, viewportMetrics.height - (embedded ? 104 : 56))}px` }
      : undefined;

  return (
    <div
      style={containerStyle}
      className={
        embedded
          ? `${containerStyle ? '' : 'h-full'} w-full flex flex-col overflow-hidden bg-[var(--bg)] pb-0`
          : `mx-auto max-w-[1600px] ${
              containerStyle
                ? ''
                : selectedConv
                ? 'h-[calc(100dvh-3.5rem-env(safe-area-inset-top))] md:h-[calc(100dvh-3.5rem)]'
                : 'h-[calc(100dvh-3.5rem-env(safe-area-inset-top)-3.75rem-env(safe-area-inset-bottom))] md:h-[calc(100dvh-3.5rem)]'
            } flex flex-col overflow-hidden bg-[var(--bg)] pb-0`
      }
    >
      {/* Offline / outbox queue banner */}
      {!isOnline ? (
        <div className="flex items-center justify-center gap-2 bg-amber-500/15 border-b border-amber-500/30 px-4 py-1.5 text-xs font-semibold text-amber-700 dark:text-amber-300 text-center">
          <WifiOff className="h-3.5 w-3.5 shrink-0" />
          <span>
            Offline mode — showing saved messages.
            {queuedTotalCount > 0
              ? ` ${queuedTotalCount} queued message${queuedTotalCount === 1 ? '' : 's'} will auto-send when internet returns.`
              : ' New messages will queue and auto-send when internet returns.'}
          </span>
        </div>
      ) : (
        isFlushingQueue &&
        queuedTotalCount > 0 && (
          <div className="flex items-center justify-center gap-2 bg-[#155EEF]/10 border-b border-[#155EEF]/25 px-4 py-1.5 text-xs font-semibold text-[#155EEF] dark:text-[#669EFF]">
            <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
            <span>
              Sending {queuedTotalCount} queued message{queuedTotalCount === 1 ? '' : 's'}...
            </span>
          </div>
        )
      )}

      {/* Toast */}
      {toast && (
        <div
          className={`fixed top-16 left-1/2 -translate-x-1/2 z-[90] rounded-full px-4 py-2 text-xs font-semibold shadow-xl border ${
            toast.tone === 'error'
              ? 'bg-rose-600 text-white border-rose-400/40'
              : 'bg-[#080D1C] text-white border-white/10'
          }`}
        >
          {toast.text}
        </div>
      )}

      {/* Main split pane */}
      <div className="flex-1 min-h-0 flex overflow-hidden md:border-x border-[var(--border-subtle)]">
        {/* LEFT INBOX PANEL */}
        <aside
          className={`${
            selectedConv ? 'hidden md:flex' : 'flex'
          } w-full md:w-[340px] lg:w-[380px] shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg)]`}
        >
          {/* Inbox Header */}
          <div className="px-4 pt-3.5 pb-0 space-y-3 border-b border-[var(--border-subtle)] bg-[var(--bg)]">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h1 className="font-display text-[20px] font-bold text-[var(--ink)] tracking-tight truncate leading-tight">
                  {currentUser.handle || 'Messages'}
                </h1>
                <p className="text-[11px] text-[var(--ink-medium)] truncate">Direct Messages</p>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={handleOpenPrivacyModal}
                  title="Messaging privacy"
                  aria-label="Messaging privacy"
                  className="flex h-10 w-10 items-center justify-center rounded-full text-[var(--ink)] hover:bg-[var(--card-hover)] transition-colors cursor-pointer"
                >
                  <Shield className="h-[19px] w-[19px]" />
                </button>
                <button
                  type="button"
                  onClick={() => setNewChatOpen(true)}
                  title="New message"
                  aria-label="New message"
                  className="flex h-10 w-10 items-center justify-center rounded-full text-[var(--ink)] hover:bg-[var(--card-hover)] transition-colors cursor-pointer"
                >
                  <SquarePen className="h-[20px] w-[20px]" />
                </button>
              </div>
            </div>

            {/* Search + Filter */}
            <div className="flex items-center gap-2">
              <div className="relative flex-1 min-w-0">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--ink-medium)]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search messages"
                  className="w-full h-9 rounded-xl bg-[var(--surface)] pl-9 pr-8 text-[13px] text-[var(--ink)] placeholder:text-[var(--ink-medium)] focus:outline-none focus:ring-1 focus:ring-[#155EEF]/45"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--ink-medium)] hover:text-[var(--ink)] cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => setFilterSheetOpen(true)}
                aria-label="Filter inbox"
                className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl px-3 text-[12px] font-semibold transition-colors cursor-pointer ${
                  inboxFilter !== 'all'
                    ? 'bg-[#155EEF]/12 text-[#155EEF] dark:text-[#00CFE8]'
                    : 'bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--card-hover)]'
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span>
                  {inboxFilter === 'unread'
                    ? 'Unread'
                    : inboxFilter === 'unanswered'
                    ? 'Unanswered'
                    : 'Filter'}
                </span>
              </button>
            </div>

            {/* Active Filter / Sort Controls */}
            <div className="flex items-center justify-between gap-2 text-[11px] px-0.5">
              <div className="flex items-center gap-1.5 min-w-0">
                {inboxTab !== 'requests' && (
                  <button
                    type="button"
                    onClick={() =>
                      setInboxFilter((prev) => (prev === 'unread' ? 'all' : 'unread'))
                    }
                    className={`rounded-full px-2.5 py-0.5 font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      inboxFilter === 'unread'
                        ? 'bg-[#155EEF] text-white'
                        : 'bg-[var(--surface)] text-[var(--ink-medium)] hover:text-[var(--ink)]'
                    }`}
                  >
                    Unread{activeTabUnreadCount > 0 ? ` (${activeTabUnreadCount})` : ''}
                  </button>
                )}
                {inboxFilter === 'unanswered' && inboxTab !== 'requests' && (
                  <button
                    type="button"
                    onClick={() => setInboxFilter('all')}
                    className="rounded-full bg-[#713BFF]/15 text-[#713BFF] dark:text-[#00CFE8] px-2.5 py-0.5 font-semibold cursor-pointer whitespace-nowrap"
                  >
                    Needs reply ×
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() =>
                  setInboxSortMode((prev) =>
                    prev === 'recent' ? 'unread' : prev === 'unread' ? 'name' : 'recent'
                  )
                }
                aria-label="Change conversation sort order"
                className="text-[11px] font-medium text-[var(--ink-medium)] hover:text-[var(--ink)] cursor-pointer whitespace-nowrap shrink-0"
              >
                Sort:{' '}
                <span className="font-semibold text-[var(--ink)]">
                  {inboxSortMode === 'recent'
                    ? 'Recent'
                    : inboxSortMode === 'unread'
                    ? 'Unread first'
                    : 'A–Z'}
                </span>
              </button>
            </div>

            {/* Tabs (clean hairline underline) */}
            <div className="grid grid-cols-4 pt-0.5">
              {(
                [
                  { id: 'all', label: 'All', count: allCount },
                  { id: 'primary', label: 'Primary', count: primaryCount },
                  { id: 'requests', label: 'Requests', count: requestsCount },
                  { id: 'archived', label: 'Archived', count: archivedCount },
                ] as const
              ).map((tab) => {
                const active = inboxTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setInboxTab(tab.id)}
                    className={`relative flex items-center justify-center gap-1 py-2.5 text-[12px] transition-colors cursor-pointer ${
                      active
                        ? 'font-bold text-[var(--ink)]'
                        : 'font-medium text-[var(--ink-medium)] hover:text-[var(--ink)]'
                    }`}
                  >
                    <span className="truncate">{tab.label}</span>
                    {tab.id === 'requests' && tab.count > 0 && (
                      <span className="text-[11px] font-semibold text-[#155EEF] dark:text-[#00CFE8]">
                        {tab.count}
                      </span>
                    )}
                    {tab.id === 'archived' && archivedUnreadCount > 0 && (
                      <span className="text-[11px] font-semibold text-[#713BFF] dark:text-[#00CFE8]">
                        {archivedUnreadCount}
                      </span>
                    )}
                    {tab.id === 'primary' && unreadCount > 0 && (
                      <span className="h-1.5 w-1.5 rounded-full bg-[#155EEF] dark:bg-[#00CFE8]" />
                    )}
                    {active && (
                      <span className="absolute bottom-0 left-2 right-2 h-[2px] rounded-full bg-[var(--ink)]" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Conversation list */}
          <div className="flex-1 overflow-y-auto">
            {/* Personal local Note & recent real contacts strip */}
            {inboxTab !== 'requests' && !searchQuery.trim() && (
              <div className="flex items-start gap-3.5 overflow-x-auto px-4 pt-3.5 pb-2.5 border-b border-[var(--border-subtle)]/60 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {/* User's own device-local note */}
                <button
                  type="button"
                  onClick={() => {
                    setNoteInput(localNote?.text || '');
                    setNoteModalOpen(true);
                  }}
                  className="flex flex-col items-center shrink-0 w-[68px] group cursor-pointer"
                >
                  <div className="relative pt-4">
                    <span className="absolute top-0 left-1/2 -translate-x-1/2 max-w-[74px] truncate rounded-xl bg-[var(--surface)] border border-[var(--border-subtle)] px-2 py-0.5 text-[10px] font-medium text-[var(--ink-medium)] shadow-xs">
                      {localNote ? localNote.text : 'Note…'}
                    </span>
                    <img
                      src={resolveSafeAvatarUrl(currentUser.avatar, DEFAULT_AVATAR_URL)}
                      alt={currentUser.name}
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        if (e.currentTarget.src !== DEFAULT_AVATAR_URL) {
                          e.currentTarget.src = DEFAULT_AVATAR_URL;
                        }
                      }}
                      className="h-14 w-14 rounded-full object-cover bg-[var(--thumb-bg)] ring-1 ring-[var(--border-subtle)]"
                    />
                    <span className="absolute bottom-0 right-0 flex h-5 w-5 items-center justify-center rounded-full bg-[var(--ink)] text-[var(--bg)] ring-2 ring-[var(--bg)]">
                      <Plus className="h-3 w-3" />
                    </span>
                  </div>
                  <span className="mt-1.5 text-[11px] font-medium text-[var(--ink-medium)] truncate max-w-full">
                    Your note
                  </span>
                </button>

                {/* Real conversation contacts (no fake users) */}
                {recentPeers.map((peer) => {
                  const isActiveThread = peer.convId === selectedConvId;
                  return (
                    <button
                      key={peer.convId}
                      type="button"
                      onClick={() => setSelectedConvId(peer.convId)}
                      className="flex flex-col items-center shrink-0 w-[64px] cursor-pointer"
                    >
                      <div className="relative pt-4">
                        <img
                          src={resolveSafeAvatarUrl(peer.profile.avatar, DEFAULT_AVATAR_URL)}
                          alt={peer.profile.name}
                          referrerPolicy="no-referrer"
                          onError={(e) => {
                            if (e.currentTarget.src !== DEFAULT_AVATAR_URL) {
                              e.currentTarget.src = DEFAULT_AVATAR_URL;
                            }
                          }}
                          className={`h-14 w-14 rounded-full object-cover bg-[var(--thumb-bg)] ${
                            isActiveThread
                              ? 'ring-2 ring-[#155EEF]'
                              : 'ring-1 ring-[var(--border-subtle)]'
                          }`}
                        />
                        {peer.unread > 0 && (
                          <span className="absolute bottom-0 right-0 h-3.5 w-3.5 rounded-full bg-[#155EEF] ring-2 ring-[var(--bg)]" />
                        )}
                      </div>
                      <span
                        className={`mt-1.5 text-[11px] truncate max-w-full ${
                          peer.unread > 0
                            ? 'font-semibold text-[var(--ink)]'
                            : 'font-medium text-[var(--ink-medium)]'
                        }`}
                      >
                        {getShortDisplayName(peer.profile.name, 10)}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {conversationsError && (
              <div className="m-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-500 flex items-start gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{conversationsError}</span>
              </div>
            )}
            {loadingConversations ? (
              <div className="p-3 space-y-2">
                {Array.from({ length: 5 }).map((_, i) => (
                  <div key={i} className="flex items-center gap-3 p-2 animate-pulse">
                    <div className="h-13 w-13 rounded-full bg-[var(--ink-faint)]" />
                    <div className="flex-1 space-y-2">
                      <div className="h-3.5 w-2/5 rounded bg-[var(--ink-faint)]" />
                      <div className="h-3 w-3/4 rounded bg-[var(--ink-faint)]" />
                    </div>
                  </div>
                ))}
              </div>
            ) : filteredConversations.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-16 px-6 text-center space-y-3">
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--surface)] text-[var(--ink-medium)]">
                  <MessageCircle className="h-6 w-6" />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-[var(--ink)]">
                    {inboxTab === 'requests'
                      ? 'No recent message requests'
                      : inboxTab === 'archived'
                      ? 'No archived chats'
                      : inboxFilter === 'unread'
                      ? 'No unread messages'
                      : inboxFilter === 'unanswered'
                      ? 'All caught up on replies'
                      : searchQuery.trim()
                      ? 'No matching conversations'
                      : 'No conversations yet'}
                  </p>
                  <p className="text-xs text-[var(--ink-medium)] max-w-[240px] leading-relaxed">
                    {inboxTab === 'requests'
                      ? 'Messages from people you restrict or haven’t accepted will wait privately here.'
                      : inboxTab === 'archived'
                      ? 'Archive a chat to keep your Primary inbox clean without deleting messages.'
                      : inboxFilter !== 'all'
                      ? 'Clear the filter to see all your chats.'
                      : 'Start a private chat with any creator on VIO.'}
                  </p>
                </div>
                {inboxTab === 'primary' && inboxFilter === 'all' && !searchQuery.trim() && (
                  <button
                    type="button"
                    onClick={() => setNewChatOpen(true)}
                    className="rounded-full bg-[#155EEF] hover:bg-[#1049C6] px-4 py-2 text-xs font-semibold text-white transition-colors cursor-pointer"
                  >
                    New message
                  </button>
                )}
              </div>
            ) : (
              <div className="py-1 divide-y divide-[var(--border-subtle)]/35">
                {filteredConversations.map((conv) => {
                  const other = resolveLiveParticipantProfile(conv, currentUser.uid, channels);
                  if (!other) return null;
                  const unread = conv.unreadCounts?.[currentUser.uid] || 0;
                  const isSelected = conv.id === selectedConvId;
                  const typingNow = isOtherUserTyping(conv, currentUser.uid);
                  const convMuted = conv.mutedBy?.includes(currentUser.uid);
                  const convPinned = pinnedConvIds.includes(conv.id);
                  const convArchived = archivedConvIds.includes(conv.id);
                  const convRestricted = restrictedUserIds.has(other.uid);
                  const savedDraft = draftsByConv[conv.id];
                  const relativeTime = formatRelativeMessageTime(conv.lastMessageAt);
                  const menuOpen = openConvMenuId === conv.id;

                  return (
                    <div
                      key={conv.id}
                      className={`relative flex items-center transition-colors ${
                        isSelected ? 'bg-[var(--surface)]' : 'hover:bg-[var(--surface)]/55'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setOpenConvMenuId(null);
                          setSelectedConvId(conv.id);
                        }}
                        className="flex-1 min-w-0 min-h-[68px] flex items-center gap-3 pl-4 pr-1 py-2.5 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#155EEF]/50"
                      >
                        <div className="relative shrink-0">
                          <img
                            src={resolveSafeAvatarUrl(other.avatar, DEFAULT_AVATAR_URL)}
                            alt={other.name}
                            referrerPolicy="no-referrer"
                            onError={(e) => {
                              if (e.currentTarget.src !== DEFAULT_AVATAR_URL) {
                                e.currentTarget.src = DEFAULT_AVATAR_URL;
                              }
                            }}
                            className="h-13 w-13 rounded-full object-cover bg-[var(--thumb-bg)] ring-1 ring-[var(--border-subtle)]/70"
                          />
                          {unread > 0 && (
                            <span className="absolute right-0 bottom-0 h-3 w-3 rounded-full bg-[#155EEF] ring-2 ring-[var(--bg)]" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1 min-w-0">
                              <span
                                className={`text-[14px] truncate ${
                                  unread > 0
                                    ? 'font-bold text-[var(--ink)]'
                                    : 'font-semibold text-[var(--ink)]'
                                }`}
                              >
                                {other.name}
                              </span>
                              {other.verified && (
                                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#155EEF] dark:text-[#00CFE8]" />
                              )}
                              {convPinned && (
                                <Pin
                                  className="h-3 w-3 shrink-0 text-[#155EEF] dark:text-[#00CFE8]"
                                  aria-label="Pinned"
                                />
                              )}
                              {convMuted && (
                                <BellOff
                                  className="h-3 w-3 shrink-0 text-[var(--ink-medium)]"
                                  aria-label="Muted"
                                />
                              )}
                            </div>
                            {relativeTime && (
                              <span
                                className={`text-[11px] tabular-nums shrink-0 ${
                                  unread > 0
                                    ? 'font-semibold text-[#155EEF] dark:text-[#00CFE8]'
                                    : 'text-[var(--ink-medium)]'
                                }`}
                              >
                                {relativeTime}
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 flex items-center justify-between gap-2">
                            <p
                              className={`text-[13px] truncate ${
                                typingNow
                                  ? 'font-semibold text-[#155EEF] dark:text-[#00CFE8]'
                                  : unread > 0
                                  ? 'font-semibold text-[var(--ink)]'
                                  : 'text-[var(--ink-medium)]'
                              }`}
                            >
                              {typingNow ? (
                                'Typing...'
                              ) : savedDraft ? (
                                <>
                                  <span className="font-semibold text-rose-500">Draft: </span>
                                  <span>{savedDraft}</span>
                                </>
                              ) : conv.lastMessageSenderId === currentUser.uid &&
                                conv.lastMessageText ? (
                                `You: ${conv.lastMessageText}`
                              ) : (
                                conv.lastMessageText || 'Say hello'
                              )}
                            </p>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {convRestricted && (
                                <span className="text-[10px] font-medium text-amber-600 dark:text-amber-400">
                                  Restricted
                                </span>
                              )}
                              {unread > 0 && (
                                <span className="flex h-5 min-w-5 px-1.5 items-center justify-center rounded-full bg-[#155EEF] text-[10px] font-bold tabular-nums text-white">
                                  {unread > 99 ? '99+' : unread}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </button>

                      <button
                        type="button"
                        aria-label={`Chat options for ${other.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setOpenConvMenuId((prev) => (prev === conv.id ? null : conv.id));
                        }}
                        className="flex h-9 w-8 mr-1 shrink-0 items-center justify-center rounded-full text-[var(--ink-medium)] hover:bg-[var(--card-hover)] hover:text-[var(--ink)] cursor-pointer"
                      >
                        <MoreVertical className="h-4 w-4" />
                      </button>

                      {menuOpen && (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="absolute right-3 top-12 z-30 min-w-[168px] rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-1.5 shadow-xl text-xs"
                        >
                          <button
                            type="button"
                            onClick={() => handleTogglePinConv(conv.id)}
                            className="w-full flex items-center gap-2 rounded-xl px-3 py-2 text-left text-[var(--ink)] hover:bg-[var(--card-hover)] cursor-pointer"
                          >
                            {convPinned ? (
                              <>
                                <PinOff className="h-3.5 w-3.5 text-[#155EEF]" />
                                <span>Unpin chat</span>
                              </>
                            ) : (
                              <>
                                <Pin className="h-3.5 w-3.5 text-[#155EEF]" />
                                <span>Pin chat</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setOpenConvMenuId(null);
                              void toggleMuteConversation(conv.id, currentUser.uid, !convMuted).then(() =>
                                showToast(convMuted ? 'Notifications unmuted.' : 'Conversation muted.')
                              );
                            }}
                            className="w-full flex items-center gap-2 rounded-xl px-3 py-2 text-left text-[var(--ink)] hover:bg-[var(--card-hover)] cursor-pointer"
                          >
                            {convMuted ? (
                              <>
                                <Bell className="h-3.5 w-3.5" />
                                <span>Unmute</span>
                              </>
                            ) : (
                              <>
                                <BellOff className="h-3.5 w-3.5" />
                                <span>Mute</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleArchiveConv(conv.id)}
                            className="w-full flex items-center gap-2 rounded-xl px-3 py-2 text-left text-[var(--ink)] hover:bg-[var(--card-hover)] cursor-pointer"
                          >
                            {convArchived ? (
                              <>
                                <ArchiveRestore className="h-3.5 w-3.5 text-[#713BFF]" />
                                <span>Unarchive</span>
                              </>
                            ) : (
                              <>
                                <Archive className="h-3.5 w-3.5" />
                                <span>Archive</span>
                              </>
                            )}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </aside>

        {/* RIGHT CHAT THREAD PANEL */}
        <section
          data-no-swipe="true"
          className={`${
            selectedConv ? 'flex' : 'hidden md:flex'
          } flex-1 min-w-0 flex-col bg-[var(--bg)] overflow-x-hidden`}
        >
          {!selectedConv || !otherParticipant ? (
            <div className="flex-1 flex flex-col items-center justify-center px-6 text-center space-y-4">
              <div className="flex h-16 w-16 items-center justify-center rounded-full border border-[var(--border-subtle)] text-[var(--ink)]">
                <MessageCircle className="h-7 w-7" />
              </div>
              <div className="space-y-1">
                <h2 className="font-display text-lg font-bold text-[var(--ink)]">Your messages</h2>
                <p className="text-[13px] text-[var(--ink-medium)] max-w-xs leading-relaxed">
                  Send private messages, photos, videos, and VIO Reels to creators and friends.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setNewChatOpen(true)}
                className="rounded-full bg-[#155EEF] hover:bg-[#1049C6] px-5 py-2.5 text-sm font-semibold text-white transition-colors cursor-pointer"
              >
                Send message
              </button>
            </div>
          ) : (
            <>
              {/* Clean Chat Header */}
              <div className="flex items-center justify-between gap-1.5 px-2 sm:px-4 py-2 border-b border-[var(--border-subtle)] bg-[var(--bg)]/95 backdrop-blur-sm shrink-0">
                <div className="flex items-center gap-1 flex-1 min-w-0">
                  <button
                    type="button"
                    onClick={() => setSelectedConvId(null)}
                    aria-label="Back to inbox"
                    className="md:hidden flex h-10 w-10 shrink-0 items-center justify-center rounded-full hover:bg-[var(--card-hover)] text-[var(--ink)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#155EEF]/50"
                  >
                    <ArrowLeft className="h-5 w-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setChatInfoOpen(true)}
                    className="flex flex-1 items-center gap-2.5 min-w-0 text-left rounded-xl py-1 pr-2 hover:bg-[var(--card-hover)]/50 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#155EEF]/50"
                  >
                    <div className="relative shrink-0">
                      <img
                        src={resolveSafeAvatarUrl(otherParticipant.avatar, DEFAULT_AVATAR_URL)}
                        alt={otherParticipant.name}
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          if (e.currentTarget.src !== DEFAULT_AVATAR_URL) {
                            e.currentTarget.src = DEFAULT_AVATAR_URL;
                          }
                        }}
                        className="h-10 w-10 rounded-full object-cover bg-[var(--thumb-bg)] ring-1 ring-[var(--border-subtle)]"
                      />
                      {peerStatus.online && !otherTyping && !isOtherBlocked && (
                        <span
                          aria-label="Online"
                          className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-[var(--bg)]"
                        />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1 min-w-0">
                        <span className="text-[14px] font-bold text-[var(--ink)] truncate leading-tight">
                          {otherParticipant.name}
                        </span>
                        {otherParticipant.verified && (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#155EEF] dark:text-[#00CFE8]" />
                        )}
                        {isMuted && (
                          <BellOff
                            className="h-3.5 w-3.5 shrink-0 text-[var(--ink-medium)]"
                            aria-label="Notifications muted"
                          />
                        )}
                      </div>
                      <div
                        className={`text-[11px] truncate leading-tight mt-0.5 ${
                          otherTyping
                            ? 'font-semibold text-[#155EEF] dark:text-[#00CFE8]'
                            : peerStatus.online && !isOtherBlocked
                            ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                            : 'text-[var(--ink-medium)]'
                        }`}
                      >
                        {isOtherBlocked
                          ? 'Blocked'
                          : isOtherRestricted
                          ? 'Restricted · Details'
                          : otherTyping
                          ? 'Typing...'
                          : peerStatus.text || otherParticipant.handle || 'Tap for details'}
                      </div>
                    </div>
                  </button>
                </div>

                {/* Audio Call + Video Call + Info */}
                <div className="flex items-center gap-0.5 shrink-0">
                  {onStartCall && !isOtherBlocked && !isIncomingRequest && (
                    <>
                      <button
                        type="button"
                        disabled={!isOnline}
                        onClick={() =>
                          onStartCall({
                            conversationId: selectedConv.id,
                            callee: otherParticipant,
                            mode: 'audio',
                          })
                        }
                        aria-label={`Audio call ${otherParticipant.name}`}
                        title={isOnline ? 'Audio Call' : 'Reconnect to place a call'}
                        className="flex h-10 w-10 items-center justify-center rounded-full text-[var(--ink)] hover:bg-[var(--card-hover)] disabled:opacity-40 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#155EEF]/50"
                      >
                        <Phone className="h-[19px] w-[19px]" />
                      </button>
                      <button
                        type="button"
                        disabled={!isOnline}
                        onClick={() =>
                          onStartCall({
                            conversationId: selectedConv.id,
                            callee: otherParticipant,
                            mode: 'video',
                          })
                        }
                        aria-label={`Video call ${otherParticipant.name}`}
                        title={isOnline ? 'Video Call' : 'Reconnect to place a call'}
                        className="flex h-10 w-10 items-center justify-center rounded-full text-[var(--ink)] hover:bg-[var(--card-hover)] disabled:opacity-40 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#155EEF]/50"
                      >
                        <Video className="h-[21px] w-[21px]" />
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    onClick={() => setChatInfoOpen(true)}
                    aria-label="Conversation info and privacy"
                    title="Chat Details & Privacy"
                    className="flex h-10 w-10 items-center justify-center rounded-full text-[var(--ink)] hover:bg-[var(--card-hover)] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#155EEF]/50"
                  >
                    <Info className="h-[20px] w-[20px]" />
                  </button>
                </div>
              </div>

              {/* Collapsible In-Chat Search Bar + Match Context List */}
              {inChatSearchOpen && (
                <div className="border-b border-[var(--border-subtle)] bg-[var(--surface)] shrink-0">
                  <div className="flex items-center gap-2 px-3 sm:px-4 py-2">
                    <Search className="h-4 w-4 text-[var(--ink-medium)] shrink-0" />
                    <input
                      type="text"
                      autoFocus
                      value={inChatSearchQuery}
                      onChange={(e) => {
                        setInChatSearchQuery(e.target.value);
                        setInChatSearchIdx(0);
                      }}
                      placeholder="Search messages or filenames..."
                      className="flex-1 min-w-0 bg-transparent text-xs text-[var(--ink)] placeholder:text-[var(--ink-medium)] focus:outline-none"
                    />
                    {inChatSearchQuery.trim() && (
                      <span className="text-[11px] font-semibold text-[var(--ink-medium)] tabular-nums shrink-0">
                        {searchMatches.length === 0
                          ? '0/0'
                          : `${Math.min(inChatSearchIdx + 1, searchMatches.length)}/${searchMatches.length}`}
                      </span>
                    )}
                    <button
                      type="button"
                      disabled={searchMatches.length === 0}
                      onClick={() => jumpToMatch(inChatSearchIdx - 1)}
                      aria-label="Previous match"
                      className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-[var(--card-hover)] disabled:opacity-35 cursor-pointer"
                    >
                      <ChevronUp className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      disabled={searchMatches.length === 0}
                      onClick={() => jumpToMatch(inChatSearchIdx + 1)}
                      aria-label="Next match"
                      className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-[var(--card-hover)] disabled:opacity-35 cursor-pointer"
                    >
                      <ChevronDown className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setInChatSearchOpen(false);
                        setInChatSearchQuery('');
                      }}
                      aria-label="Close search"
                      className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-[var(--card-hover)] cursor-pointer"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  {inChatSearchQuery.trim() && searchMatchMessages.length > 0 && (
                    <div className="max-h-40 overflow-y-auto border-t border-[var(--border-subtle)]/70 divide-y divide-[var(--border-subtle)]/50 px-3 sm:px-4">
                      {searchMatchMessages.map((m) => {
                        const snippet = m.text || m.mediaName || m.sharedContent?.title || m.type;
                        const isMineHit = m.senderId === currentUser.uid;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => {
                              const idx = searchMatches.indexOf(m.id);
                              if (idx >= 0) setInChatSearchIdx(idx);
                              scrollToMessageById(m.id);
                            }}
                            className="w-full py-2 text-left hover:bg-[var(--card-hover)]/60 rounded-lg px-1 transition-colors cursor-pointer"
                          >
                            <div className="flex items-center justify-between gap-2 text-[10px] text-[var(--ink-medium)]">
                              <span className="font-semibold text-[var(--ink)]">
                                {isMineHit ? 'You' : otherParticipant.name}
                              </span>
                              <span className="tabular-nums shrink-0">
                                {formatRelativeMessageTime(m.createdAt)}
                              </span>
                            </div>
                            <div className="text-xs text-[var(--ink-medium)] truncate">{snippet}</div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Disappearing Messages Banner */}
              {disappearingMode !== 'off' && (
                <div className="flex items-center justify-center gap-1.5 px-3 py-1 bg-[#713BFF]/8 border-b border-[#713BFF]/15 text-[10px] font-semibold text-[#713BFF] dark:text-[#00CFE8]">
                  <Clock className="h-3 w-3 shrink-0" />
                  <span>
                    {disappearingMode === '30d'
                      ? 'Disappearing messages: 30d (local preview only)'
                      : `Disappearing messages: ${disappearingMode} · expiry timestamp active`}
                  </span>
                </div>
              )}

              {/* Pinned Message Banner */}
              {pinnedMessage && (
                <div className="flex items-center gap-2 px-3 sm:px-4 py-2 border-b border-[var(--border-subtle)] bg-[var(--surface)] shrink-0">
                  <Pin className="h-3.5 w-3.5 shrink-0 text-[#155EEF] dark:text-[#00CFE8]" />
                  <button
                    type="button"
                    onClick={() => scrollToMessageById(pinnedMessage.id)}
                    className="flex-1 min-w-0 text-left cursor-pointer"
                  >
                    <div className="text-[11px] font-semibold text-[#155EEF] dark:text-[#00CFE8]">
                      Pinned message{pinnedMessages.length > 1 ? ` · ${pinnedMessages.length} total` : ''}
                    </div>
                    <div className="text-xs text-[var(--ink-medium)] truncate">
                      {pinnedMessage.text || pinnedMessage.mediaName || pinnedMessage.sharedContent?.title || pinnedMessage.type}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleTogglePin(pinnedMessage)}
                    aria-label="Unpin message"
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--ink-medium)] hover:bg-[var(--card-hover)] cursor-pointer"
                  >
                    <PinOff className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              {/* Message Request Banner */}
              {isIncomingRequest && (
                <div className="flex flex-col gap-2.5 px-3.5 sm:px-4 py-3 border-b border-[var(--border-subtle)] bg-[#155EEF]/8 shrink-0">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[var(--ink)]">
                      <span>{otherParticipant.name}</span> wants to send you a message
                    </div>
                    <p className="text-[11px] text-[var(--ink-medium)] mt-0.5 leading-snug">
                      They won&apos;t know you accepted until you reply or tap Accept. Calls stay hidden until accepted.
                    </p>
                  </div>
                  <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        void acceptMessageRequest(selectedConv.id, currentUser.uid)
                          .then(() => {
                            setInboxTab('primary');
                            showToast('Message request accepted.');
                          })
                          .catch((err) => {
                            const detail =
                              err instanceof Error && err.message.trim()
                                ? err.message
                                : 'Please check your connection and try again.';
                            showToast(`Could not accept message request. ${detail}`, 'error');
                          })
                      }
                      className="min-h-[38px] rounded-full bg-[#155EEF] hover:bg-[#1049C6] px-4 py-1.5 text-xs font-semibold text-white transition-colors cursor-pointer"
                    >
                      Accept
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void declineMessageRequest(selectedConv.id)
                          .then(() => {
                            setSelectedConvId(null);
                            showToast('Message request deleted.');
                          })
                          .catch((err) => {
                            const detail =
                              err instanceof Error && err.message.trim()
                                ? err.message
                                : 'Please check your connection and try again.';
                            showToast(`Could not delete message request. ${detail}`, 'error');
                          })
                      }
                      className="min-h-[38px] rounded-full border border-[var(--border-subtle)] bg-[var(--surface)] px-4 py-1.5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--card-hover)] transition-colors cursor-pointer"
                    >
                      Delete
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setSafetyConfirm({
                          action: 'block',
                          uid: otherParticipant.uid,
                          name: otherParticipant.name,
                        })
                      }
                      className="min-h-[38px] rounded-full border border-rose-500/40 px-4 py-1.5 text-xs font-semibold text-rose-500 hover:bg-rose-500/10 transition-colors cursor-pointer"
                    >
                      Block
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setReportTarget({
                          id: otherParticipant.uid,
                          type: 'user',
                          label: `${otherParticipant.name} (${otherParticipant.handle || 'User'})`,
                        })
                      }
                      className="min-h-[38px] rounded-full border border-amber-500/40 px-4 py-1.5 text-xs font-semibold text-amber-600 dark:text-amber-400 hover:bg-amber-500/10 transition-colors cursor-pointer"
                    >
                      Report
                    </button>
                  </div>
                </div>
              )}

              {/* Messages scroll area */}
              <div
                ref={messagesScrollRef}
                data-no-swipe="true"
                onClick={() => setActiveActionMsgId(null)}
                style={activeWallpaper.canvasStyle}
                className={`flex-1 overflow-y-auto overflow-x-hidden px-3 sm:px-5 py-4 space-y-2 transition-colors ${activeTheme.threadBgClass}`}
              >
                {messagesError && (
                  <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-500 flex items-center gap-2">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    <span>{messagesError}</span>
                  </div>
                )}

                {hasMoreHistory && !loadingMessages && (
                  <div className="flex justify-center pb-2">
                    <button
                      type="button"
                      disabled={loadingOlder}
                      onClick={() => void handleLoadOlderMessages()}
                      className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--surface)] hover:bg-[var(--card-hover)] px-3.5 py-1.5 text-[11px] font-semibold text-[var(--ink)] disabled:opacity-50 cursor-pointer"
                    >
                      {loadingOlder ? (
                        <>
                          <Loader2 className="h-3 w-3 animate-spin" />
                          Loading older messages…
                        </>
                      ) : (
                        <span>Load older messages</span>
                      )}
                    </button>
                  </div>
                )}

                {loadingMessages ? (
                  <div className="flex items-center justify-center py-12 text-xs text-[var(--ink-medium)] gap-2">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Loading conversation...
                  </div>
                ) : timelineItems.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-14 text-center space-y-3">
                    <img
                      src={resolveSafeAvatarUrl(otherParticipant.avatar, DEFAULT_AVATAR_URL)}
                      alt={otherParticipant.name}
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        if (e.currentTarget.src !== DEFAULT_AVATAR_URL) {
                          e.currentTarget.src = DEFAULT_AVATAR_URL;
                        }
                      }}
                      className="h-20 w-20 rounded-full object-cover bg-[var(--thumb-bg)] ring-1 ring-[var(--border-subtle)]"
                    />
                    <div>
                      <div className="font-display font-bold text-base text-[var(--ink)]">
                        {otherParticipant.name}
                      </div>
                      {otherParticipant.handle && (
                        <div className="text-xs text-[var(--ink-medium)]">{otherParticipant.handle}</div>
                      )}
                    </div>
                    <p className="text-xs text-[var(--ink-medium)] max-w-xs leading-relaxed">
                      Say hi, send a photo, or share a VIO video or Reel.
                    </p>
                    {otherParticipant.channelId && (
                      <button
                        type="button"
                        onClick={() => onOpenChannel(otherParticipant.channelId!)}
                        className="rounded-lg bg-[var(--surface)] px-4 py-1.5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--card-hover)] transition-colors cursor-pointer"
                      >
                        View profile
                      </button>
                    )}
                  </div>
                ) : (
                  timelineItems.map((item, idx) => {
                    const prevItem = idx > 0 ? timelineItems[idx - 1] : null;
                    const nextItem = idx < timelineItems.length - 1 ? timelineItems[idx + 1] : null;
                    const showDate = shouldShowDateSeparator(prevItem?.createdAt, item.createdAt);

                    if (item.kind === 'call') {
                      const callMeta = formatCallCardMeta(item.call, currentUser.uid);
                      const isMineCall = item.call.callerId === currentUser.uid;
                      return (
                        <React.Fragment key={item.id}>
                          {showDate && (
                            <div className="flex justify-center my-4">
                              <span className="text-[11px] font-medium text-[var(--ink-medium)]">
                                {formatDateSeparator(item.createdAt)}
                              </span>
                            </div>
                          )}
                          <div className={`flex ${isMineCall ? 'justify-end' : 'justify-start'} my-1`}>
                            <div
                              className={`flex items-center gap-3 rounded-2xl border px-3.5 py-2.5 w-full max-w-[320px] shadow-xs ${
                                callMeta.isMissed
                                  ? 'border-rose-500/35 bg-rose-500/10'
                                  : 'border-[var(--border-subtle)] bg-[var(--surface-elevated)]'
                              }`}
                            >
                              <span
                                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
                                  callMeta.isMissed
                                    ? 'bg-rose-500/20 text-rose-400'
                                    : 'bg-[#155EEF]/15 text-[#155EEF] dark:text-[#00CFE8]'
                                }`}
                              >
                                {callMeta.mode === 'video' ? (
                                  <Video className="h-4 w-4" />
                                ) : callMeta.isMissed ? (
                                  <PhoneMissed className="h-4 w-4" />
                                ) : isMineCall ? (
                                  <PhoneOutgoing className="h-4 w-4" />
                                ) : (
                                  <PhoneIncoming className="h-4 w-4" />
                                )}
                              </span>
                              <div className="min-w-0 flex-1">
                                <div className="text-xs font-bold text-[var(--ink)] truncate">
                                  {callMeta.title}
                                </div>
                                <div className="mt-0.5 text-[11px] text-[var(--ink-medium)] flex items-center gap-1 min-w-0">
                                  <span className="truncate">{callMeta.subtitle}</span>
                                  <span className="shrink-0">·</span>
                                  <span className="shrink-0 whitespace-nowrap">{formatBubbleTime(item.createdAt)}</span>
                                </div>
                              </div>
                              {callMeta.canCallBack && onStartCall && !isOtherBlocked && !isIncomingRequest && (
                                <button
                                  type="button"
                                  disabled={!isOnline}
                                  onClick={() =>
                                    onStartCall({
                                      conversationId: selectedConv.id,
                                      callee: otherParticipant,
                                      mode: callMeta.mode,
                                    })
                                  }
                                  className="shrink-0 whitespace-nowrap rounded-full bg-[#155EEF] hover:bg-[#1049C6] px-3 py-1.5 text-[11px] font-bold text-white shadow-sm disabled:opacity-40 cursor-pointer"
                                >
                                  Call back
                                </button>
                              )}
                            </div>
                          </div>
                        </React.Fragment>
                      );
                    }

                    const msg = item.message;
                    const isMine = msg.senderId === currentUser.uid;
                    const isLastInGroup =
                      !nextItem ||
                      nextItem.kind !== 'message' ||
                      nextItem.message.senderId !== msg.senderId ||
                      nextItem.createdAt - msg.createdAt > 5 * 60_000;
                    const isFirstInGroup =
                      !prevItem ||
                      prevItem.kind !== 'message' ||
                      prevItem.message.senderId !== msg.senderId ||
                      msg.createdAt - prevItem.createdAt > 5 * 60_000 ||
                      showDate;
                    const isLastMine =
                      isMine &&
                      !combinedMessages
                        .slice(combinedMessages.findIndex((m) => m.id === msg.id) + 1)
                        .some((later) => later.senderId === currentUser.uid);
                    const delivery = deriveMessageDeliveryState(msg, selectedConv, currentUser.uid);
                    const groupedReactions = groupMessageReactions(msg.reactions, currentUser.uid);
                    const myReaction = msg.reactions?.[currentUser.uid];
                    const msgExpiresAtMs = getMessageExpiresAtMs(msg);
                    const isPinnedMsg = pinnedMessages.some((pm) => pm.id === msg.id);
                    const showActions = activeActionMsgId === msg.id;
                    const isSearchMatch = searchMatches.includes(msg.id);
                    const isCurrentSearchMatch = searchMatches[inChatSearchIdx] === msg.id;
                    const isHighlighted = highlightedMsgId === msg.id;
                    const isBigEmoji =
                      !msg.unsent &&
                      msg.type === 'text' &&
                      !msg.replyTo &&
                      isSingleEmojiMessage(msg.text);
                    const bubbleRadius = isMine
                      ? `rounded-[22px] ${!isFirstInGroup ? 'rounded-tr-md' : ''} ${!isLastInGroup ? 'rounded-br-md' : ''}`
                      : `rounded-[22px] ${!isFirstInGroup ? 'rounded-tl-md' : ''} ${!isLastInGroup ? 'rounded-bl-md' : ''}`;

                    return (
                      <React.Fragment key={item.id}>
                        {showDate && (
                          <div className="flex justify-center my-4">
                            <span className="text-[11px] font-medium text-[var(--ink-medium)]">
                              {formatDateSeparator(msg.createdAt)}
                            </span>
                          </div>
                        )}
                        <div
                          ref={(el) => {
                            if (el) msgRefsMap.current.set(msg.id, el);
                            else msgRefsMap.current.delete(msg.id);
                          }}
                          onClick={
                            selectMode && !msg.unsent
                              ? (e) => {
                                  e.stopPropagation();
                                  toggleMessageSelection(msg.id);
                                }
                              : undefined
                          }
                          className={`flex flex-col ${isMine ? 'items-end' : 'items-start'} ${
                            isFirstInGroup ? 'mt-2.5' : 'mt-0.5'
                          } ${selectMode && !msg.unsent ? 'cursor-pointer' : ''} ${
                            selectedMsgIds.has(msg.id)
                              ? 'rounded-2xl bg-[#155EEF]/10 px-1.5 py-0.5 -mx-1.5'
                              : ''
                          }`}
                        >
                          <DmSwipeableMessage
                            enabled={!selectMode && !msg.unsent && !isOtherBlocked}
                            onReply={() => {
                              setReplyTarget({
                                messageId: msg.id,
                                senderId: msg.senderId,
                                senderName: isMine ? 'yourself' : otherParticipant.name,
                                type: msg.type,
                                text: msg.text || msg.sharedContent?.title || msg.mediaName || msg.type,
                              });
                              window.requestAnimationFrame(() => composerRef.current?.focus());
                            }}
                            className={`max-w-[85%] sm:max-w-[70%]`}
                          >
                            <div className={`group flex items-end gap-2 ${isMine ? 'flex-row-reverse' : 'flex-row'}`}>
                              {selectMode && !msg.unsent && (
                                <button
                                  type="button"
                                  aria-label={
                                    selectedMsgIds.has(msg.id) ? 'Deselect message' : 'Select message'
                                  }
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    toggleMessageSelection(msg.id);
                                  }}
                                  className="mb-1 shrink-0 text-[#155EEF] dark:text-[#00CFE8] cursor-pointer"
                                >
                                  {selectedMsgIds.has(msg.id) ? (
                                    <CheckSquare className="h-4 w-4" />
                                  ) : (
                                    <Square className="h-4 w-4 text-[var(--ink-medium)]" />
                                  )}
                                </button>
                              )}
                              {!isMine && (
                                isLastInGroup ? (
                                  <img
                                    src={resolveSafeAvatarUrl(otherParticipant.avatar, DEFAULT_AVATAR_URL)}
                                    alt={otherParticipant.name}
                                    referrerPolicy="no-referrer"
                                    onError={(e) => {
                                      if (e.currentTarget.src !== DEFAULT_AVATAR_URL) {
                                        e.currentTarget.src = DEFAULT_AVATAR_URL;
                                      }
                                    }}
                                    className="h-7 w-7 rounded-full object-cover shrink-0 bg-[var(--thumb-bg)]"
                                  />
                                ) : (
                                  <div className="h-7 w-7 shrink-0" />
                                )
                              )}

                              <div className="relative space-y-0.5 min-w-0">
                                {/* Reply quote (tap to jump to original message) */}
                                {!msg.unsent && msg.replyTo && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      if (msg.replyTo?.messageId) {
                                        scrollToMessageById(msg.replyTo.messageId);
                                      }
                                    }}
                                    className={`block rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface)] px-3 py-1.5 text-left text-[11px] text-[var(--ink-medium)] max-w-full hover:bg-[var(--card-hover)]/70 transition-colors cursor-pointer ${
                                      isMine ? 'ml-auto' : ''
                                    }`}
                                  >
                                    <div className="font-semibold text-[var(--ink)] truncate">
                                      Replying to {msg.replyTo.senderName}
                                    </div>
                                    <div className="truncate max-w-[220px] [overflow-wrap:anywhere]">
                                      {msg.replyTo.text || msg.replyTo.type}
                                    </div>
                                  </button>
                                )}

                                {/* Bubble */}
                                <div className="relative">
                                  <div
                                    onClick={(e) => handleBubbleTap(e, msg)}
                                    onTouchStart={() => handleBubbleTouchStart(msg)}
                                    onTouchEnd={handleBubbleTouchEnd}
                                    onTouchMove={handleBubbleTouchEnd}
                                    style={
                                      !isBigEmoji && !msg.unsent && isMine
                                        ? outgoingBubbleInlineStyle
                                        : undefined
                                    }
                                    className={`overflow-hidden transition-all select-none sm:select-text cursor-pointer ${
                                      isBigEmoji
                                        ? 'bg-transparent px-1 py-0.5'
                                        : msg.unsent
                                        ? `${bubbleRadius} border border-dashed border-[var(--ink-faint)] bg-transparent px-3.5 py-2 text-xs italic text-[var(--ink-medium)]`
                                        : isMine
                                        ? `${bubbleRadius} ${activeTheme.id === 'custom' ? '' : activeTheme.gradientClass}`
                                        : `${bubbleRadius} ${activeTheme.incomingBubbleClass}`
                                    } ${
                                      isCurrentSearchMatch || isHighlighted
                                        ? 'ring-2 ring-[#00CFE8]'
                                        : isSearchMatch
                                        ? 'ring-1 ring-[#155EEF]/60'
                                        : ''
                                    }`}
                                  >
                                    {msg.unsent ? (
                                      <span>Message unsent</span>
                                    ) : (
                                      <>
                                        {msg.type === 'image' && isSafeMediaUrl(msg.mediaUrl, true) && (
                                          brokenImageIds.has(msg.id) ? (
                                            <div className="flex items-center gap-2 px-3.5 py-4 text-xs opacity-80">
                                              <ImageIcon className="h-4 w-4 shrink-0" />
                                              <span>Image unavailable</span>
                                            </div>
                                          ) : (
                                            <img
                                              src={msg.mediaUrl}
                                              alt={msg.mediaName || 'Shared photo'}
                                              loading="lazy"
                                              onError={() =>
                                                setBrokenImageIds((prev) => new Set(prev).add(msg.id))
                                              }
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                setLightboxMedia({ url: msg.mediaUrl!, kind: 'image' });
                                              }}
                                              className="max-h-72 w-full object-cover"
                                            />
                                          )
                                        )}

                                        {msg.type === 'video' && isSafeMediaUrl(msg.mediaUrl, true) && (
                                          <video
                                            src={msg.mediaUrl}
                                            controls
                                            playsInline
                                            preload="metadata"
                                            onClick={(e) => e.stopPropagation()}
                                            className="max-h-72 w-full bg-black"
                                          />
                                        )}

                                        {msg.type === 'document' && isSafeMediaUrl(msg.mediaUrl, false) && (
                                          <a
                                            href={msg.mediaUrl}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            onClick={(e) => e.stopPropagation()}
                                            className="flex items-center gap-2.5 px-3.5 py-2.5 min-w-[200px] hover:opacity-90"
                                          >
                                            <span className="flex h-9 w-9 shrink-0 flex-col items-center justify-center rounded-lg bg-black/15">
                                              <FileText className="h-4 w-4 shrink-0" />
                                              <span className="text-[7px] font-extrabold leading-none">
                                                {getDocumentTypeLabel(msg.mediaMimeType, msg.mediaName)}
                                              </span>
                                            </span>
                                            <div className="min-w-0 flex-1">
                                              <div className="text-xs font-semibold truncate">
                                                {msg.mediaName || 'Document'}
                                              </div>
                                              <div className="text-[10px] opacity-75">
                                                {getDocumentTypeLabel(msg.mediaMimeType, msg.mediaName)}
                                                {msg.mediaSize ? ` · ${formatFileSize(msg.mediaSize)}` : ''}
                                              </div>
                                            </div>
                                          </a>
                                        )}

                                        {msg.type === 'audio' && (
                                          <div
                                            onClick={(e) => e.stopPropagation()}
                                            className="px-3 py-2"
                                          >
                                            <DmVoiceMessagePlayer
                                              url={msg.mediaUrl}
                                              durationSec={msg.audioDurationSec}
                                              seedKey={msg.id}
                                              outgoing={isMine}
                                            />
                                          </div>
                                        )}

                                        {(msg.type === 'video_share' || msg.type === 'reel_share') &&
                                          msg.sharedContent && (
                                            <button
                                              type="button"
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                if (msg.sharedContent!.kind === 'reel') {
                                                  onPlayReel(msg.sharedContent!.id);
                                                } else {
                                                  onPlayVideo(msg.sharedContent!.id);
                                                }
                                              }}
                                              className="block w-full min-w-[220px] max-w-[280px] text-left bg-black/15 hover:bg-black/25 transition-colors cursor-pointer"
                                            >
                                              <div className="relative aspect-video bg-black/40 overflow-hidden">
                                                {msg.sharedContent.poster && isSafeMediaUrl(msg.sharedContent.poster, false) && (
                                                  <img
                                                    src={msg.sharedContent.poster}
                                                    alt={msg.sharedContent.title}
                                                    className="h-full w-full object-cover"
                                                  />
                                                )}
                                                <div className="absolute inset-0 flex items-center justify-center bg-black/25">
                                                  <div className="flex h-10 w-10 items-center justify-center rounded-full bg-white/90 text-[#080D1C] shadow-lg">
                                                    <Play className="h-4.5 w-4.5 fill-current ml-0.5" />
                                                  </div>
                                                </div>
                                                <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-md bg-black/65 px-1.5 py-0.5 text-[10px] font-bold text-white">
                                                  {msg.sharedContent.kind === 'reel' ? (
                                                    <>
                                                      <Sparkles className="h-2.5 w-2.5" /> Reel
                                                    </>
                                                  ) : (
                                                    <>
                                                      <Film className="h-2.5 w-2.5" /> Video
                                                    </>
                                                  )}
                                                </span>
                                              </div>
                                              <div className="px-3 py-2">
                                                <div className="text-xs font-bold line-clamp-2">
                                                  {msg.sharedContent.title}
                                                </div>
                                                <div className="text-[11px] opacity-80 truncate mt-0.5">
                                                  {msg.sharedContent.channelName}
                                                </div>
                                              </div>
                                            </button>
                                          )}

                                        {msg.text && (() => {
                                          const safeLinks = !isBigEmoji
                                            ? extractSafeLinksFromText(msg.text)
                                            : [];
                                          return (
                                            <>
                                              <div
                                                className={
                                                  isBigEmoji
                                                    ? 'text-4xl leading-none py-1'
                                                    : 'px-3.5 py-2 text-sm whitespace-pre-wrap break-words [overflow-wrap:anywhere] leading-snug'
                                                }
                                              >
                                                {msg.text}
                                              </div>
                                              {safeLinks.length > 0 && (
                                                <div className="px-2.5 pb-2 space-y-1.5">
                                                  {safeLinks.map((lnk) => (
                                                    <a
                                                      key={lnk.href}
                                                      href={lnk.href}
                                                      target="_blank"
                                                      rel="noopener noreferrer nofollow"
                                                      onClick={(e) => e.stopPropagation()}
                                                      className={`flex items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 text-[11px] transition-colors ${
                                                        isMine
                                                          ? 'border-white/25 bg-black/15 text-white hover:bg-black/25'
                                                          : 'border-[var(--border-subtle)] bg-[var(--bg)]/80 text-[var(--ink)] hover:bg-[var(--card-hover)]'
                                                      }`}
                                                    >
                                                      <div className="min-w-0">
                                                        <div className="font-bold truncate">
                                                          {lnk.isVioLink ? 'VIO Streaming Link' : lnk.hostname}
                                                        </div>
                                                        <div className="truncate opacity-80">
                                                          {lnk.hostname}
                                                          {lnk.displayPath}
                                                        </div>
                                                      </div>
                                                      <span className="shrink-0 font-semibold text-[10px] opacity-85">
                                                        Open
                                                      </span>
                                                    </a>
                                                  ))}
                                                </div>
                                              )}
                                            </>
                                          );
                                        })()}
                                      </>
                                    )}
                                  </div>

                                  {/* Double-tap floating heart burst */}
                                  {heartBurstMsgId === msg.id && (
                                    <span className="pointer-events-none absolute left-1/2 top-1/2 z-20 vio-heart-pop">
                                      <Heart className="h-12 w-12 fill-rose-500 text-rose-500 drop-shadow-xl" />
                                    </span>
                                  )}
                                </div>

                                {/* Grouped Reaction pills with counts (tap to toggle own reaction) */}
                                {groupedReactions.length > 0 && !msg.unsent && (
                                  <div className={`flex flex-wrap gap-1 -mt-2 relative z-10 px-2 ${isMine ? 'justify-end' : 'justify-start'}`}>
                                    {groupedReactions.map((r) => (
                                      <button
                                        key={r.emoji}
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          void toggleMessageReaction(
                                            selectedConv.id,
                                            msg.id,
                                            currentUser.uid,
                                            r.emoji,
                                            myReaction
                                          );
                                        }}
                                        aria-label={`${r.emoji} reaction count ${r.count}`}
                                        className={`inline-flex items-center gap-0.5 rounded-full border px-1.5 py-0.5 text-xs shadow-sm cursor-pointer transition-colors ${
                                          r.reactedByMe
                                            ? 'border-[#155EEF]/60 bg-[#155EEF]/15 text-[var(--ink)]'
                                            : 'border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--ink)] hover:bg-[var(--card-hover)]'
                                        }`}
                                      >
                                        <span>{r.emoji}</span>
                                        {r.count > 1 && (
                                          <span className="text-[10px] font-bold tabular-nums">{r.count}</span>
                                        )}
                                      </button>
                                    ))}
                                  </div>
                                )}

                            {/* Floating action bar */}
                            {showActions && !msg.unsent && (
                              <div
                                onClick={(e) => e.stopPropagation()}
                                className={`mt-1 flex flex-wrap items-center gap-1 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-1.5 shadow-xl ${
                                  isMine ? 'justify-end' : 'justify-start'
                                }`}
                              >
                                {DM_QUICK_REACTIONS.map((emoji) => (
                                  <button
                                    key={emoji}
                                    type="button"
                                    onClick={() => {
                                      setActiveActionMsgId(null);
                                      void toggleMessageReaction(
                                        selectedConv.id,
                                        msg.id,
                                        currentUser.uid,
                                        emoji,
                                        myReaction
                                      );
                                    }}
                                    className={`h-7 w-7 rounded-full text-sm hover:bg-[var(--card-hover)] cursor-pointer ${
                                      myReaction === emoji ? 'bg-[#155EEF]/15 ring-1 ring-[#155EEF]' : ''
                                    }`}
                                  >
                                    {emoji}
                                  </button>
                                ))}
                                <span className="h-4 w-px bg-[var(--border-subtle)] mx-0.5" />
                                <button
                                  type="button"
                                  title="Reply"
                                  onClick={() => {
                                    setReplyTarget({
                                      messageId: msg.id,
                                      senderId: msg.senderId,
                                      senderName: isMine ? 'yourself' : otherParticipant.name,
                                      type: msg.type,
                                      text: msg.text || msg.sharedContent?.title || msg.type,
                                    });
                                    setActiveActionMsgId(null);
                                  }}
                                  className="rounded-lg p-1.5 hover:bg-[var(--card-hover)] cursor-pointer"
                                >
                                  <Reply className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  title="Forward"
                                  onClick={() => {
                                    setForwardingMsg(msg);
                                    setForwardSearch('');
                                    setActiveActionMsgId(null);
                                  }}
                                  className="rounded-lg p-1.5 hover:bg-[var(--card-hover)] cursor-pointer"
                                >
                                  <Forward className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  title={isPinnedMsg ? 'Unpin' : 'Pin'}
                                  onClick={() => void handleTogglePin(msg)}
                                  className={`rounded-lg p-1.5 hover:bg-[var(--card-hover)] cursor-pointer ${
                                    isPinnedMsg ? 'text-[#155EEF] dark:text-[#00CFE8]' : ''
                                  }`}
                                >
                                  {isPinnedMsg ? (
                                    <PinOff className="h-3.5 w-3.5" />
                                  ) : (
                                    <Pin className="h-3.5 w-3.5" />
                                  )}
                                </button>
                                {isMine && msg.type === 'text' && !msg.localStatus && (
                                  <button
                                    type="button"
                                    title="Edit"
                                    onClick={() => {
                                      setEditingMsg(msg);
                                      setReplyTarget(null);
                                      setDraft(msg.text);
                                      setActiveActionMsgId(null);
                                      window.requestAnimationFrame(() => composerRef.current?.focus());
                                    }}
                                    className="rounded-lg p-1.5 hover:bg-[var(--card-hover)] cursor-pointer"
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                  </button>
                                )}
                                {msg.text && (
                                  <button
                                    type="button"
                                    title="Copy"
                                    onClick={() => void handleCopyText(msg.text)}
                                    className="rounded-lg p-1.5 hover:bg-[var(--card-hover)] cursor-pointer"
                                  >
                                    <Copy className="h-3.5 w-3.5" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  title="Select messages"
                                  onClick={() => {
                                    setActiveActionMsgId(null);
                                    setSelectMode(true);
                                    setSelectedMsgIds(new Set([msg.id]));
                                  }}
                                  className="rounded-lg p-1.5 hover:bg-[var(--card-hover)] cursor-pointer"
                                >
                                  <CheckSquare className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  title={msg.localStatus ? 'Remove queued message' : 'Delete for me'}
                                  onClick={() => {
                                    setActiveActionMsgId(null);
                                    if (msg.localStatus && msg.clientId) {
                                      removeDmOutboxItem(currentUser.uid, msg.clientId);
                                      setOptimisticMessages((prev) =>
                                        prev.filter((m) => m.clientId !== msg.clientId)
                                      );
                                      setQueuedTotalCount(
                                        loadDmOutbox(currentUser.uid).filter(
                                          (i) => i.status === 'queued' || i.status === 'sending'
                                        ).length
                                      );
                                      showToast('Removed from queue.');
                                      return;
                                    }
                                    void deleteMessageForMe(selectedConv.id, msg.id, currentUser.uid).then(() =>
                                      showToast('Deleted for you.')
                                    );
                                  }}
                                  className="rounded-lg p-1.5 hover:bg-[var(--card-hover)] cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                                {isMine && !msg.localStatus && (
                                  <button
                                    type="button"
                                    title="Unsend"
                                    onClick={() => {
                                      setActiveActionMsgId(null);
                                      setUnsendConfirmMsg(msg);
                                    }}
                                    className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                                  >
                                    <RotateCcw className="h-3.5 w-3.5" />
                                  </button>
                                )}
                                {!isMine && (
                                  <button
                                    type="button"
                                    title="Report message"
                                    onClick={() => {
                                      setActiveActionMsgId(null);
                                      setReportTarget({
                                        id: `${selectedConv.id}_${msg.id}`,
                                        type: 'dm_message',
                                        label: `Message from ${otherParticipant.name}`,
                                      });
                                    }}
                                    className="rounded-lg p-1.5 text-amber-500 hover:bg-amber-500/10 cursor-pointer"
                                  >
                                    <Flag className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                            )}
                            </div>
                          </div>
                          </DmSwipeableMessage>

                        {/* Time + expiry + receipt indicator (only on last in group, failed, queued, sending, or latest mine) */}
                        {(isLastInGroup || isLastMine || delivery === 'failed' || delivery === 'queued' || delivery === 'sending') && (
                          <div
                            className={`mt-0.5 flex items-center gap-1 text-[10px] text-[var(--ink-medium)] px-1 ${
                              !isMine ? 'ml-9' : ''
                            }`}
                          >
                            <span
                              title={
                                msg.isEdited && msg.editedAt
                                  ? `Sent ${formatExactTimestamp(msg.createdAt)} · Edited ${formatExactTimestamp(msg.editedAt)}`
                                  : formatExactTimestamp(msg.createdAt)
                              }
                              className="tabular-nums whitespace-nowrap"
                            >
                              {formatBubbleTime(msg.createdAt)}
                              {msg.isEdited ? ' · Edited' : ''}
                            </span>
                            {editHistoryMap[msg.id]?.length > 0 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedEditHistoryMsgId((prev) =>
                                    prev === msg.id ? null : msg.id
                                  )
                                }
                                className="text-[10px] font-semibold text-[#155EEF] dark:text-[#00CFE8] hover:underline cursor-pointer whitespace-nowrap"
                              >
                                {expandedEditHistoryMsgId === msg.id ? 'Hide edits' : 'History'}
                              </button>
                            )}
                            {msgExpiresAtMs && (
                              <span
                                title={`Expires ${formatExactTimestamp(msgExpiresAtMs)}`}
                                className="inline-flex items-center gap-0.5 text-[#713BFF] dark:text-[#00CFE8] font-medium whitespace-nowrap"
                              >
                                <Clock className="h-2.5 w-2.5" />
                                {formatExpiryCountdown(msgExpiresAtMs)}
                              </span>
                            )}
                            {isMine && delivery === 'failed' && (
                              <button
                                type="button"
                                onClick={() =>
                                  void executeSend({
                                    type: msg.type,
                                    text: msg.text,
                                    mediaUrl: msg.mediaUrl,
                                    mediaMimeType: msg.mediaMimeType,
                                    mediaName: msg.mediaName,
                                    sharedContent: msg.sharedContent,
                                    retryClientId: msg.clientId,
                                  })
                                }
                                className="font-bold text-rose-500 underline cursor-pointer"
                              >
                                Failed · Retry
                              </button>
                            )}
                            {isMine && delivery === 'queued' && (
                              <span className="inline-flex items-center gap-0.5 text-amber-600 dark:text-amber-400 font-semibold">
                                <Clock className="h-3 w-3" /> Queued · waiting for net
                              </span>
                            )}
                            {isMine && delivery === 'sending' && <span>Sending...</span>}
                            {isLastMine && delivery === 'seen' && (
                              <span className="inline-flex items-center gap-0.5 text-[#155EEF] dark:text-[#00CFE8] font-semibold">
                                <CheckCheck className="h-3 w-3" /> Seen
                              </span>
                            )}
                            {isLastMine && delivery === 'delivered' && (
                              <span className="inline-flex items-center gap-0.5">
                                <CheckCheck className="h-3 w-3" /> Delivered
                              </span>
                            )}
                            {isLastMine && delivery === 'sent' && (
                              <span className="inline-flex items-center gap-0.5">
                                <Check className="h-3 w-3" /> Sent
                              </span>
                            )}
                          </div>
                        )}
                        {expandedEditHistoryMsgId === msg.id && editHistoryMap[msg.id]?.length > 0 && (
                          <div
                            className={`mt-1 max-w-[260px] rounded-xl border border-[var(--border-subtle)] bg-[var(--surface)] px-2.5 py-2 text-[10px] text-[var(--ink-medium)] space-y-1 ${
                              !isMine ? 'ml-9' : ''
                            }`}
                          >
                            <div className="font-semibold text-[var(--ink)]">
                              Previous versions (this device)
                            </div>
                            {[...editHistoryMap[msg.id]].reverse().map((entry, idx) => (
                              <div key={`${entry.editedAt}_${idx}`} className="border-t border-[var(--border-subtle)]/60 pt-1">
                                <div className="text-[var(--ink)] break-words">{entry.text}</div>
                                <div className="text-[9px] tabular-nums opacity-75">
                                  {formatExactTimestamp(entry.editedAt)}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </React.Fragment>
                    );
                  })
                )}

                {otherTyping && (
                  <div className="flex items-center gap-2 text-xs text-[var(--ink-medium)]">
                    <img
                      src={resolveSafeAvatarUrl(otherParticipant.avatar, DEFAULT_AVATAR_URL)}
                      alt=""
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        if (e.currentTarget.src !== DEFAULT_AVATAR_URL) {
                          e.currentTarget.src = DEFAULT_AVATAR_URL;
                        }
                      }}
                      className="h-6 w-6 rounded-full object-cover bg-[var(--thumb-bg)]"
                    />
                    <div className="flex items-center gap-1 rounded-full bg-[var(--surface-elevated)] border border-[var(--border-subtle)] px-3 py-2">
                      <span className="h-1.5 w-1.5 rounded-full bg-[var(--ink-medium)] animate-bounce" />
                      <span className="h-1.5 w-1.5 rounded-full bg-[var(--ink-medium)] animate-bounce [animation-delay:120ms]" />
                      <span className="h-1.5 w-1.5 rounded-full bg-[var(--ink-medium)] animate-bounce [animation-delay:240ms]" />
                    </div>
                  </div>
                )}

                <div ref={messagesEndRef} />
              </div>

              {/* Upload progress */}
              {uploadProgress !== null && (
                <div className="px-4 py-2 border-t border-[var(--border-subtle)] bg-[var(--surface)] flex items-center gap-3 text-xs">
                  <Loader2 className="h-4 w-4 animate-spin text-[#155EEF]" />
                  <span className="font-semibold">Uploading attachment ({uploadProgress}%)</span>
                  <div className="flex-1 h-1.5 rounded-full bg-[var(--ink-faint)] overflow-hidden">
                    <div
                      className="h-full bg-[#155EEF]"
                      style={{ width: `${uploadProgress}%` }}
                    />
                  </div>
                </div>
              )}

              {/* Failed upload banner (preserves local preview & only shows Retry when retryable) */}
              {failedUpload && uploadProgress === null && (
                <div className="px-3 sm:px-4 py-2.5 border-t border-rose-500/25 bg-rose-500/10 flex items-start gap-2.5 text-xs">
                  {failedUpload.previewUrl && isSafeMediaUrl(failedUpload.previewUrl, true) && (
                    <div className="h-12 w-12 shrink-0 rounded-lg overflow-hidden bg-black/80 ring-1 ring-rose-500/25">
                      {failedUpload.mediaKind === 'video' ? (
                        <video
                          src={failedUpload.previewUrl}
                          muted
                          playsInline
                          preload="metadata"
                          aria-label={`Local preview of ${failedUpload.file.name}`}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <img
                          src={failedUpload.previewUrl}
                          alt={failedUpload.file.name}
                          className="h-full w-full object-cover"
                        />
                      )}
                    </div>
                  )}
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-semibold text-rose-700 dark:text-rose-200 break-words leading-snug">
                        {failedUpload.retryable ? 'Upload paused' : 'Cloud upload unavailable'} ·{' '}
                        <span className="font-normal">{failedUpload.file.name}</span>
                      </p>
                      <button
                        type="button"
                        onClick={handleDismissFailedUpload}
                        aria-label="Dismiss upload error"
                        className="p-0.5 -m-0.5 text-[var(--ink-medium)] hover:text-[var(--ink)] cursor-pointer shrink-0"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <p className="text-[11px] text-rose-600 dark:text-rose-300 leading-snug break-words">
                      {failedUpload.error}
                    </p>
                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      {failedUpload.retryable && (
                        <button
                          type="button"
                          onClick={() =>
                            failedUpload.kind === 'document'
                              ? void performDocumentUpload(failedUpload.file, {
                                  caption: failedUpload.caption,
                                  clientId: failedUpload.clientId,
                                })
                              : void performMediaUpload(failedUpload.file, {
                                  previewUrl: failedUpload.previewUrl,
                                  mediaKind: failedUpload.mediaKind,
                                  caption: failedUpload.caption,
                                  clientId: failedUpload.clientId,
                                })
                          }
                          className="inline-flex items-center gap-1 rounded-full bg-rose-600 hover:bg-rose-700 px-3 py-1 text-[11px] font-semibold text-white cursor-pointer"
                        >
                          <RefreshCw className="h-3 w-3" /> Retry
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handleDismissFailedUpload}
                        className="rounded-full px-2.5 py-1 text-[11px] font-semibold text-[var(--ink-medium)] hover:bg-rose-500/15 cursor-pointer"
                      >
                        Dismiss
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Multi-select action bar OR Blocked state OR Composer */}
              {selectMode ? (
                <div className="px-3 sm:px-4 py-2.5 border-t border-[#155EEF]/30 bg-[var(--surface-elevated)] flex flex-wrap items-center justify-between gap-2 text-xs pb-[max(0.6rem,env(safe-area-inset-bottom))]">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={exitSelectMode}
                      aria-label="Cancel selection"
                      className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-[var(--card-hover)] text-[var(--ink)] cursor-pointer"
                    >
                      <X className="h-4 w-4" />
                    </button>
                    <span className="font-bold text-[var(--ink)] tabular-nums">
                      {selectedMessagesList.length} selected
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      type="button"
                      disabled={selectedMessagesList.length === 0}
                      onClick={() => {
                        const text = formatSelectedMessagesForCopy(
                          selectedMessagesList,
                          currentUser.uid,
                          otherParticipant.name
                        );
                        if (text) void handleCopyText(text);
                        exitSelectMode();
                      }}
                      className="inline-flex items-center gap-1 rounded-full bg-[var(--surface)] border border-[var(--border-subtle)] px-3 py-1.5 font-semibold text-[var(--ink)] disabled:opacity-40 cursor-pointer"
                    >
                      <Copy className="h-3.5 w-3.5" /> Copy
                    </button>
                    {selectedMessagesList.length === 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          setForwardingMsg(selectedMessagesList[0]);
                          setForwardSearch('');
                          exitSelectMode();
                        }}
                        className="inline-flex items-center gap-1 rounded-full bg-[var(--surface)] border border-[var(--border-subtle)] px-3 py-1.5 font-semibold text-[var(--ink)] cursor-pointer"
                      >
                        <Forward className="h-3.5 w-3.5" /> Forward
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={selectedMessagesList.length === 0}
                      onClick={() => {
                        const targets = [...selectedMessagesList];
                        exitSelectMode();
                        void Promise.allSettled(
                          targets.map((m) =>
                            m.localStatus && m.clientId
                              ? Promise.resolve(removeDmOutboxItem(currentUser.uid, m.clientId))
                              : deleteMessageForMe(selectedConv.id, m.id, currentUser.uid)
                          )
                        ).then(() => {
                          showToast(`Deleted ${targets.length} message(s) for you.`);
                        });
                      }}
                      className="inline-flex items-center gap-1 rounded-full bg-[var(--surface)] border border-[var(--border-subtle)] px-3 py-1.5 font-semibold text-[var(--ink)] disabled:opacity-40 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Delete for me
                    </button>
                    {canBulkUnsend && (
                      <button
                        type="button"
                        onClick={() => {
                          const targets = [...selectedMessagesList];
                          exitSelectMode();
                          void Promise.allSettled(
                            targets.map((m) => unsendDmMessage(selectedConv, m, currentUser.uid))
                          ).then((results) => {
                            const okCount = results.filter((r) => r.status === 'fulfilled').length;
                            showToast(
                              okCount === targets.length
                                ? `Unsent ${okCount} message(s) for everyone.`
                                : `Unsent ${okCount} of ${targets.length} message(s).`
                            );
                          });
                        }}
                        className="inline-flex items-center gap-1 rounded-full bg-rose-600 hover:bg-rose-700 px-3 py-1.5 font-semibold text-white cursor-pointer"
                      >
                        <RotateCcw className="h-3.5 w-3.5" /> Unsend
                      </button>
                    )}
                  </div>
                </div>
              ) : isOtherBlocked ? (
                <div className="px-4 py-4 border-t border-[var(--border-subtle)] bg-[var(--surface)] flex flex-col sm:flex-row items-center justify-between gap-2 text-xs">
                  <span className="text-[var(--ink-medium)]">
                    You blocked <strong>{otherParticipant.name}</strong>. Unblock to resume messaging.
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      void unblockUserDm(currentUser.uid, otherParticipant.uid).then(() =>
                        showToast(`Unblocked ${otherParticipant.name}.`)
                      )
                    }
                    className="rounded-full bg-[#155EEF] px-4 py-1.5 font-semibold text-white cursor-pointer"
                  >
                    Unblock
                  </button>
                </div>
              ) : (
                <div
                  className={`border-t border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-2.5 sm:px-4 pt-2 space-y-2 shrink-0 ${
                    viewportMetrics.keyboardOpen
                      ? 'pb-2'
                      : selectedConv
                      ? 'pb-[max(0.5rem,env(safe-area-inset-bottom))]'
                      : 'pb-2'
                  }`}
                >
                  {/* Edit bar */}
                  {editingMsg && (
                    <div className="flex items-center justify-between gap-2 rounded-2xl bg-[#155EEF]/10 border border-[#155EEF]/25 px-3 py-1.5 text-xs">
                      <div className="min-w-0">
                        <div className="font-semibold text-[#155EEF] dark:text-[#00CFE8] flex items-center gap-1">
                          <Pencil className="h-3 w-3" /> Editing message
                        </div>
                        <div className="text-[var(--ink-medium)] truncate">{editingMsg.text}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingMsg(null);
                          setDraft(
                            currentUser?.uid && selectedConvId
                              ? loadAllDmDrafts(currentUser.uid)[selectedConvId] || ''
                              : ''
                          );
                        }}
                        aria-label="Cancel editing"
                        className="text-[var(--ink-medium)] hover:text-[var(--ink)] cursor-pointer"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  )}

                  {/* Reply bar */}
                  {replyTarget && (
                    <div className="flex items-center justify-between gap-2 rounded-2xl bg-[var(--surface)] px-3 py-1.5 text-xs">
                      <div className="min-w-0">
                        <div className="font-semibold text-[#155EEF] dark:text-[#00CFE8]">
                          Replying to {replyTarget.senderName}
                        </div>
                        <div className="text-[var(--ink-medium)] truncate">{replyTarget.text}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setReplyTarget(null)}
                        className="text-[var(--ink-medium)] hover:text-[var(--ink)] cursor-pointer"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  )}

                  {/* Emoji search, Stickers (with recent), & Safe GIFs picker */}
                  {showEmojiPicker && (
                    <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface)] p-2.5 space-y-2">
                      <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-1.5">
                        <div className="flex gap-1">
                          {(
                            [
                              { id: 'emoji', label: 'Emoji' },
                              { id: 'stickers', label: 'Stickers' },
                              { id: 'gifs', label: 'GIFs' },
                            ] as const
                          ).map((t) => (
                            <button
                              key={t.id}
                              type="button"
                              onClick={() => setEmojiTab(t.id)}
                              className={`rounded-full px-3 py-1 text-[11px] font-bold cursor-pointer ${
                                emojiTab === t.id
                                  ? t.id === 'stickers'
                                    ? 'bg-[#713BFF]/15 text-[#713BFF] dark:text-[#00CFE8]'
                                    : 'bg-[#155EEF]/15 text-[#155EEF] dark:text-[#00CFE8]'
                                  : 'text-[var(--ink-medium)] hover:text-[var(--ink)]'
                              }`}
                            >
                              {t.label}
                            </button>
                          ))}
                        </div>
                        <button
                          type="button"
                          onClick={() => setShowEmojiPicker(false)}
                          aria-label="Close picker"
                          className="p-1 text-[var(--ink-medium)] hover:text-[var(--ink)] cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      {emojiTab === 'emoji' ? (
                        <div className="space-y-2">
                          <div className="relative">
                            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[var(--ink-medium)]" />
                            <input
                              type="text"
                              value={emojiSearch}
                              onChange={(e) => setEmojiSearch(e.target.value)}
                              placeholder="Search emojis (e.g. fire, love, laugh)"
                              className="w-full h-8 rounded-xl bg-[var(--bg)] border border-[var(--border-subtle)] pl-8 pr-3 text-[12px] text-[var(--ink)] placeholder:text-[var(--ink-medium)] focus:outline-none focus:ring-1 focus:ring-[#155EEF]/50"
                            />
                          </div>
                          {filteredEmojis.length === 0 ? (
                            <p className="py-3 text-center text-[11px] text-[var(--ink-medium)]">
                              No emojis match &ldquo;{emojiSearch}&rdquo;.
                            </p>
                          ) : (
                            <div className="grid grid-cols-8 gap-1 max-h-36 overflow-y-auto">
                              {filteredEmojis.map((item) => (
                                <button
                                  key={item.emoji}
                                  type="button"
                                  onClick={() =>
                                    setDraft((prev) => (prev + item.emoji).slice(0, DM_MAX_TEXT_LENGTH))
                                  }
                                  title={item.keywords}
                                  className="h-8 rounded-lg text-lg hover:bg-[var(--card-hover)] cursor-pointer"
                                >
                                  {item.emoji}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      ) : emojiTab === 'stickers' ? (
                        <div className="space-y-2">
                          {recentStickers.length > 0 && (
                            <div className="space-y-1">
                              <div className="text-[10px] font-bold uppercase tracking-wide text-[var(--ink-medium)] px-1">
                                Recently used
                              </div>
                              <div className="grid grid-cols-8 gap-1">
                                {recentStickers.map((sticker) => (
                                  <button
                                    key={`recent_${sticker}`}
                                    type="button"
                                    onClick={() => {
                                      setRecentStickers(recordRecentSticker(currentUser.uid, sticker));
                                      setShowEmojiPicker(false);
                                      void executeSend({ type: 'text', text: sticker });
                                    }}
                                    className="h-9 rounded-xl text-xl bg-[var(--bg)] hover:bg-[var(--card-hover)] transition-transform hover:scale-110 cursor-pointer"
                                  >
                                    {sticker}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}
                          <div className="grid grid-cols-8 gap-1">
                            {DM_STICKER_LIST.map((sticker) => (
                              <button
                                key={sticker}
                                type="button"
                                onClick={() => {
                                  setRecentStickers(recordRecentSticker(currentUser.uid, sticker));
                                  setShowEmojiPicker(false);
                                  void executeSend({ type: 'text', text: sticker });
                                }}
                                className="h-10 rounded-xl text-2xl hover:bg-[var(--card-hover)] transition-transform hover:scale-110 cursor-pointer"
                              >
                                {sticker}
                              </button>
                            ))}
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-2 text-xs">
                          <div className="relative">
                            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[var(--ink-medium)]" />
                            <input
                              type="text"
                              value={gifSearchInput}
                              onChange={(e) => setGifSearchInput(e.target.value)}
                              placeholder="Search GIFs..."
                              className="w-full h-8 rounded-xl bg-[var(--bg)] border border-[var(--border-subtle)] pl-8 pr-3 text-[12px] text-[var(--ink)] placeholder:text-[var(--ink-medium)] focus:outline-none focus:ring-1 focus:ring-[#155EEF]/50"
                            />
                          </div>
                          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-2.5 py-2 text-[11px] text-[var(--ink)] leading-snug">
                            External GIF search service is not connected on this free build (no
                            paid or unapproved third-party GIF APIs enabled). You can still preview
                            and send any safe <strong>https://</strong> .gif link below.
                          </div>
                          <div className="flex items-center gap-1.5">
                            <input
                              type="url"
                              value={gifUrlInput}
                              onChange={(e) => {
                                setGifUrlInput(e.target.value);
                                setGifPreviewError(null);
                              }}
                              placeholder="https://example.com/reaction.gif"
                              className="flex-1 min-w-0 h-8 rounded-xl bg-[var(--bg)] border border-[var(--border-subtle)] px-2.5 text-[12px] text-[var(--ink)] placeholder:text-[var(--ink-medium)] focus:outline-none focus:ring-1 focus:ring-[#155EEF]/50"
                            />
                            <button
                              type="button"
                              disabled={!gifValidation?.ok || Boolean(gifPreviewError)}
                              onClick={() => {
                                if (!gifValidation?.ok) return;
                                setShowEmojiPicker(false);
                                setGifUrlInput('');
                                setGifPreviewError(null);
                                void executeSend({
                                  type: 'image',
                                  text: '',
                                  mediaUrl: gifValidation.url,
                                  mediaMimeType: 'image/gif',
                                  mediaName: 'animation.gif',
                                });
                              }}
                              className="h-8 shrink-0 rounded-xl bg-[#155EEF] hover:bg-[#1049C6] px-3 text-[11px] font-semibold text-white disabled:opacity-40 cursor-pointer"
                            >
                              Send GIF
                            </button>
                          </div>
                          {gifValidation && !gifValidation.ok && (
                            <p className="text-[11px] text-rose-500">{gifValidation.error}</p>
                          )}
                          {gifValidation?.ok && !gifPreviewError && (
                            <div className="flex justify-center rounded-xl bg-[var(--bg)] p-2 border border-[var(--border-subtle)]">
                              <img
                                src={gifValidation.url}
                                alt="GIF preview"
                                loading="lazy"
                                referrerPolicy="no-referrer"
                                onError={() =>
                                  setGifPreviewError('Could not load GIF preview from that URL.')
                                }
                                className="max-h-28 rounded-lg object-contain"
                              />
                            </div>
                          )}
                          {gifPreviewError && (
                            <p className="text-[11px] text-rose-500">{gifPreviewError}</p>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Voice note recorder & preview moved inline into composer bar */}

                  {/* Staged image / video preview before sending */}
                  {pendingMedia && uploadProgress === null && (
                    pendingMedia.kind === 'video' ? (
                      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface)] p-2.5 space-y-2">
                        <video
                          src={pendingMedia.previewUrl}
                          controls
                          playsInline
                          preload="metadata"
                          aria-label={`Preview ${pendingMedia.file.name}`}
                          className="w-full max-h-48 sm:max-h-56 rounded-xl bg-black ring-1 ring-[var(--border-subtle)]"
                        />
                        <div className="flex items-center gap-2.5 px-0.5">
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-semibold text-[var(--ink)] truncate">
                              Video ready to send
                            </div>
                            <div className="text-[11px] text-[var(--ink-medium)] truncate">
                              {pendingMedia.file.name} ·{' '}
                              <span className="tabular-nums">{formatFileSize(pendingMedia.file.size)}</span>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={handleClearPendingMedia}
                            aria-label="Remove selected video"
                            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[var(--ink-medium)] hover:bg-[var(--card-hover)] hover:text-[var(--ink)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#155EEF]/50"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface)] p-2.5 flex items-center gap-3">
                        <div className="relative h-16 w-16 sm:h-20 sm:w-20 shrink-0 rounded-xl overflow-hidden bg-black/80 ring-1 ring-[var(--border-subtle)]">
                          <img
                            src={pendingMedia.previewUrl}
                            alt={pendingMedia.file.name}
                            className="h-full w-full object-cover"
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold text-[var(--ink)] truncate">
                            Photo ready to send
                          </div>
                          <div className="text-[11px] text-[var(--ink-medium)] truncate mt-0.5">
                            {pendingMedia.file.name}
                          </div>
                          <div className="text-[11px] text-[var(--ink-medium)] tabular-nums">
                            {formatFileSize(pendingMedia.file.size)} · Add a caption below
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={handleClearPendingMedia}
                          aria-label="Remove selected media"
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[var(--ink-medium)] hover:bg-[var(--card-hover)] hover:text-[var(--ink)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#155EEF]/50"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                    )
                  )}

                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/quicktime,video/webm,video/x-m4v"
                    onChange={(e) => void handleMediaSelected(e)}
                    className="hidden"
                  />
                  <input
                    ref={cameraInputRef}
                    type="file"
                    accept="image/*,video/*"
                    capture="environment"
                    onChange={(e) => void handleMediaSelected(e)}
                    className="hidden"
                  />
                  <input
                    ref={docInputRef}
                    type="file"
                    accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,application/pdf,text/plain,text/csv"
                    onChange={(e) => void handleDocumentSelected(e)}
                    className="hidden"
                  />

                  {/* Saved pending/failed voice recordings kept locally until confirmed upload */}
                  {!voiceRecorderOpen && pendingVoiceDrafts.length > 0 && (
                    <div className="mb-2 space-y-1.5">
                      {pendingVoiceDrafts.slice(0, 3).map((draft) => {
                        const isPlayingDraft = playingVoiceDraftId === draft.clientId;
                        return (
                          <div
                            key={draft.clientId}
                            className="flex items-center gap-2 rounded-2xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11px] text-[var(--ink)]"
                          >
                            <button
                              type="button"
                              onClick={() => handleTogglePlayPendingVoiceDraft(draft)}
                              aria-label={isPlayingDraft ? 'Pause saved voice note' : 'Play saved voice note'}
                              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#155EEF] text-white cursor-pointer"
                            >
                              {isPlayingDraft ? (
                                <Pause className="h-3 w-3 fill-current" />
                              ) : (
                                <Play className="h-3 w-3 fill-current ml-0.5" />
                              )}
                            </button>
                            <div className="min-w-0 flex-1">
                              <p className="font-semibold truncate">
                                Saved voice note ({Math.max(1, draft.durationSec)}s) · Pending upload
                              </p>
                              <p className="text-[10px] text-[var(--ink-medium)] truncate">
                                {draft.lastError}
                              </p>
                            </div>
                            <button
                              type="button"
                              disabled={retryingVoiceDraftId === draft.clientId}
                              onClick={() => void handleRetryPendingVoiceDraft(draft)}
                              className="inline-flex items-center gap-1 rounded-lg bg-[#155EEF] hover:bg-[#1049C6] px-2 py-1 text-[10px] font-semibold text-white cursor-pointer disabled:opacity-50 shrink-0"
                            >
                              <RefreshCw
                                className={`h-3 w-3 ${retryingVoiceDraftId === draft.clientId ? 'animate-spin' : ''}`}
                              />
                              Retry
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDiscardPendingVoiceDraft(draft.clientId)}
                              aria-label="Discard saved voice note"
                              className="flex h-7 w-7 items-center justify-center rounded-full text-rose-500 hover:bg-rose-500/15 cursor-pointer shrink-0"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Instagram-style Rounded Pill Composer / Voice Recorder */}
                  {voiceRecorderOpen ? (
                    <DmVoiceRecorder
                      disabled={isOtherBlocked}
                      uploadProgress={voiceUploadProgress}
                      onDiscardDraft={(id) => void handleDiscardPendingVoiceDraft(id)}
                      onCancel={() => setVoiceRecorderOpen(false)}
                      onSendAudio={handleSendVoiceBlob}
                    />
                  ) : (
                    <div className="flex items-end gap-1 rounded-[26px] border border-[var(--border-subtle)] bg-[var(--surface)] px-1.5 py-1.5 focus-within:border-[#155EEF]/55 transition-colors">
                      {/* Camera shortcut */}
                      <button
                        type="button"
                        onClick={() => cameraInputRef.current?.click()}
                        title="Camera"
                        aria-label="Open camera"
                        style={outgoingBubbleInlineStyle}
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
                          activeTheme.id === 'custom' ? '' : activeTheme.gradientClass
                        } hover:opacity-90 transition-opacity cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#155EEF]/50`}
                      >
                        <Camera className="h-[18px] w-[18px]" />
                      </button>

                      {/* Auto-growing Message Input */}
                      <textarea
                        ref={composerRef}
                        rows={1}
                        value={draft}
                        onChange={(e) => handleDraftChange(e.target.value)}
                        onBlur={flushPendingDraftSync}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault();
                            if (pendingMedia) {
                              void handleSendPendingMedia();
                            } else {
                              void handleSendText();
                            }
                          }
                        }}
                        placeholder={pendingMedia ? 'Add a caption...' : 'Message...'}
                        className="flex-1 min-w-0 max-h-[110px] resize-none bg-transparent px-2 py-2 text-[14px] text-[var(--ink)] placeholder:text-[var(--ink-medium)] focus:outline-none leading-snug"
                      />

                      {draft.trim() || pendingMedia ? (
                        <button
                          type="button"
                          disabled={uploadProgress !== null}
                          onClick={() => {
                            if (pendingMedia) {
                              void handleSendPendingMedia();
                            } else {
                              void handleSendText();
                            }
                          }}
                          aria-label={pendingMedia ? 'Send attachment' : 'Send message'}
                          style={outgoingBubbleInlineStyle}
                          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
                            activeTheme.id === 'custom' ? '' : activeTheme.gradientClass
                          } hover:opacity-90 disabled:opacity-50 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#155EEF]/50`}
                        >
                          <Send className="h-4 w-4" />
                        </button>
                      ) : (
                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setShowEmojiPicker(false);
                              setShowAttachMenu(false);
                              setVoiceRecorderOpen(true);
                            }}
                            title="Record voice note"
                            aria-label="Record voice note"
                            className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--ink-medium)] hover:bg-[var(--card-hover)] hover:text-[var(--ink)] cursor-pointer"
                          >
                            <Mic className="h-5 w-5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            title="Gallery"
                            aria-label="Attach photo or video"
                            className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--ink-medium)] hover:bg-[var(--card-hover)] hover:text-[var(--ink)] cursor-pointer"
                          >
                            <ImageIcon className="h-5 w-5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setShowAttachMenu(false);
                              setShowEmojiPicker((v) => !v);
                            }}
                            title="Emoji and stickers"
                            aria-label="Toggle emoji and stickers"
                            className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--ink-medium)] hover:bg-[var(--card-hover)] hover:text-[var(--ink)] cursor-pointer"
                          >
                            <Smile className="h-5 w-5" />
                          </button>

                          <div ref={attachMenuRef} className="relative">
                            <button
                              type="button"
                              onClick={() => {
                                setShowEmojiPicker(false);
                                setShowAttachMenu((v) => !v);
                              }}
                              title="More attachments"
                              aria-label="More attachment options"
                              className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--ink-medium)] hover:bg-[var(--card-hover)] hover:text-[var(--ink)] cursor-pointer"
                            >
                              <Plus className={`h-5 w-5 transition-transform ${showAttachMenu ? 'rotate-45' : ''}`} />
                            </button>

                            {showAttachMenu && (
                              <div className="absolute right-0 bottom-11 z-40 w-52 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-1.5 shadow-2xl text-xs">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setShowAttachMenu(false);
                                    setSharePickerTab('videos');
                                    setShowSharePicker(true);
                                  }}
                                  className="flex w-full items-center gap-2.5 px-3 py-2.5 rounded-xl hover:bg-[var(--card-hover)] cursor-pointer"
                                >
                                  <Film className="h-4 w-4 text-[#155EEF]" />
                                  <span className="font-semibold">Share VIO Video</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setShowAttachMenu(false);
                                    setSharePickerTab('reels');
                                    setShowSharePicker(true);
                                  }}
                                  className="flex w-full items-center gap-2.5 px-3 py-2.5 rounded-xl hover:bg-[var(--card-hover)] cursor-pointer"
                                >
                                  <Sparkles className="h-4 w-4 text-[#713BFF]" />
                                  <span className="font-semibold">Share VIO Reel</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setShowAttachMenu(false);
                                    docInputRef.current?.click();
                                  }}
                                  className="flex w-full items-center gap-2.5 px-3 py-2.5 rounded-xl hover:bg-[var(--card-hover)] cursor-pointer"
                                >
                                  <FileText className="h-4 w-4 text-emerald-500" />
                                  <span className="font-semibold">Attach Document</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setShowAttachMenu(false);
                                    setChatInfoOpen(true);
                                  }}
                                  className="flex w-full items-center gap-2.5 px-3 py-2.5 rounded-xl hover:bg-[var(--card-hover)] cursor-pointer"
                                >
                                  <Shield className="h-4 w-4 text-[#155EEF] dark:text-[#00CFE8]" />
                                  <span className="font-semibold">Chat Details &amp; Privacy</span>
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </section>
      </div>

      {/* NEW MESSAGE MODAL */}
      {newChatOpen && (
        <div
          onClick={() => setNewChatOpen(false)}
          className="fixed inset-0 z-[75] flex items-center justify-center bg-black/70 backdrop-blur-xs p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] shadow-2xl overflow-hidden flex flex-col max-h-[80vh]"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-subtle)]">
              <h3 className="font-display text-base font-bold text-[var(--ink)]">New message</h3>
              <button
                type="button"
                onClick={() => setNewChatOpen(false)}
                className="rounded-full p-1 text-[var(--ink-medium)] hover:bg-[var(--card-hover)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="px-4 py-3 border-b border-[var(--border-subtle)]">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--ink-medium)]" />
                <input
                  type="text"
                  value={directorySearch}
                  onChange={(e) => setDirectorySearch(e.target.value)}
                  placeholder="Search VIO users by name or handle..."
                  className="w-full rounded-xl border border-[var(--ink-faint)] bg-[var(--surface)] py-2 pl-9 pr-3 text-sm focus:border-[#155EEF] focus:outline-none"
                />
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-2 space-y-0.5 min-h-[200px]">
              {loadingDirectory ? (
                <div className="flex items-center justify-center py-10 text-xs text-[var(--ink-medium)] gap-2">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Searching creators...
                </div>
              ) : directoryUsers.length === 0 ? (
                <div className="py-10 text-center text-xs text-[var(--ink-medium)]">
                  No other creators found yet.
                </div>
              ) : (
                directoryUsers.map((u) => (
                  <button
                    key={u.uid}
                    type="button"
                    onClick={() => void handleStartChatWithUser(u)}
                    className="w-full flex items-center gap-3 rounded-2xl px-3 py-2.5 text-left hover:bg-[var(--card-hover)] transition-colors cursor-pointer"
                  >
                    <img
                      src={resolveSafeAvatarUrl(u.avatar, DEFAULT_AVATAR_URL)}
                      alt={u.name}
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        if (e.currentTarget.src !== DEFAULT_AVATAR_URL) {
                          e.currentTarget.src = DEFAULT_AVATAR_URL;
                        }
                      }}
                      className="h-10 w-10 rounded-full object-cover bg-[var(--thumb-bg)]"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1 text-sm font-semibold text-[var(--ink)] truncate">
                        <span className="truncate">{u.name}</span>
                        {u.verified && <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#155EEF] dark:text-[#00CFE8]" />}
                      </div>
                      {u.handle && <div className="text-xs text-[var(--ink-medium)] truncate">{u.handle}</div>}
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* SHARE VIO VIDEO / REEL PICKER INSIDE CHAT */}
      {showSharePicker && (
        <div
          onClick={() => setShowSharePicker(false)}
          className="fixed inset-0 z-[75] flex items-center justify-center bg-black/70 backdrop-blur-xs p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-3xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] shadow-2xl overflow-hidden flex flex-col max-h-[80vh]"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-subtle)]">
              <h3 className="font-display text-base font-bold text-[var(--ink)]">Share VIO Content</h3>
              <button
                type="button"
                onClick={() => setShowSharePicker(false)}
                className="rounded-full p-1 text-[var(--ink-medium)] hover:bg-[var(--card-hover)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex gap-2 px-5 pt-3">
              <button
                type="button"
                onClick={() => setSharePickerTab('videos')}
                className={`rounded-full px-4 py-1.5 text-xs font-semibold cursor-pointer ${
                  sharePickerTab === 'videos'
                    ? 'bg-[#155EEF] text-white'
                    : 'bg-[var(--surface)] text-[var(--ink-medium)]'
                }`}
              >
                Videos ({videos.length})
              </button>
              <button
                type="button"
                onClick={() => setSharePickerTab('reels')}
                className={`rounded-full px-4 py-1.5 text-xs font-semibold cursor-pointer ${
                  sharePickerTab === 'reels'
                    ? 'bg-[#713BFF] text-white'
                    : 'bg-[var(--surface)] text-[var(--ink-medium)]'
                }`}
              >
                Reels ({reels.length})
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-2">
              {sharePickerTab === 'videos' ? (
                videos.length === 0 ? (
                  <p className="py-10 text-center text-xs text-[var(--ink-medium)]">No videos available yet.</p>
                ) : (
                  videos.slice(0, 25).map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => {
                        setShowSharePicker(false);
                        void executeSend({
                          type: 'video_share',
                          text: draft.trim(),
                          sharedContent: {
                            kind: 'video',
                            id: v.id,
                            title: v.title,
                            poster: v.poster,
                            channelId: v.channelId,
                            channelName: channels[v.channelId]?.name || v.author || 'Creator',
                            channelAvatar: channels[v.channelId]?.avatar,
                            duration: v.duration,
                          },
                        });
                        setDraft('');
                      }}
                      className="w-full flex items-center gap-3 rounded-2xl p-2 hover:bg-[var(--card-hover)] text-left cursor-pointer"
                    >
                      <img src={v.poster} alt="" className="h-14 w-24 rounded-xl object-cover shrink-0 bg-[var(--thumb-bg)]" />
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-[var(--ink)] line-clamp-1">{v.title}</div>
                        <div className="text-xs text-[var(--ink-medium)] truncate">
                          {channels[v.channelId]?.name || v.author || 'Creator'}
                        </div>
                      </div>
                    </button>
                  ))
                )
              ) : reels.length === 0 ? (
                <p className="py-10 text-center text-xs text-[var(--ink-medium)]">No Reels available yet.</p>
              ) : (
                reels.slice(0, 25).map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => {
                      setShowSharePicker(false);
                      void executeSend({
                        type: 'reel_share',
                        text: draft.trim(),
                        sharedContent: {
                          kind: 'reel',
                          id: r.id,
                          title: r.title,
                          poster: r.poster,
                          channelId: r.channelId,
                          channelName: channels[r.channelId]?.name || 'Creator',
                          channelAvatar: channels[r.channelId]?.avatar,
                          duration: r.duration,
                        },
                      });
                      setDraft('');
                    }}
                    className="w-full flex items-center gap-3 rounded-2xl p-2 hover:bg-[var(--card-hover)] text-left cursor-pointer"
                  >
                    <img src={r.poster} alt="" className="h-16 w-11 rounded-xl object-cover shrink-0 bg-[var(--thumb-bg)]" />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[var(--ink)] line-clamp-1">{r.title}</div>
                      <div className="text-xs text-[var(--ink-medium)] truncate">
                        {channels[r.channelId]?.name || 'Creator'}
                      </div>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* ADVANCED PRIVACY SETTINGS MODAL */}
      <DmPrivacyModal
        open={privacyModalOpen}
        draft={privacyDraft}
        blockedCount={blockedUserIds.size}
        restrictedCount={restrictedUserIds.size}
        blockedUsers={blockedUserSummaries}
        restrictedUsers={restrictedUserSummaries}
        onUnblockUser={(uid) => {
          const name = privacyUserLookup.get(uid)?.name || `User ${uid.slice(0, 6)}`;
          void unblockUserDm(currentUser.uid, uid).then(() =>
            showToast(`Unblocked ${name}.`)
          );
        }}
        onUnrestrictUser={(uid) => {
          const name = privacyUserLookup.get(uid)?.name || `User ${uid.slice(0, 6)}`;
          const next = new Set(restrictedUserIds);
          next.delete(uid);
          setRestrictedUserIds(next);
          saveRestrictedUserIds(currentUser.uid, next);
          void syncRestrictedUsers(currentUser.uid, next)
            .then(() => showToast(`${name} unrestricted.`))
            .catch(() => showToast(`${name} unrestricted on this device.`));
        }}
        callPrivacy={callPrivacy}
        onChangeCallPrivacy={(next) => {
          const saved = saveCallPrivacySetting(currentUser.uid, next);
          setCallPrivacy(saved);
          showToast(
            saved === 'none'
              ? 'Incoming calls silenced on this device.'
              : saved === 'following'
              ? 'Call preference saved on this device.'
              : 'Call preference updated.'
          );
        }}
        saving={savingPrivacy}
        onChange={setPrivacyDraft}
        onClose={() => setPrivacyModalOpen(false)}
        onSave={() => void handleSavePrivacy()}
      />

      {/* UNSEND CONFIRM MODAL */}
      {unsendConfirmMsg && selectedConv && (
        <div
          onClick={() => setUnsendConfirmMsg(null)}
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/70 backdrop-blur-xs p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-6 shadow-2xl space-y-4"
          >
            <h3 className="font-display text-base font-bold text-[var(--ink)]">Unsend message?</h3>
            <p className="text-xs text-[var(--ink-medium)] leading-relaxed">
              This removes the message content for both participants in the conversation.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setUnsendConfirmMsg(null)}
                className="rounded-xl border border-[var(--ink-faint)] px-4 py-2 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = unsendConfirmMsg;
                  setUnsendConfirmMsg(null);
                  void unsendDmMessage(selectedConv, target, currentUser.uid).then(() =>
                    showToast('Message unsent.')
                  );
                }}
                className="rounded-xl bg-rose-600 hover:bg-rose-700 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                Unsend
              </button>
            </div>
          </div>
        </div>
      )}

      {/* REPORT MODAL */}
      {reportTarget && (
        <div
          onClick={() => setReportTarget(null)}
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/70 backdrop-blur-xs p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-6 shadow-2xl space-y-4"
          >
            <h3 className="font-display text-base font-bold text-[var(--ink)]">
              Report {reportTarget.label}
            </h3>
            <select
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              className="w-full rounded-xl border border-[var(--ink-faint)] bg-[var(--surface)] px-3 py-2 text-xs"
            >
              <option>Harassment or bullying</option>
              <option>Spam or scam</option>
              <option>Hate speech</option>
              <option>Inappropriate content</option>
              <option>Impersonation</option>
            </select>
            <textarea
              rows={3}
              value={reportDetails}
              onChange={(e) => setReportDetails(e.target.value)}
              placeholder="Optional context for reviewers..."
              className="w-full rounded-xl border border-[var(--ink-faint)] bg-[var(--surface)] p-3 text-xs resize-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReportTarget(null)}
                className="rounded-xl border border-[var(--ink-faint)] px-4 py-2 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submittingReport}
                onClick={() => void handleSubmitReport()}
                className="rounded-xl bg-amber-600 hover:bg-amber-700 px-4 py-2 text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
              >
                {submittingReport ? 'Submitting...' : 'Submit Report'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CHAT INFO & SETTINGS DRAWER */}
      {selectedConv && otherParticipant && (
        <DmChatInfoDrawer
          open={chatInfoOpen}
          onClose={() => setChatInfoOpen(false)}
          participant={otherParticipant}
          peerOnline={peerStatus.online}
          peerStatusText={peerStatus.text}
          isMuted={isMuted}
          isRestricted={isOtherRestricted}
          isBlocked={isOtherBlocked}
          canCall={Boolean(onStartCall && isOnline && !isOtherBlocked && !isIncomingRequest)}
          themeId={chatThemeId}
          customThemeColor={customThemeColor}
          wallpaperId={chatWallpaperId}
          onSelectWallpaper={(nextWp) => {
            const saved = saveChatWallpaperId(currentUser.uid, selectedConv.id, nextWp);
            setChatWallpaperId(saved);
            showToast('Updated chat wallpaper (this device).');
          }}
          disappearingMode={disappearingMode}
          perChatPrivacy={perChatPrivacy}
          onChangePerChatPrivacy={(next) => {
            const saved = savePerChatPrivacy(currentUser.uid, selectedConv.id, next);
            setPerChatPrivacy(saved);
            if (saved.hideTyping) {
              void setTypingStatus(selectedConv.id, currentUser.uid, false);
            }
            showToast('Updated privacy for this chat (device-local).');
          }}
          messages={combinedMessages}
          pinnedMessages={pinnedMessages}
          onSelectTheme={handleSelectTheme}
          onSelectDisappearing={handleSelectDisappearing}
          onJumpToMessage={scrollToMessageById}
          onUnpinMessage={(msgId) => {
            const target = pinnedMessages.find((m) => m.id === msgId);
            if (target) void handleTogglePin(target);
          }}
          onViewProfile={() => {
            if (otherParticipant.channelId) onOpenChannel(otherParticipant.channelId);
          }}
          isFollowing={
            otherParticipant.channelId
              ? Boolean(channels[otherParticipant.channelId]?.isFollowing)
              : false
          }
          onToggleFollow={
            onToggleFollow &&
            otherParticipant.channelId &&
            channels[otherParticipant.channelId]
              ? () => onToggleFollow(otherParticipant.channelId!)
              : undefined
          }
          onStartSearch={() => setInChatSearchOpen(true)}
          onToggleMute={() => {
            void toggleMuteConversation(selectedConv.id, currentUser.uid, !isMuted).then(() =>
              showToast(isMuted ? 'Notifications unmuted.' : 'Conversation muted.')
            );
          }}
          onOpenPrivacyControls={handleOpenPrivacyModal}
          onRequestRestrict={() =>
            setSafetyConfirm({
              action: isOtherRestricted ? 'unrestrict' : 'restrict',
              uid: otherParticipant.uid,
              name: otherParticipant.name,
            })
          }
          onRequestBlock={() =>
            setSafetyConfirm({
              action: isOtherBlocked ? 'unblock' : 'block',
              uid: otherParticipant.uid,
              name: otherParticipant.name,
            })
          }
          onRequestReport={() =>
            setReportTarget({
              id: otherParticipant.uid,
              type: 'user',
              label: otherParticipant.name,
            })
          }
          onRequestDeleteConversation={() =>
            setSafetyConfirm({
              action: 'delete_conversation',
              uid: otherParticipant.uid,
              name: otherParticipant.name,
              conversationId: selectedConv.id,
            })
          }
          onStartCall={
            onStartCall
              ? (mode) =>
                  onStartCall({
                    conversationId: selectedConv.id,
                    callee: otherParticipant,
                    mode,
                  })
              : undefined
          }
          onOpenImage={(url) => setLightboxMedia({ url, kind: 'image' })}
          onOpenVideo={(url) => setLightboxMedia({ url, kind: 'video' })}
          onPlayVideo={onPlayVideo}
          onPlayReel={onPlayReel}
        />
      )}

      {/* SAFETY CONFIRMATION DIALOG (Restrict / Block / Unblock / Unrestrict / Delete) */}
      {safetyConfirm && (
        <div
          onClick={() => setSafetyConfirm(null)}
          className="fixed inset-0 z-[85] flex items-center justify-center bg-black/70 backdrop-blur-xs p-4"
        >
          <div
            role="alertdialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-6 shadow-2xl space-y-4"
          >
            <h3 className="font-display text-base font-bold text-[var(--ink)]">
              {safetyConfirm.action === 'restrict'
                ? `Restrict ${safetyConfirm.name}?`
                : safetyConfirm.action === 'unrestrict'
                ? `Unrestrict ${safetyConfirm.name}?`
                : safetyConfirm.action === 'block'
                ? `Block ${safetyConfirm.name}?`
                : safetyConfirm.action === 'delete_conversation'
                ? 'Delete conversation?'
                : `Unblock ${safetyConfirm.name}?`}
            </h3>
            <p className="text-xs text-[var(--ink-medium)] leading-relaxed">
              {safetyConfirm.action === 'restrict'
                ? 'This chat moves out of your Primary inbox into Requests and silences unread counts privately across your devices. They are not notified, and no messages are deleted.'
                : safetyConfirm.action === 'unrestrict'
                ? 'This chat will return to your Primary inbox with normal unread indicators.'
                : safetyConfirm.action === 'block'
                ? 'They will no longer be able to send you messages or start audio/video calls with you. You can unblock them anytime.'
                : safetyConfirm.action === 'delete_conversation'
                ? `Removes this conversation with ${safetyConfirm.name} from your inbox only. Their copy is not deleted, and a new message will reopen the thread.`
                : 'They will be able to message and call you again.'}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSafetyConfirm(null)}
                className="rounded-xl border border-[var(--ink-faint)] px-4 py-2 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmSafetyAction()}
                className={`rounded-xl px-4 py-2 text-xs font-semibold text-white cursor-pointer ${
                  safetyConfirm.action === 'block' || safetyConfirm.action === 'delete_conversation'
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : safetyConfirm.action === 'restrict'
                    ? 'bg-amber-600 hover:bg-amber-700'
                    : 'bg-gradient-to-r from-[#155EEF] to-[#713BFF] hover:brightness-110'
                }`}
              >
                {safetyConfirm.action === 'restrict'
                  ? 'Restrict'
                  : safetyConfirm.action === 'unrestrict'
                  ? 'Unrestrict'
                  : safetyConfirm.action === 'block'
                  ? 'Block'
                  : safetyConfirm.action === 'delete_conversation'
                  ? 'Delete'
                  : 'Unblock'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MEDIA LIGHTBOX (Smart Zoom: pinch, double-tap, pan & reset) */}
      {lightboxMedia && (
        <div
          onClick={() => setLightboxMedia(null)}
          className="fixed inset-0 z-[90] flex items-center justify-center bg-black/95 p-3 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))]"
        >
          <button
            type="button"
            onClick={() => setLightboxMedia(null)}
            aria-label="Close media preview"
            className="absolute right-4 top-[max(1rem,env(safe-area-inset-top))] z-[96] flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
          {lightboxMedia.kind === 'video' ? (
            <video
              src={lightboxMedia.url}
              controls
              autoPlay
              playsInline
              onClick={(e) => e.stopPropagation()}
              className="max-h-[88dvh] max-w-[94vw] rounded-xl bg-black"
            />
          ) : (
            <SmartZoomImage
              src={lightboxMedia.url}
              alt="Full preview"
              className="max-h-[88dvh] max-w-[94vw]"
            />
          )}
        </div>
      )}

      {/* FORWARD MESSAGE MODAL */}
      {forwardingMsg && (
        <div
          onClick={() => setForwardingMsg(null)}
          className="fixed inset-0 z-[84] flex items-end sm:items-center justify-center bg-black/60 p-0 sm:p-4"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Forward message"
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md max-h-[82dvh] rounded-t-3xl sm:rounded-2xl bg-[var(--surface-elevated)] border-t sm:border border-[var(--border-subtle)] flex flex-col overflow-hidden pb-[max(0.75rem,env(safe-area-inset-bottom))]"
          >
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-[var(--border-subtle)]">
              <h3 className="font-display text-[15px] font-bold text-[var(--ink)]">Forward message</h3>
              <button
                type="button"
                onClick={() => setForwardingMsg(null)}
                aria-label="Close forward modal"
                className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--ink-medium)] hover:bg-[var(--card-hover)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="px-4 py-2.5 border-b border-[var(--border-subtle)]">
              <input
                type="text"
                autoFocus
                value={forwardSearch}
                onChange={(e) => setForwardSearch(e.target.value)}
                placeholder="Search conversations..."
                className="w-full h-9 rounded-xl bg-[var(--surface)] px-3 text-xs text-[var(--ink)] placeholder:text-[var(--ink-medium)] focus:outline-none focus:ring-1 focus:ring-[#155EEF]/50"
              />
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-[var(--border-subtle)]/50">
              {conversations
                .filter((c) => {
                  if (c.hiddenFor?.includes(currentUser.uid)) return false;
                  const other = resolveLiveParticipantProfile(c, currentUser.uid, channels);
                  if (!other || blockedUserIds.has(other.uid)) return false;
                  const q = forwardSearch.trim().toLowerCase();
                  return !q || other.name.toLowerCase().includes(q) || other.handle.toLowerCase().includes(q);
                })
                .map((c) => {
                  const other = resolveLiveParticipantProfile(c, currentUser.uid, channels)!;
                  const sending = forwardingToConvId === c.id;
                  return (
                    <div key={c.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                      <div className="flex items-center gap-3 min-w-0">
                        <img
                          src={resolveSafeAvatarUrl(other.avatar, DEFAULT_AVATAR_URL)}
                          alt={other.name}
                          referrerPolicy="no-referrer"
                          onError={(e) => {
                            if (e.currentTarget.src !== DEFAULT_AVATAR_URL) {
                              e.currentTarget.src = DEFAULT_AVATAR_URL;
                            }
                          }}
                          className="h-10 w-10 rounded-full object-cover bg-[var(--thumb-bg)]"
                        />
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-[var(--ink)] truncate">{other.name}</div>
                          {other.handle && (
                            <div className="text-xs text-[var(--ink-medium)] truncate">{other.handle}</div>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={Boolean(forwardingToConvId)}
                        onClick={() => void handleForwardToConversation(c)}
                        className="rounded-full bg-[#155EEF] hover:bg-[#1049C6] px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer shrink-0"
                      >
                        {sending ? 'Sending...' : 'Send'}
                      </button>
                    </div>
                  );
                })}
            </div>
          </div>
        </div>
      )}

      {/* INBOX FILTER BOTTOM SHEET */}
      {filterSheetOpen && (
        <div
          onClick={() => setFilterSheetOpen(false)}
          className="fixed inset-0 z-[82] flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Filter messages"
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-2xl bg-[var(--surface-elevated)] border-t sm:border border-[var(--border-subtle)] pb-[max(1rem,env(safe-area-inset-bottom))] overflow-hidden"
          >
            <div className="mx-auto mt-2.5 h-1 w-10 rounded-full bg-[var(--ink-faint)] sm:hidden" />
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-[var(--border-subtle)]">
              <h3 className="font-display text-[15px] font-bold text-[var(--ink)]">Filter inbox</h3>
              {inboxFilter !== 'all' && (
                <button
                  type="button"
                  onClick={() => {
                    setInboxFilter('all');
                    setFilterSheetOpen(false);
                  }}
                  className="text-xs font-semibold text-[#155EEF] dark:text-[#00CFE8] cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>
            <div className="divide-y divide-[var(--border-subtle)]/60">
              {(
                [
                  {
                    id: 'all',
                    title: 'All chats',
                    desc: 'Show every conversation in this tab',
                    count: activeTabCount,
                  },
                  {
                    id: 'unread',
                    title: 'Unread',
                    desc: 'Conversations with unread messages',
                    count: activeTabUnreadCount,
                  },
                  {
                    id: 'unanswered',
                    title: 'Needs reply',
                    desc: 'Last message is waiting for your response',
                    count: activeTabUnansweredCount,
                  },
                ] as const
              ).map((opt) => {
                const selected = inboxFilter === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setInboxFilter(opt.id);
                      if (inboxTab === 'requests') setInboxTab('primary');
                      setFilterSheetOpen(false);
                    }}
                    className="w-full flex items-center justify-between gap-3 px-5 py-3.5 text-left hover:bg-[var(--card-hover)]/60 transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-[14px] font-semibold text-[var(--ink)] flex items-center gap-2">
                        <span>{opt.title}</span>
                        {opt.count > 0 && (
                          <span className="text-xs font-medium text-[var(--ink-medium)]">
                            {opt.count}
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-[var(--ink-medium)] mt-0.5">{opt.desc}</div>
                    </div>
                    <span
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                        selected
                          ? 'border-[#155EEF] bg-[#155EEF] text-white'
                          : 'border-[var(--ink-faint)]'
                      }`}
                    >
                      {selected && <Check className="h-3 w-3" />}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* PERSONAL DEVICE-LOCAL NOTE MODAL */}
      {noteModalOpen && (
        <div
          onClick={() => setNoteModalOpen(false)}
          className="fixed inset-0 z-[82] flex items-center justify-center bg-black/55 p-4"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Your status note"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-5 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-[15px] font-bold text-[var(--ink)]">Your note</h3>
              <button
                type="button"
                onClick={() => setNoteModalOpen(false)}
                aria-label="Close note dialog"
                className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--ink-medium)] hover:bg-[var(--card-hover)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-2">
              <input
                type="text"
                autoFocus
                maxLength={DM_LOCAL_NOTE_MAX_LENGTH}
                value={noteInput}
                onChange={(e) => setNoteInput(e.target.value.slice(0, DM_LOCAL_NOTE_MAX_LENGTH))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    const next = saveLocalDmNote(currentUser.uid, noteInput);
                    setLocalNote(next);
                    setNoteModalOpen(false);
                    void syncPrivateDmPreferences(currentUser.uid, { note: next }).then((status) => {
                      showToast(
                        next
                          ? status === 'synced'
                            ? 'Note saved and synced.'
                            : 'Note saved on this device.'
                          : 'Note cleared.'
                      );
                    });
                  }
                }}
                placeholder="Share a quick thought..."
                className="w-full rounded-xl bg-[var(--surface)] border border-[var(--border-subtle)] px-3.5 py-2.5 text-sm text-[var(--ink)] placeholder:text-[var(--ink-medium)] focus:border-[#155EEF] focus:outline-none"
              />
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {DM_NOTE_QUICK_CHIPS.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => setNoteInput(chip.slice(0, DM_LOCAL_NOTE_MAX_LENGTH))}
                    className="rounded-full bg-[var(--surface)] border border-[var(--border-subtle)] px-2.5 py-1 text-[11px] font-medium text-[var(--ink)] hover:bg-[var(--card-hover)] cursor-pointer"
                  >
                    {chip}
                  </button>
                ))}
              </div>
              <div className="flex items-center justify-between text-[11px] text-[var(--ink-medium)]">
                <span>Clears in 24h · saved on this device until cloud sync rules deploy.</span>
                <span>
                  {noteInput.length}/{DM_LOCAL_NOTE_MAX_LENGTH}
                </span>
              </div>
            </div>
            <div className="flex items-center justify-between gap-2 pt-1">
              {localNote ? (
                <button
                  type="button"
                  onClick={() => {
                    const next = saveLocalDmNote(currentUser.uid, '');
                    setLocalNote(next);
                    setNoteModalOpen(false);
                    void syncPrivateDmPreferences(currentUser.uid, { note: null });
                    showToast('Note cleared.');
                  }}
                  className="text-xs font-semibold text-rose-500 hover:underline cursor-pointer"
                >
                  Clear note
                </button>
              ) : (
                <span />
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setNoteModalOpen(false)}
                  className="rounded-lg px-3 py-1.5 text-xs font-semibold text-[var(--ink-medium)] hover:bg-[var(--card-hover)] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const next = saveLocalDmNote(currentUser.uid, noteInput);
                    setLocalNote(next);
                    setNoteModalOpen(false);
                    void syncPrivateDmPreferences(currentUser.uid, { note: next }).then((status) => {
                      showToast(
                        next
                          ? status === 'synced'
                            ? 'Note saved and synced.'
                            : 'Note saved on this device.'
                          : 'Note cleared.'
                      );
                    });
                  }}
                  className="rounded-lg bg-[#155EEF] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#1049C6] cursor-pointer"
                >
                  Save
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
