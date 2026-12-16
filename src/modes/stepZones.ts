/**
 * Bikes can't ride stairs. The world has no stair geometry, so stairs come from navgraph edges of
 * kind `steps`: the bike dismounts automatically when one is within reach ahead (and you can't
 * mount while standing on one).
 */
import type { NavGraph } from '../core/navgraph';

export const STEPS_KIND = 'steps';
/** How close (m) a steps edge must be to dismount. */
export const STEPS_REACH = 1.6;
/** Lookahead (m) from the bike's centre, along its heading. */
export const STEPS_LOOKAHEAD = 1.4;

/** True if a steps edge lies within reach of the point (x, z). */
export function nearSteps(graph: NavGraph, x: number, z: number, reach = STEPS_REACH): boolean {
  const snap = graph.nearestPointOnEdge(x, z, {
    maxDistance: reach,
    accept: (e) => graph.kindNames[graph.edgeKind[e]!] === STEPS_KIND,
  });
  return snap !== null;
}

/** True if the bike at (x, z) heading `heading` is about to ride onto stairs. */
export function stairsAhead(graph: NavGraph, x: number, z: number, heading: number): boolean {
  return (
    nearSteps(
      graph,
      x + Math.sin(heading) * STEPS_LOOKAHEAD,
      z + Math.cos(heading) * STEPS_LOOKAHEAD,
    ) || nearSteps(graph, x, z)
  );
}
