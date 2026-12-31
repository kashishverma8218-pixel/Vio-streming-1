/**
 * Pure Client-Side Video Size Shrinker (Zero Server, Zero FFmpeg Download)
 *
 * Uses native <video> + <canvas> + MediaRecorder to re-encode heavy phone videos
 * into compact WebM/MP4 clips directly on the user's device so more videos fit
 * inside the app's Local Vault and P2P transfers finish much faster.
 */

export type CompressionPresetId = 'balanced_720p' | 'saver_480p' | 'tiny_360p';

export interface CompressionPreset {
  id: CompressionPresetId;
  label: string;
  maxHeight: number;
  videoBitsPerSecond: number;
  audioBitsPerSecond: number;
  fps: number;
}

export const COMPRESSION_PRESETS: CompressionPreset[] = [
  {
    id: 'balanced_720p',
    label: '720p Balanced',
    maxHeight: 720,
    videoBitsPerSecond: 1_200_000,
    audioBitsPerSecond: 96_000,
    fps: 24,
  },
  {
    id: 'saver_480p',
    label: '480p Data Saver',
    maxHeight: 480,
    videoBitsPerSecond: 650_000,
    audioBitsPerSecond: 64_000,
    fps: 24,
  },
  {
    id: 'tiny_360p',
    label: '360p Ultra Small',
    maxHeight: 360,
    videoBitsPerSecond: 380_000,
    audioBitsPerSecond: 48_000,
    fps: 20,
  },
];

export interface CompressionResult {
  file: File;
  originalBytes: number;
  compressedBytes: number;
  savedPct: number;
  mimeType: string;
}

export function isClientCompressionSupported(): boolean {
  if (typeof window === 'undefined' || typeof MediaRecorder === 'undefined') {
    return false;
  }
  const canvas = document.createElement('canvas');
  return typeof canvas.captureStream === 'function';
}

function pickSupportedRecorderMime(): { mimeType: string; ext: string } {
  const candidates = [
    { mimeType: 'video/webm;codecs=vp9,opus', ext: '.webm' },
    { mimeType: 'video/webm;codecs=vp8,opus', ext: '.webm' },
    { mimeType: 'video/webm', ext: '.webm' },
    { mimeType: 'video/mp4', ext: '.mp4' },
  ];
  for (const c of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(c.mimeType)) {
        return c;
      }
    } catch {
      // continue
    }
  }
  return { mimeType: 'video/webm', ext: '.webm' };
}

export async function compressVideoClientSide(params: {
  file: File;
  preset: CompressionPreset;
  signal?: AbortSignal;
  onProgress?: (pct: number) => void;
}): Promise<CompressionResult> {
  const { file, preset, signal, onProgress } = params;

  if (!isClientCompressionSupported()) {
    throw new Error('On-device video compression is not supported in this browser/WebView.');
  }

  if (signal?.aborted) {
    throw new DOMException('Compression canceled', 'AbortError');
  }

  const objectUrl = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.src = objectUrl;
  video.playsInline = true;
  video.muted = false;
  video.volume = 0.001; // Keep audio track active on captureStream without loud speaker playback

  let rafId = 0;
  let recorder: MediaRecorder | null = null;
  let combinedStream: MediaStream | null = null;

  const cleanup = () => {
    if (rafId) cancelAnimationFrame(rafId);
    try {
      video.pause();
    } catch {
      // ignore
    }
    combinedStream?.getTracks().forEach((t) => t.stop());
    video.removeAttribute('src');
    try {
      video.load();
    } catch {
      // ignore
    }
    URL.revokeObjectURL(objectUrl);
  };

  try {
    await new Promise<void>((resolve, reject) => {
      const onLoaded = () => {
        video.removeEventListener('error', onErr);
        resolve();
      };
      const onErr = () => {
        video.removeEventListener('loadedmetadata', onLoaded);
        reject(new Error('Could not decode this video file on device.'));
      };
      video.addEventListener('loadedmetadata', onLoaded, { once: true });
      video.addEventListener('error', onErr, { once: true });
    });

    const srcW = video.videoWidth || 640;
    const srcH = video.videoHeight || 360;
    const scale = srcH > preset.maxHeight ? preset.maxHeight / srcH : 1;
    // Keep even dimensions for encoder compatibility
    const outW = Math.max(2, Math.floor((srcW * scale) / 2) * 2);
    const outH = Math.max(2, Math.floor((srcH * scale) / 2) * 2);

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Could not initialize canvas encoder.');
    }

    const canvasStream = canvas.captureStream(preset.fps);
    const tracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];

    // Preserve audio track when browser supports captureStream on <video>
    try {
      const vAny = video as HTMLVideoElement & {
        captureStream?: () => MediaStream;
        mozCaptureStream?: () => MediaStream;
      };
      const videoStream = vAny.captureStream?.() || vAny.mozCaptureStream?.();
      if (videoStream) {
        const audioTracks = videoStream.getAudioTracks();
        if (audioTracks.length > 0) {
          tracks.push(audioTracks[0]);
        }
      }
    } catch {
      // audio optional fallback
    }

    combinedStream = new MediaStream(tracks);
    const chosen = pickSupportedRecorderMime();
    const chunks: Blob[] = [];

    recorder = new MediaRecorder(combinedStream, {
      mimeType: chosen.mimeType,
      videoBitsPerSecond: preset.videoBitsPerSecond,
      audioBitsPerSecond: preset.audioBitsPerSecond,
    });

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        chunks.push(ev.data);
      }
    };

    const donePromise = new Promise<Blob>((resolve, reject) => {
      if (!recorder) {
        reject(new Error('Recorder failed to initialize.'));
        return;
      }
      recorder.onstop = () => {
        if (signal?.aborted) {
          reject(new DOMException('Compression canceled', 'AbortError'));
          return;
        }
        const cleanMime = chosen.mimeType.split(';')[0] || 'video/webm';
        resolve(new Blob(chunks, { type: cleanMime }));
      };
      recorder.onerror = () => {
        reject(new Error('On-device encoding failed. Try a smaller preset or MP4 file.'));
      };
    });

    const onAbort = () => {
      try {
        if (recorder && recorder.state !== 'inactive') {
          recorder.stop();
        }
      } catch {
        // ignore
      }
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    recorder.start(500);
    video.currentTime = 0;
    await video.play();

    const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;

    const drawLoop = () => {
      if (signal?.aborted) return;
      if (video.ended || video.paused) {
        if (recorder && recorder.state !== 'inactive') {
          recorder.stop();
        }
        return;
      }
      ctx.drawImage(video, 0, 0, outW, outH);
      if (duration > 0) {
        onProgress?.(Math.min(99, Math.round((video.currentTime / duration) * 100)));
      }
      rafId = requestAnimationFrame(drawLoop);
    };
    rafId = requestAnimationFrame(drawLoop);

    const outBlob = await donePromise;
    signal?.removeEventListener('abort', onAbort);
    onProgress?.(100);

    const cleanMime = outBlob.type || 'video/webm';
    const baseName = (file.name || 'video').replace(/\.[a-zA-Z0-9]{1,6}$/, '');
    const outFile = new File([outBlob], `${baseName}_${preset.maxHeight}p${chosen.ext}`, {
      type: cleanMime,
      lastModified: Date.now(),
    });

    const savedPct =
      file.size > 0 ? Math.round(((file.size - outFile.size) / file.size) * 100) : 0;

    return {
      file: outFile,
      originalBytes: file.size,
      compressedBytes: outFile.size,
      savedPct,
      mimeType: cleanMime,
    };
  } finally {
    cleanup();
  }
}
