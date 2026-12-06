import { COLONY, DISTRICTS, FEATURES, GLITCH_REPORTER, WORLD, settings } from './config.js';
import { GLITCH_REPORT_ENDPOINT } from './app-features.js';
import { clearInput } from './input.js';
import { quality } from './rider.js';
import { cameraState, p1 } from './simulation.js';
import { gameState } from './state.js';
import { resume, showToast } from './ui.js';
import { worldVehicles } from './vehicles.js';
import { byId, cellAt, cellKey, cellSize, cellX, districtCell, districtsAvailable, roadHeight, sceneryCells } from './world.js';

let reportButton = null, modal = null, noteInput = null, countLabel = null, returnFocus = null;
let pendingSnapshot = null, scratchCanvas = null, scratchCtx = null;

function readEntries() {
 try {
  const raw = JSON.parse(localStorage.getItem(GLITCH_REPORTER.storageKey) || '[]');
  return Array.isArray(raw) ? raw : [];
 } catch {
  return [];
 }
}

function writeEntries(list) {
 while (list.length > GLITCH_REPORTER.maxEntries) list.shift();
 while (list.length > 0) {
  try {
   localStorage.setItem(GLITCH_REPORTER.storageKey, JSON.stringify(list));
   return true;
  } catch {
   list.shift();
  }
 }
 try { localStorage.removeItem(GLITCH_REPORTER.storageKey); } catch {}
 return false;
}

function round3(n) { return Number((Number(n) || 0).toFixed(3)); }

function captureScreenshot() {
 if (gameState.renderWorld) gameState.renderWorld();
 const canvas = byId('view') || byId('fallback');
 if (!canvas || !canvas.width || !canvas.height) return '';
 try {
  const maxW = GLITCH_REPORTER.maxImageWidth;
  const w = Math.min(maxW, canvas.width);
  const h = Math.max(1, Math.round((canvas.height * w) / canvas.width));
  if (!scratchCanvas) {
   scratchCanvas = document.createElement('canvas');
   scratchCtx = scratchCanvas.getContext('2d');
  }
  scratchCanvas.width = w;
  scratchCanvas.height = h;
  scratchCtx.drawImage(canvas, 0, 0, w, h);
  return scratchCanvas.toDataURL('image/jpeg', GLITCH_REPORTER.jpegQuality);
 } catch {
  return '';
 }
}

function currentDistrict(x, z) {
 if (!districtsAvailable()) return { id: 'osm', name: 'OpenStreetMap' };
 let hit = null, best = Infinity;
 for (const area of DISTRICTS.areas) {
  const d = Math.hypot(x - area.at[0], z - area.at[1]);
  if (d <= DISTRICTS.street.span + 20 && d < best) { best = d; hit = area; }
 }
 return hit ? { id: hit.id, name: hit.name } : { id: 'outskirts', name: 'Palwal Outskirts' };
}

