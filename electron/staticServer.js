const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');

const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.webp': 'image/webp',
  '.wasm': 'application/wasm',
};

async function startStaticServer(distDirectory, port) {
  const root = await fs.realpath(distDirectory);
  const index = path.join(root, 'index.html');
  await fs.access(index);
  const server = http.createServer(async (request, response) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }

    try {
      const url = new URL(request.url, 'http://127.0.0.1');
      const pathname = decodeURIComponent(url.pathname);
      const candidate = path.resolve(root, '.' + pathname);
      if (candidate !== root && !candidate.startsWith(root + path.sep)) {
        response.writeHead(404).end('Not Found');
        return;
      }

      const actualPath = await fs.realpath(candidate).catch(() => null);
      const isFile = actualPath?.startsWith(root + path.sep) && (await fs.stat(actualPath)).isFile();
      const acceptsHtml = request.headers.accept?.includes('text/html');
      const file = isFile ? actualPath : (acceptsHtml && !path.extname(pathname) ? index : null);
      if (!file) {
        response.writeHead(404).end('Not Found');
        return;
      }

      const contents = await fs.readFile(file);
      response.writeHead(200, {
        'Content-Type': mimeTypes[path.extname(file).toLowerCase()] || 'application/octet-stream',
        'Content-Length': contents.length,
        'Cache-Control': 'no-cache',
      }).end(request.method === 'HEAD' ? undefined : contents);
    } catch (error) {
      response.writeHead(error instanceof URIError ? 400 : 500).end('Request failed');
    }
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen({ port, host: '127.0.0.1', exclusive: true }, () => {
      server.removeListener('error', reject);
      resolve(server);
    });
  });
}

module.exports = { startStaticServer };
