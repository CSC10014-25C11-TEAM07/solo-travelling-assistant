import assert from 'node:assert/strict';
import test from 'node:test';

import {
  DESKTOP_BREAKPOINT,
  DESKTOP_FLOATING_DOCK_CLEARANCE,
  WIDE_DESKTOP_BREAKPOINT,
  chunkItems,
  getDesktopLayoutMetrics,
} from '../src/utils/responsive.ts';

test('getDesktopLayoutMetrics stays compact mobile on native platforms regardless of width', () => {
  const ios = getDesktopLayoutMetrics('ios', 1024);
  const android = getDesktopLayoutMetrics('android', 1280);
  const narrowWeb = getDesktopLayoutMetrics('web', 430);

  for (const m of [ios, android, narrowWeb]) {
    assert.equal(m.isDesktop, false);
    assert.equal(m.isWideDesktop, false);
    assert.equal(m.contentMaxWidth, 760);
    assert.equal(m.searchGridColumns, 2);
    assert.equal(m.savedGridColumns, 1);
    assert.equal(m.floatingDockClearance, 28);
  }
});

test('getDesktopLayoutMetrics enables floating dock clearance and multi-column grids on desktop web', () => {
  const desktop = getDesktopLayoutMetrics('web', DESKTOP_BREAKPOINT);
  assert.equal(desktop.isDesktop, true);
  assert.equal(desktop.isWideDesktop, false);
  assert.equal(desktop.contentMaxWidth, 960);
  assert.equal(desktop.searchGridColumns, 3);
  assert.equal(desktop.savedGridColumns, 2);
  assert.equal(desktop.floatingDockClearance, DESKTOP_FLOATING_DOCK_CLEARANCE);

  const wide = getDesktopLayoutMetrics('web', WIDE_DESKTOP_BREAKPOINT + 200);
  assert.equal(wide.isDesktop, true);
  assert.equal(wide.isWideDesktop, true);
  assert.equal(wide.contentMaxWidth, 1120);
  assert.equal(wide.searchGridColumns, 4);
  assert.equal(wide.exploreSidebarWidth, 420);
});

test('chunkItems pads final row cleanly with nulls for grid symmetry', () => {
  assert.deepEqual(chunkItems([1, 2, 3, 4, 5], 3), [
    [1, 2, 3],
    [4, 5, null],
  ]);
  assert.deepEqual(chunkItems([1, 2, 3, 4], 4), [[1, 2, 3, 4]]);
  assert.deepEqual(chunkItems([], 3), []);
});
