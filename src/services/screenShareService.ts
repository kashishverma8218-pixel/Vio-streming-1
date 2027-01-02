import { Capacitor, registerPlugin } from '@capacitor/core';

export type ScreenShareBackend = 'native_android_bridge' | 'browser_display_media' | 'unsupported';

export type ScreenShareErrorCode =
  | 'permission_denied'
  | 'permission_dismissed'
  | 'unsupported'
  | 'no_active_call'
  | 'no_video_sender'
  | 'foreground_service_failed'
  | 'track_ended'
  | 'unknown';

export interface ScreenShareErrorDetail {
  code: ScreenShareErrorCode;
  title: string;
  message: string;
  canRetry: boolean;
}

export interface ScreenShareSupport {
  supported: boolean;
  backend: ScreenShareBackend;
  reason?: string;
}

export interface ScreenFramePayload {
  /** Base64-encoded JPEG frame produced by Android MediaProjection VirtualDisplay. */
  dataUrl: string;
  width: number;
  height: number;
  timestampMs?: number;
}

export interface NativeScreenSharePlugin {
  isSupported(): Promise<{ supported: boolean; apiLevel?: number; reason?: string }>;
  startScreenShare(options?: {
    maxWidth?: number;
    maxHeight?: number;
    fps?: number;
    quality?: number;
  }): Promise<{ started: boolean; width?: number; height?: number }>;
  stopScreenShare(): Promise<{ stopped: boolean }>;
  addListener(
    eventName: 'screenFrame',
    listenerFunc: (frame: ScreenFramePayload) => void
  ): Promise<{ remove: () => Promise<void> }>;
  addListener(
    eventName: 'screenShareStopped',
    listenerFunc: (info: { reason?: string }) => void
  ): Promise<{ remove: () => Promise<void> }>;
}

const nativePlugin = registerPlugin<NativeScreenSharePlugin>('VioScreenShare');

export function isNativeAndroidPlatform(): boolean {
  try {
    return (
      typeof Capacitor !== 'undefined' &&
      typeof Capacitor.isNativePlatform === 'function' &&
      Capacitor.isNativePlatform() &&
      Capacitor.getPlatform() === 'android'
    );
  } catch {
    return false;
  }
}

export function isNativeScreenSharePluginRegistered(): boolean {
  try {
    return (
      isNativeAndroidPlatform() &&
      typeof Capacitor.isPluginAvailable === 'function' &&
      Capacitor.isPluginAvailable('VioScreenShare')
    );
  } catch {
    return false;
  }
}

export function detectScreenShareSupport(runtime?: {
  isNativeAndroid?: boolean;
  hasNativePlugin?: boolean;
  hasGetDisplayMedia?: boolean;
  isSecureContext?: boolean;
}): ScreenShareSupport {
  const isNativeAndroid = runtime?.isNativeAndroid ?? isNativeAndroidPlatform();
  const hasNativePlugin = runtime?.hasNativePlugin ?? isNativeScreenSharePluginRegistered();
  const hasGetDisplayMedia =
    runtime?.hasGetDisplayMedia ??
    Boolean(
      typeof navigator !== 'undefined' &&
        navigator.mediaDevices &&
        typeof navigator.mediaDevices.getDisplayMedia === 'function'
    );
  const isSecureContext =
    runtime?.isSecureContext ??
    (typeof window === 'undefined' ? true : window.isSecureContext !== false);

  if (isNativeAndroid) {
    if (hasNativePlugin) {
      return { supported: true, backend: 'native_android_bridge' };
    }
    return {
      supported: false,
      backend: 'unsupported',
      reason:
        'Native Android screen capture plugin is not bundled in this build. Rebuild the Android app with VioScreenShare enabled.',
    };
  }

  if (!isSecureContext) {
    return {
      supported: false,
      backend: 'unsupported',
      reason: 'Screen sharing requires a secure HTTPS connection.',
    };
  }

  if (hasGetDisplayMedia) {
    return { supported: true, backend: 'browser_display_media' };
  }

  return {
    supported: false,
    backend: 'unsupported',
    reason: 'Screen sharing is not supported on this browser or WebView.',
  };
}

