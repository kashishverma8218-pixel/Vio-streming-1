import assert from 'node:assert/strict';
import {
  DM_E2EE_ROLLOUT_STATUS,
  DM_E2EE_VERSION,
  base64UrlToBytes,
  bytesToBase64Url,
  classifyMessageEncryptionState,
  computePublicKeyId,
  computeSafetyNumber,
  createNextKeyEpochRecord,
  decryptDmAttachment,
  decryptDmEnvelope,
  deriveConversationKey,
  encryptDmAttachment,
  encryptDmPlaintext,
  exportPublicIdentityJwk,
  generateIdentityKeyPair,
  importPeerPublicKey,
  isEncryptedDmEnvelope,
  isValidPublicIdentityJwk,
  requireEncryptedPayloadOrThrow,
  unwrapKeyBackupWithPassphrase,
  wrapKeyBackupWithPassphrase,
} from './dmCrypto';

async function runTests() {
  // 1. Honest rollout status — never claims Firestore E2EE before rules & audit
  assert.equal(DM_E2EE_ROLLOUT_STATUS.foundationImplemented, true);
  assert.equal(DM_E2EE_ROLLOUT_STATUS.enabledInFirestore, false);
  assert.equal(DM_E2EE_ROLLOUT_STATUS.independentAuditComplete, false);
  assert.equal(DM_E2EE_ROLLOUT_STATUS.transportMode, 'tls_only');
  assert.ok(DM_E2EE_ROLLOUT_STATUS.blockers.length >= 2);

  // 2. Base64url round-trip & malformed input rejection
  const sample = new Uint8Array([0, 1, 250, 251, 252, 253, 254, 255]);
  const encoded = bytesToBase64Url(sample);
  assert.ok(!encoded.includes('+') && !encoded.includes('/') && !encoded.includes('='));
  assert.deepEqual(base64UrlToBytes(encoded), sample);
  assert.throws(() => base64UrlToBytes('bad!payload'), /Invalid base64url/);

  // 3. Generate non-extractable ECDH P-256 identity key pairs for Alice & Bob
  const alicePair = await generateIdentityKeyPair();
  const bobPair = await generateIdentityKeyPair();
  const malloryPair = await generateIdentityKeyPair();
  assert.equal(alicePair.privateKey.extractable, false, 'private key must remain non-extractable');
  assert.equal(bobPair.privateKey.extractable, false, 'private key must remain non-extractable');

  const alicePubJwk = await exportPublicIdentityJwk(alicePair.publicKey);
  const bobPubJwk = await exportPublicIdentityJwk(bobPair.publicKey);
  const malloryPubJwk = await exportPublicIdentityJwk(malloryPair.publicKey);
  assert.equal(isValidPublicIdentityJwk(alicePubJwk), true);
  assert.equal(isValidPublicIdentityJwk({ kty: 'EC', crv: 'P-256', x: 'short', y: 'short' }), false);
  assert.equal(isValidPublicIdentityJwk({ kty: 'RSA', crv: 'P-256', x: alicePubJwk.x, y: alicePubJwk.y }), false);
  assert.equal('d' in alicePubJwk, false, 'public JWK must never include private scalar d');

  // 4. Symmetric safety number matches identically for both participants
  const snAB = await computeSafetyNumber(alicePubJwk, bobPubJwk);
  const snBA = await computeSafetyNumber(bobPubJwk, alicePubJwk);
  const snAM = await computeSafetyNumber(alicePubJwk, malloryPubJwk);
  assert.equal(snAB, snBA, 'both participants must derive the same safety number');
  assert.match(snAB, /^(\d{5} ){11}\d{5}$/, 'safety number must be 12 groups of 5 digits');
  assert.notEqual(snAB, snAM, 'MITM/different key must change the safety number');

  // 5. Key derivation produces matching non-extractable AES-256-GCM keys
  const convId = 'dm_alice_bob';
  const aliceConvKey = await deriveConversationKey({
    ownPrivateKey: alicePair.privateKey,
    peerPublicKey: await importPeerPublicKey(bobPubJwk),
    conversationId: convId,
  });
  const bobConvKey = await deriveConversationKey({
    ownPrivateKey: bobPair.privateKey,
    peerPublicKey: await importPeerPublicKey(alicePubJwk),
    conversationId: convId,
  });
  const malloryConvKey = await deriveConversationKey({
    ownPrivateKey: malloryPair.privateKey,
    peerPublicKey: await importPeerPublicKey(alicePubJwk),
    conversationId: convId,
  });
  const otherConvKey = await deriveConversationKey({
    ownPrivateKey: bobPair.privateKey,
    peerPublicKey: await importPeerPublicKey(alicePubJwk),
    conversationId: 'dm_other_thread',
  });
  assert.equal(aliceConvKey.extractable, false, 'derived AES key must remain non-extractable');

  // 6. Encrypt & decrypt round-trip with fresh random IVs
  const aliceKeyId = await computePublicKeyId(alicePubJwk);
  const aad = { conversationId: convId, senderId: 'alice', messageId: 'msg_100' };
  const secretText = 'Top secret VIO message 🎬✨';
  const env1 = await encryptDmPlaintext({
    key: aliceConvKey,
    plaintext: secretText,
    aad,
    senderKeyId: aliceKeyId,
  });
  const env2 = await encryptDmPlaintext({
    key: aliceConvKey,
    plaintext: secretText,
    aad,
    senderKeyId: aliceKeyId,
  });
  assert.equal(env1.v, DM_E2EE_VERSION);
  assert.equal(isEncryptedDmEnvelope(env1), true);
  assert.notEqual(env1.iv, env2.iv, 'each message must use a fresh random IV');
  assert.notEqual(env1.ct, env2.ct, 'identical plaintexts must produce distinct ciphertexts');

  const decrypted = await decryptDmEnvelope({ key: bobConvKey, envelope: env1, aad });
  assert.equal(decrypted, secretText);

  // 7. Unauthorized decryption, wrong conversation, and AAD replay/tampering must FAIL
  await assert.rejects(() =>
    decryptDmEnvelope({ key: malloryConvKey, envelope: env1, aad })
  );
  await assert.rejects(() =>
    decryptDmEnvelope({ key: otherConvKey, envelope: env1, aad })
  );
  await assert.rejects(() =>
    decryptDmEnvelope({
      key: bobConvKey,
      envelope: env1,
      aad: { conversationId: convId, senderId: 'bob', messageId: 'msg_100' }, // forged senderId
    })
  );
  await assert.rejects(() =>
    decryptDmEnvelope({
      key: bobConvKey,
      envelope: env1,
      aad: { conversationId: convId, senderId: 'alice', messageId: 'msg_999' }, // replayed messageId
    })
  );
  // Tamper ciphertext byte
  const ctBytes = base64UrlToBytes(env1.ct);
  ctBytes[0] ^= 0xff;
  await assert.rejects(() =>
    decryptDmEnvelope({
      key: bobConvKey,
      envelope: { ...env1, ct: bytesToBase64Url(ctBytes) },
      aad,
    })
  );

  // 8. Safe migration classifier preserves legacy plaintext messages
  assert.equal(classifyMessageEncryptionState({ text: 'legacy hello' }), 'legacy_plaintext');
  assert.equal(classifyMessageEncryptionState({ e2ee: env1 }), 'encrypted');
  assert.equal(isEncryptedDmEnvelope({ v: 'fake', alg: 'NONE' }), false);

  // 9. Upgrade 6.0: Binary attachment AES-256-GCM encryption + AAD binding + tamper rejection
  const mediaBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 42, 99, 100]);
  const attAad = {
    conversationId: convId,
    senderId: 'alice',
    messageId: 'msg_att_1',
    mediaName: 'photo.png',
    mimeType: 'image/png',
  };
  const encAtt = await encryptDmAttachment({
    key: aliceConvKey,
    plaintextBytes: mediaBytes,
    aad: attAad,
    senderKeyId: aliceKeyId,
  });
  assert.ok(encAtt.ciphertext.byteLength > mediaBytes.byteLength);
  const decAtt = await decryptDmAttachment({ key: bobConvKey, envelope: encAtt, aad: attAad });
  assert.deepEqual(decAtt, mediaBytes);
  // Wrong MIME type AAD must fail
  await assert.rejects(() =>
    decryptDmAttachment({
      key: bobConvKey,
      envelope: encAtt,
      aad: { ...attAad, mimeType: 'application/pdf' },
    })
  );
  // Wrong key must fail
  await assert.rejects(() =>
    decryptDmAttachment({ key: malloryConvKey, envelope: encAtt, aad: attAad })
  );
  // Tampered byte must fail
  const tamperedAttBytes = new Uint8Array(encAtt.ciphertext);
  tamperedAttBytes[tamperedAttBytes.length - 1] ^= 0x01;
  await assert.rejects(() =>
    decryptDmAttachment({
      key: bobConvKey,
      envelope: { ...encAtt, ciphertext: tamperedAttBytes },
      aad: attAad,
    })
  );

  // 10. Upgrade 6.0: Passphrase-wrapped key backup/recovery (PBKDF2-SHA-256 + AES-256-GCM)
  const recoverySecret = new Uint8Array(32).fill(7);
  await assert.rejects(() =>
    wrapKeyBackupWithPassphrase({ secretBytes: recoverySecret, passphrase: 'short' })
  );
  const backup = await wrapKeyBackupWithPassphrase({
    secretBytes: recoverySecret,
    passphrase: 'Correct-Horse-VIO-Battery-99!',
    now: 123456,
  });
  assert.equal(backup.kdf, 'PBKDF2-SHA-256');
  assert.ok(backup.iterations >= 100_000);
  const unwrapped = await unwrapKeyBackupWithPassphrase({
    backup,
    passphrase: 'Correct-Horse-VIO-Battery-99!',
  });
  assert.deepEqual(unwrapped, recoverySecret);
  await assert.rejects(() =>
    unwrapKeyBackupWithPassphrase({
      backup,
      passphrase: 'Wrong-Passphrase-Attempt-99!',
    })
  );
  const tamperedSaltBytes = base64UrlToBytes(backup.salt);
  tamperedSaltBytes[0] ^= 0xaa;
  await assert.rejects(() =>
    unwrapKeyBackupWithPassphrase({
      backup: { ...backup, salt: bytesToBase64Url(tamperedSaltBytes) },
      passphrase: 'Correct-Horse-VIO-Battery-99!',
    })
  );

  // 11. Upgrade 6.0: Key rotation epoch metadata
  const bobKeyId = await computePublicKeyId(bobPubJwk);
  const epoch1 = createNextKeyEpochRecord(null, aliceKeyId, 1000);
  assert.equal(epoch1.epoch, 1);
  assert.equal(epoch1.activeKeyId, aliceKeyId);
  assert.equal(epoch1.previousKeyId, undefined);
  assert.throws(() => createNextKeyEpochRecord(epoch1, aliceKeyId, 2000));
  const epoch2 = createNextKeyEpochRecord(epoch1, bobKeyId, 2000);
  assert.equal(epoch2.epoch, 2);
  assert.equal(epoch2.previousKeyId, aliceKeyId);
  assert.equal(epoch2.activeKeyId, bobKeyId);

  // 12. Upgrade 6.0: Fail-closed guard blocks silent plaintext fallback
  assert.doesNotThrow(() => requireEncryptedPayloadOrThrow(false, undefined));
  assert.doesNotThrow(() => requireEncryptedPayloadOrThrow(true, env1));
  assert.throws(
    () => requireEncryptedPayloadOrThrow(true, null),
    /Refusing to fall back to plaintext/
  );
  assert.throws(
    () => requireEncryptedPayloadOrThrow(true, { text: 'plaintext' }),
    /Refusing to fall back to plaintext/
  );

  console.log('dmCrypto tests passed');
}

void runTests();
