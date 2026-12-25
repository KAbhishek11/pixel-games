import type { Game, GameEntry } from '../../engine/types';
import { W, sx, sy, depth, setView, rand, clamp, lerp } from '../../engine/iso';
import { SX, SY } from '../../engine/isodraw';
import { drawPuppet, pose, type Look, type Pose } from '../../engine/puppet';
import { drawText, textWidth } from '../../engine/font';
import { sfx } from '../../engine/audio';
import { person, shade } from '../cricket/venue';
import { Lane, Card, FOUL, HEAD, LW } from './lane';
import { buildScene, props, drawBall, mix, LANES, LANE_NEON, XW, type Scene, type Prop } from './scene';

const FRAMES = 5;
const MINE = 2;                 // which lane the player bowls on
const STAND = 58, RELEASE = 44; // bowler waits at STAND and lets go at RELEASE
const APPROACH_T = 0.75;
const SPEED = 135;
const AIM = 12.5;               // the aim arrow sweeps this far either side of centre (past the gutters)

type Phase = 'aim' | 'approach' | 'roll' | 'sweep' | 'over';

interface Body { x: number; y: number; look: Look; pose: Pose; facing: 1 | -1; hop: number; lane?: number; turn?: 'away' | 'toward' }

/** Everything under the alley's lights is a little darker and a little purple. */
function dim(l: Look): Look {
  const d = (c: string) => mix(shade(c, 0.8), '#2a1f5a', 0.16);
  return { ...l, shirt: d(l.shirt), shade: d(l.shade), pants: d(l.pants), skin: d(l.skin), hat: d(l.hat), hair: d(l.hair) };
}

/** One lane with its bowler and scorecard. The player and the other bowlers all run through this. */
interface Alley {
  lane: Lane; card: Card; who: Body; color: string;
  phase: Phase; t: number; off: number; before: number; rerack: boolean; swept: boolean; gutter: boolean; crashed: boolean;
  wait: number; last: string;
}

interface Popup { text: string; x: number; y: number; t: number; color: string; scale: number }

export class Bowling implements Game {
  private s: Scene = buildScene();
  private furniture: Prop[] = props();
  private alleys: Alley[];
  private crowd: Body[] = [];
  private strollers: { b: Body; a: number; z: number; speed: number; ph: number }[] = [];
  private popups: Popup[] = [];
  private now = 0;
  private sweep = Math.random();
  private cheer = 0;
  private best = Number(localStorage.getItem('pg.bowling.best') ?? 0);
  private newBest = false;
  private auto = new URLSearchParams(location.search).has('auto');

  constructor() {
    const me: Look = { shirt: '#f4f1e8', shade: '#cfcabb', pants: '#2b2b3a', skin: '#e0ac7e', hat: '#e0343f', hair: '#2a211c' };
    const colors = ['#3f8fe0', '#3fd07a', '#e0343f', '#e0a83f'];
    this.alleys = LANES.map((c, i) => ({
      lane: new Lane(c), card: new Card(i === MINE ? FRAMES : 10),
      who: { x: STAND, y: c, look: i === MINE ? me : dim(person(i * 5 + 2, { cap: i === 1 })), pose: pose(), facing: -1, hop: 0, turn: 'away' },
      color: colors[i], phase: 'aim', t: 0, off: 0, before: 10, rerack: false, swept: false, gutter: false, crashed: false,
      wait: 1 + i * 1.3 + rand(0, 2), last: '',
    }));
    this.alleys.forEach((a, i) => {
      a.lane.onHit = (_v, ball) => {
        const vol = i === MINE ? 1 : 0.2;
        if (!ball || a.crashed) { sfx.pinClack(vol); return; }   // every later knock is its own clack
        a.crashed = true;
        sfx.pins(vol);
      };
    });

    // friends waiting their turn, people at the tables, the counter and the arcade
    const spots: [number, number, number?][] = [
      [67, -52, 0], [67, -45, 0], [73, -40, 0], [67, -20, 1], [72, -10, 1], [67, 11, 2], [67, 18, 2], [73, 26, 2], [67, 41, 3], [67, 50, 3],
      [78, -26], [86, -18], [80, 30], [88, 26], [76, -58.5], [75, -50], [90, -50], [81, -24], [92, 2],
    ];
    spots.forEach(([x, y, lane], i) => this.crowd.push({ x, y, look: dim(person(i * 3 + 11, { cap: i % 4 === 0 })), pose: pose(), facing: i % 2 ? 1 : -1, hop: 0, lane, turn: lane === undefined && i % 3 === 0 ? undefined : 'away' }));
    for (let i = 0; i < 2; i++) {
      this.strollers.push({ b: { x: 0, y: 0, look: dim(person(40 + i * 9)), pose: pose(), facing: 1, hop: 0 }, a: 88 + i * 4, z: 0, speed: 0.045 + i * 0.012, ph: i * 0.5 });
    }
    this.popup('YOU', sx(STAND, LANES[MINE]), sy(STAND, LANES[MINE]) - 30, LANE_NEON[MINE], 1, -1.5);
  }

