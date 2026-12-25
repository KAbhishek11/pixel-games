import { W, H, setHX } from './engine/iso';
import { drawText, TOUCH } from './engine/font';
import { unlockAudio, setWoodVariant } from './engine/audio';
import type { Game, GameEntry, GameMode } from './engine/types';
import { cricketGames } from './games/cricket';
import { bowlingGame } from './games/bowling';
import { soccerGame } from './games/soccer';
import { badmintonGame } from './games/badminton';
import { hockeyGame } from './games/hockey';
import { padelGame, pickleballGame, squashGame } from './games/courts';
import { gilliGame } from './games/gilli';
import { basketballGame } from './games/basketball';
import { golfGame } from './games/golf';
import { dartsGame } from './games/darts';
import { volleyballGame } from './games/volleyball';
import { khoKhoGame } from './games/khokho';
import { iceHockeyGame } from './games/icehockey';
import { divingGame } from './games/diving';
import { sevenStonesGame } from './games/sevenstones';
import { kabaddiGame } from './games/kabaddi';
import { kanchaGame } from './games/kancha';
import { dahiHandiGame } from './games/dahihandi';
import { patangGame } from './games/patang';
import { lattuGame } from './games/lattu';
import { vallamKaliGame } from './games/vallamkali';

// Lucide icons (lucide.dev, ISC licence): play and pause, filled so they read at small sizes
const svg = (body: string) => `<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const ICON_PLAY = svg('<path d="M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z"/>');
const ICON_PAUSE = svg('<rect x="14" y="3" width="5" height="18" rx="1"/><rect x="5" y="3" width="5" height="18" rx="1"/>');

/** The two dropdowns at the top: traditional Indian games, and everything else, each in groups of games that play alike. */
interface Group { label: string; games: GameEntry[] }
interface Shelf { id: string; label: string; groups: Group[]; games: GameEntry[] }
const shelf = (id: string, label: string, groups: Group[]): Shelf => ({ id, label, groups, games: groups.flatMap((g) => g.games) });
const SHELVES: Shelf[] = [
  shelf('indian', 'Indian Games', [
    { label: 'Team games', games: [sevenStonesGame, kabaddiGame, khoKhoGame] },
    { label: 'Street games', games: [gilliGame, kanchaGame, lattuGame] },
    { label: 'Festival games', games: [patangGame, dahiHandiGame, vallamKaliGame] },
  ]),
  shelf('sports', 'Sports', [
    { label: 'Racket sports', games: [badmintonGame, padelGame, pickleballGame, squashGame] },
    { label: 'Field sports', games: [...cricketGames, soccerGame, hockeyGame] },
    { label: 'Ball courts', games: [basketballGame, volleyballGame] },
    { label: 'Aim and throw', games: [bowlingGame, dartsGame, golfGame] },
    { label: 'Ice and water', games: [iceHockeyGame, divingGame] },
  ]),
];
const GAMES = SHELVES.flatMap((s) => s.games);

const canvas = document.getElementById('stage') as HTMLCanvasElement;
const screen = canvas.getContext('2d')!;
const menuEl = document.getElementById('menu') as HTMLDivElement;
// games draw into a fixed-size buffer; fit() decides how that is put on the screen
const buffer = document.createElement('canvas');
buffer.width = W; buffer.height = H;
const ctx = buffer.getContext('2d')!;
const modesEl = document.getElementById('modes') as HTMLDivElement;
const statusEl = document.getElementById('status') as HTMLDivElement;
const pauseBtn = document.getElementById('pause-btn') as HTMLButtonElement;

ctx.imageSmoothingEnabled = false;

/**
 * Size the game to the space between the menu and the status line.
 * Normally it is scaled by whole device pixels, so every art pixel stays square
 * and crisp. On a small screen that can waste a lot of room (a phone often lands
 * between 2x and 3x), so there the picture is drawn at the next whole size up
 * and shrunk smoothly to fill the space exactly.
 */
const FULL = { x: 0, w: W, h: H };
let camX = W / 2;                       // where a zoomed-in view is centred; eases toward game.lookAt()
let view = FULL;                        // the part of the buffer that is shown (always from its top edge)
let content = FULL;                     // the part the current game actually draws in
function fit() {
  const dpr = window.devicePixelRatio || 1, cs = getComputedStyle(document.body);
  const availW = document.body.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const availH = document.body.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) - menuEl.offsetHeight
    - (getComputedStyle(statusEl).position === 'fixed' ? 6 : statusEl.offsetHeight);
  if (!(availW > 0 && availH > 0)) return;
  // a narrow screen shows only the part of the picture the game uses, so the scene is as large as it can be
  // zoom in on the play when that is actually bigger than showing the whole picture
  const scaleOf = (r: { w: number; h: number }) => Math.min(availW / r.w, availH / r.h);
  const narrow = availW / W < 1.6 && scaleOf(content) > scaleOf(FULL) * 1.05;
  view = narrow ? content : FULL;
  setHX(view.x + view.w / 2);
  const exact = Math.min(availW * dpr / view.w, availH * dpr / view.h);
  const whole = Math.max(1, Math.floor(exact));
  const soft = (narrow || exact / dpr < 1.6) && exact - whole > 0.08;
  const shown = soft ? exact : whole, zoom = soft ? Math.ceil(exact) : whole;
  if (canvas.width !== view.w * zoom || canvas.height !== view.h * zoom) { canvas.width = view.w * zoom; canvas.height = view.h * zoom; }
  canvas.classList.toggle('soft', soft);
  canvas.style.width = `${view.w * shown / dpr}px`;
  canvas.style.height = `${view.h * shown / dpr}px`;
}
/**
 * Find the part of the picture a game draws in, from one frame of it. The sides
 * are trimmed evenly so the scene stays centred, and the empty strip under the
 * scene goes; the top stays, because scores and end-of-game text are drawn there.
 */
function measure() {
  ctx.clearRect(0, 0, W, H);
  game.draw(ctx);
  const d = ctx.getImageData(0, 0, W, H).data;
  let lo = W, hi = -1, bottom = -1;
  const [x0, x1] = mode.focus ?? [0, W];                     // a game's focus area: the columns where the play happens
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (d[(y * W + x) * 4 + 3] > 0) {
    if (x < lo) lo = x; if (x > hi) hi = x;
    if (x >= x0 && x < x1) bottom = y;                         // only what is drawn in those columns sets the height
  }
  if (hi < 0 || bottom < 0) { content = FULL; return; }
  const half = Math.min(W / 2, Math.max(W / 2 - lo, hi + 1 - W / 2) + 10);
  content = mode.focus ? { x: x0, w: x1 - x0, h: Math.min(H, bottom + 10) }
    : { x: Math.round(W / 2 - half), w: Math.round(half * 2), h: Math.min(H, bottom + 14) };
}
addEventListener('resize', fit);
addEventListener('orientationchange', fit);
new ResizeObserver(fit).observe(document.body);

let current: GameEntry;
let mode: GameMode;
let game: Game;

/** Fill a segmented control: one button per option, the active one highlighted. */
function segment<T extends { id: string; label: string }>(el: HTMLElement, items: T[], active: T, pick: (item: T) => void) {
  el.replaceChildren(...items.map((it) => {
    const b = document.createElement('button');
    b.textContent = it.label;
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-selected', String(it === active));
    b.addEventListener('click', () => { b.blur(); if (it !== active) pick(it); });
    return b;
  }));
}

// ---- game pickers: a dropdown per shelf, so the bar stays the same size however many games are added ----
let hot = 0;
let openPick: Pick | null = null;
interface Pick { shelf: Shelf; btn: HTMLButtonElement; list: HTMLDivElement }
const picks: Pick[] = SHELVES.map((shelf) => {
  const el = document.createElement('div'), btn = document.createElement('button'), list = document.createElement('div');
  el.className = 'pick'; btn.className = 'pick-btn'; list.className = 'pick-list';
  btn.setAttribute('aria-haspopup', 'listbox'); btn.setAttribute('aria-expanded', 'false');
  list.setAttribute('role', 'listbox'); list.setAttribute('aria-label', shelf.label); list.hidden = true;
  el.append(btn, list);
  menuEl.insertBefore(el, modesEl);
  const p = { shelf, btn, list };
  btn.addEventListener('click', () => { openGames(openPick === p ? null : p); btn.blur(); });
  return p;
});
const optionsOf = (p: Pick) => [...p.list.querySelectorAll<HTMLElement>('button')];
function setHot(i: number) {
  if (!openPick) return;
  const items = optionsOf(openPick);
  hot = (i + items.length) % items.length;
  items.forEach((b, k) => b.classList.toggle('hot', k === hot));
  items[hot]?.scrollIntoView({ block: 'nearest' });
}
/** Open one picker (closing the other), or close both. */
function openGames(p: Pick | null) {
  openPick = p;
  for (const q of picks) { q.list.hidden = q !== p; q.btn.setAttribute('aria-expanded', String(q === p)); }
  if (p) setHot(Math.max(0, p.shelf.games.indexOf(current)));
}
function fillGames() {
  for (const p of picks) {
    const here = p.shelf.games.includes(current);
    // the shelf's name, and under it the game being played if it is one of these
    const text = document.createElement('span'), name = document.createElement('i');
    name.textContent = p.shelf.label; text.append(name);
    if (here) { const b = document.createElement('b'); b.textContent = current.label; text.append(b); }
    p.btn.replaceChildren(text);
    p.btn.classList.toggle('here', here);
    const option = (g: GameEntry) => {
      const i = p.shelf.games.indexOf(g);
      const b = document.createElement('button');
      b.textContent = g.label;
      b.tabIndex = -1;
      b.setAttribute('role', 'option');
      b.setAttribute('aria-selected', String(g === current));
      b.addEventListener('pointermove', () => setHot(i));
      b.addEventListener('click', () => { openGames(null); if (g !== current) select(g.id, mode.id); });
      return b;
    };
    p.list.replaceChildren(...p.shelf.groups.map((g) => {
      const el = document.createElement('div'), head = document.createElement('em');
      el.setAttribute('role', 'group'); el.setAttribute('aria-label', g.label);
      head.textContent = g.label; head.setAttribute('aria-hidden', 'true');
      el.append(head, ...g.games.map(option));
      return el;
    }));
  }
}
// while a list is open the keyboard drives it, not the game
addEventListener('keydown', (e) => {
  if (!openPick) return;
  e.stopImmediatePropagation();
  if (e.code === 'ArrowDown' || e.code === 'ArrowUp') { e.preventDefault(); setHot(hot + (e.code === 'ArrowDown' ? 1 : -1)); }
  else if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') { e.preventDefault(); openGames(picks[(picks.indexOf(openPick) + 1) % picks.length]); }
  else if (e.code === 'Enter' || e.code === 'Space') { e.preventDefault(); optionsOf(openPick)[hot].click(); }
  else if (e.code === 'Escape' || e.code === 'Tab') openGames(null);
}, true);

/** Switch game and/or mode. The mode you were in carries over to the next game when it has one. */
function select(gameId: string | null, modeId: string | null) {
  current = GAMES.find((g) => g.id === gameId) ?? GAMES[0];
  // prefer the mode asked for, then the one last used in this game
  mode = current.modes.find((m) => m.id === modeId)
    ?? current.modes.find((m) => m.id === localStorage.getItem(`pg.mode.${current.id}`)) ?? current.modes[0];
  game = mode.create();
  localStorage.setItem('pg.game', current.id);
  localStorage.setItem(`pg.mode.${current.id}`, mode.id);
  setPaused(false);
  fillGames();
  segment(modesEl, current.modes, mode, (m) => select(current.id, m.id));
  modesEl.hidden = current.modes.length < 2;
  measure();
  camX = content.x + content.w / 2;
  fit();
}

// ---- pause: the button, P or Esc, and automatically when the tab is hidden ----
let paused = false;
function setPaused(p: boolean) {
  paused = p;
  pauseBtn.innerHTML = p ? ICON_PLAY : ICON_PAUSE;
  pauseBtn.title = p ? 'Resume (P or Esc)' : 'Pause (P or Esc)';
  pauseBtn.setAttribute('aria-pressed', String(p));
}
pauseBtn.addEventListener('click', () => { setPaused(!paused); pauseBtn.blur(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) setPaused(true); });

addEventListener('pointerdown', (e) => {
  if ((e.target as HTMLElement).closest('#menu')) return;
  if (openPick) { openGames(null); return; }   // a click outside just closes the list
  unlockAudio();
  if (paused) { setPaused(false); return; }   // this click only resumes, it doesn't swing or bowl
  game.onClick();
});
addEventListener('keydown', (e) => {
  // keys 1-4 audition and select the bat sound
  if (/^Digit[1-4]$/.test(e.code)) { unlockAudio(); setWoodVariant(Number(e.code.slice(5))); return; }
  if ((e.code === 'KeyP' || e.code === 'Escape') && !e.repeat) { setPaused(!paused); return; }
  if (e.code === 'KeyM' && !e.repeat && current.modes.length > 1) {   // M flips to the next mode
    select(current.id, current.modes[(current.modes.indexOf(mode) + 1) % current.modes.length].id);
    return;
  }
  if (e.code === 'Space' && !e.repeat) {
    e.preventDefault(); unlockAudio();
    if (paused) setPaused(false); else game.onClick();
  }
});

select(localStorage.getItem('pg.game'), null);

/**
 * Turn a game's one-line status ("penalty 1 of 5  ·  goals 0  ·  click to shoot…")
 * into a small scoreboard: a chip per figure, and the prompt set apart from them.
 */
function showStatus(s: string) {
  const el = (tag: string, text: string, cls?: string) => { const e = document.createElement(tag); e.textContent = text; if (cls) e.className = cls; return e; };
  const parts = s.split('·').map((p) => p.trim()).filter(Boolean);
  statusEl.replaceChildren(...parts.map((raw) => {
    if (/\b(click|tap)\b/.test(raw)) return el('span', TOUCH ? raw.replace(/\bclick\b/g, 'tap') : raw, 'hint');
    const p = raw.replace(/(\d[\d.]*) of (\d+)/, '$1/$2');
    const chip = el('span', '', 'stat');
    // "goals 0" and "you AD" are a name then a figure; "26 dandas" is the other way round
    const m = /^(\D+?)\s+(\d.*)$/.exec(p) ?? /^([a-z]+)\s+(\S+)$/.exec(p), n = m ? null : /^(\d\S*)\s+(.+)$/.exec(p);
    if (m) chip.append(el('i', m[1]), el('b', m[2]));
    else if (n) chip.append(el('b', n[1]), el('i', n[2]));
    else chip.append(el('b', p));
    return chip;
  }));
  statusEl.classList.toggle('over', s.includes('play again'));
}

let last = performance.now();
let shown = '';
function frame(t: number) {
  // rAF timestamps can precede performance.now() on the first frame: never step backwards
  const dt = Math.max(0, Math.min(0.033, (t - last) / 1000));
  last = t;
  if (!paused) game.update(dt);
  if (view !== FULL && mode.focus && game.lookAt) {         // zoomed in: pan after the play
    camX += (game.lookAt() - camX) * Math.min(1, dt * 5);
    view.x = Math.max(0, Math.min(W - view.w, Math.round(camX - view.w / 2)));
    setHX(view.x + view.w / 2);
  }
  ctx.clearRect(0, 0, W, H);
  game.draw(ctx);
  if (paused) drawText(ctx, 'PAUSED', W / 2, view.h - 28, '#fff', { scale: 2, outline: '#2a2a2a', center: true });
  screen.imageSmoothingEnabled = false;
  screen.clearRect(0, 0, canvas.width, canvas.height);
  screen.drawImage(buffer, view.x, 0, view.w, view.h, 0, 0, canvas.width, canvas.height);
  const s = paused ? 'paused  ·  click anywhere to resume' : game.status();
  if (s !== shown) { shown = s; showStatus(s); }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
