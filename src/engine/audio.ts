/** Synthesised sound effects (no audio files). Unlocked on first click. */
let ac: AudioContext | null = null;
let noiseBuf: AudioBuffer | null = null;

export function unlockAudio() {
  try {
    if (!ac) {
      ac = new AudioContext();
      noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ac.state === 'suspended') void ac.resume();
    void loadBatSample();
  } catch {
    ac = null;
  }
}

function noise(dur: number, o: { f?: number; q?: number; g?: number; delay?: number; swell?: boolean } = {}) {
  if (!ac || !noiseBuf) return;
  const t = ac.currentTime + (o.delay ?? 0);
  const src = ac.createBufferSource();
  src.buffer = noiseBuf;
  src.loop = true;
  const flt = ac.createBiquadFilter();
  flt.type = 'bandpass';
  flt.frequency.value = o.f ?? 1000;
  flt.Q.value = o.q ?? 1;
  const g = ac.createGain();
  const peak = o.g ?? 0.2;
  if (o.swell) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + dur * 0.25);
  } else {
    g.gain.setValueAtTime(peak, t);
  }
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(flt).connect(g).connect(ac.destination);
  src.start(t, Math.random() * 0.5);
  src.stop(t + dur + 0.02);
}

function tone(f0: number, f1: number, dur: number, o: { type?: OscillatorType; g?: number; delay?: number } = {}) {
  if (!ac) return;
  const t = ac.currentTime + (o.delay ?? 0);
  const osc = ac.createOscillator();
  osc.type = o.type ?? 'square';
  osc.frequency.setValueAtTime(f0, t);
  osc.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
  const g = ac.createGain();
  g.gain.setValueAtTime(o.g ?? 0.1, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g).connect(ac.destination);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

/** Optional real recording: drop a file at public/sounds/bat-hit.(mp3|wav|ogg) and it replaces the synth. */
let batSample: AudioBuffer | null = null;
let sampleTried = false;
async function loadBatSample() {
  if (sampleTried || !ac) return;
  sampleTried = true;
  for (const ext of ['mp3', 'wav', 'ogg']) {
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}sounds/bat-hit.${ext}`);
      if (!res.ok || !/audio|octet/.test(res.headers.get('content-type') ?? '')) continue;
      batSample = await ac.decodeAudioData(await res.arrayBuffer());
      return;
    } catch { /* try the next extension */ }
  }
}

/**
 * Leather ball on a willow bat. A real bat crack is almost all noise, not pitch,
 * so this is built only from noise: one broadband snap at impact plus noise
 * rung through a few narrow "wood" resonances that die within ~40 ms.
 * No tones, no pitch sweeps, no echo.
 * power 0..1: soft edges are duller and quieter, a middled shot is sharp and loud.
 */
function woodCrack(power: number) {
  if (!ac || !noiseBuf) return;
  const p = Math.max(0, Math.min(1, power));
  const t = ac.currentTime;

  if (batSample) {
    const src = ac.createBufferSource();
    src.buffer = batSample;
    src.playbackRate.value = 0.94 + 0.12 * Math.random();
    const g = ac.createGain();
    g.gain.value = 0.35 + 0.65 * p;
    src.connect(g).connect(ac.destination);
    src.start(t);
    return;
  }

  // limiter so no variant can come out harsh or clipped
  const out = ac.createGain();
  out.gain.value = 0.4 + 0.6 * p;
  const lim = ac.createDynamicsCompressor();
  lim.threshold.value = -10; lim.ratio.value = 12; lim.attack.value = 0.001; lim.release.value = 0.05;
  out.connect(lim).connect(ac.destination);

  /** Noise through a filter. With high q and a short `excite`, the filter itself rings like struck wood. */
  const burst = (type: BiquadFilterType, freq: number, q: number, level: number, decay: number, excite = decay) => {
    const src = ac!.createBufferSource();
    src.buffer = noiseBuf;
    const f = ac!.createBiquadFilter();
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ac!.createGain();
    g.gain.setValueAtTime(level, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + excite);
    src.connect(g).connect(f).connect(out);
    src.start(t, Math.random() * 0.8);
    src.stop(t + decay + 0.05);
  };
  const sine = (freq: number, level: number, decay: number) => {
    const o = ac!.createOscillator();
    o.frequency.value = freq;
    const g = ac!.createGain();
    g.gain.setValueAtTime(level, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    o.connect(g).connect(out);
    o.start(t); o.stop(t + decay + 0.02);
  };
  const v = 0.92 + Math.random() * 0.16;            // small hit-to-hit variation

  switch (woodVariant) {
    case 1: // KNOCK: a 2 ms tap rings narrow resonators, like rapping a plank
      burst('bandpass', 480 * v, 22, 9, 0.12, 0.002);
      burst('bandpass', 1150 * v, 20, 7, 0.08, 0.002);
      burst('bandpass', 2100 * v, 16, 3 + 4 * p, 0.05, 0.002);
      burst('bandpass', 3400 * v, 12, 4 * p, 0.04, 0.002);
      burst('highpass', 2500, 0.5, 0.25 + 0.25 * p, 0.004);
      break;
    case 2: // CRACK: all noise, very short and sharp
      burst('highpass', 1800, 0.5, 0.5 + 0.4 * p, 0.006 + 0.004 * p);
      burst('bandpass', 620 * v, 5, 1.4, 0.045);
      burst('bandpass', 1350 * v, 6, 1.1, 0.03);
      burst('bandpass', 2700 * v, 5, 0.5 + 0.7 * p, 0.018);
      burst('bandpass', 4300 * v, 4, 0.6 * p, 0.012);
      burst('lowpass', 260, 0.7, 0.5 + 0.4 * p, 0.03);
      break;
    case 3: // THWACK: heavier and lower, more body than snap
      burst('lowpass', 900, 0.8, 1.3, 0.06);
      burst('bandpass', 850 * v, 12, 5, 0.1, 0.003);
      burst('bandpass', 300 * v, 8, 4, 0.1, 0.004);
      burst('highpass', 2200, 0.5, 0.3 * p, 0.005);
      break;
    default: // TOCK: clean wood-block tone
      sine(720 * v, 0.6, 0.045);
      sine(1980 * v, 0.3 + 0.2 * p, 0.022);
      burst('highpass', 2000, 0.5, 0.3 + 0.3 * p, 0.004);
  }
}

/** Which synthesised bat sound to use (1-4). Remembered between visits. */
let woodVariant = Number(localStorage.getItem('pg.wood') ?? 1) || 1;
export function setWoodVariant(n: number) {
  woodVariant = n;
  localStorage.setItem('pg.wood', String(n));
  woodCrack(0.9);
}

/** Shared output for the pins: a limiter plus a short dark echo, so the crash sits in a big room. */
let pinBus: GainNode | null = null;
let lastClack = 0;
function pinOut() {
  if (!ac) return null;
  if (pinBus) return pinBus;
  pinBus = ac.createGain();
  const lim = ac.createDynamicsCompressor();
  lim.threshold.value = -12; lim.ratio.value = 10; lim.attack.value = 0.002; lim.release.value = 0.08;
  pinBus.connect(lim).connect(ac.destination);
  const len = Math.floor(ac.sampleRate * 0.7);
  const ir = ac.createBuffer(1, len, ac.sampleRate);
  const d = ir.getChannelData(0);
  let lp = 0;
  for (let i = 0; i < len; i++) {
    lp += ((Math.random() * 2 - 1) - lp) * 0.25;           // darken the tail
    d[i] = lp * Math.pow(1 - i / len, 3);
  }
  const rev = ac.createConvolver(); rev.buffer = ir;
  const wet = ac.createGain(); wet.gain.value = 0.5;
  pinBus.connect(rev).connect(wet).connect(lim);
  return pinBus;
}

/**
 * One hard-maple pin being struck: a 2 ms tap rung through a hollow body resonance
 * and two brighter "clack" partials. Every pin gets a slightly different pitch.
 */
function clack(delay: number, level: number, bright: number) {
  const out = pinOut();
  if (!ac || !noiseBuf || !out || level <= 0.01) return;
  const t = ac.currentTime + delay;
  const k = 0.82 + Math.random() * 0.36;
  const ring = (freq: number, q: number, gain: number, decay: number) => {
    const src = ac!.createBufferSource(); src.buffer = noiseBuf;
    const f = ac!.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
    const g = ac!.createGain();
    g.gain.setValueAtTime(gain * level, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.003);
    src.connect(g).connect(f).connect(out);
    src.start(t, Math.random() * 0.8); src.stop(t + decay);
  };
  ring(540 * k, 14, 7, 0.12);             // hollow body
  ring(1250 * k, 16, 6 * bright, 0.09);   // the "clack"
  ring(2700 * k, 12, 3.5 * bright, 0.06); // hard edge
}

export const sfx = {
  blip() { tone(660, 880, 0.06, { g: 0.04 }); },
  bounce() { tone(170, 80, 0.07, { type: 'sine', g: 0.22 }); noise(0.04, { f: 900, g: 0.06 }); },
  /** Bat on ball. power 0..1 */
  hit(power = 1) { woodCrack(power); },
  wicket() {
    for (let i = 0; i < 4; i++) noise(0.05, { f: 1700 + 450 * i, q: 3, g: 0.2, delay: i * 0.045 });
    tone(480, 110, 0.32, { type: 'triangle', g: 0.1 });
  },
  cheer(big = false) { noise(big ? 1.5 : 0.9, { f: 1300, q: 0.5, g: big ? 0.14 : 0.08, swell: true }); },
  horn() { tone(466, 466, 0.09, { g: 0.05 }); tone(466, 466, 0.14, { g: 0.05, delay: 0.14 }); },
  thud() { tone(140, 70, 0.06, { type: 'sine', g: 0.2 }); noise(0.03, { f: 500, g: 0.08 }); },
  /** Bowling ball rumbling down the lane. */
  roll(v = 1) { noise(1.05, { f: 150, q: 0.7, g: 0.5 * v, swell: true }); },
  /** Ball smashing into the rack: a heavy thump, a tight burst of pin clacks, then pins tumbling in the pit. */
  pins(v = 1) {
    if (!ac) return;
    const out = pinOut();
    if (!out) return;
    const t = ac.currentTime;
    // the ball's weight landing
    const o = ac.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(120, t); o.frequency.exponentialRampToValueAtTime(48, t + 0.14);
    const g = ac.createGain();
    g.gain.setValueAtTime(0.9 * v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    o.connect(g).connect(out); o.start(t); o.stop(t + 0.2);
    for (let i = 0; i < 6; i++) clack(Math.random() * 0.07, v * (0.7 + Math.random() * 0.3), 1);
    const n = v > 0.5 ? 7 : 3;
    for (let i = 0; i < n; i++) {
      const d = 0.1 + Math.pow(Math.random(), 1.4) * 0.6;
      clack(d, v * 0.55 * (1 - d), 0.8);
    }
  },
  /** One pin knocked by another. */
  pinClack(v = 1) {
    if (!ac || ac.currentTime - lastClack < 0.03) return;
    lastClack = ac.currentTime;
    clack(0, v * (0.5 + Math.random() * 0.3), 0.9);
  },
  /** Racket strings on a shuttle: a short bright pop. */
  shuttle(v = 1) { tone(1500, 600, 0.045, { type: 'triangle', g: 0.13 * v }); noise(0.02, { f: 3200, q: 1.5, g: 0.07 * v }); },
  whistle() { tone(2350, 2350, 0.3, { g: 0.022 }); tone(2520, 2480, 0.3, { g: 0.018 }); },
  whoosh() { noise(0.12, { f: 500, q: 0.8, g: 0.05 }); },
  /** Ball through a net: a soft rustle. */
  swish() { noise(0.18, { f: 2600, q: 0.7, g: 0.06, swell: true }); },
  /** Ball off a metal rim. */
  rim() { tone(820, 760, 0.16, { type: 'triangle', g: 0.07 }); tone(1310, 1250, 0.1, { type: 'sine', g: 0.04 }); noise(0.03, { f: 2000, g: 0.05 }); },
  /** Dart into a bristle board. */
  dart() { noise(0.03, { f: 1400, q: 2, g: 0.16 }); tone(220, 160, 0.04, { type: 'sine', g: 0.12 }); },
  /** Stick on a puck, or a puck off the boards. */
  clack() { noise(0.025, { f: 2400, q: 3, g: 0.2 }); tone(700, 500, 0.03, { type: 'triangle', g: 0.06 }); },
  /** A body entering the water; big = a belly flop. */
  splash(big = false) { noise(big ? 0.9 : 0.5, { f: big ? 700 : 1100, q: 0.6, g: big ? 0.2 : 0.11 }); noise(0.3, { f: 3000, q: 0.8, g: 0.04, delay: 0.05 }); },
  /** A golf ball dropping into the cup. */
  cup() { tone(520, 300, 0.08, { type: 'sine', g: 0.14 }); tone(420, 260, 0.07, { type: 'sine', g: 0.1, delay: 0.09 }); },
  /** Putter face on a golf ball. */
  tap() { tone(900, 700, 0.03, { type: 'triangle', g: 0.08 }); noise(0.015, { f: 2500, g: 0.05 }); },
  jingle(up = true) {
    const n = up ? [523, 659, 784, 1047] : [523, 440, 349, 262];
    n.forEach((f, i) => tone(f, f, 0.12, { g: 0.05, delay: i * 0.11 }));
  },
};
