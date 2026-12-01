# HEARTLAND 26 — Godot 4 port

Port of the browser build (`heartland-kc/js/*.js`) to **Godot 4.0**. The goal is
parity of data and behaviour, not a redesign: the same real Kansas City map,
the same campaign acts, the same weapon handling.

Open `godot/project.godot` in Godot 4.0+ and press Play.

## What is ported

| Browser source | Godot target | Status |
|---|---|---|
| `js/world.js` (`KC.buildCity`) | `scripts/kc_world.gd` | **Done** — real footprints, terrain, roads, parks, collision, streaming |
| `js/kc-downtown-data.js` | `data/kc_downtown.json` | **Done** — 1,691 buildings, 2,495 roads, 180 parks, 17 landmarks |
| `js/game.js` (player, weapons) | `scripts/player.gd` | **Partial** — movement, sprint/crouch/prone, 6-weapon arsenal, reload, hitscan, holstering |
| `js/campaign.js` | `scripts/campaign.gd` | **Partial** — the four Act I scenes, objectives, subtitles, checkpoint rewind |
| `js/audio.js` | `scripts/audio_manager.gd` | **Partial** — streamed samples + 3D positional playback; procedural synthesis not ported |
| `index.html` HUD | `scripts/hud.gd` | **Partial** — objective, subtitle, health, ammo |
| `js/multiplayer.js` (rig) | not yet ported | **Pending** |
| `js/landmarks.js`, `js/props.js` | not yet ported | **Pending** — anchors exist as `Marker3D`s |

## Layout

```
godot/
  project.godot          input map mirrors the web bindings (WASD, U to holster, ...)
  scenes/main.tscn       Main > KCWorld, Player, Campaign, HUD, AudioManager
  scripts/
    game.gd              bootstrap: build world, place player, start Act I
    kc_world.gd          real Downtown KC map builder
    player.gd            CharacterBody3D controller + weapons
    campaign.gd          Act I scenes and checkpoints
    hud.gd               CanvasLayer HUD
    audio_manager.gd     streamed weapon audio
  data/kc_downtown.json  generated map dataset
  assets/audio/          CC0 / CC-BY weapon samples (see LICENSES.md)
  tests/                 headless checks (see below)
```

## Coordinate system

Identical to the web build so data and level design transfer unchanged:

- **+X = east, +Z = south**, 1 unit = 1 metre.
- Origin is the midpoint of the landmark bounding box (39.0939 N, 94.5825 W).
- Elevation is real: 80 m of relief from the river valley to the bluffs.
- The generated grid stores rows south→north; `kc_world.gd` reverses once at
  load so the mesh and the height sampler share one convention.

`get_terrain_height(x, z)` is the single source of truth for ground height and
is verified against the dataset — all 1,691 buildings sample their own recorded
ground base with zero error.

## Verification

Run the headless checks (no display needed):

```bash
GODOT=~/Downloads/Godot_v4.0-stable_linux.x86_64

# Project loads, map builds, campaign starts
$GODOT --headless --path godot --script res://tests/smoke.gd

# Terrain sampler matches every building's ground base
$GODOT --headless --path godot --script res://tests/terrain_check.gd

# Player settles on the terrain instead of falling through
$GODOT --headless --path godot --script res://tests/spawn_check.gd
```

Render a frame to `/tmp/godot_city.png` (needs a display; use `xvfb-run` on a
headless box):

```bash
xvfb-run -a $GODOT --path godot --script res://tests/screenshot.gd
```

Current results:

```
CHECK buildings=1691  landmarks=17  campaign_active=true  player_armed=false
TERRAIN matched=1691/1691 worst_err=0.0
SPAWN pos=(-227.8, 21.14, 974.6)  terrain=21.54  on_floor=true
```

## Deliberate differences from the web build

- **Rendering**: Godot's Forward+ pipeline replaces the custom WebGL PS1 shader
  (Bayer dither, 15-bit quantisation, scanlines). The palette and low-poly
  silhouettes are preserved; add a post-process shader to restore the CRT look.
- **Buildings** are one `MultiMesh` per facade tint rather than per-chunk merged
  geometry — the same draw-call economy using an engine feature the browser
  lacks. `update_streaming()` still hides whole chunks by distance.
- **Collision** uses a `HeightMapShape3D` sampled from the same grid the
  renderer uses, plus one `StaticBody3D` box per building.
- **Audio** streams the existing CC0/CC-BY samples instead of synthesising
  gunshots in a WebAudio graph.

## Next steps

1. Port `multiplayer.js` — the articulated character rig, pose engine and
   weapon-finish system. The rig is the largest remaining piece.
2. Port `landmarks.js` / `props.js` so the 17 anchored icons get their models.
3. Bring over the campaign cinematics (keyframed camera + letterbox) and the
   helicopter rappel insertion.
4. Re-add the PS1 post-process shader as a `CompositorEffect` or a
   `CanvasLayer` shader pass.
