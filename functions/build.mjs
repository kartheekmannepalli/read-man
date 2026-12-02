// Bundles src/ (plus /shared and /seed/outlets.json) into lib/index.js.
// Runtime dependencies stay external and are installed by Cloud Functions from package.json.
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url)));

await build({
  entryPoints: ['src/index.ts'],
  outfile: 'lib/index.js',
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  sourcemap: true,
  external: Object.keys(pkg.dependencies),
  tsconfig: 'tsconfig.json',
  logLevel: 'info',
});
