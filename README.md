# YorkU Navigator

A game-style 3D map of York University's **Keele campus** that runs in the browser. The art is
stylized, but the geography is real: building positions, outlines, heights, terrain and walkways all
come from open data. Search for a destination, see the route on the ground, and walk there with a
character.

Status: early foundation (placeholder 3D scene). See [`docs/IMPLEMENTATION_PLAN.md`](docs/IMPLEMENTATION_PLAN.md)
for the roadmap and [`docs/PROGRESS.md`](docs/PROGRESS.md) for what is built so far.

## Run it

Requires Node 22+.

```sh
npm ci
npm run dev        # start the dev server
npm run build      # typecheck + production build into dist/
npm run preview    # serve the production build
```

Other scripts: `npm run typecheck`, `npm run lint`, `npm test`, `npm run format`.

URL options: `?quality=low|high` (default: Low on machines with ≤ 4 cores or if the first seconds run
under 40 fps), `?time=HH:MM` (pin the sun), `?debug` or F3 (FPS / draw-call overlay).

## Coordinate frame

All code and data use one local frame centred on the campus (lat 43.7735, lon −79.5019), in metres:
**x = east, y = up, z = south** (north is −z). See `src/core/geo.ts`.

## Folder layout

```
docs/            plans and progress notes
data-pipeline/   Node scripts that build the map data (its own package)
public/data/     generated map data (buildings, navgraph, terrain, ...)
public/models/   characters and landmark glTF models
src/core/        pure TypeScript logic with tests (geo, navgraph, search, state)
src/world/       terrain, ground, buildings, vegetation, environment
src/player/      character, controller, camera
src/route/       route line, arrows, beacon, minimap
src/ui/          search, destination card, HUD, settings
src/game/        achievements, quests, modes
```

## Data attribution

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL).
Building heights from the City of Toronto 3D Massing dataset (Open Government Licence – Toronto).
