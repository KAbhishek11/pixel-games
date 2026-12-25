import type { Game, GameEntry } from '../../engine/types';
import { HX, sx, sy, depth, setView, hash, vnoise, rand, clamp, lerp } from '../../engine/iso';
import { SX, SY, box } from '../../engine/isodraw';
import { drawPuppet, drawShadow, pose, type Look, type Pose } from '../../engine/puppet';
import { drawText } from '../../engine/font';
import { sfx } from '../../engine/audio';
import { paintIsland, slab, grass, say, tickMsg, drawMsg, walk, faceTo, type Msg, type Walker } from '../../engine/island';
import { SKIN, UMPIRE } from '../cricket/venue';
import { makeTree } from '../cricket/ground';

/**
 * Kabaddi, seven a side, on a 13 by 10 metre mat. You are the raider: ten raids,
 * each on one breath. He runs from one defender to the next by himself; click
 * while one is in reach (yellow) to touch him. Once somebody is touched the
 * points are in hand but not yet won, and the defenders start to cut him off:
 * a click between defenders now sends him home over the midline. The dotted
 * line home is red while a defender is standing in the way.
 * A touched defender goes out only if the raider gets back. All seven out is an
 * all out, two points more. Caught, or out of breath, and the raid wins nothing.
 * World x runs along the court (defenders at x < 0), y across it, z up.
 */
type Ctx = CanvasRenderingContext2D;
type XY = [number, number];
const M = 9;                                       // units in a metre
const END = 6.5 * M, SIDE = 5 * M, LOBBY = 4 * M, BAULK = 3.75 * M, BONUS = 4.75 * M;
const TEAM = 7, RAIDS = 10;
const GAP = 10;                                    // how far off a defender he stands when he can touch him
const GRAB = 5.5;                                  // a defender this near has hold of him
const SET = 3;                                   // seconds a man needs to get round and set himself before he can grab
const RUN = 37, HOME_V = 62, LUNGE = 0.28, STUMBLE = 0.75;
// the defenders stand in a curve facing him: corners, ins and covers either side of the centre
const ARC: XY[] = [[-53, 0], [-49, -12], [-49, 12], [-52, -24], [-52, 24], [-44, -34], [-44, 34]];
const OWN: XY[] = [[24, -30], [24, 30], [36, -16], [36, 16], [48, -30], [48, 30], [50, 2]];
const ISLAND = slab(82, 64);
const TREES: [number, number, number, number][] = [[-60, -60, 0.6, 4], [76, -46, 0.5, 12]];

const MAT = ['#6fb0a6', '#67a89e', '#5e9d94'], EDGE = ['#e7bf6a', '#dfb45c', '#d3a64f'];
function matColor(x: number, y: number, px: number, py: number): string {
  const ax = Math.abs(x), ay = Math.abs(y), h = hash(px, py, 6), n = vnoise(px * 0.05, py * 0.05, 9);
  if (ax > END + 5 || ay > SIDE + 5) return grass(px, py);
  const line = (d: number) => Math.abs(d) < 0.55;
  if (ax <= END + 0.5 && ay <= SIDE + 0.5) {
    if (line(ax - END) || line(ay - SIDE) || line(ay - LOBBY)) return '#f7f4ec';
    if (Math.abs(x) < 0.9) return '#ffffff';
    if (ay < LOBBY && line(ax - BAULK)) return '#f7f4ec';
    if (ay < LOBBY && line(ax - BONUS)) return '#e4574a';                              // the bonus line
  }
  if (ax > END || ay > SIDE) return h < 0.1 ? '#8f8a7e' : '#9d978a';
  const seam = (Math.floor(x / 18) + Math.floor(y / 18)) & 1;                          // the mat is laid in squares
  const i = clamp(seam + (n > 0.66 ? -1 : n < 0.3 ? 1 : 0), 0, 2);
  return (ay > LOBBY ? EDGE : MAT)[i];
}

interface Scene { bg: HTMLCanvasElement; trees: HTMLCanvasElement[] }
let cached: Scene | null = null;
function buildScene(): Scene {
  if (cached) return cached;
  setView('iso');
  return (cached = { bg: paintIsland(ISLAND, matColor), trees: TREES.map(([, , s, seed]) => makeTree(s, seed)) });
}

