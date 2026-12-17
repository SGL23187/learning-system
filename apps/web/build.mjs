import { build } from 'esbuild';
import { mkdir, readFile, rm, writeFile, rename } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

// This is an installable local app, not a CDN bundle: release assets keep their plain names for single-file reuse,
// while a browser build fingerprints the exact bytes and injects those names into the uncached HTML entry.
export function fingerprintContent(bytes) { return createHash('sha256').update(bytes).digest('hex').slice(0, 12); }

export async function writeEntryHtml(template, assets) {
  let html = template;
  const references = [['main.js', /(<script\b[^>]*\bsrc=")\/assets\/main\.js(["][^>]*>)/g], ['main.css', /(<link\b[^>]*\bhref=")\/assets\/main\.css(["][^>]*>)/g]];
  let inserted = 0;
  for (const [name, pattern] of references) {
    html = html.replace(pattern, (_all, before, after) => { inserted += 1; const extension = path.extname(name); return `${before}/assets/${name.slice(0, -extension.length)}.${assets[name]}${extension}${after}`; });
  }
  if (inserted !== 2 || /\/assets\/main\.(?:js|css)["']/.test(html)) throw new Error('入口 HTML 必须精确引用带内容哈希的 JS 与 CSS');
  return html;
}

export async function buildWeb(here = path.dirname(fileURLToPath(import.meta.url)), production = process.env.NODE_ENV ?? 'production', targetDir = path.join(here, 'dist')) {
  const out = targetDir; const assetsDir = path.join(out, 'assets');
  await rm(out, { recursive: true, force: true }); await mkdir(assetsDir, { recursive: true });
  await buildWithAssets(out, production, here);
  const cssPath = path.join(assetsDir, 'main.css'), jsPath = path.join(assetsDir, 'main.js');
  const assets = { 'main.css': fingerprintContent(await readFile(cssPath)), 'main.js': fingerprintContent(await readFile(jsPath)) };
  const named = Object.entries(assets).map(([name, hash]) => [`${name.slice(0, -path.extname(name).length)}.${hash}${path.extname(name)}`, name]);
  for (const [hashed, name] of named) await rename(path.join(assetsDir, name), path.join(assetsDir, hashed));
  const template = await readFile(path.join(here, 'index.html'), 'utf8');
  await writeFile(path.join(out, 'index.html'), await writeEntryHtml(template, assets), 'utf8');
  return assets;
}

async function buildWithAssets(out, production, here) {
  await build({ absWorkingDir: here, entryPoints: [path.join(here, 'src/main.tsx')], outfile: path.join(out, 'assets/main.js'), bundle: true, format: 'esm', platform: 'browser', target: ['es2022', 'chrome120', 'safari16'], jsx: 'automatic', minify: production === 'production', sourcemap: production === 'production' ? false : 'inline', define: { 'process.env.NODE_ENV': JSON.stringify(production) }, loader: { '.css': 'css' }, logLevel: 'info' });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = path.join(path.dirname(fileURLToPath(import.meta.url)), 'dist');
  await buildWeb();
  console.log('web bundle ready:', out);
}