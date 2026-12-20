// input.js — keyboard, mouse and touch merged into one pilot demand.
// Mouse position relative to screen centre banks and pitches the plane;
// keys override while held; touch drag steers, a second finger boosts.

export function makeInput(canvas) {
  const keys = new Set();
  const mouse = { x: 0, y: 0, active: false };
  const touch = { x: 0, y: 0, active: false, boost: false };
  const pressed = new Set();   // one-shot keys, consumed by the game loop

  addEventListener('keydown', (e) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    if (!e.repeat) pressed.add(e.code);
    keys.add(e.code);
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());

  canvas.addEventListener('pointermove', (e) => {
    const r = canvas.getBoundingClientRect();
    mouse.x = ((e.clientX - r.left) / r.width) * 2 - 1;
    mouse.y = ((e.clientY - r.top) / r.height) * 2 - 1;
    mouse.active = true;
    if (e.pointerType === 'touch') {
      touch.x = mouse.x; touch.y = mouse.y; touch.active = true;
    }
  });
  canvas.addEventListener('pointerdown', (e) => {
    pressed.add('PointerDown');
    if (e.pointerType === 'touch' && touch.active) touch.boost = true;
  });
  canvas.addEventListener('pointerup', () => { touch.active = false; touch.boost = false; });
  canvas.addEventListener('pointerleave', () => { mouse.active = false; });

  const dead = (v, d) => (Math.abs(v) < d ? 0 : v);

  return {
    // Continuous demand for flight.stepFlight.
    demand() {
      let bank = 0, pitch = 0, throttleDelta = 0;
      if (keys.has('KeyA') || keys.has('ArrowLeft')) bank -= 1;
      if (keys.has('KeyD') || keys.has('ArrowRight')) bank += 1;
      if (keys.has('ArrowUp')) pitch += 1;
      if (keys.has('ArrowDown')) pitch -= 1;
      if (bank === 0 && mouse.active) bank = dead(mouse.x * 1.25, 0.06);
      if (pitch === 0 && mouse.active) pitch = dead(-mouse.y * 1.15, 0.06);
      if (keys.has('KeyW')) throttleDelta += 1;
      if (keys.has('KeyS')) throttleDelta -= 1;
      const boost = keys.has('ShiftLeft') || keys.has('ShiftRight') || keys.has('Space') || touch.boost;
      return {
        bank: Math.max(-1, Math.min(1, bank)),
        pitch: Math.max(-1, Math.min(1, pitch)),
        throttleDelta, boost: boost ? 1 : 0,
      };
    },
    // True once per physical press of a code ('Enter', 'KeyR', 'PointerDown'…).
    wasPressed(code) {
      if (pressed.has(code)) { pressed.delete(code); return true; }
      return false;
    },
    anyPressed() {
      const had = pressed.size > 0;
      pressed.clear();
      return had;
    },
  };
}
