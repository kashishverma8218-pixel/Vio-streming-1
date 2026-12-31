import assert from 'node:assert/strict';
import { parseZeroServerVideoUrl } from './zeroServerVideoSources';

// YouTube watch & Shorts & youtu.be
const yt1 = parseZeroServerVideoUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
assert.equal(yt1.ok, true);
if (yt1.ok) {
  assert.equal(yt1.source.kind, 'youtube');
  assert.equal(yt1.source.playbackUrl, 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0');
  assert.equal(yt1.source.isEmbed, true);
}

const ytShort = parseZeroServerVideoUrl('https://youtube.com/shorts/abcdefghijk');
assert.equal(ytShort.ok, true);
if (ytShort.ok) {
  assert.equal(ytShort.source.playbackUrl, 'https://www.youtube-nocookie.com/embed/abcdefghijk?rel=0');
}

// Vimeo
const vimeo = parseZeroServerVideoUrl('https://vimeo.com/123456789');
assert.equal(vimeo.ok, true);
if (vimeo.ok) {
  assert.equal(vimeo.source.playbackUrl, 'https://player.vimeo.com/video/123456789');
}

// Google Drive file share link
const drive = parseZeroServerVideoUrl('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrSt/view?usp=sharing');
assert.equal(drive.ok, true);
if (drive.ok) {
  assert.equal(drive.source.kind, 'gdrive');
  assert.equal(drive.source.playbackUrl, 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrSt/preview');
}

// Archive.org
const arch = parseZeroServerVideoUrl('https://archive.org/details/BigBuckBunny_328');
assert.equal(arch.ok, true);
if (arch.ok) {
  assert.equal(arch.source.kind, 'archive');
  assert.equal(arch.source.playbackUrl, 'https://archive.org/embed/BigBuckBunny_328');
}

// Direct HTTPS mp4
const direct = parseZeroServerVideoUrl('https://example.com/videos/demo.mp4');
assert.equal(direct.ok, true);
if (direct.ok) {
  assert.equal(direct.source.kind, 'direct');
  assert.equal(direct.source.isEmbed, false);
}

// Blocks unsafe protocols, loopback, and unknown iframe pages
assert.equal(parseZeroServerVideoUrl('javascript:alert(1)').ok, false);
assert.equal(parseZeroServerVideoUrl('http://example.com/video.mp4').ok, false);
assert.equal(parseZeroServerVideoUrl('https://127.0.0.1/video.mp4').ok, false);
assert.equal(parseZeroServerVideoUrl('https://evil.example/page.html').ok, false);

console.log('zeroServerVideoSources tests passed');
