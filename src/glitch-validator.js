import { COLONY, DISTRICTS, FEATURES, RAILWAY, SAFETY_RULES, WORLD } from './config.js';
import { nearestOnRailway, validateRailway, validateRailwayCells } from './railway.js';

function segDistSq(px, pz, ax, az, bx, bz) {
 const dx = bx - ax, dz = bz - az, lenSq = dx * dx + dz * dz || 1;
 const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / lenSq));
 const qx = ax + dx * t, qz = az + dz * t;
 const ex = px - qx, ez = pz - qz;
 return { distSq: ex * ex + ez * ez, t };
}

function boxesOverlapXZ(a, b, tol = 0.04) {
 const ca = Math.cos(a.ry || 0), sa = Math.sin(a.ry || 0);
 const cb = Math.cos(b.ry || 0), sb = Math.sin(b.ry || 0);
 const dx = b.x - a.x, dz = b.z - a.z;
 const axes = [
  [ca, -sa], [sa, ca],
  [cb, -sb], [sb, cb],
 ];
 const ahw = a.w / 2, ahd = a.d / 2, bhw = b.w / 2, bhd = b.d / 2;
 for (const [ax, az] of axes) {
  const ra = Math.abs(ax * ca - az * sa) * ahw + Math.abs(ax * sa + az * ca) * ahd;
  const rb = Math.abs(ax * cb - az * sb) * bhw + Math.abs(ax * sb + az * cb) * bhd;
  if (Math.abs(dx * ax + dz * az) >= ra + rb - tol) return false;
 }
 return true;
}

export function pointRoadDistance(x, z, roads, heightFn = null) {
 let best = Infinity, bestRoad = null;
 for (const road of roads) {
  const nodes = road.nodes;
  if (!nodes || nodes.length < 2) continue;
  for (let i = 1; i < nodes.length; i++) {
   const a = nodes[i - 1], b = nodes[i];
   const { distSq } = segDistSq(x, z, a.x, a.z, b.x, b.z);
   const margin = Math.sqrt(distSq) - (road.width / 2);
   if (margin < best) {
    best = margin;
    bestRoad = road;
   }
  }
 }
 return { clearance: best, road: bestRoad, groundY: heightFn ? heightFn(x, z) : 0 };
}

