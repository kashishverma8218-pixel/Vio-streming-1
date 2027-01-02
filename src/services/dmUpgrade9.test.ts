import assert from 'node:assert/strict';
import {
  classifyScreenShareError,
  detectScreenShareSupport,
} from './screenShareService';
import {
  clearMemoryVoiceDraftsForTests,
  deletePendingVoiceDraft,
  listPendingVoiceDrafts,
  normalizeVoiceDurationSec,
  savePendingVoiceDraft,
} from './dmVoiceStore';
import {
  isSafeMediaUrl,
  validateDmAudioFile,
  validateDmFileContentSignature,
} from './dmHelpers';
import { classifyMicPermissionError } from '../components/messages/dmUiHelpers';

async function runTests() {
  let passed = 0;

  // 1. Microphone permission granted vs denied vs dismissed vs unsupported
  {
    const denied = classifyMicPermissionError(
      { name: 'NotAllowedError', message: 'Permission denied' },
      { permissionState: 'denied', attemptCount: 1 }
    );
    assert.equal(denied.kind, 'denied');
    assert.equal(denied.showSettingsHint, true);

    const repeatedDenied = classifyMicPermissionError(
      { name: 'NotAllowedError', message: 'Permission denied' },
      { permissionState: 'denied', attemptCount: 3 }
    );
    assert.equal(repeatedDenied.kind, 'denied');
    assert.equal(repeatedDenied.canRetry, false, 'Repeated denial must pause automatic retries');

    const dismissed = classifyMicPermissionError(
      { name: 'NotAllowedError', message: 'Permission dismissed' },
      { permissionState: 'prompt', attemptCount: 1 }
    );
    assert.equal(dismissed.kind, 'dismissed');
    assert.equal(dismissed.canRetry, true);

    const unsupported = classifyMicPermissionError({ name: 'UnsupportedBrowserError' });
    assert.equal(unsupported.kind, 'unsupported');
    assert.equal(unsupported.canRetry, false);

    const unavailable = classifyMicPermissionError({ name: 'NotFoundError' });
    assert.equal(unavailable.kind, 'unavailable');
    passed += 1;
  }

  // 2. Voice recording duration normalization (handles Android WebM Infinity / 0 / NaN quirks)
  {
    assert.equal(normalizeVoiceDurationSec(Infinity, 12), 12);
    assert.equal(normalizeVoiceDurationSec(NaN, 7), 7);
    assert.equal(normalizeVoiceDurationSec(0, 4.6), 5);
    assert.equal(normalizeVoiceDurationSec(18.2, 2), 18);
    assert.equal(normalizeVoiceDurationSec(null, 0), 1);
    assert.equal(normalizeVoiceDurationSec(9999, 10), 600);
    passed += 1;
  }

  // 3. Voice audio file validation & magic-byte checks (WebM, MP4, OGG)
  {
    const webmBytes = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01]);
    assert.equal(validateDmFileContentSignature(webmBytes, 'audio/webm').ok, true);

    const oggBytes = new Uint8Array([0x4f, 0x67, 0x67, 0x53, 0x00, 0x02, 0x00, 0x00]);
    assert.equal(validateDmFileContentSignature(oggBytes, 'audio/ogg').ok, true);

    const mp4Bytes = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x4d, 0x34, 0x41, 0x20]);
    assert.equal(validateDmFileContentSignature(mp4Bytes, 'audio/mp4').ok, true);

    const fakeExe = new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00]);
    assert.equal(validateDmFileContentSignature(fakeExe, 'audio/webm').ok, false);

    assert.equal(
      validateDmAudioFile({ name: 'voice_5s.webm', type: 'audio/webm;codecs=opus', size: 24_000 }).ok,
      true
    );
    assert.equal(
      validateDmAudioFile({ name: 'huge.webm', type: 'audio/webm', size: 25 * 1024 * 1024 }).ok,
      false
    );
    passed += 1;
  }

  // 4. Voice playback URL safety
  {
    assert.equal(isSafeMediaUrl('https://firebasestorage.googleapis.com/v0/b/x/o/voice.webm', true), true);
    assert.equal(isSafeMediaUrl('javascript:alert(1)', true), false);
    assert.equal(isSafeMediaUrl('http://insecure.example/a.mp3', true), false);
    assert.equal(isSafeMediaUrl('', true), false);
    passed += 1;
  }

  // 5. Upload failure preserves local pending voice draft; deleted ONLY after confirmed send/retry
  {
    clearMemoryVoiceDraftsForTests();
    const blob = new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3])], { type: 'audio/webm' });

    await savePendingVoiceDraft({
      clientId: 'voice_retry_1',
      ownerUid: 'user_a',
      conversationId: 'conv_1',
      blob,
      mimeType: 'audio/webm',
      durationSec: 6,
      sizeBytes: blob.size,
      createdAt: 1000,
      attempts: 1,
      lastError: 'Firebase Storage bucket not configured on Spark Free Plan',
    });

    // Scoped strictly to ownerUid + conversationId
    const ownerDrafts = await listPendingVoiceDrafts('user_a', 'conv_1');
    assert.equal(ownerDrafts.length, 1);
    assert.equal(ownerDrafts[0].clientId, 'voice_retry_1');
    assert.equal(ownerDrafts[0].attempts, 1);
    assert.equal((await listPendingVoiceDrafts('user_b', 'conv_1')).length, 0);
    assert.equal((await listPendingVoiceDrafts('user_a', 'conv_other')).length, 0);

    // Failed retry updates attempts and keeps draft intact
    await savePendingVoiceDraft({
      ...ownerDrafts[0],
      attempts: 2,
      lastError: 'Network offline',
    });
    const afterRetryFail = await listPendingVoiceDrafts('user_a', 'conv_1');
    assert.equal(afterRetryFail.length, 1);
    assert.equal(afterRetryFail[0].attempts, 2);

    // Confirmed send deletes the pending draft
    await deletePendingVoiceDraft('user_a', 'conv_1', 'voice_retry_1');
    assert.equal((await listPendingVoiceDrafts('user_a', 'conv_1')).length, 0);
    passed += 1;
  }

  // 6. Screen-sharing capability detection (Android native plugin vs WebView missing plugin vs browser)
  {
    const androidNative = detectScreenShareSupport({
      isNativeAndroid: true,
      hasNativePlugin: true,
      hasGetDisplayMedia: false,
      isSecureContext: true,
    });
    assert.equal(androidNative.supported, true);
    assert.equal(androidNative.backend, 'native_android_bridge');

    const androidMissingPlugin = detectScreenShareSupport({
      isNativeAndroid: true,
      hasNativePlugin: false,
      hasGetDisplayMedia: false,
      isSecureContext: true,
    });
    assert.equal(androidMissingPlugin.supported, false);
    assert.equal(androidMissingPlugin.backend, 'unsupported');

    const desktopBrowser = detectScreenShareSupport({
      isNativeAndroid: false,
      hasNativePlugin: false,
      hasGetDisplayMedia: true,
      isSecureContext: true,
    });
    assert.equal(desktopBrowser.supported, true);
    assert.equal(desktopBrowser.backend, 'browser_display_media');

    const insecureWeb = detectScreenShareSupport({
      isNativeAndroid: false,
      hasNativePlugin: false,
      hasGetDisplayMedia: true,
      isSecureContext: false,
    });
    assert.equal(insecureWeb.supported, false);
    passed += 1;
  }

  // 7. Screen-sharing error classification (denied, cancelled, unsupported, audio-only, foreground service)
  {
    assert.equal(
      classifyScreenShareError({ name: 'NotAllowedError', message: 'Permission denied' }).code,
      'permission_denied'
    );
    assert.equal(
      classifyScreenShareError({ code: 'CANCELLED', message: 'User cancelled prompt' }).code,
      'permission_dismissed'
    );
    assert.equal(
      classifyScreenShareError({ name: 'NotSupportedError', message: 'getDisplayMedia unsupported' }).code,
      'unsupported'
    );
    assert.equal(
      classifyScreenShareError(new Error('No active call')).code,
      'no_active_call'
    );
    assert.equal(
      classifyScreenShareError(new Error('this is an audio-only call')).code,
      'no_video_sender'
    );
    assert.equal(
      classifyScreenShareError(new Error('Foreground service failed to start')).code,
      'foreground_service_failed'
    );
    assert.equal(
      classifyScreenShareError(new Error('MediaProjection stopped')).code,
      'track_ended'
    );
    passed += 1;
  }

  // 8. WebRtcCallController screen-share track replacement, audio preservation, camera-switch safety, stop & dispose cleanup
  {
    const { WebRtcCallController } = await import('./callService');
    const makeTrack = (id: string, kind: 'audio' | 'video') => {
      const track = {
        id,
        kind,
        enabled: true,
        readyState: 'live' as MediaStreamTrackState,
        onended: null as null | (() => void),
        stop() {
          this.readyState = 'ended';
        },
      };
      return track as unknown as MediaStreamTrack;
    };

    const audioTrack = makeTrack('aud_1', 'audio');
    const cameraTrack = makeTrack('cam_1', 'video');
    const replacedHistory: string[] = [];

    const audioSender = {
      track: audioTrack,
      async replaceTrack(next: MediaStreamTrack | null) {
        replacedHistory.push(`audio:${next?.id ?? 'null'}`);
        this.track = next as MediaStreamTrack;
      },
    };
    const videoSender = {
      track: cameraTrack,
      async replaceTrack(next: MediaStreamTrack | null) {
        replacedHistory.push(`video:${next?.id ?? 'null'}`);
        this.track = next as MediaStreamTrack;
      },
    };

    const fakeStream = {
      tracks: [audioTrack, cameraTrack],
      getTracks() {
        return [...this.tracks];
      },
      getVideoTracks() {
        return this.tracks.filter((t) => t.kind === 'video');
      },
      getAudioTracks() {
        return this.tracks.filter((t) => t.kind === 'audio');
      },
      removeTrack(t: MediaStreamTrack) {
        this.tracks = this.tracks.filter((x) => x.id !== t.id);
      },
      addTrack(t: MediaStreamTrack) {
        this.tracks.push(t);
      },
    };

    const controller = new WebRtcCallController({
      onLocalStream: () => {},
      onRemoteStream: () => {},
      onConnectionState: () => {},
      onLocalIceCandidate: () => {},
    });

    // Inject mock peer connection and local stream to verify real WebRtcCallController state machine
    const internal = controller as unknown as {
      pc: RTCPeerConnection;
      localStream: MediaStream;
    };
    const origMediaStream = globalThis.MediaStream;
    const origNavigator = globalThis.navigator;

    // Minimal MediaStream shim for Node test runtime
    class ShimMediaStream {
      tracks: MediaStreamTrack[];
      constructor(tracks: MediaStreamTrack[] = []) {
        this.tracks = [...tracks];
      }
      getTracks() {
        return [...this.tracks];
      }
      getVideoTracks() {
        return this.tracks.filter((t) => t.kind === 'video');
      }
      getAudioTracks() {
        return this.tracks.filter((t) => t.kind === 'audio');
      }
      removeTrack(t: MediaStreamTrack) {
        this.tracks = this.tracks.filter((x) => x.id !== t.id);
      }
      addTrack(t: MediaStreamTrack) {
        this.tracks.push(t);
      }
    }
    (globalThis as unknown as { MediaStream: typeof ShimMediaStream }).MediaStream = ShimMediaStream;

    const screenTrack = makeTrack('scr_1', 'video');
    const screenStream = new ShimMediaStream([screenTrack]) as unknown as MediaStream;

    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        mediaDevices: {
          getDisplayMedia: async () => screenStream,
          getUserMedia: async () => new ShimMediaStream([makeTrack('cam_rear', 'video')]),
        },
      },
    });

    try {
      internal.pc = {
        getSenders: () => [audioSender, videoSender],
        restartIce: () => {},
        close: () => {},
      } as unknown as RTCPeerConnection;
      internal.localStream = fakeStream as unknown as MediaStream;

      // Start screen share replaces video sender track, keeps audio sender untouched, no duplicate video sender
      const started = await controller.toggleScreenShare();
      assert.equal(started, true);
      assert.equal(controller.isScreenSharing, true);
      assert.equal(videoSender.track.id, 'scr_1');
      assert.equal(audioSender.track.id, 'aud_1');
      assert.equal(internal.pc.getSenders().filter((s) => s.track?.kind === 'video').length, 1);

      // Camera-off toggle while screen-sharing must NOT hide shared screen track
      controller.setVideoOff(true);
      assert.equal(screenTrack.enabled, true);

      // Stop screen share restores camera track respecting isVideoOff=true
      const stopped = await controller.toggleScreenShare();
      assert.equal(stopped, false);
      assert.equal(controller.isScreenSharing, false);
      assert.equal(screenTrack.readyState, 'ended');
      assert.equal(videoSender.track.id, 'cam_1');
      assert.equal(cameraTrack.enabled, false);
      assert.equal(audioSender.track.id, 'aud_1');

      // Re-share and test switchCamera cleanly ends screen share before switching camera
      await controller.toggleScreenShare();
      assert.equal(controller.isScreenSharing, true);
      const facing = await controller.switchCamera();
      assert.equal(facing, 'environment');
      assert.equal(controller.isScreenSharing, false);
      assert.equal(videoSender.track.id, 'cam_rear');

      // Re-share and verify call disconnect (dispose) stops active screen capture cleanly
      const screenTrack2 = makeTrack('scr_2', 'video');
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: {
          mediaDevices: {
            getDisplayMedia: async () => new ShimMediaStream([screenTrack2]) as unknown as MediaStream,
          },
        },
      });
      await controller.toggleScreenShare();
      assert.equal(controller.isScreenSharing, true);
      controller.dispose();
      assert.equal(controller.isScreenSharing, false);
      assert.equal(screenTrack2.readyState, 'ended');
      passed += 1;
    } finally {
      (globalThis as unknown as { MediaStream: typeof MediaStream }).MediaStream = origMediaStream;
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: origNavigator,
      });
    }
  }

  console.log(`dmUpgrade9 tests passed (${passed}/8 groups)`);
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
