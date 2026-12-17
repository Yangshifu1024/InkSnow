import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import {
  CLOAK_DYE_PALETTE,
  getEnhanceVfxSpec,
  resolveCharacterModelUrl,
  type ResolvedCharacterModel,
} from '@inksnow/shared';
import {
  resolveBakedIsoCharacterKey,
  type BakedCharacterMeta,
  type IsoCharacterStateKey,
} from '../../game/iso/IsoSpriteRegistry.js';
import type { CharacterPreviewState } from '../../game/types.js';

export interface CharacterPreviewHandle {
  playSlashShowcase: () => void;
}

export interface CharacterPreviewCanvasProps {
  state: CharacterPreviewState;
  onResolvedChange?: (resolved: ResolvedCharacterModel) => void;
  className?: string;
}

interface LoadedSheetAsset {
  meta: BakedCharacterMeta;
  img: HTMLImageElement;
}

const BAKED_KEYS_FALLBACK = [
  'blade_male_t0',
  'blade_female_t0',
  'blade_male_t1_righteous',
  'blade_male_t1_evil',
  'blade_female_t1_righteous',
  'blade_female_t1_evil',
  'blade_male_t2_righteous',
  'blade_male_t2_evil',
  'blade_female_t2_righteous',
  'blade_female_t2_evil',
  'blade_male_t3_righteous',
  'blade_male_t3_evil',
  'blade_female_t3_righteous',
  'blade_female_t3_evil',
  'blade_male_t4_righteous',
  'blade_male_t4_evil',
  'blade_female_t4_righteous',
  'blade_female_t4_evil',
  'blade_male_t5_righteous',
  'blade_male_t5_evil',
  'blade_female_t5_righteous',
  'blade_female_t5_evil',
] as const;

const DIR_LABELS = ['正面', '西南', '左侧', '西北', '背面', '东北', '右侧', '东南'] as const;

const PREVIEW_STATES: Array<{ key: IsoCharacterStateKey; label: string }> = [
  { key: 'idle', label: '站姿' },
  { key: 'run', label: '疾跑' },
  { key: 'slash', label: '挥刀' },
  { key: 'sit', label: '调息' },
];

export const CharacterPreviewCanvas = forwardRef<
  CharacterPreviewHandle,
  CharacterPreviewCanvasProps
