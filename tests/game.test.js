import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { once } from 'node:events';
import { after, before, test } from 'node:test';
import { chromium, devices, webkit } from 'playwright';
import { preview } from 'vite';

let server, browser, safari, baseUrl;

before(async () => {
  await mkdir('verification', { recursive: true });
  server = await preview({ preview: { host: '127.0.0.1', port: 0, strictPort: true } });
  if (!server.httpServer.listening) await once(server.httpServer, 'listening');
  baseUrl = 'http://127.0.0.1:' + server.httpServer.address().port;
  browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL,
    args: ['--enable-unsafe-swiftshader'],
  });
});

after(async () => {
  await safari?.close();
  await browser?.close();
  await server?.close();
});

async function openGame(t, { engine = browser, profile = {}, webgl = true, storageState,
  signal = { peers: new Map(), nextId: 0 }, path = '/', differentBuild = false, publicOrigin = '' } = {}) {
  const context = await engine.newContext({ baseURL: publicOrigin || baseUrl, viewport: { width: 960, height: 540 }, storageState, ...profile });
  context.setDefaultTimeout(15_000);
  const errors = [];
  t.after(async () => {
    await context.close();
    assert.deepEqual(errors, []);
  });
  context.on('page', (page) => {
    page.on('pageerror', (error) => errors.push(error.stack || error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
  });
  if (publicOrigin) {
    await context.route(publicOrigin + '/**', async route => {
      const url = route.request().url().slice(publicOrigin.length);
      await route.fulfill({ response: await route.fetch({ url: baseUrl + url }) });
    });
    await context.route('https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/**', route => route.fulfill({
      contentType: 'application/javascript',
      body: 'window.QRCode = function (node, options) { node.dataset.url = options.text; node.append(document.createElement("canvas")); }; QRCode.CorrectLevel = { M: 0 };',
    }));
    await context.addInitScript(() => {
      Navigator.prototype.share = async data => { window.testShareData = data; };
    });
  }

  // Relay signalling locally. The two controller pages still use PeerJS and real WebRTC data channels.
  const { peers } = signal;
  await context.route('https://0.peerjs.com/**/id?*', (route) =>
    route.fulfill({ contentType: 'text/plain', body: 'test-phone-' + ++signal.nextId }),
  );
  await context.routeWebSocket('wss://0.peerjs.com/**', (socket) => {
    const id = new URL(socket.url()).searchParams.get('id');
    peers.set(id, socket);
    socket.onMessage((text) => {
      const message = JSON.parse(text);
      if (!message.dst) return;
      const destination = peers.get(message.dst);
      if (destination) destination.send(JSON.stringify({ ...message, src: id }));
      else if (message.type === 'OFFER') socket.send(JSON.stringify({ type: 'EXPIRE', src: message.dst }));
    });
    socket.onClose(() => { if (peers.get(id) === socket) peers.delete(id); });
    socket.send(JSON.stringify({ type: 'OPEN' }));
  });
  await context.route('**/.netlify/functions/ice', route => route.fulfill({ json: { error: 'TURN disabled in local test' } }));
  if (differentBuild) {
    await context.route('**/assets/game-*.js', async route => {
      const response = await route.fetch();
      await route.fulfill({ response, body: (await response.text()).replace(/2\.0\.0-online2(?:\+[a-f0-9]+)?/, '0.0.0-test') });
    });
  }
  await context.addInitScript(() => {
    // Host ICE candidates suffice within the test browser. Skip public STUN and TURN.
    const NativePeerConnection = window.RTCPeerConnection;
    if (!NativePeerConnection) return;
    window.testPeerConnections = [];
    window.RTCPeerConnection = class extends NativePeerConnection {
      constructor(config) {
        super({ ...config, iceServers: [] });
        window.testPeerConnections.push(this);
      }
      createDataChannel(...args) {
        this.testDataChannel = super.createDataChannel(...args);
        return this.testDataChannel;
      }
    };
  });

  if (!webgl) {
    await context.addInitScript(() => {
      const getContext = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type, options) {
        return type === 'webgl2' ? null : getContext.call(this, type, options);
      };
    });
  }
  const page = await context.newPage();
  await page.goto(path);
  await page.locator('#loadingScreen').waitFor({ state: 'hidden' });
  await page.locator(webgl ? 'canvas#view[data-engine^="three.js"]' : 'canvas#fallback').waitFor();
  return { context, page };
}

async function startRide(page) {
  await page.locator('#action').click();
  await page.locator('#overlay').waitFor({ state: 'hidden' });
  const skip = page.locator('#skipTutorial');
  if (await skip.isVisible()) await skip.click();
}

async function waitForSpeed(page, selector, minSpeed) {
  await page.waitForFunction(
    ([id, speed]) => parseInt(document.querySelector(id).textContent, 10) >= speed,
    [selector, minSpeed],
  );
}

test('single-player, walking, settings, weather, radio, race and save', { timeout: 90_000 }, async (t) => {
  const { page } = await openGame(t, { storageState: { cookies: [], origins: [{
    origin: baseUrl,
    localStorage: [
      { name: 'palwal-settings-v1', value: JSON.stringify({ obsoleteDisplayMode: true, quality: 'Medium' }) },
      { name: 'palwal-save-v1', value: JSON.stringify({ v: 1, pos: [0, -16, Math.PI], obsoleteDisplayMode: true }) },
    ],
  }] } });
  assert.equal(await page.locator('#qualitySelect').inputValue(), 'Medium');
  const migratedStorage = await page.evaluate(() => [
    JSON.parse(localStorage.getItem('palwal-settings-v1')),
    JSON.parse(localStorage.getItem('palwal-save-v1')),
  ]);
  for (const record of migratedStorage) assert.equal('obsoleteDisplayMode' in record, false);
  assert.deepEqual(migratedStorage[1].pos, [0, -16, Math.PI]);
  const sounds = await page.request.get('/sounds/README.txt');
  assert.equal(sounds.ok(), true);
  assert.match(sounds.headers()['content-type'], /^text\/plain/);
  await page.locator('#qualitySelect').selectOption('Medium');
  await startRide(page);
  await page.keyboard.press('e');
  await page.waitForFunction(() => !document.querySelector('#walkStick').hidden);
  await page.keyboard.press('e');
  await page.waitForFunction(() => document.querySelector('#walkStick').hidden);
  await page.locator('#weatherBtn').click();
  assert.match(await page.locator('#weatherBtn').textContent(), /Rain/);
  await page.locator('#festivalBtn').click();
  await page.locator('#day').click();
  await page.locator('#viewMode').click();
  await page.locator('#hudSettings').click();
  await page.locator('#settingsScreen').waitFor();
  await page.locator('#closeSettings').click();
  await page.locator('#radioBtn').click();
  await page.locator('#radioPanel').waitFor();
  await page.locator('#radioPower').click();
  await page.locator('#radioPower').click();
  await page.locator('#radioClose').click();
  await page.keyboard.down('w');
  await waitForSpeed(page, '#speed', 8);
  await page.keyboard.up('w');
  await page.keyboard.press('Space');
  await page.screenshot({ path: 'verification/single-player.png' });
  assert.equal(await page.evaluate(() => window.__phaseDTest.startActivity('wheelieChallenge')), true);
  await page.locator('#activityHud').waitFor();
  await page.evaluate(() => window.__phaseDTest.cancelActivity(false));
  await page.locator('#raceModeBtn').click();
  await page.locator('#raceCount1').waitFor({ state: 'visible' });
  await page.locator('#raceModeBtn').click();
  await page.reload();
  await page.getByRole('button', { name: 'Continue', exact: true }).waitFor();
});

test('two phone controllers join and the views split', { timeout: 90_000 }, async (t) => {
  const { context, page } = await openGame(t);
  await page.locator('#qualitySelect').selectOption('Low');
  await page.locator('#connectPhone').click();
  const code = (await page.locator('#phoneCode').textContent()).trim();
  assert.match(code, /^[A-Z0-9]{4}$/);
  async function connectPhone(player, entry) {
    const controller = await context.newPage();
    await controller.setViewportSize({ width: 430, height: 840 });
    await controller.goto(baseUrl + entry + code + '&player=' + player);
    await controller.waitForURL('**/controller.html?*');
    await controller.getByRole('button', { name: 'Refuel', exact: true }).waitFor();
    await page.waitForFunction((slot) => document.querySelector('#p' + slot + 'SlotBadge').classList.contains('on'), player);
    return controller;
  }
  const firstPhone = await connectPhone(1, '/controller.html?fuelPhone=1&room=');
  const secondPhone = await connectPhone(2, '/index.html?fuelPhone=1&room=');
  await page.locator('#action').click();
  await startRide(page);
  await page.locator('#p2Hud').waitFor();

  const firstGas = firstPhone.locator('[data-hold="gas"]');
  await firstGas.hover();
  await firstPhone.mouse.down();
  await waitForSpeed(page, '#p1Speed', 8);
  await firstPhone.mouse.up();

  const secondGas = secondPhone.locator('[data-hold="gas"]');
  await secondGas.hover();
  await secondPhone.mouse.down();
  await waitForSpeed(page, '#p2Speed', 14);
  await page.locator('#splitDivider').waitFor({ timeout: 35_000 });
  await page.screenshot({ path: 'verification/two-player.png' });
  await secondPhone.mouse.up();
});

test('Canvas fallback rides without WebGL 2', { timeout: 60_000 }, async (t) => {
  const { page } = await openGame(t, { webgl: false });
  await startRide(page);
  await page.keyboard.down('w');
  await waitForSpeed(page, '#speed', 8);
  await page.keyboard.up('w');
  await page.screenshot({ path: 'verification/canvas-fallback.png' });
});

for (const [name, slug] of [['iPhone 13', 'iphone-13'], ['Pixel 7', 'pixel-7']]) {
  test(name + ' landscape touch play', { timeout: 90_000 }, async (t) => {
    const profile = devices[name + ' landscape'];
    const engine = name === 'iPhone 13' ? (safari ??= await webkit.launch()) : browser;
    const { context, page } = await openGame(t, { engine, profile });
    await page.evaluate(() => {
      window.wakeRequests = 0;
      Object.defineProperty(navigator, 'wakeLock', {
        value: { request: async (type) => {
          if (type === 'screen') window.wakeRequests++;
          return new EventTarget();
        } },
      });
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (Audio) {
        window.AudioContext = class extends Audio {
          constructor(...options) {
            super(...options);
            window.gameAudio = this;
          }
        };
      }
    });
    assert.equal(await page.evaluate(() => matchMedia('(pointer: coarse)').matches), true);
    await page.setViewportSize(devices[name].viewport);
    await page.locator('#rotatePhone').waitFor();
    await page.setViewportSize(profile.viewport);
    await page.locator('#rotatePhone').waitFor({ state: 'hidden' });
    await page.locator('#qualitySelect').selectOption('Phone');
    await page.locator('#action').tap();
    await page.locator('#overlay').waitFor({ state: 'hidden' });
    await page.waitForFunction(() => window.wakeRequests > 0);
    if (await page.evaluate(() => Boolean(window.AudioContext || window.webkitAudioContext))) {
      await page.waitForFunction(() => window.gameAudio?.state === 'running');
    }
    const skip = page.locator('#skipTutorial');
    if (await skip.isVisible()) await skip.tap();

    const canvas = page.locator('#view');
    assert.ok(await canvas.evaluate((el) => el.width / el.clientWidth <= 1.2 + 2 / el.clientWidth));
    assert.equal(await canvas.evaluate((el) => getComputedStyle(el).touchAction), 'none');
    assert.equal(await canvas.evaluate((el) => !el.dispatchEvent(
      new Event('touchmove', {bubbles: true, cancelable: true}),
    )), true);
    if (await page.evaluate(() => CSS.supports('overscroll-behavior', 'none'))) {
      assert.equal(await page.locator('html').evaluate((el) => getComputedStyle(el).getPropertyValue('overscroll-behavior')), 'none');
    }
    await page.locator('#fullscreen').waitFor();
    await page.locator('#weatherBtn').tap();
    assert.match(await page.locator('#weatherBtn').textContent(), /Rain/);
    await page.locator('#hudSettings').tap();
    await page.locator('#setting-leftHanded').check();
    await page.locator('#closeSettings').tap();
    assert.equal(await page.locator('html').evaluate(el => el.classList.contains('touch-left-handed')), true);
    const steer = page.locator('#touchLeft');
    const gas = page.locator('[data-key="KeyW"]');
    assert.ok((await gas.boundingBox()).height >= 56);
    assert.ok((await steer.boundingBox()).x > (await gas.boundingBox()).x);
    if (name === 'Pixel 7') {
      const cdp = await context.newCDPSession(page);
      const drive = await gas.boundingBox();
      const turn = await steer.boundingBox();
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [
        { x: drive.x + drive.width/2, y: drive.y + drive.height/2, id: 1 },
        { x: turn.x + turn.width/2, y: turn.y + turn.height/2, id: 2 },
      ] });
      await waitForSpeed(page, '#speed', 8);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await cdp.detach();
    } else {
      await gas.hover();
      await page.mouse.down();
      await waitForSpeed(page, '#speed', 8);
      await page.mouse.up();
    }
    await page.screenshot({ path: 'verification/' + slug + '-landscape.png' });
    if (name === 'Pixel 7' && await page.evaluate(() => document.fullscreenEnabled)) {
      await page.locator('#fullscreen').tap();
      await page.waitForFunction(() => document.fullscreenElement === document.documentElement);
      await page.locator('#fullscreen').tap();
      await page.waitForFunction(() => !document.fullscreenElement);
    }
  });
}

