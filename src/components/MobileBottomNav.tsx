import React, { useState } from 'react';
import { Home, Clapperboard, LayoutGrid, Plus, Tv, Video, Radio, X } from 'lucide-react';
import { NavigationPage } from './Sidebar';
import { useLanguage } from '../context/LanguageContext';

interface MobileBottomNavProps {
  currentPage: string;
  unreadDmCount?: number;
  userAvatar?: string | null;
  userName?: string | null;
  onNavigate: (page: NavigationPage) => void;
  onOpenStudio: () => void;
  onOpenCreate: (target?: 'video' | 'reel') => void;
  onOpenProfile?: () => void;
  onOpenSettings?: () => void;
  onOpenOwnChannel?: () => void;
  onCreateSheetOpenChange?: (open: boolean) => void;
}

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  currentPage,
  onNavigate,
  onOpenStudio,
  onOpenCreate,
  onCreateSheetOpenChange,
}) => {
  const { t } = useLanguage();
  const [createSheetOpen, setCreateSheetOpen] = useState(false);

  const updateCreateSheetOpen = (next: boolean) => {
    setCreateSheetOpen(next);
    onCreateSheetOpenChange?.(next);
  };

  return (
    <>
      {/* Mobile + Create Bottom Sheet */}
      {createSheetOpen && (
        <div
          onClick={() => updateCreateSheetOpen(false)}
          className="fixed inset-0 z-50 md:hidden flex items-end bg-[#080D1C]/70 backdrop-blur-xs animate-in fade-in duration-150"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full rounded-t-3xl border-t border-[var(--ink-faint)] bg-[var(--surface-elevated)] text-[var(--ink)] px-4 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl space-y-3 animate-in slide-in-from-bottom duration-200"
          >
            <div className="w-10 h-1 rounded-full bg-[var(--ink-medium)]/30 mx-auto" />

            <div className="flex items-center justify-between px-1">
              <h3 className="text-base font-bold text-[var(--ink)]">
                {t('upload.title', 'Create & Upload')}
              </h3>
              <button
                type="button"
                onClick={() => updateCreateSheetOpen(false)}
                aria-label="Close create options"
                className="flex h-10 w-10 items-center justify-center rounded-full text-[var(--ink-medium)] hover:bg-[var(--card-hover)] hover:text-[var(--ink)] cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="divide-y divide-[var(--border-subtle)]">
              <button
                type="button"
                onClick={() => {
                  updateCreateSheetOpen(false);
                  onOpenCreate('video');
                }}
                className="flex w-full items-center gap-3.5 min-h-[60px] py-3 px-1 text-left hover:bg-[var(--surface)] rounded-xl active:scale-[0.99] transition-colors cursor-pointer"
              >
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--surface)] text-[var(--ink)]">
                  <Video className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[14px] font-semibold text-[var(--ink)]">
                    {t('nav.uploadLong', 'Upload Long Video')}
                  </div>
                  <div className="text-xs text-[var(--ink-medium)]">16:9 widescreen · Max 5 minutes</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  updateCreateSheetOpen(false);
                  onOpenCreate('reel');
                }}
                className="flex w-full items-center gap-3.5 min-h-[60px] py-3 px-1 text-left hover:bg-[var(--surface)] rounded-xl active:scale-[0.99] transition-colors cursor-pointer"
              >
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--surface)] text-[var(--ink)]">
                  <Clapperboard className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[14px] font-semibold text-[var(--ink)]">
                    {t('nav.uploadReel', 'Upload Reels')}
                  </div>
                  <div className="text-xs text-[var(--ink-medium)]">9:16 vertical · Max 30 seconds</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  updateCreateSheetOpen(false);
                  onOpenStudio();
                }}
                className="flex w-full items-center gap-3.5 min-h-[60px] py-3 px-1 text-left hover:bg-[var(--surface)] rounded-xl active:scale-[0.99] transition-colors cursor-pointer"
              >
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--surface)] text-[var(--ink)]">
                  <Radio className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[14px] font-semibold text-[var(--ink)]">Go Live in Studio</div>
                  <div className="text-xs text-[var(--ink-medium)]">Camera preview, filters &amp; tools</div>
                </div>
              </button>
            </div>
          </div>
        </div>
      )}

      <nav
        aria-label="Mobile Navigation"
        className="fixed bottom-0 inset-x-0 z-40 md:hidden h-[calc(3.75rem+env(safe-area-inset-bottom))] flex items-center border-t border-[var(--border-subtle)] bg-[var(--bg)]/96 backdrop-blur-md px-1 pb-[env(safe-area-inset-bottom)] transition-colors"
      >
        <div className="flex w-full items-center justify-around max-w-md mx-auto">
          {/* 1. Home Tab */}
          <button
            type="button"
            onClick={() => onNavigate('home')}
            aria-current={currentPage === 'home' ? 'page' : undefined}
            className={`flex flex-col items-center justify-center py-1 px-2 min-w-[58px] min-h-[46px] transition-colors duration-150 active:scale-95 cursor-pointer ${
              currentPage === 'home'
                ? 'text-[var(--ink)] font-semibold'
                : 'text-[var(--ink-medium)] hover:text-[var(--ink)] font-medium'
            }`}
          >
            <Home className={`h-[22px] w-[22px] ${currentPage === 'home' ? 'stroke-[2.4]' : 'stroke-[1.8]'}`} />
            <span className="mt-1 text-[10px] leading-none whitespace-nowrap">
              {t('nav.home', 'Home')}
            </span>
          </button>

          {/* 2. Reels Tab */}
          <button
            type="button"
            onClick={() => onNavigate('reels')}
            aria-current={currentPage === 'reels' ? 'page' : undefined}
            className={`flex flex-col items-center justify-center py-1 px-2 min-w-[58px] min-h-[46px] transition-colors duration-150 active:scale-95 cursor-pointer ${
              currentPage === 'reels'
                ? 'text-[var(--ink)] font-semibold'
                : 'text-[var(--ink-medium)] hover:text-[var(--ink)] font-medium'
            }`}
          >
            <Clapperboard className={`h-[22px] w-[22px] ${currentPage === 'reels' ? 'stroke-[2.4]' : 'stroke-[1.8]'}`} />
            <span className="mt-1 text-[10px] leading-none whitespace-nowrap">
              {t('nav.reelsShort', 'Reels')}
            </span>
          </button>

          {/* 3. Center + Create Action */}
          <button
            type="button"
            onClick={() => updateCreateSheetOpen(true)}
            aria-label={t('nav.create', 'Create')}
            title={t('nav.create', 'Create')}
            className="flex flex-col items-center justify-center active:scale-90 transition-transform duration-150 px-2 py-0.5 min-w-[56px] min-h-[46px] cursor-pointer"
          >
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--surface)] border border-[var(--border-strong)] text-[var(--ink)] transition-colors hover:bg-[var(--card-hover)]">
              <Plus className="h-5 w-5 stroke-[2.25]" />
            </div>
          </button>

          {/* 4. Following Tab */}
          <button
            type="button"
            onClick={() => onNavigate('subscriptions')}
            aria-current={currentPage === 'subscriptions' ? 'page' : undefined}
            className={`flex flex-col items-center justify-center py-1 px-2 min-w-[58px] min-h-[46px] transition-colors duration-150 active:scale-95 cursor-pointer ${
              currentPage === 'subscriptions'
                ? 'text-[var(--ink)] font-semibold'
                : 'text-[var(--ink-medium)] hover:text-[var(--ink)] font-medium'
            }`}
          >
            <Tv className={`h-[22px] w-[22px] ${currentPage === 'subscriptions' ? 'stroke-[2.4]' : 'stroke-[1.8]'}`} />
            <span className="mt-1 text-[10px] leading-none whitespace-nowrap">
              {t('nav.following', 'Following')}
            </span>
          </button>

          {/* 5. Studio Tab */}
          <button
            type="button"
            onClick={onOpenStudio}
            aria-current={currentPage === 'studio' ? 'page' : undefined}
            className={`flex flex-col items-center justify-center py-1 px-2 min-w-[58px] min-h-[46px] transition-colors duration-150 active:scale-95 cursor-pointer ${
              currentPage === 'studio'
                ? 'text-[var(--ink)] font-semibold'
                : 'text-[var(--ink-medium)] hover:text-[var(--ink)] font-medium'
            }`}
          >
            <LayoutGrid className={`h-[22px] w-[22px] ${currentPage === 'studio' ? 'stroke-[2.4]' : 'stroke-[1.8]'}`} />
            <span className="mt-1 text-[10px] leading-none whitespace-nowrap">
              {t('nav.studioShort', 'Studio')}
            </span>
          </button>
        </div>
      </nav>
    </>
  );
};
