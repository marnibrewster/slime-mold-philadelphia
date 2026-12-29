// Turns the trail into colors, once for every pixel on the screen.

@group(0) @binding(0) var<uniform> s: Settings;
@group(0) @binding(1) var<storage, read> trail: array<f32>;
@group(0) @binding(2) var<storage, read> cells: array<u32>;
@group(0) @binding(3) var<storage, read> ghost: array<u32>; // the network before the last change, packed like scent

@vertex
fn corner(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  // one big triangle that covers the whole canvas
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return vec4f(p * 2.0 - 1.0, 0.0, 1.0);
}

const outside = vec3f(0.035, 0.047, 0.051);

// A cell's color without slime mold (rgb) and its trail (a).
fn look(x: i32, y: i32) -> vec4f {
  if (x < 0 || y < 0 || x >= i32(s.width) || y >= i32(s.height)) { return vec4f(outside, 0.0); }
  let i = u32(y) * s.width + u32(x);
  let cell = cellByte(i);
  if (kindOf(cell) >= 1u) { return vec4f(0.125, 0.155, 0.153, trail[i]); }   // street or open bridge
  if ((cell & 64u) != 0u) { return vec4f(0.063, 0.082, 0.082, 0.0); }       // land
  if ((cell & 128u) != 0u) { return vec4f(0.071, 0.145, 0.196, 0.0); }       // water
  return vec4f(outside, 0.0);
}

fn ghostAt(x: i32, y: i32) -> f32 {
  if (x < 0 || y < 0 || x >= i32(s.width) || y >= i32(s.height)) { return 0.0; }
  let i = u32(y) * s.width + u32(x);
  return unpack4x8unorm(ghost[i / 4u])[i % 4u];
}

@fragment
fn color(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let p = s.view.xy + at.xy * s.view.z; // view.z: how many cells one pixel covers
  var seen = vec4f(0.0);
  var before = 0.0;
  if (s.view.z <= 1.0) {
    // Zoomed in: blend the four nearest cells so the veins look smooth.
    let q = p - 0.5;
    let f = fract(q);
    let c = vec2i(floor(q));
    seen = mix(
      mix(look(c.x, c.y), look(c.x + 1, c.y), f.x),
      mix(look(c.x, c.y + 1), look(c.x + 1, c.y + 1), f.x),
      f.y,
    );
    before = mix(
      mix(ghostAt(c.x, c.y), ghostAt(c.x + 1, c.y), f.x),
      mix(ghostAt(c.x, c.y + 1), ghostAt(c.x + 1, c.y + 1), f.x),
      f.y,
    );
  } else {
    // Zoomed out: a pixel covers several cells, so average them. For the trail, go
    // halfway to the strongest: a plain average would fade the thin veins, and the
    // strongest alone would turn every stray agent into a speck.
    var strongest = 0.0;
    let n = min(i32(ceil(s.view.z)), 8);
    for (var dy = 0; dy < n; dy++) {
      for (var dx = 0; dx < n; dx++) {
        let c = vec2i(floor(p + ((vec2f(f32(dx), f32(dy)) + 0.5) / f32(n) - 0.5) * s.view.z));
        let here = look(c.x, c.y);
        seen += here / f32(n * n);
        strongest = max(strongest, here.a);
        before = max(before, ghostAt(c.x, c.y));
      }
    }
    seen.a = mix(seen.a, strongest, 0.5);
  }
  // The old network goes underneath, so it only shows where the new one has left.
  seen = vec4f(mix(seen.rgb, unpack4x8unorm(s.ghostColor).rgb, smoothstep(0.25, 0.5, before) * 0.75 * s.view.w), seen.a);
  if (s.showMold == 0u) { return vec4f(seen.rgb, 1.0); }
  let glow = 1.0 - exp(-seen.a * 0.55 / s.fullness * 2.0);
  let faint = vec3f(0.36, 0.30, 0.08);
  let bright = vec3f(0.98, 0.86, 0.36);
  let vein = mix(faint, bright, smoothstep(0.15, 0.9, glow));
  return vec4f(mix(seen.rgb, vein, smoothstep(0.02, 0.6, glow)), 1.0);
}
