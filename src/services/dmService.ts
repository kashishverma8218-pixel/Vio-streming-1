import {
  collection,
  deleteField,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  startAfter,
  updateDoc,
  deleteDoc,
  Timestamp,
  where,
  writeBatch,
  Unsubscribe,
  arrayUnion,
  arrayRemove,
} from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytesResumable, UploadTask } from 'firebase/storage';
import { auth, db, storage } from '../firebase';
import {
  DmBlockRecord,
  DmConversation,
  DmDirectoryUser,
  DmMessage,
  DmMessageType,
  DmParticipantProfile,
  DmPresenceSettings,
  DmReplyPreview,
  DmSharedContent,
} from '../types/messages';
import {
  canUserSendMessageRequest,
  classifyDmStorageError,
  classifyDmStorageErrorDetail,
  defaultDmRateLimiter,
  DmStorageUploadError,
  formatMessagePreview,
  getDirectConversationId,
  getDmBlockDocId,
  isSafeMediaUrl,
  sanitizeDmText,
  validateDmAudioFile,
  validateDmDocumentFile,
  validateDmFileContentSignature,
  validateDmMediaFile,
} from './dmHelpers';
import { Channel } from '../types/video';
import { handleFirestoreError, OperationType } from './firebaseDatabaseService';

export {
  canUserSendMessageRequest,
  classifyDmStorageError,
  classifyDmStorageErrorDetail,
  DmStorageUploadError,
  computeTotalUnreadDmCount,
  createDefaultPresence,
  defaultDmRateLimiter,
  deriveMessageDeliveryState,
  DmRateLimiter,
  extractSafeLinksFromText,
  formatExpiryCountdown,
  formatFileSize,
  formatFriendlyDmError,
  formatMessagePreview,
  formatPresenceLabel,
  formatRelativeMessageTime,
  getDirectConversationId,
  getDmBlockDocId,
  getDocumentTypeLabel,
  getMessageExpiresAtMs,
  getParticipantOtherThan,
  groupMessageReactions,
  inspectFileMagicBytes,
  isMessageExpired,
  isOtherUserTyping,
  isSafeMediaUrl,
  isValidDmId,
  mergeConversationMessages,
  resolveLiveParticipantProfile,
  resolveSafeAvatarUrl,
  sanitizeDmText,
  validateDmAudioFile,
  validateDmDocumentFile,
  validateDmFileContentSignature,
  validateDmMediaFile,
} from './dmHelpers';

export const DM_COLLECTIONS = {
  CONVERSATIONS: 'conversations',
  MESSAGES: 'messages',
  PRESENCE: 'dmPresence',
  BLOCKS: 'dmBlocks',
  CHANNELS: 'channels',
  REPORTS: 'reports',
} as const;



/**
 * Fetches real public creator/user accounts from `channels` collection (never exposes private `users` PII/emails).
 */
export async function fetchMessageableUsers(currentUserId: string, searchText = ''): Promise<DmDirectoryUser[]> {
  try {
    const q = query(collection(db, DM_COLLECTIONS.CHANNELS), limit(80));
    const snap = await getDocs(q);
    const term = searchText.trim().toLowerCase();
    const seenUids = new Set<string>();
    const results: DmDirectoryUser[] = [];

    snap.forEach((docSnap) => {
      const data = docSnap.data() as Partial<Channel> & { ownerId?: string };
      const uid = (data.ownerId || '').trim();
      if (!uid || uid === currentUserId || seenUids.has(uid) || data.suspended) return;
      const item: DmDirectoryUser = {
        uid,
        channelId: docSnap.id,
        name: data.name || 'Creator',
        handle: data.handle || '',
        avatar: isSafeMediaUrl(data.avatar, false) ? String(data.avatar).trim() : '',
        verified: Boolean(data.verified),
      };
      if (
        term &&
        !item.name.toLowerCase().includes(term) &&
        !item.handle.toLowerCase().includes(term)
      ) {
        return;
      }
      seenUids.add(uid);
      results.push(item);
    });

    return results.sort((a, b) => a.name.localeCompare(b.name));
  } catch (error) {
    console.warn('Could not load messageable users:', error);
    return [];
  }
}

export function subscribeConversations(
  currentUserId: string,
  onData: (conversations: DmConversation[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, DM_COLLECTIONS.CONVERSATIONS),
    where('participantIds', 'array-contains', currentUserId),
    limit(60)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items: DmConversation[] = [];
      snapshot.forEach((docSnap) => {
        const data = docSnap.data() as DmConversation;
        items.push({ ...data, id: docSnap.id });
      });
      items.sort((a, b) => (b.lastMessageAt || b.updatedAt || 0) - (a.lastMessageAt || a.updatedAt || 0));
      onData(items);
    },
    (error) => {
      const code = String((error as { code?: unknown } | null)?.code || '').toLowerCase();
      onError?.(error);
      if (code.includes('permission-denied')) {
        try {
          handleFirestoreError(error, OperationType.LIST, DM_COLLECTIONS.CONVERSATIONS);
        } catch {
          // surfaced via onError callback without crashing React tree
        }
      } else {
        console.warn('DM conversations listener warning:', error?.message || error);
      }
    }
  );
}

