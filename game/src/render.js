// render.js — chase-camera pseudo-3D rendering and the instrument HUD.
// Layered parallax ridges, a projected canyon floor with its river, shaded
// mesas, glowing gates, a big foreground aircraft with lit instruments
// around it: altitude and speed tapes, compass, fuel and hull gauges.

import { clamp, lerp, riverX, CANYON_HALF } from './world.js';
import { objective, STALL_SPEED } from './flight.js';

export const W = 1280, H = 720;
const FOCAL = 580;

let particles = [];
let lastFlash = 0;
let particleSeed = 7;
function prand() { particleSeed = (particleSeed * 16807) % 2147483647; return particleSeed / 2147483647; }

export function resetRender() { particles = []; lastFlash = 0; particleSeed = 7; }

function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const r = clamp(Math.round(((n >> 16) & 255) * f), 0, 255);
  const g = clamp(Math.round(((n >> 8) & 255) * f), 0, 255);
  const b = clamp(Math.round((n & 255) * f), 0, 255);
  return `rgb(${r},${g},${b})`;
}

export function drawScene(ctx, s, ui) {
  const p = s.plane, m = s.mission, course = s.course;
  const shakeX = s.shake * (prand() - 0.5) * 22;
  const shakeY = s.shake * (prand() - 0.5) * 16;
  const horizon = 348 + p.pitch * 105 - clamp(p.vy, -30, 30) * 1.1;
  const roll = -p.bank * 0.34;

  const project = (x, y, z) => {
    const dz = z - p.z;
    if (dz < 3) return null;
    let sx = W / 2 + ((x - p.x) * FOCAL) / dz + shakeX;
    let sy = horizon + ((p.y - y) * FOCAL) / dz + shakeY;
    const dx = sx - W / 2, dy = sy - 400;
    const c = Math.cos(roll), sn = Math.sin(roll);
    sx = W / 2 + dx * c - dy * sn;
    sy = 400 + dx * sn + dy * c;
    return { x: sx, y: sy, dz, scale: FOCAL / dz };
  };

  drawSky(ctx, s, horizon);
  drawRidges(ctx, s, horizon);
  drawClouds(ctx, s, project);
  drawFloor(ctx, s, project);
  drawStrip(ctx, s, project);
  drawMesas(ctx, s, project);
  drawGates(ctx, s, project, ui.time);
  drawParticles(ctx, s);
  drawPlane(ctx, s, ui.time);
  if (s.flash > 0) {
    ctx.fillStyle = `rgba(255,214,120,${s.flash * 0.16})`;
    ctx.fillRect(0, 0, W, H);
  }
  drawHud(ctx, s, project, ui);
  if (s.phase === 'title') drawTitle(ctx, s, ui);
  if (s.phase === 'paused') drawPaused(ctx);
  if (s.phase === 'ended') drawEnd(ctx, s);
}

function drawSky(ctx, s, horizon) {
  const m = s.mission;
  const g = ctx.createLinearGradient(0, 0, 0, horizon + 130);
  g.addColorStop(0, m.sky[0]); g.addColorStop(0.45, m.sky[1]);
  g.addColorStop(0.8, m.sky[2]); g.addColorStop(1, m.sky[3]);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // Sun with layered glow, low over the canyon mouth.
  const sunX = W * 0.68 - s.plane.x * 0.55, sunY = horizon - 128;
  for (const [r, a] of [[230, 0.1], [140, 0.16], [74, 0.3]]) {
    const rg = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, r);
    rg.addColorStop(0, m.sun); rg.addColorStop(1, 'rgba(255,220,160,0)');
    ctx.globalAlpha = a; ctx.fillStyle = rg;
    ctx.beginPath(); ctx.arc(sunX, sunY, r, 0, 7); ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = m.sun;
  ctx.beginPath(); ctx.arc(sunX, sunY, 34, 0, 7); ctx.fill();
}

function drawRidges(ctx, s, horizon) {
  const tones = [0.42, 0.62, 0.85];
  s.course.ridges.forEach((pts, layer) => {
    const base = horizon + 6 + layer * 26;
    const amp = 150 - layer * 34;
    const shift = -s.plane.x * (0.16 + layer * 0.22) - s.plane.z * 0.004 * (layer + 1);
    ctx.fillStyle = shade(s.mission.mesa[0], tones[layer]);
    ctx.globalAlpha = 0.55 + layer * 0.2;
    ctx.beginPath();
    ctx.moveTo(-40, base + 90);
    for (let i = 0; i < pts.length; i++) {
      const x = -40 + ((i / (pts.length - 1)) * (W + 80) + shift % 60);
      ctx.lineTo(x, base - pts[i] * amp);
    }
    ctx.lineTo(W + 40, base + 90);
    ctx.closePath(); ctx.fill();
  });
  ctx.globalAlpha = 1;
}

