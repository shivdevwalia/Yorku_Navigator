import { useEffect } from 'react';
import { useGameStore } from '../../game/gameStore';
import { useClassesStore } from '../classes/classesStore';

export interface PointerSample {
  x: number;
  y: number;
  /** ms */
  t: number;
}

/** A tap, not a drag (look around) or a long press: short and nearly still. */
export function isTap(down: PointerSample, up: PointerSample, maxMove = 10, maxMs = 500): boolean {
  return Math.hypot(up.x - down.x, up.y - down.y) <= maxMove && up.t - down.t <= maxMs;
}

/** Where a tap does not count as "outside" a sheet: the sheets themselves and the buttons that open them. */
export const SHEET_SAFE_SELECTOR =
  '.cls-panel, .game-panel, .cls-fab, .game-fabs, [role="dialog"], .hlp-backdrop, .set-backdrop';

/** Phones: the classes / quests / progress panels are bottom sheets. */
const SHEET_QUERY = '(max-width: 600px)';

/**
 * Phone bottom sheets (My classes, Quests, Progress) close on a tap outside them, like any sheet
 * (MOB-12). A drag (looking around) or a pinch leaves them open.
 */
export function useCloseSheetsOnOutsideTap(): void {
  useEffect(() => {
    let down: (PointerSample & { id: number }) | null = null;
    const sheetOpen = () =>
      useClassesStore.getState().open || useGameStore.getState().panel !== 'none';
    const onDown = (e: PointerEvent) => {
      down = null;
      if (!e.isPrimary || !sheetOpen() || !window.matchMedia(SHEET_QUERY).matches) return;
      if (e.target instanceof Element && e.target.closest(SHEET_SAFE_SELECTOR)) return;
      down = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId };
    };
    const onUp = (e: PointerEvent) => {
      const d = down;
      down = null;
      if (!d || e.pointerId !== d.id) return;
      if (!isTap(d, { x: e.clientX, y: e.clientY, t: performance.now() })) return;
      useClassesStore.getState().setOpen(false);
      useGameStore.getState().setPanel('none');
    };
    const cancel = () => (down = null);
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', cancel, true);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('pointercancel', cancel, true);
    };
  }, []);
}
