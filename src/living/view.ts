import { height, width, type Point } from './geo';

/**
 * WHICH PART OF THE MAP IS ON SCREEN. Zooming only changes the picture: the slime
 * mold keeps growing over the whole city, on screen or not.
 */
const closest = 0.12; // map cells per screen pixel when zoomed all the way in

export type View = { x: number; y: number; unit: number }; // top left corner in cells; cells per screen pixel

export function createView(
  map: HTMLElement,
  changed: (view: View, whole: boolean, size: { width: number; height: number }) => void,
) {
  const view: View = { x: 0, y: 0, unit: 1 };
  let box = map.getBoundingClientRect();
  const wholeCity = () => Math.max(width / box.width, height / box.height);
  let whole = true;

  function update() {
    const farthest = wholeCity();
    view.unit = Math.min(farthest, Math.max(closest, view.unit));
    whole = view.unit > farthest * 0.999;
    // Keep the city in view: center it if it fits, otherwise stop at its edges.
    const keep = (start: number, seen: number, all: number) =>
      seen >= all ? (all - seen) / 2 : Math.min(all - seen, Math.max(0, start));
    view.x = keep(view.x, box.width * view.unit, width);
    view.y = keep(view.y, box.height * view.unit, height);
    changed(view, whole, box);
  }

  /** Zoom, keeping the spot under (px, py) where it is. */
  function zoom(factor: number, px = box.width / 2, py = box.height / 2) {
    const unit = Math.min(wholeCity(), Math.max(closest, view.unit / factor));
    view.x += px * (view.unit - unit);
    view.y += py * (view.unit - unit);
    view.unit = unit;
    update();
  }
  function showAll() {
    view.unit = Infinity;
    update();
  }

  new ResizeObserver(() => {
    const before = { x: view.x + (box.width * view.unit) / 2, y: view.y + (box.height * view.unit) / 2 };
    box = map.getBoundingClientRect();
    if (whole) return showAll();
    view.x = before.x - (box.width * view.unit) / 2;
    view.y = before.y - (box.height * view.unit) / 2;
    update();
  }).observe(map);

  // Asking where the map is on the page is slow while things are changing, so during
  // a drag use the answer from when it started.
  let corner = map.getBoundingClientRect();
  const locate = () => (corner = map.getBoundingClientRect());
  const place = (event: MouseEvent) => ({ x: event.clientX - corner.left, y: event.clientY - corner.top });

  map.addEventListener('wheel', (event) => {
    // On a narrow screen the page itself scrolls, so let it when that's what is wanted.
    const pinch = event.ctrlKey; // how browsers report a pinch on a trackpad
    if (!pinch && (scrollY > 0 || (whole && event.deltaY > 0))) return;
    event.preventDefault();
    locate();
    const amount = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
    const { x, y } = place(event);
    zoom(Math.exp(-Math.max(-120, Math.min(120, amount)) * (pinch ? 0.01 : 0.003)), x, y);
  }, { passive: false });

  // Drag with one finger or the mouse, pinch with two fingers.
  const fingers = new Map<number, { x: number; y: number }>();
  let moved = 0;
  map.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || (event.target as Element).closest('button')) return;
    if (fingers.size === 0) moved = 0;
    locate();
    fingers.set(event.pointerId, place(event));
  });
  addEventListener('pointermove', (event) => {
    const last = fingers.get(event.pointerId);
    if (!last) return;
    const now = place(event);
    const other = [...fingers].find(([id]) => id !== event.pointerId)?.[1];
    moved += Math.hypot(now.x - last.x, now.y - last.y);
    fingers.set(event.pointerId, now);
    if (moved < 5) return; // a click with a shaky hand
    const share = other ? 0.5 : 1; // with two fingers, each moves the map half as much
    view.x -= (now.x - last.x) * view.unit * share;
    view.y -= (now.y - last.y) * view.unit * share;
    if (other) {
      const before = Math.hypot(last.x - other.x, last.y - other.y);
      const after = Math.hypot(now.x - other.x, now.y - other.y);
      if (before > 0 && after > 0) return zoom(after / before, (now.x + other.x) / 2, (now.y + other.y) / 2);
    }
    update();
  });
  const lift = (event: PointerEvent) => fingers.delete(event.pointerId);
  addEventListener('pointerup', lift);
  addEventListener('pointercancel', lift);
  // The end of a drag also counts as a click; don't let it add food or close a bridge.
  map.addEventListener('click', (event) => {
    if (moved >= 5 && event.detail > 0 && !(event.target as Element).closest('button')) event.stopPropagation();
  }, true);

  showAll();
  return {
    zoom,
    showAll,
    /** Center a spot on the map, zoomed so this many cells fit across. */
    showPlace(at: Point, across: number) {
      view.unit = across / Math.min(box.width, box.height);
      view.x = at.x - (box.width * view.unit) / 2;
      view.y = at.y - (box.height * view.unit) / 2;
      update();
    },
    dragging: () => fingers.size > 0 && moved >= 5,
    /** The spot on the map under the pointer, in cells. */
    under(event: MouseEvent) {
      locate();
      const { x, y } = place(event);
      return { x: view.x + x * view.unit, y: view.y + y * view.unit };
    },
  };
}
