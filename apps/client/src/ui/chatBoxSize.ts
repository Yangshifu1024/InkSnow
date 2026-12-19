export const MIN_CHAT_WIDTH = 280;
export const DEFAULT_CHAT_WIDTH = 340;
export const MAX_CHAT_WIDTH = 560;

export const MIN_CHAT_HEIGHT = 176;
export const DEFAULT_CHAT_HEIGHT = 228;
export const MAX_CHAT_HEIGHT = 480;

export const CHAT_SIZE_STORAGE_KEY = 'inksnow_chat_box_size';

export interface ChatBoxSize {
  width: number;
  height: number;
}

export function clampChatBoxSize(
  size: Partial<ChatBoxSize>,
  viewport?: { width: number; height: number },
): ChatBoxSize {
  const maxW = viewport
    ? Math.min(MAX_CHAT_WIDTH, Math.max(MIN_CHAT_WIDTH, viewport.width - 810))
    : MAX_CHAT_WIDTH;
  const maxH = viewport
    ? Math.min(MAX_CHAT_HEIGHT, Math.max(MIN_CHAT_HEIGHT, viewport.height - 300))
    : MAX_CHAT_HEIGHT;

  const rawW =
    typeof size.width === 'number' && Number.isFinite(size.width)
      ? size.width
      : DEFAULT_CHAT_WIDTH;
  const rawH =
    typeof size.height === 'number' && Number.isFinite(size.height)
      ? size.height
      : DEFAULT_CHAT_HEIGHT;

  return {
    width: Math.round(Math.max(MIN_CHAT_WIDTH, Math.min(maxW, rawW))),
    height: Math.round(Math.max(MIN_CHAT_HEIGHT, Math.min(maxH, rawH))),
  };
}

export function loadSavedChatBoxSize(): ChatBoxSize {
  const viewport =
    typeof window !== 'undefined'
      ? { width: window.innerWidth, height: window.innerHeight }
      : undefined;
  if (typeof localStorage === 'undefined') {
    return clampChatBoxSize({}, viewport);
  }
  try {
    const raw = localStorage.getItem(CHAT_SIZE_STORAGE_KEY);
    if (!raw) return clampChatBoxSize({}, viewport);
    const parsed = JSON.parse(raw) as Partial<ChatBoxSize>;
    return clampChatBoxSize(parsed, viewport);
  } catch {
    return clampChatBoxSize({}, viewport);
  }
}

export function saveChatBoxSize(size: ChatBoxSize): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(CHAT_SIZE_STORAGE_KEY, JSON.stringify(size));
  } catch {
    // ignore storage errors
  }
}
