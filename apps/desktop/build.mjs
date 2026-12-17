import { build } from 'esbuild'; import { fileURLToPath } from 'node:url'; import path from 'node:path';
const here = path.dirname(fileURLToPath(import.meta.url)); const dist = path.join(here, 'dist');
const common = { bundle: true, platform: 'node', target: 'node22', logLevel: 'info', sourcemap: true };
await build({ ...common, entryPoints: [path.join(here, 'src/main.ts')], outfile: path.join(dist, 'main.cjs'), format: 'cjs', external: ['electron'] });
await build({ ...common, entryPoints: [path.join(here, 'src/preload.ts')], outfile: path.join(dist, 'preload.cjs'), format: 'cjs', external: ['electron'] });
await build({ ...common, entryPoints: [path.join(here, '../host/src/main.ts')], outfile: path.join(dist, 'host.mjs'), format: 'esm', platform: 'node', banner: { js: "import { createRequire as __lmsRequire } from 'node:module'; const require = __lmsRequire(import.meta.url);" } });
console.log('desktop bundles ready:', dist);