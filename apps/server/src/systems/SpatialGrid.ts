import { AOI_GRID_CELL_SIZE } from '@inksnow/shared';

export interface SpatialEntry {
  id: string;
  kind: 'player' | 'monster' | 'loot';
  x: number;
  z: number;
}

export class SpatialGrid {
  private readonly cellSize: number;
  private readonly cells = new Map<number, Set<string>>();
  private readonly entries = new Map<string, SpatialEntry>();
  private readonly entryCellKey = new Map<string, number>();

  constructor(cellSize = AOI_GRID_CELL_SIZE) {
    this.cellSize = cellSize;
  }

  private cellCoord(v: number): number {
    return Math.floor(v / this.cellSize);
  }

  private cellKey(cx: number, cz: number): number {
    return (cx + 32768) * 65536 + (cz + 32768);
  }

  upsert(entry: SpatialEntry): void {
    const cx = this.cellCoord(entry.x);
    const cz = this.cellCoord(entry.z);
    const key = this.cellKey(cx, cz);

    const prevKey = this.entryCellKey.get(entry.id);
    if (prevKey !== undefined && prevKey !== key) {
      const prevSet = this.cells.get(prevKey);
      if (prevSet) {
        prevSet.delete(entry.id);
        if (prevSet.size === 0) this.cells.delete(prevKey);
      }
    }

    let cellSet = this.cells.get(key);
    if (!cellSet) {
      cellSet = new Set<string>();
      this.cells.set(key, cellSet);
    }
    cellSet.add(entry.id);
    this.entryCellKey.set(entry.id, key);
    this.entries.set(entry.id, entry);
  }

  remove(id: string): void {
    const prevKey = this.entryCellKey.get(id);
    if (prevKey !== undefined) {
      const cellSet = this.cells.get(prevKey);
      if (cellSet) {
        cellSet.delete(id);
        if (cellSet.size === 0) this.cells.delete(prevKey);
      }
      this.entryCellKey.delete(id);
    }
    this.entries.delete(id);
  }

  queryRadius(
    x: number,
    z: number,
    radius: number,
    kindFilter?: SpatialEntry['kind'],
  ): SpatialEntry[] {
    const rSq = radius * radius;
    const minCx = this.cellCoord(x - radius);
    const maxCx = this.cellCoord(x + radius);
    const minCz = this.cellCoord(z - radius);
    const maxCz = this.cellCoord(z + radius);

    const out: SpatialEntry[] = [];
    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const cellSet = this.cells.get(this.cellKey(cx, cz));
        if (!cellSet) continue;
        for (const id of cellSet) {
          const entry = this.entries.get(id);
          if (!entry || (kindFilter && entry.kind !== kindFilter)) continue;
          const dx = entry.x - x;
          const dz = entry.z - z;
          if (dx * dx + dz * dz <= rSq) {
            out.push(entry);
          }
        }
      }
    }
    return out;
  }
}
