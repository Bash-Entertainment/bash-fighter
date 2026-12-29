import test from 'node:test';
import assert from 'node:assert/strict';
import type { IncomingMessage } from 'node:http';
import { connectionKey, createConnectionCap } from '../src/connection-cap.ts';

function request(realIp?: string, socketAddress = '127.0.0.1'): IncomingMessage {
  return {
    socket: { remoteAddress: socketAddress },
    headers: realIp === undefined ? {} : { 'x-real-ip': realIp },
  } as unknown as IncomingMessage;
}

test('an address is refused at the maximum and let in again after one leaves', () => {
  const cap = createConnectionCap(2);
  assert.equal(cap.acquire('a'), true);
  assert.equal(cap.acquire('a'), true);
  assert.equal(cap.acquire('a'), false);
  assert.equal(cap.acquire('b'), true, 'other addresses are not affected');
  cap.release('a');
  assert.equal(cap.acquire('a'), true);
  assert.equal(cap.acquire('a'), false, 'a refused attempt must not free or take a place');
});

test('players behind the proxy are counted by their own address', () => {
  assert.equal(connectionKey(request('203.0.113.7')), '203.0.113.7');
  assert.equal(connectionKey(request('::ffff:203.0.113.7')), '::ffff:203.0.113.7');
});

test('IPv6 addresses in the same /64 share a key', () => {
  const key = connectionKey(request('2001:db8:1:2:aaaa:bbbb:cccc:dddd'));
  assert.equal(connectionKey(request('2001:0DB8:1:2::1')), key);
  assert.notEqual(connectionKey(request('2001:db8:1:3::1')), key);
  assert.equal(connectionKey(request('2001:db8::1')), '2001:db8:0:0::/64');
});

test('direct local connections are not counted', () => {
  assert.equal(connectionKey(request()), null);
  assert.equal(connectionKey(request(undefined, '::1')), null);
});
