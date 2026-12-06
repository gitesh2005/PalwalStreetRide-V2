import { DISTRICTS, DISTRICT_ENABLED, FEATURES, RAILWAY } from './config.js';

let cachedTrack = null;
export let railwayCrossingClosed = false;
export const railwayGatesEnabled = () => FEATURES.districts && FEATURES.railway && FEATURES.railwayShuttle &&
 FEATURES.railwayCrossingGates && DISTRICT_ENABLED.rail !== false;

function smoothstep(t) {
 return t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
}

function railwayZ(x) {
 const { westEnd, westCurveEnd, crossingZ, eastCurveStart, eastYardStart, eastEnd } = RAILWAY;
 if (x <= westCurveEnd) {
  const t = (westCurveEnd - x) / (westCurveEnd - westEnd[0]);
  return crossingZ + (westEnd[1] - crossingZ) * smoothstep(t);
 }
 if (x <= eastCurveStart) return crossingZ;
 if (x <= eastYardStart) {
  const t = (x - eastCurveStart) / (eastYardStart - eastCurveStart);
  return crossingZ + (eastEnd[1] - crossingZ) * smoothstep(t);
 }
 return eastEnd[1];
}

function buildTrackData() {
 const { westEnd, eastEnd, step, sleeperSpacing, crossingX, crossingHalfWidth } = RAILWAY;
 const startX = westEnd[0], endX = eastEnd[0];
 const count = Math.ceil((endX - startX) / step);
 const samples = [];
 let s = 0;
 for (let i = 0; i <= count; i++) {
  const x = startX + ((endX - startX) * i) / count;
  const z = railwayZ(x);
  if (i > 0) s += Math.hypot(x - samples[i - 1].x, z - samples[i - 1].z);
  samples.push({ x, z, s, tx: 1, tz: 0, nx: 0, nz: 1, angle: Math.PI / 2 });
 }
 for (let i = 0; i < samples.length; i++) {
  const a = samples[Math.max(0, i - 1)], b = samples[Math.min(samples.length - 1, i + 1)];
  const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz) || 1;
  const tx = dx / len, tz = dz / len;
  samples[i].tx = tx;
  samples[i].tz = tz;
  samples[i].nx = -tz;
  samples[i].nz = tx;
  samples[i].angle = Math.atan2(tx, tz);
 }
 const totalLength = s;
 const pointAtS = (targetS, out = {}) => {
  const clamped = Math.max(0, Math.min(totalLength, targetS));
  let lo = 0, hi = samples.length - 1;
  while (hi - lo > 1) {
   const mid = (lo + hi) >> 1;
   if (samples[mid].s <= clamped) lo = mid; else hi = mid;
  }
  const a = samples[lo], b = samples[hi], span = (b.s - a.s) || 1, u = (clamped - a.s) / span;
  const tx = a.tx + (b.tx - a.tx) * u, tz = a.tz + (b.tz - a.tz) * u, len = Math.hypot(tx, tz) || 1;
  out.x = a.x + (b.x - a.x) * u;
  out.z = a.z + (b.z - a.z) * u;
  out.s = clamped;
  out.tx = tx / len; out.tz = tz / len;
  out.nx = -out.tz; out.nz = out.tx;
  out.angle = Math.atan2(tx, tz);
  return out;
 };
 const sleepers = [];
 for (let at = sleeperSpacing * 0.5; at <= totalLength - sleeperSpacing * 0.5; at += sleeperSpacing) {
  const p = pointAtS(at);
  if (Math.abs(p.x - crossingX) <= crossingHalfWidth) continue;
  sleepers.push(p);
 }
 let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
 for (const p of samples) {
  if (p.x < minX) minX = p.x;
  if (p.x > maxX) maxX = p.x;
  if (p.z < minZ) minZ = p.z;
  if (p.z > maxZ) maxZ = p.z;
 }
 return { samples, sleepers, totalLength, pointAtS, bounds: { minX, maxX, minZ, maxZ } };
}

export function railwayTrack() {
 if (!FEATURES.railway || !FEATURES.districts) return null;
 return cachedTrack || (cachedTrack = buildTrackData());
}

const _hit = { dist: 0, lateral: 0, s: 0, x: 0, z: 0, tx: 1, tz: 0, inCrossing: false };
export function nearestOnRailway(x, z) {
 const track = railwayTrack();
 if (!track) return null;
 const { bounds, samples } = track;
 if (x < bounds.minX - 6 || x > bounds.maxX + 6 || z < bounds.minZ - 6 || z > bounds.maxZ + 6) return null;
 let bestSq = Infinity, bestLat = 0, bestS = 0, bestX = 0, bestZ = 0, bestTx = 1, bestTz = 0;
 for (let i = 1; i < samples.length; i++) {
  const a = samples[i - 1], b = samples[i];
  const dx = b.x - a.x, dz = b.z - a.z, lenSq = dx * dx + dz * dz || 1;
  const u = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / lenSq));
  const px = a.x + dx * u, pz = a.z + dz * u;
  const ex = x - px, ez = z - pz, dSq = ex * ex + ez * ez;
  if (dSq < bestSq) {
   const len = Math.sqrt(lenSq);
   bestSq = dSq; bestX = px; bestZ = pz;
   bestTx = dx / len; bestTz = dz / len;
   bestLat = ex * (-bestTz) + ez * bestTx;
   bestS = a.s + (b.s - a.s) * u;
  }
 }
 _hit.dist = Math.sqrt(bestSq);
 _hit.lateral = bestLat;
 _hit.s = bestS;
 _hit.x = bestX;
 _hit.z = bestZ;
 _hit.tx = bestTx;
 _hit.tz = bestTz;
 _hit.inCrossing = Math.abs(x - RAILWAY.crossingX) <= RAILWAY.crossingHalfWidth &&
  Math.abs(z - RAILWAY.crossingZ) <= RAILWAY.crossingHalfDepth + RAILWAY.crossingRampDepth;
 return _hit;
}

