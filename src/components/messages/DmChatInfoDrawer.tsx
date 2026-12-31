import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  Bell,
  BellOff,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Flag,
  Palette,
  Phone,
  Search,
  Shield,
  SlidersHorizontal,
  Trash2,
  User as UserIcon,
  UserMinus,
  Users,
  Video,
} from 'lucide-react';
import { CallMode } from '../../types/calls';
import { DmMessage, DmParticipantProfile } from '../../types/messages';
import { DEFAULT_AVATAR_URL } from '../../utils/defaultAssets';
import {
  DM_CHAT_THEMES,
  DisappearingMode,
  DmChatThemeId,
  getDmChatTheme,
} from './dmUiHelpers';
import { DmSharedMediaPanel } from './DmSharedMediaPanel';

interface DmChatInfoDrawerProps {
  open: boolean;
  onClose: () => void;
  participant: DmParticipantProfile;
  peerOnline: boolean;
  peerStatusText: string;
  isMuted: boolean;
  isRestricted: boolean;
  isBlocked: boolean;
  canCall: boolean;
  themeId: DmChatThemeId;
  disappearingMode: DisappearingMode;
  messages: DmMessage[];
  onSelectTheme: (themeId: DmChatThemeId) => void;
  onSelectDisappearing: (mode: DisappearingMode) => void;
  onViewProfile: () => void;
  onStartSearch: () => void;
  onToggleMute: () => void;
  onOpenPrivacyControls: () => void;
  onRequestRestrict: () => void;
  onRequestBlock: () => void;
  onRequestReport: () => void;
  onRequestDeleteConversation: () => void;
  onStartCall?: (mode: CallMode) => void;
  onOpenImage: (url: string) => void;
  onOpenVideo: (url: string) => void;
  onPlayVideo: (videoId: string) => void;
  onPlayReel: (reelId: string) => void;
}

