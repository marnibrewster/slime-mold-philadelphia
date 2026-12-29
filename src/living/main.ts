import { bridges } from './bridges';
import { startingFoods } from './foods';
import highways from './highways.json';
import railLines from './rail-lines.json';
import stations from './stations.json';
import { createSimulation, type Settings } from './gpu';
import { bridgeLines, cityRings, nearestStreet, pathData, project, type LonLat } from './geo';
import type { FromNetwork, ToNetwork } from './network.worker';
import { createView } from './view';

// ---- The numbers to play with ----
const settings: Settings = {
  agentCount: 120_000,
  sensorDistance: 12,
  sensorAngle: Math.PI / 5,
  turnAngle: Math.PI / 5,
  speed: 1.2,
  deposit: 0.33,
  diffuse: 0.35,
  decay: 0.94,
  scentStrength: 4,
  foodAmount: 0.6,
  wander: 0.2,
  fullness: 0.8,
  regrowth: 0.004,
};
const foodRadius = 5;
let redraw = true; // something changed, so draw even if nothing grows
let speed = 1; // steps in each 60th of a second

// ---- What the visitor can change ----
const open = bridges.map(() => true);
type Food = { name: string; x: number; y: number; set: string };
let foods: Food[] = []; // filled in when the map is ready
// The groups of food with a checkbox. The rest is what the visitor adds.
const foodSets: Record<string, { name: string; at: number[] }[]> = { picked: startingFoods, ...stations };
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
let moveMap: (() => void) | null = null; // waits for the next frame, so many small moves cost one redraw
const view = createView($<HTMLElement>('#map'), ({ x, y, unit }, whole, { width: w, height: h }) => {
  moveMap = () => {
    const sharp = Math.min(devicePixelRatio, 2);
    shown = { x, y, unit: unit / sharp };
    size = [Math.round(w * sharp), Math.round(h * sharp)];
    if (!nameTag.hidden) hideName(); // the map moved out from under it
    overlay.setAttribute('viewBox', `${x} ${y} ${w * unit} ${h * unit}`);
    overlay.style.setProperty('--unit', String(unit)); // keeps the food dots the same size on screen
    overlay.classList.toggle('whole', whole);
    $<HTMLButtonElement>('#zoom-out').disabled = whole;
    $<HTMLButtonElement>('#zoom-all').disabled = whole;
  };
});
$('#zoom-in').addEventListener('click', () => view.zoom(1.7));
$('#zoom-out').addEventListener('click', () => view.zoom(1 / 1.7));
$('#zoom-all').addEventListener('click', view.showAll);

const message = $<HTMLElement>('#message'); // says "Loading" until the first frame is drawn

// Two models together: the flow (network.ts) works out which streets are worth
// keeping, and the agents on the GPU grow along them. The worker also builds the map.
const network = new Worker(new URL('./network.worker.ts', import.meta.url), { type: 'module' });
const tell = (message: ToNetwork) => network.postMessage(message);
type MapReady = Extract<FromNetwork, { cells: unknown }>;
let mapIsReady: (map: MapReady) => void;
const mapReady = new Promise<MapReady>((resolve) => (mapIsReady = resolve));
let cells: Uint8Array | null = null;
let hasGhost = false; // is there an old network to compare with yet?
let simulation: Awaited<ReturnType<typeof createSimulation>> = null;
let flow = { shares: [] as number[], steps: 0, settled: false };
network.addEventListener('message', ({ data }: MessageEvent<FromNetwork>) => {
  if ('cells' in data) return mapIsReady(data);
  if ('ghost' in data) {
    simulation?.setGhost(data.ghost);
    hasGhost = data.ghost !== null;
    showKey();
    redraw = true;
    return;
  }
  simulation?.setScent(data.smell);
  flow = { shares: data.shares, steps: data.steps, settled: data.settled };
  data.shares.forEach((share, n) => {
    rows[n].bar.style.transform = `scaleX(${share})`; // a full bar is all of the flow
    const percent = share * 100;
    rows[n].percent.textContent = !open[n] ? '' : percent > 0 && percent < 1 ? '<1%' : `${Math.round(percent)}%`;
  });
});
function updateMap() {
  if (!cells) return;
  flow.settled = false;
  tell({ open, foods });
  simulation?.setBridges(open);
  simulation?.setFood(foods, foodRadius);
  redraw = true;
}