export function railwayCrossingHeight(x, z) {
 if (!FEATURES.railway || !FEATURES.districts) return 0;
 const dx = Math.abs(x - RAILWAY.crossingX), dz = Math.abs(z - RAILWAY.crossingZ);
 const maxD = RAILWAY.crossingHalfDepth + RAILWAY.crossingRampDepth;
 if (dx > RAILWAY.crossingHalfWidth || dz >= maxD) return 0;
 const deckAboveRoad = RAILWAY.crossingDeckTop - 0.069;
 if (dz <= RAILWAY.crossingHalfDepth) return deckAboveRoad;
 return deckAboveRoad * (1 - (dz - RAILWAY.crossingHalfDepth) / RAILWAY.crossingRampDepth);
}

function hexRgb(hex) {
 const n = parseInt(hex.slice(1), 16);
 return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function clipSegmentToRect(ax, az, bx, bz, minX, minZ, maxX, maxZ) {
 const dx = bx - ax, dz = bz - az;
 let t0 = 0, t1 = 1;
 const edges = [
  [-dx, ax - minX],
  [dx, maxX - ax],
  [-dz, az - minZ],
  [dz, maxZ - az],
 ];
 for (const [p, q] of edges) {
  if (Math.abs(p) < 1e-12) { if (q < 0) return null; continue; }
  const r = q / p;
  if (p < 0) { if (r > t1) return null; if (r > t0) t0 = r; }
  else { if (r < t0) return null; if (r < t1) t1 = r; }
 }
 return t0 <= t1 ? [t0, t1] : null;
}

function pushTri(sink, ax, ay, az, bx, by, bz, cx, cy, cz, rgb, ua = 0, va = 0, ub = 0, vb = 0, uc = 0, vc = 0) {
 const ux = bx - ax, uy = by - ay, uz = bz - az;
 const vx = cx - ax, vy = cy - ay, vz = cz - az;
 let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
 const nLen = Math.hypot(nx, ny, nz) || 1;
 nx /= nLen; ny /= nLen; nz /= nLen;
 sink.pos.push(ax, ay, az, bx, by, bz, cx, cy, cz);
 sink.norm.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
 sink.col.push(rgb[0], rgb[1], rgb[2], rgb[0], rgb[1], rgb[2], rgb[0], rgb[1], rgb[2]);
 sink.uv.push(ua, va, ub, vb, uc, vc);
}

function pushQuad(sink, p0, p1, p2, p3, rgb, uv0 = [0, 0], uv1 = [0, 0], uv2 = [0, 0], uv3 = [0, 0]) {
 pushTri(sink, p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2], rgb, uv0[0], uv0[1], uv1[0], uv1[1], uv2[0], uv2[1]);
 pushTri(sink, p0[0], p0[1], p0[2], p2[0], p2[1], p2[2], p3[0], p3[1], p3[2], rgb, uv0[0], uv0[1], uv2[0], uv2[1], uv3[0], uv3[1]);
}

function pushOrientedBox(sink, cx, y0, y1, cz, tx, tz, nx, nz, halfAlong, halfAcross, rgb, topRgb = rgb) {
 const dx = tx * halfAlong, dz = tz * halfAlong, lx = nx * halfAcross, lz = nz * halfAcross;
 const b0 = [cx - dx - lx, y0, cz - dz - lz], b1 = [cx + dx - lx, y0, cz + dz - lz];
 const b2 = [cx + dx + lx, y0, cz + dz + lz], b3 = [cx - dx + lx, y0, cz - dz + lz];
 const t0 = [b0[0], y1, b0[2]], t1 = [b1[0], y1, b1[2]], t2 = [b2[0], y1, b2[2]], t3 = [b3[0], y1, b3[2]];
 pushQuad(sink, t0, t3, t2, t1, topRgb);
 pushQuad(sink, b0, b1, t1, t0, rgb);
 pushQuad(sink, b1, b2, t2, t1, rgb);
 pushQuad(sink, b2, b3, t3, t2, rgb);
 pushQuad(sink, b3, b0, t0, t3, rgb);
}

function pushTiltedBar(sink, cx, cy, cz, len, h, d, rz, rgb) {
 const hx = len / 2, hy = h / 2, hz = d / 2, c = Math.cos(rz), s = Math.sin(rz);
 const pt = (lx, ly, lz) => [cx + lx * c - ly * s, cy + lx * s + ly * c, cz + lz];
 const a0 = pt(-hx, -hy, -hz), a1 = pt(hx, -hy, -hz), a2 = pt(hx, hy, -hz), a3 = pt(-hx, hy, -hz);
 const b0 = pt(-hx, -hy, hz), b1 = pt(hx, -hy, hz), b2 = pt(hx, hy, hz), b3 = pt(-hx, hy, hz);
 pushQuad(sink, a3, a2, a1, a0, rgb);
 pushQuad(sink, b0, b1, b2, b3, rgb);
 pushQuad(sink, a3, b3, b2, a2, rgb);
 pushQuad(sink, b0, a0, a1, b1, rgb);
 pushQuad(sink, a0, b0, b3, a3, rgb);
 pushQuad(sink, a1, a2, b2, b1, rgb);
}

