// main.js — game loop, sortie selection, title attract mode, screenshot mode.
// ?shot=title|play|storm|end renders one deterministic frame for the maker's
// screenshots; normal play runs a fixed-step simulation under rAF.

import { MISSIONS, clamp } from './world.js';
import { newSortie, startFlying, stepFlight, objective } from './flight.js';
import { makeInput } from './input.js';
import { makeAudio } from './audio.js';
import { drawScene, resetRender, W, H } from './render.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const input = makeInput(canvas);
const audio = makeAudio();
const params = new URLSearchParams(location.search);
const shot = params.get('shot');

let sortie = newSortie(MISSIONS[0]);
let uiTime = 0;

// Gentle autopilot: used for the title backdrop and screenshot staging,
// never while the player is flying.
function autopilot(s) {
  const obj = objective(s);
  const p = s.plane;
  return {
    bank: clamp((obj.x - p.x) / 46, -0.85, 0.85),
    pitch: clamp((obj.y - p.y) / 34, -0.7, 0.7),
    throttleDelta: p.speed < 76 ? 0.7 : p.speed > 92 ? -0.7 : 0,
    boost: 0,
  };
}

function pickMission(index, flyNow) {
  sortie = newSortie(MISSIONS[clamp(index, 0, MISSIONS.length - 1)]);
  resetRender();
  if (flyNow) startFlying(sortie);
}

function drainEvents() {
  for (const e of sortie.events) audio.cue(e);
  sortie.events.length = 0;
}

function handleKeys() {
  if (input.wasPressed('KeyM')) audio.toggleMute();
  const digit = ['Digit1', 'Digit2', 'Digit3'].findIndex((c) => input.wasPressed(c));
  if (digit >= 0 && sortie.phase !== 'flying') pickMission(digit, false);
  const confirm = input.wasPressed('Enter') || input.wasPressed('PointerDown');
  if (confirm) {
    audio.unlock();
    if (sortie.phase === 'title') startFlying(sortie);
    else if (sortie.phase === 'paused') sortie.phase = 'flying';
    else if (sortie.phase === 'ended') pickMission(sortie.mission.id - 1, true);
  }
  if (input.wasPressed('KeyP')) {
    if (sortie.phase === 'flying') sortie.phase = 'paused';
    else if (sortie.phase === 'paused') sortie.phase = 'flying';
  }
  if (input.wasPressed('KeyR') && sortie.phase !== 'title') {
    pickMission(sortie.mission.id - 1, true);
  }
}

const STEP = 1 / 120;
let accumulator = 0;
let lastStamp = performance.now();

function frame(stamp) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.1, (stamp - lastStamp) / 1000);
  lastStamp = stamp;
  uiTime += dt;
  handleKeys();

  accumulator += dt;
  while (accumulator >= STEP) {
    accumulator -= STEP;
    if (sortie.phase === 'flying') {
      stepFlight(sortie, input.demand(), STEP);
    } else if (sortie.phase === 'title') {
      // Attract mode: the plane flies the canyon behind the title.
      sortie.phase = 'flying';
      stepFlight(sortie, autopilot(sortie), STEP);
      if (sortie.phase === 'flying') sortie.phase = 'title';
      else pickMission(sortie.mission.id - 1, false);
      sortie.events.length = 0;
    }
  }
  drainEvents();
  audio.engineNote(sortie.plane.throttle, sortie.plane.speed, sortie.phase === 'flying');
  drawScene(ctx, sortie, { time: uiTime, missions: MISSIONS, muted: audio.muted });
}

// Deterministic screenshot staging: step the real simulation with the
// autopilot to a composed moment, then draw exactly one frame.
function stageShot(name) {
  const stepFor = (seconds) => {
    const steps = Math.round(seconds / STEP);
    for (let i = 0; i < steps; i++) {
      if (sortie.phase === 'title') {
        sortie.phase = 'flying';
        stepFlight(sortie, autopilot(sortie), STEP);
        if (sortie.phase === 'flying') sortie.phase = 'title';
      } else {
        stepFlight(sortie, autopilot(sortie), STEP);
      }
      sortie.events.length = 0;
    }
    uiTime += seconds;
  };
  if (name === 'title') {
    pickMission(0, false);
    stepFor(4.0);
  } else if (name === 'play') {
    pickMission(0, true);
    stepFor(9.0);
  } else if (name === 'storm') {
    pickMission(1, true);
    stepFor(17.0);
  } else if (name === 'end') {
    pickMission(2, true);
    stepFor(9.0);
    sortie.phase = 'ended';
    sortie.outcome = 'landed';
    sortie.gatesHit = 11; sortie.gatesMissed = 1; sortie.bestChain = 7; sortie.nextGate = 12;
    sortie.time = 81.4; sortie.plane.fuel = 23; sortie.plane.hull = 86;
    sortie.breakdown = { timeBonus: 79, fuelBonus: 207, hullBonus: 516, cleanBonus: 0 };
    sortie.score = 8940;
  } else {
    pickMission(0, true);
    stepFor(8);
  }
  drawScene(ctx, sortie, { time: uiTime, missions: MISSIONS, muted: false });
  document.title = `shot:${name}:ready`;
}

if (shot) stageShot(shot);
else requestAnimationFrame(frame);

// Exposed for local validation harnesses; harmless in play.
window.__solstice = { get sortie() { return sortie; }, MISSIONS, W, H };