// ---- The map overlay: outline, bridges, food ----
function svg(tag: string, attributes: Record<string, string | number>) {
  const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
  return element;
}

overlay.append(svg('path', { class: 'city', d: `${pathData(cityRings)}Z` }));
// Highways are only there to help people find their way; the slime mold can't use them.
overlay.append(svg('path', { class: 'highway', d: pathData(highways) }));
for (const [kind, lines] of Object.entries(railLines)) {
  overlay.append(svg('path', { class: `line ${kind}`, d: pathData(lines) }));
}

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
  overlay.classList.toggle('many', foods.length > 60); // smaller dots, so they don't hide the paths
  overlay.classList.toggle('crowded', foods.length > 200);
  showSets();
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
  const street = cells && nearestStreet(cells, view.under(event));
  if (!street) return;
  foods.push({ name: 'Your food', set: 'yours', ...street });
  reveal('food');
  drawFoods();
  updateMap();
});

// ---- "Select all", the same for the map's layers, food and bridges ----
/** Returns a function that keeps the box up to date: checked for all, a dash for some, empty for none. */
function selectAll(id: string, change: (on: boolean) => void) {
  const box = $<HTMLInputElement>(id);
  box.addEventListener('change', () => change(box.checked));
  return (all: boolean, some: boolean) => {
    box.checked = all;
    box.indeterminate = some && !all;
  };
}

// ---- Groups of food ----
const setBoxes = document.querySelectorAll<HTMLInputElement>('#sets input');
/** Checked when the whole group is on the map, a dash when only part of it is. */
function showSets() {
  setBoxes.forEach((box) => {
    const here = foods.filter((food) => food.set === box.value).length;
    box.checked = here === foodSets[box.value].length;
    box.indeterminate = here > 0 && !box.checked;
  });
  showAllFood([...setBoxes].every((box) => box.checked), foods.length > 0);
  showKey();
}
function changeSet(set: string, add: boolean) {
  foods = foods.filter((food) => food.set !== set);
  if (add && cells) {
    for (const { name, at } of foodSets[set]) {
      const place = project(at as LonLat);
      foods.push({ name, set, ...(nearestStreet(cells, place) ?? place) }); // food sits on a street
    }
  }
}
setBoxes.forEach((box) =>
  box.addEventListener('change', () => {
    if (!cells) return; // still loading: it's read when the map is ready
    changeSet(box.value, box.checked);
    if (box.checked) reveal('food');
    drawFoods();
    updateMap();
  }),
);
const showAllFood = selectAll('#all-food', (on) => {
  setBoxes.forEach((box) => (box.checked = on));
  if (!cells) return; // still loading: the boxes are read when the map is ready
  if (on) setBoxes.forEach((box) => changeSet(box.value, true));
  else foods = []; // the visitor's own food too
  if (on) reveal('food');
  drawFoods();
  updateMap();
});

