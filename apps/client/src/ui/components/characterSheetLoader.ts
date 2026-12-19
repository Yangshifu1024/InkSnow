import {
  CLOAK_DYE_PALETTE,
  getEnhanceVfxSpec,
  type CloakDye,
  type Faction,
} from '@inksnow/shared';
import {
  resolveCharacterSheetFrameRect,
  resolveCloakAssetInfo,
  type BakedCharacterMeta,
  type IsoCharacterStateKey,
} from '../../game/iso/IsoSpriteRegistry.js';

const previewCloakImageCache = new Map<string, HTMLImageElement | null>();
const previewCloakTintedCache = new Map<string, HTMLCanvasElement>();
let previewCloakManifestKeys: Set<string> | null = null;
let previewCloakManifestLoading = false;
const previewCloakSheetCache = new Map<string, LoadedSheetAsset | null>();
const previewCloakTintedSheetCache = new Map<string, HTMLCanvasElement>();

function ensurePreviewCloakManifestLoaded(): void {
  if (previewCloakManifestKeys !== null || previewCloakManifestLoading || typeof fetch === 'undefined') {
    return;
  }
  previewCloakManifestLoading = true;
  fetch('./assets/iso/cloaks/cloaks_manifest.json')
    .then((r) => (r.ok ? r.json() : null))
    .then((mf: Record<string, string> | null) => {
      previewCloakManifestKeys = new Set(mf ? Object.keys(mf) : []);
    })
    .catch(() => {
      previewCloakManifestKeys = new Set();
    })
    .finally(() => {
      previewCloakManifestLoading = false;
    });
}

function getPreviewBakedCloakSheet(
  cloakId: string,
  faction: Faction,
): { sheet: LoadedSheetAsset; key: string; isLegendary: boolean } | null {
  const info = resolveCloakAssetInfo(cloakId, faction);
  if (!info) return null;
  ensurePreviewCloakManifestLoaded();
  if (!previewCloakManifestKeys || !previewCloakManifestKeys.has(info.key)) {
    return null;
  }
  if (previewCloakSheetCache.has(info.key)) {
    const cached = previewCloakSheetCache.get(info.key);
    return cached ? { sheet: cached, key: info.key, isLegendary: info.isLegendary } : null;
  }
  previewCloakSheetCache.set(info.key, null);
  fetch(`./assets/iso/cloaks/${info.key}.json`)
    .then((r) => (r.ok ? r.json() : null))
    .then((meta: BakedCharacterMeta | null) => {
      if (!meta || typeof Image === 'undefined') return;
      const img = new Image();
      img.onload = () => {
        previewCloakSheetCache.set(info.key, { meta, img });
      };
      img.src = meta.image;
    })
    .catch(() => {});
  return null;
}

function getTintedPreviewCloakSheet(
  img: HTMLImageElement,
  key: string,
  dyeHex: string,
): CanvasImageSource {
  const cacheKey = `sheet:${key}:${dyeHex}`;
  const existing = previewCloakTintedSheetCache.get(cacheKey);
  if (existing) return existing;
  if (typeof document === 'undefined') return img;
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  if (!w || !h) return img;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const cctx = canvas.getContext('2d');
  if (!cctx) return img;
  cctx.drawImage(img, 0, 0, w, h);
  cctx.globalCompositeOperation = 'source-atop';
  cctx.fillStyle = dyeHex;
  cctx.globalAlpha = 0.52;
  cctx.fillRect(0, 0, w, h);
  cctx.globalCompositeOperation = 'multiply';
  cctx.globalAlpha = 0.28;
  cctx.fillRect(0, 0, w, h);
  cctx.globalCompositeOperation = 'destination-in';
  cctx.globalAlpha = 1;
  cctx.drawImage(img, 0, 0, w, h);
  previewCloakTintedSheetCache.set(cacheKey, canvas);
  return canvas;
}

function getPreviewCloakImage(cloakId: string, faction: Faction): {
  img: HTMLImageElement | null;
  key: string;
  tier: number;
  isLegendary: boolean;
} | null {
  const info = resolveCloakAssetInfo(cloakId, faction);
  if (!info) return null;
  const cached = previewCloakImageCache.get(info.key);
  if (cached !== undefined) {
    return { img: cached, key: info.key, tier: info.tier, isLegendary: info.isLegendary };
  }
  previewCloakImageCache.set(info.key, null);
  if (typeof Image !== 'undefined') {
    const img = new Image();
    img.onload = () => {
      previewCloakImageCache.set(info.key, img);
    };
    img.src = info.url;
  }
  return { img: null, key: info.key, tier: info.tier, isLegendary: info.isLegendary };
}

