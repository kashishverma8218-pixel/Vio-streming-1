import React, { useEffect, useState } from 'react';

interface SplashScreenProps {
  onFinish: () => void;
  minDurationMs?: number;
}

export const SplashScreen: React.FC<SplashScreenProps> = ({
  onFinish,
  minDurationMs = 750,
}) => {
  const [fadingOut, setFadingOut] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setFadingOut(true);
      setTimeout(() => {
        onFinish();
      }, 300);
    }, minDurationMs);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setFadingOut(true);
        setTimeout(onFinish, 150);
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [minDurationMs, onFinish]);

  return (
    <div
      onClick={() => {
        setFadingOut(true);
        setTimeout(onFinish, 180);
      }}
      className={`fixed inset-0 z-50 flex flex-col items-center justify-center bg-[var(--bg)] transition-opacity duration-200 select-none cursor-pointer ${
        fadingOut ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      <div className="flex flex-col items-center text-center px-6">
        <img
          src="/assets/logo.png?v=2"
          alt="Vio"
          className="h-20 w-20 sm:h-24 sm:w-24 object-contain mb-5"
        />

        <div className="flex items-center gap-2">
          <div className="w-28 h-[3px] rounded-full bg-[var(--ink-faint)] overflow-hidden">
            <div className="h-full w-1/2 rounded-full bg-[#155EEF] animate-[progress_950ms_cubic-bezier(0.22,1,0.36,1)_infinite]" />
          </div>
        </div>
      </div>

      <div className="absolute bottom-8 inset-x-0 flex justify-center">
        <span className="text-[12px] font-semibold tracking-tight text-[var(--ink-medium)]">
          Vio streaming
        </span>
      </div>
    </div>
  );
};
