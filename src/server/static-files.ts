import { existsSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import type { ServerResponse } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

export async function serveStatic(rootDir: string, urlPath: string, res: ServerResponse): Promise<void> {
  const root = resolve(rootDir);
  if (!existsSync(join(root, 'index.html'))) {
    res.writeHead(404, { 'content-type': 'text/plain' }).end('UI not built. Run "npm run build".');
    return;
  }

  let relative: string;
  try {
    relative = normalize(decodeURIComponent(urlPath));
  } catch {
    res.writeHead(400).end();
    return;
  }

  let file = resolve(root, `.${sep}${relative}`);
  if (file !== root && !file.startsWith(root + sep)) {
    res.writeHead(403).end();
    return;
  }

  const isFile = existsSync(file) && statSync(file).isFile();
  // Paths with an extension that do not exist are real 404s; everything else is an SPA route.
  if (!isFile) {
    if (extname(relative)) {
      res.writeHead(404).end();
      return;
    }
    file = join(root, 'index.html');
  }

  const body = await readFile(file);
  const ext = extname(file);
  res.writeHead(200, {
    'content-type': CONTENT_TYPES[ext] ?? 'application/octet-stream',
    'cache-control': relative.replaceAll('\\', '/').startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  res.end(body);
}
