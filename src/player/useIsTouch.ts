import { useEffect, useState } from 'react';

/** True on touch devices; flips to true on the first touch seen (hybrid laptops). */
export function useIsTouch(): boolean {
  const [touch, setTouch] = useState(
    () => typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches,
  );
  useEffect(() => {
    if (touch) return;
    const onPointer = (e: PointerEvent) => {
      if (e.pointerType === 'touch') setTouch(true);
    };
    window.addEventListener('pointerdown', onPointer);
    return () => window.removeEventListener('pointerdown', onPointer);
  }, [touch]);
  return touch;
}
