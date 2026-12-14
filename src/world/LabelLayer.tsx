import { useEffect, useRef } from 'react';
import './world.css';
import { MAX_LABELS, pool } from './labelPool';

/** DOM elements of the label pool, registered by `<LabelLayer>` and driven by `<LabelDriver>`. */

/** The (fixed) DOM label pool. Render once, outside the Canvas. */
export function LabelLayer() {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    pool.length = 0;
    for (let i = 0; i < MAX_LABELS; i++) {
      const d = document.createElement('div');
      d.className = 'bld-label';
      d.style.display = 'none';
      el.appendChild(d);
      pool.push(d);
    }
    return () => {
      pool.length = 0;
      el.replaceChildren();
    };
  }, []);
  return <div ref={root} className="bld-labels" aria-hidden="true" />;
}