// ---- The legend, which switches layers on and off ----
const layerBoxes = Object.fromEntries(
  [...document.querySelectorAll<HTMLInputElement>('#layers [id^=layer-]')].map((box) => [box.value, box]),
);
/** Grey out whatever isn't on the map right now: switched off, or nothing there to show. */
function showKey() {
  const there: Record<string, boolean> = {
    food: foods.length > 0 || !cells,
    mold: foods.length > 1 || !cells,
    open: open.some(Boolean),
    closed: !open.every(Boolean),
    ghost: hasGhost,
  };
  for (const [layer, box] of Object.entries(layerBoxes)) {
    box.parentElement!.classList.toggle('off', !box.checked || there[layer] === false);
  }
}
const showAllLayers = selectAll('#all-layers', (on) => {
  Object.values(layerBoxes).forEach((box) => (box.checked = on));
  showLayers();
});
const septa = ['rail', 'subway', 'trolley'].map((layer) => layerBoxes[layer]);
const showAllSepta = selectAll('#all-septa', (on) => {
  septa.forEach((box) => (box.checked = on));
  showLayers();
});
function showLayers() {
  const boxes = Object.values(layerBoxes);
  showAllLayers(boxes.every((box) => box.checked), boxes.some((box) => box.checked));
  showAllSepta(septa.every((box) => box.checked), septa.some((box) => box.checked));
  for (const [layer, box] of Object.entries(layerBoxes)) overlay.classList.toggle(`no-${layer}`, !box.checked);
  simulation?.showMold(layerBoxes.mold.checked);
  simulation?.showGhost(layerBoxes.ghost.checked);
  showKey();
  redraw = true;
}
/** Switch a layer back on when the visitor changes something in it, so they see what they did. */
function reveal(layer: string) {
  if (layerBoxes[layer].checked) return;
  layerBoxes[layer].checked = true;
  showLayers();
}
const colorBoxes = document.querySelectorAll<HTMLInputElement>('#layers [type=color]');
function showColors() {
  colorBoxes.forEach(({ id, value }) => {
    const layer = id.replace('color-', '');
    if (layer === 'ghost') simulation?.setGhostColor(value);
    else document.documentElement.style.setProperty(`--${layer}`, value);
  });
  redraw = true;
}
Object.values(layerBoxes).forEach((box) => box.addEventListener('change', showLayers));
colorBoxes.forEach((box) => box.addEventListener('input', showColors));
showLayers();
showColors();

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
  row.innerHTML = `<label><input type="checkbox" checked><span class="name"></span><span class="bar" aria-hidden="true"><i></i></span><span class="percent"></span></label>`;
  row.querySelector('.name')!.textContent = bridge.name;
  const checkbox = row.querySelector('input')!;
  checkbox.addEventListener('change', () => setBridge(n, checkbox.checked));
  row.addEventListener('mouseenter', () => decks[n].classList.add('lit'));
  row.addEventListener('mouseleave', () => decks[n].classList.remove('lit'));
  $('#bridges').append(row);
  return { row, checkbox, bar: row.querySelector<HTMLElement>('i')!, percent: row.querySelector<HTMLElement>('.percent')! };
});

