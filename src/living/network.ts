import { bridges } from './bridges';
import { height, KIND, project, width, type LonLat, type Point } from './geo';
import { bridgeAt, cells, streetLines } from './map';

/**
 * WHICH STREETS DOES IT KEEP? Tero's idea, on the street grid. Every block is a
 * tube. Foods take turns pushing flow through the streets to all the others.
 * Tubes that carry flow get thicker, thick tubes carry more, and the rest wither.
 * What's left is the network. The agents in agents.wgsl then follow it.
 */

// ---- The streets as a graph: corners, joined by blocks ----
const corners: Point[] = [];
const cornerNumber = new Map<string, number>();
function corner(at: number[]) {
  const key = at.join();
  let n = cornerNumber.get(key);
  if (n === undefined) {
    n = corners.length;
    cornerNumber.set(key, n);
    corners.push(project(at as LonLat));
  }
  return n;
}

type Block = { a: number; b: number; length: number; points: Point[]; bridge: number }; // bridge -1: dry land
const blocks: Block[] = [];
for (const line of streetLines) {
  const points = line.map((at) => project(at as LonLat));
  let length = 0;
  let bridge = -1;
  let blocked = false;
  for (let i = 1; i < points.length; i++) {
    const p = points[i - 1];
    const q = points[i];
    const piece = Math.hypot(q.x - p.x, q.y - p.y);
    length += piece;
    for (let d = 0; d <= piece; d++) {
      const over = bridgeAt(p.x + ((q.x - p.x) * d) / (piece || 1), p.y + ((q.y - p.y) * d) / (piece || 1));
      if (over === 'blocked') blocked = true;
      else if (over !== null) bridge = over;
    }
  }
  const a = corner(line[0]);
  const b = corner(line[line.length - 1]);
  if (!blocked && a !== b) blocks.push({ a, b, length: Math.max(1, length), points, bridge });
}

const cornerCount = corners.length;
const blockCount = blocks.length;
const from = Int32Array.from(blocks, (e) => e.a);
const to = Int32Array.from(blocks, (e) => e.b);

// The map cells a block covers, worked out the first time it's needed.
const covered: (Int32Array | undefined)[] = [];
function cellsOf(e: number) {
  if (covered[e]) return covered[e];
  const found = new Set<number>();
  const { points } = blocks[e];
  for (let n = 1; n < points.length; n++) {
    const p = points[n - 1];
    const q = points[n];
    const steps = Math.ceil(Math.hypot(q.x - p.x, q.y - p.y)) + 1;
    for (let k = 0; k <= steps; k++) {
      const x = Math.floor(p.x + ((q.x - p.x) * k) / steps);
      const y = Math.floor(p.y + ((q.y - p.y) * k) / steps);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (x + dx > 0 && x + dx < width - 1 && y + dy > 0 && y + dy < height - 1) found.add((y + dy) * width + x + dx);
        }
      }
    }
  }
  return (covered[e] = Int32Array.from(found));
}

