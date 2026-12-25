# Pixel Games

A collection of small pixel-art sports games you play with one click. Each game is a little diorama drawn in code: no image files and no game engine. The sound effects are short clips made from public-domain recordings.

## Games

### Indian Games

| Game | What you do |
|---|---|
| *Team games* | |
| **Seven Stones** | Six a side. Builder: knock the pile down, then jump the throws while your team stacks it again. Fielder: hit the builders while they are bent over a stone, before the tower is back up. |
| **Kabaddi** | Ten raids on one breath each. Touch defenders as they come into reach, then run home before they cut you off. Points only count if you get back. |
| **Kho-Kho** | Your chaser runs on and can't turn back; shout KHO! to the sitter ahead when a runner is in reach. One minute. |
| *Street games* | |
| **Gilli Danda** | Tap the gilli into the air, then hit it as far as you can before three outs. |
| **Kancha** | Marbles. Set the line, then the power, and knock more out of the ring than your friend. |
| **Lattu** | Spinning tops. Aim, throw your top into the circle, then whip it at the others to knock them out. |
| *Festival games* | |
| **Patang** | Kite fighting from a rooftop. Pull while your rival's string is taut and yellow to cut it. One day of light, three kites. |
| **Dahi Handi** | Send up the human pyramid a tier at a time, in time with the drums, then break the pot. |
| **Vallam Kali** | Kerala snake boat race. Click on the drum beat to keep the crew rowing together. |

### Sports

| Game | What you do |
|---|---|
| *Racket sports* | |
| **Badminton** | Time your swing as the shuttle arrives. First to 7. |
| **Padel** | Doubles in a glass cage, scored like tennis. First to 2 games. |
| **Pickleball** | Doubles with paddles on a small open court. Serve underhand, dink into the kitchen, and watch for fast volleys. First to 11, two clear. |
| **Squash** | Singles against the front wall. First to 7. |
| *Field sports* | |
| **Cricket** | Bat or bowl on a village ground. |
| **Gully Cricket** | The same game in a narrow street, with walls to play off. |
| **Penalty Kick** | Football penalties. Play as the striker or the goalkeeper. |
| **Hockey Penalty** | Field hockey penalty strokes. Striker or goalkeeper. |
| *Ball courts* | |
| **Basketball** | Shoot from five spots round the arc: stop the aim needle, then the power needle. A swish is worth 3. |
| **Beach Volleyball** | Two a side. Click as the ring closes to dig, then again at the top of your jump to spike. First to 7. |
| *Aim and throw* | |
| **Bowling** | Ten-pin bowling, seen from behind the bowler. |
| **Darts** | Five rounds of three darts in a pub. Click to throw where the drifting crosshair is. |
| **Mini Golf** | Six putts on a sloping green. Set the line, then the power; read the slope arrows. Par 2 a hole. |
| *Ice and water* | |
| **Ice Hockey Shootout** | Shooter: pick your spot and the skater goes in alone. Goalie: dive as the ring closes. |
| **Diving** | Take off, tuck to spin, open out to go in head first. Three judges mark each of five dives. |

## Controls

- **Click** (or tap) does everything: swing, shoot, dive, serve, bowl.
- Pick a game from one of the two dropdowns at the top, **Indian Games** or **Sports**. Games that play alike are grouped together. Games with two roles show a switch as well.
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
- `public/sounds/` holds the sound clips. Every source is CC0 or public domain and is listed in [`CREDITS.md`](public/sounds/CREDITS.md). If a clip is missing, a synthesised sound plays instead.
- `src/main.ts` lists the games and runs the loop, the dropdowns and pause.

To add a game, create a folder under `src/games/`, export a `GameEntry`, and add it to a group in `SHELVES` in `src/main.ts`.
