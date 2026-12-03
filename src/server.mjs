// The page and its JSON state, on 127.0.0.1 only.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { derive } from './derive.mjs';
import { readBoard, readLease, readSlots } from './sources.mjs';

const PAGE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'board.html');

export function snapshot(config, board, now = Date.now()) {
  return derive({
    board, now, staleS: config.staleS,
    roster: readBoard(config.stateDir, board),
    queue: config.slots ? { ...readSlots(config.slots.dir), name: config.slots.name } : null,
    lease: config.lease ? { ...readLease(config.lease.dir), name: config.lease.name } : null,
  });
}

export function serve(config, board, port) {
  const server = http.createServer((req, res) => {
    // Only answer to this machine's own names, so another website cannot read the board.
    if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(req.headers.host || '')) {
      res.writeHead(403).end('forbidden');
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }
    const { pathname } = new URL(req.url, 'http://127.0.0.1');
    const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
    try {
      if (pathname === '/') {
        res.writeHead(200, { ...headers, 'Content-Type': 'text/html; charset=utf-8' }).end(fs.readFileSync(PAGE));
      } else if (pathname === '/favicon.ico') {
        res.writeHead(204, headers).end(); // the page sets its own icon
      } else if (pathname === '/api/state') {
        res.writeHead(200, { ...headers, 'Content-Type': 'application/json' }).end(JSON.stringify(snapshot(config, board)));
      } else {
        res.writeHead(404, headers).end('not found');
      }
    } catch (e) {
      res.writeHead(500, headers).end(String(e && e.message));
    }
  });
  server.on('error', (e) => {
    console.error(e.code === 'EADDRINUSE' ? `session-board: port ${port} is in use; pass --port <N>` : `session-board: ${e.message}`);
    process.exit(1);
  });
  server.listen(port, '127.0.0.1', () => {
    console.error(`session-board: board "${board}" at http://127.0.0.1:${server.address().port}/ (Ctrl-C stops)`);
  });
  return server;
}
