import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Camera,
  FolderOpen,
  Loader2,
  Mic,
  MicOff,
  RefreshCw,
  ShieldAlert,
  Square,
  Video,
} from 'lucide-react';
import { describeMediaPermissionError } from '../../utils/swipeNav';

interface StoryCameraPaneProps {
  isActive: boolean;
  isSignedIn: boolean;
  onBackToHome: () => void;
  onCaptureFile: (file: File) => void;
  onOpenAuth: () => void;
}

const MAX_STORY_RECORD_SEC = 15;

export const StoryCameraPane: React.FC<StoryCameraPaneProps> = ({
  isActive,
  isSignedIn,
  onBackToHome,
  onCaptureFile,
  onOpenAuth,
}) => {
  const [facing, setFacing] = useState<'user' | 'environment'>('environment');
  const [micEnabled, setMicEnabled] = useState(true);
  const [mode, setMode] = useState<'photo' | 'video'>('photo');
  const [cameraReady, setCameraReady] = useState(false);
  const [starting, setStarting] = useState(false);
  const [permissionError, setPermissionError] = useState<string | null>(null);
  const [micNotice, setMicNotice] = useState<string | null>(null);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<number | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);

  const stopStream = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try {
        recorderRef.current.stop();
      } catch {
        // ignore stop errors
      }
    }
    recorderRef.current = null;
    setRecording(false);
    setRecordSeconds(0);
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraReady(false);
    setStarting(false);
  }, []);

  const startCamera = useCallback(async () => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setPermissionError(
        'Live camera is not supported in this browser. Tap Gallery below to pick a photo or video.'
      );
      return;
    }
    stopStream();
    setPermissionError(null);
    setMicNotice(null);
    setStorageError(null);
    setStarting(true);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: facing,
          width: { ideal: 1080 },
          height: { ideal: 1920 },
        },
        audio: micEnabled,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      setCameraReady(true);
    } catch (err) {
      // If mic caused the denial, fall back cleanly to camera-only and inform user clearly
      if (micEnabled) {
        try {
          const videoOnly = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: facing,
              width: { ideal: 1080 },
              height: { ideal: 1920 },
            },
            audio: false,
          });
          streamRef.current = videoOnly;
          if (videoRef.current) {
            videoRef.current.srcObject = videoOnly;
            await videoRef.current.play().catch(() => {});
          }
          setMicEnabled(false);
          setCameraReady(true);
          setMicNotice(describeMediaPermissionError(err, 'microphone'));
          return;
        } catch (camOnlyErr) {
          setPermissionError(describeMediaPermissionError(camOnlyErr, 'camera-mic'));
          return;
        }
      }
      setPermissionError(describeMediaPermissionError(err, 'camera'));
    } finally {
      setStarting(false);
    }
  }, [facing, micEnabled, stopStream]);

  useEffect(() => {
    if (isActive) {
      void startCamera();
    } else {
      stopStream();
    }
    return () => {
      stopStream();
    };
  }, [isActive, startCamera, stopStream]);

  const handleCapturePhoto = () => {
    if (!isSignedIn) {
      onOpenAuth();
      return;
    }
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) {
      setPermissionError('Camera is not ready yet. Please wait a second or tap Retry.');
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    if (facing === 'user') {
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const file = new File([blob], `vio-story-${Date.now()}.jpg`, { type: 'image/jpeg' });
        stopStream();
        onCaptureFile(file);
      },
      'image/jpeg',
      0.92
    );
  };

  const handleToggleVideoRecord = () => {
    if (!isSignedIn) {
      onOpenAuth();
      return;
    }
    if (recording) {
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
      if (timerRef.current !== null) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      setRecording(false);
      return;
    }
    const stream = streamRef.current;
    if (!stream || typeof MediaRecorder === 'undefined') {
      setPermissionError('Video recording is not supported on this browser. Please choose a clip from Gallery.');
      return;
    }
    chunksRef.current = [];
    setRecordSeconds(0);
    const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus')
      ? 'video/webm;codecs=vp8,opus'
      : MediaRecorder.isTypeSupported('video/mp4')
      ? 'video/mp4'
      : '';
    try {
      const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      recorderRef.current = recorder;
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        const rawMime = (recorder.mimeType || mime || 'video/webm').split(';')[0].trim().toLowerCase();
        const baseMime = rawMime.includes('mp4')
          ? 'video/mp4'
          : rawMime.includes('quicktime')
          ? 'video/quicktime'
          : 'video/webm';
        const ext = baseMime === 'video/mp4' ? 'mp4' : baseMime === 'video/quicktime' ? 'mov' : 'webm';
        const blob = new Blob(chunksRef.current, { type: baseMime });
        if (blob.size > 0) {
          const file = new File([blob], `vio-story-${Date.now()}.${ext}`, { type: baseMime });
          stopStream();
          onCaptureFile(file);
        }
      };
      recorder.start(300);
      setRecording(true);
      timerRef.current = window.setInterval(() => {
        setRecordSeconds((prev) => {
          const next = prev + 1;
          if (next >= MAX_STORY_RECORD_SEC) {
            if (recorderRef.current && recorderRef.current.state !== 'inactive') {
              recorderRef.current.stop();
            }
            if (timerRef.current !== null) {
              window.clearInterval(timerRef.current);
              timerRef.current = null;
            }
            setRecording(false);
          }
          return next;
        });
      }, 1000);
    } catch (err) {
      setPermissionError(describeMediaPermissionError(err, 'camera-mic'));
    }
  };

  const handleOpenGallery = () => {
    setStorageError(null);
    try {
      galleryInputRef.current?.click();
    } catch (err) {
      setStorageError(describeMediaPermissionError(err, 'storage'));
    }
  };

  const handleGalleryFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0];
    e.target.value = '';
    if (!picked) return;
    if (!isSignedIn) {
      onOpenAuth();
      return;
    }
    stopStream();
    onCaptureFile(picked);
  };

  return (
    <div className="relative h-full w-full bg-[#080D1C] text-white flex flex-col overflow-hidden overscroll-none select-none">
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*,video/mp4,video/quicktime,video/webm,video/x-m4v"
        onChange={handleGalleryFileChange}
        className="hidden"
      />

      {/* 1. Dedicated Top Bar (always below fixed VIO Header, never overlapped) */}
      <div className="relative z-20 shrink-0 flex items-center justify-between px-4 py-2 bg-[#080D1C] border-b border-white/10">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="text-[14px] font-semibold tracking-tight text-white">
            Camera
          </span>
          {recording && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-600 px-2.5 py-0.5 text-[11px] font-mono font-semibold tabular-nums text-white">
              <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" />
              {recordSeconds}s / {MAX_STORY_RECORD_SEC}s
            </span>
          )}
        </div>

        <button
          type="button"
          data-no-swipe="true"
          onClick={onBackToHome}
          className="inline-flex items-center gap-1 min-h-[34px] rounded-full px-2.5 text-[13px] font-medium text-white/90 hover:text-white hover:bg-white/10 shrink-0 cursor-pointer transition-colors"
        >
          <span>Home</span>
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>

      {/* 2. Bounded Camera Preview Area (strictly fills space between Top Bar and Controls) */}
      <div className="relative flex-1 min-h-0 w-full overflow-hidden bg-black">
        <video
          ref={videoRef}
          autoPlay
          muted
          playsInline
          className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-200 ${
            cameraReady ? 'opacity-100' : 'opacity-0'
          } ${facing === 'user' ? 'scale-x-[-1]' : ''}`}
        />

        {/* Microphone-only fallback notice */}
        {micNotice && cameraReady && (
          <div className="absolute top-2.5 inset-x-3 z-20 flex items-start gap-2 rounded-xl bg-amber-500/25 border border-amber-400/40 backdrop-blur-md px-3 py-2 text-[11px] text-amber-100">
            <AlertCircle className="h-4 w-4 text-amber-300 shrink-0 mt-0.5" />
            <span>{micNotice} Recording continues without audio.</span>
          </div>
        )}

        {/* Storage Error Banner */}
        {storageError && (
          <div className="absolute bottom-2.5 inset-x-3 z-20 flex items-start gap-2 rounded-xl bg-rose-500/30 border border-rose-400/45 backdrop-blur-md px-3 py-2 text-[11px] text-rose-100">
            <ShieldAlert className="h-4 w-4 text-rose-300 shrink-0 mt-0.5" />
            <span>{storageError}</span>
          </div>
        )}

        {/* Loading / Permission Denied State */}
        {(!cameraReady || permissionError) && (
          <div className="relative z-10 h-full w-full flex flex-col items-center justify-center px-6 text-center bg-[#080D1C]">
            {starting ? (
              <>
                <Loader2 className="h-9 w-9 animate-spin text-[#00CFE8] mb-3" />
                <p className="text-sm font-semibold">Opening camera...</p>
                <p className="text-xs text-white/65 mt-1">
                  Please allow camera &amp; microphone permission if prompted.
                </p>
              </>
            ) : (
              <div className="max-w-xs space-y-3.5">
                <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-rose-500/20 border border-rose-400/40">
                  <ShieldAlert className="h-7 w-7 text-rose-300" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-sm font-bold">Camera Permission Needed</h3>
                  <p className="text-xs text-white/80 leading-relaxed">
                    {permissionError || 'Allow camera & microphone access to capture Stories directly.'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-0.5">
                  <button
                    type="button"
                    data-no-swipe="true"
                    onClick={() => void startCamera()}
                    className="inline-flex items-center gap-1.5 rounded-full bg-white text-[#080D1C] px-4 py-2 text-xs font-bold cursor-pointer"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>Retry</span>
                  </button>
                  <button
                    type="button"
                    data-no-swipe="true"
                    onClick={handleOpenGallery}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#155EEF] text-white px-4 py-2 text-xs font-bold cursor-pointer"
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                    <span>Open Gallery</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 3. Dedicated Bottom Controls Bar (always cleanly seated above MobileBottomNav) */}
      <div className="relative z-20 shrink-0 bg-[#080D1C] border-t border-white/10 px-4 pt-2.5 pb-3 space-y-2.5">
        {/* Mode Switcher: Photo / Video */}
        <div className="flex items-center justify-center gap-7 text-[13px] font-semibold">
          <button
            type="button"
            data-no-swipe="true"
            disabled={recording}
            onClick={() => setMode('photo')}
            className={`px-2 py-0.5 cursor-pointer transition-colors ${
              mode === 'photo' ? 'text-white' : 'text-white/50 hover:text-white/80'
            }`}
          >
            <span>Photo</span>
            {mode === 'photo' && (
              <span aria-hidden="true" className="block mx-auto mt-0.5 h-[2px] w-4 rounded-full bg-white" />
            )}
          </button>
          <button
            type="button"
            data-no-swipe="true"
            disabled={recording}
            onClick={() => setMode('video')}
            className={`px-2 py-0.5 cursor-pointer transition-colors ${
              mode === 'video' ? 'text-white' : 'text-white/50 hover:text-white/80'
            }`}
          >
            <span>Video</span>
            {mode === 'video' && (
              <span aria-hidden="true" className="block mx-auto mt-0.5 h-[2px] w-4 rounded-full bg-white" />
            )}
          </button>
        </div>

        {/* Action Row: Gallery | Shutter | Mic + Camera Switch */}
        <div className="flex items-center justify-between max-w-sm mx-auto">
          <div className="flex items-center gap-2 w-24 justify-start">
            <button
              type="button"
              data-no-swipe="true"
              onClick={handleOpenGallery}
              aria-label="Choose from gallery"
              className="flex h-11 w-11 items-center justify-center rounded-full bg-white/12 hover:bg-white/20 text-white cursor-pointer transition-colors"
            >
              <FolderOpen className="h-5 w-5" />
            </button>
          </div>

          {/* Center Shutter */}
          {mode === 'photo' ? (
            <button
              type="button"
              data-no-swipe="true"
              disabled={!cameraReady}
              onClick={handleCapturePhoto}
              aria-label="Capture photo"
              className="flex h-[64px] w-[64px] shrink-0 items-center justify-center rounded-full border-[3px] border-white p-1 disabled:opacity-40 active:scale-95 transition-transform cursor-pointer"
            >
              <span className="h-full w-full rounded-full bg-white" />
            </button>
          ) : (
            <button
              type="button"
              data-no-swipe="true"
              disabled={!cameraReady}
              onClick={handleToggleVideoRecord}
              aria-label={recording ? 'Stop recording' : 'Start video recording'}
              className="flex h-[64px] w-[64px] shrink-0 items-center justify-center rounded-full border-[3px] border-white p-1 disabled:opacity-40 active:scale-95 transition-transform cursor-pointer"
            >
              {recording ? (
                <Square className="h-5 w-5 fill-rose-500 text-rose-500" />
              ) : (
                <span className="h-full w-full rounded-full bg-rose-500" />
              )}
            </button>
          )}

          {/* Right Controls: Mic + Flip Camera */}
          <div className="flex items-center gap-2 w-24 justify-end">
            <button
              type="button"
              data-no-swipe="true"
              disabled={recording}
              onClick={() => setMicEnabled((m) => !m)}
              aria-label={micEnabled ? 'Mute mic' : 'Unmute mic'}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-white/12 hover:bg-white/20 text-white cursor-pointer disabled:opacity-40 transition-colors"
            >
              {micEnabled ? <Mic className="h-4 w-4" /> : <MicOff className="h-4 w-4 text-rose-300" />}
            </button>
            <button
              type="button"
              data-no-swipe="true"
              disabled={recording}
              onClick={() => setFacing((f) => (f === 'user' ? 'environment' : 'user'))}
              aria-label="Flip camera"
              className="flex h-10 w-10 items-center justify-center rounded-full bg-white/12 hover:bg-white/20 text-white cursor-pointer disabled:opacity-40 transition-colors"
            >
              <RefreshCw className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
