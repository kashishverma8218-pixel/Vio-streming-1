import React, { useState } from 'react';
import {
  Ban,
  CheckCircle2,
  ChevronDown,
  Eye,
  Lock,
  MessageSquare,
  Phone,
  Shield,
  UserMinus,
  Users,
  X,
} from 'lucide-react';
import { DmMessageRequestSetting, DmPresenceSettings } from '../../types/messages';
import { DmCallPrivacySetting } from './dmUiHelpers';

export interface DmPrivacyUserSummary {
  uid: string;
  name: string;
  handle?: string;
}

interface DmPrivacyModalProps {
  open: boolean;
  draft: DmPresenceSettings | null;
  blockedCount: number;
  restrictedCount: number;
  blockedUsers?: DmPrivacyUserSummary[];
  restrictedUsers?: DmPrivacyUserSummary[];
  callPrivacy?: DmCallPrivacySetting;
  onChangeCallPrivacy?: (next: DmCallPrivacySetting) => void;
  onUnblockUser?: (uid: string) => void;
  onUnrestrictUser?: (uid: string) => void;
  saving: boolean;
  onChange: (next: DmPresenceSettings) => void;
  onClose: () => void;
  onSave: () => void;
}

interface SwitchRowProps {
  title: string;
  description: string;
  checked: boolean;
  disabled?: boolean;
  onToggle: (next: boolean) => void;
}