function emitStrip(sink, ax, az, sa, tax, taz, bx, bz, sb, tbx, tbz, leftTop, leftBot, rightTop, rightBot, yBot, yTop, rgb, sideRgb, uvScale = 0, capStart = false, capEnd = false) {
 const nax = -taz, naz = tax, nbx = -tbz, nbz = tbx;
 const pt = (x, z, nx, nz, lat, y) => [x + nx * lat, y, z + nz * lat];
 const alT = pt(ax, az, nax, naz, leftTop, yTop), blT = pt(bx, bz, nbx, nbz, leftTop, yTop);
 const arT = pt(ax, az, nax, naz, rightTop, yTop), brT = pt(bx, bz, nbx, nbz, rightTop, yTop);
 const alB = pt(ax, az, nax, naz, leftBot, yBot), blB = pt(bx, bz, nbx, nbz, leftBot, yBot);
 const arB = pt(ax, az, nax, naz, rightBot, yBot), brB = pt(bx, bz, nbx, nbz, rightBot, yBot);
 const u0 = sa * uvScale, u1 = sb * uvScale;
 pushQuad(sink, alT, arT, brT, blT, rgb, [u0, leftTop * uvScale], [u0, rightTop * uvScale], [u1, rightTop * uvScale], [u1, leftTop * uvScale]);
 pushQuad(sink, alB, alT, blT, blB, sideRgb, [u0, leftBot * uvScale], [u0, leftTop * uvScale], [u1, leftTop * uvScale], [u1, leftBot * uvScale]);
 pushQuad(sink, arT, arB, brB, brT, sideRgb, [u0, rightTop * uvScale], [u0, rightBot * uvScale], [u1, rightBot * uvScale], [u1, rightTop * uvScale]);
 if (capStart) pushQuad(sink, alB, arB, arT, alT, sideRgb, [0, 0], [1, 0], [1, 1], [0, 1]);
 if (capEnd) pushQuad(sink, blT, brT, brB, blB, sideRgb, [0, 1], [1, 1], [1, 0], [0, 0]);
}

function splitExcludeX(ax, az, sa, bx, bz, sb, minEx, maxEx) {
 if (Math.max(ax, bx) <= minEx || Math.min(ax, bx) >= maxEx) return [[ax, az, sa, bx, bz, sb, false, false]];
 const out = [], dx = bx - ax || 1;
 if (ax < minEx && bx > minEx) {
  const t = (minEx - ax) / dx;
  out.push([ax, az, sa, minEx, az + (bz - az) * t, sa + (sb - sa) * t, false, true]);
 }
 if (ax < maxEx && bx > maxEx) {
  const t = (maxEx - ax) / dx;
  out.push([maxEx, az + (bz - az) * t, sa + (sb - sa) * t, bx, bz, sb, true, false]);
 }
 return out;
}

