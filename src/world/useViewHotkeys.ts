import { useEffect } from 'react';
import { useViewStore } from './viewStore';

/** `O` toggles the overview camera, `F3` toggles the debug overlay. */
export function useViewHotkeys(): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const t = e.target;
      if (
        t instanceof HTMLElement &&
        (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))
      ) {
        return;
      }
      if (e.code === 'KeyO') useViewStore.getState().toggleOverview();
      else if (e.code === 'F3') {
        e.preventDefault();
        useViewStore.getState().toggleDebug();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