  private get me() { return this.alleys[MINE]; }

  private popup(text: string, x: number, y: number, color: string, scale = 1, t = 0) {
    x = clamp(x, textWidth(text, scale) / 2 + 2, W - textWidth(text, scale) / 2 - 2);
    this.popups.push({ text, x, y, t, color, scale });
  }

  onClick() {
    const a = this.me;
    if (a.phase === 'over') {
      if (a.t > 0.8) { sfx.blip(); a.card = new Card(FRAMES); a.lane.rack(); a.before = 10; a.phase = 'aim'; a.t = 0; this.newBest = false; }
      return;
    }
    if (a.phase === 'aim' && a.t > 0.25) { this.start(a, this.aimOffset()); sfx.blip(); }
  }

  private aimOffset() { return -AIM + 2 * AIM * (1 - Math.abs(2 * this.sweep - 1)); }

  private start(a: Alley, off: number) {
    a.off = off; a.phase = 'approach'; a.t = 0;
    a.gutter = false; a.crashed = false; a.before = a.lane.standing();
  }

  /** The ball is done: count pins, score it, and say what happened. */
  private finish(a: Alley, mine: boolean) {
    const left = a.lane.standing(), k = a.before - left;
    const strike = a.before === 10 && k === 10, spare = a.before < 10 && left === 0;
    a.rerack = a.card.add(k);
    a.last = strike ? 'X' : spare ? '/' : String(k);
    a.phase = 'sweep'; a.t = 0; a.swept = false;
    const px = sx(HEAD, a.lane.c), py = sy(HEAD, a.lane.c) - 26;
    if (mine) {
      if (strike) { this.popup('STRIKE!', px, py, '#ffe66b', 2); sfx.cheer(); this.cheer = 1.6; }
      else if (spare) { this.popup('SPARE!', px, py, '#3ff0ff', 2); sfx.clap(); this.cheer = 1.1; }
      else this.popup(a.gutter && k === 0 ? 'GUTTER' : String(k), px, py, '#fff', k === 0 ? 1 : 2);
    } else if (strike || spare) {
      this.popup(strike ? 'STRIKE' : 'SPARE', px, py + 6, mix(LANE_NEON[LANES.indexOf(a.lane.c)], '#000000', 0.25));
      for (const c of this.crowd) if (c.lane === LANES.indexOf(a.lane.c)) c.hop = 1;
    }
  }