interface Man extends Walker { look: Look; pose: Pose; out: boolean }
interface Defender extends Man { touched: boolean; stun: number; chase: number }   // chase: seconds he has been cutting the raider off, or -1
type Phase = 'ready' | 'raid' | 'end' | 'over';
type Act = 'go' | 'near' | 'lunge' | 'stumble' | 'home';
const redLook = (i: number): Look => ({ shirt: '#e0533f', shade: '#b23c2e', pants: '#f4f1e8', skin: SKIN[(i + 1) % 5], hat: '#2a211c', hair: '#2a211c', shorts: true });
const navyLook = (i: number): Look => ({ shirt: '#3b4f8f', shade: '#2c3b6d', pants: '#f0c64a', skin: SKIN[(i + 3) % 5], hat: '#1f1a17', hair: '#1f1a17', shorts: true });

class Kabaddi implements Game {
  private s = buildScene();
  private phase: Phase = 'ready';
  private act: Act = 'go';
  private t = 0; private now = 0; private at = 0;    // at: seconds in the present act
  private raid = 0; private pts = 0; private them = 0;
  private hand = 0;                                 // points won on this raid if he gets home
  private bonus = false;
  private breath = 1;
  private who = 0;                                  // which of the team is raiding
  private target: Defender | null = null;
  private queued = false;                           // clicked a moment before he came into reach
  private via: XY | null = null;                    // he steps back out of reach before he goes in again
  private caught = false;
  private def: Defender[];
  private own: Man[];
  private joy = 9;
  private msg: Msg | null = null;
  private best = Number(localStorage.getItem('pg.kabaddi.best') ?? 0);
  private newBest = false;
  private auto = new URLSearchParams(location.search).has('auto');
  private autoAt = 0.3; private autoWant = 2;

  constructor() {
    this.def = ARC.map(([x, y], i) => ({ x, y, f: 1, step: 0, look: navyLook(i), pose: pose(), out: false, touched: false, stun: 0, chase: -1 }));
    this.own = OWN.map(([x, y], i) => ({ x, y, f: -1, step: 0, look: redLook(i), pose: pose(), out: false }));
    this.newRaid();
  }

  // ---- how the raids get harder ----
  private get window() { return 0.95 - this.raid * 0.05; }           // seconds a defender stays in reach
  private get lungs() { return 10.5 - this.raid * 0.4; }              // seconds of breath
  private get press() { return 13 + this.raid; }              // how fast they cut him off
  private get r() { return this.own[this.who]; }
  private get standing() { return this.def.filter((d) => !d.out); }

  private newRaid() {
    this.phase = 'ready'; this.t = 0; this.hand = 0; this.bonus = false; this.breath = 1;
    this.caught = this.queued = false; this.target = null;
    do this.who = (this.who + 1) % TEAM; while (this.own[this.who].out);
    for (const d of this.def) { d.touched = false; d.stun = 0; d.chase = -1; }
    this.autoWant = 1 + Math.floor(rand(0, 3));
  }
  private setAct(a: Act) { this.act = a; this.at = 0; }
  private flash(text: string, color: string, x: number, y: number, up = 30) { this.msg = say(text, color, sx(x, y), sy(x, y) - up, 2); }

  /** Off to somebody he has not touched yet, not too near and not always the same way. */
  private pick() {
    const r = this.r, free = this.standing.filter((d) => !d.touched);
    const near = free.filter((d) => d !== this.target).sort((p, q) => Math.hypot(p.x - r.x, p.y - r.y) - Math.hypot(q.x - r.x, q.y - r.y));
    this.target = near.length ? near[Math.floor(rand(0, Math.min(3, near.length)))] : free[0] ?? null;
    this.queued = false;
    this.via = this.target && r.x < -BAULK ? [-25, (r.y + this.target.y) / 2] : null;
    this.setAct(this.target ? 'go' : 'home');        // everyone touched: nothing left to do but run
  }