export function createNetwork() {
  const usable = new Uint8Array(blockCount);
  const group = new Int32Array(cornerCount); // corners you can walk between share a number
  const strength = new Float64Array(blockCount); // average of flow squared
  const thickness = new Float64Array(blockCount);
  const conductance = new Float64Array(blockCount);
  let foods: { corner: number; pressure: Float64Array }[] = [];
  let turn = 0;

  function updateGroups() {
    const parent = Int32Array.from(corners, (_, i) => i);
    const find = (i: number) => {
      while (parent[i] !== i) i = parent[i] = parent[parent[i]];
      return i;
    };
    for (let e = 0; e < blockCount; e++) if (usable[e]) parent[find(from[e])] = find(to[e]);
    for (let i = 0; i < cornerCount; i++) group[i] = find(i);
  }

  // Finds the pressure at every corner so that flow in equals flow out, except at
  // the foods. (Conjugate gradient: repeated averaging, but with better aim.)
  const [r, z, d, ad, diagonal] = Array.from({ length: 5 }, () => new Float64Array(cornerCount));
  function multiply(x: Float64Array, out: Float64Array) {
    out.fill(0);
    for (let e = 0; e < blockCount; e++) {
      const flow = conductance[e] * (x[from[e]] - x[to[e]]);
      out[from[e]] += flow;
      out[to[e]] -= flow;
    }
  }
  function solve(pressure: Float64Array, push: Float64Array) {
    diagonal.fill(0);
    for (let e = 0; e < blockCount; e++) {
      diagonal[from[e]] += conductance[e];
      diagonal[to[e]] += conductance[e];
    }
    multiply(pressure, ad);
    let rz = 0;
    for (let i = 0; i < cornerCount; i++) {
      r[i] = push[i] - ad[i];
      d[i] = z[i] = diagonal[i] ? r[i] / diagonal[i] : 0;
      rz += r[i] * z[i];
    }
    let rounds = 0;
    for (; rounds < 400; rounds++) {
      multiply(d, ad);
      let dad = 0;
      for (let i = 0; i < cornerCount; i++) dad += d[i] * ad[i];
      if (dad <= 0) break;
      const step = rz / dad;
      let error = 0;
      let next = 0;
      for (let i = 0; i < cornerCount; i++) {
        pressure[i] += step * d[i];
        r[i] -= step * ad[i];
        z[i] = diagonal[i] ? r[i] / diagonal[i] : 0;
        next += r[i] * z[i];
        error += r[i] * r[i];
      }
      if (error < 1e-5) break;
      const keep = next / rz;
      rz = next;
      for (let i = 0; i < cornerCount; i++) d[i] = z[i] + keep * d[i];
    }
    return rounds;
  }

  const push = new Float64Array(cornerCount);
  const network = {
    memory: 0.12, // how quickly tubes change; slower with a lot of food, so every food's turn still counts
    sharpness: 0.6, // higher: fewer, thicker tubes
    thinnest: 0.0003, // no tube disappears completely, so a street can come back

    setMap(open: boolean[], places: Point[]) {
      for (let e = 0; e < blockCount; e++) usable[e] = blocks[e].bridge === -1 || open[blocks[e].bridge] ? 1 : 0;
      updateGroups();
      const size = new Map<number, number>();
      for (const g of group) size.set(g, (size.get(g) ?? 0) + 1);
      // Food that was already there keeps its pressures: a far better first guess than zero.
      const known = new Map(foods.map((food) => [food.corner, food.pressure]));
      foods = places.map((place) => {
        let best = 0;
        let bestDistance = Infinity;
        corners.forEach((c, i) => {
          if (size.get(group[i])! < 200) return; // skip cut-off scraps of street
          const distance = Math.hypot(c.x - place.x, c.y - place.y);
          if (distance < bestDistance) [best, bestDistance] = [i, distance];
        });
        const pressure = known.get(best) ?? new Float64Array(cornerCount);
        known.delete(best); // two foods on one corner each need their own
        return { corner: best, pressure };
      });
    },

    restart() {
      strength.fill(0.0005);
    },

    foodCount: () => foods.length,

    /** One food's turn to push. Returns how many rounds the solver took. */
    step() {
      const memory = Math.min(network.memory, 4 / foods.length);
      if (foods.length < 2) {
        // Nothing to connect, so it all withers.
        for (let e = 0; e < blockCount; e++) strength[e] *= 1 - network.memory;
        return 0;
      }
      const source = foods[turn++ % foods.length];
      const others = foods.filter((f) => f.corner !== source.corner && group[f.corner] === group[source.corner]);
      if (others.length === 0) return 0;
      for (let e = 0; e < blockCount; e++) {
        thickness[e] = usable[e] ? network.thinnest + strength[e] ** network.sharpness : 0;
        conductance[e] = thickness[e] / blocks[e].length;
      }
      push.fill(0);
      push[source.corner] = 1;
      for (const f of others) push[f.corner] -= 1 / others.length;
      const rounds = solve(source.pressure, push);
      for (let e = 0; e < blockCount; e++) {
        const flow = conductance[e] * (source.pressure[from[e]] - source.pressure[to[e]]);
        strength[e] += (flow * flow - strength[e]) * memory;
      }
      return rounds;
    },

    /** Each bridge's share of all the flow over the river, adding up to 1. */
    bridgeShares() {
      const flow = bridges.map(() => 0);
      if (foods.length < 2) return flow; // nothing to connect
      for (let e = 0; e < blockCount; e++) {
        const n = blocks[e].bridge;
        // A bridge can be several blocks end to end, so take the busiest, not the sum.
        if (n >= 0 && usable[e]) flow[n] = Math.max(flow[n], Math.sqrt(strength[e]));
      }
      const total = flow.reduce((sum, f) => sum + f, 0);
      return flow.map((f) => (total ? f / total : 0));
    },

    /** The network as a smell the agents can follow: 0 to 255 in every cell (small numbers, quick to send). */
    paint() {
      const smell = new Uint8Array(cells.length);
      for (let e = 0; e < blockCount; e++) {
        const level = Math.round(255 * Math.min(1, Math.sqrt(Math.sqrt(strength[e]) * 1.5)));
        if (!usable[e] || level < 13) continue;
        for (const i of cellsOf(e)) if (cells[i] & KIND && smell[i] < level) smell[i] = level;
      }
      return smell;
    },

  };
  network.restart();
  return network;
}