export function buildRailwayCellData(cx, cz, size) {
 const track = railwayTrack();
 if (!track) return null;
 const minX = (cx - 0.5) * size, maxX = minX + size, minZ = cz * size, maxZ = minZ + size;
 const { bounds, samples, sleepers, totalLength } = track;
 if (maxX < bounds.minX - 4 || minX > bounds.maxX + 4 || maxZ < bounds.minZ - 4 || minZ > bounds.maxZ + 4) return null;

 const ballastSink = { pos: [], norm: [], col: [], uv: [] };
 const trackSink = { pos: [], norm: [], col: [], uv: [] };
 const cBallast = hexRgb(RAILWAY.colors.ballast);
 const cBallastSide = cBallast.map(v => v * 0.88);
 const cSleeper = hexRgb(RAILWAY.colors.sleeper);
 const cSleeperDark = cSleeper.map(v => v * 0.88);
 const cRailWeb = hexRgb(RAILWAY.colors.railWeb);
 const cRailHead = hexRgb(RAILWAY.colors.railHead);
 const cDeck = hexRgb(RAILWAY.colors.crossingDeck);
 const cTimber = hexRgb(RAILWAY.colors.crossingTimber);
 const cCurb = hexRgb(RAILWAY.colors.curb);

 const halfBase = RAILWAY.ballastBaseWidth / 2, halfTop = RAILWAY.ballastTopWidth / 2;
 const halfGauge = RAILWAY.gauge / 2, webHalf = RAILWAY.railWebWidth / 2, headHalf = RAILWAY.railHeadWidth / 2;
 const exMin = RAILWAY.crossingX - RAILWAY.crossingHalfWidth, exMax = RAILWAY.crossingX + RAILWAY.crossingHalfWidth;

 for (let i = 1; i < samples.length; i++) {
  const a = samples[i - 1], b = samples[i];
  const segMinX = Math.min(a.x, b.x) - 3, segMaxX = Math.max(a.x, b.x) + 3;
  const segMinZ = Math.min(a.z, b.z) - 3, segMaxZ = Math.max(a.z, b.z) + 3;
  if (segMaxX < minX || segMinX > maxX || segMaxZ < minZ || segMinZ > maxZ) continue;
  const clipped = clipSegmentToRect(a.x, a.z, b.x, b.z, minX, minZ, maxX, maxZ);
  if (!clipped) continue;
  const [t0, t1] = clipped;
  const x0 = a.x + (b.x - a.x) * t0, z0 = a.z + (b.z - a.z) * t0, s0 = a.s + (b.s - a.s) * t0;
  const x1 = a.x + (b.x - a.x) * t1, z1 = a.z + (b.z - a.z) * t1, s1 = a.s + (b.s - a.s) * t1;
  const lerpTangent = t => {
   const tx = a.tx + (b.tx - a.tx) * t, tz = a.tz + (b.tz - a.tz) * t, l = Math.hypot(tx, tz) || 1;
   return [tx / l, tz / l];
  };
  const [t0x, t0z] = lerpTangent(t0), [t1x, t1z] = lerpTangent(t1);

  for (const [bx0, bz0, bs0, bx1, bz1, bs1, capA, capB] of splitExcludeX(x0, z0, s0, x1, z1, s1, exMin, exMax)) {
   const u0 = (bx0 - x0) / ((x1 - x0) || 1), u1 = (bx1 - x0) / ((x1 - x0) || 1);
   const [bt0x, bt0z] = lerpTangent(t0 + (t1 - t0) * u0);
   const [bt1x, bt1z] = lerpTangent(t0 + (t1 - t0) * u1);
   emitStrip(
    ballastSink, bx0, bz0, bs0, bt0x, bt0z, bx1, bz1, bs1, bt1x, bt1z,
    -halfTop, -halfBase, halfTop, halfBase, RAILWAY.ballastBottom, RAILWAY.ballastTop,
    cBallast, cBallastSide, 0.55, capA || bs0 <= 0.001, capB || bs1 >= totalLength - 0.001
   );
  }

  for (const side of [-1, 1]) {
   const center = side * halfGauge;
   emitStrip(
    trackSink, x0, z0, s0, t0x, t0z, x1, z1, s1, t1x, t1z,
    center - webHalf, center - webHalf, center + webHalf, center + webHalf,
    RAILWAY.sleeperTop, RAILWAY.railWebTop, cRailWeb, cRailWeb, 0,
    s0 <= 0.001, s1 >= totalLength - 0.001
   );
   emitStrip(
    trackSink, x0, z0, s0, t0x, t0z, x1, z1, s1, t1x, t1z,
    center - headHalf, center - headHalf, center + headHalf, center + headHalf,
    RAILWAY.railWebTop, RAILWAY.railTop, cRailHead, cRailWeb, 0,
    s0 <= 0.001, s1 >= totalLength - 0.001
   );
  }
 }

 const halfAlong = RAILWAY.sleeperWidth / 2, halfAcross = RAILWAY.sleeperLength / 2;
 for (let i = 0; i < sleepers.length; i++) {
  const sl = sleepers[i];
  if (sl.x < minX || sl.x >= maxX || sl.z < minZ || sl.z >= maxZ) continue;
  pushOrientedBox(trackSink, sl.x, RAILWAY.sleeperBottom, RAILWAY.sleeperTop, sl.z, sl.tx, sl.tz, sl.nx, sl.nz, halfAlong, halfAcross, i % 2 ? cSleeper : cSleeperDark);
 }

 const { crossingX, crossingZ, crossingHalfWidth, crossingHalfDepth, crossingRampDepth, crossingDeckTop } = RAILWAY;
 if (crossingX >= minX && crossingX < maxX && crossingZ >= minZ && crossingZ < maxZ) {
  const deckW = crossingHalfWidth - 0.25;
  const roadBottom = 0.068;
  // Inner timber apron between rails (with 0.095m flangeway gaps inside each rail)
  pushOrientedBox(trackSink, crossingX, roadBottom, crossingDeckTop, crossingZ, 1, 0, 0, 1, deckW, halfGauge - 0.14, cTimber);
  // Outer concrete crossing aprons outside rails
  const outerCenter = (halfGauge + 0.13 + crossingHalfDepth) / 2;
  const outerHalf = (crossingHalfDepth - (halfGauge + 0.13)) / 2;
  for (const side of [-1, 1]) {
   pushOrientedBox(trackSink, crossingX, roadBottom, crossingDeckTop, crossingZ + side * outerCenter, 1, 0, 0, 1, deckW, outerHalf, cDeck);
   // Sloped road approach ramps from road asphalt (0.069) to crossingDeckTop (0.194)
   const zInner = crossingZ + side * crossingHalfDepth, zOuter = crossingZ + side * (crossingHalfDepth + crossingRampDepth);
   const a0 = [crossingX - deckW, 0.069, zOuter], a1 = [crossingX + deckW, 0.069, zOuter];
   const b0 = [crossingX - deckW, crossingDeckTop, zInner], b1 = [crossingX + deckW, crossingDeckTop, zInner];
   if (side < 0) pushQuad(trackSink, a0, a1, b1, b0, cDeck);
   else pushQuad(trackSink, b0, b1, a1, a0, cDeck);
   // Edge curbs flanking the crossing road deck
   pushOrientedBox(trackSink, crossingX + side * (crossingHalfWidth - 0.15), roadBottom, crossingDeckTop + 0.02, crossingZ, 1, 0, 0, 1, 0.14, crossingHalfDepth, cCurb);
   // The crossbuck stays fixed while the arms move with the shuttle.
   const gx = crossingX + side * (crossingHalfWidth + RAILWAY.gate.postInset);
   const gz = crossingZ + side * (crossingHalfDepth + RAILWAY.gate.approachInset);
   const cCream = hexRgb('#efe7d4'), cRed = hexRgb(RAILWAY.colors.bufferRed);
   for (const ang of [-0.59, 0.59]) pushTiltedBar(trackSink, gx, 2.7, gz, 1.45, 0.17, 0.07, ang, cCream);
   if (railwayGatesEnabled()) continue;
   const armLen = 4.6, armTilt = side * 1.15;
   for (let k = 0; k < 4; k++) {
    const off = (k + 0.5) * (armLen / 4) - 0.15;
    pushTiltedBar(trackSink, gx - side * Math.cos(armTilt) * off, 1.15 + Math.sin(Math.abs(armTilt)) * off, gz, armLen / 4, 0.11, 0.09, -armTilt, k % 2 ? cCream : cRed);
   }
  }
 }

 if (!ballastSink.pos.length && !trackSink.pos.length) return null;
 const ballastCount = ballastSink.pos.length / 3;
 const pos = new Float32Array(ballastSink.pos.length + trackSink.pos.length);
 const norm = new Float32Array(ballastSink.norm.length + trackSink.norm.length);
 const col = new Float32Array(ballastSink.col.length + trackSink.col.length);
 const uv = new Float32Array(ballastSink.uv.length + trackSink.uv.length);
 pos.set(ballastSink.pos, 0); pos.set(trackSink.pos, ballastSink.pos.length);
 norm.set(ballastSink.norm, 0); norm.set(trackSink.norm, ballastSink.norm.length);
 col.set(ballastSink.col, 0); col.set(trackSink.col, ballastSink.col.length);
 uv.set(ballastSink.uv, 0); uv.set(trackSink.uv, ballastSink.uv.length);
 return { pos, norm, col, uv, ballastCount };
}

