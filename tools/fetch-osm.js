#!/usr/bin/env node
/**
 * Palwal Street Ride — OpenStreetMap Overpass Downloader & Converter
 * Usage:
 *   1) Fill in CENTER_LAT and CENTER_LON below (or pass --lat=... --lon=...).
 *   2) Run: npm run fetch:osm -- --lat=28.1487 --lon=77.3320
 *   3) Set MAP_SOURCE.mode = 'osm' (or ?map=osm) in src/config.js.
 *
 * Map data (c) OpenStreetMap contributors (ODbL).
 */

'use strict';

import fs from 'node:fs';
import path from 'node:path';
import https from 'node:https';
import { fileURLToPath, pathToFileURL } from 'node:url';

// ======================== USER CONFIG ========================
const CENTER_LAT = null; // <FILL IN> e.g. 28.1487
const CENTER_LON = null; // <FILL IN> e.g. 77.3320
const RADIUS_M = 400;    // Circle radius in metres around centre
// =============================================================

const OUTPUT_PATH = fileURLToPath(new URL('../public/data/colony.json', import.meta.url));
const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';
const USER_AGENT = 'PalwalStreetRide-MapFetcher/1.0 (+https://github.com/gitesh2005/palwal-street-ride)';

const ROAD_WIDTHS = {
  motorway: 12, trunk: 12, primary: 12,
  secondary: 10, tertiary: 9,
  residential: 7, unclassified: 7, living_street: 6.5, road: 7,
  service: 4.8, track: 4.5, footway: 3.2, path: 3, cycleway: 3, pedestrian: 4
};

function parseArgs(argv) {
  const out = {};
  for (const arg of argv.slice(2)) {
    if (arg === '--dry-run') { out.dryRun = true; continue; }
    const m = arg.match(/^--(lat|lon|radius|out)=(.+)$/);
    if (m) out[m[1]] = m[1] === 'out' ? m[2] : Number(m[2]);
  }
  return out;
}

// Equirectangular projection relative to (centerLat, centerLon) -> local [x, z] metres (North = -z, East = +x)
function makeProjector(centerLat, centerLon) {
  const R = 6371000;
  const toRad = Math.PI / 180;
  const cosLat = Math.cos(centerLat * toRad);
  return (lat, lon) => [
    Number(((lon - centerLon) * toRad * R * cosLat).toFixed(2)),
    Number((-(lat - centerLat) * toRad * R).toFixed(2))
  ];
}

// Perpendicular point-to-segment distance for Douglas-Peucker simplification
function perpDist(p, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-9) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / lenSq));
  return Math.hypot(p[0] - (a[0] + dx * t), p[1] - (a[1] + dz * t));
}

function simplifyPolyline(pts, epsilon) {
  if (pts.length <= 2) return pts;
  let maxD = 0, idx = 0;
  const first = pts[0], last = pts[pts.length - 1];
  for (let i = 1; i < pts.length - 1; i++) {
    const d = perpDist(pts[i], first, last);
    if (d > maxD) { maxD = d; idx = i; }
  }
  if (maxD <= epsilon) return [first, last];
  const left = simplifyPolyline(pts.slice(0, idx + 1), epsilon);
  const right = simplifyPolyline(pts.slice(idx), epsilon);
  return left.slice(0, -1).concat(right);
}

// Fit oriented bounding box to a building polygon along its longest edge
function fitBuildingBox(ring, idNum, tags) {
  const pts = ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1]
    ? ring.slice(0, -1) : ring.slice();
  if (pts.length < 3) return null;
  let bestLenSq = 0, bestAng = 0;
  let sx = 0, sz = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    sx += a[0]; sz += a[1];
    const dx = b[0] - a[0], dz = b[1] - a[1], lSq = dx * dx + dz * dz;
    if (lSq > bestLenSq) { bestLenSq = lSq; bestAng = Math.atan2(-dz, dx); }
  }
  const cos = Math.cos(bestAng), sin = Math.sin(bestAng);
  let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
  for (const [x, z] of pts) {
    const u = x * cos - z * sin, v = x * sin + z * cos;
    if (u < minU) minU = u; if (u > maxU) maxU = u;
    if (v < minV) minV = v; if (v > maxV) maxV = v;
  }
  const cu = (minU + maxU) / 2, cv = (minV + maxV) / 2;
  const cx = Number((cu * cos + cv * sin).toFixed(2));
  const cz = Number((-cu * sin + cv * cos).toFixed(2));
  const width = Number(Math.max(3.5, maxU - minU).toFixed(2));
  const depth = Number(Math.max(3.5, maxV - minV).toFixed(2));
  const levels = parseFloat(tags['building:levels']);
  const explicitH = parseFloat(tags.height);
  const floors = Number.isFinite(levels) && levels > 0 ? levels : (2 + (Math.abs(idNum) % 2));
  const height = Number((Number.isFinite(explicitH) && explicitH > 2 ? explicitH : floors * 3.1).toFixed(2));
  return {
    id: 'b_' + idNum,
    x: cx, z: cz, width, depth, height,
    angle: Number(bestAng.toFixed(4)),
    levels: floors,
    name: tags.name || tags['addr:housename'] || ''
  };
}

