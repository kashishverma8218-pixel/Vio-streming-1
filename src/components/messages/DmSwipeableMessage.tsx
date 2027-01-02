import React, { useRef, useState } from 'react';
import { Reply } from 'lucide-react';

interface DmSwipeableMessageProps {
  enabled?: boolean;
  onReply: () => void;
  children: React.ReactNode;
  className?: string;
}

const SWIPE_THRESHOLD = 56;
const MAX_OFFSET = 76;

export const DmSwipeableMessage: React.FC<DmSwipeableMessageProps> = ({
  enabled = true,
  onReply,
  children,
  className = '',
}) => {
  const [offsetX, setOffsetX] = useState(0);
  const [dragging, setDragging] = useState(false);

  const startXRef = useRef(0);
  const startYRef = useRef(0);
  const lockedDirRef = useRef<'none' | 'horizontal' | 'vertical'>('none');
  const triggeredRef = useRef(false);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (!enabled || e.touches.length !== 1) return;
    const t = e.touches[0];
    startXRef.current = t.clientX;
    startYRef.current = t.clientY;
    lockedDirRef.current = 'none';
    triggeredRef.current = false;
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (!enabled || e.touches.length !== 1) return;
    const t = e.touches[0];
    const dx = t.clientX - startXRef.current;
    const dy = t.clientY - startYRef.current;

    if (lockedDirRef.current === 'none') {
      if (Math.abs(dy) > 10 && Math.abs(dy) >= Math.abs(dx)) {
        lockedDirRef.current = 'vertical';
        return;
      }
      if (dx > 12 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        lockedDirRef.current = 'horizontal';
        setDragging(true);
      } else {
        return;
      }
    }

    if (lockedDirRef.current === 'horizontal') {
      const clamped = Math.max(0, Math.min(MAX_OFFSET, dx));
      setOffsetX(clamped);
      if (clamped >= SWIPE_THRESHOLD && !triggeredRef.current) {
        triggeredRef.current = true;
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          try {
            navigator.vibrate(14);
          } catch {
            // vibration optional
          }
        }
      }
    }
  };

  const finishTouch = () => {
    if (triggeredRef.current && enabled) {
      onReply();
    }
    lockedDirRef.current = 'none';
    triggeredRef.current = false;
    setDragging(false);
    setOffsetX(0);
  };

  const ready = offsetX >= SWIPE_THRESHOLD;

  return (
    <div
      data-no-swipe="true"
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={finishTouch}
      onTouchCancel={finishTouch}
      className={`relative overflow-x-clip ${className}`}
    >
      {offsetX > 8 && (
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute left-1.5 top-1/2 -translate-y-1/2 flex h-7 w-7 items-center justify-center rounded-full transition-all ${
            ready
              ? 'bg-[#155EEF] text-white scale-110 shadow-sm'
              : 'bg-[var(--surface)] text-[var(--ink-medium)] scale-90'
          }`}
          style={{ opacity: Math.min(1, offsetX / 44) }}
        >
          <Reply className="h-3.5 w-3.5" />
        </span>
      )}
      <div
        style={{
          transform: offsetX > 0 ? `translate3d(${offsetX}px, 0, 0)` : undefined,
          transition: dragging ? 'none' : 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)',
        }}
      >
        {children}
      </div>
    </div>
  );
};
