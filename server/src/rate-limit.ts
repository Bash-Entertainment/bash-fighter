// Shared per-client HTTP rate-limiter and proxy-aware address helpers.
import type { IncomingMessage, ServerResponse } from 'node:http';

/** Sliding-window per-client hit tracker backed by an in-memory map. */
export interface RateLimiter {
  check(address: string, now: number): boolean;
  record(address: string, now: number): void;
  readonly size: number;
}

/** Creates an in-memory sliding-window rate limiter keyed by client address. */
export function createRateLimiter(windowMs: number, maxHits: number): RateLimiter {
  const hits = new Map<string, number[]>();
  let lastSweep = -Infinity;

  function pruneAddress(address: string, list: number[], now: number): number[] | undefined {
    const recent = list.filter((t) => now - t < windowMs);
    if (recent.length === 0) {
      hits.delete(address);
      return undefined;
    }
    if (recent.length !== list.length) {
      hits.set(address, recent);
    }
    return recent;
  }

  function pruneExpired(now: number): void {
    if (now - lastSweep < windowMs) return;
    lastSweep = now;
    for (const [key, list] of hits) {
      pruneAddress(key, list, now);
    }
  }

  return {
    get size() {
      return hits.size;
    },
    check(address, now) {
      pruneExpired(now);
      const list = hits.get(address);
      if (!list) return true;
      const recent = pruneAddress(address, list, now);
      return recent === undefined || recent.length < maxHits;
    },
    record(address, now) {
      pruneExpired(now);
      const list = hits.get(address) ?? [];
      list.push(now);
      const recent = list.filter((t) => now - t < windowMs);
      if (recent.length === 0) {
        hits.delete(address);
      } else {
        hits.set(address, recent);
      }
    },
  };
}

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

export function isLoopback(address: string): boolean {
  return LOOPBACK.has(address);
}

/** In production nginx proxies /api from loopback and sets X-Real-IP, so the
 *  socket address is the same for every player. Trust the header only when
 *  the request really came through the local proxy. */
export function clientAddress(req: IncomingMessage): string {
  const socketAddress = req.socket.remoteAddress ?? 'unknown';
  const realIp = req.headers['x-real-ip'];
  if (LOOPBACK.has(socketAddress) && typeof realIp === 'string' && realIp.length > 0 && realIp.length <= 64) {
    return realIp;
  }
  return socketAddress;
}

/** Writes a JSON response with status code and application/json header. */
export function sendJson(res: ServerResponse, status: number, body: Record<string, unknown>): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(payload);
}