function drawClouds(ctx, s, project) {
  for (const c of s.course.clouds) {
    const z = c.z + ((s.time * c.drift) % 40);
    const pt = project(c.x, c.y, z > s.plane.z + 2600 ? z - 2600 : z);
    if (!pt || pt.dz > 2400) continue;
    const w = Math.min(430, c.s * pt.scale * 1.35), h = w * 0.2;
    if (w < 8 || pt.x < -w || pt.x > W + w) continue;
    ctx.fillStyle = 'rgba(255,244,230,0.3)';
    for (const [ox, oy, ow] of [[0, 0, 1], [-0.32, 0.14, 0.62], [0.34, 0.1, 0.7]]) {
      ctx.beginPath();
      ctx.ellipse(pt.x + ox * w, pt.y + oy * h, (w * ow) / 2, h / 2, 0, 0, 7);
      ctx.fill();
    }
  }
}

function quad(ctx, a, b, c, d, fill) {
  if (!a || !b || !c || !d) return;
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(c.x, c.y); ctx.lineTo(d.x, d.y);
  ctx.closePath(); ctx.fill();
}

function drawFloor(ctx, s, project) {
  const p = s.plane, m = s.mission;
  const step = 60, reach = 2100;
  const z0 = Math.floor(p.z / step) * step;
  for (let z = z0 + reach; z > z0 - step; z -= step) {
    const band = Math.floor(z / step) % 2 === 0;
    quad(ctx,
      project(-340, 0, z + step), project(340, 0, z + step),
      project(340, 0, z), project(-340, 0, z),
      band ? m.floor[0] : m.floor[1]);
    // River ribbon winding down the middle.
    const rx1 = riverX(z), rx2 = riverX(z + step);
    quad(ctx,
      project(rx1 - 13, 0.4, z), project(rx1 + 13, 0.4, z),
      project(rx2 + 13, 0.4, z + step), project(rx2 - 13, 0.4, z + step),
      m.river);
    // Sun glitter on the water, deterministic per segment.
    if (Math.floor(z / step) % 3 === 0) {
      const gl = project(rx1 + 3, 0.6, z + step / 2);
      if (gl && gl.dz < 900) {
        ctx.fillStyle = 'rgba(255,240,200,0.55)';
        ctx.beginPath();
        ctx.ellipse(gl.x, gl.y, 9 * gl.scale, 1.6 * gl.scale, 0, 0, 7);
        ctx.fill();
      }
    }
  }
  // Distance haze so the canyon melts into the sky.
  const hz = ctx.createLinearGradient(0, 250, 0, 470);
  hz.addColorStop(0, `${m.fog}0.5)`); hz.addColorStop(1, `${m.fog}0)`);
  ctx.fillStyle = hz;
  ctx.fillRect(0, 250, W, 220);
}

