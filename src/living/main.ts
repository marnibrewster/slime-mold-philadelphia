import { bridges } from './bridges';
import { startingFoods } from './foods';
import { createSimulation, type Settings } from './gpu';
import {
  bridgeLines, buildCells, buildFood, cityPathData, ground, growingCells, nearestStreet, project,
} from './map';
import type { FromNetwork, ToNetwork } from './network.worker';
import { createView } from './view';

// ---- The numbers to play with ----
const settings: Settings = {
  agentCount: 200_000,
  sensorDistance: 12,
  sensorAngle: Math.PI / 5,
  turnAngle: Math.PI / 5,
  speed: 1.2,
  deposit: 0.2,
  diffuse: 0.35,
  decay: 0.94,
  scentStrength: 4,
  foodAmount: 0.6,
  wander: 0.2,
  fullness: 0.8,
  regrowth: 0.004,
};
const foodRadius = 5;
let stepsPerFrame = 2;

// ---- What the visitor can change ----
const open = bridges.map(() => true);
let foods = startingFoods.map((food) => {
  const at = project(food.at);
  return { name: food.name, ...(nearestStreet(at.x, at.y) ?? at) }; // food sits on a street
});
let paused = false;

const $ = <T extends Element>(selector: string) => document.querySelector<T>(selector)!;
const canvas = $<HTMLCanvasElement>('#canvas');
const overlay = $<SVGSVGElement>('#overlay');

// ---- Zooming and moving around the map ----
let shown = { x: 0, y: 0, unit: 1 }; // the view, in canvas pixels, for the GPU
const view = createView($<HTMLElement>('#map'), ({ x, y, unit }, whole) => {
  const { clientWidth: w, clientHeight: h } = overlay;
  const sharp = Math.min(devicePixelRatio, 2);
  if (canvas.width !== Math.round(w * sharp)) canvas.width = Math.round(w * sharp);
  if (canvas.height !== Math.round(h * sharp)) canvas.height = Math.round(h * sharp);
  shown = { x, y, unit: unit / sharp };
  overlay.setAttribute('viewBox', `${x} ${y} ${w * unit} ${h * unit}`);
  overlay.style.setProperty('--unit', String(unit)); // keeps the food dots the same size on screen
  overlay.classList.toggle('whole', whole);
  $<HTMLButtonElement>('#zoom-out').disabled = whole;
  $<HTMLButtonElement>('#zoom-all').disabled = whole;
});
$('#zoom-in').addEventListener('click', () => view.zoom(1.7));
$('#zoom-out').addEventListener('click', () => view.zoom(1 / 1.7));
$('#zoom-all').addEventListener('click', view.showAll);

const message = $<HTMLElement>('#message'); // says "Loading" until the first frame is drawn
const simulation = await createSimulation(canvas, ground, growingCells());
if (!simulation) {
  message.textContent =
    "This page needs WebGPU, which this browser doesn't offer. Try a recent version of Chrome, Edge or Safari.";
}

// Two models together: the flow (network.ts) works out which streets are worth
// keeping, and the agents on the GPU grow along them.
const network = new Worker(new URL('./network.worker.ts', import.meta.url), { type: 'module' });
const tell = (message: ToNetwork) => network.postMessage(message);
let flow: Omit<FromNetwork, 'smell'> = { shares: [], steps: 0 };
network.addEventListener('message', ({ data }: MessageEvent<FromNetwork>) => {
  simulation?.setScent(data.smell);
  flow = { shares: data.shares, steps: data.steps };
  data.shares.forEach((share, n) => {
    rows[n].bar.style.width = `${Math.min(100, share * 200)}%`; // a full bar is half of all the flow
  });
});
let cells = buildCells(open);
function updateMap() {
  cells = buildCells(open);
  tell({ open, foods });
  simulation?.setMap(cells, buildFood(foods, foodRadius));
}

// ---- The map overlay: outline, bridges, food ----
function svg(tag: string, attributes: Record<string, string | number>) {
  const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
  return element;
}