  onClick() {
    if (this.phase === 'over') {
      if (this.t > 0.8) {
        sfx.blip(); this.raid = this.pts = this.them = 0; this.newBest = false;
        for (const m of [...this.def, ...this.own]) m.out = false;
        this.newRaid();
      }
      return;
    }
    if (this.phase !== 'raid') return;
    if (this.act === 'near') { this.touch(); return; }
    if (this.act !== 'go') return;
    if (this.toGo() < 7) { this.queued = true; return; }              // a hair early still counts
    if (this.hand > 0) {
      if (this.at < 0.22 && this.r.x < -20) return;                  // a hair late does not send him home
      this.setAct('home'); sfx.whoosh(); return;
    }
    this.setAct('stumble'); sfx.whoosh();
    this.flash('TOO FAR', '#ffffff', this.r.x, this.r.y);
  }
  private spot(d: Defender): XY { return [d.x + GAP, d.y]; }
  /** How far he still has to run to be in reach of the next man. */
  private toGo() {
    const [x, y] = this.spot(this.target!), r = this.r, v = this.via;
    return v ? Math.hypot(v[0] - r.x, v[1] - r.y) + Math.hypot(x - v[0], y - v[1]) : Math.hypot(x - r.x, y - r.y);
  }

  private touch() {
    const d = this.target!;
    d.touched = true; d.stun = 0.7; this.hand++;
    // the man next to him comes round as well
    const mate = this.standing.filter((o) => o !== d && o.chase < 0).sort((p, q) => Math.abs(p.y - d.y) - Math.abs(q.y - d.y))[0];
    if (mate) mate.chase = this.raid * 0.1;                          // quicker off the mark as the match goes on
    this.setAct('lunge'); this.queued = false;
    this.flash(`+${this.hand}`, '#ffe66b', d.x, d.y, 46);
    sfx.bump(0.8);
  }

  /** The way home at this moment: would he run into anybody? */
  private clear(): boolean {
    const r = { x: this.r.x, y: this.r.y }, men = this.standing.map((d) => ({ x: d.x, y: d.y, stun: d.stun }));
    for (let k = 0; k < 90 && r.x < 2; k++) {
      r.x += HOME_V / 60;
      for (const m of men) { if ((m.stun -= 1 / 60) > 0) continue; this.chaseStep(m, r, 1 / 60); if (Math.hypot(m.x - r.x, m.y - r.y) < GRAB) return false; }
    }
    return true;
  }
  /** One defender going for a raider who is running home. */
  private chaseStep(m: { x: number; y: number }, r: { x: number; y: number }, dt: number) {
    const tx = Math.min(-2, r.x + 5), dx = tx - m.x, dy = r.y - m.y, d = Math.hypot(dx, dy) || 1, st = Math.min(d, (this.press + 14) * dt);
    m.x += dx / d * st; m.y += dy / d * st;
  }

  private finish(caught: boolean, why: string) {
    const r = this.r;
    this.phase = 'end'; this.t = 0; this.caught = caught;
    if (caught) {
      const n = this.standing.length <= 3 ? 2 : 1;                   // three or fewer: a super tackle
      this.them += n; r.out = true;
      this.flash(n > 1 ? 'SUPER TACKLE' : why, '#ff8a70', r.x, r.y, 34);
      const back = this.def.find((d) => d.out);                      // each point brings a man back
      if (back) back.out = false;
      if (this.own.every((o) => o.out)) { this.them += 2; for (const o of this.own) o.out = false; }
      sfx.tackle(); sfx.groan();
      return;
    }
    this.joy = 0;
    this.pts += this.hand;
    let n = 0;
    for (const d of this.def) if (d.touched) { d.out = true; n++; }
    for (const o of this.own) if (o.out && n-- > 0) o.out = false;
    const all = !this.standing.length;
    if (all) { this.pts += 2; for (const d of this.def) d.out = false; }
    this.flash(all ? 'ALL OUT! +2' : `SAFE! +${this.hand}`, '#ffe66b', 6, r.y, 34);
    sfx.whistle(); sfx.cheer(all || this.hand > 2);
    if (all) sfx.dhol();
  }

  update(dt: number) {
    this.now += dt; this.t += dt; this.joy += dt;
    this.msg = tickMsg(this.msg, dt, 1.4);
    if (this.phase === 'raid') this.play(dt);
    else if (this.phase === 'ready') { if (this.t > 1.3) { this.phase = 'raid'; this.t = 0; this.pick(); sfx.whistle(); } }
    else if (this.phase === 'end') { if (this.t > 1.9) { if (this.raid + 1 >= RAIDS) this.over(); else { this.raid++; this.newRaid(); } } }
    else if (this.auto && this.t > 3) this.onClick();
    this.moveTeams(dt);
  }
  private over() {
    this.phase = 'over'; this.t = 0;
    this.newBest = this.pts > this.best;
    if (this.newBest) { this.best = this.pts; localStorage.setItem('pg.kabaddi.best', String(this.best)); }
    sfx.fullTime(); sfx.dhol(this.pts > this.them, 1.3);
  }

