import assert from 'node:assert/strict';
import test from 'node:test';

import {
  formatChatTimestamp,
  getComposerSafeAreaEdges,
  getKeyboardAvoidingBehavior,
  getMessageGroupMeta,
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

test('getKeyboardAvoidingBehavior returns padding for native mobile platforms and undefined for web', () => {
  assert.equal(getKeyboardAvoidingBehavior('ios'), 'padding');
  assert.equal(getKeyboardAvoidingBehavior('android'), 'padding');
  assert.equal(getKeyboardAvoidingBehavior('web'), undefined);
});

test('getMessageGroupMeta clusters consecutive bubbles like Messenger/iMessage and places avatar on last assistant bubble', () => {
  const thread = [
    { role: 'user', created_at: '2026-12-09T10:00:00Z' },
    { role: 'user', created_at: '2026-12-09T10:01:00Z' },
    { role: 'assistant', created_at: '2026-12-09T10:01:30Z', rich_cards: [] },
    { role: 'assistant', created_at: '2026-12-09T10:02:00Z', rich_cards: [] },
    { role: 'user', created_at: '2026-12-09T10:30:00Z' },
  ];

  const m0 = getMessageGroupMeta(thread, 0);
  const m1 = getMessageGroupMeta(thread, 1);
  const m2 = getMessageGroupMeta(thread, 2);
  const m3 = getMessageGroupMeta(thread, 3);
  const m4 = getMessageGroupMeta(thread, 4);

  assert.equal(m0.position, 'first');
  assert.equal(m0.showTimestamp, true);
  assert.equal(m1.position, 'last');
  assert.equal(m1.showTimestamp, false);

  assert.equal(m2.position, 'first');
  assert.equal(m2.showAvatar, false);
  assert.equal(m3.position, 'last');
  assert.equal(m3.showAvatar, true);

  assert.equal(m4.position, 'single');
  assert.equal(m4.showTimestamp, true);
});

test('formatChatTimestamp renders clean Vietnamese relative labels', () => {
  const now = new Date(2026, 11, 9, 15, 30, 0).getTime();
  const todayIso = new Date(2026, 11, 9, 14, 5, 0).toISOString();
  const yestIso = new Date(2026, 11, 8, 9, 12, 0).toISOString();
  const olderIso = new Date(2026, 11, 1, 8, 45, 0).toISOString();

  assert.equal(formatChatTimestamp(todayIso, now), 'Hôm nay · 14:05');
  assert.equal(formatChatTimestamp(yestIso, now), 'Hôm qua · 09:12');
  assert.equal(formatChatTimestamp(olderIso, now), '01/12 · 08:45');
  assert.equal(formatChatTimestamp('', now), '');
});
