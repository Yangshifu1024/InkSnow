import {
  Component,
  forwardRef,
  memo,
  useEffect,
  useImperativeHandle,
  useRef,
  type ReactNode,
} from 'react';
import type { AnySkillId, CombatEvent, MapId } from '@inksnow/shared';
import type { ZoneStateLike } from '../net/colyseusClient.js';
import { useHudStore } from '../state/hudStore.js';
import { IsoWorldEngine } from './iso/IsoWorldEngine.js';
import type {
  ActiveRendererBackend,
  WorldCallbacks,
  WorldCanvasHandle,
  WorldSelfMeta,
} from './types.js';

interface WorldCanvasProps {
  mapId: MapId;
  localSessionId: string;
  initialX: number;
  initialZ: number;
  initialSelfMeta: WorldSelfMeta;
  callbacks: WorldCallbacks;
  onBackendChange?: (backend: ActiveRendererBackend) => void;
  onReady?: (handle: WorldCanvasHandle) => void;
}

class CanvasErrorBoundary extends Component<
  { fallback: ReactNode; children: ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    return this.state.hasError ? this.props.fallback : this.props.children;
  }
}

export const WorldCanvas = memo(
  forwardRef<WorldCanvasHandle, WorldCanvasProps>(function WorldCanvas(
    {
      mapId,
      localSessionId,
      initialX,
      initialZ,
      initialSelfMeta,
      callbacks,
      onBackendChange,
      onReady,
    },
    ref,
  ) {
    const hostRef = useRef<HTMLDivElement | null>(null);
    const engineRef = useRef<IsoWorldEngine | null>(null);
    const callbacksRef = useRef(callbacks);
    callbacksRef.current = callbacks;
    const fpsCap = useHudStore((s) => s.fpsCap);

    const stableHandleRef = useRef<WorldCanvasHandle>({
      setSelfMeta: (meta: WorldSelfMeta) => engineRef.current?.setSelfMeta(meta),
      syncZoneState: (state: ZoneStateLike) => engineRef.current?.syncZoneState(state),
      handleCombatEvents: (events: CombatEvent[]) =>
        engineRef.current?.handleCombatEvents(events),
      rebuildMap: (nextMapId: MapId, nextSessionId: string, x: number, z: number) =>
        engineRef.current?.rebuildMap(nextMapId, nextSessionId, x, z),
      setLocalSessionId: (nextSessionId: string) =>
        engineRef.current?.setLocalSessionId(nextSessionId),
      setTryOnCameraMode: (enabled: boolean) =>
        engineRef.current?.setTryOnCameraMode(enabled),
      triggerSkillHotkey: (skillId: AnySkillId) =>
        engineRef.current?.triggerSkillHotkey(skillId),
      moveToWorld: (x: number, z: number) => engineRef.current?.moveToWorld(x, z),
      clearSelectedTarget: () => engineRef.current?.clearSelectedTarget(),
      selectPlayerTarget: (characterId: string) =>
        engineRef.current?.selectPlayerTarget(characterId) ?? false,
      setFpsCap: (nextCap: number) => engineRef.current?.setFpsCap(nextCap),
    });

    useImperativeHandle(ref, () => stableHandleRef.current, []);

    useEffect(() => {
      engineRef.current?.updateCallbacks(callbacks);
    }, [callbacks]);

    useEffect(() => {
      engineRef.current?.setFpsCap(fpsCap);
    }, [fpsCap]);

    useEffect(() => {
      if (localSessionId) {
        engineRef.current?.setLocalSessionId(localSessionId);
      }
    }, [localSessionId]);

    useEffect(() => {
      const container = hostRef.current;
      if (!container) return;

      const engine = new IsoWorldEngine(container, {
        mapId,
        localSessionId,
        initialX,
        initialZ,
        initialSelfMeta,
        callbacks: callbacksRef.current,
        initialFpsCap: useHudStore.getState().fpsCap,
        onBackendReady: (backend) => onBackendChange?.(backend),
      });
      engineRef.current = engine;
      onReady?.(stableHandleRef.current);

      return () => {
        engine.dispose();
        if (engineRef.current === engine) {
          engineRef.current = null;
        }
      };
      // Mount once per WorldCanvas session; map switches run via rebuildMap()
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    return (
      <CanvasErrorBoundary
        fallback={
          <div className="flex h-full w-full items-center justify-center bg-[#141a1d] text-sm text-[#e5d5b3]">
            2D 等距画布初始化失败，请刷新页面重试
          </div>
        }
      >
        <div
          ref={hostRef}
          className="h-full w-full select-none overflow-hidden"
          style={{ touchAction: 'none' }}
        />
      </CanvasErrorBoundary>
    );
  }),
);
