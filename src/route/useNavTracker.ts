import { useEffect } from 'react';
import { tickTracker } from './tracker';

/** Runs the live navigation tracker at 10 Hz. */
export function useNavTracker(): void {
  useEffect(() => {
    const id = window.setInterval(() => tickTracker(performance.now()), 100);
    return () => window.clearInterval(id);
  }, []);
}
