const NON_TEXT_INPUT_TYPES = new Set([
  'button',
  'checkbox',
  'radio',
  'range',
  'submit',
  'reset',
]);

interface EditableLike {
  tagName?: string;
  type?: string;
  isContentEditable?: boolean;
  parentElement?: EditableLike | null;
}

/**
 * 全局右键菜单拦截判定：仅在可编辑文本输入控件（输入框、文本域、contentEditable）
 * 上保留浏览器原生复制/粘贴菜单，其余所有游戏画面、HUD 与弹窗统一屏蔽。
 */
export function shouldSuppressNativeContextMenu(
  target: EventTarget | null,
): boolean {
  let node = target as EditableLike | null;
  while (node && typeof node === 'object') {
    if (node.isContentEditable) return false;
    const tag = node.tagName?.toUpperCase();
    if (tag === 'TEXTAREA') return false;
    if (tag === 'INPUT') {
      const inputType = (node.type ?? 'text').toLowerCase();
      if (!NON_TEXT_INPUT_TYPES.has(inputType)) {
        return false;
      }
    }
    node = node.parentElement ?? null;
  }
  return true;
}
