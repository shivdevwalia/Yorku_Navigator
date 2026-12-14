import { useEffect, useState } from 'react';
import { perfStats } from './perfStats';
import { useViewStore } from './viewStore';

/** FPS / draw-call / triangle overlay, toggled with F3 (or `?debug` in the URL). */
export function DebugOverlay() {
  const debug = useViewStore((s) => s.debug);
  const [, tick] = useState(0);
  useEffect(() => {
    if (!debug) return;
    const id = window.setInterval(() => tick((n) => n + 1), 250);
    return () => window.clearInterval(id);
  }, [debug]);
  if (!debug) return null;
  const p = perfStats;
  return (
    <div className="debug-overlay">
      <div>
        {p.fps.toFixed(0)} fps · worst {p.worstMs.toFixed(0)} ms
      </div>
      <div>
        {p.drawCalls} draw calls · {(p.triangles / 1000).toFixed(0)}k tris
      </div>
      <div>
        {p.geometries} geometries · {p.textures} textures
      </div>
    </div>
  );
}
