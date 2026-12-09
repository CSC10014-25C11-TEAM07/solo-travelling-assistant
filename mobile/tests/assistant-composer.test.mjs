import assert from 'node:assert/strict';
import test from 'node:test';

import {
  getComposerSafeAreaEdges,
  shouldMountBlurOutsideModal,
  shouldSubmitComposerKey,
} from '../src/components/travel/assistant-composer-utils.ts';

test('shouldMountBlurOutsideModal is true only on Android', () => {
  assert.equal(shouldMountBlurOutsideModal('android'), true);
  assert.equal(shouldMountBlurOutsideModal('ios'), false);
  assert.equal(shouldMountBlurOutsideModal('web'), false);
});

test('getComposerSafeAreaEdges drops bottom inset on iOS while keyboard is visible', () => {
  assert.deepEqual(getComposerSafeAreaEdges('ios', false), ['top', 'bottom', 'left', 'right']);
  assert.deepEqual(getComposerSafeAreaEdges('ios', true), ['top', 'left', 'right']);
  assert.deepEqual(getComposerSafeAreaEdges('android', false), ['left', 'right']);
  assert.deepEqual(getComposerSafeAreaEdges('android', true), ['left', 'right']);
  assert.deepEqual(getComposerSafeAreaEdges('web', false), ['left', 'right']);
});

test('shouldSubmitComposerKey submits on Web Enter or Ctrl/Cmd+Enter while respecting Shift and IME', () => {
  assert.equal(shouldSubmitComposerKey('web', { key: 'Enter' }), true);
  assert.equal(shouldSubmitComposerKey('web', { key: 'Enter', ctrlKey: true }), true);
  assert.equal(shouldSubmitComposerKey('web', { key: 'Enter', metaKey: true }), true);
  assert.equal(shouldSubmitComposerKey('web', { key: 'Enter', shiftKey: true }), false);
  assert.equal(shouldSubmitComposerKey('web', { key: 'Enter', altKey: true }), false);
  assert.equal(shouldSubmitComposerKey('web', { key: 'Enter', isComposing: true }), false);
  assert.equal(shouldSubmitComposerKey('web', { key: 'Enter', keyCode: 229 }), false);
  assert.equal(shouldSubmitComposerKey('web', { key: 'Escape' }), false);
  assert.equal(shouldSubmitComposerKey('android', { key: 'Enter' }), false);
  assert.equal(shouldSubmitComposerKey('ios', { key: 'Enter' }), false);
});
