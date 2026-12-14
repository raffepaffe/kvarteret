// Builds a static copy of the game in /dist that any web host can serve.
// Run with `npm run build`.

import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { toJavaScript, useJsImports } from './strip.ts';

const root = resolve(import.meta.dirname, '..');
const dist = join(root, 'dist');

await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });

const html = await readFile(join(root, 'index.html'), 'utf8');
await writeFile(join(dist, 'index.html'), html.replace('src/ui/main.ts', 'src/ui/main.js'));
await cp(join(root, 'content'), join(dist, 'content'), { recursive: true });

let count = 0;
for (const entry of await readdir(join(root, 'src'), { recursive: true, withFileTypes: true })) {
  if (!entry.isFile()) continue;
  const from = join(entry.parentPath, entry.name);
  const to = join(dist, from.slice(root.length + 1));
  await mkdir(dirname(to), { recursive: true });
  if (entry.name.endsWith('.ts')) {
    const source = await readFile(from, 'utf8');
    await writeFile(to.replace(/\.ts$/, '.js'), useJsImports(toJavaScript(source)));
  } else {
    await cp(from, to);
  }
  count++;
}

console.log(`Built dist/ (${count} source files, plus the page and the content)`);
