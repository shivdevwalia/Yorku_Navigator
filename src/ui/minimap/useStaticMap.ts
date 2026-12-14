import { useEffect, useState } from 'react';
import { useWorldStore } from '../../world/worldStore';
import { StaticMapSet } from './staticMap';
import type { MinimapData } from './staticMap';

const cache = new WeakMap<object, StaticMapSet>();

/** The pre-rendered static map for the loaded campus data (shared by the minimap and the big map). */
export function useStaticMap(): { statics: StaticMapSet | null; data: MinimapData | null } {
  const data = useWorldStore((s) => s.data);
  const [built, setBuilt] = useState<{ data: object; set: StaticMapSet } | null>(null);

  useEffect(() => {
    if (!data || cache.has(data)) return;
    // Defer so the first 3D frame is not delayed by the pre-render.
    const id = window.setTimeout(() => {
      const set = new StaticMapSet(data);
      cache.set(data, set);
      setBuilt({ data, set });
    }, 0);
    return () => window.clearTimeout(id);
  }, [data]);

  const statics = data ? (cache.get(data) ?? (built?.data === data ? built.set : null)) : null;
  return { statics, data };
}
