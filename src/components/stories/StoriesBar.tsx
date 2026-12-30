import React from 'react';
import { Plus, Shield, Star } from 'lucide-react';
import { StoryTrayGroup } from '../../types/stories';
import { DEFAULT_AVATAR_URL } from '../../utils/defaultAssets';

interface StoriesBarProps {
  currentUser: {
    uid: string;
    displayName: string;
    photoURL?: string;
  } | null;
  ownGroup: StoryTrayGroup | null;
  groups: StoryTrayGroup[];
  onAddStory: () => void;
  onOpenGroup: (group: StoryTrayGroup) => void;
  onOpenPrivacy: () => void;
}

export const StoriesBar: React.FC<StoriesBarProps> = ({
  currentUser,
  ownGroup,
  groups,
  onAddStory,
  onOpenGroup,
  onOpenPrivacy,
}) => {
  const hasOwnStories = Boolean(ownGroup && ownGroup.stories.length > 0);
  const ownHasUnseen = Boolean(ownGroup?.hasUnseen);
  const ownOnlyCloseFriends =
    hasOwnStories &&
    ownGroup!.stories.every((s) => s.visibility === 'close_friends');

  return (
    <section
      aria-label="Stories"
      className="px-3 sm:px-0 pt-2 pb-2.5 border-b border-[var(--border-subtle)] sm:border-b-0"
    >
      <div className="flex items-start gap-3 overflow-x-auto no-scrollbar snap-x snap-mandatory py-0.5">
        {/* Your Story */}
        <div className="relative flex flex-col items-center shrink-0 w-[72px] snap-start">
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                if (hasOwnStories && ownGroup) {
                  onOpenGroup(ownGroup);
                } else {
                  onAddStory();
                }
              }}
              aria-label={hasOwnStories ? 'View your story' : 'Add to your story'}
              className={`relative h-[64px] w-[64px] rounded-full p-[2.5px] transition-transform active:scale-95 cursor-pointer ${
                hasOwnStories
                  ? ownOnlyCloseFriends
                    ? 'bg-gradient-to-tr from-emerald-400 via-green-500 to-teal-400'
                    : ownHasUnseen
                    ? 'bg-gradient-to-tr from-[#155EEF] via-[#713BFF] to-[#00CFE8]'
                    : 'bg-[var(--border-strong)]'
                  : 'bg-[var(--border-subtle)]'
              }`}
            >
              <div className="h-full w-full rounded-full overflow-hidden bg-[var(--bg)] p-[2px]">
                <img
                  src={currentUser?.photoURL || DEFAULT_AVATAR_URL}
                  alt={currentUser?.displayName || 'Your Story'}
                  referrerPolicy="no-referrer"
                  className="h-full w-full rounded-full object-cover bg-[var(--surface)]"
                />
              </div>
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onAddStory();
              }}
              aria-label="Create new story"
              title="Add story"
              className="absolute -bottom-0.5 -right-0.5 h-6 w-6 rounded-full bg-[#155EEF] text-white flex items-center justify-center ring-2 ring-[var(--bg)] hover:bg-[#0F4ACC] active:scale-95 transition-colors cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5 stroke-[2.75]" />
            </button>
          </div>

          <span className="mt-1.5 w-full truncate text-center text-[11px] font-medium text-[var(--ink)]">
            Your Story
          </span>
        </div>

        {/* Active Creator/Friend Stories */}
        {groups.map((group) => {
          const isCloseFriendsOnly =
            group.stories.length > 0 &&
            group.stories.every((s) => s.visibility === 'close_friends');
          const ringClass = group.hasUnseen
            ? isCloseFriendsOnly
              ? 'bg-gradient-to-tr from-emerald-400 via-green-500 to-teal-400'
              : 'bg-gradient-to-tr from-[#155EEF] via-[#713BFF] to-[#00CFE8]'
            : 'bg-[var(--border-strong)] opacity-80';

          return (
            <button
              key={group.author.ownerId}
              type="button"
              onClick={() => onOpenGroup(group)}
              aria-label={`View ${group.author.authorName}'s story${group.hasUnseen ? ', unseen' : ', seen'}`}
              className="flex flex-col items-center shrink-0 w-[72px] snap-start group cursor-pointer"
            >
              <div className="relative">
                <div
                  className={`h-[64px] w-[64px] rounded-full p-[2.5px] transition-transform duration-150 group-active:scale-95 ${ringClass}`}
                >
                  <div className="h-full w-full rounded-full overflow-hidden bg-[var(--bg)] p-[2px]">
                    <img
                      src={group.author.authorAvatar || DEFAULT_AVATAR_URL}
                      alt={group.author.authorName}
                      referrerPolicy="no-referrer"
                      className="h-full w-full rounded-full object-cover bg-[var(--surface)]"
                    />
                  </div>
                </div>

                {isCloseFriendsOnly && (
                  <span
                    aria-label="Close Friends"
                    className="absolute -bottom-0.5 -right-0.5 h-5 w-5 rounded-full bg-emerald-500 text-white flex items-center justify-center ring-2 ring-[var(--bg)] shadow-sm"
                  >
                    <Star className="h-2.5 w-2.5 fill-current" />
                  </span>
                )}
              </div>

              <span
                className={`mt-1.5 w-full truncate text-center text-[11px] ${
                  group.hasUnseen
                    ? 'font-semibold text-[var(--ink)]'
                    : 'font-normal text-[var(--ink-medium)]'
                }`}
              >
                {group.author.authorName}
              </span>
            </button>
          );
        })}

        {/* Privacy Shortcut (matches tray visual weight without dashed border clutter) */}
        {currentUser && (
          <button
            type="button"
            onClick={onOpenPrivacy}
            aria-label="Story privacy settings"
            title="Story privacy"
            className="flex flex-col items-center shrink-0 w-[68px] snap-start group cursor-pointer"
          >
            <div className="h-[64px] w-[64px] rounded-full bg-[var(--surface)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--ink-medium)] group-hover:text-[var(--ink)] group-hover:bg-[var(--card-hover)] transition-colors">
              <Shield className="h-5 w-5" />
            </div>
            <span className="mt-1.5 w-full truncate text-center text-[11px] font-medium text-[var(--ink-medium)]">
              Privacy
            </span>
          </button>
        )}
      </div>
    </section>
  );
};
