import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  SECT_CONFIGS,
  resolveCharacterModelUrl,
  type CharacterSummary,
  type ResolvedCharacterModel,
} from '@inksnow/shared';
import {
  resolveBakedIsoCharacterKey,
  resolveBakedIsoWeaponKey,
  type IsoCharacterStateKey,
} from '../../game/iso/IsoSpriteRegistry.js';
import {
  BAKED_KEYS_FALLBACK,
  BAKED_WEAPON_KEYS_FALLBACK,
  drawIsoCharacterOnStage,
  getCachedBakedSheet,
  getCachedBakedWeaponSheet,
  loadBakedCharacterSheetAsset,
  loadBakedWeaponSheetAsset,
  loadCharacterManifestKeys,
  loadWeaponManifestKeys,
  type LoadedSheetAsset,
} from './characterSheetLoader.js';
import {
  computeStageSeatMetrics,
  getDepthSortedSeatIndices,
  pickStageSeatAt,
  type StageSeatMetric,
} from './characterStageLayout.js';
import { SectEmblem } from './WuxiaChrome.js';

export interface CharacterStageHandle {
  playSlashShowcase: () => void;
}

export interface CharacterStageCanvasProps {
  characters: CharacterSummary[];
  selectedCharId: string | null;
  dirIndex: number;
  animState: IsoCharacterStateKey;
  onDirChange: (dir: number) => void;
  onSelectChar: (charId: string) => void;
  onEnterChar: (char: CharacterSummary) => void;
  onClickEmptySlot: (slotIndex: number) => void;
  onSelectedResolvedChange?: (resolved: ResolvedCharacterModel | null) => void;
}

function drawEmptySeatMedallion(
  ctx: CanvasRenderingContext2D,
  footX: number,
  footY: number,
  drawSize: number,
  tSec: number,
  seatIndex: number,
  isHovered: boolean,
  dpr: number,
): void {
  const rx = drawSize * 0.24;
  const ry = rx * 0.44;
  const pulse = 0.55 + Math.sin(tSec * 2.2 + seatIndex * 0.9) * 0.18;

  ctx.save();

  // Soft warm stone recess
  ctx.beginPath();
  ctx.ellipse(footX, footY, rx, ry, 0, 0, Math.PI * 2);
  ctx.fillStyle = isHovered ? 'rgba(242, 207, 130, 0.22)' : 'rgba(24, 30, 34, 0.20)';
  ctx.fill();

  // Outer dashed bronze-gold seal ring
  ctx.beginPath();
  ctx.ellipse(footX, footY, rx, ry, 0, 0, Math.PI * 2);
  ctx.setLineDash([6 * dpr, 5 * dpr]);
  ctx.lineWidth = (isHovered ? 2.2 : 1.4) * dpr;
  ctx.strokeStyle = isHovered
    ? 'rgba(246, 223, 173, 0.92)'
    : `rgba(232, 196, 122, ${(0.42 * pulse + 0.18).toFixed(2)})`;
  ctx.stroke();
  ctx.setLineDash([]);

  // Inner subtle lotus ring
  ctx.beginPath();
  ctx.ellipse(footX, footY, rx * 0.68, ry * 0.68, 0, 0, Math.PI * 2);
  ctx.lineWidth = 1.1 * dpr;
  ctx.strokeStyle = isHovered
    ? 'rgba(246, 223, 173, 0.65)'
    : 'rgba(216, 178, 108, 0.30)';
  ctx.stroke();

  // Minimal "+" motif at medallion center
  const armX = rx * 0.22;
  const armY = ry * 0.32;
  ctx.beginPath();
  ctx.moveTo(footX - armX, footY);
  ctx.lineTo(footX + armX, footY);
  ctx.moveTo(footX, footY - armY);
  ctx.lineTo(footX, footY + armY);
  ctx.lineWidth = (isHovered ? 2.2 : 1.6) * dpr;
  ctx.lineCap = 'round';
  ctx.strokeStyle = isHovered
    ? 'rgba(255, 244, 214, 0.95)'
    : `rgba(242, 207, 130, ${(0.55 + pulse * 0.25).toFixed(2)})`;
  ctx.stroke();

  ctx.restore();
}

export const CharacterStageCanvas = forwardRef<
  CharacterStageHandle,
  CharacterStageCanvasProps
