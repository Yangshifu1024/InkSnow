import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import {
  SECT_CONFIGS,
  resolveCharacterModelUrl,
  type ResolvedCharacterModel,
} from '@inksnow/shared';
import {
  resolveBakedIsoCharacterKey,
  resolveBakedIsoWeaponKey,
  type IsoCharacterStateKey,
} from '../../game/iso/IsoSpriteRegistry.js';
import type { CharacterPreviewState } from '../../game/types.js';
import {
  BAKED_KEYS_FALLBACK,
  BAKED_WEAPON_KEYS_FALLBACK,
  DIR_LABELS,
  PREVIEW_ANIM_STATES,
  drawIsoCharacterOnStage,
  getCachedBakedSheet,
  getCachedBakedWeaponSheet,
  loadBakedCharacterSheetAsset,
  loadBakedWeaponSheetAsset,
  loadCharacterManifestKeys,
  loadWeaponManifestKeys,
  type LoadedSheetAsset,
} from './characterSheetLoader.js';

export interface CharacterPreviewHandle {
  playSlashShowcase: () => void;
}

export interface CharacterPreviewCanvasProps {
  state: CharacterPreviewState;
  onResolvedChange?: (resolved: ResolvedCharacterModel) => void;
  transparent?: boolean;
  showControls?: boolean;
  dirIndex?: number;
  onDirIndexChange?: (dir: number) => void;
  animState?: IsoCharacterStateKey;
  onAnimStateChange?: (anim: IsoCharacterStateKey) => void;
  className?: string;
}

export const CharacterPreviewCanvas = forwardRef<
  CharacterPreviewHandle,
  CharacterPreviewCanvasProps