test('installable shell opens offline', { timeout: 60_000 }, async (t) => {
  const { context, page } = await openGame(t);
  const manifest = await (await page.request.get('/manifest.webmanifest')).json();
  assert.equal(manifest.orientation, 'landscape');
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  await context.setOffline(true);
  try {
    await page.reload();
    await page.locator('#loadingScreen').waitFor({ state: 'hidden' });
    await startRide(page);
  } finally {
    await context.setOffline(false);
  }
});

test('two phones ride independently in an online room', { timeout: 90_000 }, async (t) => {
  const profile = devices['Pixel 7 landscape'];
  const signal = { peers: new Map(), nextId: 0 };
  const { page: host } = await openGame(t, { profile, signal });
  await host.locator('#onlineRoamBtn').tap();
  await host.locator('#onlineName').fill('Host Rider');
  await host.locator('#onlineJoinInput').focus();
  await host.locator('#onlinePanelStatus').getByText(/ready/).waitFor();
  const code = (await host.locator('#onlineCode').textContent()).trim();
  assert.match(code, /^[A-HJ-NP-Z2-9]{6}$/);
  await host.locator('#onlineLocalWarn').waitFor();
  await host.locator('#copyOnlineUrl').waitFor({ state: 'hidden' });

  const { page: rider } = await openGame(t, { profile, signal, path: '/?room=' + code });
  await rider.locator('#onlineName').fill('Guest Rider');
  assert.equal(await rider.locator('#onlineJoinInput').inputValue(), code);
  await rider.locator('#onlineJoinBtn').tap();
  await rider.waitForFunction(() => window.__onlineTest?.state.connected);
  await host.locator('#onlineRideBtn').tap();
  for (const page of [host, rider]) {
    await page.locator('#overlay').waitFor({ state: 'hidden' });
    if (await page.locator('#skipTutorial').isVisible()) await page.locator('#skipTutorial').tap();
  }

  await rider.waitForFunction(() => window.__onlineTest.slots.some(slot =>
    slot.name === 'Host Rider' && slot.actor.root?.visible && slot.vehicle === 'motorcycle',
  ));
  await host.waitForFunction(() => window.__onlineTest.slots.some(slot =>
    slot.name === 'Guest Rider' && slot.actor.root?.visible,
  ));
  await rider.locator('#splitDivider').waitFor({ state: 'hidden' });
  await host.locator('#splitDivider').waitFor({ state: 'hidden' });
  await host.locator('#touchWalk').tap();
  await rider.waitForFunction(() => window.__onlineTest.slots.some(slot =>
    slot.name === 'Host Rider' && slot.vehicle === 'foot',
  ));
  assert.equal(await rider.evaluate(() => window.__onlineTest.validateOnlineMessage({
    type: 'state', x: Infinity, y: 0, z: 0, yaw: 0,
  })), null);
  assert.equal(await rider.evaluate(() => window.__onlineTest.validateOnlineMessage({
    type: 'state', x: 0, y: 0, z: 0, yaw: 10, vehicle: 'constructor',
  }).vehicle), 'motorcycle');
  assert.equal(await rider.evaluate(() => window.__onlineTest.validateOnlineMessage({
    type: 'hello', name: 'X'.repeat(1200),
  })), null);
  await rider.keyboard.press('F6');
  await rider.locator('#networkDebugInfo').getByText(/STUN only/).waitFor();
  await rider.waitForFunction(() => /ICE (connected|completed)/.test(document.querySelector('#networkDebugInfo').textContent));
  await rider.waitForFunction(() => /RTT \d+ ms/.test(document.querySelector('#networkDebugInfo').textContent));
  await rider.locator('#closeNetworkDebug').tap();
  await rider.screenshot({ path: 'verification/online-phone-room.png' });

  await rider.evaluate(() => window.testPeerConnections.at(-1).testDataChannel.close());
  await rider.waitForFunction(() => !window.__onlineTest.state.connected);
  await rider.waitForFunction(() => window.__onlineTest.state.connected &&
    window.__onlineTest.slots.some(slot => slot.actor.root?.visible));
  await host.evaluate(() => window.__onlineTest.leaveOnlineRoom());
  await rider.locator('#onlinePanelStatus').getByText('Host left', { exact: true }).waitFor();
  await rider.locator('#retryOnlineBtn').tap();
  await rider.locator('#onlinePanelStatus').getByText('Room not found', { exact: true }).waitFor();
});