export function validateDistrictCell(cx, cz, cell, cellSize, roads, heightFn = null) {
 const issues = [];
 const props = cell?.props || [];
 const solids = cell?.solids || [];
 const cellLabel = `${cx},${cz}`;

 const horiz = [];
 for (let i = 0; i < props.length; i++) {
  const p = props[i];
  const id = p.id || `district:${cellLabel}#${i}`;
  const district = p.district || 'unknown';

  // 1. Finite & scale sanity
  for (const k of ['x', 'y', 'z', 'w', 'h', 'd', 'rx', 'ry', 'rz']) {
   if (!Number.isFinite(p[k])) {
    issues.push({ kind: 'sanity', id, district, cell: cellLabel, msg: `Non-finite ${k}=${p[k]}` });
   }
  }
  const kind = p.kind || (p.label ? 'sign' : p.isRoadStrip ? 'road' : p.isMarking ? 'marking' : p.shape === 'leaf' ? 'tree' : 'prop');
  const range = SAFETY_RULES.scaleRanges[kind] || SAFETY_RULES.scaleRanges.prop;
  if (p.w < range[0] || p.h < range[0] || p.d < range[0]) {
   issues.push({ kind: 'scale', id, district, cell: cellLabel, msg: `Degenerate ${kind} scale [${p.w},${p.h},${p.d}]` });
  }
  if (!p.groundPad && (p.w > range[1] || p.h > range[1] || p.d > range[1])) {
   issues.push({ kind: 'scale', id, district, cell: cellLabel, msg: `Oversized ${kind} [${p.w},${p.h},${p.d}]` });
  }

  // 2. Pitch / roll check: ONLY ramps and roofs may have pitch or roll
  const hasTilt = Math.abs(p.rx || 0) > 0.001 || Math.abs(p.rz || 0) > 0.001;
  if (hasTilt && !p.isRamp && !p.isRoof) {
   issues.push({ kind: 'tilt', id, district, cell: cellLabel, msg: `Unexpected tilt rx=${p.rx} rz=${p.rz}` });
  }

  // 3. Ground placement (floating/sunken) for ground-based items
  if (p.groundBase) {
   const gY = heightFn ? heightFn(p.x, p.z) : 0;
   const bottom = p.y - p.h / 2;
   if (bottom - gY > 0.12) {
    issues.push({ kind: 'floating', id, district, cell: cellLabel, msg: `Floating ${(bottom - gY).toFixed(3)}m above ground` });
   } else if (bottom - gY < -0.25) {
    issues.push({ kind: 'sunken', id, district, cell: cellLabel, msg: `Sunken ${(gY - bottom).toFixed(3)}m below ground` });
   }
  }

  // 4. Road overlap check for non-road, non-overhead props
  if (p.roadClear && roads.length) {
   const ext = Math.hypot(p.w, p.d) / 2;
   const { clearance, road } = pointRoadDistance(p.x, p.z, roads);
   if (clearance < ext - 0.15) {
    issues.push({ kind: 'road_overlap', id, district, cell: cellLabel, msg: `Overlaps road ${road.id} (clearance ${clearance.toFixed(2)}m < ext ${ext.toFixed(2)}m)` });
   }
  }

  // 5. Marking clipped to road
  if (p.isMarking && roads.length) {
   const { clearance, road } = pointRoadDistance(p.x, p.z, roads);
   if (clearance > 0.1) {
    issues.push({ kind: 'marking_outside_road', id, district, cell: cellLabel, msg: `Marking outside road ${road?.id || '?'} by ${clearance.toFixed(2)}m` });
   }
  }

  // Collect horizontal boxes for coplanar check
  if (p.shape === 'box' && Math.abs(p.rx || 0) < 0.002 && Math.abs(p.rz || 0) < 0.002 && !p.isRoadStrip && !p.groundPad) {
   horiz.push({ p, id, district, top: p.y + p.h / 2, bottom: p.y - p.h / 2 });
  }
 }

 // 6. Coplanar surface detection
 for (let i = 0; i < horiz.length; i++) {
  const a = horiz[i];
  for (let j = i + 1; j < horiz.length; j++) {
   const b = horiz[j];
   if (Math.abs(a.top - b.top) < 0.002 && boxesOverlapXZ(a.p, b.p, 0.04)) {
    issues.push({
     kind: 'coplanar',
     id: `${a.id}~${b.id}`,
     district: a.district,
     cell: cellLabel,
     msg: `Coplanar top y=${a.top.toFixed(3)} between ${a.p.kind || a.p.shape} and ${b.p.kind || b.p.shape}`,
    });
   }
  }
 }

 // 7. Collision solids must not block roads (except divided arterial central median)
 for (let i = 0; i < solids.length; i++) {
  const s = solids[i];
  if (s.isMedian || s.top - s.bottom <= 0.25) continue;
  const { clearance, road } = pointRoadDistance(s.x, s.z, roads);
  const ext = Math.min(s.w, s.d) / 2;
  if (clearance < -0.25 && !(road?.grade && s.top < 1)) {
   // Bridge piers sit under elevated decks (height > 2m); only flag street-level solids on road decks
   const gY = heightFn ? heightFn(s.x, s.z) : 0;
   if (s.bottom <= gY + 0.5 && s.top >= gY + 0.3 && clearance + ext < 0.1) {
    issues.push({ kind: 'solid_on_road', id: `solid:${cellLabel}#${i}`, district: 'unknown', cell: cellLabel, msg: `Solid blocks road ${road.id} (clearance ${clearance.toFixed(2)}m)` });
   }
  }
 }

 return issues;
}

export function validateWorldGlitches(cells, cellSize, roads, heightFn = null) {
 const issues = [];
 for (const { cx, cz, cell } of cells) {
  issues.push(...validateDistrictCell(cx, cz, cell, cellSize, roads, heightFn));
 }
 if (FEATURES.railway) {
  for (const msg of validateRailway(roads, COLONY.buildings, [])) {
   issues.push({ kind: 'railway', id: 'railway', district: 'rail', cell: '-3,9', msg });
  }
  for (const msg of validateRailwayCells(cells, cellSize)) {
   issues.push({ kind: 'railway_cell', id: 'railway', district: 'rail', cell: '-3,9', msg });
  }
 }
 return issues;
}
