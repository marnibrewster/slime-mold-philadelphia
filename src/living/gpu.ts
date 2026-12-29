import settingsCode from './settings.wgsl?raw';
import agentsCode from './agents.wgsl?raw';
import trailCode from './trail.wgsl?raw';
import drawCode from './draw.wgsl?raw';
import { height, STREET, width } from './map';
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

export async function createSimulation(canvas: HTMLCanvasElement, ground: Uint32Array, streetCells: Uint32Array) {
  const adapter = await navigator.gpu?.requestAdapter();
  if (!adapter) return null;
  const device = await adapter.requestDevice();
  const context = canvas.getContext('webgpu') as GPUCanvasContext | null;
  if (!context) return null;
  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device, format });

  // Memory on the graphics card. The page writes to it only when something changes;
  // the agents and the trail never leave the GPU.
  const { STORAGE, COPY_DST, COPY_SRC, UNIFORM } = GPUBufferUsage;
  const buffer = (size: number, usage: number) => device.createBuffer({ size, usage });
  const settingsBuffer = buffer(80, UNIFORM | COPY_DST);
  const agents = buffer(MAX_AGENTS * 16, STORAGE | COPY_DST);
  const trails = [0, 1].map(() => buffer(cellCount * 4, STORAGE | COPY_DST | COPY_SRC));
  const scent = buffer(Math.ceil(cellCount / 4) * 4, STORAGE | COPY_DST);
  const food = buffer(cellCount * 4, STORAGE | COPY_DST);
  const cells = buffer(cellCount * 4, STORAGE | COPY_DST);
  const groundBuffer = buffer(cellCount * 4, STORAGE | COPY_DST);
  const deposits = buffer(cellCount * 4, STORAGE | COPY_DST);
  const streetList = buffer(streetCells.byteLength, STORAGE | COPY_DST);
  device.queue.writeBuffer(streetList, 0, streetCells as Uint32Array<ArrayBuffer>);
  device.queue.writeBuffer(groundBuffer, 0, ground as Uint32Array<ArrayBuffer>);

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
    trail: bind(trailPipeline, [settingsBuffer, trails[now], trails[1 - now], food, cells, deposits, scent, streetList]),
    draw: bind(drawPipeline, [settingsBuffer, trails[now], cells, groundBuffer]),
  }));

  let turn = 0;
  let stepCount = 0;

  function writeSettings(s: Settings, view: View = { x: 0, y: 0, unit: 1 }) {
    const data = new ArrayBuffer(80);
    new Uint32Array(data, 0, 4).set([width, height, s.agentCount, stepCount]);
    new Float32Array(data, 16, 16).set([
      s.sensorDistance, s.sensorAngle, s.turnAngle, s.speed, s.deposit, s.diffuse,
      s.decay, s.scentStrength, s.foodAmount, s.wander, s.fullness, s.regrowth,
      view.x, view.y, view.unit, 0,
    ]);
    device.queue.writeBuffer(settingsBuffer, 0, data);
  }

  return {
    device,

    setMap(newCells: Uint32Array, newFood: Uint32Array) {
      device.queue.writeBuffer(cells, 0, newCells as Uint32Array<ArrayBuffer>);
      device.queue.writeBuffer(food, 0, newFood as Uint32Array<ArrayBuffer>);
    },

    /** The streets the flow has chosen, for the agents to follow. See network.ts. */
    setScent(newScent: Uint8Array) {
      device.queue.writeBuffer(scent, 0, newScent as Uint8Array<ArrayBuffer>);
    },

    /** Wipe the trail and scatter every agent over the streets. */
    restart(cells: Uint32Array) {
      const data = new Float32Array(MAX_AGENTS * 4);
      for (let n = 0; n < data.length; ) {
        const x = Math.random() * width;
        const y = Math.random() * height;
        if (cells[Math.floor(y) * width + Math.floor(x)] !== STREET) continue;
        data[n] = x;
        data[n + 1] = y;
        data[n + 2] = Math.random() * 2 * Math.PI;
        n += 4;
      }
      device.queue.writeBuffer(agents, 0, data);
      const blank = new Float32Array(cellCount);
      for (const trail of trails) device.queue.writeBuffer(trail, 0, blank);
      stepCount = 0;
    },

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
    },
  };
}
