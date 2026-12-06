import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { once } from 'node:events';
import { relative, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { chromium, devices, webkit } from 'playwright';
import { createServer, preview } from 'vite';
import { listGlitchReports, resolveGlitchReport } from '../tools/glitch-report-store.js';

let server, baselineServer, replayServer, browser, safari, baseUrl, baselineUrl, osmFixture, testReportFolder;

before(async () => {
  await mkdir('verification', { recursive: true });
  testReportFolder = await mkdtemp(resolve('verification', 'glitch-report-test-'));
  process.env.PALWAL_GLITCH_REPORT_DIR = testReportFolder;
  server = await preview({ preview: { host: '127.0.0.1', port: 0, strictPort: true }, plugins: [{
    name: 'osm-fixture',
    configurePreviewServer(vite) {
      vite.middlewares.use('/data/colony.json',(req,res,next)=>{
        if (!osmFixture) return next();
        res.setHeader('Content-Type','application/json');
        res.end(JSON.stringify(osmFixture));
      });
    },
  }] });
  if (!server.httpServer.listening) await once(server.httpServer, 'listening');
  baseUrl = 'http://127.0.0.1:' + server.httpServer.address().port;
  if (process.env.PALWAL_LAYOUT_BASELINE) {
    baselineServer = await preview({
      build: { outDir: process.env.PALWAL_LAYOUT_BASELINE },
      preview: { host: '127.0.0.1', port: 0, strictPort: true },
    });
    if (!baselineServer.httpServer.listening) await once(baselineServer.httpServer, 'listening');
    baselineUrl = 'http://127.0.0.1:' + baselineServer.httpServer.address().port;
  }
  browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL,
    args: ['--enable-unsafe-swiftshader'],
  });
});

after(async () => {
  await safari?.close();
  await browser?.close();
  await baselineServer?.close();
  await replayServer?.close();
  await server?.close();
});

async function openGame(t, { engine = browser, profile = {}, webgl = true, storageState,
  signal = { peers: new Map(), nextId: 0 }, path = '/', differentBuild = false, publicOrigin = '', iceResponse,
  origin = baseUrl, freezeScene = false, clock = false } = {}) {
  const context = await engine.newContext({ baseURL: publicOrigin || origin, viewport: { width: 960, height: 540 }, storageState, ...profile });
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
  await context.route('**/.netlify/functions/ice', route => route.fulfill({ json: iceResponse?.() ?? { error: 'TURN disabled in local test' } }));
  if (differentBuild) {
    await context.route('**/assets/game-*.js', async route => {
      const response = await route.fetch();
      await route.fulfill({ response, body: (await response.text()).replace(/\d+\.\d+\.\d+-online3\+[a-f0-9]{12}/, '0.0.0-test') });
    });
  }
  await context.addInitScript(() => {
    // Host ICE candidates suffice within the test browser. Skip public STUN and TURN.
    const NativePeerConnection = window.RTCPeerConnection;
    if (!NativePeerConnection) return;
    window.testPeerConnections = [];
    window.testPeerConfigs = [];
    window.RTCPeerConnection = class extends NativePeerConnection {
      constructor(config) {
        super({ ...config, iceServers: [], iceTransportPolicy: 'all' });
        window.testPeerConnections.push(this);
        window.testPeerConfigs.push(config);
      }
      setConfiguration(config) {
        window.testPeerConfigs.push(config);
        return super.setConfiguration({ ...config, iceServers: [], iceTransportPolicy: 'all' });
      }
      createDataChannel(...args) {
        this.testDataChannel = super.createDataChannel(...args);
        return this.testDataChannel;
      }
    };
  });
  if (freezeScene) {
    await context.addInitScript(() => {
      // Keep the idle scene and its procedural props identical across the two builds.
      let seed = 123456789;
      Math.random = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 2 ** 32;
      };
      performance.now = () => 0;
      const requestFrame = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = callback => requestFrame(() => callback(0));
    });
  }

  if (!webgl) {
    await context.addInitScript(() => {
      const getContext = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type, options) {
        return type === 'webgl2' ? null : getContext.call(this, type, options);
      };
    });
  }
  const page = await context.newPage();
  if (clock) await page.clock.install();
  await page.goto(path, { waitUntil: 'domcontentloaded', timeout: 30_000 });
  await page.locator('#loadingScreen').waitFor({ state: 'hidden' });
  await page.locator(webgl ? 'canvas#view[data-engine^="three.js"]' : 'canvas#fallback').waitFor();
  return { context, page };
}

async function startRide(page, touch = false) {
  const action = touch ? 'tap' : 'click';
  await page.locator('#action')[action]();
  await page.locator('#overlay').waitFor({ state: 'hidden' });
  const skip = page.locator('#skipTutorial');
  if (await page.locator('#tutorialTip').evaluate(tip => !tip.hidden)) await skip[action]();
}

async function waitForSpeed(page, selector, minSpeed) {
  await page.waitForFunction(
    ([id, speed]) => parseInt(document.querySelector(id).textContent, 10) >= speed,
    [selector, minSpeed],
  );
}

async function assertPhoneHudClear(page, selector) {
  for (const hud of await page.locator(selector).all()) {
    assert.equal(await hud.evaluate(element => {
      const box = element.getBoundingClientRect();
      return [...document.querySelectorAll('#hud button')].every(button => {
        if (!button.getClientRects().length) return true;
        const control = button.getBoundingClientRect();
        return control.right <= box.left || box.right <= control.left ||
          control.bottom <= box.top || box.bottom <= control.top;
      });
    }), true);
  }
}

async function inspectRideLayout(page, phone) {
  return page.evaluate(phone => {
    const issues = [];
    const bodyStyle = getComputedStyle(document.body);
    const probe = document.createElement('div');
    for (const edge of ['top', 'right', 'bottom', 'left']) {
      probe.style.setProperty('padding-' + edge, 'var(--safe-' + edge + ')');
    }
    probe.hidden = true;
    document.body.append(probe);
    const inset = getComputedStyle(probe);
    const margin = edge => parseFloat(inset.getPropertyValue('padding-' + edge)) + (phone ? 8 : 0);
    const safe = { top: margin('top'), right: innerWidth - margin('right'),
      bottom: innerHeight - margin('bottom'), left: margin('left') };
    probe.remove();
    const badge = phone ? {
      left: innerWidth - parseFloat(bodyStyle.getPropertyValue('--phone-badge-width')),
      top: innerHeight - parseFloat(bodyStyle.getPropertyValue('--phone-badge-height')),
      right: innerWidth, bottom: innerHeight,
    } : null;
    if (phone && (badge.left !== innerWidth - 170 || badge.top !== innerHeight - 56)) {
      issues.push('Missing the 170 × 56 badge reservation');
    }
    const overlap = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    const inside = (box, area) =>
      box.left >= area.left && box.top >= area.top && box.right <= area.right && box.bottom <= area.bottom;
    const label = el => el.id ? '#' + el.id : el.dataset.key || '.' + el.classList[0];
    const bounds = el => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return `(${x.toFixed(1)}, ${y.toFixed(1)}, ${width.toFixed(1)} × ${height.toFixed(1)})`;
    };
    const visible = el => el?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
      el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0;
    if (phone) {
      const speed = document.querySelector('#hud .speed');
      if (!visible(speed)) issues.push('Speed box is hidden');
      else {
        const box = speed.getBoundingClientRect();
        if (box.top < innerHeight * .75) issues.push('Speed box is above the bottom quarter');
        if (Math.abs(box.bottom - safe.bottom) > 1) issues.push('Speed box is above or below the bottom safe padding');
        if (Math.abs(box.left + box.width / 2 - innerWidth / 2) > innerWidth * .1) {
          issues.push('Speed box is more than 10% off centre');
        }
      }
    }
    const selectors = [
      '#hud button', '#hud summary', '.brand', '.phone-status', '.stunts', '.mapbox',
      '.speed', '.controls', '.route', '.race-hud', '.waypoint', '.fuel-service',
      '.activity-hud', '#hudToast', '#replayControls',
    ];
    const elements = [...document.querySelectorAll(selectors.join(','))].filter(visible);
    for (const [index, element] of elements.entries()) {
      const box = element.getBoundingClientRect();
      const name = label(element) + ' ' + bounds(element);
      if (!inside(box, safe)) issues.push(name + ' crosses the safe area');
      if (badge && overlap(box, badge)) issues.push(name + ' crosses the badge area');
      for (const other of elements.slice(index + 1)) {
        // Box contents, such as the minimap toggle, are part of their own HUD box.
        if (element.contains(other) || other.contains(element)) continue;
        if (overlap(box, other.getBoundingClientRect())) {
          issues.push(name + ' overlaps ' + label(other) + ' ' + bounds(other));
        }
      }
    }
    for (const key of ['KeyW', 'KeyS', 'KeyN', 'KeyA', 'KeyD']) {
      const control = document.querySelector('.touch [data-key="' + key + '"]');
      if (!phone) {
        if (visible(control)) issues.push(key + ' touch button is visible on desktop');
        continue;
      }
      if (!visible(control)) {
        issues.push(key + ' touch button is hidden');
        continue;
      }
      const box = control.getBoundingClientRect();
      for (const [x, y] of [[.5, .5], [.03, .5], [.97, .5], [.5, .03], [.5, .97],
        [.2, .2], [.8, .2], [.2, .8], [.8, .8]]) {
        const target = document.elementFromPoint(box.left + x * box.width, box.top + y * box.height);
        if (!control.contains(target)) {
          issues.push(key + ' touch button is clipped or obscured at ' + x + ', ' + y);
        }
      }
    }
    return issues;
  }, phone);
}

async function compareDesktopScreenshots(page, before, after) {
  return page.evaluate(async ([before, after]) => {
    const pixels = async data => {
      const image = new Image();
      image.src = 'data:image/png;base64,' + data;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext('2d');
      context.drawImage(image, 0, 0);
      return context.getImageData(0, 0, image.width, image.height);
    };
    const [a, b] = await Promise.all([pixels(before), pixels(after)]);
    if (a.width !== b.width || a.height !== b.height) throw new Error('Screenshot dimensions differ');
    const threshold = 2;
    let aboveThreshold = 0;
    let maxDelta = 0;
    for (let i = 0; i < a.data.length; i += 4) {
      const delta = Math.max(Math.abs(a.data[i] - b.data[i]), Math.abs(a.data[i + 1] - b.data[i + 1]),
        Math.abs(a.data[i + 2] - b.data[i + 2]));
      if (delta > threshold) aboveThreshold++;
      maxDelta = Math.max(maxDelta, delta);
    }
    return { aboveThreshold, maxDelta, threshold };
  }, [before.toString('base64'), after.toString('base64')]);
}

const layoutViewports = [
  [667, 375, true], [740, 360, true], [800, 360, true], [844, 390, true], [932, 430, true], [1012, 456, true],
  [1280, 720, false], [1024, 768, false],
];

