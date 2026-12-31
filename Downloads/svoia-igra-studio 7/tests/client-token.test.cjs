'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const commonSource = fs.readFileSync(path.join(__dirname, '../public/js/common.js'), 'utf8');

function loadTokenGenerator(cryptoStub) {
  const context = { crypto: cryptoStub, Intl, Uint8Array, Array, Math };
  vm.runInNewContext(`${commonSource}\nthis.createClientToken = createClientToken;`, context);
  return context.createClientToken;
}

test('mobile HTTP fallback creates a UUID when randomUUID is unavailable', () => {
  const create = loadTokenGenerator({
    getRandomValues(bytes) { for (let i = 0; i < bytes.length; i++) bytes[i] = i; return bytes; },
  });
  const token = create();
  assert.match(token, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

test('uses native randomUUID where the browser supports it', () => {
  const expected = '12345678-1234-4123-8123-123456789abc';
  const create = loadTokenGenerator({ randomUUID: () => expected });
  assert.equal(create(), expected);
});

test('uses a non-crypto fallback only when Web Crypto is unavailable', () => {
  const create = loadTokenGenerator({});
  const token = create();
  assert.match(token, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

test('a removed phone session receives the removal notice and does not resend its revoked token', () => {
  const pending = [];
  class FakeWebSocket {
    static OPEN = 1;
    static CONNECTING = 0;
    static instances = [];
    constructor(url) { this.url = url; this.readyState = 0; this.sent = []; FakeWebSocket.instances.push(this); }
    send(message) { this.sent.push(JSON.parse(message)); }
  }
  const context = {
    WebSocket: FakeWebSocket,
    location: { protocol: 'http:', host: 'localhost:3210' },
    document: {},
    setTimeout: fn => { pending.push(fn); return pending.length; },
    clearTimeout: () => {},
    Date,
  };
  vm.runInNewContext(`${commonSource}\nthis.connectSocket = connectSocket;`, context);
  const net = context.connectSocket(() => {});
  let removalNotice = null;
  net.onRemoved = message => { removalNotice = message; net.clearHello(); };
  const firstSocket = FakeWebSocket.instances[0];
  firstSocket.readyState = FakeWebSocket.OPEN;
  firstSocket.onopen();
  net.setHello({ role: 'player', token: 'revoked-token', name: 'Тест' });
  firstSocket.onmessage({ data: JSON.stringify({ type: 'removed', message: 'Место освобождено.' }) });
  assert.equal(removalNotice.message, 'Место освобождено.');
  firstSocket.readyState = 3;
  firstSocket.onclose();
  pending.shift()();
  const reconnectedSocket = FakeWebSocket.instances[1];
  reconnectedSocket.readyState = FakeWebSocket.OPEN;
  reconnectedSocket.onopen();
  assert.deepEqual(reconnectedSocket.sent, [], 'the phone must wait for a fresh registration instead of resending the deleted token');
});
