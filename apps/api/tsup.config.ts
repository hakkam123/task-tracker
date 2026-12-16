import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/server.ts', 'src/cli.ts'],
  format: ['esm'],
  target: 'node22',
  platform: 'node',
  clean: true,
  sourcemap: true,
  // @tt/shared is TypeScript source: bundle it, keep real npm packages external.
  noExternal: ['@tt/shared'],
});
