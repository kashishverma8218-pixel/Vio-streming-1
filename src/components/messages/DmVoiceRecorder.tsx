import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Mic, Pause, Play, RefreshCw, Send, Square, Trash2 } from 'lucide-react';
import {
  MicPermissionErrorDetail,
  classifyMicPermissionError,
  formatRecordingSeconds,
} from './dmUiHelpers';
import { normalizeVoiceDurationSec } from '../../services/dmVoiceStore';

const MAX_RECORDING_SECONDS = 120;
const PLAYBACK_SPEEDS = [1, 1.5, 2] as const;
type PlaybackSpeed = (typeof PLAYBACK_SPEEDS)[number];
type MicPermState = 'granted' | 'prompt' | 'denied' | 'unknown';

interface DmVoiceRecorderProps {
  disabled?: boolean;
  onCancel: () => void;
  onSendAudio: (
    blob: Blob,
    durationSec: number,
    mimeType: string,
    clientId?: string
  ) => Promise<{ ok: boolean; error?: string; retryable?: boolean }>;
  uploadProgress?: number | null;
  onDiscardDraft?: (clientId: string) => void;
  autoStart?: boolean;
}

function pickSupportedAudioMime(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  for (const type of candidates) {
    if (MediaRecorder.isTypeSupported(type)) return type;
  }
  return '';
}

async function queryMicrophonePermissionState(): Promise<MicPermState> {
  if (typeof navigator === 'undefined' || !navigator.permissions?.query) {
    return 'unknown';
  }
  try {
    const status = await navigator.permissions.query({ name: 'microphone' as PermissionName });
    if (status.state === 'granted' || status.state === 'prompt' || status.state === 'denied') {
      return status.state;
    }
    return 'unknown';
  } catch {
    // Android WebView / older browsers throw TypeError for 'microphone' permission query.
    return 'unknown';
  }
}

function checkRecordingSupport(): MicPermissionErrorDetail | null {
  if (typeof window !== 'undefined' && window.isSecureContext === false) {
    return classifyMicPermissionError({ name: 'SecurityError' });
  }
  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.getUserMedia !== 'function' ||
    typeof MediaRecorder === 'undefined'
  ) {
    return classifyMicPermissionError({ name: 'UnsupportedBrowserError' });
  }
  return null;
}

