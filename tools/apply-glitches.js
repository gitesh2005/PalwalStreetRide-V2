import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { listGlitchReports } from './glitch-report-store.js';

const DAY_INDEX = { Day: 0, Sunset: 1, Night: 2 };

function summarizeCause(entry, matchedIssues, flickerBytes) {
 const causes = [];
 const note = (entry.note || '').trim();
 if (flickerBytes > 0) {
  causes.push(`Pixel flicker detected between consecutive renders (${flickerBytes} byte delta) — likely coplanar overlapping geometry or ground pad.`);
 }
 const byKind = new Map();
 for (const issue of matchedIssues) {
  const list = byKind.get(issue.kind) || [];
  list.push(issue);
  byKind.set(issue.kind, list);
 }
 for (const [kind, list] of byKind.entries()) {
  const ids = [...new Set(list.map(item => item.id))].slice(0, 6).join(', ');
  causes.push(`${kind} (${list.length}x): ${list[0].msg} [objects: ${ids}]`);
 }
 if (note && causes.length === 0) {
  const ids = (entry.nearestObjects || []).slice(0, 5).map(o => o.id).join(', ');
  causes.push(`User note "${note}" with zero automated validator hits; inspect nearest objects [${ids || 'none'}].`);
 }
 if (causes.length === 0) {
  causes.push('No validator issues or pixel flicker detected near reported pose.');
 }
 return causes;
}

