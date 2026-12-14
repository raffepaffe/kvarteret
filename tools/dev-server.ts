// Development server: serves the game straight from the source files and turns
// .ts into JavaScript on the way out. Run with `npm run dev`.
// `npm run dev:phone` also opens it to other devices on the same network.

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { extname, relative, resolve, sep } from 'node:path';
import { toJavaScript } from './strip.ts';

const root = resolve(import.meta.dirname, '..');
const host = process.env.HOST ?? '127.0.0.1';
const port = Number(process.env.PORT ?? 5173);

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.ts': 'text/javascript; charset=utf-8',
};

/** Only the page, the source and the content are served, never the rest of the folder. */
function allowed(path: string): boolean {
  return path === 'index.html' || path.startsWith(`src${sep}`) || path.startsWith(`content${sep}`);
}

createServer(async (request, response) => {
  try {
    const url = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname);
    const file = resolve(root, `.${url.endsWith('/') ? `${url}index.html` : url}`);
    const type = TYPES[extname(file)];
    if (!type || !allowed(relative(root, file))) throw new Error('not served');

    const body = await readFile(file, 'utf8');
    response.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' });
    response.end(type.startsWith('text/javascript') ? toJavaScript(body) : body);
  } catch {
    response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    response.end('Not found');
  }
}).listen(port, host, () => {
  console.log(`Kvarteret: http://localhost:${port}`);
  if (host === '0.0.0.0') {
    const addresses = Object.values(networkInterfaces())
      .flat()
      .filter((address) => address?.family === 'IPv4' && !address.internal);
    for (const address of addresses) console.log(`On your phone: http://${address?.address}:${port}`);
  }
});
