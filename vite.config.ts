import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// Vendor chunks: long-lived libraries get their own hashed files so a code change in the app does not
// invalidate them in the browser cache. `three` and the R3F stack load with the 3D scene (in parallel
// with the campus data); `postprocessing` only when bloom is first needed (dusk, High quality).
const VENDOR_GROUPS = [
  { name: 'vendor-three', test: /node_modules[\/]three[\/]/, priority: 30 },
  {
    name: 'vendor-r3f',
    test: /node_modules[\/](@react-three[\/](fiber|drei)[\/]|three-stdlib|react-reconciler|its-fine|zustand|scheduler|suspend-react|react-use-measure|meshline|maath|camera-controls|stats\.js|stats-gl)[\/]?/,
    priority: 20,
  },
  { name: 'vendor-react', test: /node_modules[\/](react|react-dom|scheduler)[\/]/, priority: 10 },
];

export default defineConfig({
  plugins: [react()],
  build: {
    // three.js alone is ~700 kB minified; it is its own lazy vendor chunk, so the warning is raised just
    // above it (the app and R3F chunks stay well below).
    chunkSizeWarningLimit: 800,
    rolldownOptions: {
      output: { codeSplitting: { groups: VENDOR_GROUPS } },
    },
  },
  test: {
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    environment: 'node',
    // Generous defaults so a loaded machine (parallel agents, dev servers) never fails a test on time alone.
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
