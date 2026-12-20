// world.js — sortie definitions and deterministic course generation.
// A course is a chain of gates threaded between mesas, ending on a mesa-top
// landing strip. Everything derives from a seed, so a sortie flies the same
// every time and screenshots are reproducible.

export const MISSIONS = [
  {
    id: 1, name: 'CANYON DAWN', sub: 'Calm air, wide gates — learn the line',
    seed: 1207, gates: 12, gateRadius: 26, spacing: 420, wind: 0,
    fuel: 100, par: 95, sky: ['#2e4a7a', '#7fb0d8', '#f6c177', '#ffe3b3'],
    sun: '#fff3c4', fog: 'rgba(246,193,119,', mesa: ['#8a4b32', '#b4653f', '#d98a52'],
    floor: ['#c98a54', '#b97a46'], river: '#3f8ea6',
  },
  {
    id: 2, name: 'STORM SHELF', sub: 'Crosswind gusts shove you off the line',
    seed: 4411, gates: 12, gateRadius: 23, spacing: 400, wind: 14,
    fuel: 92, par: 90, sky: ['#232c44', '#4a5d7e', '#8d9db4', '#c8cfd8'],
    sun: '#e8eef4', fog: 'rgba(141,157,180,', mesa: ['#4c4238', '#6b5a48', '#8a755c'],
    floor: ['#7d6a52', '#6d5b44'], river: '#33566b',
  },
  {
    id: 3, name: 'DUSK FINALE', sub: 'Tight gates, thin fuel, last of the light',
    seed: 9021, gates: 12, gateRadius: 20, spacing: 380, wind: 6,
    fuel: 80, par: 85, sky: ['#1d1430', '#4a2456', '#b84a5e', '#ff9e64'],
    sun: '#ffd9a0', fog: 'rgba(184,74,94,', mesa: ['#4a2438', '#6e3247', '#96505a'],
    floor: ['#7a4450', '#683a44'], river: '#7a4a7e',
  },
];

// Small deterministic PRNG (mulberry32) — same seed, same canyon.
export function makeRng(seed) {
  let a = seed >>> 0;
  return function rng() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const CANYON_HALF = 150;      // lateral extent of the flyable canyon
export const CEILING = 190;          // soft altitude ceiling (metres, game units)
export const START_ALT = 78;

// Build one course: gates wander laterally and vertically but stay reachable
// from the previous gate at cruise speed; mesas flank the line as obstacles.
export function buildCourse(mission) {
  const rng = makeRng(mission.seed);
  const gates = [];
  let gx = 0, gy = START_ALT;
  for (let i = 0; i < mission.gates; i++) {
    const z = 520 + i * mission.spacing;
    gx = clamp(gx + (rng() * 2 - 1) * 78, -92, 92);
    gy = clamp(gy + (rng() * 2 - 1) * 42, 34, 138);
    gates.push({ i, x: gx, y: gy, z, r: mission.gateRadius, state: 'pending' });
  }
  const stripZ = 520 + mission.gates * mission.spacing + 260;
  const strip = { x: clamp(gx * 0.4, -40, 40), y: 46, z: stripZ, length: 520, width: 34 };

  // Mesas: seeded blocks on both walls plus a few mid-canyon pillars that
  // never sit on the gate line itself.
  const mesas = [];
  for (let z = 140; z < stripZ + 900; z += 150 + rng() * 130) {
    for (const side of [-1, 1]) {
      mesas.push({
        x: side * (CANYON_HALF + 26 + rng() * 90), z: z + rng() * 60,
        w: 90 + rng() * 130, d: 90 + rng() * 110, h: 52 + rng() * 96,
        tone: rng(),
      });
    }
    if (rng() < 0.34 && z > 700 && z < stripZ - 500) {
      const px = (rng() * 2 - 1) * 105;
      const nearGate = gates.some((g) => Math.abs(g.z - z) < 190 && Math.abs(g.x - px) < 62);
      if (!nearGate) {
        mesas.push({ x: px, z, w: 34 + rng() * 30, d: 40 + rng() * 40, h: 30 + rng() * 52, tone: rng(), pillar: true });
      }
    }
  }
  mesas.sort((a, b) => b.z - a.z);

  const clouds = [];
  for (let i = 0; i < 46; i++) {
    clouds.push({
      x: (rng() * 2 - 1) * 620, y: 170 + rng() * 130,
      z: rng() * (stripZ + 1200), s: 60 + rng() * 150, drift: 1 + rng() * 2.4,
    });
  }
  // Distant ridge silhouettes for parallax (fixed per mission).
  const ridges = [];
  for (let layer = 0; layer < 3; layer++) {
    const pts = [];
    let h = 0.35 + rng() * 0.2;
    for (let i = 0; i <= 24; i++) {
      h = clamp(h + (rng() * 2 - 1) * 0.16, 0.14, 0.78);
      pts.push(h);
    }
    ridges.push(pts);
  }
  return { mission, gates, strip, mesas, clouds, ridges, length: stripZ + strip.length };
}

export function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
export function lerp(a, b, t) { return a + (b - a) * t; }

// River centreline x at distance z — a lazy S-curve down the canyon floor.
export function riverX(z) { return Math.sin(z * 0.0016) * 58 + Math.sin(z * 0.00043 + 1.7) * 34; }

// Ground height under (x, z): canyon floor 0, mesa tops where a mesa stands.
export function groundHeight(course, x, z) {
  let h = 0;
  for (const m of course.mesas) {
    if (Math.abs(z - m.z) < m.d / 2 && Math.abs(x - m.x) < m.w / 2 && m.h > h) h = m.h;
  }
  const s = course.strip;
  if (z > s.z - 40 && z < s.z + s.length && Math.abs(x - s.x) < s.width / 2 + 26) {
    h = Math.max(h, s.y);
  }
  return h;
}
