// Serves the built site for local checks, resolving /page to page.html as GitHub Pages does.
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve } from 'node:path';

const root = resolve('dist');
const port = Number(process.argv[2] ?? 4321);
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain',
};

createServer((req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname));
  const candidates = [join(root, path), join(root, `${path}.html`), join(root, path, 'index.html')];
  const file = candidates.find((c) => c.startsWith(root) && existsSync(c) && statSync(c).isFile());
  if (!file) {
    res.statusCode = 404;
    createReadStream(join(root, '404.html')).pipe(res);
    return;
  }
  res.setHeader('content-type', types[extname(file)] ?? 'application/octet-stream');
  createReadStream(file).pipe(res);
}).listen(port, 'localhost', () =>
  process.stdout.write(`Serving ${root} on http://localhost:${port}\n`),
);
