import { useEffect } from 'react';
import { useThree } from '@react-three/fiber';

export interface FramePacerProps {
  /** 0 表示不限制帧率（使用显示器原生刷新率 + frameloop="always"） */
  maxFps?: number;
}

/**
 * 可选帧率上限调度器，配合 Canvas `frameloop="demand"` 将高刷屏渲染控制在平滑整除档位（如 120 FPS）。
 */
export function FramePacer({ maxFps = 120 }: FramePacerProps) {
  const invalidate = useThree((s) => s.invalidate);

  useEffect(() => {
    if (maxFps <= 0) return;

    let rafId = 0;
    let lastRenderAt = 0;
    const minIntervalMs = 1000 / Math.max(15, maxFps);
    const slackMs = maxFps >= 100 ? 1.2 : 1.5;
    const thresholdMs = Math.max(0, minIntervalMs - slackMs);

    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);
      if (document.hidden) {
        lastRenderAt = now;
        return;
      }
      if (lastRenderAt === 0 || now - lastRenderAt >= thresholdMs) {
        lastRenderAt = now;
        invalidate();
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [invalidate, maxFps]);

  return null;
}