  private play(dt: number) {
    const r = this.r;
    this.at += dt;
    if (this.act !== 'home' || r.x < 0) this.breath -= dt / this.lungs;
    if (this.breath <= 0) { this.breath = 0; this.finish(true, 'OUT OF BREATH'); return; }
    switch (this.act) {
      case 'go': {
        const [x, y] = this.via ?? this.spot(this.target!);
        if (!walk(r, x, y, RUN, dt)) this.via = null;
        if (this.toGo() < 2.5) { this.setAct('near'); if (this.queued) this.touch(); }
        break;
      }
      case 'near':
        if (this.at > this.window) this.pick();                       // the defender has hopped back
        break;
      case 'lunge': if (this.at > LUNGE) this.pick(); break;
      case 'stumble': if (this.at > STUMBLE) this.setAct('go'); break;
      case 'home':
        walk(r, 8, r.y, HOME_V, dt);
        if (r.x > 1) { this.finish(false, ''); return; }
        break;
    }
    if (!this.bonus && r.x < -BONUS + 3 && this.standing.length >= 6) {   // over the bonus line with six or more on court
      this.bonus = true; this.hand++;
      this.flash('BONUS +1', '#ffe66b', r.x, r.y, 38);
    }
    if (r.x < 0 && this.standing.some((d) => d.stun <= 0 && (d.chase > SET || this.act === 'stumble' || this.act === 'home') && Math.hypot(d.x - r.x, d.y - r.y) < GRAB)) {
      this.finish(true, 'TACKLED'); return;
    }
    if (this.auto) this.think();
  }
  /** Self-play: touches a couple, then goes while the way is open. */
  private think() {
    if (this.act === 'near' && this.at > this.autoAt) {
      this.autoAt = rand(0.12, 0.4);
      if (Math.random() < 0.9) this.onClick();
    } else if (this.act === 'go' && this.at > 0.3 && this.hand >= this.autoWant && this.toGo() > 8 && this.clear()) this.onClick();
  }

  private moveTeams(dt: number) {
    const r = this.r, raid = this.phase === 'raid', run = (m: Walker, lean = 1) => pose({ step: m.step, stride: 1, lean, armF: Math.sin(m.step), armB: -Math.sin(m.step) });
    this.def.forEach((d, i) => {
      let [tx, ty] = ARC[i], v = 26;
      const mine = d === this.target;
      if (d.out) { tx = -70; ty = -30 + i * 9; v = 45; }
      else if (raid) {
        if (d.stun > 0) { d.stun -= dt; tx = d.x; ty = d.y; if (d.stun <= 0) d.chase = this.raid * 0.1; }
        else if (this.act === 'home') { const ox = d.x, oy = d.y; this.chaseStep(d, r, dt); d.step += Math.hypot(d.x - ox, d.y - oy) * 0.35; tx = d.x; ty = d.y; }
        else if (d.chase >= 0) {                                      // round behind him first, then in
          d.chase += dt;
          tx = r.x + 16 * clamp(SET + 0.4 - d.chase, 0, 1); ty = r.y + (i % 2 ? 9 : -9) * clamp(SET + 0.4 - d.chase, 0, 1); v = this.press;
        } else if (this.act === 'stumble' && Math.hypot(d.x - r.x, d.y - r.y) < 34) { tx = r.x; ty = r.y; v = 40; }
        else if (mine && this.act === 'near') { tx = d.x; ty = d.y; }
        else tx += Math.sin(this.now * 2.1 + i) * 1.5;                // on their toes
      } else if (this.phase === 'end' && this.caught) {               // they pile on
        const a = i * 0.9; tx = r.x + Math.cos(a) * 5; ty = r.y + Math.sin(a) * 5; v = 45;
        if (Math.hypot(d.x - r.x, d.y - r.y) > 40) { tx = d.x; ty = d.y; }
      }
      const moving = walk(d, tx, ty, v, dt);
      const held = this.phase === 'end' && this.caught && Math.hypot(d.x - r.x, d.y - r.y) < 9;
      if (!moving) d.f = d.out ? 1 : faceTo(d.x, d.y, r.x, r.y);
      d.pose = d.out && !moving ? pose({ crouch: 3, armF: 0.8, armB: 0.6 })
        : held ? pose({ crouch: 3, lean: 2, armF: 1.4, armB: 1.2 })
          : d.stun > 0 ? pose({ lean: -1, armF: 2.6, armB: -2.4, crouch: 1 })
            : moving && (v > 26 || d.out || d.chase >= 0) || raid && this.act === 'home' ? run(d)
              : pose({ crouch: 2, lean: 1, armF: 1.2, armB: 0.9, step: d.step, stride: moving ? 0.5 : 0 });
    });
    this.own.forEach((o, i) => {
      if (i === this.who && this.phase === 'raid') {
        const a = this.act;
        if (a !== 'home' && this.target) o.f = faceTo(o.x, o.y, this.target.x, this.target.y);
        o.pose = a === 'lunge' ? pose({ lean: 3, armF: 1.6, armB: -1, stride: 1, step: 1.4 })
          : a === 'stumble' ? pose({ lean: 3, crouch: 3, armF: 1, armB: -1.4 })
            : a === 'near' ? pose({ crouch: 1, lean: 1, armF: 1.3 + Math.sin(this.now * 14) * 0.3, armB: -0.5, stride: 0.6, step: this.now * 9 })
              : run(o, a === 'home' ? 2 : 1);
        return;
      }
      if (i === this.who && this.phase === 'end' && this.caught) { o.pose = pose({ crouch: 4, lean: 2, armF: 1.4, armB: -1 }); return; }
      let [tx, ty] = OWN[i];
      if (i === this.who && this.phase === 'ready') { tx = 9; ty = 0; }
      if (o.out) { tx = 77; ty = -27 + i * 9; }
      const moving = walk(o, tx, ty, 42, dt);
      if (!moving) o.f = -1;
      o.pose = moving ? run(o) : o.out ? pose({ crouch: 3, armF: 0.8, armB: 0.6 })
        : this.joy < 1.4 ? pose({ armF: 2.9, armB: -2.9 }) : pose({ crouch: i === this.who ? 1 : 0, armF: 0.3, armB: -0.3 });
    });
  }

