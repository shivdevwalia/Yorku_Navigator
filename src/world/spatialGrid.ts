/**
 * Uniform-grid spatial index over axis-aligned boxes in the horizontal plane. Each item is stored in
 * every cell its box touches; queries return item ids (deduplicated) whose cells overlap a box.
 */
export class SpatialGrid {
  private readonly cells = new Map<number, number[]>();
  private readonly cellSize: number;
  private stamp = 0;
  private readonly seen: Int32Array;

  constructor(itemCount: number, cellSize = 32) {
    this.cellSize = cellSize;
    this.seen = new Int32Array(Math.max(1, itemCount));
  }

  private key(cx: number, cz: number): number {
    // Cells stay well inside ±16k, so this packing is collision free.
    return (cx + 16384) * 32768 + (cz + 16384);
  }

  insert(id: number, minX: number, minZ: number, maxX: number, maxZ: number): void {
    const s = this.cellSize;
    const x0 = Math.floor(minX / s);
    const x1 = Math.floor(maxX / s);
    const z0 = Math.floor(minZ / s);
    const z1 = Math.floor(maxZ / s);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const k = this.key(cx, cz);
        const list = this.cells.get(k);
        if (list) list.push(id);
        else this.cells.set(k, [id]);
      }
    }
  }

  /** Ids of every item whose cell range overlaps the box (a superset of true overlaps). */
  query(minX: number, minZ: number, maxX: number, maxZ: number, out: number[] = []): number[] {
    const s = this.cellSize;
    const x0 = Math.floor(minX / s);
    const x1 = Math.floor(maxX / s);
    const z0 = Math.floor(minZ / s);
    const z1 = Math.floor(maxZ / s);
    this.stamp++;
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const list = this.cells.get(this.key(cx, cz));
        if (!list) continue;
        for (const id of list) {
          if (this.seen[id] === this.stamp) continue;
          this.seen[id] = this.stamp;
          out.push(id);
        }
      }
    }
    return out;
  }
}
