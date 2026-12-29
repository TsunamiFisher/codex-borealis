// GPL-3.0-only. The daemon owns shutdown. Never signal a PID read from disk.
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
import { getRuntimePaths, APP_VERSION } from './config.mjs';

// Distinguish a managed installation from an unrelated portable copy using the same pipe.
const root = fileURLToPath(new URL('../../', import.meta.url));
export const installationId = createHash('sha256')
  .update(process.platform === 'win32' ? root.toLowerCase() : root).digest('hex');

function endpoint() {
  const { dir } = getRuntimePaths();
  if (process.platform !== 'win32') return path.join(dir, 'control.sock');
  const id = createHash('sha256').update(dir.toLowerCase()).digest('hex').slice(0, 24);
  return '\\\\.\\pipe\\codex-borealis-' + id;
}

function readLine(socket, handle) {
  let input = '';
  socket.setEncoding('utf8');
  socket.on('data', chunk => {
    if (input === null) return;
    input += chunk;
    if (input.length > 1024) return socket.destroy();
    if (!input.includes('\n')) return;
    const line = input.split('\n')[0];
    input = null;
    try { handle(JSON.parse(line)); } catch { socket.destroy(); }
  });
}

export async function listenControl(onStop) {
  const identity = { pid: process.pid, version: APP_VERSION, instance: randomUUID(), installationId };
  let closing = false;
  const server = net.createServer(socket => {
    socket.setTimeout(5000, () => socket.destroy());
    socket.on('error', () => socket.destroy());
    const reply = data => socket.end(JSON.stringify(data) + '\n');
    readLine(socket, msg => {
      if (msg.op === 'probe') return reply({ ...identity, closing });
      if (msg.op !== 'stop' || msg.instance !== identity.instance || closing) return reply({ ok: false });
      closing = true;
      Promise.resolve().then(onStop).then(() => {
        reply({ ...identity, ok: true });
        server.close();
      }, () => { closing = false; reply({ ok: false }); });
    });
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(endpoint(), resolve);
  });
  return server;
}

export function command(op = 'probe', instance = null) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(endpoint());
    socket.setTimeout(op === 'stop' ? 9000 : 2500, () => socket.destroy(new Error('Borealis control timed out')));
    socket.once('connect', () => socket.write(JSON.stringify({op, instance}) + '\n'));
    socket.once('error', err => {
      if (['ENOENT','ECONNREFUSED'].includes(err.code)) resolve(null);
      else reject(err);
    });
    socket.once('close', () => resolve(null));
    readLine(socket, data => { resolve(data); socket.destroy(); });
  });
}

export async function requestStop(owner) {
  if (!owner?.instance) return { ok: true, stoppedPid: null };
  const ack = await command('stop', owner.instance);
  if (!ack?.ok || ack.instance !== owner.instance) throw new Error('Borealis did not confirm shutdown. No process was killed.');
  return { ok: true, stoppedPid: ack.pid };
}