function drawStrip(ctx, s, project) {
  const strip = s.course.strip;
  if (strip.z + strip.length < s.plane.z - 60 || strip.z > s.plane.z + 2400) return;
  const hw = strip.width / 2;
  // Mesa-top plateau the strip sits on.
  quad(ctx,
    project(strip.x - hw - 34, strip.y, strip.z + strip.length),
    project(strip.x + hw + 34, strip.y, strip.z + strip.length),
    project(strip.x + hw + 34, strip.y, strip.z - 50),
    project(strip.x - hw - 34, strip.y, strip.z - 50),
    shade(s.mission.mesa[2], 0.92));
  quad(ctx,
    project(strip.x - hw, strip.y + 0.3, strip.z + strip.length),
    project(strip.x + hw, strip.y + 0.3, strip.z + strip.length),
    project(strip.x + hw, strip.y + 0.3, strip.z),
    project(strip.x - hw, strip.y + 0.3, strip.z),
    '#2e2a33');
  // Centreline dashes + threshold bars + edge lights.
  for (let z = strip.z + 26; z < strip.z + strip.length - 20; z += 52) {
    quad(ctx,
      project(strip.x - 1.1, strip.y + 0.5, z + 22), project(strip.x + 1.1, strip.y + 0.5, z + 22),
      project(strip.x + 1.1, strip.y + 0.5, z), project(strip.x - 1.1, strip.y + 0.5, z),
      '#f4ead2');
  }
  for (let z = strip.z + 8; z < strip.z + strip.length; z += 64) {
    for (const side of [-1, 1]) {
      const pt = project(strip.x + side * (hw + 2.5), strip.y + 1.6, z);
      if (!pt) continue;
      ctx.fillStyle = '#ffd76a';
      ctx.beginPath(); ctx.arc(pt.x, pt.y, clamp(2.4 * pt.scale, 1, 6), 0, 7); ctx.fill();
    }
  }
  const label = project(strip.x, strip.y + 16, strip.z + 60);
  if (label && label.dz < 1500) {
    ctx.fillStyle = 'rgba(255,240,210,0.92)';
    ctx.font = `700 ${clamp(15 * label.scale, 10, 30)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('▼ LAND HERE', label.x, label.y);
  }
}

function drawMesas(ctx, s, project) {
  const p = s.plane, m = s.mission;
  for (const mesa of s.course.mesas) {
    if (mesa.z + mesa.d / 2 < p.z - 40 || mesa.z - mesa.d / 2 > p.z + 2200) continue;
    const x0 = mesa.x - mesa.w / 2, x1 = mesa.x + mesa.w / 2;
    const zNear = mesa.z - mesa.d / 2, zFar = mesa.z + mesa.d / 2;
    const tone = 0.82 + mesa.tone * 0.36;
    // Far face, sunlit side, shadow side, then the flat top.
    quad(ctx, project(x0, 0, zFar), project(x1, 0, zFar),
      project(x1, mesa.h, zFar), project(x0, mesa.h, zFar), shade(m.mesa[0], tone));
    const sideX = mesa.x < p.x ? x1 : x0;
    quad(ctx, project(sideX, 0, zNear), project(sideX, 0, zFar),
      project(sideX, mesa.h, zFar), project(sideX, mesa.h, zNear),
      shade(m.mesa[1], tone * (mesa.x < p.x ? 1.08 : 0.72)));
    quad(ctx, project(x0, 0, zNear), project(x1, 0, zNear),
      project(x1, mesa.h, zNear), project(x0, mesa.h, zNear), shade(m.mesa[1], tone * 0.78));
    // Strata bands on the near face.
    for (let i = 1; i <= 3; i++) {
      const y = (mesa.h * i) / 4;
      quad(ctx, project(x0, y - 1.6, zNear), project(x1, y - 1.6, zNear),
        project(x1, y + 1.6, zNear), project(x0, y + 1.6, zNear),
        shade(m.mesa[2], tone * 0.8));
    }
    quad(ctx, project(x0, mesa.h, zFar), project(x1, mesa.h, zFar),
      project(x1, mesa.h, zNear), project(x0, mesa.h, zNear), shade(m.mesa[2], tone * 1.1));
  }
}

function drawGates(ctx, s, project, time) {
  const gates = s.course.gates;
  for (let i = gates.length - 1; i >= 0; i--) {
    const g = gates[i];
    if (g.z < s.plane.z - 30 || g.z > s.plane.z + 2300) continue;
    const c = project(g.x, g.y, g.z);
    if (!c) continue;
    const r = g.r * c.scale;
    const isNext = i === s.nextGate && s.phase !== 'ended';
    const pulse = isNext ? 1 + Math.sin(time * 5) * 0.035 : 1;
    let ring, glow;
    if (g.state === 'hit') { ring = 'rgba(110,230,160,0.75)'; glow = 'rgba(110,230,160,0.16)'; }
    else if (g.state === 'missed') { ring = 'rgba(200,90,90,0.55)'; glow = 'rgba(200,90,90,0.1)'; }
    else if (isNext) { ring = '#ffd76a'; glow = 'rgba(255,183,71,0.34)'; }
    else { ring = 'rgba(140,220,255,0.8)'; glow = 'rgba(120,200,255,0.14)'; }
    // Beacon column so the next gate reads from far off.
    if (isNext && c.dz > 260) {
      const grad = ctx.createLinearGradient(0, c.y - r * 3.2, 0, c.y + r * 3.2);
      grad.addColorStop(0, 'rgba(255,215,106,0)');
      grad.addColorStop(0.5, 'rgba(255,215,106,0.22)');
      grad.addColorStop(1, 'rgba(255,215,106,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(c.x - Math.max(2, r * 0.05), c.y - r * 3.2, Math.max(4, r * 0.1), r * 6.4);
    }
    ctx.beginPath(); ctx.arc(c.x, c.y, r * pulse, 0, 7);
    ctx.fillStyle = glow; ctx.fill();
    ctx.lineWidth = clamp(r * 0.09, 2, 15);
    ctx.strokeStyle = ring; ctx.stroke();
    ctx.lineWidth = clamp(r * 0.03, 1, 5);
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath(); ctx.arc(c.x, c.y, r * pulse * 0.9, 0, 7); ctx.stroke();
    // Chevrons on the ring, rotating slowly on the target gate.
    const rot = isNext ? time * 0.9 : 0;
    ctx.fillStyle = ring;
    for (let k = 0; k < 4; k++) {
      const a = rot + (k * Math.PI) / 2;
      const cxp = c.x + Math.cos(a) * r * pulse, cyp = c.y + Math.sin(a) * r * pulse;
      const sz = clamp(r * 0.13, 3, 22);
      ctx.save(); ctx.translate(cxp, cyp); ctx.rotate(a + Math.PI / 2);
      ctx.beginPath();
      ctx.moveTo(0, -sz); ctx.lineTo(sz * 0.7, sz * 0.6); ctx.lineTo(-sz * 0.7, sz * 0.6);
      ctx.closePath(); ctx.fill(); ctx.restore();
    }
    if (isNext && c.dz < 1600) {
      ctx.fillStyle = '#fff3d0';
      ctx.font = `800 ${clamp(r * 0.34, 13, 44)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(String(i + 1), c.x, c.y - r * pulse - 12);
    }
  }
}

