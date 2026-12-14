import { W, H } from './engine/iso';
import { drawText } from './engine/font';
import { unlockAudio, setWoodVariant } from './engine/audio';
import type { Game, GameEntry, GameMode } from './engine/types';
import { cricketGames } from './games/cricket';
import { bowlingGame } from './games/bowling';
import { soccerGame } from './games/soccer';
import { badmintonGame } from './games/badminton';
import { hockeyGame } from './games/hockey';
import { padelGame, squashGame } from './games/courts';
import { gilliGame } from './games/gilli';

/** Add future games here; the switcher at the top lists whatever is registered. */
const GAMES: GameEntry[] = [...cricketGames, bowlingGame, soccerGame, hockeyGame, badmintonGame, padelGame, squashGame, gilliGame];

const canvas = document.getElementById('stage') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;
const gamesEl = document.getElementById('games') as HTMLDivElement;
const gameBtn = document.getElementById('game-btn') as HTMLButtonElement;
const gameList = document.getElementById('game-list') as HTMLDivElement;
const modesEl = document.getElementById('modes') as HTMLDivElement;
const statusEl = document.getElementById('status') as HTMLDivElement;
const pauseBtn = document.getElementById('pause-btn') as HTMLButtonElement;

canvas.width = W;
canvas.height = H;
ctx.imageSmoothingEnabled = false;

/** Scale by whole device pixels so every art pixel stays square and crisp. */
function fit() {
  const dpr = window.devicePixelRatio || 1;
  const s = Math.max(1, Math.floor(Math.min(innerWidth * dpr / W, (innerHeight - 48) * dpr / H)));
  canvas.style.width = `${W * s / dpr}px`;
  canvas.style.height = `${H * s / dpr}px`;
}
addEventListener('resize', fit);
fit();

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

// ---- game picker: a dropdown, so the bar stays the same size however many games are added ----
let hot = 0;
function setHot(i: number) {
  const items = [...gameList.children] as HTMLElement[];
  hot = (i + items.length) % items.length;
  items.forEach((b, k) => b.classList.toggle('hot', k === hot));
  items[hot]?.scrollIntoView({ block: 'nearest' });
}
function openGames(open: boolean) {
  gameList.hidden = !open;
  gameBtn.setAttribute('aria-expanded', String(open));
  if (open) setHot(GAMES.indexOf(current));
}
function fillGames() {
  gameBtn.textContent = current.label;
  gameList.replaceChildren(...GAMES.map((g, i) => {
    const b = document.createElement('button');
    b.textContent = g.label;
    b.tabIndex = -1;
    b.setAttribute('role', 'option');
    b.setAttribute('aria-selected', String(g === current));
    b.addEventListener('pointermove', () => setHot(i));
    b.addEventListener('click', () => { openGames(false); if (g !== current) select(g.id, mode.id); });
    return b;
  }));
}
gameBtn.addEventListener('click', () => { openGames(!!gameList.hidden); gameBtn.blur(); });
// while the list is open the keyboard drives it, not the game
addEventListener('keydown', (e) => {
  if (gameList.hidden) return;
  e.stopImmediatePropagation();
  if (e.code === 'ArrowDown' || e.code === 'ArrowUp') { e.preventDefault(); setHot(hot + (e.code === 'ArrowDown' ? 1 : -1)); }
  else if (e.code === 'Enter' || e.code === 'Space') { e.preventDefault(); (gameList.children[hot] as HTMLElement).click(); }
  else if (e.code === 'Escape' || e.code === 'Tab') openGames(false);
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
  gamesEl.hidden = GAMES.length < 2;
  modesEl.hidden = current.modes.length < 2;
}

// ---- pause: the button, P or Esc, and automatically when the tab is hidden ----
let paused = false;
function setPaused(p: boolean) {
  paused = p;
  pauseBtn.textContent = p ? '▶' : '❚❚';
  pauseBtn.title = p ? 'Resume (P or Esc)' : 'Pause (P or Esc)';
  pauseBtn.setAttribute('aria-pressed', String(p));
}
pauseBtn.addEventListener('click', () => { setPaused(!paused); pauseBtn.blur(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) setPaused(true); });

addEventListener('pointerdown', (e) => {
  if ((e.target as HTMLElement).closest('#menu')) return;
  if (!gameList.hidden) { openGames(false); return; }   // a click outside just closes the list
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

let last = performance.now();
let shown = '';
function frame(t: number) {
  // rAF timestamps can precede performance.now() on the first frame: never step backwards
  const dt = Math.max(0, Math.min(0.033, (t - last) / 1000));
  last = t;
  if (!paused) game.update(dt);
  ctx.clearRect(0, 0, W, H);
  game.draw(ctx);
  if (paused) drawText(ctx, 'PAUSED', W / 2, H - 28, '#fff', { scale: 2, outline: '#2a2a2a', center: true });
  const s = paused ? 'paused  ·  click anywhere to resume' : game.status();
  if (s !== shown) statusEl.textContent = shown = s;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
