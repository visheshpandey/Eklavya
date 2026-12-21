import test from 'node:test';
import assert from 'node:assert/strict';
import { VOICE_WAIT_MS } from '../js/lib/voice-wait.js';
import { VoiceClient } from '../js/services/voice-client.js';

test('the Study room offers text after 20 s without a voice connection', () => assert.equal(VOICE_WAIT_MS, 20000));

test('the voice client pre-connects without the microphone and is ready only after the server says "standby"', () => {
  const sockets = [];
  globalThis.WebSocket = class { static OPEN = 1; static CLOSING = 2; constructor(url) { this.url = url; this.readyState = 1; sockets.push(this); } send() {} close() { this.readyState = 3; } };
  globalThis.localStorage = { getItem: (k) => (k === 'eklavya.guestToken' ? 'guest-token' : null), setItem() {}, removeItem() {} };   // a private guest exists
  const states = [];
  const client = new VoiceClient({ onEvent() {}, onStatus() {}, onStandby: (r) => states.push(r) });
  client.prewarm({ lang: 'hinglish' });
  assert.equal(sockets.length, 1);
  assert.match(sockets[0].url, /standby=1/);
  assert.equal(client.standbyReady, false);                              // connected, but the server has not said it is ready
  sockets[0].onmessage({ data: JSON.stringify({ type: 'standby' }) });
  assert.equal(client.standbyReady, true);
  assert.deepEqual(states, [true]);
  client.prewarm({ lang: 'hinglish' });
  assert.equal(sockets.length, 1);                                       // one standby socket at a time
  client.dropStandby();
  assert.equal(client.standbyReady, false);
});

test('an older server that starts a real session on the standby socket is detected: the socket is ended and never opened again', () => {
  const sockets = [], sent = [];
  globalThis.WebSocket = class { static OPEN = 1; static CLOSING = 2; constructor(url) { this.url = url; this.readyState = 1; sockets.push(this); } send(m) { sent.push(m); } close() { this.readyState = 3; } };
  globalThis.localStorage = { getItem: (k) => (k === 'eklavya.guestToken' ? 'guest-token' : null), setItem() {}, removeItem() {} };
  const states = [];
  const client = new VoiceClient({ onEvent() {}, onStatus() {}, onStandby: (r) => states.push(r) });
  client.prewarm({});
  sockets[0].onmessage({ data: JSON.stringify({ type: 'session', id: 'abc' }) });   // an old server: a session, not "standby"
  assert.equal(client.standbyReady, false);
  assert.ok(sent.some((m) => JSON.parse(m).type === 'end'));                          // the accidental session is ended
  assert.equal(sockets[0].readyState, 3);
  client.prewarm({});
  assert.equal(sockets.length, 1);                                                    // and no second try
});
