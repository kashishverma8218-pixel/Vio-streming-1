import assert from 'node:assert/strict';
import {
  deriveVaultTitleFromFileName,
  sanitizeVaultExportName,
  sortVaultVideosNewestFirst,
  validateLocalVaultVideoFile,
} from './localVideoVault';

// 1. Allows valid video MIME types & extensions
assert.deepEqual(
  validateLocalVaultVideoFile({ name: 'vlog.mp4', type: 'video/mp4', size: 1024 }),
  { valid: true, normalizedMime: 'video/mp4' }
);
assert.deepEqual(
  validateLocalVaultVideoFile({ name: 'clip.webm', type: '', size: 2048 }),
  { valid: true, normalizedMime: 'video/webm' }
);
assert.equal(
  validateLocalVaultVideoFile({ name: 'movie.mov', type: 'video/quicktime', size: 4096 }).valid,
  true
);

// 2. Rejects empty and non-video files
assert.equal(
  validateLocalVaultVideoFile({ name: 'empty.mp4', type: 'video/mp4', size: 0 }).valid,
  false
);
assert.equal(
  validateLocalVaultVideoFile({ name: 'app.exe', type: 'application/x-msdownload', size: 1000 }).valid,
  false
);
assert.equal(
  validateLocalVaultVideoFile({ name: 'photo.jpg', type: 'image/jpeg', size: 1000 }).valid,
  false
);

// 3. Title derivation and safe export filename sanitization
assert.equal(deriveVaultTitleFromFileName('my_summer-trip_2026.mp4'), 'my summer trip 2026');
assert.equal(sanitizeVaultExportName('My Video: #1?', 'raw.webm'), 'My Video_ _1_.webm');

// 4. Sorts newest videos first without mutating source
const sample = [
  { id: '1', title: 'Old', fileName: 'a.mp4', mimeType: 'video/mp4', sizeBytes: 10, durationSeconds: 5, createdAt: 100 },
  { id: '2', title: 'New', fileName: 'b.mp4', mimeType: 'video/mp4', sizeBytes: 20, durationSeconds: 9, createdAt: 200 },
];
const sorted = sortVaultVideosNewestFirst(sample);
assert.equal(sorted[0].id, '2');
assert.equal(sample[0].id, '1');

console.log('localVideoVault tests passed');