const SwitchRow: React.FC<SwitchRowProps> = ({
  title,
  description,
  checked,
  disabled = false,
  onToggle,
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    disabled={disabled}
    onClick={() => !disabled && onToggle(!checked)}
    className={`w-full min-h-[48px] flex items-center justify-between gap-4 py-3 text-left group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#155EEF]/50 rounded-lg ${
      disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
    }`}
  >
    <div className="min-w-0">
      <div className="text-sm font-semibold text-[var(--ink)]">{title}</div>
      <div className="text-xs text-[var(--ink-medium)] leading-snug mt-0.5">{description}</div>
    </div>
    <span
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
        checked ? 'bg-[#155EEF]' : 'bg-[var(--ink-faint)]'
      }`}
    >
      <span
        className={`inline-block h-[18px] w-[18px] transform rounded-full bg-white shadow-sm transition-transform ${
          checked ? 'translate-x-[23px]' : 'translate-x-[3px]'
        }`}
      />
    </span>
  </button>
);

const AUDIENCE_OPTIONS: readonly { value: DmMessageRequestSetting; label: string; hint: string }[] = [
  { value: 'everyone', label: 'Everyone', hint: 'Anyone on VIO' },
  { value: 'following', label: 'Followers', hint: 'Only people you follow' },
  { value: 'none', label: 'Nobody', hint: 'Block new requests' },
];

export const DmPrivacyModal: React.FC<DmPrivacyModalProps> = ({
  open,
  draft,
  blockedCount,
  restrictedCount,
  blockedUsers = [],
  restrictedUsers = [],
  callPrivacy = 'everyone',
  onChangeCallPrivacy,
  onUnblockUser,
  onUnrestrictUser,
  saving,
  onChange,
  onClose,
  onSave,
}) => {
  const [expandedList, setExpandedList] = useState<'none' | 'blocked' | 'restricted'>('none');
  if (!open || !draft) return null;

  const showOnline = draft.showOnlineStatus !== false && draft.showActivityStatus !== false;
  const showLastActive = draft.showLastActive !== false && draft.showActivityStatus !== false;
  const showTyping = draft.showTypingIndicators !== false;
  const allowUnknown = draft.allowUnknownRequests !== false;
  const groupInvites: DmMessageRequestSetting = draft.allowGroupInvites || 'everyone';

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-[2px] p-0 sm:p-4"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Advanced DM Privacy Settings"
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg max-h-[92dvh] rounded-t-3xl sm:rounded-3xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] shadow-2xl flex flex-col overflow-hidden pb-[env(safe-area-inset-bottom)]"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[var(--border-subtle)] shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#155EEF]/12 text-[#155EEF] dark:text-[#00CFE8]">
              <Shield className="h-4.5 w-4.5" />
            </span>
            <div className="min-w-0">
              <h3 className="font-display text-base font-extrabold text-[var(--ink)] truncate">
                Privacy &amp; Safety
              </h3>
              <p className="text-[11px] text-[var(--ink-medium)] truncate">
                Saved to your account across devices
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close privacy settings"
            className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--ink-medium)] hover:bg-[var(--card-hover)] hover:text-[var(--ink)] cursor-pointer"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-6">
          {/* A. Message Privacy */}
          <section className="space-y-3">
            <div className="flex items-center gap-2">
              <MessageSquare className="h-4 w-4 text-[#155EEF] dark:text-[#00CFE8]" />
              <h4 className="text-xs font-bold text-[var(--ink-medium)]">
                Message privacy
              </h4>
            </div>

            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface)] p-4 space-y-4">
              <div className="space-y-2">
                <div className="text-sm font-semibold text-[var(--ink)]">Who can message me</div>
                <div className="grid grid-cols-3 gap-1.5">
                  {AUDIENCE_OPTIONS.map((opt) => {
                    const active = draft.allowMessageRequests === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() =>
                          onChange({ ...draft, allowMessageRequests: opt.value })
                        }
                        className={`min-h-[40px] rounded-xl border px-2 py-2 text-center transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#155EEF]/50 ${
                          active
                            ? 'border-[#155EEF] bg-[#155EEF]/12 text-[#155EEF] dark:text-[#00CFE8] font-bold'
                            : 'border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--ink-medium)] hover:text-[var(--ink)] font-medium'
                        }`}
                      >
                        <div className="text-xs">{opt.label}</div>
                      </button>
                    );
                  })}
                </div>
                <p className="text-[11px] text-[var(--ink-medium)]">
                  {draft.allowMessageRequests === 'everyone'
                    ? 'Anyone on VIO can start a new chat. People you do not follow land in Requests.'
                    : draft.allowMessageRequests === 'following'
                    ? 'Only creators and accounts you follow can start a new chat with you.'
                    : 'Blocks all new incoming message requests. Existing chats still work.'}
                </p>
              </div>

              <div className="border-t border-[var(--border-subtle)] pt-1">
                <SwitchRow
                  title="Allow requests from unknown users"
                  description={
                    draft.allowMessageRequests === 'none'
                      ? 'Unavailable while "Who can message me" is set to Nobody.'
                      : 'Let people outside your follows send a message request for you to review.'
                  }
                  disabled={draft.allowMessageRequests === 'none'}
                  checked={allowUnknown && draft.allowMessageRequests !== 'none'}
                  onToggle={(next) => onChange({ ...draft, allowUnknownRequests: next })}
                />
              </div>

              <div className="border-t border-[var(--border-subtle)] pt-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-sm font-semibold text-[var(--ink)]">
                    <Users className="h-3.5 w-3.5 text-[var(--ink-medium)]" />
                    Who can add me to group chats
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {AUDIENCE_OPTIONS.map((opt) => {
                    const active = groupInvites === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => onChange({ ...draft, allowGroupInvites: opt.value })}
                        className={`min-h-[40px] rounded-xl border px-2 py-2 text-center transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#713BFF]/50 ${
                          active
                            ? 'border-[#713BFF] bg-[#713BFF]/12 text-[#713BFF] dark:text-[#00CFE8] font-bold'
                            : 'border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--ink-medium)] hover:text-[var(--ink)] font-medium'
                        }`}
                      >
                        <div className="text-xs">{opt.label}</div>
                      </button>
                    );
                  })}
                </div>
                <p className="text-[11px] text-[var(--ink-medium)]">
                  Saved to your account now. Group chats are coming soon and will honor this preference.
                </p>
              </div>
              {onChangeCallPrivacy && (
                <div className="border-t border-[var(--border-subtle)] pt-3 space-y-2">
                  <span className="flex items-center gap-1.5 text-sm font-semibold text-[var(--ink)]">
                    <Phone className="h-3.5 w-3.5 text-[var(--ink-medium)]" />
                    Who can call me
                  </span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {AUDIENCE_OPTIONS.map((opt) => {
                      const active = callPrivacy === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => onChangeCallPrivacy(opt.value)}
                          className={`min-h-[40px] rounded-xl border px-2 py-2 text-center transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00CFE8]/50 ${
                            active
                              ? 'border-[#00CFE8] bg-[#00CFE8]/12 text-[#155EEF] dark:text-[#00CFE8] font-bold'
                              : 'border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--ink-medium)] hover:text-[var(--ink)] font-medium'
                          }`}
                        >
                          <div className="text-xs">{opt.label}</div>
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-[11px] text-[var(--ink-medium)]">
                    {callPrivacy === 'none'
                      ? 'Incoming voice and video calls are silenced on this device.'
                      : callPrivacy === 'following'
                      ? 'Checks your real Follow list on this device before ringing. Full server-side call blocking requires a future Firestore rules update.'
                      : 'Anyone allowed to message you can call you.'}
                  </p>
                </div>
              )}
            </div>
          </section>

          {/* B. Online Privacy */}
          <section className="space-y-3">
            <div className="flex items-center gap-2">
              <Eye className="h-4 w-4 text-[#713BFF] dark:text-[#00CFE8]" />
              <h4 className="text-xs font-bold text-[var(--ink-medium)]">
                Online privacy
              </h4>
            </div>

            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface)] px-4 divide-y divide-[var(--border-subtle)]">
              <SwitchRow
                title="Show online status"
                description="Let others see a green dot when you are active right now."
                checked={showOnline}
                onToggle={(next) =>
                  onChange({
                    ...draft,
                    showOnlineStatus: next,
                    showActivityStatus: next || showLastActive,
                  })
                }
              />
              <SwitchRow
                title="Show last active status"
                description="Share when you were last seen after going offline."
                checked={showLastActive}
                onToggle={(next) =>
                  onChange({
                    ...draft,
                    showLastActive: next,
                    showActivityStatus: showOnline || next,
                  })
                }
              />
              <SwitchRow
                title="Typing indicators"
                description="Show &ldquo;Typing...&rdquo; when composing a reply in a conversation."
                checked={showTyping}
                onToggle={(next) =>
                  onChange({ ...draft, showTypingIndicators: next })
                }
              />
              <SwitchRow
                title="Read receipts (Seen)"
                description="Let others see when you have opened and read their messages."
                checked={draft.showReadReceipts}
                onToggle={(next) =>
                  onChange({ ...draft, showReadReceipts: next })
                }
              />
              <SwitchRow
                title="Message notifications"
                description="Show live in-app banners when new direct messages arrive."
                checked={draft.dmNotificationsEnabled}
                onToggle={(next) =>
                  onChange({ ...draft, dmNotificationsEnabled: next })
                }
              />
            </div>
          </section>

          {/* C. Safety summary & Data Protection */}
          <section className="space-y-3">
            <div className="flex items-center gap-2">
              <Lock className="h-4 w-4 text-[#155EEF] dark:text-[#00CFE8]" />
              <h4 className="text-xs font-bold text-[var(--ink-medium)]">
                Security &amp; data protection
              </h4>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() =>
                  setExpandedList((prev) => (prev === 'blocked' ? 'none' : 'blocked'))
                }
                className={`rounded-2xl border px-3.5 py-3 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
                  expandedList === 'blocked'
                    ? 'border-rose-500/40 bg-rose-500/8'
                    : 'border-[var(--border-subtle)] bg-[var(--surface)] hover:bg-[var(--card-hover)]/60'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-rose-500/12 text-rose-500">
                    <Ban className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-sm font-extrabold tabular-nums text-[var(--ink)]">{blockedCount}</div>
                    <div className="text-[11px] text-[var(--ink-medium)] truncate">Blocked users</div>
                  </div>
                </div>
                <ChevronDown
                  className={`h-3.5 w-3.5 shrink-0 text-[var(--ink-medium)] transition-transform ${
                    expandedList === 'blocked' ? 'rotate-180' : ''
                  }`}
                />
              </button>
              <button
                type="button"
                onClick={() =>
                  setExpandedList((prev) => (prev === 'restricted' ? 'none' : 'restricted'))
                }
                className={`rounded-2xl border px-3.5 py-3 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
                  expandedList === 'restricted'
                    ? 'border-amber-500/40 bg-amber-500/8'
                    : 'border-[var(--border-subtle)] bg-[var(--surface)] hover:bg-[var(--card-hover)]/60'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-amber-500/12 text-amber-500">
                    <UserMinus className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-sm font-extrabold tabular-nums text-[var(--ink)]">{restrictedCount}</div>
                    <div className="text-[11px] text-[var(--ink-medium)] truncate">Restricted</div>
                  </div>
                </div>
                <ChevronDown
                  className={`h-3.5 w-3.5 shrink-0 text-[var(--ink-medium)] transition-transform ${
                    expandedList === 'restricted' ? 'rotate-180' : ''
                  }`}
                />
              </button>
            </div>

            {expandedList === 'blocked' && (
              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface)] p-3 space-y-2">
                <div className="text-[11px] font-bold text-[var(--ink-medium)]">Blocked accounts</div>
                {blockedUsers.length === 0 ? (
                  <p className="text-xs text-[var(--ink-medium)] py-1">No blocked users.</p>
                ) : (
                  <div className="divide-y divide-[var(--border-subtle)]/70">
                    {blockedUsers.map((u) => (
                      <div key={u.uid} className="flex items-center justify-between gap-2 py-2">
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[var(--ink)] truncate">{u.name}</div>
                          {u.handle && (
                            <div className="text-[10px] text-[var(--ink-medium)] truncate">{u.handle}</div>
                          )}
                        </div>
                        {onUnblockUser && (
                          <button
                            type="button"
                            onClick={() => onUnblockUser(u.uid)}
                            className="rounded-lg border border-rose-500/30 px-2.5 py-1 text-[11px] font-semibold text-rose-500 hover:bg-rose-500/10 cursor-pointer shrink-0"
                          >
                            Unblock
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {expandedList === 'restricted' && (
              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface)] p-3 space-y-2">
                <div className="text-[11px] font-bold text-[var(--ink-medium)]">Restricted accounts (private)</div>
                {restrictedUsers.length === 0 ? (
                  <p className="text-xs text-[var(--ink-medium)] py-1">No restricted users.</p>
                ) : (
                  <div className="divide-y divide-[var(--border-subtle)]/70">
                    {restrictedUsers.map((u) => (
                      <div key={u.uid} className="flex items-center justify-between gap-2 py-2">
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[var(--ink)] truncate">{u.name}</div>
                          {u.handle && (
                            <div className="text-[10px] text-[var(--ink-medium)] truncate">{u.handle}</div>
                          )}
                        </div>
                        {onUnrestrictUser && (
                          <button
                            type="button"
                            onClick={() => onUnrestrictUser(u.uid)}
                            className="rounded-lg border border-amber-500/30 px-2.5 py-1 text-[11px] font-semibold text-amber-600 dark:text-amber-400 hover:bg-amber-500/10 cursor-pointer shrink-0"
                          >
                            Unrestrict
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="rounded-2xl border border-[#155EEF]/20 bg-[#155EEF]/6 dark:bg-[#155EEF]/10 p-3.5 space-y-2 text-xs text-[var(--ink-medium)] leading-relaxed">
              <div className="flex items-start gap-2 text-[var(--ink)] font-semibold">
                <CheckCircle2 className="h-4 w-4 text-[#155EEF] dark:text-[#00CFE8] shrink-0 mt-0.5" />
                <span>Participant-only backend access</span>
              </div>
              <p>
                Private conversations, messages, and media paths are restricted to authenticated
                participants by Firestore and Storage security rules. Block lists are enforced on
                the backend, and your restricted list is stored in an owner-only private document.
              </p>
              <p className="text-[11px] text-[var(--ink-medium)]">
                Messages travel over HTTPS/TLS but are <strong>not end-to-end encrypted</strong>.
                Do not share passwords or sensitive financial credentials in chat.
              </p>
            </div>
          </section>
        </div>

        {/* Sticky footer */}
        <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-[var(--border-subtle)] bg-[var(--surface-elevated)] shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] rounded-full border border-[var(--border-subtle)] bg-[var(--surface)] hover:bg-[var(--card-hover)] px-4 py-2 text-xs font-semibold text-[var(--ink)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#155EEF]/50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={onSave}
            className="min-h-[40px] rounded-full bg-[#155EEF] hover:bg-[#1049C6] px-5 py-2 text-xs font-bold text-white shadow-sm cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#155EEF]/50"
          >
            {saving ? 'Saving...' : 'Save Settings'}
          </button>
        </div>
      </div>
    </div>
  );
};