for (const [width, height, phone] of layoutViewports) {
  const size = width + 'x' + height;
  const layout = phone ? 'phone' : 'desktop';
  test('ride layout ' + layout + ' ' + size, { timeout: 90_000 }, async t => {
    const profile = { viewport: { width, height }, isMobile: phone, hasTouch: phone, deviceScaleFactor: 1 };
    const { page } = await openGame(t, { profile, freezeScene: !phone });
    assert.equal(await page.evaluate(() => matchMedia('(pointer: coarse)').matches), phone);
    await startRide(page, phone);
    await page.locator('body.layout-' + layout).waitFor();
    if (phone) {
      await page.evaluate(() => {
        // Exercise the same CSS inputs as a landscape notch and home indicator.
        const root = document.documentElement.style;
        root.setProperty('--safe-left', '32px');
        root.setProperty('--safe-right', '24px');
        root.setProperty('--safe-bottom', '10px');
      });
    }
    const after = await page.screenshot({ path: `verification/layout-${layout}-${size}.png`, scale: 'css' });
    if (!phone && baselineUrl) {
      const { page: baselinePage } = await openGame(t, { profile, origin: baselineUrl, freezeScene: true });
      await startRide(baselinePage);
      const before = await baselinePage.screenshot({ path: `verification/layout-desktop-before-${size}.png`, scale: 'css' });
      const diff = await compareDesktopScreenshots(page, before, after);
      t.diagnostic(size + ' desktop pixel comparison ' + JSON.stringify(diff));
      assert.equal(diff.maxDelta, 0);
      for (const issue of await inspectRideLayout(baselinePage, false)) {
        t.diagnostic('Pre-change layout: ' + issue);
      }
    }
    assert.deepEqual(await inspectRideLayout(page, phone), []);
    if (phone) {
      await page.evaluate(() => {
        const root = document.documentElement;
        root.classList.add('touch-left-handed');
      });
      await page.screenshot({ path: `verification/layout-phone-${size}-left-handed.png`, scale: 'css' });
      assert.deepEqual(await inspectRideLayout(page, phone), []);
      if (width === 667) {
        const speed = page.locator('#hud .speed');
        const normal = await speed.boundingBox();
        await page.evaluate(() => {
          const root = document.documentElement.style;
          root.setProperty('--safe-left', '116px');
          root.setProperty('--safe-right', '116px');
        });
        await page.screenshot({ path: 'verification/layout-phone-667x375-narrow-gap.png', scale: 'css' });
        const compact = await speed.boundingBox();
        assert.ok(compact.width < normal.width && compact.height < normal.height);
        assert.deepEqual(await inspectRideLayout(page, phone), []);
      }
    }
  });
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

function rideSaveAt(pos, coins = 26) {
  return { origins: [{ origin: baseUrl, localStorage: [{ name: 'palwal-save-v1', value: JSON.stringify({
    v: 1, pos, fuel: 53, coins,
  }) }] }], cookies: [] };
}

async function stopInsideWorkshopBay(page) {
  const toast = page.locator('#fuelService1');
  await toast.waitFor({ state: 'hidden' });
  await page.keyboard.down('w');
  await page.waitForFunction(() => {
    const panel = document.querySelector('#fuelService1');
    return !panel.hidden && panel.querySelector('span').textContent.includes('Stop to refuel');
  });
  assert.equal(await page.getByRole('button', { name: 'Refuel', exact: true }).isVisible(), false);
  await page.keyboard.up('w');
  await page.keyboard.down('s');
  await page.waitForFunction(() => document.querySelector('#fuelService1 span').textContent.includes('Hold'));
  await page.keyboard.up('s');
  return toast;
}

test('landscape phone context action refuels while held and boards vehicles', { timeout: 60_000 }, async (t) => {
  const profile = { viewport: { width: 667, height: 375 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 };
  const { page, context } = await openGame(t, { profile, storageState: rideSaveAt([437, 421, Math.PI]) });
  await startRide(page, true);
  const action = page.locator('#phoneContextAction');
  const toast = await stopInsideWorkshopBay(page);
  await toast.filter({ hasText: 'Hold the Refuel button' }).waitFor();
  const before = await toast.innerText();
  assert.match(before, /Workshop Petrol.*\d+%.*10% \/ coin.*26 coins/);
  const fuel = Number(before.match(/(\d+)%/)[1]);
  assert.equal(await action.innerText(), '⛽\nRefuel');
  const box = await action.boundingBox();
  assert.ok(box.width >= 64 && box.height >= 64);
  assert.deepEqual(await inspectRideLayout(page, true), []);
  await page.screenshot({ path: 'verification/phone-refuel.png', scale: 'css' });

  const cdp = await context.newCDPSession(page);
  const points = [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }];
  const progress = action.locator('progress');
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: points });
  await progress.waitFor();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
  await progress.waitFor({ state: 'hidden' });

  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: points });
  await page.waitForFunction(() => document.querySelector('#fuelService1 span').textContent.includes('25 coins available'));
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await progress.waitFor({ state: 'hidden' });
  const refueled = await toast.innerText();
  assert.match(refueled, new RegExp(`${fuel + 10}%.*25 coins`));
  await page.waitForTimeout(550);
  assert.equal(await toast.innerText(), refueled);

  await page.keyboard.down('w');
  await toast.waitFor({ state: 'hidden' });
  await page.keyboard.up('w');
  await action.filter({ hasText: 'Exit' }).tap();
  await page.locator('#walkStick').waitFor();
  await action.filter({ hasText: 'Enter' }).tap();
  await page.locator('#walkStick').waitFor({ state: 'hidden' });
});

test('phone refuelling stops when the last coin is spent', { timeout: 60_000 }, async (t) => {
  const profile = { viewport: { width: 667, height: 375 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 };
  const { page, context } = await openGame(t, { profile, storageState: rideSaveAt([437, 425, Math.PI], 1) });
  await startRide(page, true);
  const refuel = page.getByRole('button', { name: 'Refuel', exact: true });
  await refuel.getByText('Not enough coins').waitFor();
  const box = await refuel.boundingBox();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [
    { x: box.x + box.width / 2, y: box.y + box.height / 2 },
  ] });
  const exit = page.getByRole('button', { name: 'Exit', exact: true });
  await exit.getByText('Not enough coins').waitFor();
  const toast = page.locator('#fuelService1 span');
  await page.waitForTimeout(550);
  assert.match(await toast.innerText(), /63%.*Not enough coins/);
  assert.equal(await refuel.isVisible(), false);
  assert.equal(await exit.locator('progress').isVisible(), false);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('palwal-save-v1')).coins), 0);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.screenshot({ path: 'verification/phone-refuel-shortfall.png', scale: 'css' });
  await exit.tap();
  await page.locator('#walkStick').waitFor();
});

test('phone and desktop open the shop, and desktop refuels inside the existing bay', { timeout: 60_000 }, async (t) => {
  const profile = { viewport: { width: 740, height: 360 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 };
  const { page: phone } = await openGame(t, { profile, storageState: rideSaveAt([10.5, 88, Math.PI]) });
  await startRide(phone, true);
  await phone.getByRole('button', { name: 'Shop', exact: true }).tap();
  await phone.locator('#stationShopPanel').waitFor();
  assert.match(await phone.locator('#title').innerText(), /Verma Paint & Repair/);

  const { page: desktopShop } = await openGame(t, { storageState: rideSaveAt([10.5, 88, Math.PI]) });
  await startRide(desktopShop);
  await desktopShop.locator('#contextPromptBtn').filter({ hasText: 'Press G' }).waitFor();
  await desktopShop.keyboard.press('g');
  await desktopShop.locator('#stationShopPanel').waitFor();

  const { page: desktop } = await openGame(t, { storageState: rideSaveAt([437, 421, Math.PI]) });
  await startRide(desktop);
  const toast = await stopInsideWorkshopBay(desktop);
  await toast.filter({ hasText: 'Hold E' }).waitFor();
  assert.equal(await desktop.locator('#phoneContextAction').isVisible(), false);
  await desktop.keyboard.down('e');
  await desktop.waitForFunction(() => document.querySelector('#fuelService1 span').textContent.includes('25 coins available'));
  await desktop.keyboard.up('e');
});

async function simulateDoubleFlip(page) {
  const total = await page.evaluate(async () => {
    const { p1 } = await import('/src/simulation.js');
    const { stunt } = p1;
    Object.assign(stunt, { air: true, height: 0, vy: -1, pitch: 0, roll: 0, pending: 200 });
    stunt.tricks.set('FRONT FLIP', 2);
    return stunt.total + stunt.pending;
  });
  await page.waitForFunction(points => parseInt(document.querySelector('#score').textContent, 10) >= points, total);
}

async function gameSourceOrigin() {
  if (!replayServer) {
    replayServer = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' });
    await replayServer.listen();
  }
  return 'http://127.0.0.1:' + replayServer.httpServer.address().port;
}

for (const [width, height, phone] of [[667, 375, true], [844, 390, true], [1280, 720, false]]) {
  test(`stunt replay prompt at ${width}x${height}`, { timeout: 90_000 }, async (t) => {
    const origin = await gameSourceOrigin();
    const profile = { viewport: { width, height }, isMobile: phone, hasTouch: phone, deviceScaleFactor: 1, serviceWorkers: 'block' };
    const { page } = await openGame(t, { origin, profile, clock: true });
    await startRide(page, phone);
    const offer = page.locator('#replayOffer');
    const watch = offer.getByRole('button', { name: phone ? 'Watch replay' : 'Press Y to watch replay' });
    const controls = page.locator('#replayControls');
    await simulateDoubleFlip(page);
    await watch.waitFor();
    const shownAt = await page.evaluate(() => performance.now());

    const placement = await offer.evaluate(chip => {
      const box = chip.getBoundingClientRect();
      const overlaps = [...document.querySelectorAll('#hud button, #hud summary, #hud .speed, #hud .mapbox')]
        .filter(el => !chip.contains(el) && el.getClientRects().length)
        .filter(el => {
          const control = el.getBoundingClientRect();
          return box.left < control.right && control.left < box.right && box.top < control.bottom && control.top < box.bottom;
        })
        .map(el => el.id || el.className || el.textContent);
      return { overlaps, top: box.top, bottom: box.bottom, centre: (box.left + box.right) / 2 };
    });
    assert.deepEqual(placement.overlaps, []);
    assert.ok(placement.top >= 8 && placement.bottom < height / 4, JSON.stringify(placement));
    assert.ok(Math.abs(placement.centre - width / 2) <= 1, JSON.stringify(placement));
    await page.screenshot({ path: `verification/replay-prompt-${width}x${height}.png`, scale: 'css' });

    await page.clock.fastForward(3700);
    assert.equal(await offer.isVisible(), true);
    await page.clock.fastForward(1450);
    assert.equal(await offer.isVisible(), false);
    await page.keyboard.press('y');
    assert.equal(await controls.isVisible(), false);
    await simulateDoubleFlip(page);
    assert.equal(await offer.isVisible(), false);
    await page.clock.fastForward(19_000 - (await page.evaluate(() => performance.now()) - shownAt));
    await simulateDoubleFlip(page);
    assert.equal(await offer.isVisible(), false);
    await page.clock.fastForward(1300);
    assert.equal(await offer.isVisible(), false);
    await simulateDoubleFlip(page);
    await watch.waitFor();

    if (width === 667) {
      await page.locator('#phoneMenu').tap();
      assert.equal(await offer.isVisible(), false);
      await page.locator('#phoneMenu').tap();
      await page.clock.fastForward(20_000);
      await simulateDoubleFlip(page);
      await offer.getByRole('button', { name: 'Dismiss replay prompt' }).tap();
      assert.equal(await offer.isVisible(), false);
      await page.clock.fastForward(20_000);
      await simulateDoubleFlip(page);
      await offer.waitFor();
      await page.keyboard.press('Backspace');
      assert.equal(await offer.isVisible(), false);
      await page.locator('#phoneMenu').tap();
      await page.locator('#hudSettings').tap();
      const setting = page.getByRole('checkbox', { name: 'Replay prompts' });
      assert.equal(await setting.isChecked(), true);
      await setting.uncheck();
      assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('palwal-settings-v1')).replayPrompts), false);
      await page.locator('#closeSettings').tap();
      await page.clock.fastForward(20_000);
      await page.evaluate(async () => (await import('/src/replay.js')).requestReplay());
      await page.clock.fastForward(500);
      assert.equal(await offer.isVisible(), false);
    } else {
      if (phone) await watch.tap();
      else await page.keyboard.press('y');
      await controls.getByRole('button', { name: 'Skip', exact: true }).waitFor();
      if (phone) await controls.getByRole('button', { name: 'Skip', exact: true }).tap();
      else await page.evaluate(async () => (await import('/src/replay.js')).renderReplay(60));
      assert.equal(await controls.isVisible(), false);
      assert.equal(await offer.isVisible(), false);
      assert.equal(await page.locator('body').evaluate(body => body.classList.contains('is-replaying')), false);
      await page.keyboard.press('y');
      assert.equal(await controls.isVisible(), false);
      await page.clock.fastForward(20_000);
      await simulateDoubleFlip(page);
      await offer.waitFor();
      if (phone) {
        await page.getByRole('button', { name: 'Exit', exact: true }).tap();
        await page.locator('#walkStick').waitFor();
        assert.equal(await offer.isVisible(), false);
        await page.getByRole('button', { name: 'Enter', exact: true }).tap();
        await page.locator('#walkStick').waitFor({ state: 'hidden' });
      } else {
        await page.locator('#raceModeBtn').click();
        await page.locator('#raceCount1').waitFor();
      }
      assert.equal(await offer.isVisible(), false);
    }
  });
}