overlay.append(svg('path', { class: 'city', d: cityPathData }));
const decks = bridges.map((bridge, n) => {
  const group = svg('g', { class: 'bridge' });
  const title = svg('title', {});
  title.textContent = bridge.name;
  group.append(title, svg('line', { class: 'hit', ...bridgeLines[n] }), svg('line', { class: 'deck', ...bridgeLines[n] }));
  group.addEventListener('click', (event) => {
    event.stopPropagation();
    setBridge(n, !open[n]);
  });
  overlay.append(group);
  return group;
});

const foodLayer = svg('g', {});
overlay.append(foodLayer);
function drawFoods() {
  foodLayer.replaceChildren(
    ...foods.map((food) => {
      const dot = svg('circle', { class: 'food', cx: food.x, cy: food.y });
      const title = svg('title', {});
      title.textContent = food.name;
      dot.append(title);
      dot.addEventListener('click', (event) => {
        event.stopPropagation();
        foods = foods.filter((other) => other !== food);
        drawFoods();
        updateMap();
      });
      return dot;
    }),
  );
}

overlay.addEventListener('click', (event) => {
  const { x, y } = view.under(event);
  const street = nearestStreet(x, y);
  if (!street) return;
  foods.push({ name: 'Your food', ...street });
  drawFoods();
  updateMap();
});

// ---- The panel ----
const rows = bridges.map((bridge, n) => {
  const row = document.createElement('li');
  row.innerHTML = `<label><input type="checkbox" checked><span class="name"></span><span class="bar" aria-hidden="true"><i></i></span></label>`;
  row.querySelector('.name')!.textContent = bridge.name;
  const checkbox = row.querySelector('input')!;
  checkbox.addEventListener('change', () => setBridge(n, checkbox.checked));
  row.addEventListener('mouseenter', () => decks[n].classList.add('lit'));
  row.addEventListener('mouseleave', () => decks[n].classList.remove('lit'));
  $('#bridges').append(row);
  return { row, checkbox, bar: row.querySelector<HTMLElement>('i')! };
});

function showBridges() {
  open.forEach((isOpen, n) => {
    rows[n].checkbox.checked = isOpen;
    rows[n].row.classList.toggle('closed', !isOpen);
    decks[n].classList.toggle('closed', !isOpen);
  });
  $('#all').textContent = open.some(Boolean) ? 'Close all' : 'Open all';
}
function setBridge(n: number, isOpen: boolean) {
  open[n] = isOpen;
  showBridges();
  updateMap();
}
$('#all').addEventListener('click', () => {
  open.fill(!open.some(Boolean));
  showBridges();
  updateMap();
});

function slider(label: string, min: number, max: number, step: number, value: number, change: (v: number) => void) {
  const wrapper = document.createElement('label');
  wrapper.className = 'slider';
  const input = document.createElement('input');
  Object.assign(input, { type: 'range', min, max, step, value });
  input.addEventListener('input', () => change(input.valueAsNumber));
  wrapper.append(label, input);
  $('#sliders').append(wrapper);
}
slider('How much slime mold', 20_000, 400_000, 20_000, settings.agentCount, (v) => (settings.agentCount = v));
slider('How far ahead it feels', 4, 40, 1, settings.sensorDistance, (v) => (settings.sensorDistance = v));
slider('How few streets it settles for', 0.5, 0.9, 0.01, 0.6, (v) => tell({ sharpness: v }));
slider('Speed', 1, 8, 1, stepsPerFrame, (v) => (stepsPerFrame = v));

$('#pause').addEventListener('click', () => {
  paused = !paused;
  tell({ paused });
  $('#pause').textContent = paused ? 'Play' : 'Pause';
});
$('#restart').addEventListener('click', () => {
  tell({ restart: true });
  simulation?.restart(cells);
});

// ---- Go ----
drawFoods();
showBridges();
updateMap();
simulation?.restart(cells);

function loop() {
  if (!simulation) return;
  if (!paused) for (let i = 0; i < stepsPerFrame; i++) simulation.step(settings);
  simulation.draw(settings, shown);
  message.hidden = true;
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

// For poking at it from the browser console while developing.
if (import.meta.env.DEV) {
  Object.assign(window, { living: { flow: () => flow, simulation, settings, open, setBridge, setSteps: (n: number) => (stepsPerFrame = n), cells: () => cells } });
}