async function main() {
 const archived = process.argv[2] ? [] : await listGlitchReports();
 const candidates = [process.argv[2] || 'glitches.json', ...(!process.argv[2] ? ['glitches (1).json'] : [])];
 const reportPath = candidates.map(p => path.resolve(p)).find(p => existsSync(p));
 if (process.argv[2] && !reportPath) throw new Error('Glitch report file not found: ' + process.argv[2]);
 const raw = archived.length ? archived.filter(report => report.status === 'open') :
  reportPath ? JSON.parse((await readFile(reportPath, 'utf8')).replace(/^\uFEFF/, '')) : [];
 const reportName = archived.length ? 'glitch-reports/' : reportPath ? path.basename(reportPath) : 'glitch-reports/';
 const entries = Array.isArray(raw) ? raw : Array.isArray(raw?.entries) ? raw.entries : raw?.vehicle ? [raw] : [];
 if (entries.length === 0) {
  console.log('No open glitch reports found.');
  await writeFile('GLITCHES.md', '# Glitch Analysis Report\n\nNo open glitch reports found.\n');
  return;
 }

 const server = await createServer({ server: { host: '127.0.0.1', port: 0, strictPort: true } });
 await server.listen();
 const port = server.httpServer.address().port;
 const url = `http://127.0.0.1:${port}/`;

 const channel = process.env.PLAYWRIGHT_CHANNEL || (process.platform === 'win32' ? 'chrome' : undefined);
 const browser = await chromium.launch({ channel, args: ['--enable-unsafe-swiftshader'] });
 const context = await browser.newContext({ baseURL: url, viewport: { width: 1280, height: 720 } });
 const page = await context.newPage();

 try {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.locator('#loadingScreen').waitFor({ state: 'hidden' });
  await page.locator('#action').click();
  await page.locator('#overlay').waitFor({ state: 'hidden' });
  await page.locator('canvas#view').waitFor({ state: 'visible' });

  const results = [];
  for (let i = 0; i < entries.length; i++) {
   const entry = entries[i];
   const vpW = Math.max(320, Math.min(1920, Number(entry.viewport?.width) || 1280));
   const vpH = Math.max(240, Math.min(1200, Number(entry.viewport?.height) || 720));
   await page.setViewportSize({ width: vpW, height: vpH });

   const evalData = await page.evaluate(async ({ item, dayTarget }) => {
    const { p1, cameraState } = await import('/src/simulation.js');
    const { gameState } = await import('/src/state.js');
    const { prepareVehicleCells } = await import('/src/collision.js');
    const { advanceLight, cycleDay, follow, districtCell, cellKey, cellSize, cellX, networkRoads, roadHeight } = await import('/src/world.js');
    const { renderStats } = await import('/src/perf.js');
    const { validateDistrictCell } = await import('/src/glitch-validator.js');
    const { validateRailway } = await import('/src/railway.js');
    const { COLONY, FEATURES } = await import('/src/config.js');

    if (Number.isInteger(dayTarget)) {
     let guard = 0;
     while (gameState.dayIndex !== dayTarget && guard++ < 5) cycleDay();
     advanceLight(10);
     gameState.skyDirty = true;
    }

    const vx = Number(item.vehicle?.position?.[0] ?? 0);
    const vz = Number(item.vehicle?.position?.[2] ?? 0);
    const heading = Number(item.vehicle?.heading ?? 0);
    gameState.walking = item.vehicle?.type === 'foot';
    if (gameState.walking) {
     gameState.walkX = vx;
     gameState.walkZ = vz;
     gameState.walkYaw = heading;
    } else {
     p1.x = vx;
     p1.z = vz;
     p1.heading = heading;
     p1.velocity = 0;
     p1.steer = 0;
    }
    prepareVehicleCells(vx, vz);
    follow(1);

    if (item.camera?.position && item.camera?.lookAt) {
     gameState.mode = 'photo';
     cameraState.x = item.camera.position[0];
     cameraState.y = item.camera.position[1];
     cameraState.z = item.camera.position[2];
     cameraState.tx = item.camera.lookAt[0];
     cameraState.ty = item.camera.lookAt[1];
     cameraState.tz = item.camera.lookAt[2];
     cameraState.roll = Number(item.camera.roll || 0);
    }

    gameState.renderWorld();
    await new Promise(resolve => {
     const deadline = performance.now() + 5000;
     function step() {
      gameState.renderWorld();
      if (renderStats.pendingChunks === 0 || performance.now() > deadline) resolve();
      else requestAnimationFrame(step);
     }
     requestAnimationFrame(step);
    });

    const cx0 = cellX(vx);
    const cz0 = Math.floor(vz / cellSize);
    const roads = [...networkRoads.values()];
    const nearIds = new Set((item.nearestObjects || []).map(o => o.id));
    const issues = [];
    for (let cx = cx0 - 1; cx <= cx0 + 1; cx++) {
     for (let cz = cz0 - 1; cz <= cz0 + 1; cz++) {
      const cell = districtCell(cellKey(cx, cz));
      const cellIssues = validateDistrictCell(cx, cz, cell, cellSize, roads, (x, z) => roadHeight(x, z));
      for (const issue of cellIssues) {
       const obj = (cell.props || []).find(p => (p.id || '') === issue.id)
        || (cell.props || [])[Number(issue.id.split('#')[1])]
        || null;
       const d = obj ? Math.hypot(obj.x - vx, obj.z - vz) : 0;
       if (nearIds.has(issue.id) || d <= 90 || issue.cell === `${cx0},${cz0}`) {
        issues.push(issue);
       }
      }
     }
    }
    if (FEATURES.railway && vx < -250 && vz > 450) {
     for (const msg of validateRailway(roads, COLONY.buildings, [])) {
      issues.push({ kind: 'railway', id: 'railway', district: 'rail', cell: `${cx0},${cz0}`, msg });
     }
    }
    return { issues, pendingChunks: renderStats.pendingChunks, calls: renderStats.calls, triangles: renderStats.triangles };
   }, { item: entry, dayTarget: DAY_INDEX[entry.timeOfDay] });

   await page.waitForTimeout(80);
   await page.evaluate(async () => { (await import('/src/state.js')).gameState.renderWorld(); });
   // Flicker test at the exact re-rendered pose
   const bufA = await page.locator('canvas#view').screenshot();
   await page.evaluate(async () => {
    const { cameraState } = await import('/src/simulation.js');
    const { gameState } = await import('/src/state.js');
    cameraState.x += 0.0005;
    gameState.renderWorld();
    cameraState.x -= 0.0005;
    gameState.renderWorld();
   });
   const bufB = await page.locator('canvas#view').screenshot();
   const flickerBytes = Buffer.compare(bufA, bufB) === 0 ? 0 : Math.abs(bufA.length - bufB.length) + 1;

   await page.evaluate(async () => {
    const { gameState } = await import('/src/state.js');
    gameState.mode = 'ride';
   });

   const causes = summarizeCause(entry, evalData.issues, flickerBytes);
   const record = { index: i + 1, entry, evalData, flickerBytes, causes };
   results.push(record);
   console.log(`[Glitch #${i + 1}] district=${entry.district?.id || 'unknown'} cell=${entry.cellId?.cx},${entry.cellId?.cz} note="${entry.note || ''}"`);
   for (const c of causes) console.log(`  - ${c}`);
  }

  const lines = [
   '# Glitch Analysis Report',
   '',
   `Analyzed ${results.length} entr${results.length === 1 ? 'y' : 'ies'} from \`${reportName}\`.`,
   '',
  ];
  for (const r of results) {
   const e = r.entry;
   lines.push(`## Entry #${r.index} (${e.district?.name || e.district?.id || 'Unknown'} · cell \`${e.cellId?.cx},${e.cellId?.cz}\`)`);
   if (e.id) lines.push(`- **Report ID** \`${e.id}\``);
   lines.push(`- **Timestamp**: ${e.timestamp || 'n/a'} | **Time**: ${e.timeOfDay || 'Day'} | **Quality**: ${e.quality || 'Auto'}`);
   lines.push(`- **Position**: \`${JSON.stringify(e.vehicle?.position || [])}\` | **Note**: ${e.note ? `"${e.note}"` : '_none_'}`);
   lines.push(`- **Render**: drawCalls=${r.evalData.calls}, triangles=${r.evalData.triangles}, flicker=${r.flickerBytes > 0 ? 'YES' : 'none'}`);
   lines.push(`- **Nearest Object IDs**: ${(e.nearestObjects || []).slice(0, 8).map(o => `\`${o.id}\``).join(', ') || '_none_'}`);
   lines.push(`- **Likely Causes**:`);
   for (const c of r.causes) lines.push(`  - ${c}`);
   if (r.evalData.issues.length) {
    lines.push(`- **Validator Matches (${r.evalData.issues.length})**:`);
    for (const iss of r.evalData.issues.slice(0, 12)) {
     lines.push(`  - \`${iss.kind}\` \`${iss.id}\` (${iss.district}, cell \`${iss.cell}\`): ${iss.msg}`);
    }
   }
   lines.push('');
  }
  await writeFile('GLITCHES.md', lines.join('\n'));
  console.log(`Wrote GLITCHES.md (${results.length} entries).`);
 } finally {
  await context.close();
  await browser.close();
  await server.close();
 }
}

main().catch(err => {
 console.error(err);
 process.exitCode = 1;
});
