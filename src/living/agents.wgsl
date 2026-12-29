// THE AGENT RULES. The GPU runs step() once for every agent, thousands at a time.
// It is the same loop body as in main.ts: sense, turn, move, deposit.

struct Agent { x: f32, y: f32, heading: f32, unused: f32 }

@group(0) @binding(0) var<uniform> s: Settings;
@group(0) @binding(1) var<storage, read_write> agents: array<Agent>;
@group(0) @binding(2) var<storage, read> trail: array<f32>;
@group(0) @binding(3) var<storage, read> scent: array<u32>; // how much flow each street carries (network.ts)
@group(0) @binding(4) var<storage, read> cells: array<u32>; // see settings.wgsl
// "atomic" lets many agents add to the same cell at once without losing any.
@group(0) @binding(5) var<storage, read_write> deposits: array<atomic<u32>>;
@group(0) @binding(6) var<storage, read> streetCells: array<u32>; // every cell that can hold slime mold

// Four cells are packed into each number to save memory; pick out the right one, as 0 to 1.
fn scentAt(i: u32) -> f32 { return unpack4x8unorm(scent[i / 4u])[i % 4u]; }

fn cellAt(x: f32, y: f32) -> u32 {
  let cx = u32(clamp(x, 0.0, f32(s.width - 1u)));
  let cy = u32(clamp(y, 0.0, f32(s.height - 1u)));
  return cy * s.width + cx;
}

// The GPU has no Math.random(), so scramble a number that differs for every
// agent and every step.
fn random(seed: u32) -> f32 {
  let a = seed * 747796405u + 2891336453u;
  let b = ((a >> ((a >> 28u) + 4u)) ^ a) * 277803737u;
  return f32((b >> 22u) ^ b) / 4294967296.0;
}

fn sense(a: Agent, offset: f32) -> f32 {
  let angle = a.heading + offset;
  let i = cellAt(a.x + cos(angle) * s.sensorDistance, a.y + sin(angle) * s.sensorDistance);
  if (kindAt(i) == 0u) { return -1.0; }
  // Past a certain strength a trail smells no stronger. Without this limit the
  // busiest line takes every agent.
  // And a trail only counts on a street that carries flow; elsewhere an agent just explores.
  return (min(trail[i], s.fullness) + s.scentStrength) * scentAt(i);
}

@compute @workgroup_size(64)
fn step(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= s.agentCount) { return; }
  var a = agents[id.x];
  let seed = id.x * 4u + s.step * 1664525u;

  // New: every step, a few agents start again on a random street. In main.ts the
  // network only ever thins out; this keeps new branches growing, so it can find
  // a bridge that just opened. It also rescues agents on a bridge that just closed
  // (one that lands on another closed bridge simply tries again on the next step).
  // Agents on a busy street mostly stay; the ones exploring empty streets restart sooner.
  let restart = mix(s.regrowth * 5.0, s.regrowth * 0.2, smoothstep(0.0, 0.4, scentAt(cellAt(a.x, a.y))));
  if (kindAt(cellAt(a.x, a.y)) == 0u || random(seed + 2u) < restart) {
    let count = arrayLength(&streetCells);
    let i = streetCells[min(u32(random(seed) * f32(count)), count - 1u)];
    a.x = f32(i % s.width) + 0.5;
    a.y = f32(i / s.width) + 0.5;
    a.heading = random(seed + 3u) * 6.2831853;
    agents[id.x] = a;
    return;
  }

  // sense
  let left = sense(a, -s.sensorAngle);
  let ahead = sense(a, 0.0);
  let right = sense(a, s.sensorAngle);

  // turn
  if (ahead >= left && ahead >= right) {
    // strongest is ahead, keep going
  } else if (left > right) {
    a.heading -= s.turnAngle;
  } else {
    a.heading += s.turnAngle;
  }
  a.heading += (random(seed + 3u) - 0.5) * s.wander; // new: a slight wobble

  // move, unless there's a wall
  let nextX = a.x + cos(a.heading) * s.speed;
  let nextY = a.y + sin(a.heading) * s.speed;
  if (kindAt(cellAt(nextX, nextY)) == 0u) {
    // Turn to the nearest direction that's open, trying one side and then the other,
    // a little wider each time. This is how an agent follows a street or takes a corner.
    let side = select(-1.0, 1.0, random(seed + 1u) < 0.5);
    for (var k = 1u; k <= 16u; k++) {
      let swing = f32((k + 1u) / 2u) * 0.3926991 * select(side, -side, k % 2u == 0u);
      let angle = a.heading + swing;
      if (kindAt(cellAt(a.x + cos(angle) * s.speed * 2.0, a.y + sin(angle) * s.speed * 2.0)) != 0u) {
        a.heading = angle;
        break;
      }
    }
  } else {
    a.x = nextX;
    a.y = nextY;
  }
  agents[id.x] = a;

  // deposit
  atomicAdd(&deposits[cellAt(a.x, a.y)], 1u);
}