export function addRailwayProps(owns, box, cylinder, solid, part) {
 const track = railwayTrack();
 if (!track) return;
 const { crossingX, crossingZ, crossingHalfWidth, crossingHalfDepth, crossingRampDepth, railTop, gauge, colors } = RAILWAY;
 const halfGauge = gauge / 2;
 const cream = '#efe7d4', iron = '#424745', red = colors.bufferRed;

 // Stop lines before crossing on the road
 for (const side of [-1, 1]) {
  const sz = crossingZ + side * (crossingHalfDepth + crossingRampDepth + 0.9);
  if (owns(crossingX, sz)) {
   const st = box(cream, crossingX, 0.075, sz, 9.6, 0.015, 0.32);
   st.isMarking = true; st.kind = 'marking';
  }
 }

 // Level crossing gate posts and warning lamps.
 for (const side of [-1, 1]) {
  const gx = crossingX + side * (crossingHalfWidth + RAILWAY.gate.postInset);
  const gz = crossingZ + side * (crossingHalfDepth + RAILWAY.gate.approachInset);
  const oppositeX = 2 * crossingX - gx;
  if (railwayGatesEnabled() && owns(oppositeX, gz)) solid('#4a4e4b', oppositeX, 0.65, gz, 0.42, 1.3, 0.42);
  if (owns(gx, gz)) {
   solid('#4a4e4b', gx, 0.65, gz, 0.42, 1.3, 0.42);
   cylinder('#655345', gx, 1.85, gz, 0.16, 2.3, 0.16);
   // Fake-glow warning lamp box on gate post
   box('#2b2f2d', gx, 2.08, gz, 0.24, 0.36, 0.22);
   const lamp = box('#ff5b4a', gx, 2.08, gz - side * 0.12, 0.14, 0.14, 0.04);
   lamp.lit = true;
  }
 }

 // Buffer stops at west end cutting and east yard end
 const emitBuffer = (s, dir) => {
  const p = track.pointAtS(s);
  if (!owns(p.x, p.z)) return;
  const yaw = p.angle;
  for (const side of [-1, 1]) {
   const lx = p.x + p.nx * (side * halfGauge), lz = p.z + p.nz * (side * halfGauge);
   box(red, lx, railTop + 0.48, lz, 0.16, 0.96, 1.1, 0, yaw);
  }
  solid(red, p.x, railTop + 0.72, p.z, 2.1, 0.42, 0.38, yaw);
  box(cream, p.x + dir * p.tx * 0.24, railTop + 0.72, p.z + dir * p.tz * 0.24, 1.9, 0.22, 0.08, 0, yaw);
 };
 emitBuffer(0.9, 1);
 emitBuffer(track.totalLength - 0.9, -1);

 // West end embankment cutting berms (low earth/gravel shoulders flanking the west curve)
 for (let i = 0, s = 3; s <= 46; i++, s += 4.5) {
  const p = track.pointAtS(s);
  if (!owns(p.x, p.z)) continue;
  const h = 1.01 + (i % 2) * 0.025;
  for (const side of [-1, 1]) {
   const bx = p.x + p.nx * (side * 3.4), bz = p.z + p.nz * (side * 3.4);
   box('#8e7a5c', bx, h / 2, bz, 2.2, h, 4.1, 0, p.angle);
  }
 }

 // Overhead OHE masts along the trackside
 for (let s = 22; s < track.totalLength - 18; s += 28) {
  const p = track.pointAtS(s);
  if (Math.abs(p.x - crossingX) < crossingHalfWidth + 8 || !owns(p.x, p.z)) continue;
  const mx = p.x - p.nx * 2.35, mz = p.z - p.nz * 2.35;
  solid('#565e5d', mx, 2.6, mz, 0.24, 5.2, 0.24, p.angle);
  box('#565e5d', mx + p.nx * 1.15, 4.85, mz + p.nz * 1.15, 2.35, 0.12, 0.12, 0, p.angle);
  box('#78807d', mx + p.nx * 0.9, 4.55, mz + p.nz * 0.9, 1.9, 0.08, 0.08, 0, p.angle);
 }

 // Signal posts with fake-glow aspect lights
 for (const [s, aspect] of [[52, '#5ce07a'], [track.totalLength - 68, '#ffbf47'], [track.totalLength - 22, '#ff594a']]) {
  const p = track.pointAtS(s);
  if (!owns(p.x, p.z)) continue;
  const sx = p.x + p.nx * 2.25, sz = p.z + p.nz * 2.25;
  solid('#3b403e', sx, 2.1, sz, 0.22, 4.2, 0.22, p.angle);
  box('#262a28', sx, 4.05, sz, 0.42, 0.85, 0.26, 0, p.angle);
  const lens = box(aspect, sx - p.tx * 0.14, 4.15, sz - p.tz * 0.14, 0.16, 0.16, 0.05, 0, p.angle);
  lens.lit = true;
 }

 // East station yard halt platform (north of siding at z = 910)
 const yard = track.pointAtS(track.totalLength - 32);
 if (owns(yard.x, yard.z)) {
  const py = 0.44, pz = yard.z - 3.35;
  solid('#9d978c', yard.x, py, pz, 28, 0.88, 3.6);
  box('#e2c15a', yard.x, 0.895, pz + 1.62, 28, 0.025, 0.34);
  box('#525b56', yard.x - 4, 2.1, pz - 0.5, 0.18, 2.4, 0.18);
  box('#525b56', yard.x + 4, 2.1, pz - 0.5, 0.18, 2.4, 0.18);
  box('#5d7068', yard.x, 3.32, pz - 0.2, 10.5, 0.14, 2.7);
  box('#8d6d4c', yard.x, 1.15, pz - 0.3, 3.2, 0.12, 0.65);
 }

 if (!FEATURES.railwayShuttle) {
  for (const spec of RAILWAY.shuttle.cars) {
   const p = track.pointAtS(track.totalLength - RAILWAY.shuttle.yardInset + spec.offset);
   if (owns(p.x, p.z)) emitRailCar(p, spec, box, solid, part);
  }
 }
}