async function assertNotificationBounds(page) {
  assert.deepEqual(await page.evaluate(() => {
    const visible = element => element.checkVisibility({ visibilityProperty: true, opacityProperty: true });
    const notices = [...document.querySelectorAll('.notification-managed')].filter(visible);
    const controls = [...document.querySelectorAll('#hud button, #hud summary, #hud .speed, #hud .race-hud, #hud .mapbox, #hud .stunts')].filter(visible);
    const issues = [];
    if (notices.length > 2) issues.push(`${notices.length} visible notifications`);
    const centre = { left: innerWidth * .3, right: innerWidth * .7, top: innerHeight * .275, bottom: innerHeight * .725 };
    const badge = { left: innerWidth - 170, right: innerWidth, top: innerHeight - 56, bottom: innerHeight };
    const overlap = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    for (const [index, notice] of notices.entries()) {
      const box = notice.getBoundingClientRect();
      const name = notice.textContent.trim();
      if (overlap(box, centre) || overlap(box, badge)) issues.push(`${name} crosses a keep-out zone`);
      for (const obstacle of [...controls, ...notices.slice(index + 1)]) {
        if (!notice.contains(obstacle) && overlap(box, obstacle.getBoundingClientRect())) {
          issues.push(`${name} covers ${obstacle.id || obstacle.textContent.trim() || obstacle.className}`);
        }
      }
    }
    return issues;
  }), []);
}

for (const [width, height, phone] of [[667, 375, true], [844, 390, true], [932, 430, true], [1280, 720, false]]) {
  test(`corner notifications at ${width}x${height}`, { timeout: 90_000 }, async (t) => {
    const origin = await gameSourceOrigin();
    const profile = { viewport: { width, height }, isMobile: phone, hasTouch: phone, deviceScaleFactor: 1, serviceWorkers: 'block' };
    const { page } = await openGame(t, { origin, profile, clock: true });
    await page.evaluate(async () => { (await import('/src/config.js')).settings.autoQuality = false; });
    await startRide(page, phone);
    const toast = text => page.locator('[data-notification="toast"]').filter({ hasText: text });
    const school = page.locator('[data-notification="school"]');
    const advance = ms => page.clock.fastForward(ms);
    async function check(text, kind, suffix) {
      const message = toast(text);
      await message.waitFor();
      assert.equal(await message.getAttribute('data-kind'), kind);
      await assertNotificationBounds(page);
      if (suffix) await page.screenshot({ path: `verification/notifications-${width}x${height}-${suffix}.png`, scale: 'css' });
      return message;
    }

    await page.evaluate(async () => {
      const { settings } = await import('/src/config.js');
      const perf = await import('/src/perf.js');
      settings.autoQuality = true;
      for (let i = 0; i < 16; i++) perf.monitorFps(.2);
      settings.autoQuality = false;
    });
    await check('Quality adjusted', 'info', 'quality');
    await page.keyboard.press('F3');
    assert.match(await page.locator('#perfStats').innerText(), /Quality adjusted.*tier/);
    await page.keyboard.press('F3');
    await advance(2100);
    await toast('Quality adjusted').waitFor({ state: 'hidden' });
    await page.evaluate(async () => {
      const { settings } = await import('/src/config.js');
      const { monitorFps } = await import('/src/perf.js');
      settings.autoQuality = true;
      for (let i = 0; i < 16; i++) monitorFps(.2);
      settings.autoQuality = false;
    });
    assert.equal(await toast('Quality adjusted').isVisible(), false);

    await page.evaluate(async () => {
      const { gameState } = await import('/src/state.js');
      const { updateLivingWorld } = await import('/src/world.js');
      gameState.posX = 0; gameState.posZ = 400; gameState.velocity = 0;
      updateLivingWorld(0);
    });
    await school.waitFor();
    assert.match(await school.innerText(), /SCHOOL.*30 km\/h/);
    await check('School zone - please slow down', 'warning', 'school');
    await page.evaluate(async () => {
      const { gameState } = await import('/src/state.js');
      const { updateLivingWorld } = await import('/src/world.js');
      gameState.velocity = 10; updateLivingWorld(0);
      if (document.querySelector('[data-notification="school"]').dataset.kind !== 'warning') throw new Error('School did not turn amber');
      gameState.velocity = 14; updateLivingWorld(0);
      if (document.querySelector('[data-notification="school"]').dataset.kind !== 'danger') throw new Error('School did not turn red');
      gameState.posZ = 20; gameState.velocity = 0; updateLivingWorld(0);
    });
    await advance(3700);
    await school.waitFor({ state: 'hidden' });
    await toast('School zone - please slow down').waitFor({ state: 'hidden' });
    await page.evaluate(async () => {
      const { gameState } = await import('/src/state.js');
      const { updateLivingWorld } = await import('/src/world.js');
      gameState.posZ = 400; updateLivingWorld(0);
    });
    await school.waitFor();
    assert.equal(await toast('School zone - please slow down').isVisible(), false);
    await page.evaluate(async () => {
      const { gameState } = await import('/src/state.js');
      gameState.posZ = 20;
      (await import('/src/world.js')).updateLivingWorld(0);
    });
    await school.waitFor({ state: 'hidden' });

    await page.evaluate(async () => {
      const { p1 } = await import('/src/simulation.js');
      p1.activeVehicle.fuel = 12;
      (await import('/src/world.js')).updateEconomy(0);
    });
    await check('Low fuel', 'warning');
    await advance(3600);
    await page.evaluate(async () => {
      const { p1 } = await import('/src/simulation.js');
      p1.activeVehicle.fuel = 0;
      (await import('/src/world.js')).updateEconomy(0);
    });
    await check('Out of fuel', 'danger', 'fuel');
    await advance(21_000);
    await toast('Out of fuel').waitFor({ state: 'hidden' });

    await page.evaluate(async () => {
      const { gameState } = await import('/src/state.js');
      const { p1 } = await import('/src/simulation.js');
      const { coins, updateExtras } = await import('/src/world.js');
      const { updateHud } = await import('/src/ui.js');
      p1.activeVehicle.fuel = 70;
      const coin = coins.find(coin => coin.visible);
      gameState.walking = true; gameState.walkX = coin.x; gameState.walkZ = coin.z;
      updateExtras(0);
      gameState.walking = false;
      gameState.notice = 0;
      updateHud(false);
      gameState.notice = 1;
      updateHud(false);
    });
    await check('+1 coin', 'success');
    await check('Careful!', 'warning', 'pickup');
    if (phone && width === 844) {
      const wasLeft = (await toast('Careful!').boundingBox()).x;
      await page.evaluate(async () => {
        (await import('/src/config.js')).settings.leftHanded = true;
        (await import('/src/touch.js')).syncTouchSettings();
      });
      await page.waitForFunction(left => document.querySelector('[data-notification="toast"][data-kind="warning"]').getBoundingClientRect().x > left + 100, wasLeft);
      await assertNotificationBounds(page);
    }
    if (!phone) {
      await page.locator('#hudSettings').click();
      const setting = page.locator('#setting-notifications');
      assert.equal(await setting.inputValue(), 'all');
      await setting.selectOption('important');
      await page.locator('#closeSettings').click();
      await page.evaluate(async () => {
        const { notify } = await import('/src/notifications.js');
        notify('testInfo', 'Filtered info');
        notify('testDanger', 'Kept danger', 'danger');
      });
      await check('Kept danger', 'danger');
      assert.equal(await toast('Filtered info').isVisible(), false);
      await page.locator('#hudSettings').click();
      await setting.selectOption('off');
      assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('palwal-settings-v1')).notifications), 'off');
      await page.locator('#closeSettings').click();
      assert.equal(await toast('Kept danger').isVisible(), false);
    }
  });
}

const districtSoakMs=Number(process.env.PALWAL_DISTRICT_SOAK_MS)||0;
test('local OSM import and procedural fallback still load', { timeout: 60_000 }, async t => {
  const profile={serviceWorkers:'block'};
  t.after(()=>{osmFixture=null;});
  osmFixture={meta:{radiusM:100},roads:[{kind:'residential',points:[[0,-60],[0,60]]}],buildings:[{x:14,z:15,width:8,depth:7,height:6}]};
  const { page: osm }=await openGame(t,{path:'/?map=osm',profile});
  assert.match(await osm.locator('.location').innerText(),/OPENSTREETMAP COLONY/);
  await startRide(osm);
  osmFixture={roads:[]};
  const { page: fallback }=await openGame(t,{path:'/?map=osm',profile});
  assert.match(await fallback.locator('.location').innerText(),/PALWAL COLONY/);
  await startRide(fallback);
});

