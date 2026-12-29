// THE TRAIL RULES, run once for every street cell: feed, diffuse, decay, as in main.ts.

@group(0) @binding(0) var<uniform> s: Settings;
@group(0) @binding(1) var<storage, read> trail: array<f32>;
@group(0) @binding(2) var<storage, read_write> nextTrail: array<f32>;
@group(0) @binding(3) var<storage, read> food: array<u32>; // 1 where there is food
@group(0) @binding(4) var<storage, read> cells: array<u32>;
@group(0) @binding(5) var<storage, read_write> deposits: array<atomic<u32>>;
@group(0) @binding(6) var<storage, read> scent: array<u32>; // flow in this street
@group(0) @binding(7) var<storage, read> streetCells: array<u32>; // which cells to visit; most of the map is wall

// Four cells are packed into each number to save memory; pick out the right one, as 0 to 1.
fn scentAt(i: u32) -> f32 { return unpack4x8unorm(scent[i / 4u])[i % 4u]; }

@compute @workgroup_size(64)
fn step(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= arrayLength(&streetCells)) { return; }
  let i = streetCells[id.x];
  if (cells[i] == 0u) { nextTrail[i] = 0.0; return; } // a closed bridge
  let dropped = f32(atomicExchange(&deposits[i], 0u)) * s.deposit;
  let used = smoothstep(0.0, 0.4, scentAt(i));

  // The border of the map is always wall, so every neighbor here exists.
  // Average only the open ones; otherwise walls would soak up the trail on thin streets.
  var sum = 0.0;
  var count = 0.0;
  for (var dy = 0u; dy < 3u; dy++) {
    for (var dx = 0u; dx < 3u; dx++) {
      let n = i + dy * s.width + dx - s.width - 1u;
      if (cells[n] != 0u) { sum += trail[n]; count += 1.0; }
    }
  }
  var value = mix(trail[i], sum / count, s.diffuse) + dropped * mix(0.12, 1.0, used); // explorers leave only a faint trace
  value += f32(food[i]) * s.foodAmount;
  // Tubes that carry flow last; the rest fade quickly.
  nextTrail[i] = value * mix(s.decay * 0.9, s.decay, used);
}