export function classifyScreenShareError(err: unknown): ScreenShareErrorDetail {
  const name =
    err && typeof err === 'object' && 'name' in err && typeof (err as { name?: unknown }).name === 'string'
      ? (err as { name: string }).name
      : '';
  const code =
    err && typeof err === 'object' && 'code' in err && typeof (err as { code?: unknown }).code === 'string'
      ? (err as { code: string }).code
      : '';
  const rawMessage =
    err instanceof Error
      ? err.message
      : err && typeof err === 'object' && 'message' in err && typeof (err as { message?: unknown }).message === 'string'
      ? (err as { message: string }).message
      : String(err || '');
  const lower = `${name} ${code} ${rawMessage}`.toLowerCase();

  if (lower.includes('no active call')) {
    return {
      code: 'no_active_call',
      title: 'No active call',
      message: 'Start or join a call before sharing your screen.',
      canRetry: false,
    };
  }
  if (lower.includes('audio-only') || lower.includes('no video sender') || lower.includes('video track')) {
    return {
      code: 'no_video_sender',
      title: 'Switch to video call',
      message: 'Screen sharing requires an active video call track on this connection.',
      canRetry: false,
    };
  }
  if (
    lower.includes('foregroundservice') ||
    lower.includes('foreground service') ||
    lower.includes('mediaprojection') && lower.includes('service')
  ) {
    return {
      code: 'foreground_service_failed',
      title: 'Screen capture service blocked',
      message:
        'Android could not start the screen sharing foreground service. Check app permissions and try again.',
      canRetry: true,
    };
  }
  if (
    name === 'NotAllowedError' ||
    name === 'PermissionDeniedError' ||
    code === 'PERMISSION_DENIED' ||
    lower.includes('denied') ||
    lower.includes('rejected')
  ) {
    return {
      code: 'permission_denied',
      title: 'Screen share denied',
      message: 'Screen capture permission was denied. Tap Share screen and allow capture to continue.',
      canRetry: true,
    };
  }
  if (
    name === 'AbortError' ||
    code === 'CANCELLED' ||
    lower.includes('cancel') ||
    lower.includes('dismiss')
  ) {
    return {
      code: 'permission_dismissed',
      title: 'Screen share cancelled',
      message: 'Screen capture prompt was closed before sharing started.',
      canRetry: true,
    };
  }
  if (
    name === 'NotSupportedError' ||
    lower.includes('not supported') ||
    lower.includes('unsupported') ||
    lower.includes('not implemented') ||
    lower.includes('getdisplaymedia')
  ) {
    return {
      code: 'unsupported',
      title: 'Screen sharing unavailable',
      message: rawMessage || 'Screen sharing is not supported on this browser or WebView.',
      canRetry: false,
    };
  }
  if (lower.includes('ended') || lower.includes('stopped')) {
    return {
      code: 'track_ended',
      title: 'Screen sharing stopped',
      message: 'Screen sharing ended because the capture source was stopped.',
      canRetry: true,
    };
  }
  return {
    code: 'unknown',
    title: 'Could not share screen',
    message: rawMessage || 'Unable to start screen sharing right now. Please try again.',
    canRetry: true,
  };
}

export class ScreenShareError extends Error {
  public readonly detail: ScreenShareErrorDetail;
  constructor(detail: ScreenShareErrorDetail) {
    super(detail.message);
    this.name = 'ScreenShareError';
    this.detail = detail;
  }
}

export interface ScreenShareSession {
  stream: MediaStream;
  track: MediaStreamTrack;
  backend: Exclude<ScreenShareBackend, 'unsupported'>;
  stop: () => Promise<void>;
}

/**
 * Starts a screen-share capture session using:
 *  - Native Android Capacitor MediaProjection bridge (`VioScreenShare`) on Android app builds
 *  - Browser `navigator.mediaDevices.getDisplayMedia` on supporting web browsers
 *
 * Explicit user consent is always required by both Android's MediaProjection dialog and
 * browsers' screen-picker prompt. Never fabricates frames or silently fakes active sharing.
 */
export async function startScreenShareSession(options?: {
  onStopped?: (reason?: string) => void;
  maxWidth?: number;
  maxHeight?: number;
  fps?: number;
}): Promise<ScreenShareSession> {
  const support = detectScreenShareSupport();
  if (!support.supported || support.backend === 'unsupported') {
    throw new ScreenShareError(
      classifyScreenShareError({ name: 'NotSupportedError', message: support.reason })
    );
  }

  if (support.backend === 'native_android_bridge') {
    return startNativeAndroidScreenShareSession(options);
  }

  try {
    const displayStream = await navigator.mediaDevices.getDisplayMedia({
      video: {
        frameRate: { ideal: options?.fps ?? 15, max: 30 },
        width: { max: options?.maxWidth ?? 1280 },
        height: { max: options?.maxHeight ?? 1280 },
      },
      audio: false,
    });
    const screenTrack = displayStream.getVideoTracks()[0];
    if (!screenTrack) {
      displayStream.getTracks().forEach((t) => t.stop());
      throw new ScreenShareError(
        classifyScreenShareError(new Error('No screen video track was selected.'))
      );
    }

    let stopped = false;
    const stop = async () => {
      if (stopped) return;
      stopped = true;
      screenTrack.onended = null;
      displayStream.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // ignore
        }
      });
    };

    screenTrack.onended = () => {
      void stop().finally(() => options?.onStopped?.('track_ended'));
    };

    return {
      stream: displayStream,
      track: screenTrack,
      backend: 'browser_display_media',
      stop,
    };
  } catch (err) {
    if (err instanceof ScreenShareError) throw err;
    throw new ScreenShareError(classifyScreenShareError(err));
  }
}

