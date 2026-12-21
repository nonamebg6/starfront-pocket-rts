# Exported Game Assets (1:1 Scale · Vector SVG + Transparent PNG)

All live game assets were captured directly from `src/render/ArenaRenderer.js`, `src/data/factions.js`, `src/data/maps.js`, `src/ui/Icons.js`, and `assets/*.svg` at **exact `1:1` native scale** with transparent backgrounds and crisp `#14111f`-outlined labels underneath each asset.

- **Scale:** `1 world unit = 1 SVG user unit = 1 PNG px` (`TILE_SIZE = 20px`, `2×2` buildings = `40×40`, `3×3` buildings = `60×60`, full arena maps = `540×960`, UI icons = native `24×24`, `assets/*.svg` = exact native viewBoxes: `512×512`, `540×960`, `1440×900`).
- **Pure Vector SVGs:** Every `.svg` file uses pure vector paths/shapes/text with **zero embedded raster images**, so you can zoom infinitely in Gemini Flow, Figma, Illustrator, or Inkscape while keeping true proportions.
- **Ally vs Enemy Splits:** Dedicated Ally (`team: 0`, accent `#38bdf8`, facing UP) and Enemy (`team: 1`, accent `#fb7185`, facing DOWN) sheets and individual folders for all 3 factions' units and buildings.
- **Note:** The separate untracked `redesign/` menu mockup folder is excluded.

## Contact Sheets (`sheets/svg/` & `sheets/png/`)

