# YorkU Navigator — Implementation Plan

A game-style 3D map of York University's **Keele campus** that runs in a web browser (desktop and phone).
A student picks a character, types where they want to go ("Vari Hall", "LAS", "Scott Library"),
sees the route glowing on the ground, and walks there in third person.

**Goal:** real students actually use it to find their way around when they're new to campus.

**The core idea: game look, real structure.**
- **Real:** every building sits where it actually is, with its real outline and height. Paths,
  roads, parking lots, fields, Stong Pond and hills all match the real campus. Routes follow real walkways
  to real entrances. If you can find it in the game, you can find it in real life.
- **Game:** the art is stylized (clean shapes, rich colours, soft lighting, playful UI), not
  photoreal. It looks like a polished game world built from real survey data.

> **Status (2026-12-22):** Phases 1–7 are built; Phase 8 is waiting on deploy, a real-phone check and student testing.
> This is the original plan from 2026-12-14, with a status line per phase. Where the build differs from the plan, see
> [What changed from the plan](#10-what-changed-from-the-plan). Day-to-day detail is in [PROGRESS.md](PROGRESS.md).

---

## 1. Core decisions

| Decision | Choice | Why |
|---|---|---|
| Platform | Web app (browser, desktop + mobile) | Shareable by link, no install, works on student phones |
| Scope | Keele campus only | |
| Engine | Three.js + React Three Fiber, TypeScript, Vite | Best-supported web 3D stack; fast enough for phones |
| Art style | Stylized game look on accurate geometry | Looks great, loads fast, runs on any phone |
| Geography source | Open data only (see below) | Accurate, free, no API keys, no usage costs |
| Hosting | Vercel or Netlify (static site) | Free tier, HTTPS, easy deploys |
| Backend | None for v1 (static data and browser storage) | Add one only for leaderboards or accounts |

### Where the real-world accuracy comes from
| What | Source | Licence |
|---|---|---|
| Building outlines, names, entrances | OpenStreetMap | ODbL (attribution) |
| Building heights | City of Toronto **3D Massing** dataset (real heights for every building), OSM `height`/`building:levels` as backup | Open Government Licence – Toronto |
| Walkways, roads, stairs, crossings | OpenStreetMap | ODbL |
| Ground types: grass, parking, sports fields, water, plazas, woods | OpenStreetMap land use | ODbL |
| Terrain (hills, slopes, the dip around Stong Pond) | Public elevation data (Ontario DEM or open terrain tiles) | Open |
| Trees | OSM tree points and wooded areas, filled in procedurally where OSM is sparse | ODbL |
| Look of each building (colour, materials, roof shape) | Reference photos and satellite view, used only as a reference | n/a |

The data is downloaded and processed **once, offline**, by our own pipeline scripts. The output is
committed to the repo as small JSON/binary files, so the app never calls an outside map service at runtime.

---

## 2. Art direction

**Target:** "a high-budget stylized game set on the real York campus". Clean and readable from far
away, with plenty of detail up close.

- **Buildings:** extruded from real outlines at real heights. A custom shader adds window grids,
  floor lines, trim and colour variation, so buildings get detail without heavy models. Each building
  gets a palette matched to the real one (concrete brutalist, red brick, glass).
- **Landmark buildings:** about 8–12 recognizable buildings are hand-modelled in Blender in the same
  stylized look but with their real distinctive shapes (Vari Hall's rotunda, Scott Library, the
  Bergeron Centre's facets, the Student Centre, York Lanes, the Ross Building, the Aviva Centre,
  the subway station entrances).
- **Ground:** real terrain with stylized grass, paths, roads with markings, parking lot lines, and
  water with a stylized shader.
- **Life:** wind in the trees, birds, other students walking the real paths, buses on the real roads.
- **Lighting:** real sun position for Toronto at the current time and date, soft shadows, sky,
  light fog, bloom, colour grading. Seasons are optional (snow in winter).
- **UI:** York red accents, big friendly buttons, game-style destination cards and a minimap.

**First step of the visual work:** build a short **style test** of one area (around Vari Hall and
the Commons) in 2–3 looks (e.g. soft stylized, clean low-poly, toon-shaded). You pick one before we
apply it to the whole campus.

---

## 3. Architecture

```
┌──────────────────────────── Browser ────────────────────────────┐
│  UI layer (React DOM)                                            │
│   search · destination card · minimap · HUD · settings           │
│                                                                  │
│  Game layer (React Three Fiber)                                  │
│   Player (character, controller, camera)                         │
│   Route renderer (glowing path, arrows, destination beacon)      │
│   World: terrain · ground layers · buildings · landmarks ·       │
│          trees/props (instanced) · environment (sky, sun, fx)    │
│                                                                  │
│  Core (plain TypeScript, no rendering, unit tested)              │
│   geo: lat/lon ⇄ local metres  ·  navgraph + A*  ·  search       │
│   game state (zustand) · progress/achievements (localStorage)    │
└──────────────────────────────────────────────────────────────────┘
                ▲ static files (built offline, committed)
┌──────────── Data pipeline (Node scripts, run by developer) ─────┐
│  OSM + Toronto 3D Massing + elevation → clean + merge →          │
│  buildings, navgraph, landuse, terrain heightmap, trees, POIs    │
│  + overrides.json (manual fixes, York codes, nicknames)          │
└──────────────────────────────────────────────────────────────────┘
```

### Key technical choices
- **Coordinates:** one local metre-based frame centred on campus (about 43.7735 N, 79.5019 W):
  x = east, z = south, y = up. All data sources are projected into it, so everything lines up to
  within about a metre.
- **Terrain:** heightmap mesh from elevation data. Buildings, paths and props sit on it correctly.
- **Buildings:** merged into a few large meshes, plus a shader for windows and detail, so the
  whole campus costs only a few draw calls. Landmark buildings are compressed glTF models.
- **Trees and props:** instanced meshes (thousands of trees for the cost of one).
- **Collision:** building outlines become 2D walls (cheap and exact); height comes from the terrain.
  No physics engine needed for v1.
- **Navigation:** OSM walkways become a weighted graph, with building entrances linked in.
  A* runs in the browser and takes well under 1 ms on a graph this size. Routes end at the nearest
  real entrance of the destination.
- **Search:** fuzzy search (Fuse.js) over names, official York codes (VH, LAS, CLH, ACW, BRG, DB,
  etc.) and nicknames.
- **State:** `zustand` for game state; `localStorage` for settings, character, visited buildings and
  achievements.

### Proposed folder layout
```
/docs                     plans, decisions
/data-pipeline            Node scripts: fetch, clean, merge, build
  /raw                    downloaded source data (snapshot)
  overrides.json          manual fixes: codes, aliases, missing paths, entrances
/public
  /data                   generated: buildings, navgraph, landuse, terrain, trees, pois
  /models                 characters, landmark buildings (compressed glTF)
/src
  /core                   geo, navgraph, astar, search, store (pure TS + tests)
  /world                  Terrain, Ground, Buildings, Landmarks, Vegetation, Environment
  /player                 Character, Controller, CameraRig, touch joystick
  /route                  RouteLine, Arrows, Beacon, Minimap
  /ui                     Search, DestinationCard, HUD, Settings, Onboarding
  /game                   achievements, quests, modes
```

---

## 4. Phases and milestones

Each phase ends with something you can open in a browser and try.

### Phase 1 — Foundation and real campus data
**Status:** done (#1–#3, #6, #11).

- Scaffold Vite + React + TypeScript + R3F, linting, Vitest.
- Data pipeline: download and process OSM, Toronto 3D Massing and elevation data for the Keele area.
- Outputs: buildings (outline, real height, name, code, entrances), navgraph, land use, terrain
  heightmap, trees, points of interest (subway stations, bus loop, parking, food).
- `overrides.json` for York building codes, nicknames, and anything OSM gets wrong.
- **Done when:** a 2D debug map draws every Keele building and walkway, compared side by side with
  satellite imagery, and every major building has a name, code, real height and at least one entrance.

### Phase 2 — The 3D campus
**Status:** done (#5, #9, #12). Style picked: toon with ink outlines.

- Terrain, ground layers (grass, paths, roads, parking, water, fields), every building at real height,
  trees.
- Sky, real sun position, shadows, fog.
- Free-fly camera.
- Style test (2–3 looks) → you pick one → apply it to the whole campus.
- **Done when:** flying over it, you instantly recognize Keele, and it holds 60 fps on this laptop.

### Phase 3 — Character and controls
**Status:** done (#4), with later fixes in #39. Real-phone check still to do.

- Rigged characters with idle, walk, run and jump animations (Mixamo-rigged glTF). Choose from 3–4
  characters.
- Third-person controller: WASD/arrow keys on desktop, virtual joystick plus drag-to-look on mobile.
- Smooth camera that avoids clipping into buildings, and zoom.
- Terrain following and building collision.
- **Done when:** you can walk the whole campus on desktop and phone without clipping or falling
  through anything.

### Phase 4 — Navigation (the core feature)
**Status:** done (#7, #8, #10), with route fixes in #43, #44 and #47.

- "Where do you want to go?" search with fuzzy matching on names, codes and nicknames.
- A* route from your position to the destination's entrance.
- Route visuals: glowing animated path on the ground, chevrons, a light beam over the destination,
  turn hints ("Turn left at Vari Hall").
- Minimap with position, heading and route; distance and walking-time estimate.
- Arrival celebration; automatic reroute if you wander off.
- "Start from": York University or Pioneer Village subway station, the bus loop, or any building.
- "Fly me there" (drone flyover of the route) and fast travel.
- **Done when:** 20 test routes between real buildings all match how you'd actually walk.
  → **First usable version.**

### Phase 5 — Landmark buildings and world detail
**Status:** done (#14–#17). Landmarks are procedural, not Blender models.

- Model 8–12 landmark buildings in Blender in the chosen style, with their real shapes.
- Better roofs (real roof shapes where known), building entrances marked with doors and awnings,
  signage with building codes on the walls (like real campus signs).
- Props on the real campus: benches, lamp posts, bike racks, bus shelters, the subway station
  entrances.
- **Done when:** every major building looks like *itself*, not just a box with the right outline.

### Phase 6 — Visual polish and life
**Status:** done (#18–#20, #22). Sound levels still need tuning by ear.

- Final lighting and post-processing; live time of day (matches real Toronto time); optional
  seasons (snow in winter).
- Ambient life: students walking the real paths, buses on the real roads, birds, trees moving in the wind.
- Sound: footsteps that change with the ground surface, ambient campus noise.
- Cinematic intro: drone sweep over campus, then down to your character.
- **Done when:** it looks like a game you'd want to play, and it's still clearly York.

### Phase 7 — Game features
**Status:** done (#21, #23, #24). Leaderboards skipped (they need a backend).

- Ways to move: walk, run, bike, and a fly/drone view.
- Achievements: visit every building, "First Day" (the 5 essential buildings), night owl, and so on.
- Orientation quests: "Find the Registrar's Office", "Get coffee at York Lanes".
- Collectibles at landmarks, with a campus completion percentage.
- "My classes": enter course rooms (e.g. "CLH 110") and get routed to your next class.
- Optional later: leaderboards (needs a small backend such as Supabase).

### Phase 8 — Performance, polish and launch
**Status:** in progress. Performance, accessibility, 2D map, onboarding, deep links and the About screen are done.
Left: deploy, domain, analytics choice, real-phone check, testing with first-year students.

- Performance budgets (below), compressed textures (KTX2) and meshes, lazy loading.
- Accessibility: reduced-motion mode, readable UI, a plain 2D map mode.
- Onboarding: 3-screen tutorial.
- Shareable deep links: `?to=VH` opens the app already routing to Vari Hall.
- Privacy-friendly analytics (e.g. Plausible) to see which destinations people search.
- Map data attribution (OpenStreetMap, City of Toronto) in an "About" screen.
- Deploy, custom domain, testing with real first-year students, fix what confuses them.

---

## 5. Performance budgets

| Target | Laptop with integrated GPU (like this one) | Mid-range phone |
|---|---|---|
| Frame rate | 60 fps | 30–60 fps |
| First visual | < 3 s | < 5 s on 4G |
| Total download | < 15 MB | < 15 MB |
| Draw calls | < 200 | < 120 |

Quality presets (High / Low) are picked automatically by device. There are no streamed
map tiles, so once loaded the app works with weak connections.

---

## 6. What I need from you (when we reach that phase)

| When | What |
|---|---|
| Phase 1 | Quick check of the building list: the codes and nicknames students actually use |
| Phase 2 | Pick an art style from the style test |
| Phase 5 | Photos of landmark buildings if you can (otherwise I use public images as reference) |
| Phase 8 | A domain name (optional), and some first-year students to test it |

No API keys or paid services are needed.

---

## 7. Risks and how we handle them

| Risk | Plan |
|---|---|
| OpenStreetMap data servers (Overpass) are blocked from this machine | Get the data another way: the openstreetmap.org **Export** for the campus area, a Geofabrik Ontario extract filtered locally, or you run one query at overpass-turbo.eu and save the file. The data is a committed snapshot either way |
| OSM walkways or entrances incomplete or wrong in places | Check against satellite imagery, fix in `overrides.json`, contribute fixes back to OSM |
| Toronto 3D Massing data doesn't match OSM outlines exactly | Match by overlap. OSM outlines are the main source; Massing supplies heights; manual overrides cover the rest |
| Boxy buildings look generic | Window and detail shader, per-building palettes, real roof shapes, landmark models for the iconic ones |
| Phone performance | Merged meshes, instancing, quality presets |
| Campus changes (construction, new buildings) | Re-run the pipeline; overrides file handles temporary closures |
| Indoor navigation expectations | Out of scope for v1. Routes take you to the building entrance |

---

## 8. Rough timeline

1. Phase 1 — Foundation and data: ~3–4 days
2. Phase 2 — 3D campus and style test: ~4–5 days
3. Phase 3 — Character and controls: ~4–5 days
4. Phase 4 — Navigation: ~5–7 days → **first usable version**
5. Phase 5 — Landmarks and detail: ~1–2 weeks
6. Phase 6 — Polish and life: ~1 week
7. Phase 7 — Game features: ~1 week
8. Phase 8 — Performance and launch: ~1 week

**Total: about 6–8 weeks to a polished public launch.** The working navigator (search → route → walk)
comes at the end of Phase 4, about 3 weeks in.

---

## 9. Future ideas (after launch)
- Indoor floor plans for the busiest buildings
- Show elevators and ramps on step-free routes (avoiding stairs is already built)
- Live TTC subway arrivals at York University and Pioneer Village stations
- Event mode (orientation week, club fairs)
- Optional photoreal mode using Google Photorealistic 3D Tiles

---

## 10. What changed from the plan

| Plan | What was built | Why |
|---|---|---|
| Landmarks modelled in Blender (glTF) | Procedural landmarks in code (`src/world/landmarks/`) | Built in code by agents; tested to stay inside the real outlines |
| High / Medium / Low quality | High / Low, plus Auto | Settled with the final style (#12) |
| OSM walkways used as they are | An offline step cleans the network against the same solid rule as collision (#43, #45) | Raw walkways ran through buildings and players got stuck |
| Routes only between buildings | Open archways (Founders, Goldfarb) can be walked through (#47) | Cuts the worst detours |
| Walk and bike share a route | Bike routes always avoid stairs (#44) | You can't ride down steps |

Decided against for v1: routes through buildings, an installable phone app (PWA), arterial-road traffic sound,
leaderboards (need a backend), and changing how Teleport works on the bike. See the decisions log and known follow-ups
in [PROGRESS.md](PROGRESS.md#decisions-log).