export function subscribeMessages(
  conversationId: string,
  onData: (messages: DmMessage[]) => void,
  onError?: (err: Error) => void,
  maxMessages = 80
): Unsubscribe {
  const path = `${DM_COLLECTIONS.CONVERSATIONS}/${conversationId}/${DM_COLLECTIONS.MESSAGES}`;
  const q = query(
    collection(db, path),
    orderBy('createdAt', 'desc'),
    limit(maxMessages)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items: DmMessage[] = [];
      snapshot.forEach((docSnap) => {
        items.push({ ...(docSnap.data() as DmMessage), id: docSnap.id });
      });
      items.reverse(); // chronological order for chat UI
      onData(items);
    },
    (error) => {
      const code = String((error as { code?: unknown } | null)?.code || '').toLowerCase();
      onError?.(error);
      if (code.includes('permission-denied')) {
        try {
          handleFirestoreError(error, OperationType.LIST, path);
        } catch {
          // surfaced via onError
        }
      } else {
        console.warn('DM messages listener warning:', error?.message || error);
      }
    }
  );
}

/**
 * Loads a bounded page of older messages strictly before `beforeCreatedAt` (no extra realtime listener).
 */
export async function fetchOlderMessages(
  conversationId: string,
  beforeCreatedAt: number,
  pageSize = 50
): Promise<{ messages: DmMessage[]; hasMore: boolean }> {
  const path = `${DM_COLLECTIONS.CONVERSATIONS}/${conversationId}/${DM_COLLECTIONS.MESSAGES}`;
  const q = query(
    collection(db, path),
    orderBy('createdAt', 'desc'),
    startAfter(beforeCreatedAt),
    limit(pageSize + 1)
  );
  const snapshot = await getDocs(q);
  const docs: DmMessage[] = [];
  snapshot.forEach((docSnap) => {
    docs.push({ ...(docSnap.data() as DmMessage), id: docSnap.id });
  });
  const hasMore = docs.length > pageSize;
  const page = hasMore ? docs.slice(0, pageSize) : docs;
  page.reverse(); // chronological order
  return { messages: page, hasMore };
}

export function subscribeUserPresence(
  uid: string,
  onData: (presence: DmPresenceSettings | null) => void
): Unsubscribe {
  const refDoc = doc(db, DM_COLLECTIONS.PRESENCE, uid);
  return onSnapshot(
    refDoc,
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData(snap.data() as DmPresenceSettings);
    },
    () => {
      onData(null);
    }
  );
}

export async function fetchUserPresence(uid: string): Promise<DmPresenceSettings | null> {
  try {
    const snap = await getDoc(doc(db, DM_COLLECTIONS.PRESENCE, uid));
    return snap.exists() ? (snap.data() as DmPresenceSettings) : null;
  } catch {
    return null;
  }
}

export async function saveDmPresenceAndPrivacy(
  uid: string,
  patch: Partial<Omit<DmPresenceSettings, 'uid' | 'updatedAt'>>
): Promise<void> {
  if (!auth.currentUser?.uid || auth.currentUser.uid !== uid) {
    throw new Error('Please sign in to update messaging privacy settings.');
  }
  const refDoc = doc(db, DM_COLLECTIONS.PRESENCE, uid);
  try {
    await setDoc(
      refDoc,
      {
        uid,
        ...patch,
        updatedAt: Date.now(),
      },
      { merge: true }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${DM_COLLECTIONS.PRESENCE}/${uid}`);
  }
}

export function subscribeBlockedUsers(
  currentUserId: string,
  onData: (blockedIds: Set<string>, records: DmBlockRecord[]) => void
): Unsubscribe {
  const q = query(
    collection(db, DM_COLLECTIONS.BLOCKS),
    where('blockerId', '==', currentUserId),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      const ids = new Set<string>();
      const records: DmBlockRecord[] = [];
      snap.forEach((d) => {
        const data = d.data() as DmBlockRecord;
        if (data.blockedId) {
          ids.add(data.blockedId);
          records.push({ ...data, id: d.id });
        }
      });
      onData(ids, records);
    },
    () => {
      onData(new Set(), []);
    }
  );
}

export async function isBlockedByUser(blockerId: string, blockedId: string): Promise<boolean> {
  try {
    const snap = await getDoc(doc(db, DM_COLLECTIONS.BLOCKS, getDmBlockDocId(blockerId, blockedId)));
    return snap.exists();
  } catch {
    return false;
  }
}

export async function blockUserDm(blockerId: string, blockedId: string): Promise<void> {
  if (!auth.currentUser?.uid || auth.currentUser.uid !== blockerId) {
    throw new Error('Please sign in to block a user.');
  }
  const id = getDmBlockDocId(blockerId, blockedId);
  try {
    await setDoc(doc(db, DM_COLLECTIONS.BLOCKS, id), {
      id,
      blockerId,
      blockedId,
      createdAt: Date.now(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `${DM_COLLECTIONS.BLOCKS}/${id}`);
  }
}

export async function unblockUserDm(blockerId: string, blockedId: string): Promise<void> {
  if (!auth.currentUser?.uid || auth.currentUser.uid !== blockerId) {
    throw new Error('Please sign in to unblock a user.');
  }
  const id = getDmBlockDocId(blockerId, blockedId);
  try {
    await deleteDoc(doc(db, DM_COLLECTIONS.BLOCKS, id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${DM_COLLECTIONS.BLOCKS}/${id}`);
  }
}