async function startNativeAndroidScreenShareSession(options?: {
  onStopped?: (reason?: string) => void;
  maxWidth?: number;
  maxHeight?: number;
  fps?: number;
}): Promise<ScreenShareSession> {
  const canvas = document.createElement('canvas');
  canvas.width = 720;
  canvas.height = 1280;
  const ctx = canvas.getContext('2d');
  if (!ctx || typeof canvas.captureStream !== 'function') {
    throw new ScreenShareError(
      classifyScreenShareError({
        name: 'NotSupportedError',
        message: 'Canvas captureStream is unavailable on this Android WebView.',
      })
    );
  }

  let frameHandle: { remove: () => Promise<void> } | null = null;
  let stopHandle: { remove: () => Promise<void> } | null = null;
  let stopped = false;
  let drawing = false;
  const fps = Math.max(4, Math.min(15, options?.fps ?? 8));
  const stream = canvas.captureStream(fps);
  const track = stream.getVideoTracks()[0];

  const cleanupListeners = async () => {
    if (frameHandle) {
      await frameHandle.remove().catch(() => {});
      frameHandle = null;
    }
    if (stopHandle) {
      await stopHandle.remove().catch(() => {});
      stopHandle = null;
    }
  };

  const stop = async () => {
    if (stopped) return;
    stopped = true;
    await cleanupListeners();
    stream.getTracks().forEach((t) => {
      try {
        t.stop();
      } catch {
        // ignore
      }
    });
    await nativePlugin.stopScreenShare().catch(() => {});
  };

  try {
    const drawFrame = async (frame: ScreenFramePayload) => {
      if (stopped || drawing || !frame?.dataUrl) return;
      if (!frame.dataUrl.startsWith('data:image/jpeg;base64,')) return;
      drawing = true;
      try {
        const w = Math.max(2, frame.width || canvas.width);
        const h = Math.max(2, frame.height || canvas.height);

        if (typeof createImageBitmap === 'function' && typeof atob === 'function') {
          const base64 = frame.dataUrl.slice('data:image/jpeg;base64,'.length);
          const binary = atob(base64);
          const bytes = new Uint8Array(binary.length);
          for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
          const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }));
          try {
            if (!stopped) {
              const targetW = Math.max(2, frame.width || bitmap.width || w);
              const targetH = Math.max(2, frame.height || bitmap.height || h);
              if (canvas.width !== targetW || canvas.height !== targetH) {
                canvas.width = targetW;
                canvas.height = targetH;
              }
              ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
            }
          } finally {
            bitmap.close();
          }
          return;
        }

        await new Promise<void>((resolve) => {
          const img = new Image();
          img.onload = () => {
            if (!stopped) {
              const targetW = Math.max(2, frame.width || img.naturalWidth || w);
              const targetH = Math.max(2, frame.height || img.naturalHeight || h);
              if (canvas.width !== targetW || canvas.height !== targetH) {
                canvas.width = targetW;
                canvas.height = targetH;
              }
              ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            }
            resolve();
          };
          img.onerror = () => resolve();
          img.src = frame.dataUrl;
        });
      } catch {
        // Ignore single corrupt frame without tearing down active call
      } finally {
        drawing = false;
      }
    };

    frameHandle = await nativePlugin.addListener('screenFrame', (frame) => {
      void drawFrame(frame);
    });

    stopHandle = await nativePlugin.addListener('screenShareStopped', (info) => {
      void stop().finally(() => options?.onStopped?.(info?.reason || 'native_stopped'));
    });

    const result = await nativePlugin.startScreenShare({
      maxWidth: options?.maxWidth ?? 640,
      maxHeight: options?.maxHeight ?? 960,
      fps,
      quality: 55,
    });

    if (!result?.started || !track) {
      await stop();
      throw new ScreenShareError(
        classifyScreenShareError({ code: 'CANCELLED', message: 'Screen sharing did not start.' })
      );
    }

    if (result.width && result.height && result.width > 0 && result.height > 0) {
      canvas.width = result.width;
      canvas.height = result.height;
    }

    track.onended = () => {
      void stop().finally(() => options?.onStopped?.('track_ended'));
    };

    return {
      stream,
      track,
      backend: 'native_android_bridge',
      stop,
    };
  } catch (err) {
    await stop();
    if (err instanceof ScreenShareError) throw err;
    throw new ScreenShareError(classifyScreenShareError(err));
  }
}

export async function stopNativeScreenShareIfActive(): Promise<void> {
  if (!isNativeScreenSharePluginRegistered()) return;
  try {
    await nativePlugin.stopScreenShare();
  } catch {
    // ignore if already stopped
  }
}
