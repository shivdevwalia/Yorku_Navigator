import { useEffect, useState } from 'react';
import './world.css';
import { debugStats } from './debugStats';
import { useViewStore } from './viewStore';

/** FPS / draw-call overlay; toggled with F3 or opened with `?debug`. */
export function DebugOverlay() {
  const debug = useViewStore((s) => s.debug);
  const [text, setText] = useState('');
  useEffect(() => {
    if (!debug) return;
    const id = window.setInterval(() => {
      const s = debugStats;
      setText(
        `${s.fps.toFixed(0)} fps  (${s.frameMs.toFixed(1)} ms)\n` +
          `draw calls  ${s.drawCalls}\n` +
          `triangles   ${(s.triangles / 1000).toFixed(0)}k\n` +
          `geometries  ${s.geometries}   textures ${s.textures}`,
      );
    }, 400);
    return () => window.clearInterval(id);
  }, [debug]);
  return debug ? <div className="debug-overlay">{text}</div> : null;
}
