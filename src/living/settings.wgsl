// Numbers the page sends to the GPU before every step. Shared by all the shaders;
// the order has to match writeSettings() in gpu.ts.
struct Settings {
  width: u32,
  height: u32,
  agentCount: u32,
  step: u32,
  sensorDistance: f32,
  sensorAngle: f32,
  turnAngle: f32,
  speed: f32,
  deposit: f32,
  diffuse: f32,
  decay: f32,
  scentStrength: f32,
  foodAmount: f32,
  wander: f32,
  fullness: f32,
  regrowth: f32,
  view: vec4f, // what part of the map to draw: left, top, cells per pixel, 1 to show the ghost
  closed: u32, // one bit for each bridge, 1 when it's closed
  ghostColor: u32, // red, green and blue, one byte each
  showMold: u32, // 0 to hide the slime mold; it keeps growing
}

// What's in a cell. Four cells are packed into each number; geo.ts says what the bits mean.
fn cellByte(i: u32) -> u32 { return (cells[i / 4u] >> ((i % 4u) * 8u)) & 255u; }

// 0 wall, 1 street, 2+ a bridge. A closed bridge is a wall.
fn kindOf(cell: u32) -> u32 {
  let kind = cell & 31u;
  if (kind >= 2u && ((s.closed >> (kind - 2u)) & 1u) == 1u) { return 0u; }
  return kind;
}
fn kindAt(i: u32) -> u32 { return kindOf(cellByte(i)); }