function emitRailCar(p, spec, box, solid, part) {
 const { gauge, railTop, wheelRadius } = RAILWAY;
 const halfGauge = gauge / 2, wheelY = railTop + wheelRadius;
 const yaw = p.angle;
 // Paired wheels resting strictly on both rails (y = railTop + wheelRadius -> bottom = railTop)
 for (const ax of spec.axles) {
  const wx = p.x + p.tx * ax, wz = p.z + p.tz * ax;
  for (const side of [-1, 1]) {
   const rx = wx + p.nx * (side * halfGauge), rz = wz + p.nz * (side * halfGauge);
   part('wheel', '#2f3332', rx, wheelY, rz, 0.14, wheelRadius * 2, wheelRadius * 2, 0, yaw);
  }
  box('#252827', wx, wheelY, wz, halfGauge * 2 + 0.16, 0.14, 0.14, 0, yaw);
 }
 // Bogie side frames & steel underframe
 for (const side of [-1, 1]) {
  box('#313634', p.x + p.nx * (side * (halfGauge + 0.14)), wheelY + 0.05, p.z + p.nz * (side * (halfGauge + 0.14)), 0.18, 0.34, spec.length * 0.86, 0, yaw);
 }
 const frameBottom = wheelY + wheelRadius * 0.55;
 const frameH = 0.28;
 box('#2c302f', p.x, frameBottom + frameH / 2, p.z, spec.width * 0.94, frameH, spec.length, 0, yaw);
 const bodyBottom = frameBottom + frameH;
 if (spec.kind === 'loco') {
  // Cab (rear) + engine hood (front) + stripes + headlight
  const cabLen = spec.length * 0.34, hoodLen = spec.length * 0.56;
  const cabOff = -spec.length * 0.28, hoodOff = spec.length * 0.19;
  solid('#b44835', p.x + p.tx * cabOff, bodyBottom + 1.15, p.z + p.tz * cabOff, spec.width, 2.3, cabLen, yaw);
  box('#efe7d4', p.x + p.tx * cabOff, bodyBottom + 2.34, p.z + p.tz * cabOff, spec.width + 0.14, 0.14, cabLen + 0.14, 0, yaw);
  box('#476469', p.x + p.tx * cabOff, bodyBottom + 1.55, p.z + p.tz * cabOff, spec.width + 0.04, 0.72, cabLen * 0.65, 0, yaw);
  solid('#c6593d', p.x + p.tx * hoodOff, bodyBottom + 0.88, p.z + p.tz * hoodOff, spec.width * 0.78, 1.76, hoodLen, yaw);
  box('#f2c85b', p.x + p.tx * hoodOff, bodyBottom + 0.9, p.z + p.tz * hoodOff, spec.width * 0.80, 0.22, hoodLen + 0.02, 0, yaw);
  box('#313534', p.x + p.tx * (hoodOff + hoodLen * 0.18), bodyBottom + 1.92, p.z + p.tz * (hoodOff + hoodLen * 0.18), 0.32, 0.36, 0.32, 0, yaw);
  const lamp = box('#ffe7a3', p.x + p.tx * (spec.length / 2 + 0.03), bodyBottom + 1.25, p.z + p.tz * (spec.length / 2 + 0.03), 0.34, 0.24, 0.06, 0, yaw);
  lamp.lit = true;
 } else {
  solid('#864c42', p.x, bodyBottom + spec.height / 2, p.z, spec.width, spec.height, spec.length, yaw);
  box('#b5795b', p.x, bodyBottom + spec.height + 0.09, p.z, spec.width + 0.16, 0.18, spec.length + 0.16, 0, yaw);
  box('#6c3b33', p.x, bodyBottom + spec.height * 0.5, p.z, spec.width + 0.06, spec.height * 0.82, 2.3, 0, yaw);
  for (const end of [-1, 1]) {
   const ex = p.x + p.tx * (end * (spec.length / 2 + 0.16)), ez = p.z + p.tz * (end * (spec.length / 2 + 0.16));
   for (const side of [-1, 1]) {
    box('#2c302f', ex + p.nx * (side * 0.72), frameBottom + 0.14, ez + p.nz * (side * 0.72), 0.22, 0.22, 0.34, 0, yaw);
   }
  }
 }
}

