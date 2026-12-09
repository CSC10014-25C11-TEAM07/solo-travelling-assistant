export type ComposerSafeAreaEdge = 'top' | 'right' | 'bottom' | 'left';

export type ComposerKeyEventLike = {
  key?: string;
  shiftKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  isComposing?: boolean;
  keyCode?: number;
};

/**
 * Android's native `dimezisBlurViewSdk31Plus` must live in the same Activity
 * window as `BlurTargetView` (outside `<Modal>`). On iOS and Web, mounting
 * `BlurView` inside `<Modal>` blurs the full screen including the bottom tab
 * bar and fades cleanly in sync with the modal transition.
 */
export function shouldMountBlurOutsideModal(platformOS: string): boolean {
  return platformOS === 'android';
}

/**
 * On iOS, `KeyboardAvoidingView` (`behavior="padding"`) already lifts the
 * composer above the keyboard. Dropping the bottom safe-area inset while the
 * keyboard is open removes the redundant home-indicator gap above the IME.
 * On Android, `<Modal>` dialog windows already apply system-bar insets and
 * resize for the IME, so only horizontal safe-area edges are needed.
 */
export function getComposerSafeAreaEdges(
  platformOS: string,
  iosKeyboardVisible: boolean,
): ComposerSafeAreaEdge[] {
  if (platformOS === 'ios') {
    return iosKeyboardVisible
      ? ['top', 'left', 'right']
      : ['top', 'bottom', 'left', 'right'];
  }
  return ['left', 'right'];
}

/**
 * On Web/Desktop, pressing Enter (without Shift) or Ctrl/Cmd+Enter submits
 * the multiline composer unless an IME composition (e.g. Vietnamese Telex/VNI)
 * is active. Native mobile keyboards use the dedicated Send button so Enter
 * continues inserting newlines naturally.
 */
export function shouldSubmitComposerKey(
  platformOS: string,
  event: ComposerKeyEventLike | null | undefined,
): boolean {
  if (platformOS !== 'web' || !event) return false;
  if (event.key !== 'Enter') return false;
  if (event.isComposing || event.keyCode === 229 || event.altKey) return false;
  if (event.ctrlKey || event.metaKey) return true;
  return !event.shiftKey;
}
