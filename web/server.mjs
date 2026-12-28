import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const distDir = resolve(dirname(fileURLToPath(import.meta.url)), 'dist');
const port = Number.parseInt(process.env.PORT ?? '8080', 10);
const apiUpstream = (process.env.API_UPSTREAM ?? 'http://127.0.0.1:3000').replace(/\/+$/, '');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
};

async function proxyToApi(req, res) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = chunks.length > 0 ? Buffer.concat(chunks) : undefined;

  const headers = {};
  if (req.headers['content-type']) headers['content-type'] = req.headers['content-type'];
  if (req.headers.authorization) headers.authorization = req.headers.authorization;
  if (req.headers.accept) headers.accept = req.headers.accept;

  try {
    const upstreamRes = await fetch(`${apiUpstream}${req.url}`, {
      method: req.method,
      headers,
      body: req.method === 'GET' || req.method === 'HEAD' ? undefined : body,
    });
    const resBuf = Buffer.from(await upstreamRes.arrayBuffer());
    const ct = upstreamRes.headers.get('content-type') ?? 'application/json; charset=utf-8';
    res.writeHead(upstreamRes.status, { 'Content-Type': ct });
    res.end(resBuf);
  } catch (err) {
    res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(
      JSON.stringify({
        error: 'upstream_unreachable',
        message: err instanceof Error ? err.message : 'Companion API upstream unreachable',
      }),
    );
  }
}

const server = http.createServer(async (req, res) => {
  const urlPath = (req.url ?? '/').split('?')[0];

  // Same-origin proxy for /v1/* and /health so browser sessions work seamlessly without CORS friction
  if (urlPath === '/health' || urlPath.startsWith('/v1/')) {
    await proxyToApi(req, res);
    return;
  }

  const relPath = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  const fullPath = resolve(distDir, relPath);

  if (!fullPath.startsWith(distDir)) {
    res.writeHead(403).end('Forbidden');
    return;
  }

  try {
    const content = await readFile(fullPath);
    const mime = MIME[extname(fullPath)] ?? 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': mime });
    res.end(content);
  } catch {
    try {
      const indexHtml = await readFile(join(distDir, 'index.html'));
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(indexHtml);
    } catch {
      res.writeHead(404).end('Not found — run npm run build first');
    }
  }
});

server.listen(port, '0.0.0.0', () => {
  console.log(
    `[universal-phone-finder-web] Companion dashboard serving on http://0.0.0.0:${port} (api upstream: ${apiUpstream})`,
  );
});
