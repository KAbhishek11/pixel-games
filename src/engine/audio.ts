/**
 * Sound effects: short recorded clips from public/sounds (sources in CREDITS.md there),
 * each with a synthesised stand-in for when its file is missing or still loading.
 * Unlocked, and the clips fetched, on the first click.
 */
const rand = (a: number, b: number) => a + Math.random() * (b - a);
let ac: AudioContext | null = null;
let master: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;

export function unlockAudio() {
  try {
    if (!ac) {
      ac = new AudioContext();
      // everything meets here: a limiter, then a trim that undoes the make-up gain the browser adds to it
      master = ac.createGain();
      const lim = ac.createDynamicsCompressor();
      lim.threshold.value = -4; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.001; lim.release.value = 0.12;
      const trim = ac.createGain(); trim.gain.value = 0.76;
      master.connect(lim).connect(trim).connect(ac.destination);
      noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ac.state === 'suspended') void ac.resume();
    void loadBatSample();
    void loadClips();
  } catch {
    ac = null;
  }
}

/** Every clip and how many takes it has: public/sounds/<name>-<take>.m4a */
const CLIPS = {
  // balls, bats and hands
  kick: 3, stick: 3, puck: 2, boards: 1, skate: 2, bounce: 3, ball: 2, 'padel-ball': 3, 'squash-ball': 3, padel: 3, racket: 3, pickle: 3, shuttle: 3,
  vball: 3, vpass: 3, jump: 2, catch: 2, putt: 3, cup: 2, dart: 3, 'dart-wall': 2, rim: 3, net: 2, wicket: 1, pitch: 3, step: 4,
  // wood, stone, glass, clay, water, bodies
  tock: 3, top: 3, 'top-spin': 1, pins: 2, pin: 3, roll: 1, thud: 3, tackle: 2, stone: 3, 'stones-fall': 1,
  marble: 3, marbles: 2, flick: 2, pot: 1, flutter: 2, snip: 2, splash: 2, 'splash-big': 1, oar: 3,
  // people and music
  roar: 2, hurray: 2, clap: 2, applause: 2, groan: 2, boo: 2, whistle: 1, drum: 2, 'dhol-win': 1, 'dhol-lose': 1, win: 1, lose: 1,
};
type Clip = keyof typeof CLIPS;
/** `at` = where the sound starts: AAC puts up to 50 ms of silence in front, and browsers differ on removing it. */
interface Take { buf: AudioBuffer; at: number }
const takes: Partial<Record<Clip, Take[]>> = {};
const lastTake: Partial<Record<Clip, Take>> = {};
/** How loud the clips sit against the synthesised sounds. */
const LEVEL = 0.7;
const lastAt: Partial<Record<Clip, number>> = {};

