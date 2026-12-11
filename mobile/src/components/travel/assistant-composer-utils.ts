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

/**
 * Use `'padding'` on both iOS and Android so KeyboardAvoidingView lifts the
 * inline messaging composer cleanly above the keyboard — including on Android
 * 15+ edge-to-edge windows where `adjustResize` alone may not shrink the view,
 * while computing 0 extra padding when the native window already resizes.
 */
export function getKeyboardAvoidingBehavior(platformOS: string): 'padding' | undefined {
  return platformOS === 'web' ? undefined : 'padding';
}

export type GroupableChatMessage = {
  role: 'user' | 'assistant';
  created_at?: string | null;
  rich_cards?: unknown[];
};

export type MessageBubblePosition = 'single' | 'first' | 'middle' | 'last';

export type MessageGroupMeta = {
  isSamePrev: boolean;
  isSameNext: boolean;
  position: MessageBubblePosition;
  showAvatar: boolean;
  showTimestamp: boolean;
};

const GROUP_WINDOW_MS = 5 * 60 * 1000;
const TIMESTAMP_DIVIDER_GAP_MS = 15 * 60 * 1000;

function parseTimestampMs(raw?: string | null): number | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // Support SQLite UTC timestamps ("YYYY-MM-DD HH:MM:SS") and ISO-8601 strings
  const normalized = trimmed.includes('T') ? trimmed : `${trimmed.replace(' ', 'T')}Z`;
  const parsed = Date.parse(normalized);
  if (Number.isFinite(parsed)) return parsed;
  const fallback = Date.parse(trimmed);
  return Number.isFinite(fallback) ? fallback : null;
}

function canClusterMessages(prev: GroupableChatMessage, curr: GroupableChatMessage): boolean {
  if (prev.role !== curr.role) return false;
  if (prev.role === 'assistant' && Array.isArray(prev.rich_cards) && prev.rich_cards.length > 0) {
    return false;
  }
  const prevMs = parseTimestampMs(prev.created_at);
  const currMs = parseTimestampMs(curr.created_at);
  if (prevMs !== null && currMs !== null && Math.abs(currMs - prevMs) > GROUP_WINDOW_MS) {
    return false;
  }
  return true;
}

export function getMessageGroupMeta(
  messages: readonly GroupableChatMessage[],
  index: number,
): MessageGroupMeta {
  const curr = messages[index];
  if (!curr) {
    return {
      isSamePrev: false,
      isSameNext: false,
      position: 'single',
      showAvatar: false,
      showTimestamp: false,
    };
  }

  const prev = index > 0 ? messages[index - 1] : null;
  const next = index < messages.length - 1 ? messages[index + 1] : null;

  const isSamePrev = Boolean(prev && canClusterMessages(prev, curr));
  const isSameNext = Boolean(next && canClusterMessages(curr, next));

  let position: MessageBubblePosition = 'single';
  if (isSamePrev && isSameNext) position = 'middle';
  else if (isSamePrev) position = 'last';
  else if (isSameNext) position = 'first';

  const currMs = parseTimestampMs(curr.created_at);
  const prevMs = prev ? parseTimestampMs(prev.created_at) : null;
  const showTimestamp =
    currMs !== null &&
    (index === 0 || prevMs === null || Math.abs(currMs - prevMs) > TIMESTAMP_DIVIDER_GAP_MS);

  return {
    isSamePrev,
    isSameNext,
    position,
    showAvatar: curr.role === 'assistant' && !isSameNext,
    showTimestamp,
  };
}

export function formatChatTimestamp(raw?: string | null, nowMs = Date.now()): string {
  const ts = parseTimestampMs(raw);
  if (ts === null) return '';

  const d = new Date(ts);
  const now = new Date(nowMs);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const timeStr = `${hh}:${mm}`;

  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) return `Hôm nay · ${timeStr}`;

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday =
    d.getFullYear() === yesterday.getFullYear() &&
    d.getMonth() === yesterday.getMonth() &&
    d.getDate() === yesterday.getDate();
  if (isYesterday) return `Hôm qua · ${timeStr}`;

  const dd = String(d.getDate()).padStart(2, '0');
  const mo = String(d.getMonth() + 1).padStart(2, '0');
  return `${dd}/${mo} · ${timeStr}`;
}
