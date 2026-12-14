import { useEffect } from 'react';
import { useViewStore } from './viewStore';

/** F3 toggles the debug overlay; O toggles the campus overview camera. */
export function useWorldKeys(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target;
      if (
        t instanceof HTMLElement &&
        (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))
      ) {
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      if (e.code === 'F3') {
        e.preventDefault();
        useViewStore.getState().toggleDebug();
      } else if (e.code === 'KeyO') {
        useViewStore.getState().toggleOverview();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