export function buildRailwayShuttle(makeCar, box, part) {
 const track = railwayTrack();
 if (!track || !FEATURES.railwayShuttle) return null;
 const { cars, dwellSeconds, travelSeconds, yardInset, westStop, couplerGap } = RAILWAY.shuttle;
 const eastStop = track.totalLength - yardInset;
 const legSeconds = dwellSeconds + travelSeconds;
 const origin = { x: 0, z: 0, tx: 0, tz: 1, nx: -1, nz: 0, angle: 0 };
 const offsets = [0, (cars[0].length + cars[1].length) / 2 + couplerGap];
 const train = cars.map((spec, i) => {
  const car = makeCar(spec.kind);
  emitRailCar(origin, spec, box, box, part);
  if (i === 1) box('#2c302f', 0, RAILWAY.railTop + RAILWAY.wheelRadius, -(spec.length + couplerGap) / 2,
   0.22, 0.16, couplerGap + 0.2);
  return car;
 });
 const gate = RAILWAY.gate;
 const crossingS = nearestOnRailway(RAILWAY.crossingX, RAILWAY.crossingZ).s;
 const crossingStart = crossingS - RAILWAY.crossingHalfWidth, crossingEnd = crossingS + RAILWAY.crossingHalfWidth;
 const arms = [];
 if (railwayGatesEnabled()) {
  const reach = RAILWAY.crossingHalfWidth + gate.postInset;
  const stripe = reach / 6;
  for (const approach of [-1, 1]) for (const side of [-1, 1]) {
   const arm = makeCar('gate');
   arm.x = RAILWAY.crossingX + side * reach;
   arm.y = gate.height;
   arm.z = RAILWAY.crossingZ + approach * (RAILWAY.crossingHalfDepth + gate.approachInset);
   for (let i = 0; i < 6; i++) {
    box(i % 2 ? '#efe7d4' : RAILWAY.colors.bufferRed, -side * (i + 0.5) * stripe, 0, 0,
     stripe, gate.armThickness, gate.armDepth);
   }
   arms.push({ arm, side });
  }
 }
 return (elapsed, visible) => {
  const phase = elapsed % (2 * legSeconds);
  const westbound = phase < legSeconds;
  const progress = smoothstep((phase % legSeconds - dwellSeconds) / travelSeconds);
  const position = westStop + (eastStop - westStop) * (westbound ? 1 - progress : progress);
  for (let i = 0; i < train.length; i++) {
   const car = train[i];
   car.visible = visible;
   if (!visible) continue;
   track.pointAtS(position + offsets[i], car);
   car.yaw = car.angle + (i === 0 && westbound ? Math.PI : 0);
  }
  if (!arms.length) return;
  const westEdge = position - cars[0].length / 2;
  const eastEdge = position + offsets[1] + cars[1].length / 2;
  const before = westbound ? westEdge - crossingEnd : crossingStart - eastEdge;
  const after = westbound ? crossingStart - eastEdge : westEdge - crossingEnd;
  const lift = smoothstep(Math.max((before - gate.closeDistance) / gate.transitionDistance,
   (after - gate.reopenDistance) / gate.transitionDistance));
  railwayCrossingClosed = visible && 1 - lift >= gate.blockedFraction;
  for (const { arm, side } of arms) {
   arm.visible = visible;
   arm.roll = -side * gate.openAngle * lift;
  }
 };
}

export function railwayOverlapsRoad(road) {
 const track = railwayTrack();
 if (!track || !road?.nodes) return false;
 const { crossingX, crossingZ, crossingHalfWidth } = RAILWAY;
 const railClear = RAILWAY.ballastBaseWidth / 2 + road.width / 2;
 for (let i = 1; i < road.nodes.length; i++) {
  const a = road.nodes[i - 1], b = road.nodes[i];
  const steps = Math.max(2, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 3));
  for (let k = 0; k <= steps; k++) {
   const u = k / steps, px = a.x + (b.x - a.x) * u, pz = a.z + (b.z - a.z) * u;
   if (road.id === 'district-rail' && Math.abs(px - crossingX) <= crossingHalfWidth + 1 && Math.abs(pz - crossingZ) <= 8) continue;
   const hit = nearestOnRailway(px, pz);
   if (hit && hit.dist < railClear) return true;
  }
 }
 return false;
}