  update(dt: number) {
    this.now += dt;
    const period = Math.max(1.0, 1.7 - this.me.card.frame * 0.12);
    this.sweep = (this.sweep + dt / period) % 1;

    this.alleys.forEach((a, i) => {
      const mine = i === MINE, w = a.who;
      a.t += dt;
      a.lane.step(dt);
      if (a.lane.ball?.gutter) a.gutter = true;
      switch (a.phase) {
        case 'aim':
          w.x = STAND; w.facing = -1; w.turn = 'away';
          w.pose = pose({ armF: 0.5, armB: 0.2 });
          if (!mine || this.auto) {
            a.wait -= dt;
            // other bowlers are decent but not perfect; second balls aim at what is left
            if (a.wait <= 0) this.start(a, mine ? rand(-AIM, AIM) : clamp(2.2 + (Math.random() + Math.random() + Math.random() - 1.5) * 6, -AIM, AIM));
          }
          break;
        case 'approach': {
          const u = clamp(a.t / APPROACH_T, 0, 1);
          const nx = lerp(STAND, RELEASE, u);
          const step = w.pose.step + (w.x - nx) * 0.45;
          w.x = nx;
          w.pose = pose({ step, stride: 1, lean: 1, crouch: u > 0.75 ? 2 : 0, armB: 0.6,
            armF: u < 0.55 ? lerp(0.5, -1.6, u / 0.55) : lerp(-1.6, 1.4, (u - 0.55) / 0.45) });
          if (u >= 1) {
            a.lane.roll(a.off, SPEED * (mine ? 1 : rand(0.85, 1.05)), a.color);
            a.phase = 'roll'; a.t = 0;
            sfx.roll(mine ? 1 : 0.18);
          }
          break;
        }
        case 'roll':
          w.pose = a.t < 0.6 ? pose({ crouch: 2, lean: 2, armF: 2.5, armB: -0.6, stride: 1, step: 1.2 }) : pose({ armF: 0.2, armB: -0.1 });
          if (a.t > 0.6 && a.lane.settled()) this.finish(a, mine);
          break;
        case 'sweep': {
          const u = clamp(a.t / 0.7, 0, 1);
          w.x = lerp(RELEASE, STAND, u); w.turn = u < 1 ? 'toward' : 'away';
          const s = Math.sin(a.t * 12);
          w.pose = u < 1 ? pose({ step: a.t * 12, stride: 0.8, armF: s * 0.6, armB: -s * 0.6 }) : pose();
          if (a.last === 'X' && a.t < 0.9) w.pose = pose({ armF: 3, armB: -3 });
          if (!a.swept && a.t > 0.6) { a.swept = true; a.lane.clearFallen(); if (a.rerack) a.lane.rack(); }
          if (a.t > 1.3) {
            a.t = 0; a.wait = rand(0.8, 3);
            if (!a.card.done) a.phase = 'aim';
            else if (mine) {
              a.phase = 'over';
              const total = a.card.total();
              this.newBest = total > this.best;
              if (this.newBest) { this.best = total; localStorage.setItem('pg.bowling.best', String(total)); }
              sfx.jingle(this.newBest || total >= 100);
            } else { a.card = new Card(10); a.phase = 'aim'; }
          }
          break;
        }
        case 'over':
          w.x = STAND; w.pose = pose();
          if (this.auto && a.t > 2) this.onClick();
          break;
      }
    });

    this.cheer -= dt;
    for (const c of this.crowd) {
      const up = this.cheer > 0 && (c.lane === MINE || c.lane === undefined && c.x < 84);
      if (up) c.hop = 1;
      c.hop = Math.max(0, c.hop - dt * 0.8);
      c.pose = c.hop > 0 ? pose({ armF: 2.9, armB: -2.9 }) : pose();
    }
    for (const s of this.strollers) {                         // people wandering the concourse
      const u = (this.now * s.speed + s.ph) % 1, tri = 1 - Math.abs(2 * u - 1);
      const pause = tri < 0.04 || tri > 0.96;
      s.b.x = s.a; s.b.y = lerp(-46, 54, tri);
      s.b.facing = u < 0.5 ? 1 : -1;
      const k = Math.sin(this.now * 7);
      s.b.pose = pause ? pose() : pose({ step: this.now * 7, stride: 0.7, armF: k * 0.6, armB: -k * 0.6 });
    }
    for (const p of this.popups) p.t += dt;
    this.popups = this.popups.filter((p) => p.t < 1.3);
  }

