import cityLimits from '../city-limits.json';
import { bridges } from './bridges';

/**
 * WHERE THINGS ARE. The light part of the map, used by the page itself. The heavy
 * part (map.ts) only runs in the worker, so the page never has to wait for it.
 */
export type LonLat = [number, number];
export type Point = { x: number; y: number };

// All of Philadelphia, with a little room around it.
const west = -75.285;
const east = -74.951;
const south = 39.863;
const north = 40.142;

export const height = 2736;
const lonShrink = Math.cos((((south + north) / 2) * Math.PI) / 180);
const scale = height / (north - south); // cells per degree of latitude (a cell is about 11 meters)
export const width = Math.round((east - west) * lonShrink * scale);

export function project([lon, lat]: LonLat): Point {
  return { x: (lon - west) * lonShrink * scale, y: (north - lat) * scale };
}

/** Lines as SVG path text, skipping points too close together to see. */
export function pathData(lines: number[][][]) {
  let path = '';
  for (const line of lines) {
    let last: Point | null = null;
    line.forEach((at, i) => {
      const p = project(at as LonLat);
      if (last && i < line.length - 1 && Math.hypot(p.x - last.x, p.y - last.y) < 2) return;
      path += `${last ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`;
      last = p;
    });
  }
  return path;
}

export const cityRings = cityLimits.features[0].geometry.coordinates;

// Each bridge as a line on the map, reaching a little onto both banks.
const overlap = 6;
export const bridgeLines = bridges.map((bridge) => {
  const a = project(bridge.west);
  const b = project(bridge.east);
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const ux = ((b.x - a.x) / length) * overlap;
  const uy = ((b.y - a.y) / length) * overlap;
  return { x1: a.x - ux, y1: a.y - uy, x2: b.x + ux, y2: b.y + uy };
});

// What's in a cell, packed into one byte. settings.wgsl reads the same byte on the GPU.
export const KIND = 31; // these bits: 0 wall, 1 street, 2 and up a bridge
export const STREET = 1;
export const FIRST_BRIDGE = 2; // bridge number n is stored as FIRST_BRIDGE + n
export const FOOD = 32;
export const LAND = 64;
export const WATER = 128;

/** The nearest point on a street, or null if there's none close by. */
export function nearestStreet(cells: Uint8Array, { x, y }: Point, farthest = 40) {
  let best: Point | null = null;
  let bestDistance = farthest;
  for (let cy = Math.max(1, Math.floor(y - farthest)); cy < Math.min(height - 1, y + farthest); cy++) {
    for (let cx = Math.max(1, Math.floor(x - farthest)); cx < Math.min(width - 1, x + farthest); cx++) {
      if ((cells[cy * width + cx] & KIND) !== STREET) continue;
      const distance = Math.hypot(cx - x, cy - y);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = { x: cx, y: cy };
      }
    }
  }
  return best;
}