function nearestObjects(vx, vz) {
 const items = [];
 const cx0 = cellX(vx), cz0 = Math.floor(vz / cellSize);
 for (let cx = cx0 - 1; cx <= cx0 + 1; cx++) {
  for (let cz = cz0 - 1; cz <= cz0 + 1; cz++) {
   const key = cellKey(cx, cz);
   const cellLabel = `${cx},${cz}`;
   if (districtsAvailable()) {
    const dc = districtCell(key);
    for (let i = 0; i < dc.props.length; i++) {
     const p = dc.props[i];
     const dist = Math.hypot(p.x - vx, p.z - vz);
     items.push({
      dist,
      id: p.id || `district:${cellLabel}#${i}`,
      type: p.kind || (p.label ? 'sign' : p.shape || 'prop'),
      district: p.district || currentDistrict(p.x, p.z).id,
      cell: cellLabel,
      position: [round3(p.x), round3(p.y), round3(p.z)],
      scale: [round3(p.w), round3(p.h), round3(p.d)],
      rotation: [round3(p.rx), round3(p.ry), round3(p.rz)],
     });
    }
   }
   const sc = sceneryCells.get(key);
   if (sc) {
    for (let i = 0; i < sc.length; i++) {
     const p = sc[i];
     const dist = Math.hypot(p.x - vx, p.z - vz);
     items.push({
      dist,
      id: `scenery:${cellLabel}#${i}`,
      type: p.kind || (p.label ? 'sign' : p.shape || 'scenery'),
      district: 'old',
      cell: cellLabel,
      position: [round3(p.x), round3(p.y), round3(p.z)],
      scale: [round3(p.w), round3(p.h), round3(p.d)],
      rotation: [round3(p.rx), round3(p.ry), round3(p.rz)],
     });
    }
   }
  }
 }
 for (let i = 0; i < COLONY.buildings.length; i++) {
  const b = COLONY.buildings[i];
  const dist = Math.hypot(b.x - vx, b.z - vz);
  if (dist > 140) continue;
  items.push({
   dist,
   id: `building:${i}`,
   type: 'building',
   district: 'old',
   cell: `${cellX(b.x)},${Math.floor(b.z / cellSize)}`,
   position: [round3(b.x), round3((b.y || 0) + b.height / 2), round3(b.z)],
   scale: [round3(b.width), round3(b.height), round3(b.depth)],
   rotation: [0, round3(b.angle || 0), 0],
  });
 }
 for (const v of worldVehicles) {
  if (!v.visible) continue;
  const dist = Math.hypot(v.x - vx, v.z - vz);
  if (dist > 140) continue;
  items.push({
   dist,
   id: `vehicle:${v.vehicleId}`,
   type: v.vehicleType,
   district: currentDistrict(v.x, v.z).id,
   cell: `${cellX(v.x)},${Math.floor(v.z / cellSize)}`,
   position: [round3(v.x), round3(v.y || 0), round3(v.z)],
   scale: [round3(v.spec.halfW * 2), 1.6, round3(v.spec.halfD * 2)],
   rotation: [0, round3(v.heading || 0), 0],
  });
 }
 items.sort((a, b) => a.dist - b.dist);
 return items.slice(0, GLITCH_REPORTER.nearestCount).map(({ dist: _d, ...rest }) => rest);
}

function buildSnapshot() {
 const vx = gameState.walking ? gameState.walkX : p1.x;
 const vz = gameState.walking ? gameState.walkZ : p1.z;
 const vy = roadHeight(vx, vz) + (gameState.walking ? 0 : (p1.stunt?.height || 0));
 const cx = cellX(vx), cz = Math.floor(vz / cellSize);
 return {
  timestamp: new Date().toISOString(),
  screenshot: captureScreenshot(),
  camera: {
   position: [round3(cameraState.x), round3(cameraState.y), round3(cameraState.z)],
   lookAt: [round3(cameraState.tx), round3(cameraState.ty), round3(cameraState.tz)],
   roll: round3(cameraState.roll || 0),
  },
  vehicle: {
   position: [round3(vx), round3(vy), round3(vz)],
   heading: round3(gameState.walking ? gameState.walkYaw : p1.heading),
   type: gameState.walking ? 'foot' : (p1.vehicleType || 'motorcycle'),
   speedKmh: Math.round(Math.abs(gameState.velocity || 0) * 3.6),
  },
  district: currentDistrict(vx, vz),
  cellId: { key: cellAt(vx, vz), cx, cz },
  seed: WORLD.seed,
  timeOfDay: ['Day', 'Sunset', 'Night'][gameState.dayIndex] || 'Day',
  quality: quality.preset || 'Auto',
  viewport: { width: innerWidth, height: innerHeight, dpr: round3(devicePixelRatio) },
  nearestObjects: nearestObjects(vx, vz),
  note: '',
 };
}

function updateModalStatus() {
 if (!countLabel) return;
 const list = readEntries();
 countLabel.textContent = `${list.length} saved`;
}

export function getGlitchReports() {
 return readEntries();
}

export function clearGlitchReports() {
 try { localStorage.removeItem(GLITCH_REPORTER.storageKey); } catch {}
 updateModalStatus();
 showToast('Cleared glitch reports');
}

