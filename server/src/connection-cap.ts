// Limits how many sockets one network address may hold open at once.
import type { IncomingMessage } from 'node:http';
import { clientAddress, isLoopback } from './rate-limit.ts';

export interface ConnectionCap {
  /** Takes a place for this address; false when it already holds the maximum. */
  acquire(key: string): boolean;
  release(key: string): void;
}

export function createConnectionCap(maxPerAddress: number): ConnectionCap {
  const open = new Map<string, number>();
  return {
    acquire(key) {
      const count = open.get(key) ?? 0;
      if (count >= maxPerAddress) return false;
      open.set(key, count + 1);
      return true;
    },
    release(key) {
      const count = open.get(key) ?? 0;
      if (count <= 1) open.delete(key);
      else open.set(key, count - 1);
    },
  };
}

/** The key a socket is counted under, or null when it is not counted (a
 *  direct local connection: tests and load tools). One IPv6 customer
 *  usually controls a whole /64, so those addresses share a key. */
export function connectionKey(req: IncomingMessage): string | null {
  const address = clientAddress(req);
  if (isLoopback(address)) return null;
  if (!address.includes(':') || address.includes('.')) return address;
  return `${ipv6Prefix(address)}::/64`;
}

function ipv6Prefix(address: string): string {
  const [head = '', tail] = address.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const zeros = tail === undefined ? 0 : Math.max(0, 8 - left.length - right.length);
  return [...left, ...Array<string>(zeros).fill('0'), ...right]
    .slice(0, 4)
    .map((group) => group.toLowerCase().replace(/^0+(?=.)/, ''))
    .join(':');
}
