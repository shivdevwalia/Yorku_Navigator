# YorkU Navigator

A game-style 3D map of York University's **Keele campus** that runs in the browser. The art is
stylized, but the geography is real: building positions, outlines, heights, terrain and walkways all
come from open data. Search for a destination, see the route on the ground, and walk there with a
character.

**Status:** built and playable; not deployed yet. See [`docs/PROGRESS.md`](docs/PROGRESS.md) for what is built and
what is left, and [`docs/IMPLEMENTATION_PLAN.md`](docs/IMPLEMENTATION_PLAN.md) for the roadmap.

## What it does

- **Find your way:** search by building name, code, nickname or room (`CLH 110`), then follow the route on the ground
  with live directions. Step-free routes, "Start from", "Fly me there" and Teleport.
- **Move around:** walk, run, bike (routes avoid stairs) or fly a drone. Keyboard and mouse, or touch.
- **My classes:** paste or type your schedule and get routed to your next class.
- **Game layer:** quests, achievements, collectibles and a campus completion percentage.
- **The campus:** real sun position and seasons, day and night, landmark buildings, pedestrians, buses and sound.
- **Maps:** minimap, full-screen map, and a plain 2D map (`?mode=2d`) that works without 3D.

Buildings have no interiors: routes end at an entrance.

## Controls

| Key | Action |
|---|---|
| `W A S D` / arrows, `Shift`, `Space` | Move, run, jump |
| Drag, wheel | Look, zoom |
| `B` / `V` | Bike / fly on and off |
| `/`, `M`, `O` | Search, big map, overview |
| `C`, `Q`, `P`, `,` | My classes, quests, progress, settings |
| `N`, `F3` | Mute, performance stats |
| `?` or `H` | Full list, including touch controls |

## Run it

Requires Node 22+.

```sh
npm ci
npm run dev        # start the dev server
npm run build      # typecheck + production build into dist/
npm run preview    # serve the production build
```

Other scripts: `npm run typecheck`, `npm run lint`, `npm test`, `npm run e2e` (builds, then runs Playwright),
`npm run size`, `npm run format`. To deploy, see [`docs/DEPLOY.md`](docs/DEPLOY.md).

### URL options

| Option | Effect |
|---|---|
| `?to=VH`, `?from=SCL`, `?stepfree=1` | Open with a route |
| `?class=CLH%20110` | Route to a room's building |
| `?mode=2d` / `?mode=3d` | Plain 2D map / 3D |
| `?quality=low\|high` | Pin quality (default: Auto) |
| `?time=HH:MM`, `?season=winter\|spring\|summer\|fall` | Pin the time of day or season |
| `?intro=0`, `?tutorial=0`, `?sound=0` | Skip the intro or tutorial, or turn sound off |
| `?props=0`, `?life=0`, `?game=0` | Turn off props, pedestrians and traffic, or the game layer |
| `?debug` | Performance stats (same as `F3`) |

## Coordinate frame

All code and data use one local frame centred on the campus (lat 43.7735, lon −79.5019), in metres:
**x = east, y = up, z = south** (north is −z). See `src/core/geo.ts`.

## Folder layout

```
docs/            plan, progress, data format, deploy, QA report, performance
data-pipeline/   Node scripts that build the map data (its own package)
scripts/         live route checks, real-GPU checks, size report
e2e/             Playwright tests
public/data/     generated map data (buildings, navgraph, terrain, ...)
public/models/   character models
src/core/        pure TypeScript logic with tests (geo, navgraph, routing, search, schedule)
src/world/       terrain, ground, buildings, landmarks, props, life, seasons, collision
src/player/      character, controller, camera
src/modes/       bike and fly modes
src/route/       route line, directions, teleport, deep links
src/map2d/       plain 2D map
src/intro/       opening flyover
src/audio/       procedural sound
src/game/        quests, achievements, collectibles
src/ui/          search, minimap, classes, settings, help, onboarding, about
```

## Data attribution

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL).
Building heights from the City of Toronto 3D Massing dataset (Open Government Licence – Toronto).
