import { buildCells } from './map';
import { createNetwork } from './network';

// Runs the flow (network.ts) on its own thread, so the map never has to wait for it.
export type ToNetwork = {
  open?: boolean[];
  foods?: { x: number; y: number }[];
  sharpness?: number;
  paused?: boolean;
  restart?: boolean;
};
export type FromNetwork = { smell: Uint8Array<ArrayBuffer>; shares: number[]; steps: number };

const network = createNetwork();
const post = postMessage as (message: FromNetwork, transfer: Transferable[]) => void;
let cells: Uint32Array | null = null;
let paused = false;
let steps = 0;

function send() {
  if (!cells) return;
  const smell = network.paint(cells);
  post({ smell, shares: network.bridgeShares(), steps }, [smell.buffer]);
}

addEventListener('message', ({ data }: MessageEvent<ToNetwork>) => {
  if (data.open && data.foods) {
    cells = buildCells(data.open);
    network.setMap(data.open, data.foods);
  }
  if (data.sharpness !== undefined) network.sharpness = data.sharpness;
  if (data.paused !== undefined) paused = data.paused;
  if (data.restart) {
    network.restart();
    steps = 0;
  }
  send();
});

const stepsPerUpdate = 10;
const updateEvery = 160; // milliseconds: slow enough to watch it grow
setInterval(() => {
  if (paused || !cells) return;
  // The first steps take longest, so show what there is when time runs out.
  const start = performance.now();
  for (let i = 0; i < stepsPerUpdate && performance.now() - start < updateEvery; i++) {
    network.step();
    steps++;
  }
  send();
}, updateEvery);