function drawParticles(ctx, s) {
  const p = s.plane;
  if (s.phase === 'flying' || s.phase === 'title') {
    for (let i = 0; i < 2; i++) {
      particles.push({
        x: W / 2 + (prand() - 0.5) * 26, y: 548 + prand() * 10,
        vx: (prand() - 0.5) * 24 - p.bank * 60, vy: 46 + prand() * 40,
        life: 0.75, r: 3 + prand() * 5,
      });
    }
  }
  if (s.flash > lastFlash + 0.3) {
    for (let i = 0; i < 42; i++) {
      const a = prand() * Math.PI * 2, sp = 90 + prand() * 300;
      particles.push({
        x: W / 2, y: 360, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: 0.9, r: 2 + prand() * 4, spark: true,
      });
    }
  }
  lastFlash = s.flash;
  particles = particles.filter((pt) => pt.life > 0);
  for (const pt of particles) {
    pt.life -= 1 / 60; pt.x += pt.vx / 60; pt.y += pt.vy / 60; pt.r += pt.spark ? 0 : 0.14;
    ctx.fillStyle = pt.spark
      ? `rgba(255,205,90,${clamp(pt.life, 0, 1)})`
      : `rgba(240,230,220,${clamp(pt.life * 0.32, 0, 0.32)})`;
    ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.r, 0, 7); ctx.fill();
  }
  if (particles.length > 420) particles.splice(0, particles.length - 420);
}

