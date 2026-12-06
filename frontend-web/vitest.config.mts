import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./vitest.setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: [
        'src/**/*.test.{ts,tsx}',
        'src/test-utils/**',
        'src/app/layout.tsx',
        // Thin page/layout wrappers: covered by Playwright; their components have unit tests.
        'src/app/**/page.tsx',
        'src/app/**/layout.tsx',
        // Module-level Amplify bootstrap; exercised by the production build + Playwright.
        'src/components/AppProviders.tsx',
      ],
      reporter: ['text', 'html', 'lcov'],
    },
  },
});