>(function CharacterStageCanvas(
  {
    characters,
    selectedCharId,
    dirIndex,
    animState,
    onDirChange,
    onSelectChar,
    onEnterChar,
    onClickEmptySlot,
    onSelectedResolvedChange,
  },
  ref,
) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [stageSize, setStageSize] = useState({ width: 1280, height: 720 });
  const [hoveredSeat, setHoveredSeat] = useState<number | null>(null);
  const [isDraggingSelected, setIsDraggingSelected] = useState(false);
  const [availableKeys, setAvailableKeys] = useState<string[]>([...BAKED_KEYS_FALLBACK]);
  const [availableWeaponKeys, setAvailableWeaponKeys] = useState<string[]>([
    ...BAKED_WEAPON_KEYS_FALLBACK,
  ]);

  const sheetsByCharIdRef = useRef(new Map<string, LoadedSheetAsset>());
  const weaponSheetsByCharIdRef = useRef(new Map<string, LoadedSheetAsset>());
  const slashUntilRef = useRef(0);
  const dragRef = useRef<{
    active: boolean;
    hitIndex: number;
    occupied: boolean;
    startX: number;
    startY: number;
    startDir: number;
    moved: boolean;
  }>({
    active: false,
    hitIndex: -1,
    occupied: false,
    startX: 0,
    startY: 0,
    startDir: 0,
    moved: false,
  });
  const lastClickRef = useRef<{ charId: string; atMs: number }>({ charId: '', atMs: 0 });

  const charactersRef = useRef(characters);
  charactersRef.current = characters;
  const selectedCharIdRef = useRef(selectedCharId);
  selectedCharIdRef.current = selectedCharId;
  const dirIndexRef = useRef(dirIndex);
  dirIndexRef.current = dirIndex;
  const animStateRef = useRef(animState);
  animStateRef.current = animState;
  const hoveredSeatRef = useRef(hoveredSeat);
  hoveredSeatRef.current = hoveredSeat;

  const hasRightPanel = characters.length > 0;
  const metrics = useMemo(
    () => computeStageSeatMetrics(stageSize.width, stageSize.height, hasRightPanel),
    [stageSize.width, stageSize.height, hasRightPanel],
  );
  const metricsRef = useRef<StageSeatMetric[]>(metrics);
  metricsRef.current = metrics;

  useImperativeHandle(
    ref,
    () => ({
      playSlashShowcase: () => {
        slashUntilRef.current = performance.now() + 720;
      },
    }),
    [],
  );

  // Sync container size via ResizeObserver
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const syncSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setStageSize({ width: rect.width, height: rect.height });
      }
    };
    syncSize();
    const ro = new ResizeObserver(syncSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Load baked manifests once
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

  // Preload baked body & weapon sheets for all characters on the stage & report selected resolved model
  useEffect(() => {
    let cancelled = false;
    const activeChars = characters.slice(0, 6);

    for (const char of activeChars) {
      const bakedKey = resolveBakedIsoCharacterKey(
        char.sect,
        char.gender ?? 'male',
        char.jobTier,
        char.faction,
        availableKeys,
      );
      const cached = getCachedBakedSheet(bakedKey);
      if (cached) {
        sheetsByCharIdRef.current.set(char.id, cached);
      } else {
        loadBakedCharacterSheetAsset(bakedKey).then((loaded) => {
          if (!cancelled && loaded) {
            sheetsByCharIdRef.current.set(char.id, loaded);
          }
        });
      }

      const weaponItemId = char.weaponItemId ?? SECT_CONFIGS[char.sect].starterWeaponId;
      const weaponKey = resolveBakedIsoWeaponKey(
        weaponItemId,
        char.sect,
        char.faction,
        availableWeaponKeys,
      );
      if (!weaponKey) {
        weaponSheetsByCharIdRef.current.delete(char.id);
      } else {
        const cachedWp = getCachedBakedWeaponSheet(weaponKey);
        if (cachedWp) {
          weaponSheetsByCharIdRef.current.set(char.id, cachedWp);
        } else {
          loadBakedWeaponSheetAsset(weaponKey).then((loaded) => {
            if (!cancelled && loaded) {
              weaponSheetsByCharIdRef.current.set(char.id, loaded);
            }
          });
        }
      }
    }

    const selected = activeChars.find((c) => c.id === selectedCharId) ?? null;
    if (!selected) {
      onSelectedResolvedChange?.(null);
    } else {
      const desired = resolveCharacterModelUrl({
        sect: selected.sect,
        gender: selected.gender ?? 'male',
        jobTier: selected.jobTier,
        faction: selected.faction,
      });
      const bakedKey = resolveBakedIsoCharacterKey(
        selected.sect,
        selected.gender ?? 'male',
        selected.jobTier,
        selected.faction,
        availableKeys,
      );
      onSelectedResolvedChange?.({
        key: bakedKey,
        requestedKey: desired.requestedKey,
        url: `./assets/iso/characters/${bakedKey}.json`,
        isFallback: bakedKey !== desired.requestedKey,
      });
    }

    return () => {
      cancelled = true;
    };
  }, [characters, selectedCharId, availableKeys, availableWeaponKeys, onSelectedResolvedChange]);

  // Render loop for all 6 seats in depth-sorted order
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let rafId = 0;
    const startMs = performance.now();
    const depthOrder = getDepthSortedSeatIndices();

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
        const tSec = (now - startMs) * 0.001;
        const curChars = charactersRef.current;
        const curMetrics = metricsRef.current;
        const curSelectedId = selectedCharIdRef.current;
        const curHovered = hoveredSeatRef.current;
        const slashActive = now < slashUntilRef.current;
        const slashProgress = slashActive
          ? 1 - (slashUntilRef.current - now) / 720
          : null;

        for (const seatIdx of depthOrder) {
          const m = curMetrics[seatIdx];
          if (!m) continue;
          const footX = m.footX * dpr;
          const footY = m.footY * dpr;
          const char = curChars[seatIdx];

          if (!char) {
            drawEmptySeatMedallion(
              ctx,
              footX,
              footY,
              m.drawSize * dpr,
              tSec,
              seatIdx,
              curHovered === seatIdx,
              dpr,
            );
            continue;
          }

          const isSelected = char.id === curSelectedId;
          const isHovered = curHovered === seatIdx;
          const sheet = sheetsByCharIdRef.current.get(char.id) ?? null;
          const weaponSheet = weaponSheetsByCharIdRef.current.get(char.id) ?? null;
          const drawSize = m.drawSize * (isSelected ? 1.07 : 1) * dpr;

          drawIsoCharacterOnStage(ctx, {
            sheet,
            weaponSheet,
            footX,
            footY,
            drawSize,
            dir: isSelected ? dirIndexRef.current : m.seat.defaultDir,
            animState: isSelected
              ? slashActive
                ? 'slash'
                : animStateRef.current
              : 'idle',
            tSec: isSelected ? tSec : tSec + seatIdx * 0.73,
            faction: char.faction,
            weaponEnhance: char.weaponEnhance ?? 0,
            cloakId: char.cloakId ?? (char.jobTier >= 1 ? 'cloak_lv10' : ''),
            cloakDye: char.cloakDye ?? 'default',
            hideCloak: char.hideCloak ?? false,
            isSelected,
            isHovered,
            slashProgress: isSelected ? slashProgress : null,
            dpr,
          });
        }
      }

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, []);

  function getLocalCoords(e: ReactPointerEvent<HTMLDivElement>): { x: number; y: number } {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  function handlePointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    const { x, y } = getLocalCoords(e);
    const hit = pickStageSeatAt(x, y, metricsRef.current, charactersRef.current.length);
    if (!hit) {
      dragRef.current.active = false;
      return;
    }

    const hitChar = hit.occupied ? charactersRef.current[hit.index] : undefined;
    const canDragRotate = Boolean(hitChar && hitChar.id === selectedCharIdRef.current);

    dragRef.current = {
      active: true,
      hitIndex: hit.index,
      occupied: hit.occupied,
      startX: e.clientX,
      startY: e.clientY,
      startDir: dirIndexRef.current,
      moved: false,
    };

    if (canDragRotate) {
      setIsDraggingSelected(true);
      e.currentTarget.setPointerCapture(e.pointerId);
    }
  }

  function handlePointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    const { x, y } = getLocalCoords(e);
    const drag = dragRef.current;

    if (drag.active && drag.occupied) {
      const hitChar = charactersRef.current[drag.hitIndex];
      if (hitChar && hitChar.id === selectedCharIdRef.current) {
        const dx = e.clientX - drag.startX;
        const dy = e.clientY - drag.startY;
        if (Math.abs(dx) >= 10 || Math.hypot(dx, dy) >= 12) {
          drag.moved = true;
          const step = Math.round(dx / 28);
          onDirChange((((drag.startDir + step) % 8) + 8) % 8);
        }
        return;
      }
    }

    const hit = pickStageSeatAt(x, y, metricsRef.current, charactersRef.current.length);
    setHoveredSeat(hit ? hit.index : null);
  }

  function activateCharacterSeat(char: CharacterSummary) {
    const nowMs = performance.now();
    if (char.id !== selectedCharIdRef.current) {
      onSelectChar(char.id);
      slashUntilRef.current = nowMs + 720;
      lastClickRef.current = { charId: char.id, atMs: nowMs };
      return;
    }
    const isDoubleClick =
      lastClickRef.current.charId === char.id &&
      nowMs - lastClickRef.current.atMs <= 340;
    lastClickRef.current = { charId: char.id, atMs: nowMs };
    if (isDoubleClick) {
      onEnterChar(char);
    }
  }

  function handlePointerUp(e: ReactPointerEvent<HTMLDivElement>) {
    const { active, moved, occupied, hitIndex } = dragRef.current;
    dragRef.current.active = false;
    setIsDraggingSelected(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    if (!active || moved) {
      return;
    }

    if (occupied) {
      const char = charactersRef.current[hitIndex];
      if (!char) return;
      activateCharacterSeat(char);
    } else {
      onClickEmptySlot(hitIndex);
    }
  }

  const hoveredOccupiedSelected =
    hoveredSeat !== null && characters[hoveredSeat]?.id === selectedCharId;

  const cursorClass = isDraggingSelected
    ? 'cursor-grabbing'
    : hoveredOccupiedSelected
      ? 'cursor-grab'
      : hoveredSeat !== null
        ? 'cursor-pointer'
        : 'cursor-default';

  return (
    <div
      ref={containerRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={() => {
        dragRef.current.active = false;
        setIsDraggingSelected(false);
      }}
      onPointerLeave={() => {
        dragRef.current.active = false;
        setIsDraggingSelected(false);
        setHoveredSeat(null);
      }}
      className={`relative h-full w-full select-none overflow-hidden ${cursorClass}`}
    >
      <canvas ref={canvasRef} className="h-full w-full" />

      {/* Crisp floating nameplates & empty-seat stone markers */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {metrics.map((m) => {
          const char = characters[m.seat.index];
          const isHovered = hoveredSeat === m.seat.index;

          if (!char) {
            const visibleOpacity =
              characters.length === 0
                ? isHovered
                  ? 'opacity-100 scale-105'
                  : 'opacity-90'
                : isHovered
                  ? 'opacity-100 scale-105'
                  : 'opacity-85';
            return (
              <button
                key={m.seat.index}
                type="button"
                aria-label={`创建角色 · 虚位${m.seat.numeral}`}
                style={{
                  left: `${m.footX}px`,
                  top: `${m.footY - m.drawSize * 0.14}px`,
                }}
                onPointerDown={(e) => e.stopPropagation()}
                onPointerUp={(e) => e.stopPropagation()}
                onMouseEnter={() => setHoveredSeat(m.seat.index)}
                onMouseLeave={() => setHoveredSeat((cur) => (cur === m.seat.index ? null : cur))}
                onClick={() => onClickEmptySlot(m.seat.index)}
                className={`pointer-events-auto absolute -translate-x-1/2 -translate-y-full cursor-pointer transition-all duration-150 ${visibleOpacity}`}
              >
                <div
                  className={`rounded-full px-3 py-1 text-[11px] font-medium tracking-wide transition-colors ${
                    isHovered
                      ? 'inksnow-nameplate-active text-[#fff8ea]'
                      : 'inksnow-nameplate text-[#f6dfad]'
                  }`}
                >
                  ＋ 虚位 · {m.seat.numeral}
                </div>
              </button>
            );
          }

          const isSelected = char.id === selectedCharId;
          const plateScale = isSelected ? 1.07 : 1;
          const topY = m.footY - m.drawSize * plateScale * 0.68;

          return (
            <button
              key={char.id}
              type="button"
              aria-label={`选择角色 · ${char.name}`}
              aria-pressed={isSelected}
              style={{
                left: `${m.footX}px`,
                top: `${Math.max(78, topY)}px`,
              }}
              onPointerDown={(e) => e.stopPropagation()}
              onPointerUp={(e) => e.stopPropagation()}
              onMouseEnter={() => setHoveredSeat(m.seat.index)}
              onMouseLeave={() => setHoveredSeat((cur) => (cur === m.seat.index ? null : cur))}
              onClick={() => activateCharacterSeat(char)}
              className="pointer-events-auto absolute -translate-x-1/2 -translate-y-full cursor-pointer transition-transform duration-150"
            >
              <div
                className={`flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs ${
                  isSelected
                    ? 'inksnow-nameplate-active scale-105'
                    : isHovered
                      ? 'inksnow-nameplate border-[#f2cf82]/60'
                      : 'inksnow-nameplate'
                }`}
              >
                <SectEmblem
                  sect={char.sect}
                  className={`h-3.5 w-3.5 shrink-0 ${
                    isSelected ? 'text-[#f6dfad]' : 'text-[#d9a74a]'
                  }`}
                />
                <span className="rounded bg-[#d9a74a]/20 px-1 py-0.5 text-[10px] font-bold leading-none text-[#f6dfad]">
                  Lv.{char.level}
                </span>
                <span className="font-serif-wuxia font-bold text-[#fff8ea]">
                  {char.name}
                </span>
              </div>
              {isSelected && (
                <div className="mx-auto mt-0.5 h-1.5 w-1.5 rotate-45 border-b border-r border-[#f2cf82]/85 bg-[#192329]/90" />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
});
