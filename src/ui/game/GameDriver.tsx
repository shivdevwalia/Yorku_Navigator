import { useEffect } from 'react';
import { isNight } from '../../game/achievements';
import { playChime } from '../../game/chime';
import { collectNear } from '../../game/collectibles';
import { setToastListener, takePendingRoute, useGameStore } from '../../game/gameStore';
import { VisitTracker } from '../../game/visits';
import { isIntroActive } from '../../intro/introState';
import { usePlayerStore } from '../../player/playerStore';
import { useRouteStore } from '../../route/routeStore';
import { seasonState } from '../../world/season/seasonState';
import { useWorldStore } from '../../world/worldStore';
import { gameNow } from '../../audio/clock';

const TICK_MS = 100;
/** Moves faster than this between ticks are teleports / flights, not walking. */
const MAX_STEP = 12;

/** Routes to a building (used by quests). */
export function routeTo(id: string): void {
  useRouteStore.getState().setDestination(id);
}

/**
 * Headless game loop (10 Hz): visits, collectibles, distance walked, speedrun detection. Reads the
 * player/route stores; renders nothing.
 */
export function GameDriver() {
  const data = useWorldStore((s) => s.data);
  const rendered = useWorldStore((s) => s.rendered);

  useEffect(() => {
    if (!data) return;
    useGameStore.getState().init(data.buildings);
  }, [data]);

  useEffect(() => {
    setToastListener((t) => playChime(t.title.startsWith('Achievement')));
    return () => setToastListener(null);
  }, []);

  useEffect(() => {
    if (!data || !rendered) return;
    const game = useGameStore.getState();
    const tracker = new VisitTracker(data.buildings);
    const byId = new Map(data.buildings.map((b) => [b.id, b]));
    let last: { x: number; z: number } | null = null;
    let run: { dest: string; t0: number; duration: number; length: number } | null = null;

    const timer = window.setInterval(() => {
      if (document.hidden || isIntroActive()) return;
      const { position } = usePlayerStore.getState();
      const g = useGameStore.getState();
      const { x, z } = position;

      // Distance walked (ignores teleports and flights).
      if (last) {
        const d = Math.hypot(x - last.x, z - last.z);
        if (d > 0.05 && d <= MAX_STEP) {
          g.addDistance(d, seasonState.season === 'winter', isNight(gameNow()));
        }
      }
      last = { x, z };

      for (const id of tracker.update(x, z, TICK_MS / 1000)) {
        const b = byId.get(id);
        if (b) g.visit(b);
      }
      if (takePendingRoute()) g.routeQuest(routeTo);

      const picked = collectNear(g.collectibles, new Set(g.save.collected), x, z);
      for (const t of picked) g.collect(t);

      // Speedrunner: arrive faster than the route's estimate.
      const r = useRouteStore.getState();
      if (r.started && r.destination && r.route && r.status === 'navigating') {
        if (!run || run.dest !== r.destination.id) {
          run = {
            dest: r.destination.id,
            t0: performance.now(),
            duration: r.route.duration,
            length: r.route.length,
          };
        }
      } else if (r.status === 'arrived' && run && r.destination?.id === run.dest) {
        const elapsed = (performance.now() - run.t0) / 1000;
        if (run.length >= 80 && elapsed < run.duration) g.setFlag('speedrun');
        run = null;
      } else if (r.status === 'idle') {
        run = null;
      }
    }, TICK_MS);
    void game;
    return () => window.clearInterval(timer);
  }, [data, rendered]);

  return null;
}
