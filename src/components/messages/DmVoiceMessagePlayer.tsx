import React, { useMemo, useRef, useState } from 'react';
import { AlertCircle, Pause, Play, RefreshCw } from 'lucide-react';
import { isSafeMediaUrl } from '../../services/dmHelpers';
import { formatRecordingSeconds } from './dmUiHelpers';

const SPEEDS = [1, 1.5, 2] as const;
type Speed = (typeof SPEEDS)[number];

interface DmVoiceMessagePlayerProps {
  url?: string;
  durationSec?: number;
  seedKey: string;
  outgoing?: boolean;
  compact?: boolean;
}

function buildSeedBars(seedKey: string, count = 22): number[] {
  let hash = 2166136261;
  for (let i = 0; i < seedKey.length; i += 1) {
    hash ^= seedKey.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const bars: number[] = [];
  for (let i = 0; i < count; i += 1) {
    hash = Math.imul(hash ^ (i + 13), 16777619);
    const val = Math.abs(hash % 100) / 100;
    bars.push(0.22 + val * 0.72);
  }
  return bars;
}

export const DmVoiceMessagePlayer: React.FC<DmVoiceMessagePlayerProps> = ({
  url,
  durationSec,
  seedKey,
  outgoing = false,
  compact = false,
}) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState<number>(durationSec && durationSec > 0 ? durationSec : 0);
  const [speed, setSpeed] = useState<Speed>(1);
  const [loadError, setLoadError] = useState(false);
  const [playNotice, setPlayNotice] = useState('');

  const safeUrl = isSafeMediaUrl(url, true) ? url : null;
  const bars = useMemo(() => buildSeedBars(seedKey, compact ? 16 : 22), [seedKey, compact]);

  if (!safeUrl || loadError) {
    return (
      <div
        className={`flex items-center gap-2 text-[11px] ${
          outgoing ? 'text-white/90' : 'text-[var(--ink-medium)]'
        }`}
      >
        <AlertCircle className="h-3.5 w-3.5 shrink-0" />
        <span>Voice note unavailable</span>
        {safeUrl && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setLoadError(false);
              setPlayNotice('');
            }}
            aria-label="Retry loading voice message"
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold bg-white/15 hover:bg-white/25 cursor-pointer"
          >
            <RefreshCw className="h-3 w-3" /> Retry
          </button>
        )}
      </div>
    );
  }

  const progress = duration > 0 ? Math.max(0, Math.min(1, currentTime / duration)) : 0;

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el) return;
    setPlayNotice('');
    if (el.paused) {
      el.playbackRate = speed;
      void el.play().catch((err: unknown) => {
        setPlaying(false);
        const name =
          err && typeof err === 'object' && 'name' in err
            ? String((err as { name?: unknown }).name || '')
            : '';
        if (name === 'NotAllowedError') {
          setPlayNotice('Tap again to play');
        } else if (name !== 'AbortError') {
          setPlayNotice('Playback paused — tap to retry');
        }
      });
    } else {
      el.pause();
    }
  };

  const handleSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = audioRef.current;
    if (!el || duration <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    el.currentTime = ratio * duration;
    setCurrentTime(el.currentTime);
  };

  const cycleSpeed = () => {
    const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
    setSpeed(next);
    if (audioRef.current) {
      audioRef.current.playbackRate = next;
    }
  };

  return (
    <div
      data-no-swipe="true"
      className={`flex items-center gap-2 ${compact ? 'min-w-[168px]' : 'min-w-[205px] sm:min-w-[232px]'} max-w-full`}
    >
      <audio
        ref={audioRef}
        src={safeUrl}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setCurrentTime(0);
        }}
        onError={() => setLoadError(true)}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
        }}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
      />

      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          togglePlay();
        }}
        aria-label={playing ? 'Pause voice message' : 'Play voice message'}
        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors cursor-pointer ${
          outgoing
            ? 'bg-white/22 hover:bg-white/30 text-current'
            : 'bg-[#155EEF] hover:bg-[#1049C6] text-white'
        }`}
      >
        {playing ? (
          <Pause className="h-3.5 w-3.5 fill-current" />
        ) : (
          <Play className="h-3.5 w-3.5 fill-current ml-0.5" />
        )}
      </button>

      <div className="min-w-0 flex-1 space-y-1">
        <div
          role="slider"
          aria-label="Voice message playback position"
          aria-valuemin={0}
          aria-valuemax={Math.round(duration)}
          aria-valuenow={Math.round(currentTime)}
          tabIndex={0}
          onClick={(e) => {
            e.stopPropagation();
            handleSeek(e);
          }}
          className="flex items-center gap-[2px] h-6 cursor-pointer"
        >
          {bars.map((bar, idx) => {
            const active = idx / bars.length <= progress;
            return (
              <span
                key={idx}
                className={`flex-1 rounded-full transition-colors ${
                  outgoing
                    ? active
                      ? 'bg-current opacity-100'
                      : 'bg-current opacity-35'
                    : active
                    ? 'bg-[#155EEF] dark:bg-[#00CFE8]'
                    : 'bg-[var(--ink-faint)]/45'
                }`}
                style={{ height: `${Math.round(bar * 100)}%` }}
              />
            );
          })}
        </div>
        <div
          className={`flex items-center justify-between text-[10px] font-semibold tabular-nums ${
            outgoing ? 'opacity-85' : 'text-[var(--ink-medium)]'
          }`}
        >
          <span>{playNotice || formatRecordingSeconds(playing ? currentTime : duration)}</span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              cycleSpeed();
            }}
            aria-label={`Playback speed ${speed}x`}
            className={`rounded px-1.5 py-0.5 text-[10px] font-bold transition-colors cursor-pointer ${
              outgoing
                ? 'bg-white/20 hover:bg-white/30 text-current'
                : 'bg-[var(--surface-elevated)] border border-[var(--border-subtle)] text-[var(--ink)] hover:bg-[var(--card-hover)]'
            }`}
          >
            {speed}x
          </button>
        </div>
      </div>
    </div>
  );
};