// The aircraft: big in frame, banked with the turn, prop disc spinning,
// canopy glinting, nav lights blinking, shadow tracking on the floor.
function drawPlane(ctx, s, time) {
  const p = s.plane;
  const bob = Math.sin(time * 2.1) * 3;
  const cx = W / 2, cy = 512 + bob - p.pitch * 26;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(p.bank * 0.52);
  const wing = (side) => {
    const tipX = side * 252, tipY = -34 - Math.abs(p.bank) * 8;
    const grad = ctx.createLinearGradient(0, 0, tipX, tipY);
    grad.addColorStop(0, '#7c2d3e'); grad.addColorStop(0.55, '#a63d50'); grad.addColorStop(1, '#c65b63');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(side * 26, 6);
    ctx.lineTo(tipX, tipY);
    ctx.lineTo(tipX - side * 16, tipY + 30);
    ctx.lineTo(side * 30, 44);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(40,10,16,0.55)'; ctx.lineWidth = 2; ctx.stroke();
    // Cream stripe + aileron hinge line.
    ctx.strokeStyle = 'rgba(250,230,190,0.9)'; ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(side * 120, -6); ctx.lineTo(side * 196, -22); ctx.stroke();
    ctx.strokeStyle = 'rgba(40,10,16,0.4)'; ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(side * 128, 16); ctx.lineTo(side * 222, -6); ctx.stroke();
    // Nav light: red left, green right, strobing.
    const blink = (time * 1.4) % 1 < 0.12 ? 1 : 0.35;
    ctx.fillStyle = side < 0 ? `rgba(255,70,70,${blink})` : `rgba(80,255,140,${blink})`;
    ctx.beginPath(); ctx.arc(tipX - side * 6, tipY + 12, 6, 0, 7); ctx.fill();
  };
  wing(-1); wing(1);
  // Horizontal stabiliser + fin.
  ctx.fillStyle = '#8c3547';
  ctx.beginPath();
  ctx.moveTo(-96, 78); ctx.lineTo(96, 78); ctx.lineTo(78, 98); ctx.lineTo(-78, 98);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#a63d50';
  ctx.beginPath();
  ctx.moveTo(-7, 96); ctx.lineTo(0, 22); ctx.lineTo(15, 96);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#f4d58a';
  ctx.beginPath();
  ctx.moveTo(-4, 58); ctx.lineTo(1, 30); ctx.lineTo(9, 58);
  ctx.closePath(); ctx.fill();
  // Fuselage: tapered body with sunlit spine and shaded belly.
  const body = ctx.createLinearGradient(-34, 0, 34, 0);
  body.addColorStop(0, '#5e2233'); body.addColorStop(0.42, '#b34a5a');
  body.addColorStop(0.58, '#d97b72'); body.addColorStop(1, '#6e2a3c');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(0, -118);
  ctx.bezierCurveTo(30, -96, 36, -30, 30, 34);
  ctx.bezierCurveTo(26, 76, 14, 102, 0, 106);
  ctx.bezierCurveTo(-14, 102, -26, 76, -30, 34);
  ctx.bezierCurveTo(-36, -30, -30, -96, 0, -118);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(40,10,16,0.5)'; ctx.lineWidth = 2; ctx.stroke();
  // Cream cheatline down the spine.
  ctx.strokeStyle = 'rgba(250,230,190,0.85)'; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.moveTo(0, -104); ctx.lineTo(0, -66); ctx.stroke();
  // Canopy with glint.
  const canopy = ctx.createLinearGradient(-18, -70, 18, -16);
  canopy.addColorStop(0, '#bfe6f2'); canopy.addColorStop(0.5, '#3d6e8c'); canopy.addColorStop(1, '#16283a');
  ctx.fillStyle = canopy;
  ctx.beginPath(); ctx.ellipse(0, -44, 17, 34, 0, 0, 7); ctx.fill();
  ctx.strokeStyle = 'rgba(20,20,30,0.7)'; ctx.lineWidth = 2.5; ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.beginPath(); ctx.ellipse(-6, -60, 4.5, 13, 0.35, 0, 7); ctx.fill();
  // Propeller disc at the nose, blurred arcs + spinner.
  ctx.save();
  ctx.translate(0, -122);
  ctx.fillStyle = 'rgba(30,24,28,0.16)';
  ctx.beginPath(); ctx.ellipse(0, 0, 74, 15, 0, 0, 7); ctx.fill();
  ctx.strokeStyle = 'rgba(30,24,28,0.4)'; ctx.lineWidth = 3;
  for (let i = 0; i < 3; i++) {
    const a = p.prop + (i * Math.PI * 2) / 3;
    ctx.beginPath();
    ctx.ellipse(0, 0, 72, 14, 0, a, a + 0.85);
    ctx.stroke();
  }
  ctx.fillStyle = '#f4d58a';
  ctx.beginPath(); ctx.ellipse(0, 0, 9, 6, 0, 0, 7); ctx.fill();
  ctx.restore();
  ctx.restore();

  // Ground shadow: shrinks and fades with altitude.
  const altFrac = clamp(p.y / 150, 0, 1);
  ctx.fillStyle = `rgba(30,12,10,${0.34 * (1 - altFrac * 0.75)})`;
  ctx.beginPath();
  ctx.ellipse(cx - p.bank * 60, 668 - altFrac * 60, lerp(150, 62, altFrac), lerp(17, 8, altFrac), 0, 0, 7);
  ctx.fill();
}

// ---------------------------------------------------------------- HUD ------
function panel(ctx, x, y, w, h, r = 12) {
  ctx.fillStyle = 'rgba(14,18,28,0.62)';
  ctx.strokeStyle = 'rgba(255,215,140,0.35)';
  ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fill(); ctx.stroke();
}

function tape(ctx, x, y, w, h, value, step, fmt, label, dangerBelow) {
  panel(ctx, x, y, w, h, 10);
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 10); ctx.clip();
  ctx.font = '600 15px system-ui, sans-serif';
  ctx.textAlign = 'center';
  const base = Math.round(value / step) * step;
  for (let v = base - step * 4; v <= base + step * 4; v += step) {
    const yy = y + h / 2 - ((v - value) / step) * 34;
    if (yy < y + 8 || yy > y + h - 8) continue;
    ctx.fillStyle = dangerBelow !== null && v <= dangerBelow ? '#ff8a7a' : 'rgba(235,242,250,0.85)';
    ctx.fillText(fmt(v), x + w / 2, yy + 5);
    ctx.fillRect(x + 6, yy, 10, 2); ctx.fillRect(x + w - 16, yy, 10, 2);
  }
  ctx.restore();
  // Current-value window.
  ctx.fillStyle = dangerBelow !== null && value <= dangerBelow ? '#c93b2e' : '#1d2c42';
  ctx.beginPath(); ctx.roundRect(x + 4, y + h / 2 - 17, w - 8, 34, 7); ctx.fill();
  ctx.strokeStyle = '#ffd76a'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = '#fff6dd';
  ctx.font = '800 21px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(fmt(Math.round(value)), x + w / 2, y + h / 2 + 8);
  ctx.fillStyle = 'rgba(255,220,160,0.9)';
  ctx.font = '700 12px system-ui, sans-serif';
  ctx.fillText(label, x + w / 2, y - 8);
}

