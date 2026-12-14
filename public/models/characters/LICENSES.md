# Character model licences

All four characters come from **Mini Characters (2.0)** by **Kenney** (www.kenney.nl),
released under **Creative Commons Zero (CC0 1.0)** — free for personal, educational and commercial
use, no attribution required (we credit Kenney anyway). Full licence text: `Kenney-License.txt`.

- Pack: https://kenney.nl/assets/mini-characters
- Licence: https://creativecommons.org/publicdomain/zero/1.0/

| File                     | Original name            | Character in app |
| ------------------------ | ------------------------ | ---------------- |
| `character-female-a.glb` | `character-female-a.glb` | Maya             |
| `character-male-a.glb`   | `character-male-a.glb`   | Alex             |
| `character-robot.glb`    | `character-robot.glb`    | Bolt             |
| `character-knight.glb`   | `character-knight.glb`   | Knight           |

## Provenance

kenney.nl was not reachable from the dev machine (connection failed), so the original GLB files were
fetched from a public GitHub mirror that redistributes the unmodified pack
(`cankaracelebi/sandpit`, path `godot/assets/kenney_mini/`), together with the pack's own
`License.txt` (CC0, "Created/distributed by Kenney"). The same pack can be re-downloaded from the
Kenney page above.

## Modifications

Processed with glTF-Transform (`@gltf-transform/core` + `functions`):

- Kept only the animations the game uses: `idle`, `walk`, `sprint`, `jump`, `fall`
  (the pack ships ~32 clips, mostly for other games: attacks, wheelchair, driving, …).
- Embedded the shared `colormap.png` texture into each GLB, so each file is self-contained.
- Pruned unused data. Geometry, rig and clips are otherwise unchanged.

Result: about 170–190 KB per character (originals ≈ 245–270 KB + a shared texture).

The models are ~0.67 m tall; the app scales them to 1.75 m.
