# Load-time and download budget (Phase 8)

Budgets (IMPLEMENTATION_PLAN §5): first visual < 3 s laptop / < 5 s on a 4G phone, total download < 15 MB,
draw calls < 200 (< 120 phone). Tools in `scripts/`:

- `npm run build && npm run size` — raw / gzip / brotli per file of `dist/` (`--json` for machine output).
- `node scripts/load-waterfall.mjs [--profile=fast4g|none]` — serves `dist/` with gzip, loads it in headless
  Chrome through the DevTools protocol (no dependencies, Node 22) with "Fast 4G" throttling (9 Mbit/s, 170 ms RTT)
  and prints the request waterfall. Set `CHROME=` to use another browser.
- `node scripts/terrain-to-int16.mjs` — converts an older float32 `terrain.bin` to the current format (for machines
  without the data pipeline's raw downloads).

**Caveat on the timings:** they were taken on the dev laptop while other agents were running builds, with headless
Chrome on a *software* GL renderer (SwiftShader). "World rendered" (loading screen dismissed) is therefore dominated
by CPU shader compilation and is **not** a real-GPU number (9 s there); the network side (when the last byte
arrived) is meaningful. A real-GPU / real-phone pass still needs a human (F3 overlay).

## Before / after (production build, 1 run each, Fast 4G)

| | Before (main @ #25) | After |
|---|---|---|
| JS needed for first paint of the loading screen (gzip) | index 206 kB (three.js leaked into it) | ~52 kB (index + vendor-react) |
| Bytes on the wire until the world can start (gzip) | 1,146 kB | ~890 kB |
| Last byte arrived (Fast 4G) | ~3.5 s | ~2.0–2.4 s |
| 3D chunk request starts | after all data finished (~2.2 s) | in parallel with data (at once) |
| All data files (raw) | 2,225 kB | 1,790 kB (terrain.bin 871 → 436 kB) |
| terrain.bin gzip | 254 kB | 111 kB |
| Character GLBs fetched up front | 4 (~145 kB gzip) | 1 (the chosen one, 37 kB) |
| Whole `dist/` (raw / gzip / brotli) | 4,423 / 2,338 (1,152 if .bin/.glb compressed) / 2,188 kB | see `npm run size`; ~4.0 MB / ~1.0 MB / ~0.8 MB |
| Chunk-size warning | yes (710 kB + 770 kB chunks) | none (largest is `vendor-three` 730 kB, threshold 800 kB with a comment) |

Total download is far below the 15 MB budget (≈ 0.9 MB on the wire for a first visit, ≈ 1.0 MB gzipped for
everything incl. the three other characters and the lazy post-processing chunk).

## What changed

1. **Three.js out of the first-paint bundle.** `worldStore` imported prop placement (→ `terrainMesh`, `groundLayers`,
   i.e. `three`) statically, so the 710 kB main chunk contained all of three. Prop code is now imported
   dynamically inside `load()`; the main bundle has no three.js.
2. **Vendor chunks** (`vite.config.ts`, rolldown `codeSplitting.groups`): `vendor-react` (react, react-dom,
   scheduler, zustand — everything the loading screen needs), `vendor-three`, `vendor-r3f` (R3F, drei, three-stdlib,
   reconciler). The browser caches them across deployments of app-only changes.
3. **Post-processing is lazy** (`PostFxEffects.tsx`): the `postprocessing` library (~16 kB gzip + shader chunks) is only
   downloaded the first time bloom is needed (High quality, dusk/night).
4. **Everything starts in parallel** (`src/main.tsx`): in the likely-3D case the scene chunk and the campus data load
   are kicked off immediately, before the WebGL probe and before the App chunk arrives; the chosen character's GLB gets a
   `preload` hint (`preloadChosenCharacter`). Before, data → then scene chunk → then the GLBs ran in series.
5. **Terrain** is stored as delta-coded Int16 centimetres (`int16-le-delta`, exact: the pipeline's heights were already
   rounded to 1 cm; verified max error < 1e-6 m). 871 → 436 kB raw, 254 → 111 kB gzip. Loader still reads `int16-le` and
   `float32-le` (tests for each). Pipeline writer + validator + `docs/DATA_FORMAT.md` updated.
6. **Characters:** only the chosen one is preloaded; the other three are fetched (HTTP cache warm) when the picker opens.
7. **Help modal key fix:** `Modal` no longer swallows `keyup` (it stopped W/E/Q releases when the sheet opened
   mid-movement, leaving fly/walk keys stuck). Keydown is still contained.

## Looked at and left alone (with reasons)

- **GLB compression (meshopt/draco/KTX2):** the Kenney characters are 167–185 kB raw but only ~35 kB gzip / ~28 kB
  brotli; meshopt would save maybe 10–20 kB each and the decoder (~25–60 kB) costs about as much as it saves. Not worth it.
- **JSON data:** coordinates are already centimetre-rounded and minified; gzip brings buildings/navgraph/landuse to
  ~100 kB each. Dropping unused fields (`heightSource`, `massingCoverage`) would save < 6 kB gzip and would diverge
  from the pipeline output (raw data is not on this machine), so it was not done.
- **Lazy classes/game/help/about panels:** together they are ~15 kB gzip of the 59 kB app chunk and they are HUD
  buttons that must exist at hand-off; lazy-loading them would only add pop-in. Audio engine, 2D map and post-fx are already/now lazy.
- **Service worker:** skipped. Hashed assets are immutable and cache headers are being added in the deploy config
  (`vercel.json`/`netlify.toml`); a SW would add stale-cache risk for a ~1 MB app. Easy to add later with
  `vite-plugin-pwa` if repeat-visit speed matters.
- **Progress bar:** counts files finished (data) then "Building the campus…" at 90–100% until the first frame; it
  does not include the scene chunk's bytes. Not byte-accurate but monotonic and finishes with the real first frame.

## Draw calls / triangles

Unchanged: no rendering code or geometry was touched (only imports became dynamic, post-fx loads lazily with the same
component, terrain heights are identical to 1 cm).
