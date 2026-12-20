import {
  Assets,
  Container,
  Graphics,
  Rectangle,
  Texture,
  type Renderer,
} from 'pixi.js';
import { resolveWeaponVisual, type Faction, type Gender, type SectId } from '@inksnow/shared';

const CLOAK_TIER_BY_ID: Record<string, number> = {
  cloak_lv10: 1,
  cloak_lv20: 2,
  cloak_lv40: 3,
  cloak_lv60: 4,
  cloak_lv80: 5,
  cloak_lv100: 6,
};

export interface CloakAssetInfo {
  key: string;
  url: string;
  tier: number;
  isLegendary: boolean;
}

export function resolveCloakAssetInfo(
  cloakId: string,
  faction: Faction,
): CloakAssetInfo | null {
  if (!cloakId) return null;
  const tier = CLOAK_TIER_BY_ID[cloakId] ?? 1;
  const suffix = faction === 'evil' ? 'evil' : 'righteous';
  const key = `cloak_t${tier}_${suffix}`;
  return {
    key,
    url: `./assets/iso/icons/cloaks/${key}.png`,
    tier,
    isLegendary: cloakId === 'cloak_lv100',
  };
}

export interface BuildingPlaqueSpec {
  u: number;
  v: number;
  skewY: number;
  maxWidth: number;
  maxHeight: number;
  surface?: 'light' | 'dark';
}

export interface BakedBuildingMeta {
  image: string;
  label: string;
  width: number;
  height: number;
  anchorX: number;
  anchorY: number;
  worldUnitsWidth: number;
  pixelArt?: boolean;
  hasBakedPlaque?: boolean;
  plaque?: BuildingPlaqueSpec;
}

export interface BakedAnimStateSpec {
  startCol: number;
  count: number;
  fps: number;
}

export type IsoCharacterStateKey = 'idle' | 'run' | 'slash' | 'sit' | 'fall';

export interface BakedCharacterMeta {
  key: string;
  image: string;
  frameWidth: number;
  frameHeight: number;
  cols: number;
  colsPerRow?: number;
  rows: number;
  anchorX: number;
  anchorY: number;
  standingHeightPx?: number;
  pixelArt?: boolean;
  splitWeapon?: boolean;
  states: Record<IsoCharacterStateKey, BakedAnimStateSpec>;
}

/**
 * Computes the pixel rectangle inside a character spritesheet for `(dir, col)`,
 * supporting both single-row (`22×8`) and wrapped (`11×16`) HD sheet layouts.
 */
export function resolveCharacterSheetFrameRect(
  meta: Pick<BakedCharacterMeta, 'frameWidth' | 'frameHeight' | 'cols' | 'colsPerRow'>,
  dir: number,
  col: number,
): { x: number; y: number; width: number; height: number } {
  const colsPerRow = Math.max(1, meta.colsPerRow ?? meta.cols);
  const rowsPerDir = Math.max(1, Math.ceil(meta.cols / colsPerRow));
  const gridCol = col % colsPerRow;
  const gridRow = dir * rowsPerDir + Math.floor(col / colsPerRow);
  return {
    x: gridCol * meta.frameWidth,
    y: gridRow * meta.frameHeight,
    width: meta.frameWidth,
    height: meta.frameHeight,
  };
}

export interface LoadedBakedCharacterSheet {
  meta: BakedCharacterMeta;
  /** frames[dir 0..7][col 0..cols-1] */
  frames: Texture[][];
}

export interface LoadedBakedBuilding {
  meta: BakedBuildingMeta;
  texture: Texture;
}

export interface SpriteCutoutMeta {
  image: string;
  width: number;
  height: number;
  anchorX: number;
  anchorY: number;
  pixelArt?: boolean;
  sheet?: AnimatedMonsterSheetMeta;
}

export interface PropAssetMeta {
  image: string;
  width: number;
  height: number;
  anchorX: number;
  anchorY: number;
  worldUnitsWidth: number;
  sway?: boolean;
  pixelArt?: boolean;
}

export interface LoadedPropAsset {
  meta: PropAssetMeta;
  texture: Texture;
}

export interface TilePatternMeta {
  image: string;
  width: number;
  height: number;
  tileScale?: number;
  pixelArt?: boolean;
}

export interface LoadedTilePattern {
  meta: TilePatternMeta;
  texture: Texture;
}

export type MonsterAnimStateKey = 'idle' | 'run' | 'attack' | 'death';

