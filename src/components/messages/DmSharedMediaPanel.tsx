import React, { useMemo, useState } from 'react';
import {
  ExternalLink,
  FileText,
  Film,
  Image as ImageIcon,
  Link2,
  Mic,
  Play,
  Sparkles,
} from 'lucide-react';
import { DmMessage } from '../../types/messages';
import { formatFileSize } from '../../services/dmHelpers';
import { extractSharedLinksFromMessages } from './dmUiHelpers';

export type SharedMediaTab = 'photos' | 'videos' | 'docs' | 'links';

interface DmSharedMediaPanelProps {
  messages: DmMessage[];
  onOpenImage: (url: string) => void;
  onOpenVideo: (url: string) => void;
  onPlayVideo: (videoId: string) => void;
  onPlayReel: (reelId: string) => void;
}

export const DmSharedMediaPanel: React.FC<DmSharedMediaPanelProps> = ({
  messages,
  onOpenImage,
  onOpenVideo,
  onPlayVideo,
  onPlayReel,
}) => {
  const [activeTab, setActiveTab] = useState<SharedMediaTab>('photos');

  const { photos, videosAndShares, docs, links } = useMemo(() => {
    const photoItems: DmMessage[] = [];
    const videoItems: DmMessage[] = [];
    const docItems: DmMessage[] = [];
    for (const msg of [...messages].reverse()) {
      if (msg.unsent) continue;
      if (msg.type === 'image' && msg.mediaUrl) {
        photoItems.push(msg);
      } else if (
        (msg.type === 'video' && msg.mediaUrl) ||
        ((msg.type === 'video_share' || msg.type === 'reel_share') && msg.sharedContent)
      ) {
        videoItems.push(msg);
      } else if ((msg.type === 'document' || msg.type === 'audio') && msg.mediaUrl) {
        docItems.push(msg);
      }
    }
    return {
      photos: photoItems,
      videosAndShares: videoItems,
      docs: docItems,
      links: extractSharedLinksFromMessages(messages),
    };
  }, [messages]);

  const tabs: { id: SharedMediaTab; label: string; count: number; icon: React.ReactNode }[] = [
    { id: 'photos', label: 'Photos', count: photos.length, icon: <ImageIcon className="h-3.5 w-3.5" /> },
    { id: 'videos', label: 'Videos', count: videosAndShares.length, icon: <Film className="h-3.5 w-3.5" /> },
    { id: 'docs', label: 'Files', count: docs.length, icon: <FileText className="h-3.5 w-3.5" /> },
    { id: 'links', label: 'Links', count: links.length, icon: <Link2 className="h-3.5 w-3.5" /> },
  ];

  return (
    <div className="space-y-3">
      {/* Tabs */}
      <div className="grid grid-cols-4 border-b border-[var(--border-subtle)]">
        {tabs.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`relative flex items-center justify-center gap-1 py-2.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                isActive
                  ? 'text-[var(--ink)]'
                  : 'text-[var(--ink-medium)] hover:text-[var(--ink)]'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
              {tab.count > 0 && (
                <span className="text-[10px] opacity-70">{tab.count}</span>
              )}
              {isActive && (
                <span className="absolute bottom-0 left-2 right-2 h-[2px] rounded-full bg-[#155EEF] dark:bg-[#00CFE8]" />
              )}
            </button>
          );
        })}
      </div>

      {/* Tab Content */}
      {activeTab === 'photos' && (
        photos.length === 0 ? (
          <div className="py-10 text-center space-y-2">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--surface)] text-[var(--ink-medium)]">
              <ImageIcon className="h-5 w-5" />
            </div>
            <p className="text-xs font-semibold text-[var(--ink)]">No shared photos yet</p>
            <p className="text-[11px] text-[var(--ink-medium)]">
              Photos you send or receive in this chat will appear here.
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
        )
      )}

      {activeTab === 'videos' && (
        videosAndShares.length === 0 ? (
          <div className="py-10 text-center space-y-2">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--surface)] text-[var(--ink-medium)]">
              <Film className="h-5 w-5" />
            </div>
            <p className="text-xs font-semibold text-[var(--ink)]">No shared videos yet</p>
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
                  {shared.poster && (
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
        )
      )}

      {activeTab === 'docs' && (
        docs.length === 0 ? (
          <div className="py-10 text-center space-y-2">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--surface)] text-[var(--ink-medium)]">
              <FileText className="h-5 w-5" />
            </div>
            <p className="text-xs font-semibold text-[var(--ink)]">No shared files yet</p>
            <p className="text-[11px] text-[var(--ink-medium)]">
              Documents and voice notes shared in this chat will appear here.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-subtle)]/70">
            {docs.map((msg) => {
              const isAudio = msg.type === 'audio';
              return (
                <a
                  key={msg.id}
                  href={msg.mediaUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-3 py-3 px-1 hover:bg-[var(--card-hover)]/50 rounded-lg transition-colors"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--surface)] text-[#155EEF] dark:text-[#00CFE8]">
                    {isAudio ? <Mic className="h-4 w-4" /> : <FileText className="h-4 w-4" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-semibold text-[var(--ink)] truncate">
                      {msg.mediaName || (isAudio ? 'Voice note' : 'Document')}
                    </div>
                    <div className="text-[11px] text-[var(--ink-medium)] flex items-center gap-1.5">
                      {msg.mediaSize ? <span>{formatFileSize(msg.mediaSize)}</span> : null}
                      <span>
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
        )
      )}

      {activeTab === 'links' && (
        links.length === 0 ? (
          <div className="py-10 text-center space-y-2">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--surface)] text-[var(--ink-medium)]">
              <Link2 className="h-5 w-5" />
            </div>
            <p className="text-xs font-semibold text-[var(--ink)]">No shared links yet</p>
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
        )
      )}
    </div>
  );
};