export const DmChatInfoDrawer: React.FC<DmChatInfoDrawerProps> = ({
  open,
  onClose,
  participant,
  peerOnline,
  peerStatusText,
  isMuted,
  isRestricted,
  isBlocked,
  canCall,
  themeId,
  disappearingMode,
  messages,
  onSelectTheme,
  onSelectDisappearing,
  onViewProfile,
  onStartSearch,
  onToggleMute,
  onOpenPrivacyControls,
  onRequestRestrict,
  onRequestBlock,
  onRequestReport,
  onRequestDeleteConversation,
  onStartCall,
  onOpenImage,
  onOpenVideo,
  onPlayVideo,
  onPlayReel,
}) => {
  const [showThemes, setShowThemes] = useState(false);
  const [previewThemeId, setPreviewThemeId] = useState<DmChatThemeId>(themeId);
  const [showDisappearing, setShowDisappearing] = useState(false);
  const [pendingDisappearing, setPendingDisappearing] = useState<'24h' | '7d' | null>(null);
  const [showGroupNotice, setShowGroupNotice] = useState(false);

  useEffect(() => {
    setPreviewThemeId(themeId);
  }, [themeId, open]);

  if (!open) return null;

  const activeTheme = getDmChatTheme(themeId);
  const previewTheme = getDmChatTheme(previewThemeId);
  const hasThemeChange = previewThemeId !== themeId;

  const disappearingLabel =
    disappearingMode === '24h'
      ? '24 hours (device preview)'
      : disappearingMode === '7d'
      ? '7 days (device preview)'
      : 'Off';

  return (
    <div
      className="fixed inset-0 z-[72] flex justify-end bg-black/45"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Chat details for ${participant.name}`}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md h-full bg-[var(--bg)] border-l border-[var(--border-subtle)] flex flex-col shadow-xl pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]"
      >
        {/* Top bar */}
        <div className="flex items-center justify-between px-3 py-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg)] shrink-0">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close chat info"
            className="flex h-10 w-10 items-center justify-center rounded-full text-[var(--ink)] hover:bg-[var(--card-hover)] transition-colors cursor-pointer"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <span className="font-display text-[15px] font-bold text-[var(--ink)]">Details</span>
          <div className="w-10" />
        </div>

        {/* Scrollable body */}
        <div className="flex-1 overflow-y-auto">
          {/* Hero profile */}
          <div className="px-4 pt-6 pb-5 flex flex-col items-center text-center">
            <div className="relative">
              <img
                src={participant.avatar || DEFAULT_AVATAR_URL}
                alt={participant.name}
                referrerPolicy="no-referrer"
                className="h-20 w-20 rounded-full object-cover bg-[var(--thumb-bg)] ring-1 ring-[var(--border-subtle)]"
              />
              {peerOnline && !isBlocked && (
                <span className="absolute bottom-0.5 right-0.5 h-4 w-4 rounded-full bg-emerald-500 ring-2 ring-[var(--bg)]" />
              )}
            </div>

            <div className="mt-3 space-y-0.5">
              <div className="flex items-center justify-center gap-1.5">
                <h2 className="font-display text-lg font-bold text-[var(--ink)]">
                  {participant.name}
                </h2>
                {participant.verified && <CheckCircle2 className="h-4 w-4 text-[#155EEF] dark:text-[#00CFE8]" />}
              </div>
              {participant.handle && (
                <p className="text-[13px] text-[var(--ink-medium)]">{participant.handle}</p>
              )}
              {isBlocked ? (
                <p className="text-xs text-rose-500 font-medium pt-0.5">Blocked</p>
              ) : isRestricted ? (
                <p className="text-xs text-amber-600 dark:text-amber-400 font-medium pt-0.5">
                  Restricted (moved to Requests)
                </p>
              ) : peerStatusText ? (
                <p
                  className={`text-xs font-medium pt-0.5 ${
                    peerOnline
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-[var(--ink-medium)]'
                  }`}
                >
                  {peerStatusText}
                </p>
              ) : null}
            </div>

            {/* Quick Actions row */}
            <div className="grid grid-cols-4 gap-1 w-full max-w-xs mt-5">
              <button
                type="button"
                disabled={!participant.channelId}
                onClick={() => {
                  onClose();
                  onViewProfile();
                }}
                className="flex flex-col items-center gap-1.5 rounded-xl py-2 hover:bg-[var(--card-hover)] disabled:opacity-40 transition-colors cursor-pointer"
              >
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--surface)] text-[var(--ink)]">
                  <UserIcon className="h-[18px] w-[18px]" />
                </span>
                <span className="text-[11px] font-medium text-[var(--ink)]">Profile</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onStartSearch();
                }}
                className="flex flex-col items-center gap-1.5 rounded-xl py-2 hover:bg-[var(--card-hover)] transition-colors cursor-pointer"
              >
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--surface)] text-[var(--ink)]">
                  <Search className="h-[18px] w-[18px]" />
                </span>
                <span className="text-[11px] font-medium text-[var(--ink)]">Search</span>
              </button>

              <button
                type="button"
                onClick={onToggleMute}
                className="flex flex-col items-center gap-1.5 rounded-xl py-2 hover:bg-[var(--card-hover)] transition-colors cursor-pointer"
              >
                <span
                  className={`flex h-10 w-10 items-center justify-center rounded-full transition-colors ${
                    isMuted
                      ? 'bg-[#155EEF]/15 text-[#155EEF] dark:text-[#00CFE8]'
                      : 'bg-[var(--surface)] text-[var(--ink)]'
                  }`}
                >
                  {isMuted ? (
                    <BellOff className="h-[18px] w-[18px]" />
                  ) : (
                    <Bell className="h-[18px] w-[18px]" />
                  )}
                </span>
                <span className="text-[11px] font-medium text-[var(--ink)]">
                  {isMuted ? 'Muted' : 'Mute'}
                </span>
              </button>

              <button
                type="button"
                onClick={onOpenPrivacyControls}
                className="flex flex-col items-center gap-1.5 rounded-xl py-2 hover:bg-[var(--card-hover)] transition-colors cursor-pointer"
              >
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--surface)] text-[var(--ink)]">
                  <SlidersHorizontal className="h-[18px] w-[18px]" />
                </span>
                <span className="text-[11px] font-medium text-[var(--ink)]">Options</span>
              </button>
            </div>

            {/* Direct Call Buttons */}
            {canCall && onStartCall && (
              <div className="grid grid-cols-2 gap-2.5 w-full mt-4">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onStartCall('audio');
                  }}
                  className="flex h-11 items-center justify-center gap-2 rounded-xl bg-[var(--surface)] hover:bg-[var(--card-hover)] text-[13px] font-semibold text-[var(--ink)] transition-colors cursor-pointer"
                >
                  <Phone className="h-4 w-4 text-[var(--ink)]" />
                  Audio call
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onStartCall('video');
                  }}
                  className="flex h-11 items-center justify-center gap-2 rounded-xl bg-[#155EEF] hover:bg-[#1049C6] text-[13px] font-semibold text-white transition-colors cursor-pointer"
                >
                  <Video className="h-4 w-4" />
                  Video call
                </button>
              </div>
            )}
          </div>

          <div className="h-px bg-[var(--border-subtle)]" />

          {/* Settings list */}
          <div className="divide-y divide-[var(--border-subtle)]/70">
            {/* Theme with live bubble preview */}
            <div>
              <button
                type="button"
                onClick={() => {
                  const next = !showThemes;
                  setShowThemes(next);
                  if (next) setPreviewThemeId(themeId);
                }}
                className="w-full flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-[var(--card-hover)]/60 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <span
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white"
                    style={{ background: activeTheme.swatchStyle }}
                  >
                    <Palette className="h-4 w-4" />
                  </span>
                  <div className="text-left min-w-0">
                    <div className="text-[14px] font-semibold text-[var(--ink)]">Theme</div>
                    <div className="text-xs text-[var(--ink-medium)] truncate">
                      {activeTheme.name} · {activeTheme.description}
                    </div>
                  </div>
                </div>
                <ChevronRight
                  className={`h-4 w-4 text-[var(--ink-medium)] transition-transform ${
                    showThemes ? 'rotate-90' : ''
                  }`}
                />
              </button>

              {showThemes && (
                <div className="px-4 pb-4 pt-1 space-y-3.5">
                  {/* Live mini chat preview */}
                  <div
                    className={`rounded-2xl border border-[var(--border-subtle)] p-3.5 space-y-2 transition-colors ${previewTheme.threadBgClass}`}
                  >
                    <div className="text-[11px] font-medium text-[var(--ink-medium)] text-center mb-1">
                      Preview · {previewTheme.name}
                    </div>
                    <div className="flex justify-start">
                      <span
                        className={`max-w-[78%] rounded-[18px] rounded-bl-md px-3 py-1.5 text-[13px] ${previewTheme.incomingBubbleClass}`}
                      >
                        Hey! Check the new edit?
                      </span>
                    </div>
                    <div className="flex justify-end">
                      <span
                        className={`max-w-[78%] rounded-[18px] rounded-br-md px-3 py-1.5 text-[13px] ${previewTheme.gradientClass}`}
                      >
                        Yes, looks super crisp!
                      </span>
                    </div>
                  </div>

                  {/* Theme swatches */}
                  <div className="grid grid-cols-4 gap-2">
                    {DM_CHAT_THEMES.map((theme) => {
                      const selected = theme.id === previewThemeId;
                      return (
                        <button
                          key={theme.id}
                          type="button"
                          onClick={() => setPreviewThemeId(theme.id)}
                          className={`flex flex-col items-center gap-1.5 rounded-xl py-2 px-1 transition-colors cursor-pointer ${
                            selected
                              ? 'bg-[var(--surface)] ring-1 ring-[var(--ink)]/25'
                              : 'hover:bg-[var(--card-hover)]/60'
                          }`}
                        >
                          <span
                            className="relative flex h-9 w-9 items-center justify-center rounded-full"
                            style={{ background: theme.swatchStyle }}
                          >
                            {selected && <Check className="h-4 w-4 text-white drop-shadow-sm" />}
                          </span>
                          <span className="text-[11px] font-medium text-[var(--ink)] truncate max-w-full">
                            {theme.name}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Apply / Cancel */}
                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <span className="text-[11px] text-[var(--ink-medium)]">
                      Applies immediately · cloud sync activates after rules update.
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setPreviewThemeId(themeId);
                          setShowThemes(false);
                        }}
                        className="rounded-lg px-3 py-1.5 text-xs font-semibold text-[var(--ink-medium)] hover:bg-[var(--card-hover)] cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={!hasThemeChange}
                        onClick={() => {
                          onSelectTheme(previewThemeId);
                          setShowThemes(false);
                        }}
                        className="rounded-lg bg-[#155EEF] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1049C6] disabled:opacity-45 cursor-pointer"
                      >
                        Apply
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Disappearing Messages */}
            <div>
              <button
                type="button"
                onClick={() => setShowDisappearing((v) => !v)}
                className="w-full flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-[var(--card-hover)]/60 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--surface)] text-[var(--ink)]">
                    <Clock className="h-4 w-4" />
                  </span>
                  <div className="text-left min-w-0">
                    <div className="text-[14px] font-semibold text-[var(--ink)]">
                      Disappearing messages
                    </div>
                    <div className="text-xs text-[var(--ink-medium)]">{disappearingLabel}</div>
                  </div>
                </div>
                <ChevronRight
                  className={`h-4 w-4 text-[var(--ink-medium)] transition-transform ${
                    showDisappearing ? 'rotate-90' : ''
                  }`}
                />
              </button>
              {showDisappearing && (
                <div className="px-4 pb-4 pt-1 space-y-2.5">
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'off', label: 'Off' },
                        { id: '24h', label: '24 hours' },
                        { id: '7d', label: '7 days' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          if (opt.id === 'off') {
                            setPendingDisappearing(null);
                            onSelectDisappearing('off');
                          } else if (disappearingMode !== opt.id) {
                            setPendingDisappearing(opt.id);
                          }
                        }}
                        className={`rounded-xl py-2 text-xs font-semibold transition-colors cursor-pointer ${
                          disappearingMode === opt.id
                            ? 'bg-[#155EEF] text-white'
                            : pendingDisappearing === opt.id
                            ? 'bg-[#155EEF]/15 text-[#155EEF] dark:text-[#00CFE8] ring-1 ring-[#155EEF]/40'
                            : 'bg-[var(--surface)] text-[var(--ink-medium)] hover:text-[var(--ink)]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  {pendingDisappearing && (
                    <div className="rounded-xl bg-amber-500/10 p-3 space-y-2 text-xs text-[var(--ink)] leading-relaxed">
                      <div className="flex items-start gap-2 font-semibold text-amber-700 dark:text-amber-300">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                        <span>
                          Before enabling {pendingDisappearing === '24h' ? '24 hours' : '7 days'}
                        </span>
                      </div>
                      <p className="text-[var(--ink-medium)] text-[11px]">
                        This is currently a local preview preference only. Messages are not
                        automatically deleted from Firestore or backups, and the other person may
                        still keep or screenshot them.
                      </p>
                      <div className="flex justify-end gap-2 pt-0.5">
                        <button
                          type="button"
                          onClick={() => setPendingDisappearing(null)}
                          className="rounded-lg px-2.5 py-1 text-[11px] font-semibold text-[var(--ink)] hover:bg-[var(--surface)] cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const next = pendingDisappearing;
                            setPendingDisappearing(null);
                            onSelectDisappearing(next);
                          }}
                          className="rounded-lg bg-[#155EEF] px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
                        >
                          Enable preview
                        </button>
                      </div>
                    </div>
                  )}
                  <p className="text-[11px] text-[var(--ink-medium)] leading-relaxed">
                    Use Unsend on any message you sent to remove its text for both people.
                  </p>
                </div>
              )}
            </div>

            {/* Chat Controls */}
            <button
              type="button"
              onClick={onOpenPrivacyControls}
              className="w-full flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-[var(--card-hover)]/60 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--surface)] text-[var(--ink)]">
                  <Shield className="h-4 w-4" />
                </span>
                <div className="text-left min-w-0">
                  <div className="text-[14px] font-semibold text-[var(--ink)]">
                    Privacy &amp; safety controls
                  </div>
                  <div className="text-xs text-[var(--ink-medium)]">
                    Activity status, read receipts, requests
                  </div>
                </div>
              </div>
              <ChevronRight className="h-4 w-4 text-[var(--ink-medium)]" />
            </button>

            {/* Create Group Chat (honest gating) */}
            <div>
              <button
                type="button"
                onClick={() => setShowGroupNotice((v) => !v)}
                className="w-full flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-[var(--card-hover)]/60 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--surface)] text-[var(--ink-medium)]">
                    <Users className="h-4 w-4" />
                  </span>
                  <div className="text-left min-w-0">
                    <div className="text-[14px] font-semibold text-[var(--ink)]">
                      Create group chat
                    </div>
                    <div className="text-xs text-[var(--ink-medium)]">
                      1-to-1 private threads active now
                    </div>
                  </div>
                </div>
                <ChevronRight
                  className={`h-4 w-4 text-[var(--ink-medium)] transition-transform ${
                    showGroupNotice ? 'rotate-90' : ''
                  }`}
                />
              </button>
              {showGroupNotice && (
                <div className="px-4 pb-4 text-xs text-[var(--ink-medium)] leading-relaxed">
                  VIO Direct Messages currently supports private 1-to-1 conversations backed by
                  two-participant security rules. Group chats will open once group rules are ready.
                </div>
              )}
            </div>
          </div>

          <div className="h-px bg-[var(--border-subtle)]" />

          {/* Shared Media */}
          <div className="px-4 py-5 space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-medium)]">
              Shared media
            </h3>
            <DmSharedMediaPanel
              messages={messages}
              onOpenImage={onOpenImage}
              onOpenVideo={onOpenVideo}
              onPlayVideo={(id) => {
                onClose();
                onPlayVideo(id);
              }}
              onPlayReel={(id) => {
                onClose();
                onPlayReel(id);
              }}
            />
          </div>

          <div className="h-px bg-[var(--border-subtle)]" />

          {/* Privacy & Safety Actions */}
          <div className="py-2">
            <div className="px-4 py-2 text-xs font-semibold uppercase tracking-wider text-[var(--ink-medium)]">
              Actions
            </div>
            <div className="divide-y divide-[var(--border-subtle)]/50">
              <button
                type="button"
                onClick={onRequestRestrict}
                className="w-full flex items-center justify-between px-4 py-3.5 text-left hover:bg-[var(--card-hover)]/60 transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-3 text-[14px] font-medium text-[var(--ink)]">
                  <UserMinus className="h-4 w-4 text-amber-500" />
                  {isRestricted ? 'Unrestrict' : 'Restrict'} {participant.name}
                </span>
                <ChevronRight className="h-4 w-4 text-[var(--ink-medium)]" />
              </button>

              <button
                type="button"
                onClick={onRequestBlock}
                className="w-full flex items-center justify-between px-4 py-3.5 text-left hover:bg-rose-500/8 transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-3 text-[14px] font-medium text-rose-500">
                  <Ban className="h-4 w-4" />
                  {isBlocked ? 'Unblock' : 'Block'} {participant.name}
                </span>
                <ChevronRight className="h-4 w-4 text-rose-400" />
              </button>

              <button
                type="button"
                onClick={onRequestReport}
                className="w-full flex items-center justify-between px-4 py-3.5 text-left hover:bg-amber-500/8 transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-3 text-[14px] font-medium text-amber-600 dark:text-amber-400">
                  <Flag className="h-4 w-4" />
                  Report conversation or user
                </span>
                <ChevronRight className="h-4 w-4 text-amber-500" />
              </button>

              <button
                type="button"
                onClick={onRequestDeleteConversation}
                className="w-full flex items-center justify-between px-4 py-3.5 text-left hover:bg-rose-500/8 transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-3 text-[14px] font-medium text-rose-500">
                  <Trash2 className="h-4 w-4" />
                  Delete chat for me
                </span>
                <ChevronRight className="h-4 w-4 text-rose-400" />
              </button>
            </div>
            <p className="px-4 pt-2 pb-6 text-[11px] text-[var(--ink-medium)] leading-relaxed">
              Deleting hides this chat from your inbox only. Messages are protected over TLS with
              participant-only access rules, not end-to-end encryption.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