  draw(ctx: CanvasRenderingContext2D) {
    const s = this.s, now = this.now;
    ctx.drawImage(s.bg, 0, 0);

    // score monitors over the pins
    this.alleys.forEach((a, i) => {
      const txt = i === MINE ? String(a.card.total()) : a.last || '-';
      drawText(ctx, txt, SX(XW, a.lane.c), SY(XW, a.lane.c) - 25, i === MINE ? '#ffe66b' : '#6ad7a0', { center: true });
    });

    s.strips.draw(ctx, 0.88 + 0.12 * Math.sin(now * 2.2));
    s.steady.draw(ctx, 0.9 + 0.1 * Math.sin(now * 1.3 + 1));
    s.sign.draw(ctx, Math.sin(now * 37) * Math.sin(now * 5.3) > 0.93 ? 0.35 : 1);   // the odd flicker
    ctx.globalCompositeOperation = 'lighter';
    s.spot.forEach((im, i) => {
      const x = -32 + 44 * Math.sin(now * 0.5 + i * 2.1), y = 36 * Math.sin(now * 0.37 + i * 1.7);
      ctx.drawImage(im, SX(x, y) - 36, SY(x, y) - 18);
    });
    ctx.globalCompositeOperation = 'source-over';

    // aim arrow on the player's lane
    const me = this.me;
    if (me.phase === 'aim' || me.phase === 'approach') {
      const off = me.phase === 'aim' ? this.aimOffset() : me.off;
      const c = me.lane.c, gut = Math.abs(off) > LW;
      const blink = me.phase === 'approach' && Math.floor(now * 14) % 2;
      if (!blink) {
        ctx.fillStyle = gut ? '#ff5a5a' : '#ffffff';
        for (let x = FOUL - 6; x > FOUL - 34; x -= 4) ctx.fillRect(SX(x, c + off), SY(x, c + off), 1, 1);
        const X = SX(FOUL - 36, c + off), Y = SY(FOUL - 36, c + off);
        ctx.fillRect(X, Y - 2, 1, 3); ctx.fillRect(X - 1, Y - 1, 3, 1); ctx.fillRect(X - 2, Y, 5, 1);
      }
    }

    const list: { key: number; draw: () => void }[] = this.furniture.map((p) => ({ key: p.key, draw: () => p.draw(ctx, now) }));
    const body = (b: Body) => list.push({ key: depth(b.x, b.y), draw: () => {
      const X = SX(b.x, b.y), Y = SY(b.x, b.y);
      ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(X - 2, Y, 7, 1); ctx.fillRect(X - 1, Y + 1, 5, 1);
      drawPuppet(ctx, X, Y - Math.round(Math.abs(Math.sin(b.hop * 14)) * 3 * Math.min(1, b.hop * 3)), b.facing, b.look, b.pose, b.turn);
    } });
    for (const c of this.crowd) body(c);
    for (const st of this.strollers) body(st.b);
    for (const a of this.alleys) {
      body(a.who);
      if (a.phase === 'aim' || a.phase === 'approach' || a.phase === 'over') {   // ball in hand
        list.push({ key: depth(a.who.x, a.who.y) - 0.1, draw: () => drawBall(ctx, SX(a.who.x - 1, a.who.y + 2), SY(a.who.x - 1, a.who.y + 2, 6), a.color) });
      }
      for (const p of a.lane.pins) {
        if (p.gone) continue;
        list.push({ key: depth(p.x, p.y), draw: () => {
          const X = SX(p.x, p.y), Y = SY(p.x, p.y) - Math.round(p.drop * 10);
          if (p.down) {
            const flat = Math.abs(Math.cos(p.ang)) > 0.5;
            ctx.fillStyle = '#e9e5d8';
            if (flat) { ctx.fillRect(X - 2, Y - 2, 5, 2); ctx.fillStyle = '#d83a44'; ctx.fillRect(X, Y - 2, 1, 2); }
            else { ctx.fillRect(X - 1, Y - 3, 2, 2); ctx.fillRect(X, Y - 2, 2, 2); ctx.fillStyle = '#d83a44'; ctx.fillRect(X, Y - 2, 1, 1); }
            return;
          }
          if (p.drop === 0) { ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.fillRect(X - 1, Y, 4, 1); }
          ctx.fillStyle = '#f6f3ea'; ctx.fillRect(X, Y - 6, 2, 6);
          ctx.fillStyle = '#c9c4b6'; ctx.fillRect(X + 1, Y - 3, 1, 3);
          ctx.fillStyle = '#d83a44'; ctx.fillRect(X, Y - 4, 2, 1);
        } });
      }
      const b = a.lane.ball;
      if (b) list.push({ key: depth(b.x, b.y), draw: () => {
        const X = SX(b.x, b.y), Y = SY(b.x, b.y);
        ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.fillRect(X - 2, Y, 5, 1);
        drawBall(ctx, X, Y, b.color);
      } });
    }
    list.sort((p, q) => p.key - q.key);
    for (const d of list) d.draw();

    for (const p of this.popups) {
      if (p.t < 0 ? Math.floor(p.t * 6) % 2 === 0 && false : p.t > 1.05 && Math.floor(p.t * 20) % 2) continue;
      const rise = Math.min(1, Math.max(0, p.t) * 2.5) * 10;
      drawText(ctx, p.text, p.x, p.y - rise, p.color, { scale: p.scale, outline: '#12101c', center: true });
    }

    if (me.phase === 'over') {
      drawText(ctx, String(me.card.total()), W / 2, 6, '#3b3b3b', { scale: 2, center: true });
      drawText(ctx, this.newBest ? 'NEW BEST!' : `BEST ${this.best}`, W / 2, 21, '#8a8a8a', { center: true });
      if (me.t > 0.8 && Math.floor(now * 2.5) % 2) drawText(ctx, 'CLICK TO PLAY AGAIN', W / 2, 31, '#8a8a8a', { center: true });
    }
  }

  status(): string {
    const a = this.me, c = a.card;
    if (a.phase === 'over') return `final score ${c.total()}  ·  best ${this.best}  ·  click to play again`;
    const hint = c.frame === 0 && c.ball === 1 ? 'click to bowl when the arrow lines up' : `best ${this.best}`;
    return `frame ${Math.min(c.frame + 1, FRAMES)} of ${FRAMES}  ·  ball ${c.ball}  ·  score ${c.total()}  ·  ${hint}`;
  }
}

export const bowlingGame: GameEntry = {
  id: 'bowling', label: 'Bowling',
  modes: [{ id: 'play', label: 'Play', create: () => (setView('behind'), new Bowling()) }],
};