export async function getOrCreateConversation(params: {
  sender: DmParticipantProfile;
  recipient: DmParticipantProfile;
  isRecipientFollowingSender?: boolean;
}): Promise<DmConversation> {
  const { sender, recipient, isRecipientFollowingSender = false } = params;
  if (!auth.currentUser?.uid || auth.currentUser.uid !== sender.uid) {
    throw new Error('Please sign in to start a conversation.');
  }

  const convId = getDirectConversationId(sender.uid, recipient.uid);
  const convRef = doc(db, DM_COLLECTIONS.CONVERSATIONS, convId);
  const existing = await getDoc(convRef);
  if (existing.exists()) {
    return { ...(existing.data() as DmConversation), id: existing.id };
  }

  // Respect recipient message privacy & unknown-request settings
  const recipientPrivacy = await fetchUserPresence(recipient.uid);
  const privacyCheck = canUserSendMessageRequest(
    recipientPrivacy,
    isRecipientFollowingSender,
    recipient.name
  );
  if (!privacyCheck.allowed) {
    throw new Error(privacyCheck.reason);
  }

  const safeSender: DmParticipantProfile = {
    ...sender,
    avatar: isSafeMediaUrl(sender.avatar, false) ? sender.avatar.trim() : '',
  };
  const safeRecipient: DmParticipantProfile = {
    ...recipient,
    avatar: isSafeMediaUrl(recipient.avatar, false) ? recipient.avatar.trim() : '',
  };
  const now = Date.now();
  const status = isRecipientFollowingSender ? 'active' : 'request';
  const conversation: DmConversation = {
    id: convId,
    participantIds: [safeSender.uid, safeRecipient.uid].sort(),
    participantProfiles: {
      [safeSender.uid]: safeSender,
      [safeRecipient.uid]: safeRecipient,
    },
    status,
    initiatorId: sender.uid,
    requestAcceptedBy: status === 'active' ? [sender.uid, recipient.uid] : [sender.uid],
    lastMessageText: '',
    lastMessageType: 'none',
    lastMessageAt: now,
    unreadCounts: {
      [sender.uid]: 0,
      [recipient.uid]: 0,
    },
    lastReadAt: {
      [sender.uid]: now,
      [recipient.uid]: 0,
    },
    lastDeliveredAt: {
      [sender.uid]: now,
      [recipient.uid]: 0,
    },
    typing: {},
    mutedBy: [],
    createdAt: now,
    updatedAt: now,
  };

  try {
    await setDoc(convRef, conversation);
    return conversation;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `${DM_COLLECTIONS.CONVERSATIONS}/${convId}`);
  }
}

