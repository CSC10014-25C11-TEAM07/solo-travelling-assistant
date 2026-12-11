import assert from 'node:assert/strict';
import test from 'node:test';

import { getDesktopHeroFitMode, optimizePreviewImageUrl } from '../src/utils/image-url.ts';

test('optimizePreviewImageUrl upgrades Unsplash hero & card URLs for full landscape desktop resolution', () => {
  const src = 'https://images.unsplash.com/photo-1559592413-7cec4d0cae2b?auto=format&fit=crop&w=1080&q=80';

  const desktopHero = optimizePreviewImageUrl(src, { isDesktop: true, variant: 'hero' });
  assert.ok(desktopHero);
  assert.match(desktopHero, /[?&]w=1920(&|$)/);
  assert.match(desktopHero, /[?&]q=88(&|$)/);

  const desktopCard = optimizePreviewImageUrl(src, { isDesktop: true, variant: 'card' });
  assert.ok(desktopCard);
  assert.match(desktopCard, /[?&]w=1200(&|$)/);

  const mobileHero = optimizePreviewImageUrl(src, { isDesktop: false, variant: 'hero' });
  assert.ok(mobileHero);
  assert.match(mobileHero, /[?&]w=1080(&|$)/);
});

test('optimizePreviewImageUrl upgrades Google Photos URLs and preserves local backend photo URLs', () => {
  const local = 'http://192.168.1.5:8002/api/v1/places/photos/dalat-hero-hd.jpg';
  assert.equal(optimizePreviewImageUrl(local, { isDesktop: true, variant: 'hero' }), local);

  const gphoto = 'https://lh3.googleusercontent.com/p/AF1QipTest=w400-h300-k-no';
  assert.equal(
    optimizePreviewImageUrl(gphoto, { isDesktop: true, variant: 'hero' }),
    'https://lh3.googleusercontent.com/p/AF1QipTest=w1920'
  );

  assert.equal(optimizePreviewImageUrl('', { isDesktop: true }), null);
  assert.equal(optimizePreviewImageUrl(null, { isDesktop: true }), null);
});

test('getDesktopHeroFitMode keeps landscape photos edge-to-edge and protects square/portrait photos from harsh cropping', () => {
  assert.equal(getDesktopHeroFitMode(2048, 1150), 'cover');
  assert.equal(getDesktopHeroFitMode(1920, 1080), 'cover');
  assert.equal(getDesktopHeroFitMode(640, 443), 'cover');
  assert.equal(getDesktopHeroFitMode(480, 480), 'contain-ambient');
  assert.equal(getDesktopHeroFitMode(600, 800), 'contain-ambient');
  assert.equal(getDesktopHeroFitMode(null, null), 'cover');
});
