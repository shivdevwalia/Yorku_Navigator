/**
 * Binary min-heap of (priority, item) pairs with integer items, stored in parallel typed arrays.
 * Used by A*; duplicates are allowed (callers skip stale entries on pop — "lazy deletion").
 */
export class MinHeap {
  private prio: Float64Array;
  private items: Int32Array;
  private n = 0;

  constructor(capacity = 64) {
    this.prio = new Float64Array(capacity);
    this.items = new Int32Array(capacity);
  }

  get size(): number {
    return this.n;
  }

  clear(): void {
    this.n = 0;
  }

  /** Smallest priority currently in the heap (Infinity when empty). */
  peekPriority(): number {
    return this.n === 0 ? Infinity : this.prio[0]!;
  }

  push(item: number, priority: number): void {
    if (this.n === this.prio.length) this.grow();
    let i = this.n++;
    const { prio, items } = this;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (prio[parent]! <= priority) break;
      prio[i] = prio[parent]!;
      items[i] = items[parent]!;
      i = parent;
    }
    prio[i] = priority;
    items[i] = item;
  }

  /** Removes and returns the item with the smallest priority, or -1 when empty. */
  pop(): number {
    if (this.n === 0) return -1;
    const { prio, items } = this;
    const top = items[0]!;
    const n = --this.n;
    if (n > 0) {
      const p = prio[n]!;
      const it = items[n]!;
      let i = 0;
      for (;;) {
        let child = 2 * i + 1;
        if (child >= n) break;
        if (child + 1 < n && prio[child + 1]! < prio[child]!) child++;
        if (prio[child]! >= p) break;
        prio[i] = prio[child]!;
        items[i] = items[child]!;
        i = child;
      }
      prio[i] = p;
      items[i] = it;
    }
    return top;
  }

  private grow(): void {
    const cap = this.prio.length * 2;
    const prio = new Float64Array(cap);
    const items = new Int32Array(cap);
    prio.set(this.prio);
    items.set(this.items);
    this.prio = prio;
    this.items = items;
  }
}
