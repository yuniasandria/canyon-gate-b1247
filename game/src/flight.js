// flight.js — aircraft state, physics, scoring and win/lose rules.
// Throttle and turn discipline matter: speed feeds lift and turn rate, a
// slow steep climb stalls, boost burns fuel, and the strip only forgives a
// gentle touchdown. Pure logic, no drawing — render.js reads this state.

import { buildCourse, clamp, groundHeight, CANYON_HALF, CEILING, START_ALT } from './world.js';

export const STALL_SPEED = 34;
export const TOUCH_MAX_SINK = 9;
export const TOUCH_MAX_SPEED = 78;

export function newSortie(mission) {
  const course = buildCourse(mission);
  return {
    mission, course,
    phase: 'title',            // title | flying | paused | ended
    outcome: null,             // landed | crashed | dry | wrecked
    time: 0, score: 0, gatesHit: 0, gatesMissed: 0, bestChain: 0, chain: 0,
    plane: {
      x: 0, y: START_ALT, z: 0,
      speed: 62, throttle: 0.62, bank: 0, pitch: 0, vy: 0,
      heading: 0, fuel: mission.fuel, hull: 100, prop: 0, stalled: false,
    },
    nextGate: 0, message: '', messageT: 0, shake: 0, flash: 0,
    windNow: 0, events: [],
  };
}

export function startFlying(s) {
  s.phase = 'flying';
  s.message = 'THREAD THE GATES — LAND ON THE STRIP';
  s.messageT = 3.2;
  s.events.push('launch');
}

function say(s, text, secs = 2.2) { s.message = text; s.messageT = secs; }

// Advance the simulation by dt seconds. input: {bank, pitch, throttleDelta, boost}
// each in [-1, 1] (boost 0/1). Returns nothing; s.events collects sound cues.
export function stepFlight(s, input, dt) {
  if (s.phase !== 'flying') return;
  const p = s.plane, m = s.mission, course = s.course;
  s.time += dt;
  if (s.messageT > 0) s.messageT -= dt;
  s.shake = Math.max(0, s.shake - dt * 2.4);
  s.flash = Math.max(0, s.flash - dt * 2.2);

  // --- controls: bank and pitch ease toward the pilot's demand ------------
  const authority = clamp(p.speed / 70, 0.45, 1.25);
  p.bank += (input.bank * 0.92 - p.bank) * Math.min(1, dt * 5.2);
  p.pitch += (input.pitch * 0.62 - p.pitch) * Math.min(1, dt * 4.4);
  p.throttle = clamp(p.throttle + input.throttleDelta * dt * 0.55, 0, 1);

  // --- engine, drag, gravity along the flight path ------------------------
  const boost = input.boost && p.fuel > 0 ? 1 : 0;
  const thrust = (p.throttle * 46 + boost * 30) * (p.fuel > 0 ? 1 : 0);
  const drag = 0.0038 * p.speed * p.speed + Math.abs(p.bank) * 6.5;
  p.speed += (thrust - drag - p.pitch * 34) * dt;
  p.speed = clamp(p.speed, 12, 148);

  // --- lift, stall, vertical motion ---------------------------------------
  p.stalled = p.speed < STALL_SPEED && p.pitch > 0.12;
  const lift = clamp((p.speed - 26) / 46, 0, 1.15);
  const targetVy = p.pitch * p.speed * 0.52 * lift - (p.stalled ? 15 : 0)
    - (p.fuel <= 0 ? 3.5 : 0);
  p.vy += (targetVy - p.vy) * Math.min(1, dt * 3.4);

  // --- wind gusts (Storm Shelf / Dusk) ------------------------------------
  s.windNow = m.wind * (Math.sin(s.time * 0.55) + 0.6 * Math.sin(s.time * 1.37 + 2.1)) / 1.6;

  // --- integrate position ---------------------------------------------------
  const turnRate = Math.sin(p.bank) * 58 * authority;
  p.x += (turnRate + s.windNow) * dt;
  p.y += p.vy * dt;
  p.z += p.speed * Math.cos(p.bank * 0.55) * dt;
  p.heading = ((turnRate * 0.9 + 360) % 360);
  p.prop += dt * (14 + p.throttle * 46 + boost * 22);

  // Canyon walls push back softly before they bite.
  if (Math.abs(p.x) > CANYON_HALF) {
    p.x = clamp(p.x, -CANYON_HALF - 26, CANYON_HALF + 26);
    if (Math.abs(p.x) > CANYON_HALF + 8) scrape(s, dt, 'CANYON WALL!');
  }
  if (p.y > CEILING) { p.y = CEILING; p.vy = Math.min(p.vy, 0); }

  // --- fuel -----------------------------------------------------------------
  if (p.fuel > 0) {
    p.fuel = Math.max(0, p.fuel - dt * (0.38 + p.throttle * 0.72 + boost * 2.3));
    if (p.fuel === 0) { say(s, 'TANK DRY — GLIDE FOR THE STRIP'); s.events.push('alarm'); }
  }

  // --- gates ------------------------------------------------------------------
  const gate = course.gates[s.nextGate];
  if (gate && p.z >= gate.z) {
    const dx = p.x - gate.x, dy = p.y - gate.y;
    const dist = Math.hypot(dx, dy);
    if (dist <= gate.r) {
      gate.state = 'hit';
      s.gatesHit++; s.chain++; s.bestChain = Math.max(s.bestChain, s.chain);
      const centre = 1 - dist / gate.r;
      const pts = Math.round(400 + centre * 600 + s.chain * 60);
      s.score += pts;
      say(s, centre > 0.72 ? `DEAD CENTRE +${pts}` : `GATE ${s.gatesHit}/${course.gates.length} +${pts}`);
      s.flash = Math.max(s.flash, 0.55);
      s.events.push(centre > 0.72 ? 'chimeHi' : 'chime');
    } else {
      gate.state = 'missed';
      s.gatesMissed++; s.chain = 0;
      say(s, 'GATE MISSED — LINE UP THE NEXT');
      s.events.push('miss');
    }
    s.nextGate++;
    if (s.nextGate >= course.gates.length) say(s, 'ALL GATES DONE — LAND ON THE STRIP', 3.4);
  }

  // --- terrain contact --------------------------------------------------------
  const ground = groundHeight(course, p.x, p.z);
  const strip = course.strip;
  const overStrip = p.z > strip.z && p.z < strip.z + strip.length
    && Math.abs(p.x - strip.x) < strip.width / 2;
  if (p.y <= ground + 2.2) {
    if (overStrip && ground === strip.y && p.vy > -TOUCH_MAX_SINK && p.speed < TOUCH_MAX_SPEED
        && Math.abs(p.bank) < 0.45) {
      landSortie(s);
    } else if (overStrip && ground === strip.y) {
      crashSortie(s, p.speed >= TOUCH_MAX_SPEED ? 'TOO HOT — OVERRAN THE STRIP' : 'HARD ARRIVAL ON THE STRIP');
    } else if (p.vy > -6 && p.speed > 44 && ground === 0) {
      // A fast, shallow kiss on the canyon floor: bounce off, pay in hull.
      p.y = ground + 3.4; p.vy = 7; scrape(s, 0.5, 'FLOOR SCRAPE!');
    } else {
      crashSortie(s, ground > 4 ? 'INTO THE MESA' : 'INTO THE CANYON FLOOR');
    }
  }
  if (p.z > course.length + 700 && s.phase === 'flying') {
    crashSortie(s, 'PAST THE STRIP — NOWHERE LEFT TO LAND');
  }
}