function bar(ctx, x, y, w, frac, colour, label, valueText) {
  ctx.fillStyle = 'rgba(235,242,250,0.92)';
  ctx.font = '700 13px system-ui, sans-serif'; ctx.textAlign = 'left';
  ctx.fillText(label, x, y - 6);
  ctx.textAlign = 'right'; ctx.fillText(valueText, x + w, y - 6);
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.beginPath(); ctx.roundRect(x, y, w, 13, 6); ctx.fill();
  ctx.fillStyle = colour;
  if (frac > 0.005) {
    ctx.beginPath(); ctx.roundRect(x, y, Math.max(13, w * clamp(frac, 0, 1)), 13, 6); ctx.fill();
  }
}

function drawHud(ctx, s, project, ui) {
  const p = s.plane;
  if (s.phase === 'title') return;
  const obj = objective(s);

  // Objective, top-left.
  panel(ctx, 22, 20, 300, 74);
  ctx.fillStyle = '#ffd76a'; ctx.font = '800 24px system-ui, sans-serif'; ctx.textAlign = 'left';
  ctx.fillText(obj.label, 40, 54);
  ctx.fillStyle = 'rgba(240,246,252,0.92)'; ctx.font = '600 17px system-ui, sans-serif';
  ctx.fillText(`${Math.round(obj.dist)} m  ·  gates ${s.gatesHit}/${s.course.gates.length}`, 40, 80);

  // Score + clock, top-right.
  panel(ctx, W - 262, 20, 240, 74);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#fff6dd'; ctx.font = '800 27px system-ui, sans-serif';
  ctx.fillText(s.score.toLocaleString('en-US'), W - 42, 54);
  const mm = String(Math.floor(s.time / 60)).padStart(2, '0');
  const ss = String(Math.floor(s.time % 60)).padStart(2, '0');
  ctx.fillStyle = 'rgba(240,246,252,0.92)'; ctx.font = '600 17px system-ui, sans-serif';
  ctx.fillText(`SCORE   ${mm}:${ss} / par ${s.mission.par}s`, W - 42, 80);

  // Compass strip, top-centre.
  panel(ctx, W / 2 - 190, 20, 380, 46, 10);
  ctx.save();
  ctx.beginPath(); ctx.roundRect(W / 2 - 190, 20, 380, 46, 10); ctx.clip();
  ctx.font = '700 16px system-ui, sans-serif'; ctx.textAlign = 'center';
  const names = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
  for (let d = -60; d <= 60; d += 15) {
    const heading = ((Math.round(p.heading / 15) * 15 + d) % 360 + 360) % 360;
    const x = W / 2 + (d - (p.heading % 15)) * 5.4;
    ctx.fillStyle = names[heading] ? '#ffd76a' : 'rgba(235,242,250,0.7)';
    ctx.fillText(names[heading] || String(heading), x, 50);
  }
  ctx.restore();
  ctx.fillStyle = '#ffdf8a';
  ctx.beginPath();
  ctx.moveTo(W / 2 - 8, 20); ctx.lineTo(W / 2 + 8, 20); ctx.lineTo(W / 2, 33);
  ctx.closePath(); ctx.fill();

  // Altitude (ft) and airspeed (kt) tapes.
  tape(ctx, 30, 238, 92, 244, p.y * 10, 100, (v) => String(v), 'ALTITUDE FT', 120);
  tape(ctx, W - 122, 238, 92, 244, p.speed * 1.9, 20, (v) => String(v), 'AIRSPEED KT', STALL_SPEED * 1.9);

  // Fuel, hull, throttle, wind — bottom corners.
  panel(ctx, 22, H - 118, 292, 96);
  bar(ctx, 42, H - 78, 252, p.fuel / s.mission.fuel,
    p.fuel < 18 ? '#ff7a5c' : '#ffc65c', 'FUEL', `${Math.round(p.fuel)}%`);
  bar(ctx, 42, H - 42, 252, p.hull / 100,
    p.hull < 35 ? '#ff7a5c' : '#7ee2a0', 'HULL', `${Math.round(p.hull)}%`);
  panel(ctx, W - 314, H - 118, 292, 96);
  bar(ctx, W - 294, H - 78, 252, p.throttle, '#8fd0ff', 'THROTTLE', `${Math.round(p.throttle * 100)}%`);
  ctx.fillStyle = 'rgba(235,242,250,0.92)';
  ctx.font = '700 13px system-ui, sans-serif'; ctx.textAlign = 'left';
  ctx.fillText('CROSSWIND', W - 294, H - 48);
  ctx.textAlign = 'right';
  ctx.fillText(s.mission.wind === 0 ? 'CALM' : `${s.windNow >= 0 ? '→' : '←'} ${Math.abs(Math.round(s.windNow))} kt`,
    W - 42, H - 48);
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.beginPath(); ctx.roundRect(W - 294, H - 42, 252, 13, 6); ctx.fill();
  ctx.fillStyle = '#c9a6ff';
  const windFrac = clamp(s.windNow / 18, -1, 1);
  ctx.beginPath();
  ctx.roundRect(W - 294 + 126 + Math.min(0, windFrac * 126), H - 42, Math.max(6, Math.abs(windFrac * 126)), 13, 6);
  ctx.fill();

  // Centre reticle + pointer toward the objective.
  ctx.strokeStyle = 'rgba(255,246,221,0.85)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(W / 2, 360, 17, 0, 7); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(W / 2 - 30, 360); ctx.lineTo(W / 2 - 21, 360);
  ctx.moveTo(W / 2 + 21, 360); ctx.lineTo(W / 2 + 30, 360);
  ctx.moveTo(W / 2, 330); ctx.lineTo(W / 2, 339);
  ctx.stroke();
  const target = project(obj.x, obj.y, obj.z);
  if (target && s.phase === 'flying') {
    const dx = target.x - W / 2, dy = target.y - 360;
    const dist = Math.hypot(dx, dy);
    if (dist > 70) {
      const a = Math.atan2(dy, dx);
      const ax = W / 2 + Math.cos(a) * 52, ay = 360 + Math.sin(a) * 52;
      ctx.save(); ctx.translate(ax, ay); ctx.rotate(a);
      ctx.fillStyle = '#ffd76a';
      ctx.beginPath();
      ctx.moveTo(13, 0); ctx.lineTo(-8, -8); ctx.lineTo(-4, 0); ctx.lineTo(-8, 8);
      ctx.closePath(); ctx.fill(); ctx.restore();
    }
  }

  // Message banner + warnings.
  if (s.messageT > 0 && s.phase === 'flying') {
    ctx.globalAlpha = clamp(s.messageT, 0, 1);
    ctx.fillStyle = 'rgba(14,18,28,0.55)';
    const wText = ctx.measureText(s.message).width;
    ctx.font = '800 27px system-ui, sans-serif';
    const bw = Math.max(360, ctx.measureText(s.message).width + 64);
    ctx.beginPath(); ctx.roundRect(W / 2 - bw / 2, 96, bw, 50, 12); ctx.fill();
    ctx.fillStyle = '#ffe9b0'; ctx.textAlign = 'center';
    ctx.fillText(s.message, W / 2, 131);
    ctx.globalAlpha = 1;
  }
  const warn = p.stalled ? '⚠ STALL — NOSE DOWN, ADD POWER'
    : p.fuel <= 0 && s.phase === 'flying' ? '⚠ ENGINE OUT — GLIDE'
    : p.y < 26 && s.phase === 'flying' ? '⚠ TERRAIN' : null;
  if (warn && (ui.time * 2) % 1 < 0.72) {
    ctx.fillStyle = '#ff6a55'; ctx.font = '900 30px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(warn, W / 2, 196);
  }
  if (ui.muted) {
    ctx.fillStyle = 'rgba(240,246,252,0.8)'; ctx.font = '700 15px system-ui, sans-serif'; ctx.textAlign = 'right';
    ctx.fillText('MUTED (M)', W - 42, 118);
  }
}

