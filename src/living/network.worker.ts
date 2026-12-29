import { KIND } from './geo';
import { cells } from './map';
import { createNetwork } from './network';

// Builds the map and runs the flow (network.ts) on its own thread, so the page never
// has to wait for either.
export type ToNetwork = {
  open?: boolean[];
  foods?: { x: number; y: number }[];
  sharpness?: number;
  paused?: boolean;
  restart?: boolean;
};
export type FromNetwork =
  | { cells: Uint8Array<ArrayBuffer>; streetCells: Uint32Array<ArrayBuffer> } // once, when the map is ready
  | { ghost: Uint8Array<ArrayBuffer> | null } // the network as it was before the last change
  | { smell: Uint8Array<ArrayBuffer>; shares: number[]; steps: number; settled: boolean };

const post = postMessage as (message: FromNetwork, transfer: Transferable[]) => void;

// Every cell that can ever hold slime mold: all the streets, and all the bridges, open or not.
let count = 0;
for (const cell of cells) if (cell & KIND) count++;
const streetCells = new Uint32Array(count);
cells.forEach((cell, i) => {
  if (cell & KIND) streetCells[--count] = i;
});
streetCells.reverse();
const copy = cells.slice();
post({ cells: copy, streetCells }, [copy.buffer, streetCells.buffer]);

const network = createNetwork();
let ready = false;
let paused = false;
let steps = 0;
let sinceChange = 0;
// Steps after a change; by then it has settled, and everything can rest. More food takes longer.
const enough = () => Math.max(3000, network.foodCount() * 60);

function send() {
  if (!ready) return;
  const smell = network.paint();
  post({ smell, shares: network.bridgeShares(), steps, settled: sinceChange >= enough() }, [smell.buffer]);
}

addEventListener('message', ({ data }: MessageEvent<ToNetwork>) => {
  if (data.open && data.foods) {
    // Keep the old network to compare with, unless it had barely started: several quick
    // changes in a row should all be compared with what was there before the first.
    if (ready && sinceChange > 60) {
      const ghost = network.paint();
      post({ ghost }, [ghost.buffer]);
    }
    network.setMap(data.open, data.foods);
    ready = true;
  }
  if (data.sharpness !== undefined) network.sharpness = data.sharpness;
  if (data.paused !== undefined) paused = data.paused;
  else sinceChange = 0;
  if (data.restart) {
    network.restart();
    steps = 0;
    post({ ghost: null }, []);
  }
  send();
});

const stepsPerUpdate = 10;
const updateEvery = 160; // milliseconds: slow enough to watch it grow
setInterval(() => {
  if (paused || !ready || sinceChange >= enough()) return;
  // The first steps take longest, so show what there is when time runs out.
  const start = performance.now();
  for (let i = 0; i < stepsPerUpdate && performance.now() - start < updateEvery; i++) {
    network.step();
    steps++;
    sinceChange++;
  }
  send();
}, updateEvery);