  // ---- drawing ---------------------------------------------------------------
  private drawMan(ctx: Ctx, m: Man, z = 0) {
    drawShadow(ctx, SX(m.x, m.y), SY(m.x, m.y));
    drawPuppet(ctx, SX(m.x, m.y), SY(m.x, m.y) - Math.round(z), m.f, m.look, m.pose);
  }
  private arrow(ctx: Ctx, X: number, Y: number, col: string) {
    ctx.fillStyle = '#2a2a2a'; ctx.fillRect(X - 3, Y - 1, 7, 3); ctx.fillRect(X - 2, Y + 2, 5, 1); ctx.fillRect(X - 1, Y + 3, 3, 1);
    ctx.fillStyle = col; ctx.fillRect(X - 2, Y, 5, 1); ctx.fillRect(X - 1, Y + 1, 3, 1); ctx.fillRect(X, Y + 2, 1, 1);
  }
  /** What a click would do now: touch the man under the arrow, or run for home. */
  private guides(ctx: Ctx) {
    if (this.phase !== 'raid') return;
    const r = this.r, d = this.target;
    if (this.hand > 0 && this.act !== 'home' && r.x < 0) {
      const ok = this.clear(), n = Math.max(1, Math.floor(-r.x / 3)), off = (this.now * 5) % 1;
      ctx.fillStyle = ok ? '#ffffff' : '#ff5a45';
      for (let i = 0; i < n; i++) { const x = lerp(r.x + 4, 0, (i + off) / n); ctx.fillRect(SX(x, r.y), SY(x, r.y), 2, 1); }
      if (this.act === 'go') drawText(ctx, ok ? 'HOME' : 'BLOCKED', sx(3, r.y), sy(3, r.y) + 4, ok ? '#ffffff' : '#ff8a70', { center: true, outline: '#2a3a38' });
    }
    for (const o of this.standing) if (o.chase > SET - 0.4 && this.act !== 'home' && Math.floor(this.now * 6) % 2) drawText(ctx, '!', SX(o.x, o.y), SY(o.x, o.y) - 24, '#ff5a45', { center: true, outline: '#2a2a2a' });
    if (!d || d.touched || this.act === 'home' || this.act === 'lunge') return;
    const hot = this.act === 'near', X = SX(d.x, d.y), Y = SY(d.x, d.y);
    this.arrow(ctx, X, Y - 23, hot ? '#ffe66b' : '#ffffff');
    if (!hot) return;
    ctx.fillStyle = '#ffe66b';
    for (const [i, j] of [[-6, -18], [6, -18], [-6, 2], [6, 2]]) { ctx.fillRect(X + i - (i > 0 ? 3 : 0), Y + j, 4, 1); ctx.fillRect(X + i, Y + j - (j > 0 ? 3 : 0), 1, 4); }
    drawText(ctx, 'TOUCH', X, Y - 32, '#ffe66b', { center: true, outline: '#2a3a38' });
  }

