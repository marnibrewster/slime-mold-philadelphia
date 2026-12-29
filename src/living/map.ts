import cityLimits from '../city-limits.json';
import rivers from '../rivers.json';
import { bridges } from './bridges';
import streetData from './streets.json';

export type LonLat = [number, number];

// All of Philadelphia, with a little room around it.
const west = -75.285;
const east = -74.951;
const south = 39.863;
const north = 40.142;

export const height = 2736;
const lonShrink = Math.cos((((south + north) / 2) * Math.PI) / 180);
const scale = height / (north - south); // cells per degree of latitude (a cell is about 11 meters)
export const width = Math.round((east - west) * lonShrink * scale);

export function project([lon, lat]: LonLat) {
  return { x: (lon - west) * lonShrink * scale, y: (north - lat) * scale };
}

function toPath(rings: number[][][]) {
  const path = new Path2D();
  for (const ring of rings) {
    ring.forEach(([lon, lat], i) => {
      const { x, y } = project([lon, lat]);
      if (i === 0) path.moveTo(x, y);
      else path.lineTo(x, y);
    });
    path.closePath();
  }
  return path;
}

const cityRings = cityLimits.features[0].geometry.coordinates;
const cityPath = toPath(cityRings);
/** The same outline as SVG path text, for the overlay. */
export const cityPathData = cityRings
  .map((ring) => {
    const points = ring.map(([lon, lat]) => project([lon, lat]));
    return `M${points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join('L')}Z`;
  })
  .join('');
const riverPath = toPath(rivers.features.flatMap((f) => f.geometry.coordinates));

// Draw something in black, then read back which cells it covered. For something
// small, pass the box it fits in: reading the whole map takes a while.
function rasterize(
  draw: (ctx: OffscreenCanvasRenderingContext2D) => void,
  box = { x: 0, y: 0, width, height },
) {
  const ctx = new OffscreenCanvas(box.width, box.height).getContext('2d', { willReadFrequently: true })!;
  ctx.translate(-box.x, -box.y);
  draw(ctx);
  const pixels = ctx.getImageData(0, 0, box.width, box.height).data;
  const covered = new Uint8Array(box.width * box.height);
  for (let i = 0; i < covered.length; i++) covered[i] = pixels[i * 4 + 3] > 127 ? 1 : 0;
  return covered;
}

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

export const WALL = 0;
export const STREET = 1;
export const FIRST_BRIDGE = 2; // bridge number n is stored as FIRST_BRIDGE + n

const city = rasterize((ctx) => {
  ctx.fill(cityPath);
  ctx.lineWidth = 8; // some streets run right along the city line; this keeps them in
  ctx.stroke(cityPath);
});
const water = rasterize((ctx) => {
  ctx.fill(riverPath);
  ctx.lineWidth = 2; // seals hairline gaps between the river's pieces
  ctx.stroke(riverPath);
});

export const streetLines: number[][][] = streetData;

// The street grid. The slime mold can only grow here. Streets are drawn about 33
// meters wide, wider than real, so there's room for a trail to form.
const streetWidth = 3;
const streets = rasterize((ctx) => {
  ctx.lineWidth = streetWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const line of streetLines) {
    line.forEach((point, i) => {
      const { x, y } = project(point as LonLat);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
  }
  ctx.stroke();
});

/** The nearest point on a street, or null if there's none close by. */
export function nearestStreet(x: number, y: number, farthest = 40) {
  let best: { x: number; y: number } | null = null;
  let bestDistance = farthest;
  for (let cy = Math.max(1, Math.floor(y - farthest)); cy < Math.min(height - 1, y + farthest); cy++) {
    for (let cx = Math.max(1, Math.floor(x - farthest)); cx < Math.min(width - 1, x + farthest); cx++) {
      const i = cy * width + cx;
      if (!streets[i] || !city[i] || water[i]) continue;
      const distance = Math.hypot(cx - x, cy - y);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = { x: cx, y: cy };
      }
    }
  }
  return best;
}

/** For drawing only: 0 outside the city, 1 land, 2 water. */
export const ground = Uint32Array.from(city, (inside, i) => (water[i] ? 2 : inside));

const bridgeWidth = 7; // about 80 meters: wider than real, so there's room to cross
const bridgeCells = bridgeLines.map((line) => {
  const x = Math.floor(Math.min(line.x1, line.x2)) - bridgeWidth;
  const y = Math.floor(Math.min(line.y1, line.y2)) - bridgeWidth;
  const box = {
    x, y,
    width: Math.ceil(Math.max(line.x1, line.x2)) + bridgeWidth - x,
    height: Math.ceil(Math.max(line.y1, line.y2)) + bridgeWidth - y,
  };
  const covered = rasterize((ctx) => {
    ctx.lineWidth = bridgeWidth;
    ctx.moveTo(line.x1, line.y1);
    ctx.lineTo(line.x2, line.y2);
    ctx.stroke();
  }, box);
  const cells: number[] = [];
  covered.forEach((hit, n) => {
    const i = (y + Math.floor(n / box.width)) * width + x + (n % box.width);
    if (hit && water[i]) cells.push(i);
  });
  return cells;
});

const bridgeNumber = new Int8Array(width * height).fill(-1);
bridgeCells.forEach((list, n) => list.forEach((i) => (bridgeNumber[i] = n)));
/** What a street passes over here: null for land, a bridge's number, or 'blocked' for open water or outside the map. */
export function bridgeAt(x: number, y: number): number | null | 'blocked' {
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  if (cx < 1 || cy < 1 || cx >= width - 1 || cy >= height - 1) return 'blocked';
  const i = cy * width + cx;
  if (water[i]) return bridgeNumber[i] >= 0 ? bridgeNumber[i] : 'blocked';
  return city[i] ? null : 'blocked';
}

/** One number per cell: wall (water and city blocks), street, or which open bridge it belongs to. */
export function buildCells(open: boolean[]) {
  const cells = new Uint32Array(width * height);
  for (let i = 0; i < cells.length; i++) cells[i] = streets[i] && city[i] && !water[i] ? STREET : WALL;
  bridgeCells.forEach((list, n) => {
    if (open[n]) for (const i of list) cells[i] = FIRST_BRIDGE + n;
  });
  // The border is always wall, so nothing has to check for the edge of the map.
  for (let x = 0; x < width; x++) cells[x] = cells[(height - 1) * width + x] = WALL;
  for (let y = 0; y < height; y++) cells[y * width] = cells[y * width + width - 1] = WALL;
  return cells;
}

/** Every cell that can ever hold slime mold: all the streets, and all the bridges, open or not. */
export function growingCells() {
  const list: number[] = [];
  buildCells(bridges.map(() => true)).forEach((cell, i) => {
    if (cell !== WALL) list.push(i);
  });
  return Uint32Array.from(list);
}

/** 1 in the cells that count as food, 0 everywhere else. */
export function buildFood(foods: { x: number; y: number }[], radius: number) {
  const food = new Uint32Array(width * height);
  for (const { x, y } of foods) {
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const cx = Math.round(x) + dx;
        const cy = Math.round(y) + dy;
        if (dx * dx + dy * dy > radius * radius) continue;
        if (cx > 0 && cx < width - 1 && cy > 0 && cy < height - 1) food[cy * width + cx] = 1;
      }
    }
  }
  return food;
}
