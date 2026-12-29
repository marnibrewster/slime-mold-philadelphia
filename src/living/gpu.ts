import settingsCode from './settings.wgsl?raw';
import agentsCode from './agents.wgsl?raw';
import trailCode from './trail.wgsl?raw';
import drawCode from './draw.wgsl?raw';
import { FOOD, height, width, type Point } from './geo';
import type { View } from './view';

// TypeScript's built-in types cover WebGPU's objects but not these constants.
declare const GPUBufferUsage: Record<
  'COPY_SRC' | 'COPY_DST' | 'UNIFORM' | 'STORAGE', number
>;

export type Settings = {
  agentCount: number;
  sensorDistance: number;
  sensorAngle: number;
  turnAngle: number;
  speed: number;
  deposit: number;
  diffuse: number;
  decay: number;
  scentStrength: number;
  foodAmount: number;
  wander: number;
  fullness: number;
  regrowth: number;
};

export const MAX_AGENTS = 400_000;
const cellCount = width * height;

export async function createSimulation(
  canvas: HTMLCanvasElement,
  map: Promise<{ cells: Uint8Array<ArrayBuffer>; streetCells: Uint32Array<ArrayBuffer> }>,
) {
  const adapter = await navigator.gpu?.requestAdapter();
  if (!adapter) return null;
  const device = await adapter.requestDevice();
  const context = canvas.getContext('webgpu') as GPUCanvasContext | null;
  if (!context) return null;
  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device, format });

  const { cells: cellBytes, streetCells } = await map;

  // Memory on the graphics card. The page writes to it only when something changes;
  // the agents and the trail never leave the GPU.
  const { STORAGE, COPY_DST, COPY_SRC, UNIFORM } = GPUBufferUsage;
  const buffer = (size: number, usage: number) => device.createBuffer({ size, usage });
  const settingsBuffer = buffer(96, UNIFORM | COPY_DST);
  const agents = buffer(MAX_AGENTS * 16, STORAGE | COPY_DST);
  const trails = [0, 1].map(() => buffer(cellCount * 4, STORAGE | COPY_DST | COPY_SRC));
  const scent = buffer(Math.ceil(cellCount / 4) * 4, STORAGE | COPY_DST);
  const cells = buffer(cellBytes.byteLength, STORAGE | COPY_DST);
  device.queue.writeBuffer(cells, 0, cellBytes);
  const deposits = buffer(cellCount * 4, STORAGE | COPY_DST);
  const ghost = buffer(Math.ceil(cellCount / 4) * 4, STORAGE | COPY_DST);
  const streetList = buffer(streetCells.byteLength, STORAGE | COPY_DST);
  device.queue.writeBuffer(streetList, 0, streetCells);

  const shader = (code: string) => device.createShaderModule({ code: settingsCode + code });
  const agentPipeline = device.createComputePipeline({
    layout: 'auto', compute: { module: shader(agentsCode), entryPoint: 'step' },
  });
  const trailPipeline = device.createComputePipeline({
    layout: 'auto', compute: { module: shader(trailCode), entryPoint: 'step' },
  });
  const drawModule = shader(drawCode);
  const drawPipeline = device.createRenderPipeline({
    layout: 'auto',
    vertex: { module: drawModule, entryPoint: 'corner' },
    fragment: { module: drawModule, entryPoint: 'color', targets: [{ format }] },
  });

  const bind = (pipeline: GPUComputePipeline | GPURenderPipeline, buffers: GPUBuffer[]) =>
    device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: buffers.map((b, binding) => ({ binding, resource: { buffer: b } })),
    });
  // Two trails, taking turns: read one, write the other. Same reason as nextTrail in main.ts.
  const turns = [0, 1].map((now) => ({
    agents: bind(agentPipeline, [settingsBuffer, agents, trails[now], scent, cells, deposits, streetList]),
    trail: bind(trailPipeline, [settingsBuffer, trails[now], trails[1 - now], cells, deposits, scent, streetList]),
    draw: bind(drawPipeline, [settingsBuffer, trails[now], cells, ghost]),
  }));

  let turn = 0;
  let stepCount = 0;
  let closed = 0;
  let showGhost = true;
  let ghostColor = 0;
  let showMold = true;
  let foodCells: number[] = [];
  let waiting = 0; // frames sent to the GPU that aren't finished

  function writeSettings(s: Settings, view: View = { x: 0, y: 0, unit: 1 }) {
    const data = new ArrayBuffer(96);
    new Uint32Array(data, 0, 4).set([width, height, s.agentCount, stepCount]);
    new Float32Array(data, 16, 16).set([
      s.sensorDistance, s.sensorAngle, s.turnAngle, s.speed, s.deposit, s.diffuse,
      s.decay, s.scentStrength, s.foodAmount, s.wander, s.fullness, s.regrowth,
      view.x, view.y, view.unit, showGhost ? 1 : 0,
    ]);
    new Uint32Array(data, 80, 3).set([closed, ghostColor, showMold ? 1 : 0]);
    device.queue.writeBuffer(settingsBuffer, 0, data);
  }

  return {
    device,

    /** The network as it was before the last change, or null for none. */
    setGhost(old: Uint8Array<ArrayBuffer> | null) {
      if (old) return device.queue.writeBuffer(ghost, 0, old);
      const encoder = device.createCommandEncoder();
      encoder.clearBuffer(ghost);
      device.queue.submit([encoder.finish()]);
    },
    showGhost: (show: boolean) => (showGhost = show),
    showMold: (show: boolean) => (showMold = show),
    /** A color like "#5b8fd6". The GPU reads the bytes from the other end, so red goes last. */
    setGhostColor(hex: string) {
      const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
      ghostColor = r | (g << 8) | (b << 16);
    },

    setBridges(open: boolean[]) {
      closed = open.reduce((bits, isOpen, n) => (isOpen ? bits : bits | (1 << n)), 0);
    },

    /** Food changes only a few cells, so send only the rows of the map around them. */
    setFood(foods: Point[], radius: number) {
      const rows = new Set<number>();
      const touch = (i: number) => rows.add(Math.floor(i / width));
      for (const i of foodCells) {
        cellBytes[i] &= ~FOOD;
        touch(i);
      }
      foodCells = [];
      for (const { x, y } of foods) {
        for (let dy = -radius; dy <= radius; dy++) {
          for (let dx = -radius; dx <= radius; dx++) {
            const cx = Math.round(x) + dx;
            const cy = Math.round(y) + dy;
            if (dx * dx + dy * dy > radius * radius || cx < 1 || cy < 1 || cx >= width - 1 || cy >= height - 1) continue;
            const i = cy * width + cx;
            cellBytes[i] |= FOOD;
            foodCells.push(i);
            touch(i);
          }
        }
      }
      for (const row of rows) {
        const start = Math.floor((row * width) / 4) * 4; // the GPU takes four bytes at a time
        const end = Math.min(cellBytes.length, Math.ceil(((row + 1) * width) / 4) * 4);
        device.queue.writeBuffer(cells, start, cellBytes, start, end - start);
      }
    },

    /** The streets the flow has chosen, for the agents to follow. See network.ts. */
    setScent(newScent: Uint8Array) {
      device.queue.writeBuffer(scent, 0, newScent as Uint8Array<ArrayBuffer>);
    },

    /** Wipe everything. Agents all go to the corner of the map, which is wall, so on their
     *  first step they each jump to a random street (agents.wgsl). */
    restart() {
      const encoder = device.createCommandEncoder();
      for (const b of [agents, deposits, ...trails]) encoder.clearBuffer(b);
      device.queue.submit([encoder.finish()]);
      stepCount = 1;
    },

    /** Is the GPU still working on earlier frames? */
    behind: () => waiting > 1,

    step(settings: Settings) {
      writeSettings(settings);
      const encoder = device.createCommandEncoder();
      const pass = encoder.beginComputePass();
      pass.setPipeline(agentPipeline);
      pass.setBindGroup(0, turns[turn].agents);
      pass.dispatchWorkgroups(Math.ceil(settings.agentCount / 64));
      pass.setPipeline(trailPipeline);
      pass.setBindGroup(0, turns[turn].trail);
      pass.dispatchWorkgroups(Math.ceil(streetCells.length / 64));
      pass.end();
      device.queue.submit([encoder.finish()]);
      turn = 1 - turn;
      stepCount++;
    },

    /** view.unit here is map cells per canvas pixel. */
    draw(settings: Settings, view: View) {
      writeSettings(settings, view);
      const encoder = device.createCommandEncoder();
      const pass = encoder.beginRenderPass({
        colorAttachments: [{
          view: context.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store',
        }],
      });
      pass.setPipeline(drawPipeline);
      pass.setBindGroup(0, turns[turn].draw);
      pass.draw(3);
      pass.end();
      device.queue.submit([encoder.finish()]);
      waiting++;
      device.queue.onSubmittedWorkDone().then(() => waiting--);
    },
  };
}