test('railway shuttle crosses both ways and redundant road stubs are removed', { timeout: 60_000 }, async t => {
  const { page } = await openGame(t, { origin: await gameSourceOrigin(), profile: { serviceWorkers: 'block' } });
  await page.locator('#qualitySelect').selectOption('Medium');
  await startRide(page);
  const result = await page.evaluate(async () => {
    const { DISTRICTS, RAILWAY } = await import('/src/config.js');
    const { legal, legalWalk, resolveBikeObstacles } = await import('/src/collision.js');
    const railway = await import('/src/railway.js');
    const { actors, follow, networkRoads, updateExtras } = await import('/src/world.js');
    const { cameraState, p1 } = await import('/src/simulation.js');
    const { gameState } = await import('/src/state.js');
    const { dwellSeconds, travelSeconds } = RAILWAY.shuttle;
    const leg = dwellSeconds + travelSeconds;
    const train = actors.filter(actor => actor.kind === 'railway-loco' || actor.kind === 'railway-boxcar');
    const arms = actors.filter(actor => actor.kind === 'railway-gate');
    const sample = time => {
      gameState.laneTime = time;
      updateExtras(0);
      return train.map(car => car.x);
    };
    const east = sample(0);
    const crossingX = RAILWAY.crossingX;
    const gatesRaised = () => arms.length === 4 && arms.every(arm => Math.abs(arm.roll) > 1);
    const gatesLowered = () => arms.length === 4 && arms.every(arm => Math.abs(arm.roll) < .001);
    const roadOpen = () => !railway.railwayCrossingClosed && gatesRaised() && arms.every(arm => legal(crossingX, arm.z, 0));
    const openAtYard = roadOpen();
    const eastDwell = sample(dwellSeconds / 2);
    const west = sample(leg);
    const westDwell = sample(leg + dwellSeconds / 2);
    const repeats = sample(leg * 2);
    let crossingTime = 0;
    for (let t = dwellSeconds; t < leg; t += .05) {
      if (Math.abs(sample(t)[0] - RAILWAY.crossingX) < 1) {
        crossingTime = t;
        break;
      }
    }
    const returning = sample(2 * leg + dwellSeconds - crossingTime);
    const eastFacing = Math.sin(train[0].yaw) > .95;
    const eastboundClosed = railway.railwayCrossingClosed && gatesLowered();
    const closesEarly = sample(crossingTime - 1.2)[0] - RAILWAY.shuttle.cars[0].length / 2 > crossingX + RAILWAY.crossingHalfWidth && railway.railwayCrossingClosed;
    sample(crossingTime + 1);
    const holdsForFreight = Math.abs(train[1].x - crossingX) < RAILWAY.crossingHalfWidth && railway.railwayCrossingClosed;
    sample(crossingTime + 5);
    const reopensAfterTrain = roadOpen();
    sample(crossingTime);
    const westFacing = Math.sin(train[0].yaw) < -.95;
    const westboundClosed = railway.railwayCrossingClosed && gatesLowered();
    const blocksEntry = arms.every(arm => {
      const side = Math.sign(arm.z - RAILWAY.crossingZ);
      const heading = side < 0 ? Math.PI : 0;
      const bike = { ...p1, x: crossingX, z: arm.z, velocity: 1, heading, stunt: { ...p1.stunt } };
      const fromZ = arm.z + side;
      return resolveBikeObstacles(bike, heading, heading, 0, .016, crossingX, fromZ).hitCount > 0
        && !legalWalk(crossingX, arm.z, fromZ) && legalWalk(crossingX, arm.z, arm.z - side);
    });
    p1.x = RAILWAY.crossingX;
    p1.z = RAILWAY.crossingZ - 16;
    p1.heading = Math.PI;
    follow(1);
    gameState.mode = 'photo';
    Object.assign(cameraState, { x: p1.x + 9, y: 6, z: p1.z - 6, tx: p1.x, ty: 1.3, tz: RAILWAY.crossingZ, roll: 0 });
    gameState.renderWorld();
    return {
      waitsAndRepeats: train.length === 2 && east.every((x, i) => x === eastDwell[i] && x === repeats[i] && west[i] === westDwell[i]),
      crosses: crossingTime > 0 && east.every((x, i) => x > RAILWAY.crossingX && west[i] < RAILWAY.crossingX),
      returnsAcross: Math.abs(returning[0] - RAILWAY.crossingX) < 1,
      facesTravel: westFacing && eastFacing,
      gateCycle: openAtYard && closesEarly && westboundClosed && eastboundClosed && holdsForFreight && reopensAfterTrain,
      blocksEntry,
      wheelsOnRail: train.every(car => car.parts.filter(part => part.shape === 'wheel').length === 8 &&
        car.parts.filter(part => part.shape === 'wheel').every(part => Math.abs(part.y - part.h / 2 - RAILWAY.railTop) < .001)),
      stubsRemoved: DISTRICTS.redundantRoads.every(id => !networkRoads.has(id)),
      mainConnected: ['district-main', 'district-access-main', 'district-link-main-new', 'district-link-bazaar-main'].every(id => networkRoads.has(id)),
    };
  });
  assert.ok(Object.values(result).every(Boolean), JSON.stringify(result));
  await page.screenshot({ path: 'verification/railway-shuttle.png' });
});

for (const [width, height, phone] of [[844, 390, true], [1280, 720, false]]) {
  test(`district tour at ${width}x${height}`, { timeout: 240_000+(phone&&districtSoakMs?districtSoakMs+120_000:0) }, async (t) => {
    const origin = await gameSourceOrigin();
    const profile = { viewport: { width, height }, isMobile: phone, hasTouch: phone, deviceScaleFactor: 1, serviceWorkers: 'block' };
    const { page, context } = await openGame(t, { origin, profile });
    await page.locator('#qualitySelect').selectOption(phone ? 'Phone' : 'Medium');
    await startRide(page, phone);
    if (!await page.locator('#openDistrictTeleport').evaluate(button => !button.hidden)) {
      if (phone) await page.locator('#phoneMenu').tap();
      await page.locator('#hudSettings')[phone ? 'tap' : 'click']();
      if(phone)await page.locator('#setting-developerTeleport').tap();
      else await page.locator('#setting-developerTeleport').check();
      assert.equal(await page.locator('#setting-developerTeleport').isChecked(),true);
      await page.locator('#closeSettings')[phone ? 'tap' : 'click']();
      await page.locator('#settingsScreen').waitFor({ state: 'hidden' });
      await page.waitForFunction(() => !document.querySelector('#hud').inert);
    }
    const cdp = await context.newCDPSession(page);
    if (phone) await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    const areas = await page.evaluate(async () => (await import('/src/config.js')).DISTRICTS.areas.map(({ id }) => id));
    const report = [];
    const tap = phone ? 'tap' : 'click';
    async function jump(id) {
      if (phone) await page.locator('#phoneMenu').tap().catch(async error => {
        const state = await page.evaluate(() => ['hud','overlay','settingsScreen','districtTeleport','phoneMenuPanel']
          .map(id => ({ id, hidden: document.getElementById(id).hidden, inert: document.getElementById(id).inert })));
        throw new Error(JSON.stringify({ id, state }), { cause: error });
      });
      await page.locator('#openDistrictTeleport')[tap]();
      await page.locator(`[data-district="${id}"]`)[tap]();
      await page.locator('#districtTeleport').waitFor({ state: 'hidden' });
      await page.evaluate(async () => {
        const { renderStats } = await import('/src/perf.js');
        await new Promise(resolve => {
          const deadline = performance.now() + 10000;
          function ready() {
            if (renderStats.pendingChunks === 0 && renderStats.chunks > 0) resolve();
            else if (performance.now() > deadline) resolve();
            else requestAnimationFrame(ready);
          }
          requestAnimationFrame(ready);
        });
      });
    }
    async function sample(id) {
      return page.evaluate(async district => {
        const { renderStats } = await import('/src/perf.js');
        const { p1 } = await import('/src/simulation.js');
        const { roadHeight } = await import('/src/world.js');
        const { legal } = await import('/src/collision.js');
        const start = performance.now();
        let frames = 0;
        await new Promise(resolve => {
          function frame(now) {
            frames++;
            if (now - start >= 400) resolve(); else requestAnimationFrame(frame);
          }
          requestAnimationFrame(frame);
        });
        return { district, ...renderStats, fps: Math.round(frames * 1000 / (performance.now() - start)), ground: roadHeight(p1.x, p1.z),
          x: p1.x, z: p1.z, clear: legal(p1.x, p1.z, p1.heading), crashed: Boolean(p1.stunt.crash) };
      }, id);
    }
    for (const area of areas) {
      await jump(area);
      const metrics = await sample(area);
      report.push(metrics);
      assert.ok(metrics.clear && !metrics.crashed, JSON.stringify(metrics));
      assert.ok(metrics.chunks > 0 && metrics.calls > 0 && metrics.triangles > 0, JSON.stringify(metrics));
      assert.ok(!phone || metrics.triangles <= 300_000, JSON.stringify(metrics));
      await page.screenshot({ path: `verification/district-${area}-${width}x${height}.png`, scale: 'css' });
    }
    if (!phone) {
      await jump('flyover');
      const start = report.find(item => item.district === 'flyover');
      await page.keyboard.down('w');
      try {
        await page.evaluate(async previous => {
          const { p1 } = await import('/src/simulation.js');
          const deadline=performance.now()+12000;
          await new Promise((resolve,reject)=>{
            function check(){
              if(p1.z>previous+48)resolve();
              else if(performance.now()>deadline)reject(new Error('Flyover ride stalled at '+p1.z));
              else requestAnimationFrame(check);
            }
            check();
          });
        }, start.z);
      } finally { await page.keyboard.up('w'); }
      const end = await sample('flyover-drive');
      assert.ok(end.ground >= 4 && end.clear && !end.crashed, JSON.stringify(end));
    }
    const checks = await page.evaluate(async () => {
      const { cellAt, districtCell } = await import('/src/world.js');
      const { DISTRICTS } = await import('/src/config.js');
      const { obstacleAt } = await import('/src/collision.js');
      let boundary;
      for (const area of DISTRICTS.areas) {
        if (area.legacy) continue;
        const [x,z] = area.at;
        for (let dz=-100;dz<=100;dz+=50) {
          const cell = districtCell(cellAt(x,z+dz));
          boundary = cell.solids.find(box => cellAt(box.x,box.z-box.d/2) !== cellAt(box.x,box.z+box.d/2));
          if (boundary) break;
        }
        if (boundary) break;
      }
      if (!boundary) return null;
      const { x,z,d } = boundary;
      return [obstacleAt(x,z-d*.44,null,0),obstacleAt(x,z+d*.44,null,0)];
    });
    assert.deepEqual(checks, [true, true]);
    await writeFile(`verification/district-metrics-${width}x${height}.json`, JSON.stringify(report, null, 2));
    t.diagnostic(`FPS ${Math.min(...report.map(item => item.fps))}–${Math.max(...report.map(item => item.fps))}, peak ${Math.max(...report.map(item => item.calls))} calls and ${Math.max(...report.map(item => item.triangles))} triangles`);
    const soakMs = phone ? districtSoakMs : 0;
    if (soakMs > 0) {
      t.diagnostic(`Soaking district touring for ${soakMs / 1000} seconds`);
      const since = Date.now(), heaps = [];
      await cdp.send('Performance.enable');
      await cdp.send('HeapProfiler.collectGarbage');
      const { metrics: initial } = await cdp.send('Performance.getMetrics');
      let driveTime=0;
      while(driveTime<soakMs){
        for (const area of areas) {
          if(driveTime>=soakMs)break;
          await jump(area);
          const leg=Math.min(soakMs-driveTime,Math.ceil(soakMs/areas.length));
          await page.keyboard.down('w');
          try{await page.waitForTimeout(leg);}finally{await page.keyboard.up('w');}
          driveTime+=leg;
          await cdp.send('HeapProfiler.collectGarbage');
          const { metrics } = await cdp.send('Performance.getMetrics');
          heaps.push(metrics.find(item => item.name === 'JSHeapUsedSize')?.value);
        }
      }
      await writeFile('verification/district-soak.json', JSON.stringify({ elapsed: Date.now() - since, driveTime, initial, heaps }, null, 2));
      assert.ok(heaps.at(-1) < heaps[0] * 1.20 + 6_000_000, JSON.stringify(heaps));
    }
  });
}

