// Fast zero-dependency Node.js static + Qwen proxy server for Overdrive: Manhattan Edition
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)));
const MAX_POST_BYTES = 1024 * 1024;
const PORT = Number(process.argv[2] || 8770);
const QWEN_PORT = Number(process.argv[3] || 8766);
const DQN_PORT = Number(process.argv[4] || 8768);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.wasm': 'application/wasm',
  '.hdr': 'application/octet-stream',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
};

function proxyLocal(req, res, targetPort, offlineBody) {
  const sendOffline = () => {
    if (res.writableEnded || res.destroyed) return;
    if (!res.headersSent) {
      res.writeHead(503, {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-store',
      });
    }
    res.end(offlineBody || '{"ok":false,"ready":false,"offline":true}');
  };

  const sendRequest = (bodyBuf) => {
    const headers = { 'content-type': req.headers['content-type'] || 'application/json' };
    if (bodyBuf && bodyBuf.length > 0) {
      headers['content-length'] = String(bodyBuf.length);
    }
    const opts = {
      hostname: '127.0.0.1',
      port: targetPort,
      path: req.url,
      method: req.method,
      headers,
      timeout: 48000,
    };
    const pr = http.request(opts, (up) => {
      up.on('error', () => {
        if (!res.writableEnded && !res.destroyed) res.destroy();
      });
      res.writeHead(up.statusCode || 502, {
        'Content-Type': up.headers['content-type'] || 'application/json',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-store',
      });
      if (req.method === 'HEAD') {
        up.resume();
        return res.end();
      }
      up.pipe(res);
    });
    pr.on('timeout', () => pr.destroy(new Error('timeout')));
    pr.on('error', sendOffline);
    if (bodyBuf && bodyBuf.length > 0) pr.write(bodyBuf);
    pr.end();
  };

  if (req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH') {
    const chunks = [];
    let total = 0;
    let tooLarge = false;
    req.on('data', (c) => {
      if (tooLarge) return;
      total += c.length;
      if (total > MAX_POST_BYTES) {
        tooLarge = true;
        chunks.length = 0;
        if (!res.headersSent) {
          res.writeHead(413, {
            'Content-Type': 'application/json',
            'Access-Control-Allow-Origin': '*',
            'Cache-Control': 'no-store',
          });
        }
        res.end('{"ok":false,"error":"payload too large"}');
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!tooLarge && !res.writableEnded && !res.destroyed) {
        sendRequest(Buffer.concat(chunks));
      }
    });
    req.on('error', () => {
      if (!res.writableEnded && !res.destroyed) sendOffline();
    });
  } else {
    sendRequest(null);
  }
}

const server = http.createServer((req, res) => {
  req.on('error', () => {});
  res.on('error', () => {});
  const cleanUrl = (req.url || '/').split('?')[0];
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    });
    return res.end();
  }
  if (cleanUrl === '/favicon.ico') {
    res.writeHead(204, { 'Cache-Control': 'public, max-age=86400' });
    return res.end();
  }
  if (cleanUrl === '/health' || cleanUrl === '/agent-mind' || cleanUrl === '/chat' || cleanUrl === '/decision' || cleanUrl === '/agent-plan') {
    return proxyLocal(req, res, QWEN_PORT);
  }
  if (cleanUrl === '/health-world' || cleanUrl === '/world-state' || cleanUrl === '/economy-history' || cleanUrl === '/world-action' || cleanUrl.startsWith('/agent/')) {
    return proxyLocal(req, res, DQN_PORT, '{"ok":false,"ready":false,"offline":true,"agents":[]}');
  }
  let decoded;
  try {
    decoded = decodeURIComponent(cleanUrl === '/' ? '/index.html' : cleanUrl);
  } catch {
    decoded = null;
  }
  // fs.stat throws on a null byte instead of reporting an error, which would stop the server
  if (decoded === null || decoded.includes('\0')) {
    res.writeHead(400, { 'Content-Type': 'text/plain' });
    return res.end('Bad Request');
  }
  const rel = path.normalize(decoded).replace(/^([/\\])+/, '');
  const full = path.resolve(ROOT, rel);
  if (!(full === ROOT || full.startsWith(ROOT + path.sep))) {
    res.writeHead(403, { 'Content-Type': 'text/plain' });
    return res.end('Forbidden');
  }
  fs.stat(full, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      return res.end('Not found');
    }
    const ext = path.extname(full).toLowerCase();
    const cache = ext === '.html' || ext === '.js' || ext === '.mjs' || ext === '.css' || ext === '.json' ? 'no-store' : 'public, max-age=3600';
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': st.size,
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': cache,
    });
    if (req.method === 'HEAD') return res.end();
    const stream = fs.createReadStream(full, { highWaterMark: 262144 });
    stream.on('error', () => {
      if (!res.writableEnded && !res.destroyed) res.destroy();
    });
    res.on('close', () => {
      if (!res.writableEnded) stream.destroy();
    });
    stream.pipe(res);
  });
});

server.keepAliveTimeout = 65000;
server.headersTimeout = 66000;
server.listen(PORT, '127.0.0.1', () => {
  console.log(`Overdrive: Manhattan (Node.js) LIVE at http://127.0.0.1:${PORT}/ (Qwen -> :${QWEN_PORT}, DQN -> :${DQN_PORT})`);
});
