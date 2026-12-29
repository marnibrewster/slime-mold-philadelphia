import { bridges } from './bridges';
import { startingFoods } from './foods';
import highways from './highways.json';
import { createSimulation, type Settings } from './gpu';
import {
  bridgeLines, buildCells, buildFood, cityPathData, ground, growingCells, nearestStreet, project,
} from './map';
import type { FromNetwork, ToNetwork } from './network.worker';
import { createView } from './view';
import type { LonLat } from './map';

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

const nameTag = $<HTMLElement>('#name');
let tapped: unknown = null; // the food whose name a finger has brought up
function hideName() {
  nameTag.hidden = true;
  tapped = null;
}

// ---- Zooming and moving around the map ----
let shown = { x: 0, y: 0, unit: 1 }; // the view, in canvas pixels, for the GPU
let size = [1, 1]; // of the canvas
const view = createView($<HTMLElement>('#map'), ({ x, y, unit }, whole) => {
  const { clientWidth: w, clientHeight: h } = overlay;
  const sharp = Math.min(devicePixelRatio, 2);
  shown = { x, y, unit: unit / sharp };
  size = [Math.round(w * sharp), Math.round(h * sharp)];
  hideName(); // the map moved out from under it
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
// Highways are only there to help people find their way; the slime mold can't use them.
const highwayPath = highways
  .map((line) => `M${line.map((at) => project(at as LonLat)).map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join('L')}`)
  .join('');
overlay.append(svg('path', { class: 'highway', d: highwayPath }));

// A small label with the name of what's under the pointer.
function showName(target: Element, text: string) {
  const map = $<HTMLElement>('#map').getBoundingClientRect();
  const at = target.getBoundingClientRect();
  nameTag.textContent = text;
  nameTag.hidden = false;
  // Centered above the target, but always inside the map.
  const half = nameTag.offsetWidth / 2;
  const middle = Math.min(map.width - half - 4, Math.max(half + 4, at.left + at.width / 2 - map.left));
  const above = at.top - map.top - nameTag.offsetHeight - 6;
  nameTag.style.left = `${middle - half}px`;
  nameTag.style.top = `${above > 4 ? above : at.bottom - map.top + 6}px`;
}
let touching = false; // a finger can't hover, so it gets the name first
addEventListener('pointerdown', (event) => (touching = event.pointerType === 'touch'), true);
function nameOnHover(element: Element, text: string) {
  element.addEventListener('pointerenter', () => {
    if (!touching) showName(element, text);
  });
  element.addEventListener('pointerleave', () => {
    if (!touching) hideName();
  });
}
const decks = bridges.map((bridge, n) => {
  const group = svg('g', { class: 'bridge' });
  group.append(svg('line', { class: 'hit', ...bridgeLines[n] }), svg('line', { class: 'deck', ...bridgeLines[n] }));
  group.addEventListener('click', (event) => {
    event.stopPropagation();
    setBridge(n, !open[n]);
  });
  nameOnHover(group, bridge.name);
  overlay.append(group);
  return group;
});

const foodLayer = svg('g', {});
overlay.append(foodLayer);
function drawFoods() {
  foodLayer.replaceChildren(
    ...foods.map((food) => {
      const dot = svg('circle', { class: 'food', cx: food.x, cy: food.y });
      nameOnHover(dot, food.name);
      dot.addEventListener('click', (event) => {
        event.stopPropagation();
        if (touching && tapped !== food) {
          showName(dot, `${food.name} (tap again to remove)`);
          tapped = food;
          return;
        }
        hideName();
        foods = foods.filter((other) => other !== food);
        drawFoods();
        updateMap();
      });
      return dot;
    }),
  );
}

overlay.addEventListener('click', (event) => {
  if (tapped) return hideName(); // a tap elsewhere just puts the name away
  const { x, y } = view.under(event);
  const street = nearestStreet(x, y);
  if (!street) return;
  foods.push({ name: 'Your food', ...street });
  drawFoods();
  updateMap();
});

// ---- The panel ----
$('#info').addEventListener('click', () => {
  const minimized = document.body.classList.toggle('minimized'); // the map grows to fill the space
  $('#info').textContent = minimized ? 'Show info' : 'Minimize';
  $('#info').setAttribute('aria-expanded', String(!minimized));
});
document.querySelectorAll('.fold').forEach((heading) => {
  const section = $<HTMLElement>(`#${heading.getAttribute('aria-controls')}`);
  heading.addEventListener('click', () => {
    section.hidden = !section.hidden;
    heading.setAttribute('aria-expanded', String(!section.hidden)); // also turns the arrow, in style.css
  });
});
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
  // Changing the size wipes the canvas, so do it right before drawing.
  if (canvas.width !== size[0]) canvas.width = size[0];
  if (canvas.height !== size[1]) canvas.height = size[1];
  simulation.draw(settings, shown);
  message.hidden = true;
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

// For poking at it from the browser console while developing.
if (import.meta.env.DEV) {
  Object.assign(window, { living: { flow: () => flow, simulation, settings, open, setBridge, setSteps: (n: number) => (stepsPerFrame = n), cells: () => cells } });
}