test('online rooms reject a different game build', { timeout: 60_000 }, async (t) => {
  const signal = { peers: new Map(), nextId: 0 };
  const { page: host } = await openGame(t, { signal, webgl: false });
  await host.locator('#onlineRoamBtn').click();
  await host.locator('#onlinePanelStatus').getByText(/ready/).waitFor();
  const code = await host.locator('#onlineCode').textContent();
  const { page: rider } = await openGame(t, { signal, webgl: false, path: '/?room=' + code, differentBuild: true });
  await rider.locator('#onlineJoinBtn').click();
  await rider.locator('#onlinePanelStatus').getByText('Update needed, reload the page').waitFor();
  assert.equal(await rider.evaluate(() => window.__onlineTest.state.connected), false);
  assert.equal(await host.evaluate(() => window.__onlineTest.slots.some(slot => slot.active)), false);
});

test('online room shares the public HTTPS origin and code', { timeout: 60_000 }, async (t) => {
  const publicOrigin = 'https://ride.example';
  const { page } = await openGame(t, { publicOrigin, webgl: false, profile: { ...devices['Pixel 7 landscape'], serviceWorkers: 'block' } });
  await page.locator('#onlineRoamBtn').tap();
  await page.locator('#onlinePanelStatus').getByText(/ready/).waitFor();
  const link = publicOrigin + '/?room=' + await page.locator('#onlineCode').textContent();
  assert.equal(await page.locator('#onlineUrl').textContent(), link);
  await page.locator('#onlineQr canvas').waitFor();
  assert.equal(await page.locator('#onlineQr').getAttribute('data-url'), link);
  await page.locator('#copyOnlineUrl').waitFor();
  await page.locator('#shareOnlineUrl').tap();
  assert.deepEqual(await page.evaluate(() => window.testShareData), { text: 'Join my game: ' + link });
});
