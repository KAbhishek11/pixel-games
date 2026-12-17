# Pixel Games

A collection of small pixel-art sports games you play with one click. Each game is a little diorama drawn in code: no image files, no game engine, and the sound is synthesised in the browser.

## Games

| Game | What you do |
|---|---|
| **Cricket** | Bat or bowl on a village ground. |
| **Gully Cricket** | The same game in a narrow street, with walls to play off. |
| **Bowling** | Ten-pin bowling, seen from behind the bowler. |
| **Penalty Kick** | Football penalties. Play as the striker or the goalkeeper. |
| **Hockey Penalty** | Field hockey penalty strokes. Striker or goalkeeper. |
| **Badminton** | Time your swing as the shuttle arrives. First to 7. |
| **Padel** | Doubles in a glass cage, scored like tennis. First to 2 games. |
| **Squash** | Singles against the front wall. First to 7. |
| **Gilli Danda** | Tap the gilli into the air, then hit it as far as you can before three outs. |
| **Basketball** | Shoot from five spots round the arc: stop the aim needle, then the power needle. A swish is worth 3. |
| **Mini Golf** | Six putts on a sloping green. Set the line, then the power; read the slope arrows. Par 2 a hole. |
| **Darts** | Five rounds of three darts in a pub. Click to throw where the drifting crosshair is. |
| **Beach Volleyball** | Two a side. Click as the ring closes to dig, then again at the top of your jump to spike. First to 7. |
| **Kho-Kho** | Your chaser runs on and can't turn back; shout KHO! to the sitter ahead when a runner is in reach. One minute. |
| **Ice Hockey Shootout** | Shooter: pick your spot and the skater goes in alone. Goalie: dive as the ring closes. |
| **Diving** | Take off, tuck to spin, open out to go in head first. Three judges mark each of five dives. |

## Controls

- **Click** (or tap) does everything: swing, shoot, dive, serve, bowl.
- Pick a game from the dropdown at the top. Games with two roles show a switch next to it.
- **P** or **Esc** pauses. **M** switches role in games that have one.
- Best scores are saved in your browser.

## Run it

You need [Node.js](https://nodejs.org).

```bash
npm install
npm run dev
```

Then open the address Vite prints (usually http://localhost:5173).

Other commands:

```bash
npm run build     # type-check and build into dist/
npm run preview   # serve the built version
```

Add `?auto` to the URL to watch a game play itself, which is handy when changing one.

## How it is built

- [Vite](https://vite.dev) and TypeScript, drawing on a plain 2D canvas at 480×360 and scaled up by whole pixels.
- `src/engine/` holds what every game shares: the isometric camera, wall and box painters, the animated character, the pixel font and the sound effects.
- `src/games/<name>/` holds one game each. A game is a class with `update`, `draw`, `onClick` and `status`.
- `src/main.ts` lists the games and runs the loop, the dropdown and pause.

To add a game, create a folder under `src/games/`, export a `GameEntry`, and add it to the `GAMES` list in `src/main.ts`.
