/** Every game in the collection implements this. One input: a click. */
export interface Game {
  update(dt: number): void;
  draw(ctx: CanvasRenderingContext2D): void;
  onClick(): void;
  /** One-line text shown under the scene. */
  status(): string;
}

/** A way to play a game (e.g. batting or bowling). */
export interface GameMode {
  id: string;
  label: string;
  create(): Game;
  /** Columns of the picture [from, to) where the play happens. A phone held upright shows just these, so the action is large. */
  focus?: [number, number];
}

/** One game in the collection. Games with a single mode show no mode switch. */
export interface GameEntry {
  id: string;
  label: string;
  modes: GameMode[];
}
