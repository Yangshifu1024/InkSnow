import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CHAT_HEIGHT,
  DEFAULT_CHAT_WIDTH,
  MAX_CHAT_HEIGHT,
  MAX_CHAT_WIDTH,
  MIN_CHAT_HEIGHT,
  MIN_CHAT_WIDTH,
  clampChatBoxSize,
} from './chatBoxSize.js';

describe('chatBoxSize clamping', () => {
  it('falls back to defaults for missing or non-finite values', () => {
    expect(clampChatBoxSize({})).toEqual({
      width: DEFAULT_CHAT_WIDTH,
      height: DEFAULT_CHAT_HEIGHT,
    });
    expect(clampChatBoxSize({ width: Number.NaN, height: Number.POSITIVE_INFINITY })).toEqual({
      width: DEFAULT_CHAT_WIDTH,
      height: DEFAULT_CHAT_HEIGHT,
    });
  });

  it('clamps to min and hard max bounds on wide viewports', () => {
    expect(clampChatBoxSize({ width: 100, height: 80 }, { width: 1920, height: 1080 })).toEqual({
      width: MIN_CHAT_WIDTH,
      height: MIN_CHAT_HEIGHT,
    });
    expect(clampChatBoxSize({ width: 999, height: 999 }, { width: 1920, height: 1080 })).toEqual({
      width: MAX_CHAT_WIDTH,
      height: MAX_CHAT_HEIGHT,
    });
  });

  it('applies dynamic viewport caps without going below minimums', () => {
    // On 1280x720: maxW = min(560, 1280-810=470) = 470, maxH = min(480, 720-300=420) = 420
    expect(clampChatBoxSize({ width: 600, height: 500 }, { width: 1280, height: 720 })).toEqual({
      width: 470,
      height: 420,
    });

    // Even on tiny viewports, never drops below min bounds
    expect(clampChatBoxSize({ width: 600, height: 500 }, { width: 800, height: 400 })).toEqual({
      width: MIN_CHAT_WIDTH,
      height: MIN_CHAT_HEIGHT,
    });
  });
});