export function downloadGlitchReport() {
 const list = readEntries();
 const blob = new Blob([JSON.stringify(list, null, 2)], { type: 'application/json' });
 const url = URL.createObjectURL(blob);
 const a = document.createElement('a');
 a.href = url;
 a.download = 'glitches.json';
 document.body.append(a);
 a.click();
 a.remove();
 setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function captureGlitch(note = '') {
 if (!FEATURES.glitchReporter) return null;
 const snap = pendingSnapshot || buildSnapshot();
 pendingSnapshot = null;
 if (FEATURES.glitchReportFolder) {
  snap.id = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
 }
 snap.note = String(note || '').trim();
 const list = readEntries();
 list.push(snap);
 const savedLocally = writeEntries(list);
 updateModalStatus();
 const savedMessage = savedLocally ? `Saved ${list.length}` : 'Glitch report could not be saved';
 if (FEATURES.glitchReportFolder && __GLITCH_REPORT_FOLDER__) {
  fetch(GLITCH_REPORT_ENDPOINT, {
   method: 'POST',
   headers: { 'Content-Type': 'application/json' },
   body: JSON.stringify(snap),
  }).then(response => {
   if (!response.ok) throw new Error('Glitch report folder save failed');
   showToast(`Saved ${savedLocally ? list.length : 'report'} to glitch-reports`);
  }).catch(() => showToast(savedLocally ? 'Saved in browser. Report folder unavailable.' : savedMessage));
 } else showToast(savedMessage);
 return snap;
}

function closeModal() {
 if (!modal || modal.hidden) return;
 modal.hidden = true;
 pendingSnapshot = null;
 byId('hud').inert = false;
 if (gameState.mode === 'glitch') resume();
 if (returnFocus?.getClientRects().length) returnFocus.focus();
}

export function openGlitchModal() {
 if (!FEATURES.glitchReporter || !modal || !['ride', 'pause', 'photo'].includes(gameState.mode)) return;
 pendingSnapshot = buildSnapshot();
 returnFocus = document.body.classList.contains('layout-phone') ? byId('phoneMenu') : reportButton;
 clearInput();
 if (gameState.mode === 'ride') gameState.mode = 'glitch';
 byId('hud').inert = true;
 noteInput.value = '';
 updateModalStatus();
 modal.hidden = false;
 noteInput.focus();
}

export function syncGlitchControl() {
 if (reportButton) {
  reportButton.hidden = !FEATURES.glitchReporter || !settings.developerGlitchReport;
 }
}

export function setupGlitchReporter() {
 if (!FEATURES.glitchReporter) return;
 modal = byId('glitchReportModal');
 noteInput = byId('glitchNoteInput');
 countLabel = byId('glitchReportCount');
 if (!modal || !noteInput) return;

 reportButton = document.createElement('button');
 reportButton.id = 'openGlitchReport';
 reportButton.type = 'button';
 reportButton.textContent = 'Report glitch';
 reportButton.title = 'Save glitch report (F7)';
 byId('rideTools').append(reportButton);
 reportButton.onclick = openGlitchModal;

 const chips = byId('glitchNoteChips');
 if (chips) {
  for (const label of GLITCH_REPORTER.notes) {
   const chip = document.createElement('button');
   chip.type = 'button';
   chip.className = 'btn-secondary';
   chip.textContent = label;
   chip.onclick = () => {
    noteInput.value = noteInput.value ? `${noteInput.value}, ${label}` : label;
    noteInput.focus();
   };
   chips.append(chip);
  }
 }

 byId('saveGlitchBtn').onclick = () => {
  captureGlitch(noteInput.value);
  closeModal();
 };
 byId('downloadGlitchBtn').onclick = downloadGlitchReport;
 byId('clearGlitchBtn').onclick = clearGlitchReports;
 byId('closeGlitchBtn').onclick = closeModal;

 modal.addEventListener('keydown', event => {
  event.stopPropagation();
  if (event.key === 'Escape') { event.preventDefault(); closeModal(); }
  else if (event.key === 'Enter' && event.target === noteInput) {
   event.preventDefault(); captureGlitch(noteInput.value); closeModal();
  }
 });

 syncGlitchControl();
}