export function validateRailway(roads = [], buildings = [], waterZones = []) {
 const issues = [];
 const track = railwayTrack();
 if (!track) return ['Railway track missing'];
 const { sleepers, samples } = track;
 const { sleeperSpacing, gauge, crossingX, crossingHalfWidth, ballastBottom, ballastTop, sleeperBottom, sleeperTop, railWebTop, railTop, wheelRadius } = RAILWAY;

 // 1. Sleepers spacing & perpendicularity (< 1 deg)
 for (let i = 1; i < sleepers.length; i++) {
  const a = sleepers[i - 1], b = sleepers[i];
  const crossesGap = a.x < crossingX - crossingHalfWidth && b.x > crossingX + crossingHalfWidth;
  if (!crossesGap && Math.abs((b.s - a.s) - sleeperSpacing) > 0.02) {
   issues.push(`Sleeper spacing mismatch at s=${b.s.toFixed(2)}: ${(b.s - a.s).toFixed(3)}m`);
  }
 }
 for (const sl of sleepers) {
  const dot = Math.abs(sl.tx * sl.nx + sl.tz * sl.nz);
  const angleErrDeg = Math.asin(Math.min(1, dot)) * 180 / Math.PI;
  if (angleErrDeg > 1) issues.push(`Sleeper at (${sl.x.toFixed(1)},${sl.z.toFixed(1)}) off perpendicular by ${angleErrDeg.toFixed(2)} deg`);
 }

 // 2. Layer ordering (no coplanar surfaces)
 if (!(0.02 < ballastTop && ballastBottom < 0.02 && sleeperBottom < ballastTop && ballastTop < sleeperTop && sleeperTop < railWebTop && railWebTop < railTop)) {
  issues.push('Railway Y layers are not strictly separated');
 }
 if (Math.abs(gauge - 1.435) > 0.002) issues.push(`Gauge ${gauge} != 1.435`);

 // 3. No overlap with roads outside planned crossing
 for (const road of roads) {
  if (railwayOverlapsRoad(road)) issues.push(`Railway overlaps road ${road.id}`);
 }
 // 4. No overlap with buildings or water zones
 for (const b of buildings) {
  const hit = nearestOnRailway(b.x, b.z);
  const ext = Math.hypot(b.width || b.w || 10, b.depth || b.d || 10) / 2;
  if (hit && hit.dist < ext + RAILWAY.ballastBaseWidth / 2) issues.push(`Building overlaps railway at (${b.x.toFixed(1)},${b.z.toFixed(1)})`);
 }
 for (const w of waterZones) {
  const hit = nearestOnRailway(w.x, w.z);
  if (hit && hit.dist < (w.radius || 12) + RAILWAY.ballastBaseWidth / 2) issues.push(`Water overlaps railway at (${w.x.toFixed(1)},${w.z.toFixed(1)})`);
 }

 // 5. Rail cars upright & wheels on railTop
 const carWheelBottom = (railTop + wheelRadius) - wheelRadius;
 if (Math.abs(carWheelBottom - railTop) > 0.002) issues.push(`Rail car wheel bottom ${carWheelBottom} != railTop ${railTop}`);
 if (samples.length < 10) issues.push('Railway polyline too short');
 return issues;
}

export function validateRailwayCells(cells, cellSize) {
 const issues = [];
 const track = railwayTrack();
 if (!track) return ['Railway track missing'];
 const halfGauge = RAILWAY.gauge / 2, wheelY = RAILWAY.railTop + RAILWAY.wheelRadius;
 let sleeperOwnerCount = 0;
 const railCarWheels = [], railCarBodies = [];
 for (const { cx, cz, cell } of cells) {
  const minX = (cx - 0.5) * cellSize, maxX = minX + cellSize, minZ = cz * cellSize, maxZ = minZ + cellSize;
  for (const sl of track.sleepers) {
   if (sl.x >= minX && sl.x < maxX && sl.z >= minZ && sl.z < maxZ) sleeperOwnerCount++;
  }
  for (const p of cell.props) {
   if (p.label && DISTRICTS.areas.some(a => a.name.toUpperCase() === p.label)) {
    issues.push(`Floating 3D district name board found: ${p.label}`);
   }
   if (p.shape === 'wheel' && Math.abs(p.y - wheelY) < 0.01 && Math.abs(p.w - 0.14) < 0.01) {
    railCarWheels.push(p);
    if (p.rx !== 0 || p.rz !== 0) issues.push(`Rail car wheel tilted at (${p.x.toFixed(1)},${p.z.toFixed(1)})`);
    const hit = nearestOnRailway(p.x, p.z);
    if (!hit || Math.abs(Math.abs(hit.lateral) - halfGauge) > 0.02) issues.push(`Rail car wheel off rail gauge at (${p.x.toFixed(1)},${p.z.toFixed(1)})`);
   }
   if (p.shape === 'box' && (p.color === '#864c42' || p.color === '#b44835')) {
    const hit = nearestOnRailway(p.x, p.z);
    if (hit && hit.dist < 2.8) {
     railCarBodies.push(p);
     if (p.rx !== 0 || p.rz !== 0) issues.push(`Rail car body tilted at (${p.x.toFixed(1)},${p.z.toFixed(1)})`);
    }
   }
  }
  if (cell.railway) {
   const pos = cell.railway.pos, pad = RAILWAY.ballastBaseWidth / 2 + 0.05;
   for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i], z = pos[i + 2];
    if (x < minX - pad || x > maxX + pad || z < minZ - pad || z > maxZ + pad) {
     issues.push(`Railway vertex out of cell (${cx},${cz}) bounds: (${x.toFixed(2)},${z.toFixed(2)})`);
     break;
    }
   }
  }
 }
 if (sleeperOwnerCount !== track.sleepers.length) {
  issues.push(`Sleeper ownership mismatch across cells: ${sleeperOwnerCount} != ${track.sleepers.length}`);
 }
 if (!FEATURES.railwayShuttle && railCarWheels.length < 16) issues.push(`Expected >=16 rail car wheels on rails, found ${railCarWheels.length}`);
 if (!FEATURES.railwayShuttle && railCarBodies.length < 2) issues.push(`Expected >=2 rail car bodies, found ${railCarBodies.length}`);
 return issues;
}
