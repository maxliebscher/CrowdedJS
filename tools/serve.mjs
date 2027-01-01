import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';

const mode = process.argv[2] ?? '';
const root = resolve('out/CrowdedJS');
const types = { '.bin': 'application/octet-stream', '.webp': 'image/webp', '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.txt':'text/plain', '.mp4': 'video/mp4' };

createServer(async (request, response) => {
  try {
    const url = new URL(request.url, 'http://localhost');
    const path = decodeURIComponent(url.pathname);
    if (path === '/' || path === '/CrowdedJS') {
      return response.writeHead(302, { location: '/CrowdedJS/' + (url.search || mode) }).end();
    }
    if (!path.startsWith('/CrowdedJS/')) throw new Error('not served');
    const file = resolve(root, path.slice('/CrowdedJS/'.length) || 'index.html');
    if (!file.startsWith(root + sep) || !types[extname(file)]) throw new Error('not served');
    const body = await readFile(file);
    response.writeHead(200, { 'content-type': types[extname(file)], 'cache-control': 'no-store' }).end(body);
  } catch {
    response.writeHead(404).end('not found');
  }
}).listen(mode ? 0 : 5320, '127.0.0.1', function listening() {
  console.log('Open http://127.0.0.1:' + this.address().port + '/CrowdedJS/' + mode);
});
