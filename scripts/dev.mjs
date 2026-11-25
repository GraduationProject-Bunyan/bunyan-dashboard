import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import handler from '../netlify/functions/api.mjs';

const port = Number(process.env.PORT || 8888);
const distDir = join(process.cwd(), 'dist');

const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

const server = createServer(async (req, res) => {
  try {
    const origin = `http://${req.headers.host || `localhost:${port}`}`;
    const url = new URL(req.url || '/', origin);

    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/.netlify/functions/api/')) {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = chunks.length && !['GET', 'HEAD'].includes(req.method) ? Buffer.concat(chunks) : undefined;
      const webReq = new Request(url, { method: req.method, headers: req.headers, body });
      const webRes = await handler(webReq);
      res.statusCode = webRes.status;
      webRes.headers.forEach((value, key) => res.setHeader(key, value));
      res.end(Buffer.from(await webRes.arrayBuffer()));
      return;
    }

    const relativePath = url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\/+/, '');
    const safePath = resolve(distDir, relativePath);
    if (safePath !== distDir && !safePath.startsWith(distDir + sep)) {
      res.writeHead(403).end('Forbidden');
      return;
    }

    const content = await readFile(safePath);
    res.writeHead(200, {
      'Content-Type': mimeTypes[extname(safePath)] || 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(content);
  } catch (err) {
    if (err?.code === 'ENOENT') {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not Found');
      return;
    }
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Internal Server Error');
  }
});

server.listen(port, () => {
  console.log(`Bunyan local server running at http://localhost:${port}`);
});
