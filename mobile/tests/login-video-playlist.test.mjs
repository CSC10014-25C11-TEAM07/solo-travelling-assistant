import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  DEFAULT_LOGIN_VIDEOS,
  buildNativeVideoLoopHtml,
  getNextVideoIndex,
  normalizeLoginVideoFilenames,
  resolveLoginVideoPlaylist,
} from '../src/utils/login-video-playlist.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_VIDEOS_DIR = path.resolve(__dirname, '../public/videos');

test('all 5 default login background MP4 videos exist in mobile/public/videos', () => {
  assert.equal(DEFAULT_LOGIN_VIDEOS.length, 5);
  for (const filename of DEFAULT_LOGIN_VIDEOS) {
    const fullPath = path.join(PUBLIC_VIDEOS_DIR, filename);
    assert.ok(fs.existsSync(fullPath), `Expected staged video at ${fullPath}`);
    const stat = fs.statSync(fullPath);
    assert.ok(stat.size > 1_000_000, `Expected non-empty MP4 video for ${filename}`);
  }
});

test('getNextVideoIndex advances sequentially and wraps cleanly back to 0', () => {
  assert.equal(getNextVideoIndex(0, 5), 1);
  assert.equal(getNextVideoIndex(1, 5), 2);
  assert.equal(getNextVideoIndex(2, 5), 3);
  assert.equal(getNextVideoIndex(3, 5), 4);
  assert.equal(getNextVideoIndex(4, 5), 0);
  assert.equal(getNextVideoIndex(0, 1), 0);
  assert.equal(getNextVideoIndex(0, 0), 0);
});

test('normalizeLoginVideoFilenames filters invalid paths, non-mp4 files, and duplicates', () => {
  const cleaned = normalizeLoginVideoFilenames([
    'clip-a.mp4',
    '../evil.mp4',
    'sub/folder.mp4',
    'readme.txt',
    'clip-a.mp4',
    'clip-b.MP4',
  ]);
  assert.deepEqual(cleaned, ['clip-a.mp4', 'clip-b.MP4']);
  assert.deepEqual(normalizeLoginVideoFilenames([]), [...DEFAULT_LOGIN_VIDEOS]);
  assert.deepEqual(normalizeLoginVideoFilenames(null), [...DEFAULT_LOGIN_VIDEOS]);
});

test('resolveLoginVideoPlaylist builds same-origin web URLs with backend fallback and native backend URLs', () => {
  const webList = resolveLoginVideoPlaylist(DEFAULT_LOGIN_VIDEOS, {
    platform: 'web',
    apiBaseUrl: 'http://127.0.0.1:8002/',
  });
  assert.equal(webList.length, 5);
  assert.equal(webList[0].primaryUrl, '/videos/134998-760679973_medium.mp4');
  assert.equal(
    webList[0].fallbackUrl,
    'http://127.0.0.1:8002/media/login-videos/134998-760679973_medium.mp4'
  );

  const nativeList = resolveLoginVideoPlaylist(DEFAULT_LOGIN_VIDEOS, {
    platform: 'native',
    apiBaseUrl: 'http://192.168.1.10:8002',
  });
  assert.equal(nativeList.length, 5);
  assert.equal(
    nativeList[4].primaryUrl,
    'http://192.168.1.10:8002/media/login-videos/59291-492700392_medium.mp4'
  );
  assert.equal(nativeList[4].fallbackUrl, null);
});

test('buildNativeVideoLoopHtml produces dual-layer muted inline sequential crossfade HTML', () => {
  const urls = [
    'http://127.0.0.1:8002/media/login-videos/134998-760679973_medium.mp4',
    'http://127.0.0.1:8002/media/login-videos/183315-870892242_medium.mp4',
  ];
  const html = buildNativeVideoLoopHtml(urls);
  assert.match(html, /id="v0"/);
  assert.match(html, /id="v1"/);
  assert.match(html, /muted playsinline webkit-playsinline/);
  assert.match(html, /134998-760679973_medium\.mp4/);
  assert.match(html, /183315-870892242_medium\.mp4/);
  assert.match(html, /addEventListener\('ended'/);
  assert.match(html, /object-fit:\s*cover/);
});