function getTintedPreviewCloakSource(
  img: HTMLImageElement,
  key: string,
  dyeHex: string,
): CanvasImageSource {
  const cacheKey = `${key}:${dyeHex}`;
  const existing = previewCloakTintedCache.get(cacheKey);
  if (existing) return existing;
  if (typeof document === 'undefined') return img;
  const w = img.naturalWidth || img.width || 128;
  const h = img.naturalHeight || img.height || 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const cctx = canvas.getContext('2d');
  if (!cctx) return img;
  cctx.drawImage(img, 0, 0, w, h);
  cctx.globalCompositeOperation = 'source-atop';
  cctx.fillStyle = dyeHex;
  cctx.globalAlpha = 0.52;
  cctx.fillRect(0, 0, w, h);
  cctx.globalCompositeOperation = 'multiply';
  cctx.globalAlpha = 0.28;
  cctx.fillRect(0, 0, w, h);
  cctx.globalCompositeOperation = 'destination-in';
  cctx.globalAlpha = 1;
  cctx.drawImage(img, 0, 0, w, h);
  previewCloakTintedCache.set(cacheKey, canvas);
  return canvas;
}

export const DIR_LABELS = [
  '正面',
  '西南',
  '左侧',
  '西北',
  '背面',
  '东北',
  '右侧',
  '东南',
] as const;

export const PREVIEW_ANIM_STATES: Array<{ key: IsoCharacterStateKey; label: string }> = [
  { key: 'idle', label: '站姿' },
  { key: 'run', label: '疾跑' },
  { key: 'slash', label: '招式' },
  { key: 'sit', label: '调息' },
];

export const BAKED_KEYS_FALLBACK = [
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
  'sword_male_t0',
  'sword_female_t0',
] as const;

export const BAKED_WEAPON_KEYS_FALLBACK = [
  'blade_wp_lv1',
  'blade_wp_lv10_righteous',
  'blade_wp_lv10_evil',
  'blade_wp_lv20_righteous',
  'blade_wp_lv20_evil',
  'blade_wp_lv30_righteous',
  'blade_wp_lv30_evil',
  'blade_wp_lv40_righteous',
  'blade_wp_lv40_evil',
  'blade_wp_lv50_righteous',
  'blade_wp_lv50_evil',
  'blade_wp_lv60_righteous',
  'blade_wp_lv60_evil',
  'blade_wp_lv70_righteous',
  'blade_wp_lv70_evil',
  'blade_wp_lv80_righteous',
  'blade_wp_lv80_evil',
  'blade_wp_lv90_righteous',
  'blade_wp_lv90_evil',
  'blade_wp_lv100_righteous',
  'blade_wp_lv100_evil',
] as const;

export interface LoadedSheetAsset {
  meta: BakedCharacterMeta;
  img: HTMLImageElement;
}

let cachedManifestKeys: string[] | null = null;
let manifestPromise: Promise<string[]> | null = null;
const sheetCache = new Map<string, LoadedSheetAsset>();
const sheetPromiseCache = new Map<string, Promise<LoadedSheetAsset | null>>();

let cachedWeaponManifestKeys: string[] | null = null;
let weaponManifestPromise: Promise<string[]> | null = null;
const weaponSheetCache = new Map<string, LoadedSheetAsset>();
const weaponSheetPromiseCache = new Map<string, Promise<LoadedSheetAsset | null>>();

/** Loads and caches the baked character manifest keys once per session. */
export function loadCharacterManifestKeys(): Promise<string[]> {
  if (cachedManifestKeys) {
    return Promise.resolve(cachedManifestKeys);
  }
  if (!manifestPromise) {
    manifestPromise = fetch('./assets/iso/characters/characters_manifest.json')
      .then((r) => (r.ok ? r.json() : null))
      .then((manifest: Record<string, string> | null) => {
        if (manifest && Object.keys(manifest).length > 0) {
          cachedManifestKeys = Object.keys(manifest);
          return cachedManifestKeys;
        }
        return [...BAKED_KEYS_FALLBACK];
      })
      .catch(() => [...BAKED_KEYS_FALLBACK]);
  }
  return manifestPromise;
}