test('Old Colony entrance and both West Flyover approaches are rideable', { timeout: 60_000 }, async t => {
  const { page } = await openGame(t, { origin: await gameSourceOrigin(), profile: { serviceWorkers: 'block' } });
  await page.locator('#qualitySelect').selectOption('Medium');
  await startRide(page);
  const routes = await page.evaluate(async () => {
    const { COLONY } = await import('/src/config.js');
    const { networkRoads, surfaceAt } = await import('/src/world.js');
    const { legal } = await import('/src/collision.js');
    const north = networkRoads.get('district-access-flyover');
    const flyover = networkRoads.get('district-flyover');
    const south = networkRoads.get('district-link-rail-flyover');
    const oldAccess = networkRoads.get('district-access-main');
    const [oldX, oldJoinZ] = oldAccess.end;
    const [flyoverX, flyoverStartZ] = flyover.start;
    const [, flyoverEndZ] = flyover.end;
    return {
      connects: flyover.start.every((n, i) => n === north.start[i]) && flyover.end.every((n, i) => n === south.end[i]),
      clear: [oldAccess.nodes.at(-2), ...flyover.nodes, ...south.nodes.slice(-4)].every(
        ({ x, z }) => surfaceAt(x, z).id === 'road' && legal(x, z, Math.PI)),
      houseRemoved: !COLONY.buildings.some(building => building.blocksMainAccess),
      rides: [
        { x: oldX, startZ: oldJoinZ - 18, targetZ: oldJoinZ + 8, screenshot: 'old-colony-through-road' },
        { x: flyoverX, startZ: flyoverStartZ + 18, targetZ: flyoverEndZ + 12, screenshot: 'west-flyover-south-approach' },
      ],
    };
  });
  assert.ok(routes.connects && routes.clear && routes.houseRemoved, JSON.stringify(routes));
  const rider = await page.evaluateHandle(async () => (await import('/src/simulation.js')).p1);
  for (const { x, startZ, targetZ, screenshot } of routes.rides) {
    await page.evaluate(async ({ rider, x, startZ }) => {
      const { freshStuntAt } = await import('/src/simulation.js');
      const { follow } = await import('/src/world.js');
      const { gameState } = await import('/src/state.js');
      Object.assign(rider, { x, z: startZ, heading: Math.PI, velocity: 0, steer: 0, lean: 0,
        stunt: freshStuntAt(x, startZ, Math.PI) });
      follow(1);
      gameState.renderWorld();
    }, { rider, x, startZ });
    await page.keyboard.down('w');
    try {
      await page.waitForFunction(({ rider, targetZ }) => rider.z >= targetZ, { rider, targetZ });
    } finally {
      await page.keyboard.up('w');
    }
    assert.equal(await rider.evaluate(state => Boolean(state.stunt.crash)), false);
    await page.screenshot({ path: `verification/${screenshot}.png` });
  }
});

test('workshop and farm stubs are cleared and the railway road reaches Old Colony', { timeout: 75_000 }, async t => {
  const { page } = await openGame(t, { origin: await gameSourceOrigin(), profile: { serviceWorkers: 'block' } });
  await page.locator('#qualitySelect').selectOption('Low');
  await startRide(page);
  const layout = await page.evaluate(async () => {
    const { legal } = await import('/src/collision.js');
    const { pointRoadDistance } = await import('/src/glitch-validator.js');
    const { railwayOverlapsRoad } = await import('/src/railway.js');
    const { networkRoads, roadPlacement, surfaceAt } = await import('/src/world.js');
    const roads = [...networkRoads.values()];
    const workshop = networkRoads.get('district-workshop');
    const schoolLink = networkRoads.get('district-link-school-workshop');
    const rail = networkRoads.get('district-rail');
    const colonyLink = networkRoads.get('district-access-rail');
    const westRoad = networkRoads.get('west-south-link');
    const workshopEntry = roadPlacement(schoolLink.id, schoolLink.length - 7, 0);
    return {
      stubsGone: [[686.365, 487.2], [505.56, 870.647]].every(([x, z]) => pointRoadDistance(x, z, roads).clearance > 0),
      workshopConnected: schoolLink.end.every((coordinate, i) => coordinate === workshop.start[i]),
      railConnected: rail.start.every((coordinate, i) => coordinate === colonyLink.start[i]) &&
        pointRoadDistance(...colonyLink.end, [westRoad]).clearance <= 0,
      straightAndClear: !railwayOverlapsRoad(colonyLink) && colonyLink.nodes.every(({ x, z }) =>
        x === rail.start[0] && surfaceAt(x, z).id === 'road' && legal(x, z, 0)) &&
        [-4, 4].every(offset => legal(colonyLink.end[0] + offset, colonyLink.end[1] + 4.2, 0)),
      workshopEntry: { x: workshopEntry.x, z: workshopEntry.z, heading: Math.PI - workshopEntry.angle },
      workshopTarget: workshop.start[1] + 5,
      colonyEntry: { x: colonyLink.start[0], z: 868.222, heading: 0 },
      colonyTarget: colonyLink.end[1] + 2,
    };
  });
  assert.ok(layout.stubsGone && layout.workshopConnected && layout.railConnected && layout.straightAndClear, JSON.stringify(layout));
  const rider = await page.evaluateHandle(async () => (await import('/src/simulation.js')).p1);
  for (const [name, entry, target, direction] of [
    ['workshop', layout.workshopEntry, layout.workshopTarget, 1],
    ['railway-colony-link', layout.colonyEntry, layout.colonyTarget, -1],
  ]) {
    await page.evaluate(async ({ rider, x, z, heading }) => {
      const { freshStuntAt } = await import('/src/simulation.js');
      const { follow } = await import('/src/world.js');
      Object.assign(rider, { x, z, heading, velocity: 0, steer: 0, lean: 0, stunt: freshStuntAt(x, z, heading) });
      follow(1);
    }, { rider, ...entry });
    await page.keyboard.down('w');
    try {
      await page.waitForFunction(({ rider, target, direction }) => (rider.z - target) * direction >= 0,
        { rider, target, direction }, { timeout: 40000 });
    } finally {
      await page.keyboard.up('w');
    }
    assert.equal(await rider.evaluate(state => Boolean(state.stunt.crash)), false);
    await page.screenshot({ path: `verification/${name}-glitch-fix.png` });
  }
});

test('reported district roads are trimmed or connected and the canal junction is wider', { timeout: 60_000 }, async t => {
  const { page } = await openGame(t, { origin: await gameSourceOrigin(), profile: { serviceWorkers: 'block' } });
  await page.locator('#qualitySelect').selectOption('Medium');
  await startRide(page);
  const result = await page.evaluate(async () => {
    const { legal } = await import('/src/collision.js');
    const { pointRoadDistance } = await import('/src/glitch-validator.js');
    const { networkRoads, roadPlacement, surfaceAt } = await import('/src/world.js');
    const school = networkRoads.get('district-school');
    const north = networkRoads.get('district-link-temple-school');
    const south = networkRoads.get('district-link-school-workshop');
    const canalLinks = ['district-link-fields-canal', 'district-link-canal-rail'].map(id => networkRoads.get(id));
    const reports = [[735.154, 283.486], [686.742, 286.042], [709.356, 564.041], [530.609, 912.298], [483.46, 910.622]];
    const roads = [...networkRoads.values()];
    const clearPavement = ({ x, z }) => surfaceAt(x, z).id === 'road' && legal(x, z, Math.PI);
    const [x, northZ] = school.start;
    const [, southZ] = school.end;
    return {
      removed: reports.every(([rx, rz]) => pointRoadDistance(rx, rz, roads).clearance > 0),
      schoolJoins: school.start.every((n, i) => n === north.end[i]) && school.end.every((n, i) => n === south.start[i]),
      schoolPaved: [north.nodes.at(-2), school.nodes[0], school.nodes.at(-1), south.nodes[1]].every(clearPavement),
      canalWidened: canalLinks.every(road => road.width === 12 && [-5, 5].every(offset => {
        const nearCanal = road.id === 'district-link-fields-canal' ? road.length - 16 : 16;
        return clearPavement(roadPlacement(road.id, nearCanal, offset));
      })),
      x, northZ, southZ,
    };
  });
  assert.ok(result.removed && result.schoolJoins && result.schoolPaved && result.canalWidened, JSON.stringify(result));
  const rider = await page.evaluateHandle(async () => (await import('/src/simulation.js')).p1);
  for (const [end, z] of [['north', result.northZ], ['south', result.southZ]]) {
    await page.evaluate(async ({ rider, x, z }) => {
      const { freshStuntAt } = await import('/src/simulation.js');
      const { follow } = await import('/src/world.js');
      Object.assign(rider, { x, z, heading: Math.PI, velocity: 0, steer: 0, lean: 0, stunt: freshStuntAt(x, z, Math.PI) });
      follow(1);
    }, { rider, x: result.x, z: z - 9 });
    await page.keyboard.down('w');
    try {
      await page.waitForFunction(({ rider, z }) => rider.z > z + 6, { rider, z });
    } finally {
      await page.keyboard.up('w');
    }
    assert.equal(await rider.evaluate(state => Boolean(state.stunt.crash)), false);
    await page.screenshot({ path: `verification/school-road-${end}.png` });
  }
});

test('canal access and the stunt district road stay clear of scenery', { timeout: 60_000 }, async t => {
  const { page } = await openGame(t, { origin: await gameSourceOrigin(), profile: { serviceWorkers: 'block' } });
  await page.locator('#qualitySelect').selectOption('Medium');
  await startRide(page);
  const locations = await page.evaluate(async () => {
    const { DISTRICTS } = await import('/src/config.js');
    const { legal, obstacleAt, rampAt } = await import('/src/collision.js');
    const { networkRoads, surfaceAt } = await import('/src/world.js');
    const access = networkRoads.get('district-access-canal');
    const { angle } = access.nodes.at(-1);
    const [ramp] = DISTRICTS.stuntRamps;
    return {
      canalCornerClear: !obstacleAt(7.937, 642.6, .8, .4) && legal(7.937, 643.661, 1.526),
      oldRampClear: !rampAt(-788, 390.3) && legal(-789.494, 392.636, 1.473),
      movedOffRoad: [-1, 0, 1].every(side => [0, .5, 1].every(step =>
        surfaceAt(ramp.x + side * ramp.width / 2, ramp.z + step * ramp.length).id !== 'road')),
      routes: [
        { x: access.end[0], z: access.end[1], heading: -angle, targetX: 11, screenshot: 'glitch-13-canal-access' },
        { x: -789.494, z: 392.636, heading: 1.473, targetX: -784, screenshot: 'glitch-14-clear-stunt-road' },
        { x: ramp.x, z: ramp.z - 10, heading: Math.PI, targetZ: ramp.z + ramp.length, screenshot: 'glitch-14-relocated-ramp' },
      ],
    };
  });
  assert.ok(locations.canalCornerClear && locations.oldRampClear && locations.movedOffRoad, JSON.stringify(locations));
  const rider = await page.evaluateHandle(async () => (await import('/src/simulation.js')).p1);
  for (const { screenshot, ...route } of locations.routes) {
    await page.evaluate(async ({ rider, x, z, heading }) => {
      const { freshStuntAt } = await import('/src/simulation.js');
      const { follow } = await import('/src/world.js');
      Object.assign(rider, { x, z, heading, velocity: 0, steer: 0, lean: 0, stunt: freshStuntAt(x, z, heading) });
      follow(1);
    }, { rider, ...route });
    await page.keyboard.down('w');
    try {
      await page.waitForFunction(({ rider, targetX, targetZ }) => targetX === undefined
        ? rider.z >= targetZ && rider.stunt.air : rider.x >= targetX && !rider.stunt.air, { rider, ...route });
    } finally {
      await page.keyboard.up('w');
    }
    assert.equal(await rider.evaluate(state => Boolean(state.stunt.crash)), false);
    await page.screenshot({ path: `verification/${screenshot}.png` });
  }
});

