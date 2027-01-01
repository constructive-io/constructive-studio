import { build } from 'esbuild';

export const electronOutput = '.vite/electron';

await Promise.all([
  build({
    entryPoints: ['electron/main.ts'],
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'cjs',
    outfile: `${electronOutput}/main.cjs`,
    external: ['electron'],
  }),
  build({
    entryPoints: ['electron/preload.ts'],
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'cjs',
    outfile: `${electronOutput}/preload.cjs`,
    external: ['electron'],
  }),
]);
