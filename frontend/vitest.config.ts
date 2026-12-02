// Kept separate from vite.config.ts: vitest ships its own Vite copy, and merging the two
// configs in one type-checked file makes tsc compare two different Vite type trees.
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    globals: true,
    // Bound jsdom/axe concurrency; keep assertions and per-test deadlines unchanged.
    maxWorkers: 2,
    minWorkers: 1,
    setupFiles: ['./src/test/setup.ts'],
    server: { deps: { inline: [/@radix-ui/, /@floating-ui/] } },
  },
})