/** Returns an already-loaded character sheet asset if cached synchronously. */
export function getCachedBakedSheet(bakedKey: string): LoadedSheetAsset | null {
  return sheetCache.get(bakedKey) ?? null;
}

/** Loads and caches a baked 8-direction spritesheet + metadata, deduplicating in-flight requests. */
export function loadBakedCharacterSheetAsset(
  bakedKey: string,
): Promise<LoadedSheetAsset | null> {
  const existing = sheetCache.get(bakedKey);
  if (existing) {
    return Promise.resolve(existing);
  }
  const inflight = sheetPromiseCache.get(bakedKey);
  if (inflight) {
    return inflight;
  }

  const promise = fetch(`./assets/iso/characters/${bakedKey}.json`)
    .then((r) => (r.ok ? r.json() : null))
    .then(
      (meta: BakedCharacterMeta | null) =>
        new Promise<LoadedSheetAsset | null>((resolve) => {
          if (!meta) {
            resolve(null);
            return;
          }
          const img = new Image();
          img.onload = () => {
            const loaded: LoadedSheetAsset = { meta, img };
            sheetCache.set(bakedKey, loaded);
            resolve(loaded);
          };
          img.onerror = () => resolve(null);
          img.src = meta.image;
        }),
    )
    .catch(() => null)
    .finally(() => {
      sheetPromiseCache.delete(bakedKey);
    });

  sheetPromiseCache.set(bakedKey, promise);
  return promise;
}

/** Loads and caches the baked weapon manifest keys once per session. */
export function loadWeaponManifestKeys(): Promise<string[]> {
  if (cachedWeaponManifestKeys) {
    return Promise.resolve(cachedWeaponManifestKeys);
  }
  if (!weaponManifestPromise) {
    weaponManifestPromise = fetch('./assets/iso/weapons/weapons_manifest.json')
      .then((r) => (r.ok ? r.json() : null))
      .then((manifest: Record<string, string> | null) => {
        if (manifest && Object.keys(manifest).length > 0) {
          cachedWeaponManifestKeys = Object.keys(manifest);
          return cachedWeaponManifestKeys;
        }
        return [...BAKED_WEAPON_KEYS_FALLBACK];
      })
      .catch(() => [...BAKED_WEAPON_KEYS_FALLBACK]);
  }
  return weaponManifestPromise;
}

/** Returns an already-loaded weapon sheet asset if cached synchronously. */
export function getCachedBakedWeaponSheet(bakedKey: string): LoadedSheetAsset | null {
  return weaponSheetCache.get(bakedKey) ?? null;
}

/** Loads and caches a baked 8-direction weapon overlay spritesheet + metadata. */
export function loadBakedWeaponSheetAsset(
  bakedKey: string,
): Promise<LoadedSheetAsset | null> {
  const existing = weaponSheetCache.get(bakedKey);
  if (existing) {
    return Promise.resolve(existing);
  }
  const inflight = weaponSheetPromiseCache.get(bakedKey);
  if (inflight) {
    return inflight;
  }

  const promise = fetch(`./assets/iso/weapons/${bakedKey}.json`)
    .then((r) => (r.ok ? r.json() : null))
    .then(
      (meta: BakedCharacterMeta | null) =>
        new Promise<LoadedSheetAsset | null>((resolve) => {
          if (!meta) {
            resolve(null);
            return;
          }
          const img = new Image();
          img.onload = () => {
            const loaded: LoadedSheetAsset = { meta, img };
            weaponSheetCache.set(bakedKey, loaded);
            resolve(loaded);
          };
          img.onerror = () => resolve(null);
          img.src = meta.image;
        }),
    )
    .catch(() => null)
    .finally(() => {
      weaponSheetPromiseCache.delete(bakedKey);
    });

  weaponSheetPromiseCache.set(bakedKey, promise);
  return promise;
}

export interface DrawIsoCharacterStageOptions {
  sheet: LoadedSheetAsset | null;
  weaponSheet?: LoadedSheetAsset | null;
  footX: number;
  footY: number;
  drawSize: number;
  dir: number;
  animState: IsoCharacterStateKey;
  tSec: number;
  faction: Faction;
  weaponEnhance?: number;
  cloakId?: string;
  cloakDye?: CloakDye;
  hideCloak?: boolean;
  isSelected?: boolean;
  isHovered?: boolean;
  slashProgress?: number | null;
  dpr: number;
}

