// audio.js — synthesized engine and cues, no audio files.
// A low sawtooth + filtered noise tracks throttle and speed; gates chime,
// scrapes thud. Created lazily on the first user gesture; M mutes.

export function makeAudio() {
  let ctx = null, engine = null, engineGain = null, noiseGain = null, muted = false;

  function ensure() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    engine = ctx.createOscillator();
    engine.type = 'sawtooth';
    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass'; lowpass.frequency.value = 420;
    engineGain = ctx.createGain(); engineGain.gain.value = 0;
    engine.connect(lowpass).connect(engineGain).connect(ctx.destination);
    engine.start();

    const len = ctx.sampleRate * 1.5;
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource();
    noise.buffer = buffer; noise.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass'; band.frequency.value = 900; band.Q.value = 0.6;
    noiseGain = ctx.createGain(); noiseGain.gain.value = 0;
    noise.connect(band).connect(noiseGain).connect(ctx.destination);
    noise.start();
  }

  function tone(freq, dur, type = 'sine', gain = 0.16, slideTo = null) {
    if (!ctx || muted) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type; osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(ctx.destination);
    osc.start(t); osc.stop(t + dur + 0.02);
  }

  return {
    unlock() { ensure(); },
    toggleMute() { muted = !muted; return muted; },
    get muted() { return muted; },
    // Called every frame while flying; silent on title/end screens.
    engineNote(throttle, speed, flying) {
      if (!ctx) return;
      const t = ctx.currentTime;
      const on = flying && !muted;
      engine.frequency.setTargetAtTime(52 + throttle * 88 + speed * 0.35, t, 0.08);
      engineGain.gain.setTargetAtTime(on ? 0.028 + throttle * 0.05 : 0, t, 0.12);
      noiseGain.gain.setTargetAtTime(on ? 0.006 + speed * 0.00022 : 0, t, 0.15);
    },
    cue(name) {
      if (!ctx || muted) return;
      if (name === 'chime') { tone(880, 0.22); tone(1318, 0.3, 'sine', 0.12); }
      else if (name === 'chimeHi') { tone(1046, 0.2); tone(1568, 0.34, 'sine', 0.14); tone(2093, 0.4, 'sine', 0.08); }
      else if (name === 'miss') tone(220, 0.3, 'triangle', 0.14, 164);
      else if (name === 'scrape') tone(90, 0.28, 'square', 0.12, 55);
      else if (name === 'crash') { tone(70, 0.9, 'square', 0.2, 34); tone(180, 0.5, 'sawtooth', 0.1, 60); }
      else if (name === 'alarm') { tone(1180, 0.16, 'square', 0.07); setTimeout(() => tone(1180, 0.16, 'square', 0.07), 210); }
      else if (name === 'launch') tone(392, 0.35, 'triangle', 0.12, 784);
      else if (name === 'landed') { tone(659, 0.25); setTimeout(() => tone(880, 0.25), 160); setTimeout(() => tone(1318, 0.45), 320); }
    },
  };
}