>(function CharacterPreviewCanvas({ state, onResolvedChange, className }, ref) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [dirIndex, setDirIndex] = useState(0);
  const [previewAnim, setPreviewAnim] = useState<IsoCharacterStateKey>('idle');
  const [availableKeys, setAvailableKeys] = useState<string[]>([...BAKED_KEYS_FALLBACK]);

  const sheetCacheRef = useRef(new Map<string, LoadedSheetAsset>());
  const activeSheetRef = useRef<LoadedSheetAsset | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  const dirRef = useRef(dirIndex);
  dirRef.current = dirIndex;
  const animRef = useRef(previewAnim);
  animRef.current = previewAnim;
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

  // Fetch characters manifest once
  useEffect(() => {
    let cancelled = false;
    fetch('./assets/iso/characters/characters_manifest.json')
      .then((r) => (r.ok ? r.json() : null))
      .then((manifest: Record<string, string> | null) => {
        if (!cancelled && manifest && Object.keys(manifest).length > 0) {
          setAvailableKeys(Object.keys(manifest));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // Load baked 8-direction sheet for current preview state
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

    const cached = sheetCacheRef.current.get(bakedKey);
    if (cached) {
      activeSheetRef.current = cached;
      return;
    }

    fetch(`./assets/iso/characters/${bakedKey}.json`)
      .then((r) => (r.ok ? r.json() : null))
      .then((meta: BakedCharacterMeta | null) => {
        if (cancelled || !meta) return;
        const img = new Image();
        img.onload = () => {
          if (cancelled) return;
          const loaded = { meta, img };
          sheetCacheRef.current.set(bakedKey, loaded);
          activeSheetRef.current = loaded;
        };
        img.src = meta.image;
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [state.sect, state.gender, state.jobTier, state.faction, availableKeys, onResolvedChange]);

  // 2D isometric showcase render loop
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
        ctx.save();
        ctx.clearRect(0, 0, targetW, targetH);
        const cx = targetW * 0.5;
        const baseY = targetH * 0.72;
        const tSec = (now - startMs) * 0.001;
        const cur = stateRef.current;

        // Sunny martial-arts pedestal backdrop & isometric tile platform
        const bgGrad = ctx.createRadialGradient(
          cx,
          baseY - 60 * dpr,
          20 * dpr,
          cx,
          baseY - 40 * dpr,
          targetW * 0.6,
        );
        const auraPrimary =
          cur.faction === 'evil'
            ? 'rgba(244, 63, 94, 0.20)'
            : cur.faction === 'righteous'
              ? 'rgba(56, 189, 248, 0.22)'
              : 'rgba(217, 167, 74, 0.20)';
        bgGrad.addColorStop(0, auraPrimary);
        bgGrad.addColorStop(1, 'rgba(16, 24, 30, 0)');
        ctx.fillStyle = bgGrad;
        ctx.fillRect(0, 0, targetW, targetH);

        // Isometric stone plinth
        const rx = Math.min(targetW * 0.34, 155 * dpr);
        const ry = rx * 0.44;
        ctx.beginPath();
        ctx.ellipse(cx, baseY, rx, ry, 0, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(24, 34, 42, 0.85)';
        ctx.fill();
        ctx.lineWidth = 2.5 * dpr;
        ctx.strokeStyle =
          cur.faction === 'evil'
            ? '#f43f5e'
            : cur.faction === 'righteous'
              ? '#38bdf8'
              : '#d9a74a';
        ctx.stroke();

        // Enhance tier aura ring
        const enh = getEnhanceVfxSpec(cur.weaponEnhance ?? 0, cur.faction);
        if (enh.tier >= 1) {
          const pulse = 0.75 + Math.sin(tSec * 4) * 0.2;
          ctx.beginPath();
          ctx.ellipse(cx, baseY, rx * 0.76, ry * 0.76, 0, 0, Math.PI * 2);
          ctx.lineWidth = (enh.tier >= 5 ? 3 : 2) * dpr;
          ctx.strokeStyle = enh.primaryHex;
          ctx.globalAlpha = pulse;
          ctx.stroke();
          ctx.globalAlpha = 1;
        }

        // Cloak indicator ribbon behind hero when equipped
        if (cur.cloakId && !cur.hideCloak) {
          const dye = CLOAK_DYE_PALETTE[cur.cloakDye ?? 'default'] ?? CLOAK_DYE_PALETTE.default;
          const cloakCol =
            (cur.cloakDye ?? 'default') === 'default'
              ? cur.faction === 'evil'
                ? '#b91c1c'
                : '#3b82f6'
              : dye.hex;
          const dir = dirRef.current;
          if (dir >= 2 && dir <= 6) {
            ctx.beginPath();
            ctx.moveTo(cx - 24 * dpr, baseY - 120 * dpr);
            ctx.lineTo(cx + 24 * dpr, baseY - 120 * dpr);
            ctx.lineTo(cx + 34 * dpr, baseY - 26 * dpr);
            ctx.lineTo(cx - 34 * dpr, baseY - 26 * dpr);
            ctx.closePath();
            ctx.fillStyle = cloakCol;
            ctx.globalAlpha = 0.86;
            ctx.fill();
            ctx.globalAlpha = 1;
          }
        }

        // Draw baked 8-direction character sprite
        const sheet = activeSheetRef.current;
        if (sheet) {
          const stateKey: IsoCharacterStateKey =
            now < slashUntilRef.current ? 'slash' : animRef.current;
          const spec = sheet.meta.states[stateKey] ?? sheet.meta.states.idle;
          const frameIdx = Math.floor(tSec * spec.fps) % spec.count;
          const col = spec.startCol + frameIdx;
          const dir = ((dirRef.current % 8) + 8) % 8;

          const fw = sheet.meta.frameWidth;
          const fh = sheet.meta.frameHeight;
          const drawSize = Math.min(targetW * 0.78, targetH * 0.78);
          const drawX = cx - drawSize * sheet.meta.anchorX;
          const drawY = baseY - drawSize * sheet.meta.anchorY;

          ctx.imageSmoothingEnabled = true;
          ctx.drawImage(sheet.img, col * fw, dir * fh, fw, fh, drawX, drawY, drawSize, drawSize);
        }

        // Slash showcase arc overlay
        if (now < slashUntilRef.current) {
          const p = 1 - (slashUntilRef.current - now) / 720;
          ctx.beginPath();
          ctx.arc(cx, baseY - 82 * dpr, 74 * dpr, -0.9 + p * 1.4, 0.9 + p * 1.4);
          ctx.lineWidth = 7 * dpr;
          ctx.strokeStyle = cur.faction === 'evil' ? '#f43f5e' : '#38bdf8';
          ctx.globalAlpha = 1 - p;
          ctx.stroke();
          ctx.globalAlpha = 1;
        }

        ctx.restore();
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
        setDirIndex((((dragRef.current.startDir + step) % 8) + 8) % 8);
      }}
      onPointerUp={() => {
        dragRef.current.active = false;
      }}
      onPointerLeave={() => {
        dragRef.current.active = false;
      }}
    >
      <canvas ref={canvasRef} className="h-full w-full cursor-grab active:cursor-grabbing" />

      {/* 8-direction & animation controls */}
      <div className="pointer-events-auto absolute inset-x-3 bottom-3 z-20 flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-1 rounded-lg border border-[rgba(216,178,108,0.3)] bg-[#0f161b]/80 px-2 py-1 backdrop-blur-sm">
          <button
            type="button"
            onClick={() => setDirIndex((d) => (d + 7) % 8)}
            className="rounded px-1.5 py-0.5 text-[#f2cf82] hover:bg-white/10"
            title="逆时针旋转"
          >
            ↺
          </button>
          <span className="min-w-10 text-center text-[#eee5d4]">{DIR_LABELS[dirIndex]}</span>
          <button
            type="button"
            onClick={() => setDirIndex((d) => (d + 1) % 8)}
            className="rounded px-1.5 py-0.5 text-[#f2cf82] hover:bg-white/10"
            title="顺时针旋转"
          >
            ↻
          </button>
        </div>

        <div className="flex items-center gap-1 rounded-lg border border-[rgba(216,178,108,0.3)] bg-[#0f161b]/80 p-1 backdrop-blur-sm">
          {PREVIEW_STATES.map((st) => (
            <button
              key={st.key}
              type="button"
              onClick={() => setPreviewAnim(st.key)}
              className={`rounded px-2 py-0.5 transition ${
                previewAnim === st.key
                  ? 'bg-[#d9a74a] font-bold text-[#141a1d]'
                  : 'text-[#d6cbb7] hover:bg-white/10'
              }`}
            >
              {st.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
});
