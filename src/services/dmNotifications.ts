/**
 * VIO Streaming — DM & Call Notification Privacy Payload Builder (Upgrade 6.0)
 *
 * Pure, framework-free helpers that shape push notification payloads while strictly
 * enforcing user privacy controls (`dmNotificationsEnabled`, muted threads, blocked
 * users, `hideMessagePreview`, and call privacy).
 *
 * IMPORTANT INFRASTRUCTURE STATUS:
 * - Background push delivery via Firebase Cloud Messaging (FCM) is NOT active in this
 *   project yet because FCM sender credentials, Cloud Functions triggers, Android
 *   `google-services.json` messaging service integration, and real-device testing
 *   have not been provisioned. Do NOT report background push as live in UI.
 */

import { DmPresenceSettings } from '../types/messages';
import { formatMessagePreview } from './dmHelpers';

export interface FcmRolloutStatus {
  payloadPrivacyReady: true;
  configured: false;
  backgroundDeliveryActive: false;
  blockers: readonly string[];
}

export const FCM_ROLLOUT_STATUS: FcmRolloutStatus = {
  payloadPrivacyReady: true,
  configured: false,
  backgroundDeliveryActive: false,
  blockers: [
    'Firebase Cloud Messaging (FCM) server trigger requires Cloud Functions / backend runtime (Blaze Plan).',
    'Android native FirebaseMessagingService, notification channels, and POST_NOTIFICATIONS runtime permission are not yet wired.',
    'Real physical Android device verification is required before claiming background DM or call push delivery.',
  ],
};

export interface DmNotificationPrivacyInput {
  recipientPresence: Pick<DmPresenceSettings, 'dmNotificationsEnabled'> | null;
  isConversationMuted: boolean;
  isSenderBlocked: boolean;
  hideMessagePreview: boolean;
  senderName: string;
  conversationId: string;
  messageType: 'text' | 'image' | 'video' | 'audio' | 'document' | 'video_share' | 'reel_share';
  messageText: string;
  isEncrypted?: boolean;
}

export interface DmPushNotificationPayload {
  title: string;
  body: string;
  data: {
    type: 'dm_message';
    conversationId: string;
    previewHidden: 'true' | 'false';
    deepLink: string;
  };
}

/**
 * Formats a privacy-safe DM notification payload, or returns `null` when the
 * notification must be suppressed (notifications off, thread muted, or sender blocked).
 */
export function buildDmNotificationPayload(
  input: DmNotificationPrivacyInput
): DmPushNotificationPayload | null {
  if (input.isSenderBlocked) return null;
  if (input.isConversationMuted) return null;
  if (input.recipientPresence?.dmNotificationsEnabled === false) return null;

  const safeSender = (input.senderName || 'VIO User').trim().slice(0, 60) || 'VIO User';
  const hideContent = Boolean(input.hideMessagePreview || input.isEncrypted);
  const body = hideContent
    ? 'New message'
    : formatMessagePreview(input.messageType, input.messageText || '') || 'New message';

  return {
    title: safeSender,
    body,
    data: {
      type: 'dm_message',
      conversationId: input.conversationId,
      previewHidden: hideContent ? 'true' : 'false',
      deepLink: `viostreaming://dm/${encodeURIComponent(input.conversationId)}`,
    },
  };
}

export interface CallNotificationPrivacyInput {
  callId: string;
  conversationId: string;
  callerName: string;
  mode: 'audio' | 'video';
  isCallerBlocked: boolean;
  isConversationCallMuted: boolean;
  recipientAllowsCalls: boolean;
}

export interface CallPushNotificationPayload {
  title: string;
  body: string;
  data: {
    type: 'incoming_call';
    callId: string;
    conversationId: string;
    mode: 'audio' | 'video';
    deepLink: string;
  };
}

/**
 * Formats a privacy-safe incoming call notification payload, or returns `null`
 * if blocked, muted, or disallowed by the recipient's call privacy policy.
 */
export function buildCallNotificationPayload(
  input: CallNotificationPrivacyInput
): CallPushNotificationPayload | null {
  if (input.isCallerBlocked) return null;
  if (input.isConversationCallMuted) return null;
  if (!input.recipientAllowsCalls) return null;

  const safeCaller = (input.callerName || 'VIO User').trim().slice(0, 60) || 'VIO User';
  return {
    title: safeCaller,
    body: input.mode === 'video' ? 'Incoming video call' : 'Incoming audio call',
    data: {
      type: 'incoming_call',
      callId: input.callId,
      conversationId: input.conversationId,
      mode: input.mode,
      deepLink: `viostreaming://call/${encodeURIComponent(input.callId)}`,
    },
  };
}
