import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';

async function freePort() {
  const probe = net.createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  probe.close();
  await once(probe, 'close');
  return port;
}

test('malformed addresses get a 400 and the server keeps running', async (t) => {
  const port = await freePort();
  const server = spawn(process.execPath, [fileURLToPath(new URL('../server.mjs', import.meta.url)), String(port)]);
  t.after(() => server.kill());
  await once(server.stdout, 'data');

  const base = `http://127.0.0.1:${port}`;
  for (const path of ['/%00', '/index.html%00.js', '/%zz']) {
    assert.equal((await fetch(base + path)).status, 400, path);
  }
  assert.equal((await fetch(`${base}/index.html`)).status, 200);
  assert.equal(server.exitCode, null);
});
