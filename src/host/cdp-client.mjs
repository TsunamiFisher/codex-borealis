// GPL-3.0-only • Zero-dependency loopback CDP client & multi-source port discovery.
import fs from 'node:fs';
import { getExternalCdpPaths, getRuntimePaths } from './config.mjs';

export function parsePort(value) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1024 || n > 65535) return null;
  return n;
}

export function discoverCdpCandidates(explicitPort = null) {
  const out = [];
  const seen = new Set();
  const push = (port, source) => {
    const valid = parsePort(port);
    if (valid && !seen.has(valid)) {
      seen.add(valid);
      out.push({ port: valid, source });
    }
  };

  push(explicitPort ?? process.env.CODEX_BOREALIS_CDP_PORT, 'explicit');

  try {
    const own = JSON.parse(fs.readFileSync(getRuntimePaths().cdpFile, 'utf8'));
    push(own?.port, 'borealis-launcher');
  } catch {}

  const ext = getExternalCdpPaths();
  try {
    const prism = JSON.parse(fs.readFileSync(ext.prismState, 'utf8'));
    push(prism?.port, 'codex-prism');
  } catch {}

  try {
    const ccv = JSON.parse(fs.readFileSync(ext.ccvCdp, 'utf8'));
    push(ccv?.port, 'ccv-launcher');
  } catch {}

  for (const pFile of ext.codexDevToolsPorts) {
    try {
      const firstLine = fs.readFileSync(pFile, 'utf8').split(/\r?\n/)[0]?.trim();
      push(firstLine, 'devtools-active-port');
    } catch {}
  }

  return out;
}

export async function listLocalCdpPages(port) {
  const validPort = parsePort(port);
  if (!validPort) return [];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2500);
  timer.unref?.();
  try {
    const res = await fetch(`http://127.0.0.1:${validPort}/json/list`, {
      signal: controller.signal,
    });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

export function isTargetCodexPage(target) {
  if (!target || target.type !== 'page' || !target.webSocketDebuggerUrl) return false;
  try {
    const wsUrl = new URL(target.webSocketDebuggerUrl);
    if (wsUrl.hostname !== '127.0.0.1' && wsUrl.hostname !== 'localhost') return false;
  } catch {
    return false;
  }
  const url = String(target.url || '');
  if (!url.startsWith('app://-/index.html')) return false;
  if (url.includes('avatar-overlay') || url.includes('detached-window')) return false;
  return true;
}

export class CdpSession {
  constructor(wsUrl) {
    const parsed = new URL(String(wsUrl || ''));
    if (parsed.hostname !== '127.0.0.1' && parsed.hostname !== 'localhost') {
      throw new Error('Refusing non-loopback CDP WebSocket target');
    }
    this.wsUrl = parsed.toString();
    this.ws = null;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    this.closed = false;
  }

  connect(timeoutMs = 5000) {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.wsUrl);
      this.ws = ws;
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          try { ws.close(); } catch {}
          reject(new Error('CDP WebSocket connect timeout'));
        }
      }, timeoutMs);
      timer.unref?.();

      ws.addEventListener('open', () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve();
        }
      });

      ws.addEventListener('error', () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(new Error('CDP WebSocket connect error'));
        }
      });

      ws.addEventListener('message', (ev) => {
        let msg;
        try {
          msg = JSON.parse(typeof ev.data === 'string' ? ev.data : String(ev.data));
        } catch {
          return;
        }
        if (msg.id != null && this.pending.has(msg.id)) {
          const p = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          clearTimeout(p.timer);
          if (msg.error) p.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
          else p.resolve(msg.result);
        } else if (msg.method) {
          const handlers = this.listeners.get(msg.method);
          if (handlers) {
            for (const fn of handlers) {
              try { fn(msg.params); } catch {}
            }
          }
        }
      });

      ws.addEventListener('close', () => {
        this.closed = true;
        for (const p of this.pending.values()) {
          clearTimeout(p.timer);
          p.reject(new Error('CDP WebSocket closed'));
        }
        this.pending.clear();
        const closeHandlers = this.listeners.get('__close__');
        if (closeHandlers) {
          for (const fn of closeHandlers) {
            try { fn(); } catch {}
          }
        }
      });
    });
  }

  on(method, handler) {
    if (!this.listeners.has(method)) this.listeners.set(method, new Set());
    this.listeners.get(method).add(handler);
    return () => this.listeners.get(method)?.delete(handler);
  }

  send(method, params = {}, timeoutMs = 8000) {
    return new Promise((resolve, reject) => {
      if (this.closed || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
        reject(new Error(`CDP session not open (${method})`));
        return;
      }
      const id = this.nextId++;
      const timer = setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`CDP timeout: ${method}`));
        }
      }, timeoutMs);
      timer.unref?.();
      this.pending.set(id, { resolve, reject, timer });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression, { timeoutMs = 10000, awaitPromise = false } = {}) {
    const res = await this.send(
      'Runtime.evaluate',
      { expression, returnByValue: true, awaitPromise },
      timeoutMs
    );
    if (res?.exceptionDetails) {
      const text = res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'Evaluation failed';
      throw new Error(text);
    }
    return res?.result?.value;
  }

  close() {
    this.closed = true;
    try { this.ws?.close(); } catch {}
  }
}