test('canal access leads to a rideable bridge', { timeout: 60_000 }, async (t) => {
  const { page } = await openGame(t, { origin: await gameSourceOrigin(), profile: { serviceWorkers: 'block' } });
  await page.locator('#qualitySelect').selectOption('Medium');
  await startRide(page);

  const crossing = await page.evaluate(async () => {
    const { DISTRICTS } = await import('/src/config.js');
    const { legal } = await import('/src/collision.js');
    const { networkRoads, roadHeight, surfaceAt } = await import('/src/world.js');
    const { at: [x, z], width } = DISTRICTS.areas.find(area => area.id === 'canal');
    const bridge = networkRoads.get('district-canal');
    const access = networkRoads.get('district-access-canal');
    const fields = networkRoads.get('district-link-fields-canal');
    const railway = networkRoads.get('district-link-canal-rail');
    const [, southZ] = bridge.end;
    const { bankOffset } = DISTRICTS.canal.abutment;
    return {
      x, z, southZ,
      connects: access.start.every((coordinate, i) => coordinate === bridge.start[i]),
      southConnects: bridge.end.every((coordinate, i) => coordinate === fields.end[i] && coordinate === railway.start[i]),
      southClear: [bridge.nodes.at(-2), ...fields.nodes.slice(-3), ...railway.nodes.slice(0, 3)]
        .every(node => surfaceAt(node.x, node.z).id === 'road' && legal(node.x, node.z, node.angle)),
      stubRemoved: surfaceAt(x, z + DISTRICTS.street.span - 5).id !== 'road',
      accessClearOfWater: access.nodes.every(node => node.z + access.width / 2 < z - bankOffset),
      deck: [z - bankOffset, z, z + bankOffset].map(at => roadHeight(x, at)),
      centerClear: [z - bankOffset, z, z + bankOffset].every(at => legal(x, at, Math.PI)),
      guardrail: !legal(x + width / 2 - 0.21, z, Math.PI),
    };
  });
  assert.ok(crossing.connects && crossing.accessClearOfWater && crossing.centerClear && crossing.guardrail);
  assert.ok(crossing.southConnects && crossing.southClear && crossing.stubRemoved, JSON.stringify(crossing));
  assert.ok(crossing.deck.every(height => height >= 1.8));

  if (!await page.locator('#openDistrictTeleport').isVisible()) {
    await page.locator('#hudSettings').click();
    await page.locator('#setting-developerTeleport').check();
    await page.locator('#closeSettings').click();
  }
  await page.locator('#openDistrictTeleport').click();
  await page.locator('[data-district="canal"]').click();
  const rider = await page.evaluateHandle(async () => {
    const { p1 } = await import('/src/simulation.js');
    return p1;
  });
  await page.keyboard.down('w');
  try {
    await page.waitForFunction(({ rider, z }) => rider.z >= z - 5, { rider, z: crossing.z });
    await page.screenshot({ path: 'verification/canal-bridge.png' });
    await page.waitForFunction(({ rider, southZ }) => rider.z >= southZ - 2, { rider, southZ: crossing.southZ });
  } finally {
    await page.keyboard.up('w');
  }
  assert.equal(await rider.evaluate(state => Boolean(state.stunt.crash)), false);
  await page.evaluate(async ({ x, southZ }) => {
    const { cameraState } = await import('/src/simulation.js');
    const { gameState } = await import('/src/state.js');
    gameState.mode = 'photo';
    Object.assign(cameraState, { x: x + 13, y: 20, z: southZ + 21, tx: x, ty: 0, tz: southZ - 8, roll: 0 });
    gameState.renderWorld();
  }, crossing);
  await page.locator('#view').screenshot({ path: 'verification/canal-south-junction.png' });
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

  await page.setViewportSize({ width: 800, height: 360 });
  await page.locator('#hudSettings').click();
  await page.locator('#setting-uiLayout').selectOption('phone');
  await page.locator('#closeSettings').click();
  await page.locator('body.layout-phone #p2Hud').waitFor();
  assert.equal(await page.locator('#phoneStatus .dot:visible').count(), 2);
  assert.deepEqual(await page.locator('.touch button:visible').evaluateAll(buttons =>
    buttons.map(button => button.dataset.key).sort()), ['KeyA', 'KeyD', 'KeyN', 'KeyS', 'KeyW']);
  await assertPhoneHudClear(page, '#p1Hud, #p2Hud');
  await page.screenshot({ path: 'verification/phone-split.png' });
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
    const device = devices[name + ' landscape'];
    const profile = name === 'Pixel 7' ? { ...device, viewport: { width: 800, height: 360 } } : device;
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
    assert.equal(await page.locator('#view').isVisible(), false);
    if (name === 'Pixel 7') await page.screenshot({ path: 'verification/phone-portrait.png', scale: 'css' });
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
    const menu = page.locator('#phoneMenu');
    const panel = page.locator('#phoneMenuPanel');
    const steer = page.locator('#touchLeft');
    const gas = page.locator('[data-key="KeyW"]');
    assert.equal(await page.locator('.brand').isVisible(), false);
    assert.equal(await page.locator('#phoneStatus').isVisible(), false);
    assert.equal(await page.locator('#fullscreen').isVisible(), false);
    assert.equal(await page.locator('#phoneStuntPanel').isVisible(), false);
    assert.ok((await steer.boundingBox()).height >= 64);
    assert.ok((await gas.boundingBox()).height >= 80);
    const assertDriveButtonsClear = () => page.locator('.touch-drive button:visible').evaluateAll(buttons => {
      const bounds = buttons.map(button => button.getBoundingClientRect());
      return bounds.length === 6 && bounds.every((box, index) =>
        box.width >= 52 && box.height >= 52 && bounds.slice(index + 1).every(other =>
          box.right <= other.left || other.right <= box.left || box.bottom <= other.top || other.bottom <= box.top));
    });
    assert.equal(await assertDriveButtonsClear(), true);
    const assertBadgeClear = () => page.locator('#hud button:visible').evaluateAll(buttons => {
      const style = getComputedStyle(document.body);
      const right = innerWidth - parseFloat(style.getPropertyValue('--phone-badge-width'));
      const bottom = innerHeight - parseFloat(style.getPropertyValue('--phone-badge-height'));
      return buttons.every(button => {
        const box = button.getBoundingClientRect();
        return box.right <= right || box.bottom <= bottom;
      });
    });
    assert.equal(await assertBadgeClear(), true);
    await assertPhoneHudClear(page, '#hud .speed');
    await page.screenshot({ path: 'verification/' + slug + '-landscape.png', scale: 'css' });
    await menu.tap();
    assert.equal(await panel.evaluate(el => el.scrollHeight > el.clientHeight), true);
    assert.equal(await panel.evaluate((el) => el.contains(document.querySelector('#fullscreen'))), true);
    if (name === 'Pixel 7') {
      await page.screenshot({ path: 'verification/phone-menu.png', scale: 'css' });
      const cdp = await context.newCDPSession(page);
      const box = await panel.boundingBox();
      const x = box.x + box.width / 2;
      const y = box.y + box.height - 12;
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      for (const distance of [20, 40, 60]) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - distance }] });
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await page.waitForFunction(() => document.querySelector('#phoneMenuPanel').scrollTop > 0);
      await cdp.detach();
    }
    await page.touchscreen.tap(320, 25);
    await panel.waitFor({ state: 'hidden' });
    await page.locator('#phoneStunts').tap();
    await page.locator('#phoneStuntPanel button').first().waitFor();
    await page.locator('#phoneStunts').tap();
    await page.locator('#phoneStuntPanel').waitFor({ state: 'hidden' });
    await page.locator('[data-key="Space"]').tap();
    await page.waitForFunction(() => document.querySelector('#hud').classList.contains('phone-airborne'));
    assert.equal(await page.locator('#phoneStuntPanel').isVisible(), true);
    await page.locator('#phoneStuntPanel').waitFor({ state: 'hidden' });
    await page.locator('#phoneMapToggle').tap();
    await page.locator('.mapbox').waitFor({ state: 'hidden' });
    await menu.tap();
    await page.locator('#weatherBtn').tap();
    assert.match(await page.locator('#weatherBtn').textContent(), /Rain/);
    await menu.tap();
    await page.locator('#hudSettings').tap();
    await page.locator('#setting-phoneMinimap').tap();
    await page.locator('#setting-leftHanded').tap();
    for (const [id, value] of [['touchSize', '76'], ['phoneOpacity', '0.55']]) {
      await page.locator('#setting-' + id).evaluate((input, value) => {
        input.value = value;
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }, value);
    }
    await page.locator('#setting-uiLayout').selectOption('desktop');
    await page.locator('body.layout-desktop').waitFor();
    await page.locator('#setting-uiLayout').selectOption('auto');
    await page.locator('body.layout-phone').waitFor();
    await page.locator('#closeSettings').tap();
    assert.equal(await page.locator('html').evaluate(el => el.classList.contains('touch-left-handed')), true);
    assert.equal((await gas.boundingBox()).height, 100);
    assert.ok((await steer.boundingBox()).x > (await gas.boundingBox()).x);
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('palwal-settings-v1')));
    assert.equal(saved.leftHanded, true);
    assert.equal(saved.phoneMinimap, true);
    assert.equal(saved.touchSize, 76);
    assert.equal(saved.phoneOpacity, 0.55);
    assert.equal(await assertBadgeClear(), true);
    assert.equal(await assertDriveButtonsClear(), true);
    await assertPhoneHudClear(page, '#hud .speed');
    await page.setViewportSize({ width: 900, height: 540 });
    await page.locator('body.layout-desktop').waitFor();
    await page.setViewportSize(profile.viewport);
    await page.locator('body.layout-phone').waitFor();
    await page.mouse.move(100, 120);
    await page.locator('body.layout-desktop').waitFor();
    await page.touchscreen.tap(320, 25);
    await page.locator('body.layout-phone').waitFor();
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
      await menu.tap();
      await page.locator('#hudSettings').tap();
      await page.locator('#setting-uiLayout').selectOption('phone');
      await page.locator('#closeSettings').tap();
      await gas.hover();
      await page.mouse.down();
      await waitForSpeed(page, '#speed', 8);
      await page.mouse.up();
    }
    await page.screenshot({ path: 'verification/' + slug + '-left-handed.png', scale: 'css' });
    if (name === 'Pixel 7' && await page.evaluate(() => document.fullscreenEnabled)) {
      await menu.tap();
      await page.locator('#fullscreen').tap();
      await page.waitForFunction(() => document.fullscreenElement === document.documentElement);
      await menu.tap();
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
  await host.getByRole('button', { name: 'Exit', exact: true }).tap();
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
  await rider.waitForFunction(() => /Selected path host.*host/.test(document.querySelector('#networkDebugInfo').textContent));
  await rider.waitForFunction(() => /RTT \d+ ms/.test(document.querySelector('#networkDebugInfo').textContent));
  await rider.locator('#closeNetworkDebug').tap();
  await rider.screenshot({ path: 'verification/online-phone-room.png' });

  await signal.peers.get('palwal-roam-' + code).close();
  await host.waitForFunction(() => !window.__onlineTest.state.ready);
  assert.equal(await rider.evaluate(() => window.__onlineTest.state.connected), true);
  await host.waitForFunction(() => window.__onlineTest.state.ready);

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

test('invalid invites can create a clean room and relay-only mode uses refreshed TURN settings', { timeout: 60_000 }, async (t) => {
  const signal = { peers: new Map(), nextId: 0 };
  const publicOrigin = 'https://ride.example';
  const profile = { serviceWorkers: 'block' };
  let hostRequests = 0;
  const credentials = (username, expiresIn) => ({
    iceServers: [{ urls: ['turn:turn.cloudflare.com:3478?transport=udp', 'turns:turn.cloudflare.com:443?transport=tcp'], username, credential: 'short-lived-test-credential' }],
    expiresIn,
  });
  const { page: host } = await openGame(t, { signal, publicOrigin, profile, webgl: false, path: '/?room=IO123&relay=1',
    iceResponse: () => ++hostRequests === 1 ? credentials('host-first', 65) : credentials('host-renewed', 7200),
  });
  await host.locator('#onlineJoinBtn').click();
  await host.locator('#onlinePanelStatus').getByText(/Invalid room code/).waitFor();
  assert.equal(hostRequests, 0);
  await host.locator('#createOnlineBtn').click();
  await host.locator('#onlinePanelStatus').getByText(/ready/).waitFor();
  const invite = await host.locator('#onlineUrl').textContent();
  assert.match(invite, /^https:\/\/ride\.example\/\?room=[A-HJ-NP-Z2-9]{6}&relay=1$/);
  const { page: guest } = await openGame(t, { signal, publicOrigin, profile, webgl: false, path: new URL(invite).search,
    iceResponse: () => credentials('guest-test', 7200),
  });
  await guest.locator('#onlineJoinInput').press('Enter');
  await guest.waitForFunction(() => window.__onlineTest.state.connected);
  const guestConfig = await guest.evaluate(() => window.testPeerConfigs.at(-1));
  assert.equal(guestConfig.iceTransportPolicy, 'relay');
  assert.ok(guestConfig.iceServers.some(server => server.username === 'guest-test' && server.urls.includes('turns:turn.cloudflare.com:443?transport=tcp')));
  await host.waitForFunction(() => window.testPeerConfigs.some(config =>
    config.iceTransportPolicy === 'relay' && config.iceServers.some(server => server.username === 'host-renewed')));
  await host.keyboard.press('F6');
  await host.locator('#networkDebugInfo').getByText(/TURN credentials loaded \(relay-only test\)/).waitFor();
});

for (const [width, height, phone] of [[844, 390, true], [1280, 720, false]]) {
  test(`railway geometry, crossing, banner and flicker at ${width}x${height}`, { timeout: 120_000 }, async (t) => {
    const origin = await gameSourceOrigin();
    await fetch(origin + '/src/main.js').catch(() => {});
    const profile = { viewport: { width, height }, isMobile: phone, hasTouch: phone, deviceScaleFactor: 1, serviceWorkers: 'block' };
    const { page } = await openGame(t, { origin, profile });
    await page.locator('#qualitySelect').selectOption(phone ? 'Phone' : 'Medium');
    await startRide(page, phone);

    // Verify replayOffer close button lives strictly inside #replayOffer's own box
    const replayBoxCheck = await page.evaluate(async () => {
      const { gameState } = await import('/src/state.js');
      const offer = document.getElementById('replayOffer');
      const dismiss = document.getElementById('dismissReplayOffer');
      const wasHidden = offer.hidden;
      offer.hidden = false;
      const o = offer.getBoundingClientRect(), d = dismiss.getBoundingClientRect();
      offer.hidden = wasHidden;
      return {
        inside: d.left >= o.left && d.right <= o.right && d.top >= o.top && d.bottom <= o.bottom,
        mode: gameState.mode,
      };
    });
    assert.equal(replayBoxCheck.inside, true);

    const validation = await page.evaluate(async () => {
      const { networkRoads, districtCell, cellKey, cellSize, surfaceAt, roadHeight } = await import('/src/world.js');
      const { validateRailway, validateRailwayCells, railwayTrack, nearestOnRailway } = await import('/src/railway.js');
      const { COLONY, RAILWAY } = await import('/src/config.js');
      const track = railwayTrack();
      const cells = [];
      for (let cx = -5; cx <= -1; cx++) {
        for (let cz = 7; cz <= 10; cz++) {
          cells.push({ cx, cz, cell: districtCell(cellKey(cx, cz)) });
        }
      }
      const roadIssues = validateRailway([...networkRoads.values()], COLONY.buildings, []);
      const cellIssues = validateRailwayCells(cells, cellSize);
      const ballastSample = track.pointAtS(track.totalLength - 95);
      const ballastSurf = surfaceAt(ballastSample.x, ballastSample.z);
      const crossSurf = surfaceAt(RAILWAY.crossingX, RAILWAY.crossingZ);
      const crossHeight = roadHeight(RAILWAY.crossingX, RAILWAY.crossingZ);
      const hit = nearestOnRailway(RAILWAY.crossingX, RAILWAY.crossingZ);
      return {
        roadIssues,
        cellIssues,
        ballastSound: ballastSurf.sound,
        crossSound: crossSurf.sound,
        crossHeight,
        inCrossing: hit?.inCrossing,
      };
    });
    assert.deepEqual(validation.roadIssues, []);
    assert.deepEqual(validation.cellIssues, []);
    assert.equal(validation.ballastSound, 'gravel');
    assert.equal(validation.crossSound, 'dry');
    assert.ok(validation.crossHeight > 0.1 && validation.inCrossing === true);

    // Teleport to railway district and verify top-centre district banner + no keep-out overlap
    if (!await page.locator('#openDistrictTeleport').evaluate(button => !button.hidden)) {
      if (phone) await page.locator('#phoneMenu').tap();
      await page.locator('#hudSettings')[phone ? 'tap' : 'click']();
      if (phone) await page.locator('#setting-developerTeleport').tap();
      else await page.locator('#setting-developerTeleport').check();
      await page.locator('#closeSettings')[phone ? 'tap' : 'click']();
      await page.locator('#settingsScreen').waitFor({ state: 'hidden' });
      await page.waitForFunction(() => !document.querySelector('#hud').inert);
    }
    if (phone) await page.locator('#phoneMenu').tap();
    await page.locator('#openDistrictTeleport')[phone ? 'tap' : 'click']();
    await page.locator('[data-district=rail]')[phone ? 'tap' : 'click']();
    await page.locator('#districtBanner').waitFor();
    const bannerBox = await page.evaluate(() => {
      const el = document.getElementById('districtBanner');
      const r = el.getBoundingClientRect();
      const keepTop = innerHeight * 0.275;
      return { text: el.textContent.trim(), top: r.top, bottom: r.bottom, center: (r.left + r.right) / 2, keepTop };
    });
    assert.match(bannerBox.text, /RAILWAY LEVEL CROSSING/i);
    assert.ok(bannerBox.top >= 8 && bannerBox.bottom <= bannerBox.keepTop, JSON.stringify(bannerBox));
    assert.ok(Math.abs(bannerBox.center - width / 2) <= 2, JSON.stringify(bannerBox));

    // Ride across the crossing and across the curved rails outside the crossing (should never get stuck)
    await page.keyboard.down('w');
    await page.waitForTimeout(800);
    await page.keyboard.up('w');
    const rideStats = await page.evaluate(async () => {
      const { p1 } = await import('/src/simulation.js');
      const { renderStats } = await import('/src/perf.js');
      const { railwayTrack } = await import('/src/railway.js');
      const track = railwayTrack();
      const crossTarget = track.pointAtS(track.totalLength * 0.42);
      p1.x = crossTarget.x; p1.z = crossTarget.z - 6; p1.heading = Math.PI; p1.velocity = 8;
      return { z: p1.z, crashed: Boolean(p1.stunt.crash), calls: renderStats.calls, triangles: renderStats.triangles };
    });
    assert.equal(rideStats.crashed, false);
    assert.ok(!phone || (rideStats.calls <= 240 && rideStats.triangles <= 300_000), JSON.stringify(rideStats));

    // Drive over rails outside crossing
    await page.keyboard.down('w');
    await page.waitForTimeout(700);
    await page.keyboard.up('w');
    const crossedOffRoad = await page.evaluate(async () => {
      const { p1 } = await import('/src/simulation.js');
      return { z: p1.z, crashed: Boolean(p1.stunt.crash), stuckTime: p1.stuckTime || 0 };
    });
    assert.equal(crossedOffRoad.crashed, false);
    assert.ok(crossedOffRoad.stuckTime < 0.5);

    // Take 6 railway screenshots (close, mid, far, crossing, end, night) and run flicker check at crossing
    const shots = await page.evaluate(async () => {
      const { railwayTrack } = await import('/src/railway.js');
      const { RAILWAY } = await import('/src/config.js');
      const track = railwayTrack();
      const closePt = track.pointAtS(track.totalLength * 0.34);
      const midPt = track.pointAtS(track.totalLength * 0.24);
      const yardPt = track.pointAtS(track.totalLength - 36);
      return [
        { name: 'close', x: closePt.x, z: closePt.z - 4.2, heading: Math.PI },
        { name: 'mid', x: midPt.x - 6, z: midPt.z - 14, heading: Math.PI * 0.9 },
        { name: 'far', x: RAILWAY.crossingX, z: RAILWAY.crossingZ - 52, heading: Math.PI },
        { name: 'crossing', x: RAILWAY.crossingX, z: RAILWAY.crossingZ - 14, heading: Math.PI },
        { name: 'end', x: yardPt.x - 16, z: yardPt.z - 7, heading: Math.PI * 0.65 },
        { name: 'night', x: RAILWAY.crossingX, z: RAILWAY.crossingZ - 16, heading: Math.PI, night: true },
      ];
    });
    for (const shot of shots) {
      await page.evaluate(async s => {
        const { p1 } = await import('/src/simulation.js');
        const { prepareVehicleCells } = await import('/src/collision.js');
        const { advanceLight, cycleDay, follow } = await import('/src/world.js');
        const { renderStats } = await import('/src/perf.js');
        const { gameState } = await import('/src/state.js');
        while (gameState.dayIndex !== (s.night ? 2 : 0)) cycleDay();
        advanceLight(10);
        gameState.skyDirty = true;
        p1.x = s.x; p1.z = s.z; p1.heading = s.heading; p1.velocity = 0; p1.steer = 0;
        prepareVehicleCells(s.x, s.z);
        follow(1);
        gameState.renderWorld();
        await new Promise(resolve => {
          const deadline = performance.now() + 5000;
          function waitReady() {
            follow(1); gameState.renderWorld();
            if (renderStats.pendingChunks === 0 || performance.now() > deadline) resolve();
            else requestAnimationFrame(waitReady);
          }
          requestAnimationFrame(waitReady);
        });
      }, shot);
      await page.waitForTimeout(80);
      await page.screenshot({ path: `verification/railway-${shot.name}-${width}x${height}.png`, scale: 'css' });
      if (shot.name === 'crossing' || shot.name === 'close') {
        await page.evaluate(async () => {
          const { gameState } = await import('/src/state.js');
          gameState.mode = 'photo';
          gameState.renderWorld();
        });
        const bufA = await page.locator('canvas#view').screenshot();
        await page.evaluate(async () => {
          const { cameraState } = await import('/src/simulation.js');
          const { gameState } = await import('/src/state.js');
          cameraState.x += 0.0005; gameState.renderWorld();
          cameraState.x -= 0.0005; gameState.renderWorld();
        });
        const bufB = await page.locator('canvas#view').screenshot();
        await page.evaluate(async () => { (await import('/src/state.js')).gameState.mode = 'ride'; });
        assert.equal(Buffer.compare(bufA, bufB), 0, `Canvas flicker detected at railway ${shot.name}`);
      }
    }
  });
}

test('glitch reports are archived and duplicates preserve the verified resolution', { timeout: 60_000 }, async t => {
  const origin = await gameSourceOrigin();
  const { page } = await openGame(t, { origin, profile: { serviceWorkers: 'block' } });
  await startRide(page);
  await page.locator('#openGlitchReport').click();
  await page.locator('#glitchNoteInput').fill('unwanted road');
  await page.locator('#glitchNoteInput').press('Enter');
  await page.locator('#notificationArea').getByText('Saved 1 to glitch-reports').waitFor();
  const { id } = await page.evaluate(() => JSON.parse(localStorage.getItem('palwal-glitches-v1'))[0]);
  const report = (await listGlitchReports(testReportFolder)).find(entry => entry.id === id);
  assert.equal(report.status, 'open');
  assert.equal(report.note, 'unwanted road');
  assert.match(report.screenshot, /^data:image\/jpeg;base64,/);
  const resolved = await resolveGlitchReport(id, 'Verified test fix', testReportFolder);
  assert.equal(resolved.status, 'resolved');
  assert.ok(resolved.resolvedAt);
  assert.equal(resolved.screenshot, report.screenshot);
  const postReport = requestOrigin => fetch(origin + '/__palwal/glitch-reports', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: requestOrigin },
    body: JSON.stringify(report),
    signal: AbortSignal.timeout(5000),
  });
  assert.equal((await postReport(origin)).status, 200);
  assert.equal((await postReport('https://example.test')).status, 403);
  assert.deepEqual((await listGlitchReports(testReportFolder)).find(entry => entry.id === id), resolved);
  const storedPath = relative(process.cwd(), resolve(testReportFolder, id + '.json')).replaceAll('\\', '/');
  const download = await fetch(new URL(storedPath, origin), { signal: AbortSignal.timeout(5000) });
  assert.equal(download.status, 403);
  await page.screenshot({ path: 'verification/glitch-report-archived.png' });
});