function drawTitle(ctx, s, ui) {
  ctx.fillStyle = 'rgba(10,8,18,0.34)';
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(20,10,16,0.55)';
  ctx.font = '900 84px system-ui, sans-serif';
  ctx.fillText('SOLSTICE CANYON', W / 2 + 3, 133);
  ctx.fillStyle = '#fff3d0';
  ctx.fillText('SOLSTICE CANYON', W / 2, 130);
  ctx.fillStyle = '#ffd76a'; ctx.font = '800 30px system-ui, sans-serif';
  ctx.fillText('G A T E   R U N N E R', W / 2, 172);
  ctx.fillStyle = 'rgba(248,242,230,0.95)'; ctx.font = '600 20px system-ui, sans-serif';
  ctx.fillText('Thread 12 gates between the mesas. Mind fuel and hull. Land on the strip.', W / 2, 206);

  // Sortie cards.
  ui.missions.forEach((m, i) => {
    const x = W / 2 - 468 + i * 322, y = 448, w = 300, h = 128;
    const selected = m.id === s.mission.id;
    ctx.fillStyle = selected ? 'rgba(38,26,20,0.88)' : 'rgba(14,18,28,0.72)';
    ctx.strokeStyle = selected ? '#ffd76a' : 'rgba(255,215,140,0.3)';
    ctx.lineWidth = selected ? 3.5 : 1.5;
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 16); ctx.fill(); ctx.stroke();
    ctx.textAlign = 'left';
    ctx.fillStyle = selected ? '#ffd76a' : '#f2e8d2';
    ctx.font = '900 25px system-ui, sans-serif';
    ctx.fillText(`${m.id}. ${m.name}`, x + 22, y + 42);
    ctx.fillStyle = 'rgba(240,246,252,0.9)'; ctx.font = '600 16.5px system-ui, sans-serif';
    wrapText(ctx, m.sub, x + 22, y + 72, w - 44, 22);
    ctx.fillStyle = 'rgba(255,220,160,0.85)'; ctx.font = '700 14px system-ui, sans-serif';
    ctx.fillText(`par ${m.par}s · fuel ${m.fuel}%${m.wind ? ` · wind ${m.wind}kt` : ' · calm'}`, x + 22, y + h - 16);
  });

  ctx.textAlign = 'center';
  ctx.fillStyle = '#fff6dd'; ctx.font = '800 25px system-ui, sans-serif';
  const blink = (ui.time * 1.1) % 1 < 0.75;
  if (blink) ctx.fillText('PRESS ENTER OR CLICK TO FLY', W / 2, 640);
  ctx.fillStyle = 'rgba(240,246,252,0.88)'; ctx.font = '600 17px system-ui, sans-serif';
  ctx.fillText('Mouse / A·D bank · ↑·↓ pitch · W/S throttle · Shift boost · P pause · M mute · 1/2/3 sortie', W / 2, 676);
}