function getFactionGlowColors(faction: Faction): {
  stroke: string;
  rgbaOuter: string;
  rgbaInner: string;
} {
  if (faction === 'evil') {
    return {
      stroke: '#f43f5e',
      rgbaOuter: 'rgba(244, 63, 94, 0.24)',
      rgbaInner: 'rgba(244, 63, 94, 0.08)',
    };
  }
  if (faction === 'righteous') {
    return {
      stroke: '#38bdf8',
      rgbaOuter: 'rgba(56, 189, 248, 0.24)',
      rgbaInner: 'rgba(56, 189, 248, 0.08)',
    };
  }
  return {
    stroke: '#f2cf82',
    rgbaOuter: 'rgba(242, 207, 130, 0.26)',
    rgbaInner: 'rgba(242, 207, 130, 0.08)',
  };
}

function shadePreviewHex(hex: string, factor: number): string {
  const clean = hex.startsWith('#') ? hex.slice(1) : hex;
  const num = parseInt(clean, 16);
  const r = Math.max(0, Math.min(255, Math.round(((num >> 16) & 255) * factor)));
  const g = Math.max(0, Math.min(255, Math.round(((num >> 8) & 255) * factor)));
  const b = Math.max(0, Math.min(255, Math.round((num & 255) * factor)));
  return `rgb(${r}, ${g}, ${b})`;
}

function drawPreviewPoly(
  ctx: CanvasRenderingContext2D,
  pts: Array<[number, number]>,
  fillStyle: string,
  alpha: number,
): void {
  if (pts.length < 3) return;
  ctx.beginPath();
  ctx.moveTo(pts[0]![0], pts[0]![1]);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i]![0], pts[i]![1]);
  }
  ctx.closePath();
  ctx.fillStyle = fillStyle;
  ctx.globalAlpha = alpha;
  ctx.fill();
}

const PREVIEW_CLOAK_HEIGHT_BY_TIER: Record<number, number> = {
  1: 35,
  2: 38,
  3: 40,
  4: 43,
  5: 45,
};

