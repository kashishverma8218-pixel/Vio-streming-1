import React from 'react';
import { LucideIcon } from 'lucide-react';

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  compact?: boolean;
  className?: string;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon: Icon,
  title,
  description,
  actionLabel,
  onAction,
  compact = false,
  className = '',
}) => {
  return (
    <div
      className={`flex flex-col items-center justify-center text-center px-4 ${
        compact ? 'py-10' : 'py-16 sm:py-20'
      } ${className}`}
    >
      <div
        className={`flex items-center justify-center rounded-full bg-[var(--surface)] text-[var(--ink-medium)] mb-4 ${
          compact ? 'h-12 w-12' : 'h-16 w-16'
        }`}
      >
        <Icon className={compact ? 'h-5 w-5' : 'h-7 w-7'} />
      </div>

      <h3
        className={`font-semibold text-[var(--ink)] tracking-tight text-balance ${
          compact ? 'text-sm' : 'text-base sm:text-lg'
        }`}
      >
        {title}
      </h3>

      {description && (
        <p
          className={`mt-1.5 text-[var(--ink-medium)] max-w-sm leading-relaxed text-balance ${
            compact ? 'text-xs' : 'text-xs sm:text-sm'
          }`}
        >
          {description}
        </p>
      )}

      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-5 inline-flex items-center justify-center min-h-[40px] rounded-full bg-[var(--ink)] hover:opacity-90 px-5 py-2 text-xs sm:text-sm font-semibold text-[var(--bg)] transition-opacity duration-150 active:scale-[0.98] cursor-pointer"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
};