function showBridges() {
  open.forEach((isOpen, n) => {
    rows[n].checkbox.checked = isOpen;
    rows[n].row.classList.toggle('closed', !isOpen);
    decks[n].classList.toggle('closed', !isOpen);
  });
  showAllBridges(open.every(Boolean), open.some(Boolean));
  showKey();
}
function setBridge(n: number, isOpen: boolean) {
  open[n] = isOpen;
  reveal(isOpen ? 'open' : 'closed');
  showBridges();
  updateMap();
}
const showAllBridges = selectAll('#all-bridges', (on) => {
  open.fill(on);
  reveal(on ? 'open' : 'closed');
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
slider('Speed', 0.5, 4, 0.5, speed, (v) => (speed = v));

$('#pause').addEventListener('click', () => {
  paused = !paused;
  tell({ paused });
  $('#pause').textContent = paused ? 'Play' : 'Pause';
});
$('#restart').addEventListener('click', () => {
  flow.settled = false;
  tell({ restart: true });
  simulation?.restart();
});

// ---- The welcome popup ----
const welcome = $<HTMLDialogElement>('#welcome');
const seen = 'slime-mold-welcome';
$('#how').addEventListener('click', () => welcome.showModal());
$('#explore').addEventListener('click', () => welcome.close());
welcome.addEventListener('click', (event) => {
  if (event.target === welcome) welcome.close(); // outside the box
});
welcome.addEventListener('close', () => {
  try {
    localStorage.setItem(seen, 'yes');
  } catch {} // private windows may not allow it; then it just shows again next time
});
$('#demo').addEventListener('click', () => {
  welcome.close();
  const n = bridges.findIndex((bridge) => bridge.name === 'Market Street');
  const { x1, y1, x2, y2 } = bridgeLines[n];
  $('#map').scrollIntoView({ block: 'nearest' });
  view.showPlace({ x: (x1 + x2) / 2, y: (y1 + y2) / 2 }, 700);
  reveal('mold');
  setBridge(n, false);
  // The map moves on the next frame and hides the label, so wait for the one after.
  requestAnimationFrame(() => requestAnimationFrame(() => showName(decks[n], 'Market Street is closed. Select the dotted line to reopen it.')));
});
let firstVisit = true;
try {
  firstVisit = !localStorage.getItem(seen);
} catch {}

// ---- Without WebGPU ----
/** Nothing can grow here, so say so and play a recording instead. */
function showRecording() {
  document.body.classList.add('no-gpu');
  welcome.close();
  $<HTMLElement>('#fallback').hidden = false;
  const video = $<HTMLVideoElement>('#fallback video');
  video.preload = 'auto';
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) video.play().catch(() => {}); // it has a play button
  network.terminate();
}
const works = Boolean(await navigator.gpu?.requestAdapter().catch(() => null));
if (works && firstVisit) welcome.showModal();

// ---- Go ----
showBridges();

let last = 0;
let due = 0; // steps to catch up on
let share = 1; // how much of the slime mold this device can keep up with
let late = 0;
let frames = 0;
let checked = 0;
function loop(now: number) {
  requestAnimationFrame(loop);
  if (moveMap) redraw = true;
  moveMap?.();
  moveMap = null;
  if (!simulation) return;

  // Go by the clock, not by frames, or it would run twice as fast on a 120 Hz screen.
  const passed = Math.min(50, now - last);
  last = now;
  // Once the network has settled there's little to see, so slow down and save the battery.
  due = Math.min(Math.max(1, speed * 2), due + (passed / 1000) * 60 * speed * (flow.settled ? 0.3 : 1));
  const resting = paused || view.dragging(); // while the map is dragged, the GPU only has to draw it
  if (resting) due = 0;

  // Never pile up work: that's what makes a page feel stuck. If this device is often
  // late, use less slime mold, with each bit leaving a stronger trail to make up for it.
  const behind = simulation.behind();
  frames++;
  if (behind) late++;
  if (now - checked > 1000) {
    // At least 5 frames, so coming back to a hidden tab doesn't count as being slow.
    if (frames > 4 && late > frames / 4 && share > 0.2) share *= 0.7;
    frames = late = 0;
    checked = now;
  }
  if (behind || (due < 1 && !redraw)) return;
  redraw = false;

  const using = { ...settings, agentCount: Math.round(settings.agentCount * share), deposit: settings.deposit / share };
  for (; due >= 1; due--) simulation.step(using);
  // Changing the size wipes the canvas, so do it right before drawing.
  if (canvas.width !== size[0]) canvas.width = size[0];
  if (canvas.height !== size[1]) canvas.height = size[1];
  simulation.draw(using, shown);
  message.hidden = true;
}
requestAnimationFrame(loop);

if (works) {
  simulation = await createSimulation(canvas, mapReady).catch((error) => {
    console.error(error);
    return null;
  });
}
if (simulation) {
  cells = (await mapReady).cells;
  showLayers();
  showColors();
  setBoxes.forEach((box) => changeSet(box.value, box.checked)); // whatever was ticked while loading
  drawFoods();
  updateMap();
} else {
  showRecording();
}

// For poking at it from the browser console while developing.
if (import.meta.env.DEV) {
  Object.assign(window, { living: { flow: () => flow, simulation, settings, open, setBridge, setSpeed: (v: number) => (speed = v), share: () => share } });
}