export interface AnimatedMonsterSheetMeta {
  image: string;
  frameWidth: number;
  frameHeight: number;
  cols: number;
  rows: 4 | 8;
  anchorX: number;
  anchorY: number;
  targetHeightPx: number;
  states: Record<MonsterAnimStateKey, BakedAnimStateSpec>;
}

export interface LoadedAnimatedMonster {
  meta: AnimatedMonsterSheetMeta;
  /** frames[row][col] */
  frames: Texture[][];
}

/**
 * Maps an 8-direction isometric index (0=S, 1=SW, 2=W, 3=NW, 4=N, 5=NE, 6=E, 7=SE)
 * to a spritesheet direction row for either 8-row or 4-row (0=S, 1=W, 2=N, 3=E) sheets.
 */
export function resolveMonsterDirectionRow(isoDir8: number, rows: number): number {
  const d = ((Math.round(isoDir8) % 8) + 8) % 8;
  if (rows >= 8) {
    return d;
  }
  if (d === 0) return 0; // S
  if (d >= 1 && d <= 3) return 1; // SW / W / NW -> W
  if (d === 4) return 2; // N
  return 3; // NE / E / SE -> E
}

export interface LoadedSpriteCutout {
  meta: SpriteCutoutMeta;
  texture: Texture;
}

export type MiscAnimKey =
  | 'quest_ready'
  | 'green_quest_ready'
  | 'quest_done'
  | 'gowaypoint'
  | 'slash_arc_frost'
  | 'slash_arc_ember'
  | 'slash_cleave_frost'
  | 'slash_cleave_ember'
  | 'slash_sweep_frost'
  | 'slash_sweep_ember';

export interface MiscAnimMeta {
  image: string;
  frameWidth: number;
  frameHeight: number;
  cols: number;
  frames: number;
  fps: number;
  anchorX: number;
  anchorY: number;
  pixelArt?: boolean;
}

export interface LoadedMiscAnim {
  meta: MiscAnimMeta;
  frames: Texture[];
}

