import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  test: {
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    environment: 'node',
    // Generous defaults so a loaded machine (parallel agents, dev servers) never fails a test on time alone.
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
