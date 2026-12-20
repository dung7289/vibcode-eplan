import { defineConfig } from 'vitest/config';

// Unit tests of the drawing logic (numbering, cross references, cables, DXF). Run: npm test
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