const DEFAULT_BAKED_CHARACTER_KEYS = [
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

const DEFAULT_BAKED_WEAPON_KEYS = [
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

export function resolveBakedIsoWeaponKey(
  weaponItemId: string,
  sect: SectId,
  faction: Faction,
  availableKeys: ReadonlySet<string> | ReadonlyArray<string>,
): string | null {
  const keySet = availableKeys instanceof Set ? availableKeys : new Set(availableKeys);
  const resolved = resolveWeaponVisual(weaponItemId, sect, undefined, faction);
  const tier = resolved.tier;
  const effectiveSect = (resolved.modelKey.split('_wp_')[0] || sect) as SectId;

  const candidates: string[] = [];
  if (weaponItemId) {
    if (tier >= 1) {
      if (faction === 'righteous' || faction === 'evil') {
        candidates.push(`${weaponItemId}_${faction}`);
      }
      candidates.push(`${weaponItemId}_righteous`);
    }
    candidates.push(weaponItemId);
  }
  candidates.push(resolved.modelKey);

  if (tier >= 1) {
    if (faction === 'righteous' || faction === 'evil') {
      for (let t = tier; t >= 1; t--) {
        candidates.push(`${effectiveSect}_wp_t${t}_${faction}`);
        if (sect !== effectiveSect) {
          candidates.push(`${sect}_wp_t${t}_${faction}`);
        }
      }
    }
    candidates.push(`${effectiveSect}_wp_t${tier}_righteous`);
    candidates.push(`${effectiveSect}_wp_t${tier}_evil`);
    candidates.push(`${effectiveSect}_wp_t${tier}`);
  }

  candidates.push(`${effectiveSect}_wp_lv1`, `${effectiveSect}_wp_t0`);
  if (sect !== effectiveSect) {
    candidates.push(`${sect}_wp_lv1`, `${sect}_wp_t0`);
  }
  candidates.push('blade_wp_lv1', 'blade_wp_t0');

  for (const k of candidates) {
    if (keySet.has(k)) return k;
  }
  return null;
}

export function resolveBakedIsoCharacterKey(
  sect: SectId,
  gender: Gender | undefined,
  jobTier: number,
  faction: Faction,
  availableKeys: ReadonlySet<string> | ReadonlyArray<string>,
): string {
  const keySet = availableKeys instanceof Set ? availableKeys : new Set(availableKeys);
  const safeGender: Gender = gender === 'female' ? 'female' : 'male';
  const otherGender: Gender = safeGender === 'female' ? 'male' : 'female';
  const safeTier = Math.max(0, Math.min(5, Math.floor(jobTier || 0)));
  const candidates: string[] = [];

  if (safeTier >= 1 && (faction === 'righteous' || faction === 'evil')) {
    for (let t = safeTier; t >= 1; t--) {
      candidates.push(`${sect}_${safeGender}_t${t}_${faction}`);
      candidates.push(`blade_${safeGender}_t${t}_${faction}`);
    }
    for (let t = safeTier; t >= 1; t--) {
      candidates.push(`${sect}_${otherGender}_t${t}_${faction}`);
      candidates.push(`blade_${otherGender}_t${t}_${faction}`);
    }
  }

  candidates.push(`${sect}_${safeGender}_t0`);
  candidates.push(`${sect}_${otherGender}_t0`);
  candidates.push(`blade_${safeGender}_t0`);
  candidates.push(`blade_${otherGender}_t0`);
  candidates.push('blade_male_t0');

  for (const k of candidates) {
    if (keySet.has(k)) return k;
  }
  return 'blade_male_t0';
}

export class IsoSpriteRegistry {
  private buildingsManifest: Record<string, BakedBuildingMeta> = {};
  private landmarksManifest: Record<string, BakedBuildingMeta> = {};
  private propsManifest: Record<string, PropAssetMeta> = {};
  private tilesManifest: Record<string, TilePatternMeta> = {};
  private npcsManifest: Record<string, SpriteCutoutMeta> = {};
  private monstersManifest: Record<string, SpriteCutoutMeta> = {};
  private miscManifest: Partial<Record<MiscAnimKey, MiscAnimMeta>> = {};
  private charactersManifest: Record<string, string> = {};
  private weaponsManifest: Record<string, string> = {};
  private cloaksManifest: Record<string, string> = {};
  private buildingTextures = new Map<string, LoadedBakedBuilding>();
  private landmarkTextures = new Map<string, LoadedBakedBuilding>();
  private propAssets = new Map<string, LoadedPropAsset>();
  private tilePatterns = new Map<string, LoadedTilePattern>();
  private npcTextures = new Map<string, LoadedSpriteCutout>();
  private monsterTextures = new Map<string, LoadedSpriteCutout>();
  private animatedMonsters = new Map<string, LoadedAnimatedMonster>();
  private miscAnims = new Map<MiscAnimKey, LoadedMiscAnim>();
  private characterSheets = new Map<string, LoadedBakedCharacterSheet>();
  private characterPromises = new Map<string, Promise<LoadedBakedCharacterSheet | null>>();
  private weaponSheets = new Map<string, LoadedBakedCharacterSheet>();
  private weaponPromises = new Map<string, Promise<LoadedBakedCharacterSheet | null>>();
  private cloakSheets = new Map<string, LoadedBakedCharacterSheet>();
  private cloakPromises = new Map<string, Promise<LoadedBakedCharacterSheet | null>>();
  private cloakTextures = new Map<string, Texture>();
  private itemIconTextures = new Map<string, Texture>();
  private itemIconPromises = new Map<string, Promise<Texture | null>>();
  private propTextures = new Map<string, Texture>();
  private initPromise: Promise<void> | null = null;
  private disposed = false;

  async init(renderer?: Renderer): Promise<void> {
    if (!this.initPromise) {
      this.initPromise = this.loadManifests(renderer);
    }
    return this.initPromise;
  }

  private async loadManifests(renderer?: Renderer): Promise<void> {
    try {
      const [bRes, lRes, pRes, tRes, nRes, mRes, cRes, wRes, clRes, eRes] = await Promise.all([
        fetch('./assets/iso/buildings/buildings_manifest.json'),
        fetch('./assets/iso/landmarks/landmarks_manifest.json'),
        fetch('./assets/iso/props/props_manifest.json'),
        fetch('./assets/iso/tiles/tiles_manifest.json'),
        fetch('./assets/iso/npcs/npcs_manifest.json'),
        fetch('./assets/iso/monsters/monsters_manifest.json'),
        fetch('./assets/iso/characters/characters_manifest.json'),
        fetch('./assets/iso/weapons/weapons_manifest.json'),
        fetch('./assets/iso/cloaks/cloaks_manifest.json').catch(() => null),
        fetch('./assets/iso/effects/misc_manifest.json'),
      ]);
      if (bRes.ok) {
        this.buildingsManifest = (await bRes.json()) as Record<string, BakedBuildingMeta>;
      }
      if (lRes.ok) {
        this.landmarksManifest = (await lRes.json()) as Record<string, BakedBuildingMeta>;
      }
      if (pRes.ok) {
        this.propsManifest = (await pRes.json()) as Record<string, PropAssetMeta>;
      }
      if (tRes.ok) {
        this.tilesManifest = (await tRes.json()) as Record<string, TilePatternMeta>;
      }
      if (nRes.ok) {
        this.npcsManifest = (await nRes.json()) as Record<string, SpriteCutoutMeta>;
      }
      if (mRes.ok) {
        this.monstersManifest = (await mRes.json()) as Record<string, SpriteCutoutMeta>;
      }
      if (cRes.ok) {
        this.charactersManifest = (await cRes.json()) as Record<string, string>;
      }
      if (wRes.ok) {
        this.weaponsManifest = (await wRes.json()) as Record<string, string>;
      }
      if (clRes?.ok) {
        this.cloaksManifest = (await clRes.json()) as Record<string, string>;
      }
      if (eRes.ok) {
        this.miscManifest = (await eRes.json()) as Partial<Record<MiscAnimKey, MiscAnimMeta>>;
      }
    } catch {
      // Fallback gracefully if manifests are unreachable
    }

    if (renderer) {
      this.buildProceduralPropTextures(renderer);
    }

    await Promise.all([
      ...Object.entries(this.buildingsManifest).map(async ([key, meta]) => {
        if (this.disposed) return;
        try {
          const tex = await Assets.load<Texture>(meta.image);
          if (meta.pixelArt !== false) {
            tex.source.scaleMode = 'nearest';
          }
          if (!this.disposed) {
            this.buildingTextures.set(key, { meta, texture: tex });
          }
        } catch {
          // Ignore individual load failures
        }
      }),
      ...Object.entries(this.landmarksManifest).map(async ([key, meta]) => {
        if (this.disposed) return;
        try {
          const tex = await Assets.load<Texture>(meta.image);
          if (meta.pixelArt !== false) {
            tex.source.scaleMode = 'nearest';
          }
          if (!this.disposed) {
            this.landmarkTextures.set(key, { meta, texture: tex });
          }
        } catch {
          // Ignore individual load failures
        }
      }),
      ...Object.entries(this.propsManifest).map(async ([key, meta]) => {
        if (this.disposed) return;
        try {
          const tex = await Assets.load<Texture>(meta.image);
          if (meta.pixelArt !== false) {
            tex.source.scaleMode = 'nearest';
          }
          if (!this.disposed) {
            this.propAssets.set(key, { meta, texture: tex });
          }
        } catch {
          // Ignore individual load failures
        }
      }),
      ...Object.entries(this.tilesManifest).map(async ([key, meta]) => {
        if (this.disposed) return;
        try {
          const tex = await Assets.load<Texture>(meta.image);
          if (meta.pixelArt !== false) {
            tex.source.scaleMode = 'nearest';
          }
          if (!this.disposed) {
            this.tilePatterns.set(key, { meta, texture: tex });
          }
        } catch {
          // Ignore individual load failures
        }
      }),
      ...Object.entries(this.npcsManifest).map(async ([key, meta]) => {
        if (this.disposed) return;
        try {
          const tex = await Assets.load<Texture>(meta.image);
          if (meta.pixelArt) {
            tex.source.scaleMode = 'nearest';
          }
          if (!this.disposed) {
            this.npcTextures.set(key, { meta, texture: tex });
          }
        } catch {
          // Ignore individual load failures
        }
      }),
      ...Object.entries(this.monstersManifest).map(async ([key, meta]) => {
        if (this.disposed) return;
        try {
          const tex = await Assets.load<Texture>(meta.image);
          if (meta.pixelArt) {
            tex.source.scaleMode = 'nearest';
          }
          if (!this.disposed) {
            this.monsterTextures.set(key, { meta, texture: tex });
          }
          if (meta.sheet && !this.disposed) {
            const sheetTex = await Assets.load<Texture>(meta.sheet.image);
            if (meta.pixelArt) {
              sheetTex.source.scaleMode = 'nearest';
            }
            if (this.disposed) return;
            const frames: Texture[][] = [];
            for (let row = 0; row < meta.sheet.rows; row++) {
              const rowFrames: Texture[] = [];
              for (let col = 0; col < meta.sheet.cols; col++) {
                rowFrames.push(
                  new Texture({
                    source: sheetTex.source,
                    frame: new Rectangle(
                      col * meta.sheet.frameWidth,
                      row * meta.sheet.frameHeight,
                      meta.sheet.frameWidth,
                      meta.sheet.frameHeight,
                    ),
                  }),
                );
              }
              frames.push(rowFrames);
            }
            this.animatedMonsters.set(key, { meta: meta.sheet, frames });
          }
        } catch {
          // Ignore individual load failures
        }
      }),
      ...(Object.entries(this.miscManifest) as Array<[MiscAnimKey, MiscAnimMeta]>).map(
        async ([key, meta]) => {
          if (this.disposed || !meta) return;
          try {
            const sheetTex = await Assets.load<Texture>(meta.image);
            if (meta.pixelArt) {
              sheetTex.source.scaleMode = 'nearest';
            }
            if (this.disposed) return;
            const frames: Texture[] = [];
            for (let i = 0; i < meta.frames; i++) {
              const col = i % Math.max(1, meta.cols);
              const row = Math.floor(i / Math.max(1, meta.cols));
              frames.push(
                new Texture({
                  source: sheetTex.source,
                  frame: new Rectangle(
                    col * meta.frameWidth,
                    row * meta.frameHeight,
                    meta.frameWidth,
                    meta.frameHeight,
                  ),
                }),
              );
            }
            this.miscAnims.set(key, { meta, frames });
          } catch {
            // Ignore individual load failures
          }
        },
      ),
      // Preload all 10 dual-faction t1..t5 Low-Poly cloak textures
      ...[1, 2, 3, 4, 5].flatMap((tier) =>
        (['righteous', 'evil'] as const).map(async (suffix) => {
          if (this.disposed) return;
          const key = `cloak_t${tier}_${suffix}`;
          try {
            const tex = await Assets.load<Texture>(`./assets/iso/icons/cloaks/${key}.png`);
            if (!this.disposed) {
              this.cloakTextures.set(key, tex);
            }
          } catch {
            // Ignore individual load failures
          }
        }),
      ),
    ]);

    // Preload starter character & weapon sheets immediately so players render on frame 1
    await Promise.all([
      this.ensureCharacterSheet('blade_male_t0'),
      this.ensureCharacterSheet('blade_female_t0'),
      this.ensureWeaponSheet('blade_wp_lv1'),
    ]);
  }

  getAvailableCharacterKeys(): string[] {
    const keys = Object.keys(this.charactersManifest);
    return keys.length > 0 ? keys : [...DEFAULT_BAKED_CHARACTER_KEYS];
  }

  getAvailableWeaponKeys(): string[] {
    const keys = Object.keys(this.weaponsManifest);
    return keys.length > 0 ? keys : [...DEFAULT_BAKED_WEAPON_KEYS];
  }

  getCloakSheetSync(
    cloakId: string,
    faction: Faction,
  ): { sheet: LoadedBakedCharacterSheet; tier: number; isLegendary: boolean } | null {
    const info = resolveCloakAssetInfo(cloakId, faction);
    if (!info) return null;
    if (!this.cloaksManifest[info.key]) {
      return null;
    }
    const exact = this.cloakSheets.get(info.key);
    if (exact) {
      return { sheet: exact, tier: info.tier, isLegendary: info.isLegendary };
    }
    void this.ensureCloakSheet(info.key);
    return null;
  }

  async ensureCloakSheet(key: string): Promise<LoadedBakedCharacterSheet | null> {
    const cached = this.cloakSheets.get(key);
    if (cached) return cached;
    const inflight = this.cloakPromises.get(key);
    if (inflight) return inflight;

    const metaUrl = this.cloaksManifest[key];
    if (!metaUrl) return null;

    const promise = (async () => {
      try {
        const res = await fetch(metaUrl);
        if (!res.ok) return null;
        const meta = (await res.json()) as BakedCharacterMeta;
        const sheetTex = await Assets.load<Texture>(meta.image);
        if (meta.pixelArt) {
          sheetTex.source.scaleMode = 'nearest';
        }
        if (this.disposed) return null;

        const frames: Texture[][] = [];
        for (let dir = 0; dir < meta.rows; dir++) {
          const row: Texture[] = [];
          for (let col = 0; col < meta.cols; col++) {
            const rectFrame = resolveCharacterSheetFrameRect(meta, dir, col);
            row.push(
              new Texture({
                source: sheetTex.source,
                frame: new Rectangle(
                  rectFrame.x,
                  rectFrame.y,
                  rectFrame.width,
                  rectFrame.height,
                ),
              }),
            );
          }
          frames.push(row);
        }

        const loaded: LoadedBakedCharacterSheet = { meta, frames };
        this.cloakSheets.set(key, loaded);
        return loaded;
      } catch {
        return null;
      } finally {
        this.cloakPromises.delete(key);
      }
    })();

    this.cloakPromises.set(key, promise);
    return promise;
  }

  getCloakTexture(
    cloakId: string,
    faction: Faction,
  ): { texture: Texture; tier: number; isLegendary: boolean } | null {
    const info = resolveCloakAssetInfo(cloakId, faction);
    if (!info) return null;
    const texture = this.cloakTextures.get(info.key);
    if (!texture) return null;
    return { texture, tier: info.tier, isLegendary: info.isLegendary };
  }

  getItemIconTexture(url: string): Texture | null {
    return this.itemIconTextures.get(url) ?? null;
  }

  ensureItemIconTexture(url: string): Promise<Texture | null> {
    const cached = this.itemIconTextures.get(url);
    if (cached) return Promise.resolve(cached);
    const pending = this.itemIconPromises.get(url);
    if (pending) return pending;

    const loadUrl = url.startsWith('/') ? `.${url}` : url;
    const promise = Assets.load<Texture>(loadUrl)
      .then((tex) => {
        if (!this.disposed && tex) {
          this.itemIconTextures.set(url, tex);
        }
        return tex ?? null;
      })
      .catch(() => null);
    this.itemIconPromises.set(url, promise);
    return promise;
  }

  getBuilding(assetKey: string): LoadedBakedBuilding | null {
    return this.buildingTextures.get(assetKey) ?? null;
  }

  getLandmark(assetKey: string): LoadedBakedBuilding | null {
    return this.landmarkTextures.get(assetKey) ?? null;
  }

  getNpc(npcId: string): LoadedSpriteCutout | null {
    return this.npcTextures.get(npcId) ?? null;
  }

  getMonster(templateId: string): LoadedSpriteCutout | null {
    return this.monsterTextures.get(templateId) ?? null;
  }

  getAnimatedMonster(templateId: string): LoadedAnimatedMonster | null {
    return this.animatedMonsters.get(templateId) ?? null;
  }

  getPropAsset(key: string): LoadedPropAsset | null {
    return this.propAssets.get(key) ?? null;
  }

  getTilePattern(
    key:
      | 'grass'
      | 'stone'
      | 'blue_brick'
      | 'earth'
      | 'autumn_leaf'
      | 'barren_rock'
      | 'bamboo_moss'
      | 'creek_water'
      | 'pine_forest'
      | 'waterfall_stone'
      | 'marsh_flower'
      | 'forge_ochre'
      | 'lava_stream'
      | 'snow_stone'
      | 'snow_field',
  ): LoadedTilePattern | null {
    return this.tilePatterns.get(key) ?? null;
  }

  getMiscAnim(key: MiscAnimKey): LoadedMiscAnim | null {
    return this.miscAnims.get(key) ?? null;
  }

  getPropTexture(kind: string): Texture | null {
    return this.propTextures.get(kind) ?? null;
  }

  getCharacterSheetSync(
    sect: SectId,
    gender: Gender | undefined,
    jobTier: number,
    faction: Faction,
  ): LoadedBakedCharacterSheet | null {
    const key = resolveBakedIsoCharacterKey(
      sect,
      gender,
      jobTier,
      faction,
      this.getAvailableCharacterKeys(),
    );
    const exact = this.characterSheets.get(key);
    if (exact) return exact;
    void this.ensureCharacterSheet(key);
    return (
      this.characterSheets.get(gender === 'female' ? 'blade_female_t0' : 'blade_male_t0') ??
      this.characterSheets.get('blade_male_t0') ??
      null
    );
  }

  async ensureCharacterSheet(key: string): Promise<LoadedBakedCharacterSheet | null> {
    const cached = this.characterSheets.get(key);
    if (cached) return cached;
    const inflight = this.characterPromises.get(key);
    if (inflight) return inflight;

    const metaUrl =
      this.charactersManifest[key] ?? `./assets/iso/characters/${key}.json`;

    const promise = (async () => {
      try {
        const res = await fetch(metaUrl);
        if (!res.ok) return null;
        const meta = (await res.json()) as BakedCharacterMeta;
        const sheetTex = await Assets.load<Texture>(meta.image);
        if (meta.pixelArt) {
          sheetTex.source.scaleMode = 'nearest';
        }
        if (this.disposed) return null;

        const frames: Texture[][] = [];
        for (let dir = 0; dir < meta.rows; dir++) {
          const row: Texture[] = [];
          for (let col = 0; col < meta.cols; col++) {
            const rectFrame = resolveCharacterSheetFrameRect(meta, dir, col);
            row.push(
              new Texture({
                source: sheetTex.source,
                frame: new Rectangle(
                  rectFrame.x,
                  rectFrame.y,
                  rectFrame.width,
                  rectFrame.height,
                ),
              }),
            );
          }
          frames.push(row);
        }

        const loaded: LoadedBakedCharacterSheet = { meta, frames };
        this.characterSheets.set(key, loaded);
        return loaded;
      } catch {
        return null;
      } finally {
        this.characterPromises.delete(key);
      }
    })();

    this.characterPromises.set(key, promise);
    return promise;
  }

  getWeaponSheetSync(
    weaponItemId: string,
    sect: SectId,
    faction: Faction,
  ): LoadedBakedCharacterSheet | null {
    const key = resolveBakedIsoWeaponKey(
      weaponItemId,
      sect,
      faction,
      this.getAvailableWeaponKeys(),
    );
    if (!key) return null;
    const exact = this.weaponSheets.get(key);
    if (exact) return exact;
    void this.ensureWeaponSheet(key);
    return (
      this.weaponSheets.get(`${sect}_wp_lv1`) ??
      this.weaponSheets.get(`${sect}_wp_t0`) ??
      this.weaponSheets.get('blade_wp_lv1') ??
      null
    );
  }

  async ensureWeaponSheet(key: string): Promise<LoadedBakedCharacterSheet | null> {
    const cached = this.weaponSheets.get(key);
    if (cached) return cached;
    const inflight = this.weaponPromises.get(key);
    if (inflight) return inflight;

    const metaUrl =
      this.weaponsManifest[key] ?? `./assets/iso/weapons/${key}.json`;

    const promise = (async () => {
      try {
        const res = await fetch(metaUrl);
        if (!res.ok) return null;
        const meta = (await res.json()) as BakedCharacterMeta;
        const sheetTex = await Assets.load<Texture>(meta.image);
        if (meta.pixelArt) {
          sheetTex.source.scaleMode = 'nearest';
        }
        if (this.disposed) return null;

        const frames: Texture[][] = [];
        for (let dir = 0; dir < meta.rows; dir++) {
          const row: Texture[] = [];
          for (let col = 0; col < meta.cols; col++) {
            const rectFrame = resolveCharacterSheetFrameRect(meta, dir, col);
            row.push(
              new Texture({
                source: sheetTex.source,
                frame: new Rectangle(
                  rectFrame.x,
                  rectFrame.y,
                  rectFrame.width,
                  rectFrame.height,
                ),
              }),
            );
          }
          frames.push(row);
        }

        const loaded: LoadedBakedCharacterSheet = { meta, frames };
        this.weaponSheets.set(key, loaded);
        return loaded;
      } catch {
        return null;
      } finally {
        this.weaponPromises.delete(key);
      }
    })();

    this.weaponPromises.set(key, promise);
    return promise;
  }

  private buildProceduralPropTextures(renderer: Renderer): void {
    const bake = (key: string, build: () => Container) => {
      const container = build();
      const tex = renderer.generateTexture({ target: container, resolution: 2 });
      container.destroy({ children: true });
      this.propTextures.set(key, tex);
    };

    const makeTree = (
      key: string,
      trunkColor: number,
      canopyColors: [number, number, number],
      isBamboo = false,
    ) => {
      bake(key, () => {
        const c = new Container();
        const g = new Graphics();
        if (isBamboo) {
          for (const ox of [-10, 0, 10]) {
            g.roundRect(ox - 3, -95, 6, 95, 2).fill({ color: trunkColor });
            for (const jy of [-22, -46, -70]) {
              g.rect(ox - 4, jy, 8, 2).fill({ color: 0x355e3b });
            }
          }
          g.ellipse(-12, -88, 22, 13).fill({ color: canopyColors[0], alpha: 0.94 });
          g.ellipse(12, -98, 22, 13).fill({ color: canopyColors[1], alpha: 0.96 });
          g.ellipse(0, -112, 24, 15).fill({ color: canopyColors[2], alpha: 0.96 });
        } else {
          // Ground shadow
          g.ellipse(0, 2, 34, 15).fill({ color: 0x1e2b1d, alpha: 0.24 });
          // Trunk
          g.roundRect(-7, -56, 14, 58, 4).fill({ color: trunkColor });
          g.moveTo(-4, -36).lineTo(-20, -56).stroke({ color: trunkColor, width: 5 });
          g.moveTo(4, -38).lineTo(18, -56).stroke({ color: trunkColor, width: 5 });
          // Layered Q-style sunlit canopy
          g.circle(-18, -68, 25).fill({ color: canopyColors[0] });
          g.circle(18, -66, 24).fill({ color: canopyColors[0] });
          g.circle(0, -82, 30).fill({ color: canopyColors[1] });
          g.circle(-6, -92, 21).fill({ color: canopyColors[2], alpha: 0.9 });
        }
        c.addChild(g);
        return c;
      });
    };

    makeTree('peach_tree', 0x6f4e37, [0xe88ca8, 0xf6a9c1, 0xffd1e0]);
    makeTree('pine_tree', 0x5a4232, [0x2f5e41, 0x3f7a53, 0x58986b]);
    makeTree('maple_tree', 0x674734, [0xb8422b, 0xd85d38, 0xf28a49]);
    makeTree('oak_tree', 0x6b4c35, [0x427a45, 0x569653, 0x76b868]);
    makeTree('bamboo', 0x5b9e56, [0x5ba85d, 0x73c46c, 0x95da87], true);

    bake('lantern', () => {
      const c = new Container();
      const g = new Graphics();
      g.ellipse(0, 2, 12, 6).fill({ color: 0x1a1e18, alpha: 0.28 });
      g.roundRect(-7, -8, 14, 10, 2).fill({ color: 0x7a7e85 });
      g.roundRect(-3, -36, 6, 30, 1).fill({ color: 0x949aa1 });
      g.roundRect(-8, -50, 16, 14, 3).fill({ color: 0xffd166 });
      g.poly([-12, -50, 0, -60, 12, -50]).fill({ color: 0x5c646d });
      g.circle(0, -43, 18).fill({ color: 0xffd166, alpha: 0.22 });
      c.addChild(g);
      return c;
    });

    bake('waypoint', () => {
      const c = new Container();
      const g = new Graphics();
      g.ellipse(0, 4, 34, 16).fill({ color: 0x1c2529, alpha: 0.28 });
      g.ellipse(0, 0, 28, 13).fill({ color: 0xc2b8a3 }).stroke({ color: 0xf2cf82, width: 2 });
      g.roundRect(-12, -74, 24, 74, 4).fill({ color: 0x4b5563 }).stroke({ color: 0xd9a74a, width: 2 });
      g.circle(0, -50, 8).fill({ color: 0x5eead4, alpha: 0.9 });
      g.circle(0, -50, 16).fill({ color: 0x5eead4, alpha: 0.22 });
      c.addChild(g);
      return c;
    });
  }

  dispose(): void {
    this.disposed = true;
    for (const sheet of this.characterSheets.values()) {
      for (const row of sheet.frames) {
        for (const tex of row) {
          tex.destroy(false);
        }
      }
    }
    this.characterSheets.clear();
    for (const sheet of this.weaponSheets.values()) {
      for (const row of sheet.frames) {
        for (const tex of row) {
          tex.destroy(false);
        }
      }
    }
    this.weaponSheets.clear();
    for (const sheet of this.cloakSheets.values()) {
      for (const row of sheet.frames) {
        for (const tex of row) {
          tex.destroy(false);
        }
      }
    }
    this.cloakSheets.clear();
    for (const mon of this.animatedMonsters.values()) {
      for (const row of mon.frames) {
        for (const tex of row) {
          tex.destroy(false);
        }
      }
    }
    this.animatedMonsters.clear();
    for (const tex of this.propTextures.values()) {
      tex.destroy(true);
    }
    this.propTextures.clear();
    this.propAssets.clear();
    this.tilePatterns.clear();
    this.buildingTextures.clear();
    this.landmarkTextures.clear();
    this.npcTextures.clear();
    this.monsterTextures.clear();
    this.cloakTextures.clear();
    this.itemIconTextures.clear();
    this.itemIconPromises.clear();
  }
}
