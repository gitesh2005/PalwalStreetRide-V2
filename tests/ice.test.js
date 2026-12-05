import assert from 'node:assert/strict';
import { test } from 'node:test';
import ice from '../netlify/functions/ice.js';

const endpoint = 'https://ride.example/.netlify/functions/ice';

function turnEnvironment(t, values) {
  for (const [key, value] of Object.entries(values)) {
    const original = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
    t.after(() => {
      if (original === undefined) delete process.env[key];
      else process.env[key] = original;
    });
  }
}

test('ICE endpoint reports missing credentials and refuses cross-origin browser requests', async (t) => {
  turnEnvironment(t, { TURN_KEY_ID: undefined, TURN_API_KEY: undefined });
  const upstream = t.mock.method(globalThis, 'fetch', async () => { throw new Error('Unexpected provider request'); });
  assert.equal((await ice(new Request(endpoint))).status, 503);
  assert.equal((await ice(new Request(endpoint, { method: 'POST' }))).status, 405);
  assert.equal((await ice(new Request(endpoint, { headers: { 'Sec-Fetch-Site': 'cross-site' } }))).status, 403);
  assert.equal((await ice(new Request(endpoint, { headers: { Origin: 'https://other.example' } }))).status, 403);
  assert.equal(upstream.mock.callCount(), 0);
});

test('ICE endpoint issues only temporary Cloudflare TURN credentials with their lifetime', async (t) => {
  turnEnvironment(t, { TURN_KEY_ID: 'test-key-id', TURN_API_KEY: 'private-test-secret' });
  const urls = ['turn:turn.cloudflare.com:3478?transport=udp', 'turn:turn.cloudflare.com:3478?transport=tcp', 'turns:turn.cloudflare.com:443?transport=tcp'];
  const upstream = t.mock.method(globalThis, 'fetch', async () => Response.json({
    iceServers: [
      { urls: ['stun:stun.cloudflare.com:3478'] },
      { urls: [...urls, 'turn:unexpected.example:3478?transport=udp'], username: 'temporary-user', credential: 'temporary-password', privateField: 'private-test-secret' },
    ],
  }, { status: 201 }));
  const response = await ice(new Request(endpoint, { headers: { 'Sec-Fetch-Site': 'same-origin' } }));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.deepEqual(await response.json(), { iceServers: [{ urls, username: 'temporary-user', credential: 'temporary-password' }], expiresIn: 7200 });
  const [url, options] = upstream.mock.calls[0].arguments;
  assert.equal(url, 'https://rtc.live.cloudflare.com/v1/turn/keys/test-key-id/credentials/generate-ice-servers');
  assert.equal(options.method, 'POST');
  assert.equal(options.headers.Authorization, 'Bearer private-test-secret');
  assert.deepEqual(JSON.parse(options.body), { ttl: 7200 });
});

test('ICE endpoint hides provider errors and rejects unusable relay responses', async (t) => {
  turnEnvironment(t, { TURN_KEY_ID: 'test-key-id', TURN_API_KEY: 'private-test-secret' });
  const upstream = t.mock.method(globalThis, 'fetch', async () => Response.json({ error: 'private-test-secret' }, { status: 401 }));
  const request = new Request(endpoint);
  const refused = await ice(request);
  assert.equal(refused.status, 502);
  assert.deepEqual(await refused.json(), { error: 'TURN credentials unavailable' });
  upstream.mock.mockImplementation(async () => Response.json({ iceServers: [null, { urls: ['stun:stun.cloudflare.com:3478'] }] }));
  assert.equal((await ice(request)).status, 502);
});
