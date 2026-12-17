import {
  Assets,
  Container,
  Graphics,
  Rectangle,
  Texture,
  type Renderer,
} from 'pixi.js';
import type { Faction, Gender, SectId } from '@inksnow/shared';

export interface BakedBuildingMeta {
  image: string;
  label: string;
  width: number;
  height: number;
  anchorX: number;
  anchorY: number;
  worldUnitsWidth: number;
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
  rows: number;
  anchorX: number;
  anchorY: number;
  states: Record<IsoCharacterStateKey, BakedAnimStateSpec>;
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
}

export interface LoadedSpriteCutout {
  meta: SpriteCutoutMeta;
  texture: Texture;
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
  private npcsManifest: Record<string, SpriteCutoutMeta> = {};
  private monstersManifest: Record<string, SpriteCutoutMeta> = {};
  private charactersManifest: Record<string, string> = {};
  private buildingTextures = new Map<string, LoadedBakedBuilding>();
  private landmarkTextures = new Map<string, LoadedBakedBuilding>();
  private npcTextures = new Map<string, LoadedSpriteCutout>();
  private monsterTextures = new Map<string, LoadedSpriteCutout>();
  private characterSheets = new Map<string, LoadedBakedCharacterSheet>();
  private characterPromises = new Map<string, Promise<LoadedBakedCharacterSheet | null>>();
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
      const [bRes, lRes, nRes, mRes, cRes] = await Promise.all([
        fetch('./assets/iso/buildings/buildings_manifest.json'),
        fetch('./assets/iso/landmarks/landmarks_manifest.json'),
        fetch('./assets/iso/npcs/npcs_manifest.json'),
        fetch('./assets/iso/monsters/monsters_manifest.json'),
        fetch('./assets/iso/characters/characters_manifest.json'),
      ]);
      if (bRes.ok) {
        this.buildingsManifest = (await bRes.json()) as Record<string, BakedBuildingMeta>;
      }
      if (lRes.ok) {
        this.landmarksManifest = (await lRes.json()) as Record<string, BakedBuildingMeta>;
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
          if (!this.disposed) {
            this.landmarkTextures.set(key, { meta, texture: tex });
          }
        } catch {
          // Ignore individual load failures
        }
      }),
      ...Object.entries(this.npcsManifest).map(async ([key, meta]) => {
        if (this.disposed) return;
        try {
          const tex = await Assets.load<Texture>(meta.image);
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
          if (!this.disposed) {
            this.monsterTextures.set(key, { meta, texture: tex });
          }
        } catch {
          // Ignore individual load failures
        }
      }),
    ]);

    // Preload starter character sheets immediately so players render on frame 1
    await Promise.all([
      this.ensureCharacterSheet('blade_male_t0'),
      this.ensureCharacterSheet('blade_female_t0'),
    ]);
  }

  getAvailableCharacterKeys(): string[] {
    const keys = Object.keys(this.charactersManifest);
    return keys.length > 0 ? keys : [...DEFAULT_BAKED_CHARACTER_KEYS];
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
        if (this.disposed) return null;

        const frames: Texture[][] = [];
        for (let dir = 0; dir < meta.rows; dir++) {
          const row: Texture[] = [];
          for (let col = 0; col < meta.cols; col++) {
            row.push(
              new Texture({
                source: sheetTex.source,
                frame: new Rectangle(
                  col * meta.frameWidth,
                  dir * meta.frameHeight,
                  meta.frameWidth,
                  meta.frameHeight,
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
    for (const tex of this.propTextures.values()) {
      tex.destroy(true);
    }
    this.propTextures.clear();
    this.buildingTextures.clear();
    this.landmarkTextures.clear();
    this.npcTextures.clear();
    this.monsterTextures.clear();
  }
}