function wrapText(ctx, text, x, y, maxW, lineH) {
  const words = text.split(' ');
  let line = '', yy = y;
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxW && line) {
      ctx.fillText(line, x, yy); line = word; yy += lineH;
    } else line = test;
  }
  if (line) ctx.fillText(line, x, yy);
}

function drawPaused(ctx) {
  ctx.fillStyle = 'rgba(10,8,18,0.45)'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#fff3d0'; ctx.font = '900 54px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('PAUSED', W / 2, H / 2 - 8);
  ctx.font = '600 21px system-ui, sans-serif'; ctx.fillStyle = 'rgba(240,246,252,0.92)';
  ctx.fillText('P or Enter to resume · R to restart the sortie', W / 2, H / 2 + 36);
}

function drawEnd(ctx, s) {
  const landed = s.outcome === 'landed';
  ctx.fillStyle = 'rgba(10,8,18,0.42)'; ctx.fillRect(0, 0, W, H);
  panel(ctx, W / 2 - 330, 118, 660, landed ? 452 : 396, 20);
  ctx.textAlign = 'center';
  ctx.fillStyle = landed ? '#8ff0ae' : '#ff9a7a';
  ctx.font = '900 56px system-ui, sans-serif';
  ctx.fillText(landed ? 'CLEAN LANDING' : 'SORTIE LOST', W / 2, 196);
  ctx.fillStyle = 'rgba(248,242,230,0.95)'; ctx.font = '600 21px system-ui, sans-serif';
  ctx.fillText(landed ? `${s.mission.name} complete — the canyon keeps its light.` : (s.crashWhy || ''),
    W / 2, 234);
  const mm = String(Math.floor(s.time / 60)).padStart(2, '0');
  const ss = String(Math.floor(s.time % 60)).padStart(2, '0');
  const rows = [
    ['Gates threaded', `${s.gatesHit} / ${s.course.gates.length}`],
    ['Best chain', `${s.bestChain} in a row`],
    ['Flight time', `${mm}:${ss}  (par ${s.mission.par}s)`],
    ['Fuel / hull left', `${Math.round(s.plane.fuel)}% / ${Math.round(s.plane.hull)}%`],
  ];
  if (landed && s.breakdown) {
    rows.push(['Time bonus', `+${s.breakdown.timeBonus}`]);
    rows.push(['Fuel + hull bonus', `+${s.breakdown.fuelBonus + s.breakdown.hullBonus}`]);
    if (s.breakdown.cleanBonus) rows.push(['Clean sweep bonus', `+${s.breakdown.cleanBonus}`]);
  }
  ctx.font = '600 21px system-ui, sans-serif';
  rows.forEach(([k, v], i) => {
    const y = 292 + i * 36;
    ctx.textAlign = 'left'; ctx.fillStyle = 'rgba(220,230,242,0.85)';
    ctx.fillText(k, W / 2 - 270, y);
    ctx.textAlign = 'right'; ctx.fillStyle = '#fff6dd';
    ctx.fillText(v, W / 2 + 270, y);
  });
  const scoreY = 292 + rows.length * 36 + 26;
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd76a'; ctx.font = '900 44px system-ui, sans-serif';
  ctx.fillText(`SCORE ${s.score.toLocaleString('en-US')}`, W / 2, scoreY);
  ctx.fillStyle = 'rgba(240,246,252,0.92)'; ctx.font = '700 20px system-ui, sans-serif';
  ctx.fillText('R / Enter — fly again · 1/2/3 — change sortie', W / 2, scoreY + 42);
}