  draw(ctx: Ctx) {
    ctx.drawImage(this.s.bg, 0, 0);
    const list: { key: number; draw: () => void }[] = [];
    const add = (x: number, y: number, draw: () => void) => list.push({ key: depth(x, y), draw });
    TREES.forEach(([x, y], i) => add(x, y, () => { const im = this.s.trees[i]; ctx.drawImage(im, Math.round(sx(x, y) - im.width / 2), Math.round(sy(x, y) - im.height + 1)); }));
    // a bench behind each end line for the players who are out
    for (const x of [-74, 72]) add(x, -44, () => box(ctx, x, x + 3, -34, 30, 0, 3, '#c79a62', '#8a643c', '#a87c4a'));
    for (const d of this.def) add(d.x, d.y, () => this.drawMan(ctx, d));
    this.own.forEach((o, i) => add(o.x, o.y, () => this.drawMan(ctx, o, this.joy < 1.2 && !o.out ? Math.abs(Math.sin(this.joy * 9 + i)) * 4 : 0)));
    add(0, -SIDE - 7, () => { drawShadow(ctx, SX(0, -SIDE - 7), SY(0, -SIDE - 7)); drawPuppet(ctx, SX(0, -SIDE - 7), SY(0, -SIDE - 7), -1, UMPIRE, pose({ armF: this.phase === 'ready' ? 1.6 : 0.2 })); });
    list.sort((p, q) => p.key - q.key);
    for (const d of list) d.draw();
    this.guides(ctx);

    drawText(ctx, `${this.pts} - ${this.them}`, HX(), 30, '#3b3b3b', { scale: 2, center: true });
    drawText(ctx, 'YOU - THEM', HX(), 44, '#5a5a5a', { center: true });
    if (this.phase === 'raid' || this.phase === 'ready') {
      const X = HX() - 32, w = Math.round(62 * this.breath), low = this.breath < 0.3;
      drawText(ctx, 'BREATH', HX(), 55, '#5a5a5a', { center: true });
      ctx.fillStyle = '#3b3b3b'; ctx.fillRect(X, 62, 64, 6);
      ctx.fillStyle = '#c9c4b8'; ctx.fillRect(X + 1, 63, 62, 4);
      ctx.fillStyle = low ? (Math.floor(this.now * 8) % 2 ? '#ff5a45' : '#c93a2a') : '#4f9fd0'; ctx.fillRect(X + 1, 63, w, 4);
    }
    drawMsg(ctx, this.msg, '#2a3a38');
    if (this.phase === 'over') {
      drawText(ctx, this.newBest ? 'NEW BEST!' : `BEST ${this.best}`, HX(), 8, '#8a8a8a', { center: true });
      if (this.t > 0.8 && Math.floor(this.now * 2.5) % 2) drawText(ctx, 'CLICK TO PLAY AGAIN', HX(), 18, '#8a8a8a', { center: true });
    }
  }

  status(): string {
    if (this.phase === 'over') return `points ${this.pts}  ·  them ${this.them}  ·  best ${this.best}  ·  click to play again`;
    const s = `raid ${this.raid + 1} of ${RAIDS}  ·  defenders ${this.standing.length}`;
    return this.hand > 0 && this.phase === 'raid' ? `${s}  ·  in hand ${this.hand}  ·  click on yellow to touch another, or between them to run home`
      : `${s}  ·  click to touch a defender when he turns yellow`;
  }
}

export const kabaddiGame: GameEntry = {
  id: 'kabaddi', label: 'Kabaddi',
  modes: [{ id: 'raid', label: 'Raider', create: () => (setView('iso'), new Kabaddi()), focus: [130, 350] }],
};