| Sheet | Contents | Items | Size (px / viewBox) | SVG | PNG |
|---|---|---:|---:|---|---|
| Master 1:1 Scale Comparison | Tile grid (`20px`), resources, Watchtower (`r=40`), all 20 Ally units, all 25 Ally buildings, Bio-Creep (`r=110`), Warp Field (`r=130`), Storm (`r=48`), Tank Splash (`r=38`) | 54 | 990×1363 | [SVG](sheets/svg/00_master_scale_comparison.svg) | [PNG](sheets/png/00_master_scale_comparison.png) |
| Vanguard — Ally Units | All Terran Vanguard Ally units + cargo, M.U.L.E., Stimpack, Siege Mode | 11 | 520×480 | [SVG](sheets/svg/01a_vanguard_units_ally.svg) | [PNG](sheets/png/01a_vanguard_units_ally.png) |
| Vanguard — Enemy Units | Same Vanguard units in Enemy accent `#fb7185`, facing DOWN | 11 | 531×480 | [SVG](sheets/svg/01b_vanguard_units_enemy.svg) | [PNG](sheets/png/01b_vanguard_units_enemy.png) |
| Vanguard — Ally Buildings | All Vanguard Ally buildings + lowered Depot + scaffold | 10 | 636×389 | [SVG](sheets/svg/02a_vanguard_buildings_ally.svg) | [PNG](sheets/png/02a_vanguard_buildings_ally.png) |
| Vanguard — Enemy Buildings | Same Vanguard buildings in Enemy accent `#fb7185` | 10 | 636×389 | [SVG](sheets/svg/02b_vanguard_buildings_enemy.svg) | [PNG](sheets/png/02b_vanguard_buildings_enemy.png) |
| Swarm — Ally Units | All Kryll Swarm Ally units + cargo, burrowed Roach, Mega Charge | 10 | 596×346 | [SVG](sheets/svg/03a_swarm_units_ally.svg) | [PNG](sheets/png/03a_swarm_units_ally.png) |
| Swarm — Enemy Units | Same Swarm units in Enemy accent `#fb7185`, facing DOWN | 10 | 596×346 | [SVG](sheets/svg/03b_swarm_units_enemy.svg) | [PNG](sheets/png/03b_swarm_units_enemy.png) |
| Swarm — Ally Buildings | All Swarm Ally buildings + scaffold | 10 | 636×389 | [SVG](sheets/svg/04a_swarm_buildings_ally.svg) | [PNG](sheets/png/04a_swarm_buildings_ally.png) |
| Swarm — Enemy Buildings | Same Swarm buildings in Enemy accent `#fb7185` | 10 | 636×389 | [SVG](sheets/svg/04b_swarm_buildings_enemy.svg) | [PNG](sheets/png/04b_swarm_buildings_enemy.png) |
| Lotus — Ally Units | All Lotus Covenant Ally units + Initiate cargo state | 7 | 520×333 | [SVG](sheets/svg/05a_lotus_units_ally.svg) | [PNG](sheets/png/05a_lotus_units_ally.png) |
| Lotus — Enemy Units | Same Lotus units in Enemy accent `#fb7185`, facing DOWN | 7 | 520×333 | [SVG](sheets/svg/05b_lotus_units_enemy.svg) | [PNG](sheets/png/05b_lotus_units_enemy.png) |
| Lotus — Ally Buildings | All Lotus Ally buildings + scaffold | 9 | 636×389 | [SVG](sheets/svg/06a_lotus_buildings_ally.svg) | [PNG](sheets/png/06a_lotus_buildings_ally.png) |
| Lotus — Enemy Buildings | Same Lotus buildings in Enemy accent `#fb7185` | 9 | 636×389 | [SVG](sheets/svg/06b_lotus_buildings_enemy.svg) | [PNG](sheets/png/06b_lotus_buildings_enemy.png) |
| Arena Maps (Full 1:1) | All 3 pure-vector `540×960` arenas with resources & Watchtower | 3 | 1756×1123 | [SVG](sheets/svg/07_maps_full.svg) | [PNG](sheets/png/07_maps_full.png) |
| Map Props, Terrain & Auras | Resources, Watchtower (`r=40`), Fog swatches, terrain tiles, bridges, boulders, backdrop motifs, Bio-Creep (`r=110`), Warp Field (`r=130`) | 28 | 766×1135 | [SVG](sheets/svg/08_map_props_and_terrain.svg) | [PNG](sheets/png/08_map_props_and_terrain.png) |
| Projectiles, VFX & Vision Zones | All 13 projectiles, Medic heal beam, smoke puffs, hit/explosion/Yamato starbursts, Astral Storm (`r=48`), Warp-In beam, 7 pulse rings, 3 full-radius vision zones (`r=135/130/135`) | 31 | 946×1173 | [SVG](sheets/svg/09_projectiles_and_vfx.svg) | [PNG](sheets/png/09_projectiles_and_vfx.png) |
| Orders, Rally & Overlays | Tap markers, Walk/Warp rally lines, selection ring, squad badges, HP/shield/progress bars, placement previews, targeting reticle, lasso box, tutorial beacon | 14 | 672×472 | [SVG](sheets/svg/10_orders_and_ui_overlays.svg) | [PNG](sheets/png/10_orders_and_ui_overlays.png) |
| Branding & Backgrounds | `icon.svg` (`512×512`), `bg-lobby.svg` (`540×960`), `bg-space-desktop.svg` (`1440×900`) | 3 | 2708×1235 | [SVG](sheets/svg/11_branding_and_backgrounds.svg) | [PNG](sheets/png/11_branding_and_backgrounds.png) |
| UI Icons: HUD & Modes | Native `24×24` SVG icons from `src/ui/Icons.js` | 41 | 744×582 | [SVG](sheets/svg/12_ui_icons_hud_and_modes.svg) | [PNG](sheets/png/12_ui_icons_hud_and_modes.png) |
| UI Icons: Units & Buildings | Native `24×24` SVG icons from `src/ui/Icons.js` | 43 | 846×582 | [SVG](sheets/svg/13_ui_icons_units_and_buildings.svg) | [PNG](sheets/png/13_ui_icons_units_and_buildings.png) |
| UI Icons: Abilities & Upgrades | Native `24×24` SVG icons from `src/ui/Icons.js` | 22 | 642×426 | [SVG](sheets/svg/14_ui_icons_abilities_and_upgrades.svg) | [PNG](sheets/png/14_ui_icons_abilities_and_upgrades.png) |

## Individual Assets (`individual/svg/` & `individual/png/`)

All **302** individual assets are mirrored in both `svg/` and `png/` (**604** individual files total):
- `units/{vanguard,swarm,lotus}/{ally,enemy}/`
- `buildings/{vanguard,swarm,lotus}/{ally,enemy}/`
- `maps/` (`_full` and `_bare_terrain` for all 3 arenas)
- `map_props/` (28)
- `projectiles/` (13)
- `vfx/` (18)
- `overlays/` (14)
- `branding/` (3)
- `ui_icons/` (106 — 100% of `ICONS` in `src/ui/Icons.js`)

## Verified Checks
- `323` SVG+PNG pairs (`646` total files)
- `0` invalid XML SVGs · `0` embedded raster `<image>` tags inside SVGs
- `0` non-transparent or non-RGBA PNGs · `0` SVG/PNG dimension mismatches