/** A sound file, or null. Vite's dev server answers a missing file with index.html, hence the type check. */
async function fetchSound(file: string) {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}sounds/${file}`);
    if (!ac || !res.ok || !/audio|octet|mp4/.test(res.headers.get('content-type') ?? '')) return null;
    return await ac.decodeAudioData(await res.arrayBuffer());
  } catch { return null; }
}

let clipsTried = false;
async function loadClips() {
  if (clipsTried) return;
  clipsTried = true;
  const todo = (Object.keys(CLIPS) as Clip[]).flatMap((name) => Array.from({ length: CLIPS[name] }, (_, i) => ({ name, file: `${name}-${i + 1}.m4a` })));
  const worker = async () => {
    for (let job = todo.shift(); job; job = todo.shift()) {
      const buf = await fetchSound(job.file);
      if (!buf) continue;
      const d = buf.getChannelData(0);
      let peak = 0;
      for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]));
      const first = d.findIndex((v) => Math.abs(v) > peak * 0.03);
      (takes[job.name] ??= []).push({ buf, at: Math.max(0, first / buf.sampleRate - 0.001) });
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
}

/**
 * Play a recorded clip: never the same take twice running, and a little different in pitch and level each time.
 * False if there is no recording to play, so the caller can synthesise one. Repeats inside `gap` seconds are dropped.
 */
function play(name: Clip, g: number, o: { vary?: number; rate?: number; delay?: number; dur?: number; gap?: number } = {}): boolean {
  const all = takes[name];
  if (!ac || !master || !all?.length) return false;
  const t = ac.currentTime + (o.delay ?? 0);
  if (Math.abs(t - (lastAt[name] ?? -9)) < (o.gap ?? 0.04)) return true;
  lastAt[name] = t;
  const pool = all.length > 1 ? all.filter((k) => k !== lastTake[name]) : all;
  const take = lastTake[name] = pool[Math.floor(Math.random() * pool.length)];
  const vary = o.vary ?? 0.05;
  const src = ac.createBufferSource();
  src.buffer = take.buf;
  src.playbackRate.value = (o.rate ?? 1) * (1 + (Math.random() * 2 - 1) * vary);
  const amp = ac.createGain(), level = LEVEL * g * (1 - Math.random() * vary * 3);
  amp.gain.setValueAtTime(level, t);
  src.connect(amp).connect(master);
  src.start(t, take.at);
  if (o.dur) {
    amp.gain.setValueAtTime(level, t + o.dur - 0.03);
    amp.gain.linearRampToValueAtTime(0, t + o.dur);
    src.stop(t + o.dur + 0.01);
  }
  return true;
}

/**
 * A puff of moving air, for anything thrown or swung: noise through two soft low-passes that open and
 * close again. No filter peak and no recording, so there is no pitch in it to ring or sound metallic.
 */
function air(dur: number, g: number, top: number) {
  if (!ac || !noiseBuf) return;
  const t = ac.currentTime, src = ac.createBufferSource(), low = ac.createBiquadFilter(), amp = ac.createGain();
  src.buffer = noiseBuf; src.loop = true;
  low.type = 'highpass'; low.frequency.value = 160; low.Q.value = -6;
  let out: AudioNode = src.connect(low);
  for (let i = 0; i < 2; i++) {
    const f = ac.createBiquadFilter();
    f.type = 'lowpass'; f.Q.value = -6;
    f.frequency.setValueAtTime(top * 0.35, t);
    f.frequency.linearRampToValueAtTime(top, t + dur * 0.4);
    f.frequency.linearRampToValueAtTime(top * 0.3, t + dur);
    out = out.connect(f);
  }
  const N = 32, curve = Float32Array.from({ length: N + 1 }, (_, i) => g * Math.sin(Math.PI * (i / N) ** 0.75) ** 2);
  amp.gain.setValueCurveAtTime(curve, t, dur);
  out.connect(amp).connect(master!);
  src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.02);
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
  src.connect(flt).connect(g).connect(master!);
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
  osc.connect(g).connect(master!);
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
    batSample = await fetchSound(`bat-hit.${ext}`);
    if (batSample) return;                            // else try the next extension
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
    src.connect(g).connect(master!);
    src.start(t);
    return;
  }

  // limiter so no variant can come out harsh or clipped
  const out = ac.createGain();
  out.gain.value = 0.4 + 0.6 * p;
  const lim = ac.createDynamicsCompressor();
  lim.threshold.value = -10; lim.ratio.value = 12; lim.attack.value = 0.001; lim.release.value = 0.05;
  const up = ac.createGain(); up.gain.value = 4;       // a new limiter opens slowly and swallows most of the snap
  out.connect(lim).connect(up).connect(master!);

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
  pinBus.connect(lim).connect(master!);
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

/** One blast on a whistle. */
function peep(delay: number, dur: number) {
  if (play('whistle', 0.3, { vary: 0.01, delay, dur, gap: 0.1 })) return;
  tone(2350, 2350, dur / 2, { g: 0.022, delay }); tone(2520, 2480, dur / 2, { g: 0.018, delay });
}

export const sfx = {
  blip() { tone(660, 880, 0.06, { g: 0.04 }); },
  /** A basketball, or any big ball, on the floor. */
  bounce() { if (play('bounce', 0.3)) return; tone(170, 80, 0.07, { type: 'sine', g: 0.22 }); noise(0.04, { f: 900, g: 0.06 }); },
  /** Bat on ball. power 0..1 */
  hit(power = 1) { woodCrack(power); },
  wicket() {
    if (play('wicket', 0.6)) return;
    for (let i = 0; i < 4; i++) noise(0.05, { f: 1700 + 450 * i, q: 3, g: 0.2, delay: i * 0.045 });
    tone(480, 110, 0.32, { type: 'triangle', g: 0.1 });
  },
  /** A cricket ball landing on turf: a short dry thud. v = how hard, 0..1. */
  pitch(v = 1) { if (play('pitch', 0.45 * v)) return; tone(150, 90, 0.05, { type: 'sine', g: 0.2 * v }); noise(0.025, { f: 600, g: 0.07 * v }); },
  /** A running footfall on grass. */
  step(v = 1) { if (play('step', 0.2 * v, { vary: 0.08 })) return; noise(0.04, { f: 260, q: 0.8, g: 0.05 * v }); },
  /** The crowd: a stadium roar if big, else a few people going hurray. */
  cheer(big = false) { if (play(big ? 'roar' : 'hurray', big ? 0.4 : 0.27, { vary: 0.03, gap: 0.8 })) return; noise(big ? 1.5 : 0.9, { f: 1300, q: 0.5, g: big ? 0.14 : 0.08, swell: true }); },
  /** A scooter's toot. */
  horn() { tone(466, 466, 0.09, { g: 0.05 }); tone(466, 466, 0.14, { g: 0.05, delay: 0.14 }); },
  /** Something solid hitting the ground, a wall or a body. */
  thud() { if (play('thud', 0.45)) return; tone(140, 70, 0.06, { type: 'sine', g: 0.2 }); noise(0.03, { f: 500, g: 0.08 }); },
  /** Bowling ball rumbling down the lane. */
  roll(v = 1) { if (play('roll', 0.6 * v, { gap: 0 })) return; noise(1.05, { f: 150, q: 0.7, g: 0.5 * v, swell: true }); },
  /** Ball smashing into the rack: a heavy thump, a tight burst of pin clacks, then pins tumbling in the pit. */
  pins(v = 1) {
    if (!ac || play('pins', 0.75 * v, { gap: 0 })) return;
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
    if (play('pin', 0.35 * v, { vary: 0.12, gap: 0.03 })) return;
    clack(0, v * (0.5 + Math.random() * 0.3), 0.9);
  },
  /** Racket strings on a shuttle: a soft short thwop. */
  shuttle(v = 1) { if (play('shuttle', 0.42 * v)) return; tone(420, 260, 0.04, { type: 'sine', g: 0.12 * v }); noise(0.035, { f: 1500, q: 0.6, g: 0.1 * v }); },
  /** The referee. */
  whistle() { peep(0, 0.6); },
  /** Time up: two short blasts and a long one. */
  fullTime() { peep(0, 0.2); peep(0.3, 0.2); peep(0.6, 0.6); },
  /** Something swung fast: a bat, a danda, a body through the air. */
  whoosh() { air(rand(0.17, 0.21), 0.65, 1500); },
  /** A ball or a top leaving the hand: shorter and quieter. */
  toss() { air(rand(0.11, 0.14), 0.6, 1200); },
  /** Ball through a net: a soft rustle. */
  swish() { if (play('net', 0.36)) return; noise(0.18, { f: 2600, q: 0.7, g: 0.06, swell: true }); },
  /** Basketball off the rim: mostly the thump of the ball, with a short dull clank from the iron. */
  rim() { if (play('rim', 0.36)) return; tone(230, 170, 0.14, { type: 'triangle', g: 0.14 }); noise(0.09, { f: 900, q: 0.8, g: 0.08 }); },
  /** Dart into a bristle board. */
  dart() { if (play('dart', 0.45)) return; noise(0.03, { f: 1400, q: 2, g: 0.16 }); tone(220, 160, 0.04, { type: 'sine', g: 0.12 }); },
  /** A dart leaving the fingers: a light flick of air. */
  dartThrow() { air(rand(0.07, 0.09), 0.45, 2000); },
  /** A dart that missed the board. */
  dartWall() { if (!play('dart-wall', 0.4)) this.thud(); },
  /** Stick on a puck. */
  clack() { if (play('puck', 0.4)) return; noise(0.025, { f: 2400, q: 3, g: 0.2 }); tone(700, 500, 0.03, { type: 'triangle', g: 0.06 }); },
  /** A body entering the water; big = a belly flop. */
  splash(big = false) { if (play(big ? 'splash-big' : 'splash', big ? 0.65 : 0.45)) return; noise(big ? 0.9 : 0.5, { f: big ? 700 : 1100, q: 0.6, g: big ? 0.2 : 0.11 }); noise(0.3, { f: 3000, q: 0.8, g: 0.04, delay: 0.05 }); },
  /** A golf ball dropping into the cup. */
  cup() { if (play('cup', 0.4)) return; tone(520, 300, 0.08, { type: 'sine', g: 0.14 }); tone(420, 260, 0.07, { type: 'sine', g: 0.1, delay: 0.09 }); },
  /** Putter face on a golf ball. */
  tap(v = 1) { if (play('putt', 0.3 * v)) return; tone(900, 700, 0.03, { type: 'triangle', g: 0.08 }); noise(0.015, { f: 2500, g: 0.05 }); },
  /** Bodies hitting the mat in a tackle. */
  tackle() { if (!play('tackle', 0.6)) this.thud(); },
  /** A finger flicking a marble off the ground. */
  flick(v = 1) { if (!play('flick', 0.25 + 0.25 * v)) this.tap(); },
  /** A won marble dropped in with the others in your hand. */
  marbles() { if (!play('marbles', 0.3)) this.clack(); },
  /** Glass marble on glass marble, v = 0..1. */
  marble(v = 1) { if (!play('marble', 0.1 + 0.26 * v, { vary: 0.08, gap: 0.03 })) this.clack(); },
  /** A clay pot smashing. */
  pot() { if (!play('pot', 0.75)) this.pins(0.5); },
  /** Kite paper rattling in the wind. */
  flutter() { if (!play('flutter', 0.3)) this.whoosh(); },
  /** A kite string being cut. */
  snip() { if (!play('snip', 0.45)) this.tap(); },
  /** A wooden top set spinning off its string. */
  topSpin() { if (!play('top-spin', 0.4)) this.whoosh(); },
  /** Two wooden tops knocking together, v = 0..1. */
  topClash(v = 1) { if (!play('top', 0.15 + 0.27 * v)) this.clack(); },
  /** A bank of oars pulling through water. */
  oar() { if (!play('oar', 0.5)) this.splash(); },
  /** One stroke on a big Indian drum, v = 0..1. */
  drum(v = 1) { if (!play('drum', 0.65 * v, { vary: 0.03 })) this.thud(); },
  /** Flat stone set down on flat stone. */
  stone() { if (!play('stone', 0.45)) this.clack(); },
  /** A pile of flat stones knocked over. */
  stonesFall() { if (!play('stones-fall', 0.75)) this.pins(0.6); },
  /** A ball caught in the hands. */
  catch() { if (!play('catch', 0.45)) this.tap(); },
  /** A boot on a football, v = 0..1. */
  kick(v = 1) { if (!play('kick', 0.35 + 0.35 * v)) this.thud(); },
  /** The crowd booing, for a big moment lost: a goal, a missed penalty, a wicket. */
  boo() { if (!play('boo', 0.32, { vary: 0.03, gap: 0.8 })) this.groan(); },
  /** The crowd's sigh at a small miss. */
  groan() { if (!play('groan', 0.27, { vary: 0.03, gap: 0.8 })) this.thud(); },
  /** Hockey stick on a hard ball. */
  stick(v = 1) { if (!play('stick', 0.3 + 0.25 * v)) this.clack(); },
  /** A puck off the boards. */
  boards() { if (!play('boards', 0.5)) this.clack(); },
  /** Skates pushing off on ice. */
  skate() { if (!play('skate', 0.25)) this.whoosh(); },
  /** Racket on ball: a padel bat is a dull pock, squash strings thwack, a pickleball paddle pops. */
  racket(kind: 'padel' | 'squash' | 'pickleball') { if (!play(kind === 'padel' ? 'padel' : kind === 'squash' ? 'racket' : 'pickle', 0.48)) { this.shuttle(0.7); this.thud(); } },
  /** The ball off a floor or a wall: felt and rubber for padel, soft rubber for squash, hollow plastic for pickleball. */
  ballBounce(kind: 'padel' | 'squash' | 'pickleball', v = 1) { if (!play(kind === 'padel' ? 'padel-ball' : kind === 'squash' ? 'squash-ball' : 'ball', 0.4 * v)) this.bounce(); },
  /** Open hand on a volleyball: a serve or a spike, v = 0..1. */
  spike(v = 1) { if (!play('vball', 0.3 + 0.25 * v)) this.thud(); },
  /** A volleyball off the forearms or fingers. */
  volley(v = 1) { if (!play('vpass', 0.4 * v)) this.thud(); },
  /** Shoes pushing off a wooden court. */
  jump() { if (!play('jump', 0.25)) this.step(1); },
  /** A hand on a shoulder or a body. */
  bump(v = 1) { if (!play('vpass', 0.36 * v)) this.pat(2); },
  /** A light pat on the back: a soft puff of cloth with no note in it. */
  pat(v = 1) { noise(0.06, { f: 420, q: 0.4, g: 0.3 * v }); noise(0.02, { f: 1300, q: 0.4, g: 0.07 * v }); },
  /** Hard wood on hard wood, like danda on gilli, v = 0..1. */
  tock(v = 1) { if (!play('tock', 0.16 + 0.21 * v)) this.hit(v); },
  /** A small crowd clapping. */
  clap() { if (!play('clap', 0.26, { vary: 0.03, gap: 0.8 })) this.cheer(); },
  /** Polite applause from a golf gallery. */
  applause(v = 1) { if (!play('applause', 0.28 * v, { vary: 0.03, gap: 0.8 })) this.clap(); },
  /** The dhol's flourish at the end of an Indian game: a lively roll if won, a slow falling one if not. */
  dhol(up = true, delay = 0) { if (!play(up ? 'dhol-win' : 'dhol-lose', 0.6, { vary: 0.02, delay })) this.jingle(up); },
  /** A short marimba phrase, up for a win and down for a loss. */
  jingle(up = true) {
    if (play(up ? 'win' : 'lose', 0.42, { vary: 0, gap: 0.3 })) return;
    const n = up ? [523, 659, 784, 1047] : [523, 440, 349, 262];
    n.forEach((f, i) => tone(f, f, 0.12, { g: 0.05, delay: i * 0.11 }));
  },
};