>(function CharacterPreviewCanvas(
  {
    state,
    onResolvedChange,
    transparent = true,
    showControls = true,
    dirIndex: controlledDir,
    onDirIndexChange,
    animState: controlledAnim,
    onAnimStateChange,
    className,
  },
  ref,
) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [internalDir, setInternalDir] = useState(0);
  const [internalAnim, setInternalAnim] = useState<IsoCharacterStateKey>('idle');
  const [availableKeys, setAvailableKeys] = useState<string[]>([...BAKED_KEYS_FALLBACK]);
  const [availableWeaponKeys, setAvailableWeaponKeys] = useState<string[]>([
    ...BAKED_WEAPON_KEYS_FALLBACK,
  ]);

  const effectiveDir = controlledDir ?? internalDir;
  const effectiveAnim = controlledAnim ?? internalAnim;

  const updateDir = (next: number | ((prev: number) => number)) => {
    const resolved = typeof next === 'function' ? next(effectiveDir) : next;
    const normalized = ((resolved % 8) + 8) % 8;
    if (controlledDir === undefined) {
      setInternalDir(normalized);
    }
    onDirIndexChange?.(normalized);
  };

  const updateAnim = (next: IsoCharacterStateKey) => {
    if (controlledAnim === undefined) {
      setInternalAnim(next);
    }
    onAnimStateChange?.(next);
  };

  const activeSheetRef = useRef<LoadedSheetAsset | null>(null);
  const activeWeaponSheetRef = useRef<LoadedSheetAsset | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  const dirRef = useRef(effectiveDir);
  dirRef.current = effectiveDir;
  const animRef = useRef(effectiveAnim);
  animRef.current = effectiveAnim;
  const transparentRef = useRef(transparent);
  transparentRef.current = transparent;
  const slashUntilRef = useRef(0);
  const dragRef = useRef({ active: false, startX: 0, startDir: 0 });

  useImperativeHandle(
    ref,
    () => ({
      playSlashShowcase: () => {
        slashUntilRef.current = performance.now() + 720;
      },
    }),
    [],
  );

  // Fetch characters & weapons manifests once via shared loader
  useEffect(() => {
    let cancelled = false;
    loadCharacterManifestKeys().then((keys) => {
      if (!cancelled) {
        setAvailableKeys(keys);
      }
    });
    loadWeaponManifestKeys().then((keys) => {
      if (!cancelled) {
        setAvailableWeaponKeys(keys);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Load baked 8-direction body & weapon sheets for current preview state
  useEffect(() => {
    let cancelled = false;
    const desired = resolveCharacterModelUrl({
      sect: state.sect,
      gender: state.gender,
      jobTier: state.jobTier,
      faction: state.faction,
    });
    const bakedKey = resolveBakedIsoCharacterKey(
      state.sect,
      state.gender,
      state.jobTier,
      state.faction,
      availableKeys,
    );
    onResolvedChange?.({
      key: bakedKey,
      requestedKey: desired.requestedKey,
      url: `./assets/iso/characters/${bakedKey}.json`,
      isFallback: bakedKey !== desired.requestedKey,
    });

    const cached = getCachedBakedSheet(bakedKey);
    if (cached) {
      activeSheetRef.current = cached;
    } else {
      loadBakedCharacterSheetAsset(bakedKey).then((loaded) => {
        if (!cancelled && loaded) {
          activeSheetRef.current = loaded;
        }
      });
    }

    const weaponItemId = state.weaponItemId || SECT_CONFIGS[state.sect].starterWeaponId;
    const weaponKey = resolveBakedIsoWeaponKey(
      weaponItemId,
      state.sect,
      state.faction,
      availableWeaponKeys,
    );
    if (!weaponKey) {
      activeWeaponSheetRef.current = null;
    } else {
      const cachedWp = getCachedBakedWeaponSheet(weaponKey);
      if (cachedWp) {
        activeWeaponSheetRef.current = cachedWp;
      } else {
        loadBakedWeaponSheetAsset(weaponKey).then((loaded) => {
          if (!cancelled) {
            activeWeaponSheetRef.current = loaded;
          }
        });
      }
    }

    return () => {
      cancelled = true;
    };
  }, [
    state.sect,
    state.gender,
    state.jobTier,
    state.faction,
    state.weaponItemId,
    availableKeys,
    availableWeaponKeys,
    onResolvedChange,
  ]);

  // 2.5D courtyard stage render loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let rafId = 0;
    const startMs = performance.now();

    const draw = (now: number) => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.max(120, Math.round(rect.width * dpr));
      const targetH = Math.max(120, Math.round(rect.height * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, targetW, targetH);
        const cx = targetW * 0.5;
        const baseY = targetH * 0.78;
        const tSec = (now - startMs) * 0.001;
        const cur = stateRef.current;

        if (!transparentRef.current) {
          const bgGrad = ctx.createRadialGradient(
            cx,
            baseY - 60 * dpr,
            20 * dpr,
            cx,
            baseY - 40 * dpr,
            targetW * 0.55,
          );
          bgGrad.addColorStop(0, 'rgba(24, 34, 42, 0.55)');
          bgGrad.addColorStop(1, 'rgba(16, 24, 30, 0)');
          ctx.fillStyle = bgGrad;
          ctx.fillRect(0, 0, targetW, targetH);
        }

        const drawSize = Math.min(targetW * 0.56, targetH * 0.62, 260 * dpr);
        const slashActive = now < slashUntilRef.current;
        const slashProgress = slashActive
          ? 1 - (slashUntilRef.current - now) / 720
          : null;

        drawIsoCharacterOnStage(ctx, {
          sheet: activeSheetRef.current,
          weaponSheet: activeWeaponSheetRef.current,
          footX: cx,
          footY: baseY,
          drawSize,
          dir: dirRef.current,
          animState: slashActive ? 'slash' : animRef.current,
          tSec,
          faction: cur.faction,
          weaponEnhance: cur.weaponEnhance ?? 0,
          cloakId: cur.cloakId,
          cloakDye: cur.cloakDye ?? 'default',
          hideCloak: cur.hideCloak ?? false,
          isSelected: true,
          slashProgress,
          dpr,
        });
      }
      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, []);

  return (
    <div
      className={`relative h-full w-full select-none overflow-hidden ${className ?? ''}`}
      onPointerDown={(e) => {
        dragRef.current = { active: true, startX: e.clientX, startDir: dirRef.current };
      }}
      onPointerMove={(e) => {
        if (!dragRef.current.active) return;
        const step = Math.round((e.clientX - dragRef.current.startX) / 28);
        updateDir((((dragRef.current.startDir + step) % 8) + 8) % 8);
      }}
      onPointerUp={() => {
        dragRef.current.active = false;
      }}
      onPointerLeave={() => {
        dragRef.current.active = false;
      }}
    >
      <canvas ref={canvasRef} className="h-full w-full cursor-grab active:cursor-grabbing" />

      {showControls && (
        <div
          className="pointer-events-auto absolute inset-x-3 bottom-3 z-20 flex flex-wrap items-center justify-between gap-2 text-[11px]"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="inksnow-stage-glass flex items-center gap-1 rounded-xl px-2.5 py-1">
            <button
              type="button"
              onClick={() => updateDir((d) => (d + 7) % 8)}
              className="rounded px-1.5 py-0.5 text-[#f2cf82] hover:bg-white/10"
              title="逆时针转身"
            >
              ↺
            </button>
            <span className="min-w-10 text-center text-[#eee5d4]">
              {DIR_LABELS[effectiveDir]}
            </span>
            <button
              type="button"
              onClick={() => updateDir((d) => (d + 1) % 8)}
              className="rounded px-1.5 py-0.5 text-[#f2cf82] hover:bg-white/10"
              title="顺时针转身"
            >
              ↻
            </button>
          </div>

          <div className="inksnow-stage-glass flex items-center gap-1 rounded-xl p-1">
            {PREVIEW_ANIM_STATES.map((st) => (
              <button
                key={st.key}
                type="button"
                onClick={() => {
                  updateAnim(st.key);
                  if (st.key === 'slash') {
                    slashUntilRef.current = performance.now() + 720;
                  }
                }}
                className={`rounded-lg px-2.5 py-0.5 transition ${
                  effectiveAnim === st.key
                    ? 'bg-[#d9a74a] font-bold text-[#141a1d]'
                    : 'text-[#e8decb] hover:bg-white/10'
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
});
