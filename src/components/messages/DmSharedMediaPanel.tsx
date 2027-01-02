import React, { useMemo, useState } from 'react';
import {
  ExternalLink,
  FileText,
  Film,
  Image as ImageIcon,
  Link2,
  Mic,
  Play,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { DmMessage } from '../../types/messages';
import {
  formatFileSize,
  getDocumentTypeLabel,
  isMessageExpired,
  isSafeMediaUrl,
} from '../../services/dmHelpers';
import { extractSharedLinksFromMessages } from './dmUiHelpers';
import { DmVoiceMessagePlayer } from './DmVoiceMessagePlayer';

export type SharedMediaTab = 'photos' | 'videos' | 'docs' | 'voice' | 'links';

interface DmSharedMediaPanelProps {
  messages: DmMessage[];
  onOpenImage: (url: string) => void;
  onOpenVideo: (url: string) => void;
  onPlayVideo: (videoId: string) => void;
  onPlayReel: (reelId: string) => void;
}

function matchesQuery(q: string, ...parts: (string | undefined | null)[]): boolean {
  if (!q) return true;
  return parts.some((p) => (p || '').toLowerCase().includes(q));
}

export const DmSharedMediaPanel: React.FC<DmSharedMediaPanelProps> = ({
  messages,
  onOpenImage,
  onOpenVideo,
  onPlayVideo,
  onPlayReel,
}) => {
  const [activeTab, setActiveTab] = useState<SharedMediaTab>('photos');
  const [searchQuery, setSearchQuery] = useState('');

  const q = searchQuery.trim().toLowerCase();

  const { photos, videosAndShares, docs, voiceNotes, links } = useMemo(() => {
    const now = Date.now();
    const visibleMessages = messages.filter(
      (msg) => !msg.unsent && !msg.localStatus && !isMessageExpired(msg, now)
    );

    const photoItems: DmMessage[] = [];
    const videoItems: DmMessage[] = [];
    const docItems: DmMessage[] = [];
    const voiceItems: DmMessage[] = [];

    for (const msg of [...visibleMessages].reverse()) {
      if (msg.type === 'image' && isSafeMediaUrl(msg.mediaUrl, false)) {
        if (matchesQuery(q, msg.mediaName, msg.text)) photoItems.push(msg);
      } else if (
        (msg.type === 'video' && isSafeMediaUrl(msg.mediaUrl, false)) ||
        ((msg.type === 'video_share' || msg.type === 'reel_share') && msg.sharedContent)
      ) {
        if (matchesQuery(q, msg.mediaName, msg.text, msg.sharedContent?.title)) {
          videoItems.push(msg);
        }
      } else if (msg.type === 'document' && isSafeMediaUrl(msg.mediaUrl, false)) {
        const docLabel = getDocumentTypeLabel(msg.mediaMimeType, msg.mediaName);
        if (matchesQuery(q, msg.mediaName, msg.text, docLabel)) docItems.push(msg);
      } else if (msg.type === 'audio' && isSafeMediaUrl(msg.mediaUrl, false)) {
        if (matchesQuery(q, msg.mediaName, msg.text, 'voice')) voiceItems.push(msg);
      }
    }

    const linkItems = extractSharedLinksFromMessages(visibleMessages).filter((item) =>
      matchesQuery(q, item.host, item.url, item.messageText)
    );

    return {
      photos: photoItems,
      videosAndShares: videoItems,
      docs: docItems,
      voiceNotes: voiceItems,
      links: linkItems,
    };
  }, [messages, q]);

  const tabs: { id: SharedMediaTab; label: string; count: number; icon: React.ReactNode }[] = [
    { id: 'photos', label: 'Photos', count: photos.length, icon: <ImageIcon className="h-3.5 w-3.5" /> },
    { id: 'videos', label: 'Videos', count: videosAndShares.length, icon: <Film className="h-3.5 w-3.5" /> },
    { id: 'docs', label: 'Docs', count: docs.length, icon: <FileText className="h-3.5 w-3.5" /> },
    { id: 'voice', label: 'Voice', count: voiceNotes.length, icon: <Mic className="h-3.5 w-3.5" /> },
    { id: 'links', label: 'Links', count: links.length, icon: <Link2 className="h-3.5 w-3.5" /> },
  ];

  return (
    <div className="space-y-3">
      {/* Search shared media */}
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ink-medium)]" />
        <input
          type="search"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search photos, docs, voice, links..."
          aria-label="Search shared media"
          className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface)] pl-8 pr-8 py-2 text-xs text-[var(--ink)] placeholder:text-[var(--ink-medium)] focus:outline-none focus:border-[#155EEF]"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => setSearchQuery('')}
            aria-label="Clear media search"
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1 text-[var(--ink-medium)] hover:text-[var(--ink)] cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {/* Tabs */}
      <div className="grid grid-cols-5 border-b border-[var(--border-subtle)]">
        {tabs.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`relative flex flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-semibold transition-colors cursor-pointer ${
                isActive
                  ? 'text-[var(--ink)]'
                  : 'text-[var(--ink-medium)] hover:text-[var(--ink)]'
              }`}
            >
              <span className="flex items-center gap-1">
                {tab.icon}
                {tab.count > 0 && <span className="text-[9px] tabular-nums opacity-75">{tab.count}</span>}
              </span>
              <span className="truncate max-w-full">{tab.label}</span>
              {isActive && (
                <span className="absolute bottom-0 left-1.5 right-1.5 h-[2px] rounded-full bg-[#155EEF] dark:bg-[#00CFE8]" />
              )}
            </button>
          );
        })}
      </div>

      {/* Photos */}
      {activeTab === 'photos' &&
        (photos.length === 0 ? (
          <div className="py-9 text-center space-y-2">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--surface)] text-[var(--ink-medium)]">
              <ImageIcon className="h-5 w-5" />
            </div>
            <p className="text-xs font-semibold text-[var(--ink)]">
              {q ? 'No matching photos' : 'No shared photos yet'}
            </p>
            <p className="text-[11px] text-[var(--ink-medium)]">
              {q
                ? 'Try a different keyword or clear search.'
                : 'Photos you send or receive in this chat will appear here.'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-1">
            {photos.map((msg) => (
              <button
                key={msg.id}
                type="button"
                onClick={() => msg.mediaUrl && onOpenImage(msg.mediaUrl)}
                className="group relative aspect-square overflow-hidden rounded-lg bg-[var(--thumb-bg)] cursor-pointer"
              >
                <img
                  src={msg.mediaUrl}
                  alt={msg.mediaName || 'Shared photo'}
                  loading="lazy"
                  className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
                />
              </button>
            ))}
          </div>
        ))}

      {/* Videos */}
      {activeTab === 'videos' &&
        (videosAndShares.length === 0 ? (
          <div className="py-9 text-center space-y-2">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--surface)] text-[var(--ink-medium)]">
              <Film className="h-5 w-5" />
            </div>
            <p className="text-xs font-semibold text-[var(--ink)]">
              {q ? 'No matching videos' : 'No shared videos yet'}
            </p>
            <p className="text-[11px] text-[var(--ink-medium)]">
              Uploaded clips, shared VIO videos, and Reels will appear here.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-1">
            {videosAndShares.map((msg) => {
              if (msg.type === 'video' && msg.mediaUrl) {
                return (
                  <button
                    key={msg.id}
                    type="button"
                    onClick={() => msg.mediaUrl && onOpenVideo(msg.mediaUrl)}
                    aria-label={msg.mediaName ? `Play video ${msg.mediaName}` : 'Play shared video'}
                    className="group relative aspect-square overflow-hidden rounded-lg bg-[#080D1C] flex items-center justify-center cursor-pointer"
                  >
                    <video
                      src={msg.mediaUrl}
                      muted
                      playsInline
                      preload="metadata"
                      className="h-full w-full object-cover opacity-85"
                    />
                    <span className="absolute inset-0 flex items-center justify-center bg-black/25 group-hover:bg-black/35 transition-colors">
                      <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white/90 text-[#080D1C]">
                        <Play className="h-3.5 w-3.5 fill-current ml-0.5" />
                      </span>
                    </span>
                  </button>
                );
              }
              const shared = msg.sharedContent;
              if (!shared) return null;
              return (
                <button
                  key={msg.id}
                  type="button"
                  onClick={() =>
                    shared.kind === 'reel' ? onPlayReel(shared.id) : onPlayVideo(shared.id)
                  }
                  className="group relative aspect-square overflow-hidden rounded-lg bg-[#080D1C] cursor-pointer text-left"
                >
                  {shared.poster && isSafeMediaUrl(shared.poster, false) && (
                    <img
                      src={shared.poster}
                      alt={shared.title}
                      loading="lazy"
                      className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
                    />
                  )}
                  <span className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-transparent" />
                  <span className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-black/60 text-white">
                    {shared.kind === 'reel' ? (
                      <Sparkles className="h-3 w-3" />
                    ) : (
                      <Play className="h-2.5 w-2.5 fill-current ml-0.5" />
                    )}
                  </span>
                  <span className="absolute bottom-1.5 left-1.5 right-1.5 text-[10px] font-semibold text-white line-clamp-1">
                    {shared.title}
                  </span>
                </button>
              );
            })}
          </div>
        ))}

      {/* Documents */}
      {activeTab === 'docs' &&
        (docs.length === 0 ? (
          <div className="py-9 text-center space-y-2">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--surface)] text-[var(--ink-medium)]">
              <FileText className="h-5 w-5" />
            </div>
            <p className="text-xs font-semibold text-[var(--ink)]">
              {q ? 'No matching documents' : 'No shared documents yet'}
            </p>
            <p className="text-[11px] text-[var(--ink-medium)]">
              PDF, Office, TXT, and CSV files shared in this chat will appear here.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-subtle)]/70">
            {docs.map((msg) => {
              const typeBadge = getDocumentTypeLabel(msg.mediaMimeType, msg.mediaName);
              return (
                <a
                  key={msg.id}
                  href={msg.mediaUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-3 py-3 px-1 hover:bg-[var(--card-hover)]/50 rounded-lg transition-colors"
                >
                  <span className="flex h-10 w-10 shrink-0 flex-col items-center justify-center rounded-lg bg-[var(--surface)] border border-[var(--border-subtle)] text-[#155EEF] dark:text-[#00CFE8]">
                    <FileText className="h-3.5 w-3.5" />
                    <span className="text-[8px] font-extrabold leading-none mt-0.5">{typeBadge}</span>
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-semibold text-[var(--ink)] truncate">
                      {msg.mediaName || 'Document'}
                    </div>
                    <div className="text-[11px] text-[var(--ink-medium)] flex items-center gap-1.5 flex-wrap">
                      <span className="font-semibold text-[var(--ink)]/80">{typeBadge}</span>
                      {msg.mediaSize ? <span>· {formatFileSize(msg.mediaSize)}</span> : null}
                      <span>
                        ·{' '}
                        {new Date(msg.createdAt).toLocaleDateString([], {
                          month: 'short',
                          day: 'numeric',
                        })}
                      </span>
                    </div>
                  </div>
                  <ExternalLink className="h-3.5 w-3.5 shrink-0 text-[var(--ink-medium)]" />
                </a>
              );
            })}
          </div>
        ))}

      {/* Voice messages */}
      {activeTab === 'voice' &&
        (voiceNotes.length === 0 ? (
          <div className="py-9 text-center space-y-2">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--surface)] text-[var(--ink-medium)]">
              <Mic className="h-5 w-5" />
            </div>
            <p className="text-xs font-semibold text-[var(--ink)]">
              {q ? 'No matching voice notes' : 'No voice messages yet'}
            </p>
            <p className="text-[11px] text-[var(--ink-medium)]">
              Voice messages shared in this chat can be played here at 1x, 1.5x, or 2x.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {voiceNotes.map((msg) => (
              <div
                key={msg.id}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface)] p-3 space-y-2"
              >
                <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--ink-medium)]">
                  <span className="font-semibold text-[var(--ink)] truncate">
                    {msg.mediaName || 'Voice message'}
                  </span>
                  <span className="shrink-0 tabular-nums">
                    {new Date(msg.createdAt).toLocaleDateString([], {
                      month: 'short',
                      day: 'numeric',
                    })}
                  </span>
                </div>
                <DmVoiceMessagePlayer
                  url={msg.mediaUrl}
                  durationSec={msg.audioDurationSec}
                  seedKey={msg.id}
                  compact
                />
              </div>
            ))}
          </div>
        ))}

      {/* Links */}
      {activeTab === 'links' &&
        (links.length === 0 ? (
          <div className="py-9 text-center space-y-2">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--surface)] text-[var(--ink-medium)]">
              <Link2 className="h-5 w-5" />
            </div>
            <p className="text-xs font-semibold text-[var(--ink)]">
              {q ? 'No matching links' : 'No shared links yet'}
            </p>
            <p className="text-[11px] text-[var(--ink-medium)]">
              Web links shared inside this conversation will appear here.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-subtle)]/70">
            {links.map((item) => (
              <a
                key={item.id}
                href={item.url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-start gap-3 py-3 px-1 hover:bg-[var(--card-hover)]/50 rounded-lg transition-colors"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--surface)] text-[var(--ink-medium)]">
                  <Link2 className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--ink)] truncate">
                    <span className="truncate">{item.host}</span>
                    <ExternalLink className="h-3 w-3 shrink-0 text-[var(--ink-medium)]" />
                  </div>
                  <div className="text-xs text-[#155EEF] dark:text-[#00CFE8] truncate">
                    {item.url}
                  </div>
                  <div className="text-[11px] text-[var(--ink-medium)] mt-0.5">
                    {new Date(item.createdAt).toLocaleDateString([], {
                      month: 'short',
                      day: 'numeric',
                    })}
                  </div>
                </div>
              </a>
            ))}
          </div>
        ))}
    </div>
  );
};
