import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  clearMemoryVoiceDraftsForTests,
  clearOwnerVoiceDrafts,
  deletePendingVoiceDraft,
  listPendingVoiceDrafts,
  savePendingVoiceDraft,
} from './dmVoiceStore';
import {
  classifyScreenShareError,
  detectScreenShareSupport,
} from './screenShareService';

async function runTests() {
  let passed = 0;
  const root = process.cwd();

  // 1. Android native plugin registration, manifest, foreground service & ProGuard integrity
  {
    const manifest = fs.readFileSync(
      path.join(root, 'android/app/src/main/AndroidManifest.xml'),
      'utf8'
    );
    assert.ok(manifest.includes('android.permission.FOREGROUND_SERVICE'), 'Missing FOREGROUND_SERVICE');
    assert.ok(
      manifest.includes('android.permission.FOREGROUND_SERVICE_MEDIA_PROJECTION'),
      'Missing FOREGROUND_SERVICE_MEDIA_PROJECTION'
    );
    assert.ok(
      manifest.includes('android:foregroundServiceType="mediaProjection"'),
      'Missing mediaProjection foregroundServiceType'
    );
    assert.ok(
      manifest.includes('android:stopWithTask="true"'),
      'ScreenShareService must set stopWithTask=true'
    );
    assert.ok(manifest.includes('android:name=".ScreenShareService"'), 'Missing ScreenShareService declaration');

    const mainActivity = fs.readFileSync(
      path.join(root, 'android/app/src/main/java/com/viostreaming/app/MainActivity.java'),
      'utf8'
    );
    const registerIdx = mainActivity.indexOf('registerPlugin(ScreenSharePlugin.class);');
    const superIdx = mainActivity.indexOf('super.onCreate(savedInstanceState);');
    assert.ok(registerIdx > -1, 'ScreenSharePlugin must be registered in MainActivity');
    assert.ok(registerIdx < superIdx, 'registerPlugin must run BEFORE super.onCreate');
    assert.ok(
      mainActivity.includes('ScreenShareService.requestStop(this);'),
      'MainActivity.onDestroy must stop ScreenShareService'
    );

    const plugin = fs.readFileSync(
      path.join(root, 'android/app/src/main/java/com/viostreaming/app/ScreenSharePlugin.java'),
      'utf8'
    );
    assert.ok(plugin.includes('@CapacitorPlugin(name = "VioScreenShare")'));
    assert.ok(plugin.includes('createScreenCaptureIntent()'), 'Must request explicit system consent');
    assert.ok(plugin.includes('package com.viostreaming.app;'));
    assert.ok(
      plugin.includes('pendingStartCall = call;'),
      'Must restore pendingStartCall inside handleScreenCaptureResult'
    );

    const service = fs.readFileSync(
      path.join(root, 'android/app/src/main/java/com/viostreaming/app/ScreenShareService.java'),
      'utf8'
    );
    assert.ok(service.includes('package com.viostreaming.app;'));
    assert.ok(service.includes('context.stopService(stopIntent);'), 'requestStop must use stopService()');
    assert.ok(!service.includes('context.startService(stopIntent);'), 'Must not use startService() for stop');
    assert.ok(service.includes('onConfigurationChanged'), 'Must resize VirtualDisplay on rotation');
    assert.ok(service.includes('onTaskRemoved'), 'Must stop capture on task removal');
    assert.ok(service.includes('computeSampledFrameHash'), 'Must skip unchanged static frames');

    const proguard = fs.readFileSync(
      path.join(root, 'android/app/proguard-rules.pro'),
      'utf8'
    );
    assert.ok(proguard.includes('com.viostreaming.app.ScreenSharePlugin'));
    assert.ok(proguard.includes('com.viostreaming.app.ScreenShareService'));
    assert.ok(
      proguard.includes('@com.getcapacitor.annotation.ActivityCallback'),
      'ProGuard must keep @ActivityCallback methods for release builds'
    );
    passed += 1;
  }

  // 2. Multi-account voice draft isolation & sign-out cleanup
  {
    clearMemoryVoiceDraftsForTests();
    const blobA = new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1, 2])], { type: 'audio/webm' });
    const blobB = new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 3, 4])], { type: 'audio/webm' });

    const targetA = await savePendingVoiceDraft({
      clientId: 'voice_a1',
      ownerUid: 'acct_alice',
      conversationId: 'dm_acct_alice_acct_bob',
      blob: blobA,
      mimeType: 'audio/webm',
      durationSec: 4,
      sizeBytes: blobA.size,
      createdAt: 100,
      attempts: 1,
      lastError: 'Storage bucket unavailable',
    });
    assert.ok(targetA === 'indexeddb' || targetA === 'memory');

    await savePendingVoiceDraft({
      clientId: 'voice_b1',
      ownerUid: 'acct_bob',
      conversationId: 'dm_acct_alice_acct_bob',
      blob: blobB,
      mimeType: 'audio/webm',
      durationSec: 9,
      sizeBytes: blobB.size,
      createdAt: 200,
      attempts: 1,
      lastError: 'Offline',
    });

    // Strict per-account isolation inside the same conversationId
    const aliceList = await listPendingVoiceDrafts('acct_alice', 'dm_acct_alice_acct_bob');
    const bobList = await listPendingVoiceDrafts('acct_bob', 'dm_acct_alice_acct_bob');
    assert.equal(aliceList.length, 1);
    assert.equal(aliceList[0].clientId, 'voice_a1');
    assert.equal(bobList.length, 1);
    assert.equal(bobList[0].clientId, 'voice_b1');

    // Clearing Alice's drafts on sign-out must NOT touch Bob's drafts
    await clearOwnerVoiceDrafts('acct_alice');
    assert.equal((await listPendingVoiceDrafts('acct_alice', 'dm_acct_alice_acct_bob')).length, 0);
    assert.equal((await listPendingVoiceDrafts('acct_bob', 'dm_acct_alice_acct_bob')).length, 1);

    // Deleting Bob's draft only after confirmed send
    await deletePendingVoiceDraft('acct_bob', 'dm_acct_alice_acct_bob', 'voice_b1');
    assert.equal((await listPendingVoiceDrafts('acct_bob', 'dm_acct_alice_acct_bob')).length, 0);
    passed += 1;
  }

  // 3. Screen-share plugin registration fallback & denial handling
  {
    const missingPlugin = detectScreenShareSupport({
      isNativeAndroid: true,
      hasNativePlugin: false,
      hasGetDisplayMedia: false,
      isSecureContext: true,
    });
    assert.equal(missingPlugin.supported, false);
    assert.equal(missingPlugin.backend, 'unsupported');

    const denied = classifyScreenShareError({ code: 'PERMISSION_DENIED', message: 'User denied' });
    assert.equal(denied.code, 'permission_denied');
    assert.equal(denied.canRetry, true);

    const fgsError = classifyScreenShareError({
      code: 'FOREGROUND_SERVICE_FAILED',
      message: 'Android foreground service failed to start.',
    });
    assert.equal(fgsError.code, 'foreground_service_failed');
    passed += 1;
  }

  // 4. Confirm Capacitor android packageId remains strictly com.viostreaming.app
  {
    const capConfig = JSON.parse(fs.readFileSync(path.join(root, 'capacitor.config.json'), 'utf8'));
    assert.equal(capConfig.appId, 'com.viostreaming.app');
    assert.equal(capConfig.android?.allowMixedContent, false);
    passed += 1;
  }

  // 5. Confirm DirectMessagesView gates draft deletion on confirmed sendOutcome === 'sent'
  {
    const dmView = fs.readFileSync(
      path.join(root, 'src/components/messages/DirectMessagesView.tsx'),
      'utf8'
    );
    assert.ok(dmView.includes("if (sendOutcome === 'sent')"), 'Must only delete voice draft when sendOutcome === sent');
    assert.ok(dmView.includes('inFlightVoiceIdsRef'), 'Must guard duplicate voice sends synchronously');
    assert.ok(dmView.includes('handleTogglePlayPendingVoiceDraft'), 'Must allow playing recovered voice drafts');
    passed += 1;
  }

  console.log(`dmUpgrade10 tests passed (${passed}/5 groups)`);
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