export async function acceptMessageRequest(conversationId: string, uid: string): Promise<void> {
  if (!auth.currentUser?.uid || auth.currentUser.uid !== uid) return;
  try {
    await updateDoc(doc(db, DM_COLLECTIONS.CONVERSATIONS, conversationId), {
      status: 'active',
      requestAcceptedBy: arrayUnion(uid),
      updatedAt: Date.now(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${DM_COLLECTIONS.CONVERSATIONS}/${conversationId}`);
  }
}

export async function declineMessageRequest(conversationId: string): Promise<void> {
  if (!auth.currentUser?.uid) return;
  try {
    await deleteDoc(doc(db, DM_COLLECTIONS.CONVERSATIONS, conversationId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${DM_COLLECTIONS.CONVERSATIONS}/${conversationId}`);
  }
}

async function verifyFileHeaderSignature(file: File, declaredMimeType: string): Promise<void> {
  if (typeof file?.slice !== 'function') return;
  const headerSlice = file.slice(0, 160);
  if (typeof headerSlice.arrayBuffer !== 'function') return;
  const buffer = await headerSlice.arrayBuffer();
  const check = validateDmFileContentSignature(new Uint8Array(buffer), declaredMimeType);
  if (!check.ok) {
    throw new DmStorageUploadError({
      category: 'validation',
      retryable: false,
      message: check.error,
    });
  }
}

export async function uploadDmMedia(params: {
  conversationId: string;
  file: File;
  onProgress?: (pct: number) => void;
  onTaskCreated?: (task: UploadTask) => void;
}): Promise<{
  downloadUrl: string;
  storagePath: string;
  kind: 'image' | 'video';
  contentType: string;
}> {
  const user = auth.currentUser;
  if (!user?.uid) {
    throw new Error('Please sign in to upload media.');
  }
  const validation = validateDmMediaFile(params.file);
  if (!validation.ok) {
    throw new Error(validation.error);
  }
  await verifyFileHeaderSignature(params.file, validation.contentType);
  const cleanName = `${Date.now()}_${params.file.name.replace(/[^a-zA-Z0-9.-]/g, '_')}`.slice(0, 120);
  const storagePath = `dmMedia/${params.conversationId}/${user.uid}/${cleanName}`;
  const storageRef = ref(storage, storagePath);

  return new Promise((resolve, reject) => {
    const task = uploadBytesResumable(storageRef, params.file, {
      contentType: validation.contentType,
      customMetadata: {
        senderId: user.uid,
        conversationId: params.conversationId,
      },
    });
    params.onTaskCreated?.(task);
    task.on(
      'state_changed',
      (snap) => {
        const pct = snap.totalBytes > 0 ? Math.round((snap.bytesTransferred / snap.totalBytes) * 100) : 0;
        params.onProgress?.(pct);
      },
      (err) =>
        reject(
          new DmStorageUploadError(
            classifyDmStorageErrorDetail(err, 'media', {
              isOnline: typeof navigator === 'undefined' ? undefined : navigator.onLine,
            })
          )
        ),
      async () => {
        try {
          const downloadUrl = await getDownloadURL(task.snapshot.ref);
          resolve({
            downloadUrl,
            storagePath,
            kind: validation.kind,
            contentType: validation.contentType,
          });
        } catch (err) {
          reject(
            new DmStorageUploadError(
              classifyDmStorageErrorDetail(err, 'media', {
                isOnline: typeof navigator === 'undefined' ? undefined : navigator.onLine,
              })
            )
          );
        }
      }
    );
  });
}

export async function sendDmMessage(params: {
  conversation: DmConversation;
  senderId: string;
  type: DmMessageType;
  text: string;
  mediaUrl?: string;
  mediaStoragePath?: string;
  mediaMimeType?: string;
  mediaName?: string;
  mediaSize?: number;
  audioDurationSec?: number;
  sharedContent?: DmSharedContent;
  replyTo?: DmReplyPreview;
  forwarded?: boolean;
  expiresAtMs?: number;
  clientId?: string;
}): Promise<DmMessage> {
  if (!auth.currentUser?.uid || auth.currentUser.uid !== params.senderId) {
    throw new Error('Please sign in to send messages.');
  }

  const rateCheck = defaultDmRateLimiter.check();
  if (!rateCheck.allowed) {
    throw new Error(rateCheck.reason);
  }

  const recipientId = params.conversation.participantIds.find((id) => id !== params.senderId);
  if (!recipientId) {
    throw new Error('Invalid conversation recipient.');
  }

  const cleanText = sanitizeDmText(params.text);
  if (params.type === 'text' && !cleanText) {
    throw new Error('Message cannot be empty.');
  }
  const requiresMediaUrl =
    params.type === 'image' ||
    params.type === 'video' ||
    params.type === 'audio' ||
    params.type === 'document';
  if (requiresMediaUrl && !isSafeMediaUrl(params.mediaUrl, false)) {
    throw new Error('Media attachment could not be uploaded securely. Please retry when cloud storage is available.');
  }

  // Idempotent message ID based on clientId when supplied
  const now = Date.now();
  const safeClientId = params.clientId?.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  const messageId = safeClientId ? `msg_${safeClientId}` : `msg_${now}_${Math.random().toString(36).slice(2, 8)}`;

  // Deployed firestore.rules enforces `expiresAt is timestamp && > request.time && <= request.time + 8d`.
  // Use 7.5d margin to tolerate minor client clock skew ahead of server time.
  const maxRuleExpiryMs = now + 7.5 * 24 * 60 * 60 * 1000;
  const shouldAttachServerExpiry =
    typeof params.expiresAtMs === 'number' &&
    Number.isFinite(params.expiresAtMs) &&
    params.expiresAtMs > now + 60_000 &&
    params.expiresAtMs <= maxRuleExpiryMs;

  const safeMediaSize =
    typeof params.mediaSize === 'number' && Number.isFinite(params.mediaSize) && params.mediaSize > 0
      ? Math.floor(params.mediaSize)
      : undefined;
  const safeAudioDurationSec =
    params.type === 'audio' &&
    typeof params.audioDurationSec === 'number' &&
    Number.isFinite(params.audioDurationSec) &&
    params.audioDurationSec >= 0
      ? Math.max(0, Math.min(300, Math.round(params.audioDurationSec)))
      : undefined;

  const message: DmMessage = {
    id: messageId,
    conversationId: params.conversation.id,
    senderId: params.senderId,
    recipientId,
    type: params.type,
    text: cleanText,
    ...(params.mediaUrl ? { mediaUrl: params.mediaUrl } : {}),
    ...(params.mediaStoragePath ? { mediaStoragePath: params.mediaStoragePath } : {}),
    ...(params.mediaMimeType ? { mediaMimeType: params.mediaMimeType } : {}),
    ...(params.mediaName ? { mediaName: params.mediaName.slice(0, 140) } : {}),
    ...(safeMediaSize ? { mediaSize: safeMediaSize } : {}),
    ...(safeAudioDurationSec !== undefined ? { audioDurationSec: safeAudioDurationSec } : {}),
    ...(params.forwarded === true ? { forwarded: true } : {}),
    ...(params.sharedContent ? { sharedContent: params.sharedContent } : {}),
    ...(params.replyTo ? { replyTo: params.replyTo } : {}),
    ...(shouldAttachServerExpiry ? { expiresAt: Timestamp.fromMillis(params.expiresAtMs!) } : {}),
    reactions: {},
    deletedFor: [],
    unsent: false,
    ...(safeClientId ? { clientId: safeClientId } : {}),
    createdAt: now,
    updatedAt: now,
  };

  const convRef = doc(db, DM_COLLECTIONS.CONVERSATIONS, params.conversation.id);
  const msgRef = doc(db, DM_COLLECTIONS.CONVERSATIONS, params.conversation.id, DM_COLLECTIONS.MESSAGES, messageId);
  const preview = formatMessagePreview(params.type, cleanText || params.sharedContent?.title || '');

  try {
    const batch = writeBatch(db);
    batch.set(msgRef, message);
    batch.update(convRef, {
      lastMessageId: messageId,
      lastMessageText: preview,
      lastMessageType: params.type,
      lastMessageSenderId: params.senderId,
      lastMessageAt: now,
      [`unreadCounts.${recipientId}`]: increment(1),
      [`unreadCounts.${params.senderId}`]: 0,
      [`typing.${params.senderId}`]: 0,
      hiddenFor: arrayRemove(params.senderId, recipientId),
      updatedAt: now,
    });
    await batch.commit();
    return message;
  } catch (error) {
    const code = String((error as { code?: unknown } | null)?.code || '').toLowerCase();
    const errMsg = error instanceof Error ? error.message.toLowerCase() : '';
    const isPermDenied = code.includes('permission-denied') || errMsg.includes('insufficient permissions');

    if (isPermDenied) {
      // 1. If a retry/outbox flush re-sent a message whose write already landed, return success idempotently.
      if (safeClientId) {
        try {
          const existingMsg = await getDoc(msgRef);
          if (existingMsg.exists() && existingMsg.data()?.senderId === params.senderId) {
            return { ...(existingMsg.data() as DmMessage), id: existingMsg.id };
          }
        } catch {
          // continue to remaining diagnostics
        }
      }

      // 2. Check whether the conversation was deleted/declined or missing on the server.
      try {
        const convSnap = await getDoc(convRef);
        if (!convSnap.exists()) {
          throw new Error('This conversation is no longer available. Please start a new chat.');
        }
      } catch (convErr) {
        if (convErr instanceof Error && convErr.message.includes('no longer available')) {
          throw convErr;
        }
      }

      // 3. Check whether either participant has blocked the other.
      const [blockedByMe, blockedByOther] = await Promise.all([
        isBlockedByUser(params.senderId, recipientId),
        isBlockedByUser(recipientId, params.senderId),
      ]);
      if (blockedByMe || blockedByOther) {
        throw new Error('You cannot send messages in this conversation right now.');
      }
    }

    handleFirestoreError(error, OperationType.WRITE, `${DM_COLLECTIONS.CONVERSATIONS}/${params.conversation.id}/${DM_COLLECTIONS.MESSAGES}/${messageId}`);
  }
}

export async function markConversationDelivered(conversationId: string, uid: string): Promise<void> {
  if (!auth.currentUser?.uid || auth.currentUser.uid !== uid) return;
  try {
    await updateDoc(doc(db, DM_COLLECTIONS.CONVERSATIONS, conversationId), {
      [`lastDeliveredAt.${uid}`]: Date.now(),
    });
  } catch {
    // non-fatal best-effort receipt update
  }
}

export async function markConversationRead(
  conversationId: string,
  uid: string,
  shareReadReceipt = true
): Promise<void> {
  if (!auth.currentUser?.uid || auth.currentUser.uid !== uid) return;
  const now = Date.now();
  const payload: Record<string, unknown> = {
    [`unreadCounts.${uid}`]: 0,
    [`lastDeliveredAt.${uid}`]: now,
  };
  if (shareReadReceipt) {
    payload[`lastReadAt.${uid}`] = now;
  }
  try {
    await updateDoc(doc(db, DM_COLLECTIONS.CONVERSATIONS, conversationId), payload);
  } catch {
    // non-fatal
  }
}

export async function setTypingStatus(conversationId: string, uid: string, isTyping: boolean): Promise<void> {
  if (!auth.currentUser?.uid || auth.currentUser.uid !== uid) return;
  try {
    await updateDoc(doc(db, DM_COLLECTIONS.CONVERSATIONS, conversationId), {
      [`typing.${uid}`]: isTyping ? Date.now() : 0,
    });
  } catch {
    // typing is ephemeral best-effort
  }
}

export async function toggleMessageReaction(
  conversationId: string,
  messageId: string,
  uid: string,
  emoji: string,
  currentEmoji?: string
): Promise<void> {
  if (!auth.currentUser?.uid || auth.currentUser.uid !== uid) return;
  const msgRef = doc(db, DM_COLLECTIONS.CONVERSATIONS, conversationId, DM_COLLECTIONS.MESSAGES, messageId);
  try {
    if (currentEmoji === emoji) {
      await updateDoc(msgRef, {
        [`reactions.${uid}`]: deleteField(),
        updatedAt: Date.now(),
      });
    } else {
      await updateDoc(msgRef, {
        [`reactions.${uid}`]: emoji,
        updatedAt: Date.now(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${DM_COLLECTIONS.CONVERSATIONS}/${conversationId}/${DM_COLLECTIONS.MESSAGES}/${messageId}`);
  }
}

export async function deleteMessageForMe(conversationId: string, messageId: string, uid: string): Promise<void> {
  if (!auth.currentUser?.uid || auth.currentUser.uid !== uid) return;
  const msgRef = doc(db, DM_COLLECTIONS.CONVERSATIONS, conversationId, DM_COLLECTIONS.MESSAGES, messageId);
  try {
    await updateDoc(msgRef, {
      deletedFor: arrayUnion(uid),
      updatedAt: Date.now(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${DM_COLLECTIONS.CONVERSATIONS}/${conversationId}/${DM_COLLECTIONS.MESSAGES}/${messageId}`);
  }
}

export async function unsendDmMessage(conversation: DmConversation, message: DmMessage, uid: string): Promise<void> {
  if (!auth.currentUser?.uid || auth.currentUser.uid !== uid || message.senderId !== uid) {
    throw new Error('Only the sender can unsend this message.');
  }
  if (message.unsent) return;
  const msgRef = doc(db, DM_COLLECTIONS.CONVERSATIONS, conversation.id, DM_COLLECTIONS.MESSAGES, message.id);
  const now = Date.now();
  try {
    const batch = writeBatch(db);
    batch.update(msgRef, {
      unsent: true,
      text: '',
      mediaUrl: deleteField(),
      mediaStoragePath: deleteField(),
      mediaMimeType: deleteField(),
      mediaName: deleteField(),
      mediaSize: deleteField(),
      sharedContent: deleteField(),
      reactions: {},
      updatedAt: now,
    });
    if (conversation.lastMessageId === message.id) {
      batch.update(doc(db, DM_COLLECTIONS.CONVERSATIONS, conversation.id), {
        lastMessageText: 'Message unsent',
        lastMessageType: 'unsent',
        updatedAt: now,
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${DM_COLLECTIONS.CONVERSATIONS}/${conversation.id}/${DM_COLLECTIONS.MESSAGES}/${message.id}`);
  }
}

/**
 * Edits the text of a message sent by the authenticated user.
 * Note: requires the proposed Firestore rules update allowing sender text edits (`isEdited`, `editedAt`).
 */
export async function editDmMessage(
  conversation: DmConversation,
  message: DmMessage,
  uid: string,
  newText: string
): Promise<'synced' | 'rules_required'> {
  if (!auth.currentUser?.uid || auth.currentUser.uid !== uid || message.senderId !== uid) {
    throw new Error('Only the sender can edit this message.');
  }
  if (message.unsent || message.type !== 'text') {
    throw new Error('Only active text messages can be edited.');
  }
  const cleanText = sanitizeDmText(newText);
  if (!cleanText) {
    throw new Error('Edited message cannot be empty.');
  }
  const msgRef = doc(db, DM_COLLECTIONS.CONVERSATIONS, conversation.id, DM_COLLECTIONS.MESSAGES, message.id);
  const now = Date.now();
  try {
    const batch = writeBatch(db);
    batch.update(msgRef, {
      text: cleanText,
      isEdited: true,
      editedAt: now,
      updatedAt: now,
    });
    if (conversation.lastMessageId === message.id) {
      batch.update(doc(db, DM_COLLECTIONS.CONVERSATIONS, conversation.id), {
        lastMessageText: formatMessagePreview(message.type, cleanText),
        updatedAt: now,
      });
    }
    await batch.commit();
    return 'synced';
  } catch (error) {
    const code = String((error as { code?: unknown } | null)?.code || '').toLowerCase();
    const msg = error instanceof Error ? error.message.toLowerCase() : '';
    if (code.includes('permission-denied') || msg.includes('insufficient permissions')) {
      return 'rules_required';
    }
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `${DM_COLLECTIONS.CONVERSATIONS}/${conversation.id}/${DM_COLLECTIONS.MESSAGES}/${message.id}`
    );
    return 'rules_required';
  }
}

/**
 * Attempts to persist a pinned message flag to Firestore; returns `'local_only'`
 * gracefully if deployed rules do not yet allow pin fields.
 */
export async function togglePinDmMessage(
  conversationId: string,
  messageId: string,
  uid: string,
  pin: boolean
): Promise<'synced' | 'local_only'> {
  if (!auth.currentUser?.uid || auth.currentUser.uid !== uid) return 'local_only';
  const msgRef = doc(db, DM_COLLECTIONS.CONVERSATIONS, conversationId, DM_COLLECTIONS.MESSAGES, messageId);
  try {
    if (pin) {
      await updateDoc(msgRef, { pinnedAt: Date.now(), pinnedBy: uid, updatedAt: Date.now() });
    } else {
      await updateDoc(msgRef, { pinnedAt: deleteField(), pinnedBy: deleteField(), updatedAt: Date.now() });
    }
    return 'synced';
  } catch {
    return 'local_only';
  }
}

/**
 * Uploads a validated voice note (audio) to Firebase Storage (`dmMedia/{conversationId}/{uid}/`).
 * Storage rules already permit audio/(webm|mp4|mpeg|ogg|wav) <= 10 MB.
 */
export async function uploadDmAudioNote(params: {
  conversationId: string;
  file: File;
  onProgress?: (pct: number) => void;
}): Promise<{ downloadUrl: string; storagePath: string; contentType: string }> {
  const user = auth.currentUser;
  if (!user?.uid) throw new Error('Please sign in to upload voice notes.');
  const validation = validateDmAudioFile(params.file);
  if (!validation.ok) throw new Error(validation.error);
  await verifyFileHeaderSignature(params.file, validation.contentType);

  const cleanName = `${Date.now()}_voice_${params.file.name.replace(/[^a-zA-Z0-9.-]/g, '_')}`.slice(0, 120);
  const storagePath = `dmMedia/${params.conversationId}/${user.uid}/${cleanName}`;
  const storageRef = ref(storage, storagePath);

  return new Promise((resolve, reject) => {
    const task = uploadBytesResumable(storageRef, params.file, {
      contentType: validation.contentType,
      customMetadata: { senderId: user.uid, conversationId: params.conversationId, kind: 'audio' },
    });
    task.on(
      'state_changed',
      (snap) => {
        const pct = snap.totalBytes > 0 ? Math.round((snap.bytesTransferred / snap.totalBytes) * 100) : 0;
        params.onProgress?.(pct);
      },
      (err) =>
        reject(
          new DmStorageUploadError(
            classifyDmStorageErrorDetail(err, 'audio', {
              isOnline: typeof navigator === 'undefined' ? undefined : navigator.onLine,
            })
          )
        ),
      async () => {
        try {
          const downloadUrl = await getDownloadURL(task.snapshot.ref);
          resolve({ downloadUrl, storagePath, contentType: validation.contentType });
        } catch (err) {
          reject(
            new DmStorageUploadError(
              classifyDmStorageErrorDetail(err, 'audio', {
                isOnline: typeof navigator === 'undefined' ? undefined : navigator.onLine,
              })
            )
          );
        }
      }
    );
  });
}

/**
 * Uploads a validated document attachment (requires proposed storage.rules document MIME allowance).
 */
export async function uploadDmDocument(params: {
  conversationId: string;
  file: File;
  onProgress?: (pct: number) => void;
}): Promise<{ downloadUrl: string; storagePath: string; contentType: string }> {
  const user = auth.currentUser;
  if (!user?.uid) throw new Error('Please sign in to upload documents.');
  const validation = validateDmDocumentFile(params.file);
  if (!validation.ok) throw new Error(validation.error);
  await verifyFileHeaderSignature(params.file, validation.contentType);

  const cleanName = `${Date.now()}_doc_${params.file.name.replace(/[^a-zA-Z0-9.-]/g, '_')}`.slice(0, 120);
  const storagePath = `dmMedia/${params.conversationId}/${user.uid}/${cleanName}`;
  const storageRef = ref(storage, storagePath);

  return new Promise((resolve, reject) => {
    const task = uploadBytesResumable(storageRef, params.file, {
      contentType: validation.contentType,
      customMetadata: { senderId: user.uid, conversationId: params.conversationId, kind: 'document' },
    });
    task.on(
      'state_changed',
      (snap) => {
        const pct = snap.totalBytes > 0 ? Math.round((snap.bytesTransferred / snap.totalBytes) * 100) : 0;
        params.onProgress?.(pct);
      },
      (err) =>
        reject(
          new DmStorageUploadError(
            classifyDmStorageErrorDetail(err, 'document', {
              isOnline: typeof navigator === 'undefined' ? undefined : navigator.onLine,
            })
          )
        ),
      async () => {
        try {
          const downloadUrl = await getDownloadURL(task.snapshot.ref);
          resolve({ downloadUrl, storagePath, contentType: validation.contentType });
        } catch (err) {
          reject(
            new DmStorageUploadError(
              classifyDmStorageErrorDetail(err, 'document', {
                isOnline: typeof navigator === 'undefined' ? undefined : navigator.onLine,
              })
            )
          );
        }
      }
    );
  });
}

export async function toggleMuteConversation(
  conversationId: string,
  uid: string,
  mute: boolean
): Promise<void> {
  if (!auth.currentUser?.uid || auth.currentUser.uid !== uid) return;
  try {
    await updateDoc(doc(db, DM_COLLECTIONS.CONVERSATIONS, conversationId), {
      mutedBy: mute ? arrayUnion(uid) : arrayRemove(uid),
      updatedAt: Date.now(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${DM_COLLECTIONS.CONVERSATIONS}/${conversationId}`);
  }
}

/**
 * Hides a 1-to-1 conversation from the signed-in user's inbox without destroying the
 * other participant's copy. Any new message automatically restores the thread.
 */
export async function deleteConversationForMe(
  conversationId: string,
  uid: string
): Promise<void> {
  if (!auth.currentUser?.uid || auth.currentUser.uid !== uid) return;
  try {
    await updateDoc(doc(db, DM_COLLECTIONS.CONVERSATIONS, conversationId), {
      hiddenFor: arrayUnion(uid),
      [`unreadCounts.${uid}`]: 0,
      updatedAt: Date.now(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${DM_COLLECTIONS.CONVERSATIONS}/${conversationId}`);
  }
}

export function subscribeRestrictedUsers(
  uid: string,
  onData: (restrictedIds: Set<string>) => void
): Unsubscribe {
  const refDoc = doc(db, DM_COLLECTIONS.PRESENCE, uid, 'private', 'settings');
  return onSnapshot(
    refDoc,
    (snap) => {
      if (!snap.exists()) return;
      const data = snap.data() as { restrictedUserIds?: unknown };
      if (Array.isArray(data.restrictedUserIds)) {
        onData(
          new Set(
            data.restrictedUserIds.filter(
              (id): id is string => typeof id === 'string' && id.length > 0 && id !== uid
            )
          )
        );
      } else {
        onData(new Set());
      }
    },
    () => {
      // Keep cached/local state on transient read error
    }
  );
}

export async function syncRestrictedUsers(
  uid: string,
  restrictedIds: Set<string>
): Promise<void> {
  if (!auth.currentUser?.uid || auth.currentUser.uid !== uid) return;
  const bounded = Array.from(restrictedIds)
    .filter((id) => typeof id === 'string' && id.length > 0 && id !== uid)
    .slice(0, 200);
  const refDoc = doc(db, DM_COLLECTIONS.PRESENCE, uid, 'private', 'settings');
  try {
    await setDoc(
      refDoc,
      {
        uid,
        restrictedUserIds: bounded,
        updatedAt: Date.now(),
      },
      { merge: true }
    );
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `${DM_COLLECTIONS.PRESENCE}/${uid}/private/settings`
    );
  }
}

export interface PrivateDmPreferencesPayload {
  drafts?: Record<string, string>;
  themes?: Record<string, string>;
  note?: { text: string; updatedAt: number } | null;
  updatedAt?: number;
}

/**
 * Subscribes to owner-only synced DM preferences (drafts, themes, note).
 * Safe no-op fallback if deployed Firestore rules haven't added `private/preferences` yet.
 */
export function subscribePrivateDmPreferences(
  uid: string,
  onData: (prefs: PrivateDmPreferencesPayload) => void
): Unsubscribe {
  const refDoc = doc(db, DM_COLLECTIONS.PRESENCE, uid, 'private', 'preferences');
  return onSnapshot(
    refDoc,
    (snap) => {
      if (!snap.exists()) return;
      onData(snap.data() as PrivateDmPreferencesPayload);
    },
    () => {
      // Deployed rules do not yet allow `private/preferences`; keep local cache seamlessly
    }
  );
}

/**
 * Saves owner-only DM preferences (drafts, themes, note) to Firestore when rules allow.
 * Returns `'synced'` on cloud success or `'local_only'` if blocked by pending rules update.
 */
export async function syncPrivateDmPreferences(
  uid: string,
  patch: PrivateDmPreferencesPayload
): Promise<'synced' | 'local_only'> {
  if (!auth.currentUser?.uid || auth.currentUser.uid !== uid) return 'local_only';
  const refDoc = doc(db, DM_COLLECTIONS.PRESENCE, uid, 'private', 'preferences');
  try {
    await setDoc(
      refDoc,
      {
        uid,
        ...(patch.drafts ? { drafts: patch.drafts } : {}),
        ...(patch.themes ? { themes: patch.themes } : {}),
        ...(patch.note !== undefined ? { note: patch.note } : {}),
        updatedAt: Date.now(),
      },
      { merge: true }
    );
    return 'synced';
  } catch {
    return 'local_only';
  }
}

export async function reportDmTarget(params: {
  targetId: string;
  targetType: 'dm_message' | 'user';
  reason: string;
  details?: string;
}): Promise<void> {
  if (!auth.currentUser?.uid) {
    throw new Error('Please sign in to submit a report.');
  }
  const reportId = `report_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  try {
    await setDoc(doc(db, DM_COLLECTIONS.REPORTS, reportId), {
      id: reportId,
      userId: auth.currentUser.uid,
      targetId: params.targetId,
      targetType: params.targetType,
      reason: params.reason.slice(0, 120),
      details: (params.details || '').slice(0, 1000),
      status: 'pending',
      createdAt: Date.now(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `${DM_COLLECTIONS.REPORTS}/${reportId}`);
  }
}
