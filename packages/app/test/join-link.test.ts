import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { generateJoinCode, buildShareLink, searchWithJoinCode } from '../src/join-link.ts';
import { JOIN_CODE_ALPHABET, JOIN_CODE_LENGTH, sanitiseJoinCode } from '@bash-fighter/net';

const online = readFileSync(new URL('../src/flow/online-match.ts', import.meta.url), 'utf8');
const inviteLinks = readFileSync(new URL('../src/flow/invite-links.ts', import.meta.url), 'utf8');
const netMatch = readFileSync(new URL('../src/net-match.ts', import.meta.url), 'utf8');

test('generateJoinCode only emits characters from the shared alphabet, at the shared length', () => {
  const alphabetSet = new Set(JOIN_CODE_ALPHABET.split(''));
  for (let i = 0; i < 200; i++) {
    const code = generateJoinCode();
    assert.equal(code.length, JOIN_CODE_LENGTH);
    for (const ch of code) assert.ok(alphabetSet.has(ch), `${ch} not in shared alphabet`);
  }
});

test('every generated code round-trips through the shared validator unchanged', () => {
  for (let i = 0; i < 50; i++) {
    const code = generateJoinCode();
    assert.equal(sanitiseJoinCode(code), code);
  }
});

test('buildShareLink is built from the given origin, never a hardcoded domain', () => {
  assert.equal(buildShareLink('https://example.test', 'AB12'), 'https://example.test/?join=AB12');
  assert.equal(buildShareLink('http://localhost:5199', 'ZZZZ'), 'http://localhost:5199/?join=ZZZZ');
});

test('hosting a lobby keeps the match server, source and qa switches in the address', () => {
  const params = new URLSearchParams(
    searchWithJoinCode('?server=wss%3A%2F%2Fbashfighter.com%2Fsocket&ref=itch&qa=1&watch=OLD1', 'AB12'),
  );
  assert.equal(params.get('server'), 'wss://bashfighter.com/socket');
  assert.equal(params.get('ref'), 'itch');
  assert.equal(params.get('qa'), '1');
  assert.equal(params.get('join'), 'AB12');
  assert.equal(params.get('watch'), null);
  assert.equal(searchWithJoinCode('?join=OLD1', 'AB12'), '?join=AB12');
  assert.match(inviteLinks, /searchWithJoinCode\(location\.search, code\)/);
});

test('the online flow takes the share link origin from shareOrigin(), not a literal domain', () => {
  assert.match(online, /buildShareLink\(shareOrigin\(\), /);
  assert.doesNotMatch(online, /buildShareLink\(['"]https?:\/\//);
});

test('invite links sanitise a ?join= URL param through the shared validator before using it', () => {
  assert.match(inviteLinks, /sanitiseJoinCode\(rawJoin\)/);
  assert.match(inviteLinks, /import \{ sanitiseJoinCode \} from '@bash-fighter\/net';/);
});

test('invite links fall back to an ordinary public match when the code is malformed', () => {
  assert.match(inviteLinks, /if \(!sanitised\) \{/);
  assert.match(inviteLinks, /void online\.begin\(false, sanitised\);/);
});

test('net-match.ts sends the join code only on a fresh hello, never alongside a resume token', () => {
  assert.match(netMatch, /if \(this\.joinCodeRequest && !this\.resumeToken\) hello\.joinCode = this\.joinCodeRequest;/);
});

test('net-match.ts displays the code the server actually echoed back, not the one requested', () => {
  assert.match(netMatch, /this\.events\.onJoinCode\?\.\(msg\.joinCode\);/);
});
