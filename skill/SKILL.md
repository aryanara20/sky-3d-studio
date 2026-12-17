---
name: sky-3d-studio
description: Generate procedural skies, skydomes, HDR/PNG panoramas and Godot sky setups with Rama's Sky 3D Studio World Edition (24 world & Nusantara presets) via its zero-dependency MCP server or Studio web page. Use when a game/scene needs a sky, golden hour, fog, clouds, stars, moon, aurora, or sky lighting/ambience — before hand-writing a sky shader or downloading an HDRI.
---

> **Source:** Sky 3D Studio, World Edition + MCP Bridge, MIT © 2026 Rama Nararya Anuraga (SAVOSARENTEAM). Repo: https://github.com/aryanara20/sky-3d-studio — Studio page `index.html`, MCP server `mcp/sky3d-mcp-server.mjs` (zero-dependency, Node ≥ 18, no `npm install`), client configs in `configs/`, examples in `examples/`.

# Sky 3D Studio

## When to use
- A scene/game needs a sky: tropical noon, golden hour, starry village night, foggy morning, rain overcast, aurora, eclipse.
- Environment lighting: export `.HDR` (Radiance RGBE 32-bit, RLE) for Godot/Blender/Three.js, a 360° equirect `.PNG`, or a SkyDome `.GLB`.
- A reproducible recipe: preset + parameter overrides + seed, saved as JSON next to the game assets.

Not for: close-up cloud textures, volumetric-cloud gameplay, or skies that must match a reference photo exactly (that is a photo HDRI).

## MCP path (headless, preferred for agents)
Server: `mcp/sky3d-mcp-server.mjs`, stdio JSON-RPC, works in Muse, Hermes, Claude Code, Claude Desktop, and Codex (see repo `configs/`). Tools:

- `list_sky_presets` — 24 presets with full recipes; filter by `category`/`query`/`limit`. Call this first for valid IDs.
- `generate_sky_hdr` — `presetId`, `outputPath` (`.hdr`), optional `width` (even, 256–4096, default 1024), `seed`, `recipe` overrides, `overwrite`.
- `generate_sky_png` — same, `.png` equirect panorama (ACES tone-mapped).
- `generate_skydome_glb` — `.glb` unlit double-sided dome; optional `textureWidth` (256–2048), `radius` (10–500 m).

Safety contract (enforced server-side): writes confined to `SKY3D_OUTPUT_DIR` (default `./sky3d-output`); `../` escapes, absolute paths outside the root, symlinks, and wrong extensions are rejected; existing files are kept unless `overwrite: true`; unknown preset IDs/arguments/recipe keys and out-of-range values are errors, never silent fallbacks. The CPU sky matches the Studio GLSL presets; time is frozen at 0 in baked files (animated lightning does not flash in them).

## Studio path (visual)
Open `index.html`, pick a preset, tune sliders, export HDR (1K/2K) / PNG 2048×1024 / SkyDome GLB / recipe JSON. The MCP Bridge modal downloads the identical server file and shows per-client configs plus a live tool-call payload. Recipe JSON pasted back into the Studio is whitelist-validated (same ranges as the server).

## Parameters
- Colors: `zenith`, `horizon`, `ground`, `cTint` (#rrggbb) + 360° horizon silhouette `sil` (0 Pure, 1 Mountains, 2 Volcanic, 3 Treeline, 4 Ocean, 5 Skyline).
- Sun: `elev` (−15–90), `azim` (0–360), `sunInt` (0–3), `sunSize` (0.3–4), exposure `exp` (0.4–2.2).
- Atmosphere: `rayleigh` (0.1–3), `mie` (0–2.5), `fog` (0.02–0.8).
- Clouds: `cCov` (0–1), `cDen` (0.1–1.5), `cScale` (0.8–5), `cWind` (0–2), `cirrus` bool.
- Night: `stars` (0–2), `milky` (0–1.5), `moon` (0–2), `aurora` (0–2); specials `lightning`, `twin` bools.
- `seed` for reproducible cloud/star variation; record it in the recipe.

## Presets (24) — Nusantara first
Nusantara: **Senja Jawa (Golden Hour)** `senja_jawa`, **Pagi Kabut Merapi** `pagi_kabut_merapi`, **Sunrise Penanjakan Bromo** `sunrise_bromo`, **Sunset Pantai Bali** `sunset_bali`, **Siang Tropis Cerah** `siang_tropis`, **Mendung Hujan Sore** `mendung_hujan`, **Malam Desa & Bintang** `malam_desa`.
Day & Golden: Alpine Clear Noon, Mediterranean Azure, Sahara Heat Haze, Tokyo Pastel Dawn, Nordic Pink Dusk, Overcast Studio Softbox.
Night & Cosmic: Milky Way Desert Night, Arctic Aurora Borealis, Blood Moon Eclipse, Blue Hour Twilight.
Storm & Moody: Monsoon Supercell (Lightning), Volcanic Ash & Ember, Foggy Silent Morning.
Fantasy & Sci-Fi: Cyberpunk Neon Horizon, Martian Dust Sky, Magenta Rift (HD-2D Fantasy), Twin-Sun Alien Desert.

Quick picks: Indonesian city daytime → Siang Tropis Cerah; cinematic evening → Senja Jawa; horror/village night → Malam Desa & Bintang with `fog` raised; rain → Mendung Hujan Sore.

## Godot integration
- **PanoramaSky:** import PNG/HDR → `Sky` resource, `PanoramaSkyMaterial.panorama` = texture; `WorldEnvironment.environment.background_mode = SKY`, `ambient_light_source = SKY` for free ambience. Mobile: PNG 2048×1024; HDR only when specular/ambient accuracy matters.
- **Animated sky shader:** turn preset parameters into uniforms (`zenith_color`, `horizon_color`, `ground_color`, `sun_direction`, `fog_density`); gradient from `EYEDIR.y`, sun glow from `pow(max(dot(EYEDIR, sun_direction), 0.0), sun_size)`. Drive `sun_direction` from elev/azim for a day cycle and match `DirectionalLight3D` rotation/color to elevation.
- **SkyDome GLB:** only when the target lacks a sky resource; keep the dome inside camera far, unshaded/unlit, `cast_shadow = OFF`, fog off for the dome.
- Match scene fog color to the preset horizon color so terrain blends in — this decides whether it "connects".
- Cost: a sky panorama is 1 draw, the cheapest option. Bake clouds into the PNG on mobile; animate only sun/fog uniforms.

## License & credit
MIT © 2026 Rama Nararya Anuraga (SAVOSARENTEAM). Generated assets may be used commercially. Credit: "Sky generated with Sky 3D Studio by Rama Nararya Anuraga (SAVOSARENTEAM), MIT." Third-party Studio-page components (Three.js, Tailwind — MIT; Inter/JetBrains Mono — OFL) are CDN-loaded for the UI only and do not enter exported assets; see repo `THIRD_PARTY_NOTICES.md`.
