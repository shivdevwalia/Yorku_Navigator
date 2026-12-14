import { describe, expect, it } from 'vitest';
import { MinHeap } from './heap';

describe('MinHeap', () => {
  it('pops in priority order and grows past its initial capacity', () => {
    const h = new MinHeap(2);
    const prios = [5, 3, 9, 1, 7, 2, 8, 4, 6, 0];
    prios.forEach((p, i) => h.push(i, p));
    expect(h.size).toBe(10);
    expect(h.peekPriority()).toBe(0);
    const order: number[] = [];
    while (h.size > 0) order.push(prios[h.pop()]!);
    expect(order).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it('returns -1 / Infinity when empty and supports clear and duplicates', () => {
    const h = new MinHeap();
    expect(h.pop()).toBe(-1);
    expect(h.peekPriority()).toBe(Infinity);
    h.push(1, 2);
    h.push(1, 1);
    expect(h.pop()).toBe(1);
    h.clear();
    expect(h.size).toBe(0);
  });

  it('matches a sort on random input', () => {
    const h = new MinHeap();
    let seed = 42;
    const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
    const vals = Array.from({ length: 500 }, () => rnd());
    vals.forEach((v, i) => h.push(i, v));
    const out: number[] = [];
    while (h.size) out.push(vals[h.pop()]!);
    expect(out).toEqual([...vals].sort((a, b) => a - b));
  });
});