function postOverpass(query, attempt = 1) {
  return new Promise((resolve, reject) => {
    const body = 'data=' + encodeURIComponent(query);
    const req = https.request(OVERPASS_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'Content-Length': Buffer.byteLength(body),
        'User-Agent': USER_AGENT
      },
      timeout: 30000
    }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        if (res.statusCode === 429 || res.statusCode >= 500) {
          if (attempt < 2) {
            return setTimeout(() => postOverpass(query, attempt + 1).then(resolve, reject), 3000);
          }
          return reject(new Error(`Overpass HTTP ${res.statusCode}: ${text.slice(0, 180)}`));
        }
        if (res.statusCode !== 200) {
          return reject(new Error(`Overpass HTTP ${res.statusCode}: ${text.slice(0, 180)}`));
        }
        try { resolve(JSON.parse(text)); }
        catch (err) { reject(new Error('Invalid JSON from Overpass: ' + err.message)); }
      });
    });
    req.on('timeout', () => { req.destroy(new Error('Overpass request timed out')); });
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

function convertOverpassToColony(osm, centerLat, centerLon, radiusM) {
  const project = makeProjector(centerLat, centerLon);
  const nodes = new Map();
  const ways = [];
  for (const el of osm.elements || []) {
    if (el.type === 'node') nodes.set(el.id, project(el.lat, el.lon));
    else if (el.type === 'way' && Array.isArray(el.nodes) && el.tags) ways.push(el);
  }

  const roads = [];
  const buildings = [];
  const nodeUsage = new Map();

  for (const w of ways) {
    const pts = w.nodes.map(id => nodes.get(id)).filter(Boolean);
    if (pts.length < 2) continue;

    if (w.tags.highway) {
      const simple = simplifyPolyline(pts, 1.2);
      const kind = w.tags.highway;
      const width = ROAD_WIDTHS[kind] || 6.5;
      roads.push({
        id: 'osm_' + w.id,
        kind,
        name: w.tags.name || '',
        width,
        points: simple
      });
      for (const nid of [w.nodes[0], w.nodes[w.nodes.length - 1], ...w.nodes.slice(1, -1)]) {
        const pt = nodes.get(nid);
        if (!pt) continue;
        const key = pt[0].toFixed(1) + ',' + pt[1].toFixed(1);
        const rec = nodeUsage.get(key) || { at: pt, count: 0, maxWidth: width };
        rec.count++;
        if (width > rec.maxWidth) rec.maxWidth = width;
        nodeUsage.set(key, rec);
      }
    } else if (w.tags.building && pts.length >= 3) {
      const simple = simplifyPolyline(pts, 0.4);
      const obb = fitBuildingBox(simple, w.id, w.tags);
      if (obb) buildings.push(obb);
    }
  }

  const junctions = [];
  let jIdx = 0;
  for (const rec of nodeUsage.values()) {
    if (rec.count >= 2) {
      junctions.push({ id: 'osm_j_' + (jIdx++), at: rec.at, radius: Number((rec.maxWidth * 0.72).toFixed(2)) });
    }
  }

  return {
    meta: {
      centerLat,
      centerLon,
      radiusM,
      generatedAt: new Date().toISOString(),
      attribution: 'Map data © OpenStreetMap contributors'
    },
    roads,
    junctions,
    buildings
  };
}

async function main() {
  const args = parseArgs(process.argv);
  const lat = Number.isFinite(args.lat) ? args.lat : CENTER_LAT;
  const lon = Number.isFinite(args.lon) ? args.lon : CENTER_LON;
  const radius = Number.isFinite(args.radius) && args.radius > 0 ? args.radius : RADIUS_M;
  const outPath = args.out ? path.resolve(args.out) : OUTPUT_PATH;

  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    throw new Error('Pass valid decimal coordinates with --lat=.. --lon=...');
  }
  if ('radius' in args && (!Number.isFinite(args.radius) || args.radius <= 0 || args.radius > 1500)) {
    throw new Error('--radius must be greater than 0 and at most 1500 metres.');
  }

  const query = `[out:json][timeout:25];
(
  way["highway"](around:${radius},${lat},${lon});
  way["building"](around:${radius},${lat},${lon});
);
out body;
>;
out skel qt;`;

  if (args.dryRun) {
    console.log(`Dry run: centre ${lat}, ${lon}; radius ${radius} m; output ${outPath}`);
    console.log(query);
    return;
  }

  console.log(`Querying Overpass API around (${lat}, ${lon}) radius=${radius}m ...`);
  const osm = await postOverpass(query);
  const colony = convertOverpassToColony(osm, lat, lon, radius);

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(colony, null, 2), 'utf8');
  console.log(`Wrote ${colony.roads.length} roads, ${colony.junctions.length} junctions, ${colony.buildings.length} buildings to ${outPath}`);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch(err => {
    console.error('fetch-osm failed:', err.message);
    process.exitCode = 1;
  });
}

export { makeProjector, simplifyPolyline, fitBuildingBox, convertOverpassToColony };
