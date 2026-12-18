# data-pipeline

Offline pipeline that turns open data into the files in `public/data/` (format: [`docs/DATA_FORMAT.md`](../docs/DATA_FORMAT.md)).

```bash
export PATH="/c/Program Files/nodejs:$PATH"   # Windows Git Bash: use Node 22
cd data-pipeline
npm install
npm run all        # fetch -> build -> validate
```

| script | what it does |
|---|---|
| `npm run fetch` | downloads raw data into `raw/` (gitignored). Cache-aware: anything already there is skipped. Delete a file or folder in `raw/` to refresh it |
| `npm run build` | `raw/` + `overrides.json` → `../public/data/*` (deterministic), then `walkable` |
| `npm run walkable` | post-processing over the committed `public/data` only (no `raw/` needed): removes navgraph edges inside solid buildings, re-joins doors and pieces, adds gap links (see `docs/DATA_FORMAT.md` → *Walkability*). Idempotent |
| `npm run validate` | prints the validation report, checks invariants (exits non-zero on failure) and renders the 2D preview into `out/` (`preview.svg`, `preview-*.png`; gitignored) |
| `npm run typecheck` | `tsc --noEmit` |

## Sources

- **OpenStreetMap**: official API `api.openstreetmap.org/api/0.6/map.json`, 24 small tiles (0.004° × 0.005°), 1.2 s
  apart, generic `User-Agent`. Tiles that are too dense are split automatically; multipolygon relations with
  members outside a tile are completed through `/relation/{id}/full`. Overpass is probed but not used.
- **Toronto 3D Massing** (CKAN package `3d-massing`): the city-wide 2026 shapefile (166 MB zip, 3.2 M footprints) is
  downloaded once and filtered to the campus box (`raw/massing/keele.geojson`). Despite the "WGS84" file name,
  the shapefile is in Web Mercator metres.
- **AWS Terrain Tiles**: Terrarium PNG, zoom 15, 9 tiles.

## Layout

```
src/fetch.ts      download + cache
src/build.ts      orchestrates the build and writes public/data
src/buildings.ts  OSM buildings (+multipolygons), height cascade, entrances, overrides
src/massing.ts    Toronto massing loader and spatial index
src/navgraph.ts   walkable graph, largest component, plaza links, entrance snapping, synthetic entrances
src/features.ts   landuse, trees, POIs
src/terrain.ts    heightmap
src/walkable.ts   walkability post-processing (logic in ../src/core/navClean.ts + walkable.ts)
src/validate.ts   report, src/preview.ts  2D preview
src/lib/          projection (CLAUDE.md formula), OSM loader, raster/PNG, http
overrides.json    manual fixes (codes, nicknames, heights, extra entrances, missing walkway links `addEdges`)
```
