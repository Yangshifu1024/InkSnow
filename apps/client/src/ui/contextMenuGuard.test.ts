import { describe, expect, it } from 'vitest';
import { shouldSuppressNativeContextMenu } from './contextMenuGuard.js';

describe('shouldSuppressNativeContextMenu', () => {
  it('allows native context menu on editable text inputs', () => {
    expect(
      shouldSuppressNativeContextMenu({ tagName: 'INPUT', type: 'text' } as unknown as EventTarget),
    ).toBe(false);
    expect(
      shouldSuppressNativeContextMenu({ tagName: 'INPUT', type: 'password' } as unknown as EventTarget),
    ).toBe(false);
    expect(
      shouldSuppressNativeContextMenu({ tagName: 'TEXTAREA' } as unknown as EventTarget),
    ).toBe(false);
    expect(
      shouldSuppressNativeContextMenu({
        tagName: 'SPAN',
        parentElement: { tagName: 'DIV', isContentEditable: true },
      } as unknown as EventTarget),
    ).toBe(false);
  });

  it('suppresses native context menu across non-editable game and UI elements', () => {
    expect(shouldSuppressNativeContextMenu(null)).toBe(true);
    expect(
      shouldSuppressNativeContextMenu({ tagName: 'CANVAS' } as unknown as EventTarget),
    ).toBe(true);
    expect(
      shouldSuppressNativeContextMenu({ tagName: 'DIV' } as unknown as EventTarget),
    ).toBe(true);
    expect(
      shouldSuppressNativeContextMenu({ tagName: 'BUTTON' } as unknown as EventTarget),
    ).toBe(true);
    expect(
      shouldSuppressNativeContextMenu({ tagName: 'INPUT', type: 'checkbox' } as unknown as EventTarget),
    ).toBe(true);
    expect(
      shouldSuppressNativeContextMenu({ tagName: 'INPUT', type: 'range' } as unknown as EventTarget),
    ).toBe(true);
  });
});
