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
  view: vec4f, // what part of the map to draw: left, top, cells per pixel
}
