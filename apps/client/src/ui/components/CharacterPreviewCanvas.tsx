import { useEffect, useImperativeHandle, useRef, useState, forwardRef } from 'react';
import type { ResolvedCharacterModel } from '@inksnow/shared';
import {
  CharacterPreviewHost,
  type CharacterPreviewState,
} from '../../game/CharacterPreviewHost.js';

export interface CharacterPreviewHandle {
  playSlashShowcase: () => void;
}

interface CharacterPreviewCanvasProps {
  state: CharacterPreviewState;
  onResolvedChange?: (resolved: ResolvedCharacterModel) => void;
  className?: string;
}

export const CharacterPreviewCanvas = forwardRef<
  CharacterPreviewHandle,
  CharacterPreviewCanvasProps
>(function CharacterPreviewCanvas({ state, onResolvedChange, className = '' }, ref) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hostRef = useRef<CharacterPreviewHost | null>(null);
  const [webglError, setWebglError] = useState(false);

  useImperativeHandle(
    ref,
    () => ({
      playSlashShowcase: () => {
        hostRef.current?.playSlashShowcase();
      },
    }),
    [],
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      const host = new CharacterPreviewHost({
        canvas,
        initialState: state,
        onResolvedChange,
      });
      hostRef.current = host;
      return () => {
        host.dispose();
        if (hostRef.current === host) {
          hostRef.current = null;
        }
      };
    } catch {
      setWebglError(true);
      return undefined;
    }
    // Only recreate Babylon Engine on mount/unmount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    hostRef.current?.setPreviewState(state);
  }, [state]);

  if (webglError) {
    return (
      <div
        className={`flex items-center justify-center rounded-xl border border-[rgba(216,178,108,0.28)] bg-[#141b1f]/80 text-xs text-[#b6aa96] ${className}`}
      >
        当前浏览器暂未开启 3D WebGL 预览
      </div>
    );
  }

  return (
    <canvas
      ref={canvasRef}
      className={`block h-full w-full cursor-grab rounded-xl outline-none active:cursor-grabbing ${className}`}
    />
  );
});