function drawPreviewCloak(
  ctx: CanvasRenderingContext2D,
  footX: number,
  footY: number,
  drawSize: number,
  dir: number,
  cloakId: string,
  cloakDye: CloakDye,
  faction: Faction,
  tSec: number,
  animState: IsoCharacterStateKey,
): void {
  const u = drawSize / 150;
  const moving = animState === 'run';
  const yOff = animState === 'sit' ? 10 * u : 0;
  const asset = getPreviewCloakImage(cloakId, faction);
  if (asset?.img && (asset.img.naturalWidth || asset.img.width) > 0) {
    const img = asset.img;
    const rawW = img.naturalWidth || img.width || 128;
    const rawH = img.naturalHeight || img.height || 128;
    const targetH = (asset.isLegendary ? 48 : (PREVIEW_CLOAK_HEIGHT_BY_TIER[asset.tier] ?? 35)) * u;
    const baseScale = targetH / Math.max(1, rawH * 0.72);
    const swaySkew = Math.sin(tSec * (moving ? 9.5 : 2.6)) * (moving ? 0.08 : 0.035);
    const hemSquash = moving ? 1 - Math.abs(Math.sin(tSec * 9.5)) * 0.06 : 1;
    const shoulderY = (asset.isLegendary ? -49 : -48) * u + yOff;

    const source: CanvasImageSource =
      cloakDye === 'default'
        ? img
        : getTintedPreviewCloakSource(
            img,
            asset.key,
            (CLOAK_DYE_PALETTE[cloakDye] ?? CLOAK_DYE_PALETTE.default).hex,
          );

    let px = footX;
    let py = footY + shoulderY;
    let sx = baseScale;
    let sy = baseScale * hemSquash;
    let skX = 0;
    let skY = 0;

    if (dir === 3 || dir === 4 || dir === 5) {
      px += (dir === 3 ? 3 : dir === 5 ? -3 : 0) * u;
      sx = baseScale * (dir === 4 ? 0.96 : 0.88);
      skX = (dir === 3 ? 0.09 : dir === 5 ? -0.09 : 0) + swaySkew;
      skY = dir === 3 ? 0.04 : dir === 5 ? -0.04 : 0;
    } else if (dir === 2 || dir === 6) {
      const trail = dir === 2 ? 1 : -1;
      px += trail * 5 * u;
      py += u;
      sx = baseScale * 0.62;
      sy = baseScale * 0.96 * hemSquash;
      skX = trail * (0.28 + (moving ? 0.14 : 0)) + swaySkew * 0.5;
      skY = trail * 0.05;
    } else {
      px += (dir === 1 ? 3 : dir === 7 ? -3 : 0) * u;
      py += u;
      sx = baseScale * 1.06;
      sy = baseScale * 0.95 * hemSquash;
      skX = (dir === 1 ? 0.08 : dir === 7 ? -0.08 : 0) + swaySkew * 0.65;
    }

    ctx.save();
    if (asset.isLegendary) {
      const dye = CLOAK_DYE_PALETTE[cloakDye] ?? CLOAK_DYE_PALETTE.default;
      const auraCol = cloakDye === 'default' ? (faction === 'evil' ? '#fb7185' : '#7dd3fc') : dye.hex;
      const cy = py + targetH * 0.48;
      ctx.beginPath();
      ctx.moveTo(px, cy - 19 * u);
      ctx.lineTo(px + 17 * u, cy);
      ctx.lineTo(px, cy + 19 * u);
      ctx.lineTo(px - 17 * u, cy);
      ctx.closePath();
      ctx.strokeStyle = auraCol;
      ctx.lineWidth = Math.max(1.2, 1.5 * u);
      ctx.globalAlpha = 0.6;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    ctx.translate(px, py);
    ctx.transform(1, skY, skX, 1, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, -rawW * 0.5 * sx, -rawH * 0.16 * sy, rawW * sx, rawH * sy);
    ctx.restore();
    return;
  }

  const dye = CLOAK_DYE_PALETTE[cloakDye] ?? CLOAK_DYE_PALETTE.default;
  const cloakCol =
    cloakDye === 'default'
      ? faction === 'evil'
        ? '#b91c1c'
        : '#3b82f6'
      : dye.hex;
  const litCol = shadePreviewHex(cloakCol, 1.24);
  const midCol = shadePreviewHex(cloakCol, 1.0);
  const darkCol = shadePreviewHex(cloakCol, 0.72);
  const hemCol = shadePreviewHex(cloakCol, 0.56);
  const sway = Math.sin(tSec * (moving ? 9.5 : 2.6)) * (moving ? 3.2 : 1.6) * u;
  const hemLift = (moving ? Math.abs(Math.sin(tSec * 9.5)) * 2.4 : 0) * u;
  const p = (x: number, y: number): [number, number] => [footX + x * u, footY + y * u + yOff];

  if (dir === 3 || dir === 4 || dir === 5) {
    const xShift = dir === 3 ? 3 : dir === 5 ? -3 : 0;
    const topY = -46;
    const hemY = -12 - hemLift / Math.max(0.01, u);
    const sw = sway / Math.max(0.01, u);
    drawPreviewPoly(
      ctx,
      [p(xShift - 10, topY), p(xShift - 3, topY + 1), p(xShift - 6 + sw * 0.85, hemY - 2), p(xShift - 16 + sw, hemY - 5)],
      darkCol,
      0.95,
    );
    drawPreviewPoly(
      ctx,
      [p(xShift + 3, topY + 1), p(xShift + 10, topY), p(xShift + 16 + sw, hemY - 5), p(xShift + 6 + sw * 0.85, hemY - 2)],
      midCol,
      0.95,
    );
    drawPreviewPoly(
      ctx,
      [p(xShift - 3, topY + 1), p(xShift + 3, topY + 1), p(xShift + 6 + sw * 0.85, hemY - 2), p(xShift + sw * 0.9, hemY + 1), p(xShift - 6 + sw * 0.85, hemY - 2)],
      litCol,
      0.96,
    );
    drawPreviewPoly(
      ctx,
      [p(xShift - 9, topY), p(xShift, topY - 3), p(xShift + 9, topY), p(xShift, topY + 4)],
      litCol,
      0.97,
    );
    drawPreviewPoly(
      ctx,
      [p(xShift - 16 + sw, hemY - 5), p(xShift + sw * 0.9, hemY + 1), p(xShift + 16 + sw, hemY - 5), p(xShift + 13 + sw * 0.92, hemY), p(xShift + sw * 0.9, hemY + 4), p(xShift - 13 + sw * 0.92, hemY)],
      hemCol,
      0.92,
    );
  } else if (dir === 2 || dir === 6) {
    const trail = dir === 2 ? 1 : -1;
    const topY = -45;
    const hemY = -13 - hemLift / Math.max(0.01, u);
    const sw = sway / Math.max(0.01, u);
    const tail = moving ? 6 : 2;
    drawPreviewPoly(
      ctx,
      [p(trail * 2, topY), p(trail * 9, topY + 3), p(trail * (17 + tail) + sw * 0.6, hemY - 4), p(trail * (7 + tail * 0.4) + sw * 0.4, hemY)],
      midCol,
      0.92,
    );
    drawPreviewPoly(
      ctx,
      [p(trail * 5, topY + 1), p(trail * 10, topY + 4), p(trail * (19 + tail) + sw * 0.7, hemY - 5), p(trail * (12 + tail * 0.5) + sw * 0.5, hemY - 2)],
      litCol,
      0.94,
    );
    drawPreviewPoly(
      ctx,
      [p(trail * 7 + tail * 0.4 + sw * 0.4, hemY), p(trail * (19 + tail) + sw * 0.7, hemY - 5), p(trail * (16 + tail * 0.8) + sw * 0.6, hemY + 2), p(trail * (5 + tail * 0.3) + sw * 0.35, hemY + 3)],
      hemCol,
      0.9,
    );
  } else {
    const xShift = dir === 1 ? 3 : dir === 7 ? -3 : 0;
    const topY = -44;
    const hemY = -14 - hemLift / Math.max(0.01, u);
    const sw = sway / Math.max(0.01, u);
    drawPreviewPoly(
      ctx,
      [p(xShift - 11, topY + 1), p(xShift - 6, topY - 1), p(xShift - 8 + sw * 0.7, hemY), p(xShift - 17 + sw, hemY - 3)],
      midCol,
      0.88,
    );
    drawPreviewPoly(
      ctx,
      [p(xShift + 6, topY - 1), p(xShift + 11, topY + 1), p(xShift + 17 + sw, hemY - 3), p(xShift + 8 + sw * 0.7, hemY)],
      litCol,
      0.88,
    );
  }
  ctx.globalAlpha = 1;
}

/**
 * Draws a baked 2.5D character directly onto a transparent sunlit courtyard stage
 * with warm umber contact shadow, subtle faction/enhance floor aura, cloak indicator,
 * crisp supersampled spritesheet frame, and optional slash showcase arc.
 */
export function drawIsoCharacterOnStage(
  ctx: CanvasRenderingContext2D,
  opts: DrawIsoCharacterStageOptions,
): void {
  const {
    sheet,
    weaponSheet = null,
    footX,
    footY,
    drawSize,
    dir,
    animState,
    tSec,
    faction,
    weaponEnhance = 0,
    cloakId,
    cloakDye = 'default',
    hideCloak = false,
    isSelected = false,
    isHovered = false,
    slashProgress = null,
    dpr,
  } = opts;

  ctx.save();

  // 1. Warm umber contact shadow on the sunlit stone courtyard
  const shadowRx = drawSize * 0.21;
  const shadowRy = shadowRx * 0.42;
  const shadowCy = footY + drawSize * 0.015;
  ctx.save();
  ctx.translate(footX, shadowCy);
  ctx.scale(1, shadowRy / Math.max(1, shadowRx));
  const shadowGrad = ctx.createRadialGradient(0, 0, shadowRx * 0.12, 0, 0, shadowRx);
  shadowGrad.addColorStop(0, 'rgba(26, 20, 14, 0.42)');
  shadowGrad.addColorStop(0.65, 'rgba(26, 20, 14, 0.22)');
  shadowGrad.addColorStop(1, 'rgba(26, 20, 14, 0)');
  ctx.beginPath();
  ctx.arc(0, 0, shadowRx, 0, Math.PI * 2);
  ctx.fillStyle = shadowGrad;
  ctx.fill();
  ctx.restore();

  // 2. Selection / hover / weapon-enhance floor aura
  const enh = getEnhanceVfxSpec(weaponEnhance, faction);
  if (isSelected || isHovered || (isSelected && enh.tier >= 1)) {
    const glow = getFactionGlowColors(faction);
    const auraRx = drawSize * 0.25;
    const auraRy = auraRx * 0.42;
    const auraCy = footY + drawSize * 0.01;
    const pulse = 0.52 + Math.sin(tSec * 3.4) * 0.18;

    if (isSelected) {
      // Gentle rising sunlit glow behind ankles
      const ankleGrad = ctx.createRadialGradient(
        footX,
        footY - drawSize * 0.08,
        drawSize * 0.02,
        footX,
        footY - drawSize * 0.06,
        drawSize * 0.26,
      );
      ankleGrad.addColorStop(0, glow.rgbaOuter);
      ankleGrad.addColorStop(0.55, glow.rgbaInner);
      ankleGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = ankleGrad;
      ctx.beginPath();
      ctx.arc(footX, footY - drawSize * 0.06, drawSize * 0.26, 0, Math.PI * 2);
      ctx.fill();

      // Subtle pulsing outer halo + inner thin ring
      ctx.beginPath();
      ctx.ellipse(footX, auraCy, auraRx * 1.08, auraRy * 1.08, 0, 0, Math.PI * 2);
      ctx.lineWidth = Math.max(1.5, 2.2 * dpr);
      ctx.strokeStyle = glow.stroke;
      ctx.globalAlpha = pulse * 0.55;
      ctx.stroke();

      ctx.beginPath();
      ctx.ellipse(footX, auraCy, auraRx * 0.92, auraRy * 0.92, 0, 0, Math.PI * 2);
      ctx.lineWidth = Math.max(1, 1.5 * dpr);
      ctx.strokeStyle = glow.stroke;
      ctx.globalAlpha = 0.72;
      ctx.stroke();
      ctx.globalAlpha = 1;

      if (enh.tier >= 1) {
        const enhPulse = 0.58 + Math.sin(tSec * 4.4) * 0.24;
        ctx.beginPath();
        ctx.ellipse(footX, auraCy, auraRx * 0.74, auraRy * 0.74, 0, 0, Math.PI * 2);
        ctx.lineWidth = (enh.tier >= 5 ? 2.4 : 1.7) * dpr;
        ctx.strokeStyle = enh.primaryHex;
        ctx.globalAlpha = enhPulse;
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
    } else if (isHovered) {
      ctx.beginPath();
      ctx.ellipse(footX, auraCy, auraRx * 0.96, auraRy * 0.96, 0, 0, Math.PI * 2);
      ctx.lineWidth = Math.max(1.2, 1.6 * dpr);
      ctx.strokeStyle = 'rgba(242, 207, 130, 0.48)';
      ctx.stroke();
    }
  }

  // 3. Cloak behind hero on front/side directions (only for fallback cutout/poly cloak)
  const normalizedDir = ((dir % 8) + 8) % 8;
  const bakedCloak =
    cloakId && !hideCloak ? getPreviewBakedCloakSheet(cloakId, faction) : null;
  const cloakInFront = normalizedDir === 3 || normalizedDir === 4 || normalizedDir === 5;
  const drawBakedCloakLayer = (): void => {
    if (!bakedCloak) return;
    const cMeta = bakedCloak.sheet.meta;
    const cSpec = cMeta.states[animState] ?? cMeta.states.idle;
    const cFrameIdx = Math.floor(Math.max(0, tSec) * cSpec.fps) % Math.max(1, cSpec.count);
    const cCol = cSpec.startCol + cFrameIdx;
    const cRect = resolveCharacterSheetFrameRect(cMeta, normalizedDir, cCol);
    const cDrawX = footX - drawSize * cMeta.anchorX;
    const cDrawY = footY - drawSize * cMeta.anchorY;
    const cSource: CanvasImageSource =
      cloakDye === 'default'
        ? bakedCloak.sheet.img
        : getTintedPreviewCloakSheet(
            bakedCloak.sheet.img,
            bakedCloak.key,
            (CLOAK_DYE_PALETTE[cloakDye] ?? CLOAK_DYE_PALETTE.default).hex,
          );
    if (bakedCloak.isLegendary) {
      const u = drawSize / 150;
      const dye = CLOAK_DYE_PALETTE[cloakDye] ?? CLOAK_DYE_PALETTE.default;
      const auraCol = cloakDye === 'default' ? (faction === 'evil' ? '#fb7185' : '#7dd3fc') : dye.hex;
      const cy = footY - 28 * u;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(footX, cy - 19 * u);
      ctx.lineTo(footX + 17 * u, cy);
      ctx.lineTo(footX, cy + 19 * u);
      ctx.lineTo(footX - 17 * u, cy);
      ctx.closePath();
      ctx.strokeStyle = auraCol;
      ctx.lineWidth = Math.max(1.2, 1.5 * u);
      ctx.globalAlpha = 0.6;
      ctx.stroke();
      ctx.restore();
    }
    ctx.imageSmoothingEnabled = !cMeta.pixelArt;
    if (!cMeta.pixelArt) {
      ctx.imageSmoothingQuality = 'high';
    }
    ctx.drawImage(
      cSource,
      cRect.x,
      cRect.y,
      cRect.width,
      cRect.height,
      cDrawX,
      cDrawY,
      drawSize,
      drawSize,
    );
  };
  if (cloakId && !hideCloak && !cloakInFront) {
    if (bakedCloak) {
      drawBakedCloakLayer();
    } else {
      drawPreviewCloak(ctx, footX, footY, drawSize, normalizedDir, cloakId, cloakDye, faction, tSec, animState);
    }
  }

  // 4. Crisp 256×256 baked 8-direction character sprite
  if (sheet) {
    const spec = sheet.meta.states[animState] ?? sheet.meta.states.idle;
    const frameIdx = Math.floor(Math.max(0, tSec) * spec.fps) % Math.max(1, spec.count);
    const col = spec.startCol + frameIdx;
    const rectFrame = resolveCharacterSheetFrameRect(sheet.meta, normalizedDir, col);
    const drawX = footX - drawSize * sheet.meta.anchorX;
    const drawY = footY - drawSize * sheet.meta.anchorY;

    ctx.imageSmoothingEnabled = !sheet.meta.pixelArt;
    if (!sheet.meta.pixelArt) {
      ctx.imageSmoothingQuality = 'high';
    }
    ctx.drawImage(
      sheet.img,
      rectFrame.x,
      rectFrame.y,
      rectFrame.width,
      rectFrame.height,
      drawX,
      drawY,
      drawSize,
      drawSize,
    );

    if (cloakId && !hideCloak && cloakInFront) {
      if (bakedCloak) {
        drawBakedCloakLayer();
      } else {
        drawPreviewCloak(ctx, footX, footY, drawSize, normalizedDir, cloakId, cloakDye, faction, tSec, animState);
      }
    }

    if (sheet.meta.splitWeapon && weaponSheet) {
      const wpSpec = weaponSheet.meta.states[animState] ?? weaponSheet.meta.states.idle;
      const wpFrameIdx =
        Math.floor(Math.max(0, tSec) * wpSpec.fps) % Math.max(1, wpSpec.count);
      const wpCol = wpSpec.startCol + wpFrameIdx;
      const wpRect = resolveCharacterSheetFrameRect(
        weaponSheet.meta,
        normalizedDir,
        wpCol,
      );
      const wpDrawX = footX - drawSize * weaponSheet.meta.anchorX;
      const wpDrawY = footY - drawSize * weaponSheet.meta.anchorY;

      ctx.imageSmoothingEnabled = !weaponSheet.meta.pixelArt;
      if (!weaponSheet.meta.pixelArt) {
        ctx.imageSmoothingQuality = 'high';
      }
      ctx.drawImage(
        weaponSheet.img,
        wpRect.x,
        wpRect.y,
        wpRect.width,
        wpRect.height,
        wpDrawX,
        wpDrawY,
        drawSize,
        drawSize,
      );
    }
  }

  // 5. Slash showcase arc overlay
  if (slashProgress !== null && slashProgress >= 0 && slashProgress < 1) {
    ctx.beginPath();
    ctx.arc(
      footX,
      footY - drawSize * 0.34,
      drawSize * 0.31,
      -0.9 + slashProgress * 1.4,
      0.9 + slashProgress * 1.4,
    );
    ctx.lineWidth = Math.max(3, drawSize * 0.028);
    ctx.strokeStyle = faction === 'evil' ? '#f43f5e' : '#38bdf8';
    ctx.globalAlpha = 1 - slashProgress;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  ctx.restore();
}
