import { useEffect, useState } from 'react';
import './world.css';
import { debugStats } from './debugStats';
import { useQualityStore } from './quality';
import { useViewStore } from './viewStore';

/** FPS / draw-call overlay; toggled with F3 or opened with `?debug`. */
export function DebugOverlay() {
  const debug = useViewStore((s) => s.debug);
  const quality = useQualityStore((s) => s.quality);
  const [text, setText] = useState('');
  useEffect(() => {
    if (!debug) return;
    const id = window.setInterval(() => {
      const s = debugStats;
      setText(
        `${s.fps.toFixed(0)} fps  (${s.frameMs.toFixed(1)} ms)\n` +
          `draw calls  ${s.drawCalls}\n` +
          `triangles   ${(s.triangles / 1000).toFixed(0)}k\n` +
          `geometries  ${s.geometries}   textures ${s.textures}
` +
          `quality     ${quality}`,
      );
    }, 400);
    return () => window.clearInterval(id);
  }, [debug, quality]);
  return debug ? <div className="debug-overlay">{text}</div> : null;
}
