import { Container, Graphics, Sprite, Texture, TilingSprite } from 'pixi.js';
import { ISO_HALF_H, ISO_HALF_W, worldToIsoScreen, type MapId } from '@inksnow/shared';
import type { IsoSpriteRegistry } from './IsoSpriteRegistry.js';

export interface TerrainDiamondVerticesUv {
  top: [number, number];
  right: [number, number];
  bottom: [number, number];
  left: [number, number];
}

export interface TerrainManifest {
  mapId: MapId;
  version: 1;
  fullWidth: number;
  fullHeight: number;
  chunkWidth: number;
  chunkHeight: number;
  cols: number;
  rows: number;
  format: 'webp' | 'png';
  diamondVerticesUv: TerrainDiamondVerticesUv;
  waterMask?: string;
  skipProceduralDecals?: boolean;
  chunks: string[];
}

export interface TerrainWorldPlacement {
  originX: number;
  originY: number;
  worldImgW: number;
  worldImgH: number;
  scaleX: number;
  scaleY: number;
  chunkWorldW: number;
  chunkWorldH: number;
}

const CHUNK_KEY_RE = /^chunk_(\d+)_(\d+)$/;
const MAX_CACHED_CHUNKS = 24;

export function parseChunkRowCol(key: string): { row: number; col: number } | null {
  const m = CHUNK_KEY_RE.exec(key);
  if (!m) return null;
  return {
    row: Number.parseInt(m[1]!, 10),
    col: Number.parseInt(m[2]!, 10),
  };
}

/**
 * Aligns a normalized 2:1 diamond terrain image (or concept map) onto the exact
 * PixiJS isometric screen coordinates of `[-halfExtent, +halfExtent]^2`.
 */
export function computeTerrainWorldPlacement(
  halfExtent: number,
  manifest: Pick<
    TerrainManifest,
    'fullWidth' | 'fullHeight' | 'chunkWidth' | 'chunkHeight' | 'diamondVerticesUv'
  >,
): TerrainWorldPlacement {
  const { top, right, bottom, left } = manifest.diamondVerticesUv;
  const spanU = Math.max(0.01, right[0] - left[0]);
  const spanV = Math.max(0.01, bottom[1] - top[1]);
  const diamondWorldW = 4 * halfExtent * ISO_HALF_W;
  const diamondWorldH = 4 * halfExtent * ISO_HALF_H;
  const worldImgW = diamondWorldW / spanU;
  const worldImgH = diamondWorldH / spanV;
  const originX = -2 * halfExtent * ISO_HALF_W - left[0] * worldImgW;
  const originY = -2 * halfExtent * ISO_HALF_H - top[1] * worldImgH;
  const scaleX = worldImgW / Math.max(1, manifest.fullWidth);
  const scaleY = worldImgH / Math.max(1, manifest.fullHeight);
  return {
    originX,
    originY,
    worldImgW,
    worldImgH,
    scaleX,
    scaleY,
    chunkWorldW: manifest.chunkWidth * scaleX,
    chunkWorldH: manifest.chunkHeight * scaleY,
  };
}

/**
 * Returns the chunk keys intersecting the padded screen-space viewport bounds.
 */
export function computeVisibleChunkKeys(
  placement: TerrainWorldPlacement,
  chunks: ReadonlyArray<string>,
  viewMinX: number,
  viewMaxX: number,
  viewMinY: number,
  viewMaxY: number,
  padPx = 640,
): string[] {
  const minX = viewMinX - padPx;
  const maxX = viewMaxX + padPx;
  const minY = viewMinY - padPx;
  const maxY = viewMaxY + padPx;
  const visible: string[] = [];

  for (const key of chunks) {
    const rc = parseChunkRowCol(key);
    if (!rc) continue;
    const x0 = Math.round(placement.originX + rc.col * placement.chunkWorldW);
    const x1 = Math.round(placement.originX + (rc.col + 1) * placement.chunkWorldW);
    const y0 = Math.round(placement.originY + rc.row * placement.chunkWorldH);
    const y1 = Math.round(placement.originY + (rc.row + 1) * placement.chunkWorldH);
    if (x1 >= minX && x0 <= maxX && y1 >= minY && y0 <= maxY) {
      visible.push(key);
    }
  }
  return visible;
}

interface LoadedChunkEntry {
  sprite: Sprite;
  texture: Texture;
  row: number;
  col: number;
  lastSeenFrame: number;
}

function loadHtmlImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load terrain image: ${url}`));
    img.src = url;
  });
}

/**
 * Streams 1024x512 WebP/PNG chunks of a hand-painted 2:1 isometric ground base,
 * optionally layering a subtle micro-grain detail pass and water-mask animated stream.
 */
export class IsoChunkedTerrainLayer extends Container {
  readonly manifest: TerrainManifest;
  readonly placement: TerrainWorldPlacement;

  private readonly chunksContainer = new Container();
  private readonly loaded = new Map<string, LoadedChunkEntry>();
  private readonly loading = new Set<string>();
  private readonly availableKeys: ReadonlyArray<string>;
  private waterTiling: TilingSprite | null = null;
  private waterMaskSprite: Sprite | null = null;
  private waterMaskTex: Texture | null = null;
  private frameCounter = 0;
  private disposed = false;

  private constructor(
    private readonly mapId: MapId,
    halfExtent: number,
    manifest: TerrainManifest,
    registry: IsoSpriteRegistry,
    isForgeMap: boolean,
  ) {
    super();
    this.manifest = manifest;
    this.availableKeys = manifest.chunks;
    this.placement = computeTerrainWorldPlacement(halfExtent, manifest);

    this.addChild(this.chunksContainer);

    const diamondPts = [
      worldToIsoScreen(-halfExtent, -halfExtent),
      worldToIsoScreen(halfExtent, -halfExtent),
      worldToIsoScreen(halfExtent, halfExtent),
      worldToIsoScreen(-halfExtent, halfExtent),
    ];

    // Subtle micro-detail overlay so close-up 3.5x zoom stays crisp and painterly
    const microTile =
      registry.getTilePattern('stone') ?? registry.getTilePattern('grass');
    if (microTile) {
      const boxW = halfExtent * ISO_HALF_W * 4;
      const boxH = halfExtent * ISO_HALF_H * 4;
      const overlay = new TilingSprite({
        texture: microTile.texture,
        width: boxW,
        height: boxH,
      });
      overlay.position.set(-boxW * 0.5, -boxH * 0.5);
      overlay.tileScale.set(0.42, 0.42);
      overlay.alpha = 0.08;
      const maskG = new Graphics()
        .poly(diamondPts.map((p) => ({ x: p.sx, y: p.sy })))
        .fill({ color: 0xffffff });
      overlay.mask = maskG;
      this.addChild(maskG, overlay);
    }

    if (manifest.waterMask) {
      const streamTile = isForgeMap
        ? (registry.getTilePattern('lava_stream') ?? registry.getTilePattern('creek_water'))
        : registry.getTilePattern('creek_water');
      if (streamTile) {
        const maskUrl = `./assets/iso/terrain/${mapId}/${manifest.waterMask}`;
        loadHtmlImage(maskUrl)
          .then((img) => {
            if (this.disposed) return;
            const maskTex = Texture.from(img);
            maskTex.source.scaleMode = 'linear';
            const maskSprite = new Sprite(maskTex);
            maskSprite.position.set(this.placement.originX, this.placement.originY);
            maskSprite.width = this.placement.worldImgW;
            maskSprite.height = this.placement.worldImgH;

            const boxW = halfExtent * ISO_HALF_W * 4;
            const boxH = halfExtent * ISO_HALF_H * 4;
            const tiling = new TilingSprite({
              texture: streamTile.texture,
              width: boxW,
              height: boxH,
            });
            tiling.position.set(-boxW * 0.5, -boxH * 0.5);
            const tScale = streamTile.meta.tileScale ?? 0.65;
            tiling.tileScale.set(tScale, tScale);
            tiling.alpha = 0.3;
            tiling.mask = maskSprite;

            this.waterMaskTex = maskTex;
            this.waterMaskSprite = maskSprite;
            this.waterTiling = tiling;
            this.addChild(maskSprite, tiling);
          })
          .catch(() => {
            // Optional water mask missing — ignore silently
          });
      }
    }
  }

  static async tryLoad(
    mapId: MapId,
    halfExtent: number,
    registry: IsoSpriteRegistry,
    isForgeMap: boolean,
  ): Promise<IsoChunkedTerrainLayer | null> {
    try {
      const res = await fetch(`./assets/iso/terrain/${mapId}/terrain_manifest.json`);
      if (!res.ok) return null;
      const manifest = (await res.json()) as TerrainManifest;
      if (
        !manifest ||
        !Array.isArray(manifest.chunks) ||
        manifest.chunks.length === 0 ||
        !manifest.diamondVerticesUv
      ) {
        return null;
      }
      return new IsoChunkedTerrainLayer(mapId, halfExtent, manifest, registry, isForgeMap);
    } catch {
      return null;
    }
  }

  updateViewport(
    viewMinX: number,
    viewMaxX: number,
    viewMinY: number,
    viewMaxY: number,
    dt: number,
  ): void {
    if (this.disposed) return;
    this.frameCounter++;

    if (this.waterTiling) {
      this.waterTiling.tilePosition.x -= 18 * dt;
      this.waterTiling.tilePosition.y += 14 * dt;
    }

    const padPx = 640;
    const neededKeys = computeVisibleChunkKeys(
      this.placement,
      this.availableKeys,
      viewMinX,
      viewMaxX,
      viewMinY,
      viewMaxY,
      padPx,
    );

    for (const key of neededKeys) {
      const existing = this.loaded.get(key);
      if (existing) {
        existing.lastSeenFrame = this.frameCounter;
        existing.sprite.visible = true;
        continue;
      }
      if (this.loading.has(key)) continue;
      this.startLoadChunk(key);
    }

    // Hide far chunks & evict least-recently-used when cache exceeds budget
    const evictPad = padPx * 3.5;
    const evictMinX = viewMinX - evictPad;
    const evictMaxX = viewMaxX + evictPad;
    const evictMinY = viewMinY - evictPad;
    const evictMaxY = viewMaxY + evictPad;

    const neededSet = new Set(neededKeys);
    for (const [key, entry] of this.loaded) {
      if (!neededSet.has(key)) {
        entry.sprite.visible = false;
      }
    }

    if (this.loaded.size > MAX_CACHED_CHUNKS) {
      const evictable: Array<[string, LoadedChunkEntry]> = [];
      for (const pair of this.loaded) {
        const [, entry] = pair;
        const x0 = Math.round(this.placement.originX + entry.col * this.placement.chunkWorldW);
        const x1 = Math.round(this.placement.originX + (entry.col + 1) * this.placement.chunkWorldW);
        const y0 = Math.round(this.placement.originY + entry.row * this.placement.chunkWorldH);
        const y1 = Math.round(this.placement.originY + (entry.row + 1) * this.placement.chunkWorldH);
        if (x1 < evictMinX || x0 > evictMaxX || y1 < evictMinY || y0 > evictMaxY) {
          evictable.push(pair);
        }
      }
      evictable.sort((a, b) => a[1].lastSeenFrame - b[1].lastSeenFrame);
      let remaining = this.loaded.size;
      for (const [key, entry] of evictable) {
        if (remaining <= MAX_CACHED_CHUNKS) break;
        this.chunksContainer.removeChild(entry.sprite);
        entry.sprite.destroy();
        entry.texture.destroy(true);
        this.loaded.delete(key);
        remaining--;
      }
    }
  }

  private startLoadChunk(key: string): void {
    const rc = parseChunkRowCol(key);
    if (!rc) return;
    this.loading.add(key);
    const url = `./assets/iso/terrain/${this.mapId}/${key}.${this.manifest.format}`;
    loadHtmlImage(url)
      .then((img) => {
        this.loading.delete(key);
        if (this.disposed) return;
        const texture = Texture.from(img);
        texture.source.scaleMode = 'linear';
        const sprite = new Sprite(texture);
        const x0 = Math.round(this.placement.originX + rc.col * this.placement.chunkWorldW);
        const x1 = Math.round(this.placement.originX + (rc.col + 1) * this.placement.chunkWorldW);
        const y0 = Math.round(this.placement.originY + rc.row * this.placement.chunkWorldH);
        const y1 = Math.round(this.placement.originY + (rc.row + 1) * this.placement.chunkWorldH);
        sprite.position.set(x0, y0);
        // Add 1px overlap on right/bottom edges to eliminate bilinear seam lines
        sprite.width = Math.max(1, x1 - x0 + 1);
        sprite.height = Math.max(1, y1 - y0 + 1);
        this.chunksContainer.addChild(sprite);
        this.loaded.set(key, {
          sprite,
          texture,
          row: rc.row,
          col: rc.col,
          lastSeenFrame: this.frameCounter,
        });
      })
      .catch(() => {
        this.loading.delete(key);
      });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const entry of this.loaded.values()) {
      entry.sprite.destroy();
      entry.texture.destroy(true);
    }
    this.loaded.clear();
    this.loading.clear();
    if (this.waterMaskSprite) {
      this.waterMaskSprite.destroy();
      this.waterMaskSprite = null;
    }
    if (this.waterMaskTex) {
      this.waterMaskTex.destroy(true);
      this.waterMaskTex = null;
    }
    this.waterTiling = null;
    this.destroy({ children: true });
  }
}
