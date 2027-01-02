import assert from 'node:assert/strict';
import {
  DM_E2EE_ROLLOUT_STATUS,
  DM_E2EE_VERSION,
  base64UrlToBytes,
  bytesToBase64Url,
  classifyMessageEncryptionState,
  computePublicKeyId,
  computeSafetyNumber,
  decryptDmEnvelope,
  deriveConversationKey,
  encryptDmPlaintext,
  exportPublicIdentityJwk,
  generateIdentityKeyPair,
  importPeerPublicKey,
  isEncryptedDmEnvelope,
  isValidPublicIdentityJwk,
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

  console.log('dmCrypto tests passed');
}

void runTests();