function scrape(s, amount, text) {
  const p = s.plane;
  p.hull -= amount * 26;
  s.shake = Math.min(1, s.shake + 0.55);
  say(s, text, 1.4);
  s.events.push('scrape');
  if (p.hull <= 0) { p.hull = 0; crashSortie(s, 'AIRFRAME GAVE UP'); }
}

function landSortie(s) {
  const p = s.plane;
  s.phase = 'ended'; s.outcome = 'landed';
  const timeBonus = Math.max(0, Math.round((s.mission.par - s.time) * 22));
  const fuelBonus = Math.round(p.fuel * 9);
  const hullBonus = Math.round(p.hull * 6);
  const cleanBonus = s.gatesMissed === 0 ? 1500 : 0;
  s.breakdown = { timeBonus, fuelBonus, hullBonus, cleanBonus };
  s.score += timeBonus + fuelBonus + hullBonus + cleanBonus;
  s.events.push('landed');
}

function crashSortie(s, why) {
  if (s.phase === 'ended') return;
  s.phase = 'ended';
  s.outcome = s.plane.fuel <= 0 && why.includes('FLOOR') ? 'dry' : 'crashed';
  s.crashWhy = why;
  s.shake = 1;
  s.events.push('crash');
}

// Objective line for the HUD: what to do next, and how far.
export function objective(s) {
  const p = s.plane, course = s.course;
  const gate = course.gates[s.nextGate];
  if (gate) return { label: `GATE ${s.nextGate + 1}/${course.gates.length}`, dist: Math.max(0, gate.z - p.z), x: gate.x, y: gate.y, z: gate.z };
  const strip = course.strip;
  return { label: 'LAND ON THE STRIP', dist: Math.max(0, strip.z - p.z), x: strip.x, y: strip.y + 8, z: strip.z + 120 };
}
