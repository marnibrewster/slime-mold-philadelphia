import rivers from '../rivers.json';
import { bridgeLines, cityRings, FIRST_BRIDGE, height, LAND, project, STREET, WATER, width, type LonLat } from './geo';
import streetData from './streets.json';

/**
 * THE GRID: what every cell of the map is. Working this out takes a while, so only
 * the worker imports this file.
 */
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

const cityPath = toPath(cityRings);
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

/** Every cell as one byte: street, bridge or wall, and land or water. See geo.ts. */
export const cells = new Uint8Array(Math.ceil((width * height) / 4) * 4); // the GPU reads it four cells at a time
for (let i = 0; i < width * height; i++) {
  if (water[i]) cells[i] = WATER;
  else if (city[i]) cells[i] = streets[i] ? LAND + STREET : LAND;
}
bridgeCells.forEach((list, n) => {
  for (const i of list) cells[i] = WATER + FIRST_BRIDGE + n;
});
// The border is always wall, so nothing has to check for the edge of the map.
for (let x = 0; x < width; x++) cells[x] = cells[(height - 1) * width + x] = 0;
for (let y = 0; y < height; y++) cells[y * width] = cells[y * width + width - 1] = 0;