test('glitch reporter, world validator, flicker check, and baseline views across all districts', { timeout: 120_000 }, async t => {
  await mkdir('verification/baseline', { recursive: true });
  const origin = await gameSourceOrigin();
  await fetch(origin + '/src/main.js').catch(() => {});
  const { page } = await openGame(t, { origin, profile: { viewport: { width: 1280, height: 720 }, serviceWorkers: 'block' } });
  await startRide(page);

  // 1. Desktop Glitch Reporter: button, F7 quick-save, modal note chips, Download, and Clear
  await page.locator('#openGlitchReport').waitFor({ state: 'visible' });
  await page.keyboard.press('F7');
  await page.locator('#notificationArea').getByText('Saved 1').waitFor({ state: 'visible' });

  await page.locator('#openGlitchReport').click();
  await page.locator('#glitchReportModal').waitFor({ state: 'visible' });
  await page.locator('#glitchNoteChips button').first().click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#downloadGlitchBtn').click(),
  ]);
  assert.equal(download.suggestedFilename(), 'glitches.json');
  await page.locator('#saveGlitchBtn').click();
  await page.locator('#glitchReportModal').waitFor({ state: 'hidden' });

  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('palwal-glitches-v1') || '[]'));
  assert.equal(stored.length, 2);
  assert.equal(stored[1].note, 'tilted post');
  assert.equal(stored[1].nearestObjects.length, 15);
  assert.match(stored[1].screenshot, /^data:image\/jpeg;base64,/);
  for (const key of ['timestamp', 'camera', 'vehicle', 'district', 'cellId', 'seed', 'timeOfDay', 'quality', 'viewport']) {
    assert.ok(key in stored[1], `Missing glitch report field ${key}`);
  }

  await page.locator('#openGlitchReport').click();
  await page.locator('#clearGlitchBtn').click();
  assert.equal(await page.evaluate(() => localStorage.getItem('palwal-glitches-v1')), null);
  await page.locator('#closeGlitchBtn').click();
  await page.locator('#glitchReportModal').waitFor({ state: 'hidden' });

  // 2. Full-world validator across all 418 streamed cells and 12 districts (zero glitches)
  const worldReport = await page.evaluate(async () => {
    const { networkRoads, districtCell, cellKey, cellSize, roadHeight } = await import('/src/world.js');
    const { validateWorldGlitches } = await import('/src/glitch-validator.js');
    const { DISTRICT_ENABLED, DISTRICTS } = await import('/src/config.js');
    const roads = [...networkRoads.values()];
    const cells = [];
    for (let cx = -11; cx <= 10; cx++) {
      for (let cz = -6; cz <= 12; cz++) {
        cells.push({ cx, cz, cell: districtCell(cellKey(cx, cz)) });
      }
    }
    const issues = validateWorldGlitches(cells, cellSize, roads, (x, z) => roadHeight(x, z));
    return {
      issues,
      areas: DISTRICTS.areas.map(a => ({ id: a.id, x: a.at[0], z: a.at[1], mode: DISTRICT_ENABLED[a.id] })),
    };
  });
  assert.deepEqual(worldReport.issues, []);

  // 3. Safe mode switch verification (DISTRICT_ENABLED supports flat, tilt-free box mode)
  const safeIssues = await page.evaluate(async () => {
    const { DISTRICT_ENABLED, DISTRICTS } = await import('/src/config.js');
    const { makeDistrictCell } = await import('/src/districts.js');
    const { cellSize, networkRoads, roadHeight } = await import('/src/world.js');
    const { validateDistrictCell } = await import('/src/glitch-validator.js');
    const prev = DISTRICT_ENABLED.fields;
    DISTRICT_ENABLED.fields = 'safe';
    const area = DISTRICTS.areas.find(a => a.id === 'fields');
    const cx = Math.floor((area.at[0] + cellSize / 2) / cellSize);
    const cz = Math.floor(area.at[1] / cellSize);
    const cell = makeDistrictCell(cx, cz, cellSize, [], () => true);
    DISTRICT_ENABLED.fields = prev;
    return {
      tiltedCount: cell.props.filter(p => Math.abs(p.rx || 0) > 0.001 || Math.abs(p.rz || 0) > 0.001).length,
      issues: validateDistrictCell(cx, cz, cell, cellSize, [...networkRoads.values()], (x, z) => roadHeight(x, z)),
    };
  });
  assert.equal(safeIssues.tiltedCount, 0);
  assert.deepEqual(safeIssues.issues, []);

  // 4. 8 baseline views per district (96 screenshots) + flicker test on key areas
  const flickerAreas = new Set(['bazaar', 'fields', 'canal', 'flyover', 'stunts', 'rail']);
  for (const area of worldReport.areas) {
    await page.evaluate(async a => {
      const { p1, cameraState } = await import('/src/simulation.js');
      const { prepareVehicleCells } = await import('/src/collision.js');
      const { follow, roadHeight } = await import('/src/world.js');
      const { renderStats } = await import('/src/perf.js');
      const { gameState } = await import('/src/state.js');
      p1.x = a.x; p1.z = a.z; p1.heading = Math.PI; p1.velocity = 0; p1.steer = 0;
      prepareVehicleCells(a.x, a.z);
      follow(1);
      gameState.renderWorld();
      await new Promise(resolve => {
        const deadline = performance.now() + 5000;
        function step() {
          follow(1); gameState.renderWorld();
          if (renderStats.pendingChunks === 0 || performance.now() > deadline) resolve();
          else requestAnimationFrame(step);
        }
        requestAnimationFrame(step);
      });
      gameState.mode = 'photo';
      cameraState.tx = a.x;
      cameraState.ty = roadHeight(a.x, a.z) + 2.2;
      cameraState.tz = a.z;
    }, area);
    await page.waitForTimeout(200);
    await page.evaluate(async () => { (await import('/src/state.js')).gameState.renderWorld(); });

    for (let v = 0; v < 8; v++) {
      await page.evaluate(async ({ a, angle }) => {
        const { cameraState } = await import('/src/simulation.js');
        const { roadHeight } = await import('/src/world.js');
        const { gameState } = await import('/src/state.js');
        const dist = 26;
        cameraState.x = a.x + Math.sin(angle) * dist;
        cameraState.z = a.z + Math.cos(angle) * dist;
        cameraState.y = roadHeight(a.x, a.z) + 7.5;
        cameraState.roll = 0;
        gameState.renderWorld();
      }, { a: area, angle: (v * Math.PI) / 4 });
      await page.screenshot({ path: `verification/baseline/${area.id}-view-${v}.png`, scale: 'css' });
      if (v === 0 && flickerAreas.has(area.id)) {
        const bufA = await page.locator('canvas#view').screenshot();
        await page.evaluate(async () => {
          const { cameraState } = await import('/src/simulation.js');
          const { gameState } = await import('/src/state.js');
          cameraState.x += 0.0005; gameState.renderWorld();
          cameraState.x -= 0.0005; gameState.renderWorld();
        });
        const bufB = await page.locator('canvas#view').screenshot();
        assert.equal(Buffer.compare(bufA, bufB), 0, `Flicker detected at baseline ${area.id}`);
      }
    }
    await page.evaluate(async () => { (await import('/src/state.js')).gameState.mode = 'ride'; });
  }
});

test('glitch reporter button appears in Menu on phone landscape emulation', async t => {
  const { page } = await openGame(t, { profile: { ...devices['iPhone 13'], viewport: { width: 844, height: 390 } } });
  await startRide(page, true);
  await page.locator('#phoneMenu').tap();
  await page.locator('#openGlitchReport').waitFor({ state: 'visible' });
  await page.locator('#openGlitchReport').tap();
  await page.locator('#glitchReportModal').waitFor({ state: 'visible' });
  await page.locator('#saveGlitchBtn').tap();
  await page.locator('#glitchReportModal').waitFor({ state: 'hidden' });
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('palwal-glitches-v1') || '[]'));
  assert.equal(stored.length, 1);
  assert.equal(stored[0].viewport.width, 844);
});