export const DmVoiceRecorder: React.FC<DmVoiceRecorderProps> = ({
  disabled = false,
  onCancel,
  onSendAudio,
  uploadProgress = null,
  onDiscardDraft,
  autoStart = false,
}) => {
  const [phase, setPhase] = useState<
    'checking' | 'permission' | 'starting' | 'recording' | 'paused' | 'preview' | 'error'
  >('checking');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [waveformSamples, setWaveformSamples] = useState<number[]>(() => Array(28).fill(0.18));
  const [previewBars, setPreviewBars] = useState<number[]>(() => Array(28).fill(0.22));
  const [errorDetail, setErrorDetail] = useState<MicPermissionErrorDetail | null>(null);
  const [uploadError, setUploadError] = useState('');
  const [uploadRetryable, setUploadRetryable] = useState(true);
  const [sending, setSending] = useState(false);

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewBlob, setPreviewBlob] = useState<Blob | null>(null);
  const [previewMime, setPreviewMime] = useState('audio/webm');
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [previewTime, setPreviewTime] = useState(0);
  const [previewDuration, setPreviewDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState<PlaybackSpeed>(1);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const mountedRef = useRef(true);
  const peakHistoryRef = useRef<number[]>([]);
  const discardOnStopRef = useRef(false);
  const elapsedSecRef = useRef(0);
  const requestInFlightRef = useRef(false);
  const permissionAttemptsRef = useRef(0);
  const permStatusRef = useRef<PermissionStatus | null>(null);
  const voiceClientIdRef = useRef<string>('');

  const stopTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const stopMeter = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    analyserRef.current = null;
  }, []);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // ignore track stop error
        }
      });
      streamRef.current = null;
    }
  }, []);

  const revokePreview = useCallback(() => {
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
    }
    setPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setPreviewBlob(null);
    setPreviewPlaying(false);
    setPreviewTime(0);
    setUploadError('');
    setUploadRetryable(true);
    voiceClientIdRef.current = '';
  }, []);

  const buildPreviewBars = useCallback((): number[] => {
    const src = peakHistoryRef.current;
    if (src.length >= 6) {
      return Array.from({ length: 28 }, (_, i) => {
        const idx = Math.floor((i / 28) * src.length);
        return Math.max(0.16, Math.min(1, src[idx] || 0.25));
      });
    }
    return Array.from({ length: 28 }, (_, i) => 0.22 + ((i * 17) % 5) * 0.12);
  }, []);

  const startTimer = useCallback(() => {
    stopTimer();
    timerRef.current = window.setInterval(() => {
      const next = elapsedSecRef.current + 1;
      elapsedSecRef.current = next;
      setElapsedSec(next);
      if (next >= MAX_RECORDING_SECONDS) {
        if (recorderRef.current && recorderRef.current.state !== 'inactive') {
          try {
            recorderRef.current.stop();
          } catch {
            // ignore
          }
        }
      }
    }, 1000);
  }, [stopTimer]);

  const startMeter = useCallback(
    (stream: MediaStream) => {
      stopMeter();
      try {
        const AudioContextCtor =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioContextCtor) return;
        const ctx = new AudioContextCtor();
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 64;
        analyser.smoothingTimeConstant = 0.65;
        source.connect(analyser);
        audioCtxRef.current = ctx;
        analyserRef.current = analyser;
        const data = new Uint8Array(analyser.frequencyBinCount);
        let lastPush = 0;

        const tick = (ts: number) => {
          if (!mountedRef.current || !analyserRef.current) return;
          if (recorderRef.current?.state === 'recording' && ts - lastPush > 90) {
            lastPush = ts;
            analyserRef.current.getByteFrequencyData(data);
            let sum = 0;
            for (let i = 0; i < data.length; i += 1) sum += data[i];
            const avg = sum / (data.length * 255);
            const normalized = Math.max(0.14, Math.min(1, avg * 2.4));
            peakHistoryRef.current.push(normalized);
            if (peakHistoryRef.current.length > 200) {
              peakHistoryRef.current.shift();
            }
            setWaveformSamples((prev) => [...prev.slice(1), normalized]);
          }
          rafRef.current = window.requestAnimationFrame(tick);
        };
        rafRef.current = window.requestAnimationFrame(tick);
      } catch {
        // Fallback: static subtle bars while recording
      }
    },
    [stopMeter]
  );

  const startRecording = useCallback(async () => {
    if (disabled || requestInFlightRef.current) return;
    setErrorDetail(null);
    setUploadError('');
    setUploadRetryable(true);

    const supportError = checkRecordingSupport();
    if (supportError) {
      setErrorDetail(supportError);
      setPhase('error');
      return;
    }

    requestInFlightRef.current = true;
    setPhase('starting');
    discardOnStopRef.current = false;
    peakHistoryRef.current = [];
    chunksRef.current = [];
    elapsedSecRef.current = 0;
    setElapsedSec(0);
    setWaveformSamples(Array(28).fill(0.18));

    let acquiredStream: MediaStream | null = null;
    try {
      acquiredStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mountedRef.current || discardOnStopRef.current) {
        acquiredStream.getTracks().forEach((t) => {
          try {
            t.stop();
          } catch {
            // ignore
          }
        });
        return;
      }

      permissionAttemptsRef.current = 0;
      streamRef.current = acquiredStream;

      const mimeType = pickSupportedAudioMime();
      let recorder: MediaRecorder;
      try {
        recorder = mimeType
          ? new MediaRecorder(acquiredStream, { mimeType })
          : new MediaRecorder(acquiredStream);
      } catch {
        recorder = new MediaRecorder(acquiredStream);
      }
      recorderRef.current = recorder;

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onstop = () => {
        stopTimer();
        stopMeter();
        stopStream();
        if (!mountedRef.current || discardOnStopRef.current) {
          chunksRef.current = [];
          return;
        }
        const rawMime = recorder.mimeType || mimeType || 'audio/webm';
        const cleanMime = rawMime.split(';')[0].trim() || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: cleanMime });
        chunksRef.current = [];
        if (blob.size <= 0) {
          setErrorDetail(classifyMicPermissionError({ name: 'EmptyAudioError' }));
          setPhase('error');
          return;
        }
        const url = URL.createObjectURL(blob);
        voiceClientIdRef.current = `voice_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        setPreviewBars(buildPreviewBars());
        setPreviewMime(cleanMime);
        setPreviewBlob(blob);
        setPreviewUrl(url);
        setPreviewPlaying(false);
        setPreviewTime(0);
        setPreviewDuration(normalizeVoiceDurationSec(null, elapsedSecRef.current));
        setPhase('preview');
      };

      recorder.onerror = () => {
        stopTimer();
        stopMeter();
        stopStream();
        if (!mountedRef.current) return;
        setErrorDetail(
          classifyMicPermissionError(new Error('Recording was interrupted. Please try again.'), {
            attemptCount: permissionAttemptsRef.current,
          })
        );
        setPhase('error');
      };

      recorder.start(250);
      startTimer();
      startMeter(acquiredStream);
      setPhase('recording');
    } catch (err) {
      if (acquiredStream) {
        acquiredStream.getTracks().forEach((t) => {
          try {
            t.stop();
          } catch {
            // ignore
          }
        });
      }
      stopTimer();
      stopMeter();
      stopStream();
      if (!mountedRef.current) return;

      permissionAttemptsRef.current += 1;
      const latestPermState = await queryMicrophonePermissionState();
      if (!mountedRef.current) return;

      setErrorDetail(
        classifyMicPermissionError(err, {
          permissionState: latestPermState,
          attemptCount: permissionAttemptsRef.current,
        })
      );
      setPhase('error');
    } finally {
      requestInFlightRef.current = false;
    }
  }, [buildPreviewBars, disabled, startMeter, startTimer, stopMeter, stopStream, stopTimer]);

  const checkPermissionAndPrepare = useCallback(async () => {
    const supportError = checkRecordingSupport();
    if (supportError) {
      setErrorDetail(supportError);
      setPhase('error');
      return;
    }

    const state = await queryMicrophonePermissionState();
    if (!mountedRef.current) return;

    if (state === 'denied') {
      setErrorDetail(
        classifyMicPermissionError(
          { name: 'NotAllowedError', message: 'Permission denied' },
          { permissionState: 'denied', attemptCount: Math.max(1, permissionAttemptsRef.current) }
        )
      );
      setPhase('error');
      return;
    }

    if (state === 'granted' || autoStart) {
      void startRecording();
      return;
    }

    setErrorDetail(null);
    setPhase('permission');
  }, [autoStart, startRecording]);

  useEffect(() => {
    mountedRef.current = true;
    void checkPermissionAndPrepare();

    // Observe permission state changes if supported (so enabling mic in Settings updates UI cleanly without looping).
    if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'microphone' as PermissionName })
        .then((status) => {
          if (!mountedRef.current) return;
          permStatusRef.current = status;
          status.onchange = () => {
            if (!mountedRef.current) return;
            if (status.state === 'granted') {
              permissionAttemptsRef.current = 0;
              setErrorDetail(null);
              setPhase((prev) => (prev === 'error' || prev === 'permission' ? 'permission' : prev));
            } else if (status.state === 'denied') {
              stopTimer();
              stopMeter();
              stopStream();
              setErrorDetail(
                classifyMicPermissionError(
                  { name: 'NotAllowedError', message: 'Permission denied' },
                  { permissionState: 'denied', attemptCount: 1 }
                )
              );
              setPhase('error');
            }
          };
        })
        .catch(() => {
          // Permissions API unsupported for microphone in this WebView.
        });
    }

    return () => {
      mountedRef.current = false;
      discardOnStopRef.current = true;
      if (permStatusRef.current) {
        permStatusRef.current.onchange = null;
        permStatusRef.current = null;
      }
      stopTimer();
      stopMeter();
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        try {
          recorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      stopStream();
      revokePreview();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (previewAudioRef.current) {
      previewAudioRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate, previewUrl]);

  const handlePauseOrResume = () => {
    const rec = recorderRef.current;
    if (!rec) return;
    try {
      if (rec.state === 'recording' && typeof rec.pause === 'function') {
        rec.pause();
        stopTimer();
        setPhase('paused');
      } else if (rec.state === 'paused' && typeof rec.resume === 'function') {
        rec.resume();
        startTimer();
        setPhase('recording');
      }
    } catch {
      // Some Android WebViews throw InvalidStateError if pause/resume is unsupported mid-chunk.
    }
  };

  const handleStopToPreview = () => {
    const rec = recorderRef.current;
    if (!rec) return;
    setPreviewDuration(Math.max(1, elapsedSecRef.current));
    if (rec.state !== 'inactive') {
      try {
        rec.stop();
      } catch {
        stopTimer();
        stopMeter();
        stopStream();
      }
    }
  };

  const handleDiscard = () => {
    discardOnStopRef.current = true;
    const discardedClientId = voiceClientIdRef.current;
    stopTimer();
    stopMeter();
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try {
        recorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    stopStream();
    revokePreview();
    if (discardedClientId) {
      onDiscardDraft?.(discardedClientId);
    }
    onCancel();
  };

  const handleRetryFromError = async () => {
    if (requestInFlightRef.current) return;
    const supportError = checkRecordingSupport();
    if (supportError) {
      setErrorDetail(supportError);
      setPhase('error');
      return;
    }
    // Check current permission state first instead of blindly spamming getUserMedia when blocked.
    const latestState = await queryMicrophonePermissionState();
    if (!mountedRef.current) return;
    if (latestState === 'denied') {
      permissionAttemptsRef.current += 1;
      setErrorDetail(
        classifyMicPermissionError(
          { name: 'NotAllowedError', message: 'Permission denied' },
          { permissionState: 'denied', attemptCount: permissionAttemptsRef.current }
        )
      );
      setPhase('error');
      return;
    }
    void startRecording();
  };

  const togglePreviewPlay = () => {
    const el = previewAudioRef.current;
    if (!el || !previewUrl) return;
    if (el.paused) {
      el.playbackRate = playbackRate;
      void el.play().catch(() => {
        setPreviewPlaying(false);
      });
    } else {
      el.pause();
    }
  };

  const cycleSpeed = () => {
    setPlaybackRate((prev) => {
      const idx = PLAYBACK_SPEEDS.indexOf(prev);
      return PLAYBACK_SPEEDS[(idx + 1) % PLAYBACK_SPEEDS.length];
    });
  };

  const handleSend = async () => {
    if (!previewBlob || sending) return;
    setSending(true);
    setUploadError('');
    try {
      const duration = normalizeVoiceDurationSec(previewDuration, elapsedSecRef.current);
      if (!voiceClientIdRef.current) {
        voiceClientIdRef.current = `voice_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      }
      const res = await onSendAudio(previewBlob, duration, previewMime, voiceClientIdRef.current);
      if (!mountedRef.current) return;
      if (res.ok) {
        revokePreview();
        onCancel();
      } else {
        setUploadRetryable(res.retryable !== false);
        setUploadError(
          res.error ||
            'Voice message upload failed. Your recording is kept safely on this device so you can preview or retry.'
        );
      }
    } finally {
      if (mountedRef.current) setSending(false);
    }
  };

  const progressRatio =
    previewDuration > 0 ? Math.max(0, Math.min(1, previewTime / previewDuration)) : 0;

  if (phase === 'checking') {
    return (
      <div
        data-no-swipe="true"
        className="w-full rounded-2xl border border-[#155EEF]/25 bg-[#155EEF]/8 px-3 py-2.5 flex items-center justify-between gap-2 text-xs text-[var(--ink-medium)]"
      >
        <span className="flex items-center gap-2 min-w-0">
          <Mic className="h-4 w-4 text-[#155EEF] animate-pulse shrink-0" />
          <span>Checking microphone availability…</span>
        </span>
        <button
          type="button"
          onClick={handleDiscard}
          className="rounded-lg px-2.5 py-1 text-[11px] font-semibold text-[var(--ink-medium)] hover:bg-[var(--card-hover)] cursor-pointer shrink-0"
        >
          Cancel
        </button>
      </div>
    );
  }

  if (phase === 'permission') {
    return (
      <div
        data-no-swipe="true"
        className="w-full rounded-2xl border border-[#155EEF]/30 bg-[#155EEF]/8 px-3 py-2.5 flex items-start gap-2.5"
      >
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#155EEF] text-white mt-0.5">
          <Mic className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1 space-y-2">
          <div>
            <p className="text-xs font-semibold text-[var(--ink)]">Allow microphone to record</p>
            <p className="text-[11px] text-[var(--ink-medium)] leading-snug mt-0.5">
              VIO Streaming needs microphone access only while you record a voice note. You can
              preview and discard it before sending.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={disabled}
              onClick={() => void startRecording()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#155EEF] hover:bg-[#1049C6] px-3 py-1.5 text-[11px] font-semibold text-white disabled:opacity-50 cursor-pointer"
            >
              <Mic className="h-3.5 w-3.5" /> Allow &amp; Record
            </button>
            <button
              type="button"
              onClick={handleDiscard}
              className="rounded-lg px-2.5 py-1.5 text-[11px] font-semibold text-[var(--ink-medium)] hover:bg-[var(--card-hover)] cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (phase === 'error' && errorDetail) {
    return (
      <div
        data-no-swipe="true"
        className="w-full rounded-2xl border border-rose-500/30 bg-rose-500/8 px-3 py-2.5 flex items-start gap-2.5"
      >
        <AlertCircle className="h-4 w-4 text-rose-500 shrink-0 mt-0.5" />
        <div className="min-w-0 flex-1 space-y-1.5">
          <p className="text-xs font-semibold text-[var(--ink)]">{errorDetail.title}</p>
          <p className="text-[11px] text-[var(--ink-medium)] leading-snug break-words">
            {errorDetail.message}
          </p>
          {errorDetail.showSettingsHint && !errorDetail.canRetry && (
            <p className="text-[11px] text-rose-600 dark:text-rose-300 leading-snug">
              Repeated attempts were paused. Enable Microphone in Android App info or browser Site
              settings, then reopen the recorder.
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            {errorDetail.canRetry && (
              <button
                type="button"
                onClick={() => void handleRetryFromError()}
                className="inline-flex items-center gap-1 rounded-lg bg-[#155EEF] hover:bg-[#1049C6] px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
              >
                <RefreshCw className="h-3 w-3" /> Retry
              </button>
            )}
            <button
              type="button"
              onClick={handleDiscard}
              className="rounded-lg px-2.5 py-1 text-[11px] font-semibold text-[var(--ink-medium)] hover:bg-[var(--card-hover)] cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (phase === 'preview' && previewUrl) {
    return (
      <div data-no-swipe="true" className="w-full space-y-2">
        <audio
          ref={previewAudioRef}
          src={previewUrl}
          preload="metadata"
          onPlay={() => setPreviewPlaying(true)}
          onPause={() => setPreviewPlaying(false)}
          onEnded={() => {
            setPreviewPlaying(false);
            setPreviewTime(0);
          }}
          onLoadedMetadata={(e) => {
            const d = e.currentTarget.duration;
            if (Number.isFinite(d) && d > 0) {
              setPreviewDuration(d);
            } else {
              setPreviewDuration((prev) => normalizeVoiceDurationSec(prev, elapsedSecRef.current));
            }
          }}
          onTimeUpdate={(e) => setPreviewTime(e.currentTarget.currentTime)}
        />
        <div className="flex items-center gap-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface)] px-2.5 py-1.5">
          <button
            type="button"
            onClick={handleDiscard}
            aria-label="Discard voice recording"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-rose-500 hover:bg-rose-500/12 cursor-pointer"
          >
            <Trash2 className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={togglePreviewPlay}
            aria-label={previewPlaying ? 'Pause voice preview' : 'Play voice preview'}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#155EEF] text-white cursor-pointer"
          >
            {previewPlaying ? (
              <Pause className="h-3.5 w-3.5 fill-current" />
            ) : (
              <Play className="h-3.5 w-3.5 fill-current ml-0.5" />
            )}
          </button>

          <div
            className="flex-1 min-w-0 flex items-center gap-[2px] h-7 cursor-pointer"
            onClick={(e) => {
              const el = previewAudioRef.current;
              if (!el || previewDuration <= 0) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
              el.currentTime = ratio * previewDuration;
              setPreviewTime(el.currentTime);
            }}
            aria-label="Seek voice preview"
          >
            {previewBars.map((bar, idx) => {
              const active = idx / previewBars.length <= progressRatio;
              const heightPct = Math.round(20 + bar * 78);
              return (
                <span
                  key={idx}
                  className={`flex-1 rounded-full transition-colors ${
                    active ? 'bg-[#155EEF] dark:bg-[#00CFE8]' : 'bg-[var(--ink-faint)]/45'
                  }`}
                  style={{ height: `${heightPct}%` }}
                />
              );
            })}
          </div>

          <span className="text-[11px] font-semibold tabular-nums text-[var(--ink-medium)] shrink-0">
            {formatRecordingSeconds(previewPlaying ? previewTime : previewDuration || elapsedSec)}
          </span>

          <button
            type="button"
            onClick={cycleSpeed}
            aria-label={`Change preview playback speed, currently ${playbackRate}x`}
            className="rounded-lg bg-[var(--surface-elevated)] border border-[var(--border-subtle)] px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-[var(--ink)] shrink-0 cursor-pointer"
          >
            {playbackRate}x
          </button>

          <button
            type="button"
            disabled={sending || disabled}
            onClick={() => void handleSend()}
            title={
              uploadError
                ? 'Retry sending voice message'
                : 'Send voice message'
            }
            aria-label={
              uploadError
                ? 'Retry sending voice message'
                : 'Send voice message'
            }
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#155EEF] hover:bg-[#1049C6] text-white disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
          >
            {sending ? (
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
            ) : uploadError ? (
              <RefreshCw className="h-3.5 w-3.5" />
            ) : (
              <Send className="h-3.5 w-3.5" />
            )}
          </button>
        </div>

        {sending && (
          <div className="rounded-xl border border-[#155EEF]/25 bg-[#155EEF]/8 px-3 py-1.5 space-y-1">
            <div className="flex items-center justify-between text-[11px] font-semibold text-[var(--ink)]">
              <span>Uploading voice message…</span>
              <span className="tabular-nums">
                {uploadProgress !== null && Number.isFinite(uploadProgress)
                  ? `${Math.max(0, Math.min(100, Math.round(uploadProgress)))}%`
                  : '…'}
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--ink-faint)]/25">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#155EEF] to-[#00CFE8] transition-all duration-150"
                style={{
                  width: `${
                    uploadProgress !== null && Number.isFinite(uploadProgress)
                      ? Math.max(8, Math.min(100, Math.round(uploadProgress)))
                      : 35
                  }%`,
                }}
              />
            </div>
          </div>
        )}

        {uploadError && !sending && (
          <div className="flex items-start gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11px] text-[var(--ink)] leading-snug">
            <AlertCircle className="h-3.5 w-3.5 text-amber-500 shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1 space-y-1">
              <p className="font-semibold text-amber-700 dark:text-amber-300">
                {uploadRetryable ? 'Upload failed — saved locally' : 'Cloud upload unavailable — saved locally'}
              </p>
              <p className="break-words">{uploadError}</p>
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <button
                  type="button"
                  disabled={sending || disabled}
                  onClick={() => void handleSend()}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#155EEF] hover:bg-[#1049C6] px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className="h-3 w-3" /> Retry
                </button>
                <button
                  type="button"
                  onClick={onCancel}
                  className="rounded-lg px-2 py-1 text-[11px] font-semibold text-[var(--ink-medium)] hover:bg-[var(--card-hover)] cursor-pointer"
                >
                  Keep for later
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  const isPaused = phase === 'paused';
  const canPauseResume =
    typeof recorderRef.current?.pause === 'function' &&
    typeof recorderRef.current?.resume === 'function';

  return (
    <div
      data-no-swipe="true"
      className="w-full flex items-center gap-2 rounded-2xl border border-[#155EEF]/35 bg-[#155EEF]/8 px-2.5 py-1.5"
    >
      <button
        type="button"
        onClick={handleDiscard}
        aria-label="Cancel voice recording"
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-rose-500 hover:bg-rose-500/12 cursor-pointer"
      >
        <Trash2 className="h-4 w-4" />
      </button>

      <span className="flex items-center gap-1.5 shrink-0">
        <span
          className={`h-2.5 w-2.5 rounded-full ${
            phase === 'starting'
              ? 'bg-[#155EEF] animate-pulse'
              : isPaused
              ? 'bg-amber-500'
              : 'bg-rose-500 animate-pulse'
          }`}
        />
        <span className="text-xs font-bold tabular-nums text-[var(--ink)] min-w-[38px]">
          {formatRecordingSeconds(elapsedSec)}
        </span>
      </span>

      <div className="flex-1 min-w-0 flex items-center gap-[2px] h-7 overflow-hidden">
        {phase === 'starting' ? (
          <span className="flex items-center gap-1.5 text-[11px] text-[var(--ink-medium)] truncate">
            <Mic className="h-3.5 w-3.5 animate-pulse shrink-0" />
            Waiting for permission…
          </span>
        ) : (
          waveformSamples.map((bar, idx) => (
            <span
              key={idx}
              className={`flex-1 rounded-full transition-all duration-100 ${
                isPaused ? 'bg-amber-500/60' : 'bg-[#155EEF] dark:bg-[#00CFE8]'
              }`}
              style={{ height: `${Math.round(18 + bar * 80)}%` }}
            />
          ))
        )}
      </div>

      {canPauseResume && phase !== 'starting' && (
        <button
          type="button"
          onClick={handlePauseOrResume}
          aria-label={isPaused ? 'Resume recording' : 'Pause recording'}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--surface-elevated)] border border-[var(--border-subtle)] text-[var(--ink)] hover:bg-[var(--card-hover)] cursor-pointer"
        >
          {isPaused ? (
            <Mic className="h-3.5 w-3.5 text-rose-500" />
          ) : (
            <Pause className="h-3.5 w-3.5" />
          )}
        </button>
      )}

      <button
        type="button"
        disabled={phase === 'starting'}
        onClick={handleStopToPreview}
        aria-label="Stop and preview voice message"
        className="flex h-8 items-center gap-1 rounded-full bg-[#155EEF] hover:bg-[#1049C6] px-2.5 text-[11px] font-bold text-white disabled:opacity-50 cursor-pointer shrink-0"
      >
        <Square className="h-3 w-3 fill-current" />
        <span>Stop</span>
      </button>
    </div>
  );
};
