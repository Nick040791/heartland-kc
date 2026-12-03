# HEARTLAND — Godot 4.0 Port

This directory contains the native **Godot 4.0** build of Heartland KC. The superseded browser build (and the downtown-KC world it was ported from) has been removed.

## Implemented Systems

### Character Rig, Weapons & Viewmodels

**Character GLB (partial):** Local players, NPCs, remote players and bodies use `assets/chars/Nicholas_Beighley.glb` through the shared `CharacterRig`. Its named humanoid bones follow the existing procedural pose and weapon IK; the included walking/running clips are not used. The export carries 15 finger bones per hand (`LeftHandIndex1..3` through `LeftHandThumb1..3`, likewise on the right), so third- and first-person hands now close around equipment: `CharacterRig.GRIP_CURLS`/`GRIP_HANDS` and `WeaponViewmodel.FP_GRIPS` hold per-weapon grip presets, and the curled fingertips pull in toward the wrist rather than staying open. Grip orientation and curl are authored per weapon family (rifle/pistol/launcher/knife) in third person, and per grip peg in first person; the trigger hand leaves the index free. Walking/running gait bends the knees more; foot placement remains approximate. Appearance controls are disabled while this fixed model is in use, including military/armor appearance; armor gameplay bonuses remain. First-person arms use a filtered, posed copy of the character's skinned mesh (arm plus finger bones), while weapons and knife retain their existing viewmodels. `tests/character_model_check.gd`, `tests/viewmodel_grip_check.gd` and `tests/weapon_glb_check.gd` check poses, bounds, grip closure and viewmodel switching; static views were rendered under Xvfb, but a full interactive and performance pass has not been done. The source GLB has about 20.8k triangles and three 4096px textures shared by instances. Later models need compatible bone names, skin layout, rest pose, proportions and orientation or additional retargeting/fit work.

**Weapon GLBs:** `WEAPON_GLB_PATHS` maps weapon ids to GLBs in `assets/weapons/`; `scripts/weapon_model_loader.gd` auto-orients (barrel -Z, up +Y), scales to the slot's muzzle/stock length and caps textures at 256 px. `character_rig.gd` (`GLB_SPECS`) and `weapon_viewmodel.gd` (`GLB_FIT`) swap them in over the procedural meshes, which remain as a fallback. Check with `tests/weapon_glb_check.gd`. Limitations: finish tints and pistol slide/magazine animation don't apply to GLBs; the drone is procedural.

The player has exactly three equippable categories (Primary carbine/M4A1, Sidearm pistol, Special RPG-7 or recon drone). The primary and Special stow on the back, pistol at the hip, and a simple knife stays on the chest rig and draws during melee. NPCs do not use drones. Per-slot finish/attachment/optic settings and standard/light/heavy armor bonuses persist in `user://loadouts.json` and apply on free-roam/multiplayer spawn; finish/attachment flags, optic choice and armor preset replicate to remote rigs; armor selection currently does not change the character model.
- **`scripts/weapons_data.gd`**: Street (`STREET_WEAPONS`, 6 weapons) and Battlefield (`BF_WEAPONS`, 9 weapons) weapon specs, `OPTICS`, `OPTIC_POOL`, `WEAPON_FINISHES`, `WEAPON_ATTACHMENTS`, `MP_RULESETS`, ballistic helpers, and 24-bit RGB `hex(rgb, alpha)` color conversion.
- **`scripts/character_rig.gd`** and **`scripts/character_model.gd`**: Shared 3P pose/hitbox rig and GLB skeleton adapter, 10 supported 3P weapon/equipment slots (`SLOT_PISTOL` through `SLOT_DRONE`; drone mesh built only when carried), visual attachments, muzzle flash and 2-bone weapon IK. Procedural body meshes remain as an error-logged fallback if the model fails to load.
- **`scripts/weapon_viewmodel.gd`**: Dedicated 1P weapon viewmodels (`WeaponViewmodel`) for legacy visual catalogs for 6 street and 9 Battlefield variants (player equips only three categories), complete with arms/sleeves, 3D see-through optics, attachments, muzzle flash, ADS, sway, lean, sprint, and reload animations.
- **`scripts/player.gd`**: First-person and over-shoulder third-person (`V`) controller (`Head/Camera3D/Viewmodel` + 3P `Rig`), stances (stand/`C`/`Ctrl` crouch/`0.34s`-hold or `Z` prone/slide/vault), contextual crouch cover (`0.5`–`1.5m`) with tucked vs peek hit heights & crouch-bandage (`H`), wall-checked lean (`Q`/`E` & shoulder buttons, `0.42` offset), switchable 3P shoulder (middle mouse / gamepad BACK, `switch_shoulder`), stance spread/recoil modifiers, holster/draw (`U` / `1`-`3`), grenade throw (`G`), melee (`X`), flashlight (`L`), optic/zoom cycling, thin-wall bullet penetration & rockets (`scripts/projectiles.gd`), and vehicle entry/exit (`F`). The 3P rig shoulders the weapon and uses procedural foot probes for approximate grounding; the imported model's foot fit on slopes remains unverified.

### Recon drone (partial)
Choose **SPECIAL: DRONE** in Loadout, save if desired, draw slot 3 and fire. The single-use quadcopter has a 90-second battery and approximately 180 m range. Move with WASD/left stick, look with mouse/right stick, ascend with Space/A and descend with C/Ctrl/B. Aim (right mouse/left trigger) tags a visible enemy NPC for 15 seconds; yellow minimap rings and a HUD count show tags. The existing minimap also shows untagged hostiles. F/Y exits; X/melee detonates using the existing 6 m / 150 damage explosion, including friendly fire and the pilot. Battery expiry exits without detonation. The body stays vulnerable. Exit consumes the drone; reselecting it or reinitializing the loadout replenishes it. HUD altitude is world Y. NPCs cannot operate drones. Selecting the RPG special replaces the current Special with the launcher for that session.

ENet sends the chosen special and a 15 Hz visual craft position/yaw; it does not synchronize battery, tagging, collision, explosion effects or damage (including damage to remote players). There is no network authority for drones. The headless drone check covers menu selection, persistence, flight, collision, tagging/expiry, blast and return; the multiplayer check exercises a two-peer replica. Visual/controller flight remains unverified.

### Maps, Landmarks & Props
- **`scripts/props_builder.gd`**: Street furniture (hydrants, benches, dumpsters, KC Streetcar shelters) and drifting clouds.
- **`scripts/arena_world.gd`** (`data/arena_maps.json`): Arena map builder covering all 6 tactical arenas (`north_sea`, `quarry`, `crossroads`, `kharkiv`, `guam`, `yellow_sea`).
- **`scripts/bf_world.gd`**: Missouri Riverfront (`heartland`) Battlefield conquest map builder (6 sectors, river & piers, airfield, helipads, bunkers, attachment caches, full vehicle roster).
- **`scripts/asset_map_world.gd`**: Authored GLB theatres in `assets/maps/` (`chinese_city`, `clutter`, `forest`, `params`, `s_mart_skatepark`, `town_map`). Builds one merged `ConcavePolygonShape3D` per map plus a lowest-floor height grid so NPCs and spawns do not stand on roofs.
- **`scripts/world_manager.gd`**: Map switcher across `heartland`, the 6 Arena maps and the 6 authored GLB maps (`north_sea` is the default/boot map).

#### Authored GLB theatre sizes and collision

Measured from the source GLBs (X × Y × Z, metres after the per-map scale):

| Map | Visual size | Collision faces | Notes |
|---|---:|---:|---|
| `chinese_city` | 500 × 12.3 × 500 | 353,642 | 2.5× scale; city core recentred, 164 × 164 m play rectangle |
| `clutter` | 116.1 × 42.1 × 252 | 426,940 | Long junkyard; 110 × 244 m play rectangle |
| `forest` | 174.5 × 15 × 92.7 | 393,602 | 5× scale; play rectangle fitted to the solid forest floor |
| `params` | 101.6 × 31 × 99.9 | 54,035 | Multi-level showcase; 75% of the play rectangle has floor |
| `s_mart_skatepark` | 437 × 169.3 × 392 | 7,989 | Five decorative backdrop planes skipped for collision; 300 × 250 m play rectangle |
| `town_map` | 235.9 × 21.3 × 233.7 | 267,359 | 204 × 200 m play rectangle |

The GLBs contain no authored colliders. Each map builds its merged trimesh at runtime (about 0.03–0.9 s in headless tests), invisible walls ring the play rectangle, and a slab below the map respawns players/NPCs who fall out. `get_terrain_height()` samples the lowest upward-facing surface, not the topmost hit, so an NPC under a roof stays on the floor. `multiplayer_check` exercises all 13 MP maps; `asset_maps_check` verifies size, face counts, floor coverage, spawn/zone validity, boundary walls, void respawn and menu buttons for the six asset maps.


#### Downtown data and visual budget
- Geographic geometry and the new place records are © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL 1.0; terrain also uses Open-Elevation. The river is OSM multipolygon relation `18039550`, clipped to the existing terrain bounds and split along terrain mesh triangles. Added place records retain their OSM IDs. The southern road import retains source way IDs and filters overlap with the original extract; Washington Square Park uses way `132573664`, the Crown Center Square Fountain uses way `50902100`, and the square label uses relation `15011532`. `tools/import_kc_station_roads.py` and `tools/import_kc_south_buildings.py` document the road/building imports and projection. Existing legacy landmark anchors/models are approximate and have not all been independently verified.
- Five procedural road textures and one rail texture are each **64×64 RGBA8**, mipmapped and shared by class (about 128 KiB total with mipmaps). No reference-map image or new texture asset is shipped. Street/place labels use Godot `Label3D` and its engine-managed font glyph atlas, not per-sign image files; labels are distance-limited and attached to streamed 220 m chunks.
- This is a partial geographic representation: roads/rails/river follow simplified terrain and water levels are not surveyed. OSM `bridge=yes` roads now use elevated decks with static collision and terrain-following approaches; clearance is an approximate `2.4`–`4.8m` by road class with roughly `10:1` ramp length, not surveyed bridge elevation/grade, and untagged overpasses remain terrain-draped. Road stripes, sidewalks and shoulders are visual texture hints; crosswalks are schematic shared-vertex estimates, not a surveyed inventory, and stop bars and highway barriers are missing. Overlapping road fragments can flicker. Washington Square is a park; no matching Washington Lake feature was confirmed in the queried OSM place results, so no lake was invented. The four original small water features remain unnamed. The southern extension now contains `1339` sourced OSM building-way footprints represented as oriented low-poly boxes; exact footprint detail and some parcels remain absent. Legacy landmark models/anchors can be misplaced. Penn Valley Park, the Federal Reserve/Money Museum and Kemper/Hale arenas extend outside the terrain. Labels can overlap or be occluded; signs are approximate, not surveyed curb placements.

### Multiplayer Modes, Networking, NPCs, Vehicles & UI
- **`scripts/modes_manager.gd`**: Free-Roam Downtown KC (`freeroam`) plus all 4 Multiplayer/Skirmish modes (`conquest`, `tdm`, `ctf`, `base_defense`) with TDM High-Value Target (`★ HVT +3`), 3D CTF pickup/carry/drop/capture flags, 5-wave Base Defense Command Core + Resupply Crate + Wave 5 Boss, and destroyable 3D Electronic Warfare (EW) Blackout Jammer beacons.
- **`scripts/multiplayer_manager.gd`**: Native Godot 4 `ENetMultiplayerPeer` networking (`HOST MATCH`, `JOIN MATCH`, `DISCONNECT`, 15 Hz state sync with remote `CharacterRig` 2-bone weapon IK, match config broadcast `_rpc_sync_match`, tracer broadcast `_rpc_weapon_fire`, and reliable remote hit damage `_rpc_player_hit`).
- **`scripts/npc_actor.gd` & `scripts/npc_manager.gd`**: Armed civilian/militia/squad/enemy NPCs using `CharacterRig` with weapon IK, combat/AI states, tactical objective routing, and hitbox damage.
- **`scripts/vehicle.gd` & `scripts/vehicle_manager.gd`**: Drivable vehicles (cars, police cruisers, humvees, tanks, helicopters, jets, boats), enter/exit (`F`), first/third-person toggle (`V`), cockpit geometry and vehicle telemetry. The M1 Abrams, M-ATV (humvee/armored) and F-22 now render the authored meshes in `assets/vehicles/` for both exterior and cockpit-interior views through **`scripts/vehicle_model.gd`** (authored noses point -X, so all three share one yaw; footprint scaling, ground seating, and per-kind cockpit eyes measured by raycasting forward clearance — Abrams is hatch-up `zf 0.55/yf 1.10`, M-ATV driver seat offset left of the A-pillar, F-22 behind the canopy bow); cars, police, helicopters and boats keep the procedural bodies. NPC vehicle use is partial; see below. Footprint lengths are a deliberate stylised scale rather than 1:1 (M-ATV 5.4 m against a real 6.2, Abrams 7.4 against 9.8, F-22 8.6 against 18.9), but each vehicle keeps its real RELATIVE size so the fleet reads correctly next to each other and next to a 1.8 m player: the Viper is 9.6 m long against the M-ATV's 5.4, since an AH-1Z is more than twice an M-ATV's length. `vehicle.gd`'s collision bounds and the procedural cockpit fallback eye both derive from `FOOTPRINT` for this reason - when they were hard-coded, resizing a model left a stale hitbox and a mis-seated camera. The Humvee, Abrams and Viper are assembled from loose parts via `PARTS` in `scripts/vehicle_model.gd`: `m-atv_hull/wheel/turret_cupola/machine_gun.glb`, `m1-abrams_hull/turret/barrell.glb` and `viper_hull/main_rotor/tail_rotor.glb`. Wheels spin from ground speed and the front pair steers; the cupola and tank turret traverse with the existing turret code (and carry the machine gun / barrel) — the Humvee cupola is seated on the hull's own ring (measured centre x -0.006, y 0.198, z -0.029, radius 0.132) and the machine gun is authored barrel-along-+X, so it is yawed onto the vehicle's forward axis before its span is measured, and its scale is divided by the cupola's so it does not inherit the hull scale twice; helicopter rotors spin on the existing rotor cadence. The Viper's main rotor is **procedural** (`_build_main_rotor()`) rather than the supplied `viper_main_rotor.glb`: that GLB's tall gearbox stack reads as a black column once scaled to the hull, so the assembly is built to the hull's own dimensions — a short mast on the roof, a small hub, and four low-poly near-black tapered blades at the real AH-1Z rotor/fuselage ratio (0.82). Each rotor's span and spin axis are measured from its mesh rather than assumed, and each pivot sits on the hub so the blades turn on it instead of orbiting off it; the tail rotor sizes against the fin it mounts on. `tests/vehicle_rotor_check.gd` guards this. The Abrams tracks are **procedural** — the supplied `track_loop.glb` is proportioned as a short track unit (4.3 m long, 2.05 m tall against a 7.4 x 2.4 m hull), so `_build_tracks()` generates a closed link band per side and `_scroll_tracks()` walks the MultiMesh links around the loop by ground speed. The links are laid out at build time (`_layout_track_links()`) and again per frame while rolling; scrolling advances by the loop's real link spacing (`pitch = perimeter / link_count`), not by the link's own length, so the tread stays locked to ground speed. Tread faces use a small procedurally generated texture on the links' own BoxMesh UVs — world-space triplanar renders black on a MultiMesh under gl_compatibility, so it is not used. Part vehicles size their turret and tracks against the hull's LONG horizontal axis; the Abrams hull is authored long in X, and reading Z sized both against the hull's width.
### Editing vehicle 1P (cockpit) views

Cockpit views are authored data, not hand-placed nodes — you tune numbers, not a
scene. Everything lives in **`scripts/vehicle_model.gd`**:

`SEAT` maps a vehicle kind to the driver's eye inside that vehicle's
`*_interior.glb`:

| key | meaning |
|---|---|
| `zf` | position along the interior's AABB Z, **0 = dashboard end**, 1 = rear. The cockpit mesh is yawed 180°, so +Z is the vehicle's *front*. |
| `yf` | height as a fraction of the interior AABB, 0 = floor, 1 = roof. Values > 1 put the eye above the hull (used by the Abrams hatch). |
| `xf` | sideways offset as a fraction of the AABB width. Negative = driver's side (used by the M-ATV to clear the dash A-pillar). |
| `scale` | how large the interior reads at the camera. Bigger = smaller cockpit. |

To change a view:

1. Edit the `SEAT` entry for that kind (`tank`, `armored`, `humvee`, `plane`).
2. Enter the vehicle in-game, press `V` for the cockpit camera, and look around.
3. Raycast check — the seat should be **inside** the hull with a **clear forward
   cone**. `_aabb_of()`/`build_interior()` in the same file is the code path; the
   values currently committed were measured by casting a 5×5 raft of forward
   rays from a grid of candidates and taking the position with the most
   clearance that was still inside the hull.

Camera lens lives in `scripts/vehicle.gd` → `_build_cockpit_cam()`:
`_cam_cockpit.fov` (70 tank / 78 plane / 76 the rest). Raise it if the canopy
frame crowds the view.

Meshes are picked by `EXTERIOR` / `INTERIOR` maps in the same file; drop a new
`.glb` in `assets/vehicles/<name>/` and point the map at it. Authored models are
expected **nose toward -X** (that is why every entry shares the same yaw) — a
model authored differently needs its own entry in `MODEL_YAW`, and
`FOOTPRINT` sets how big it is scaled.

- **`scripts/cinematic_camera.gd`**: Letterboxed cinematic camera sequences.
- **`scripts/day_night_weather.gd`**: Dynamic time-of-day lighting, weather/rain particle effects, and NVG / thermal vision toggles.
- **`scripts/audio_manager.gd`** (`assets/audio/sfx/`): 25 WAV/MP3 SFX assets with a 16-player 3D audio pool.
- **`scripts/projectiles.gd`** explosion FX: layered low-poly blast (original `spawnExplosion` design from the removed browser build) — three faceted fireball shells (yellow→orange→red unshaded, tumbling), six rising dark smoke plumes, a ground shockwave ring, a billboarded starburst flash quad (procedural 64×64 texture shared with the muzzle flash), 36 ember/debris cube particles with gravity and ground bounce, a brief `OmniLight3D` flash, and distance-scaled camera shake on the player (`player.add_blast_shake`). Vehicle destruction also plays the `crash` SFX.
- **`scripts/hud.gd`, `scripts/menu_ui.gd`, `scripts/game.gd`**: Full HUD (minimap with EW jamming, compass, edge arcs and vignette for incoming damage, scope overlay, hitmarkers, stance pills, Hardcore HUD stripping, objectives/banners, mode-specific BF scoreboard), 4-tab Main/Pause Menu (`Deploy` freeroam/editor, `Multiplayer`, `Loadout` with full character + 5-slot Gunsmith, `Settings` with FOV/sens/profile persistence), and CLI quick-launch flags (`scenes/main.tscn`).

### Vehicle interiors, damage and NPC seats (partial)
- Both vehicle views show a type-specific HUD: ground speed, estimated gear/RPM and health; tank turret bearing, unlimited ammunition and fixed sight zoom; or aircraft world-Y altitude, total speed, pitch, heading and control input. The helicopter model has no throttle simulation, so its signed collective input is labeled **LIFT**; jet **THR** is throttle. The tank first-person view has a gunner reticle. Car-style interiors have an animated steering wheel and dash; aircraft have a simple frame and instruments. `V` switches views.
- On exit, the player is moved clear of the vehicle before collision is restored on the next physics frame, avoiding vehicle displacement from a stale overlapping collider. Wider vehicles use a larger side offset. Exit locations are not yet checked for nearby walls or other obstructions; airborne exits can result in a fall. `tests/vehicle_exit_check.gd` checks tank, humvee and plane exits and immediate re-entry on level ground.
- The previous cockpit camera was embedded in solid exterior geometry; its own exterior is now hidden only from that cockpit camera. Helicopter rotor blades no longer cast shadows, removing a plausible rapid shadow source; their exterior geometry remains visible. A synthetic stationary cockpit with rotating blades was checked under Godot 4.0 Forward+ on Xvfb, but real flight, different weather and the original reported strobe have not been independently reproduced/verified.
- Direct bullets report their launch position for damage direction; blasts report the explosion position. The local player sees a fading edge arc and red vignette, including while driving if the vehicle is hit. Explosions now damage each entity once even if it belongs to multiple damageable groups; an occupied vehicle shields occupants from separate blast damage until ejected. ENet bullet hits carry a source position, but vehicle state, occupancy, vehicle damage and blast authority are not network-synchronized.
- NPC/player bodies persist until manager/mode cleanup; bodies are static poses, not ragdolls. Vehicle wrecks persist until cleanup or FIFO eviction at the 12-wreck cap. KC buildings have capped, local section damage and vehicle impacts; wrecks use type-specific primitive silhouettes. See the destruction budget and limitations below.
- Offline, nearby same-team NPCs may board a driven vehicle as invisible passengers (two in cars/boats, three in humvees/armored vehicles/helicopters, none in tank/jet). A military NPC with a distant assigned objective may drive an unoccupied ground vehicle if the player is not nearby; it steers directly toward the objective and exits on arrival or after being stuck. Occupants disembark on driver exit/destruction; aircraft passengers can fall if exited airborne. There is no road pathfinding, obstacle avoidance, passenger firing, visible seated rig, manual seat choice or individual passenger exit. AI boarding is disabled in ENet matches; player vehicle use remains local-only, not authoritative or replicated.

### Startup menu and custom KC maps (partial)
- The startup menu offers Deploy, Multiplayer, Map Editor, Settings and Quit; buttons are keyboard/mouse navigable and use Godot focus/gamepad UI navigation. Multiplayer and Settings open the existing in-game tabs; launch tabs have Back. Multiplayer links to the editor, offers built-in maps and a typed custom-map name, and allows a 2–17 player host limit including the host (1–16 ENet clients). Direct loading `scenes/main.tscn` boots free-roam on `north_sea`. CLI multiplayer flags bypass the startup menu.
- The editor uses the downtown KC terrain. Hold right mouse and use WASD, Space/C to fly; move the mouse to look. Select a type and **Place at aim** (the center +), click a collider or use **Select next** (also for markers). I/J/K/L move, Page Up/Down change height, Q/E rotate, +/- uniformly scale, Delete removes; Ctrl-Z/Y undo/redo. Grid toggle controls 1 m placement/movement; **Terrain snap** resets height. Movement in X/Z also resets height to terrain. The selected object has a label.
- Name a map using letters, numbers, `_` or `-`; Save/Load uses `user://maps/<name>.json`. Play saves and starts downtown free-roam with those objects; the first spawn marker sets the player start. Without a spawn marker, the normal free-roam spawn is used. Reload an existing map in the editor and press Play to select it again. There is no in-game return-to-editor shortcut; quit and reopen the editor to continue editing.
- Walls, crates, sandbags, boxes/buildings and existing hydrant/bench/dumpster props have layer-1 static collision; cover depends on actual object height and existing player cover rules. Spawn and sector markers are non-colliding; sector markers are visual only and **do not create Conquest objectives**. Placement is terrain-height snapped, not rooftop/bridge snapped. Objects are not streamed individually; large maps can be expensive.
- **Multiplayer custom maps (partial):** the host sends its loaded snapshot on join or map change as reliable 8 KiB chunks (1 MiB maximum, 30-second timeout). The client verifies size, SHA-256, UTF-8 and editor schema, caches the JSON in `user://maps_cache/<sha256>.json`, then starts from the received data rather than a local same-name file. Failed transfers disconnect. Two-peer loopback transfer and client map population are headlessly checked; WAN play and visual collision agreement have not been interactively verified. Marker objectives and runtime destruction remain unsynchronized; cache eviction is not implemented.
- Headless `menu_editor_check` verifies menu construction/focus, editing/undo, JSON round-trip, a layer-1 physics ray, custom free-roam loading/spawn, and the multiplayer tab route. Keyboard navigation into the editor was exercised under Xvfb; controller navigation, visual editing/cover, interactive multiplayer custom maps, and broader interactive play remain unverified. The requested Godot 4.0 headless checks passed without script or parse errors, but the dummy renderer emits `mesh_get_surface_count` shutdown errors; `play_check` also reports resources still in use on exit.

### Light cover, carried weapons and destruction (partial/implemented subset)
- Bullets use `surface_type` metadata on a `StaticBody3D`: `wood`, `sheet_metal`, `drywall`, `glass`, `foliage`, `sandbags`, `concrete`, `brick` or `steel`. Penetration of one light layer uses weapon power, FMJ and measured thickness (at most 0.48 m); exit speed and damage decrease. Unknown tagged types stop bullets; untagged bodies retain legacy thin-wall behavior. Editor objects and KC building bodies are tagged; other map props are not comprehensively classified. Impact color varies, with glass-specific audio and a shared sound otherwise. NPC bullets use the same path, but AI LOS is still blocked by light cover; a reverse probe blocked by another collider fails closed. Remote hit damage includes the falloff; world/destruction synchronization is not implemented.
- Player 3P rigs display the pistol at the hip and primary plus RPG or drone across the back; the drone stays stowed until launched and disappears after use; a knife stays on the chest rig and is procedurally drawn during melee. Military/militia rigs show a chest utility pouch; grenade visibility follows the player grenade count and a simple grenade prop is configured for military/militia NPCs. Switching carry/held models blends over `0.22s`; the held 3P weapon leaves its holster. Player inventory is limited to the three categories; NPCs retain their existing rig-slot loadouts. Player and active armed NPC knife melee share 55-damage proximity/team logic (hold/insertion NPCs do not attack); NPCs additionally check line of sight and range at the strike, draw the chest knife and re-sheath it. NPC behavior remains local/non-authoritative in ENet. Weapon finish, attachment flags, optic choice (generic 3P scope) and armor presets replicate; armor values do not, and armor variants are not visible on the fixed model. Visual fit has not received a full interactive pass.
- KC building destruction is partial: explosions, heavy rounds and vehicle impacts damage a bounded 2 x 3 x 2 grid with at most eight removed sections; collision updates are deferred. At most 32 damaged buildings per world, 512 section/roof instances, 384 section colliders, 32 visual rubble piles and 48 short-lived visual city fragments. Chunks are culled, not unloaded; damage persists until world cleanup. No save/network sync, other maps or landmarks.
- Building ramming uses thresholded normal speed and type-based mass scaling, damages the vehicle and can destroy aircraft. Tank/car/heli/jet wrecks use three shared-material primitives, an approximate original collider, three fragments from a separate 48-piece pool, and 12s fire/smoke. The vehicle manager evicts its oldest wreck above 12; projectile FX are capped at 192 live nodes including at most four explosion lights and 48 rocket-trail puffs. Trail puffs and then smoke are skipped under pressure; explosion visuals and trails beyond 180 m from the active camera (or player fallback) are skipped without changing damage, audio or shake. Vehicle state is local-only. Geometry adds no textures. See `docs/destruction_and_holsters.md` for precise budgets and limits.

## Running the Game & Multiplayer

### Interactive Menu (`Tab` / `Esc`)
```bash
~/Downloads/Godot_v4.0-stable_linux.x86_64 --path godot
```
Press `Tab` or `Esc` in-game to choose any of the **4 Multiplayer Modes** (`CONQUEST`, `TDM`, `CTF`, `BASE_DEFENSE`), **13 Maps** (`heartland`, `north_sea`, `quarry`, `crossroads`, `kharkiv`, `guam`, `yellow_sea`, `chinese_city`, `clutter`, `forest`, `params`, `s_mart_skatepark`, `town_map`), **Ruleset** (`Core 100 HP` / `Hardcore 30 HP`), **Team** (`BLUEFOR` / `OPFOR`), and **Host / Join Match** over LAN or Direct IP (default port `7777`).

### Direct CLI Quick-Launch (For Hosting / Joining / Testing Modes & Maps)
Launch straight into a Multiplayer mode & map (host + second local client):
```bash
# Terminal 1 — Host CTF on Quarry (Core ruleset, port 7777):
~/Downloads/Godot_v4.0-stable_linux.x86_64 --path godot -- --mp-mode=ctf --mp-map=quarry --mp-ruleset=core --team=blue --host --port=7777 --callsign=HOST

# Terminal 2 — Join localhost as OPFOR:
~/Downloads/Godot_v4.0-stable_linux.x86_64 --path godot -- --join=127.0.0.1 --port=7777 --team=red --callsign=P2
```

Supported CLI flags after `--`:
- `--mp-mode=<conquest|tdm|ctf|base_defense>`
- `--mp-map=<heartland|north_sea|quarry|crossroads|kharkiv|guam|yellow_sea|chinese_city|clutter|forest|params|s_mart_skatepark|town_map>`
- `--mp-ruleset=<core|hardcore>`
- `--team=<blue|red>`
- `--host` or `--join=<ip>`
- `--port=<port>` (default `7777`)
- `--callsign=<name>`

## Headless Verification Suite

These checks can overwrite or delete profile and loadout data. Run them with a separate `XDG_DATA_HOME`, not the game's normal user data directory:

```bash
mkdir -p "$HOME/.cache/heartland-kc-test-data"
for t in character_model_check fx_budget_check rocket_trail_check drone_check npc_melee_check weapon_slot_loadout_check destruction_check holster_visibility_check light_cover_check holster_check rig_check spawn_check smoke play_check full_port_check multiplayer_check asset_maps_check tactical_infantry_check menu_and_launch_check menu_editor_check editor_destructibles_check mp_destruction_check vehicle_hud_check explosion_fx_check shoulder_feedback_check; do
  XDG_DATA_HOME="$HOME/.cache/heartland-kc-test-data" timeout 30 ~/Downloads/Godot_v4.0-stable_linux.x86_64 --headless --path godot --script "res://tests/${t}.gd"
done
```

| Test Script | Coverage |
|---|---|
| `tests/character_model_check.gd` | Imported model, skeletal poses, hand alignment, finger curl, leg hitboxes and rebuild |
| `tests/viewmodel_grip_check.gd` | First-person finger bones, per-weapon curl and fingertip contact on the grip/handguard |
| `tests/drone_check.gd` | Menu, persistence, drone flight/collision, body damage, tag/expiry, blast, battery and return |
| `tests/light_cover_check.gd` | Material, thickness, weapon resistance, exit speed and damage falloff using physics rays |
| `tests/fx_budget_check.gd` | Same-frame 40-blast/20-wreck/eight-rocket budgets, priority and FIFO eviction, distant damage and cleanup |
| `tests/destruction_check.gd` | KC local sections/roof and deferred collision, heavy rounds, streaming, 30-explosion budget stress, actual jet/heli/tank/car impacts, debris caps and wreck effects |
| `tests/holster_visibility_check.gd` | Chest RPG/grenade/utility visibility, held-weapon hide/show and switch transition state for player/NPC rigs |
| `tests/holster_check.gd` | Hip/back visibility, held-model switching and NPC carried-slot behavior |
| `tests/vehicle_track_check.gd` | Abrams turret scaled to the hull length, track loops wrapping the wheels, links laid out and scrolling at the loop's real link pitch (needs a renderer: `set_instance_transform` is a no-op headless) |
| `tests/vehicle_turret_check.gd` | Humvee cupola seated on the hull ring, machine gun aimed forward at the right size on its mount, level under traverse |
| `tests/vehicle_rotor_check.gd` | Viper main/tail rotor placement on their mounts, spin planes, no wobble about the hub, and the heli's size against the rest of the fleet |
| `tests/vehicle_hud_check.gd` | HUD types, cockpit culling, rotor shadow flag, damage direction/deduplication, persistent bodies/wrecks, seats and simple AI driving |
| `tests/explosion_fx_check.gd` | Layered explosion FX composition (fireball/smoke/shockwave/flash/particles/light counts), shadow-free FX nodes, player blast shake, FX expiry and `clear_all()` |
| `tests/shoulder_feedback_check.gd` | 3P shoulder toggle (MMB/BACK), camera pivot side, lean override, rig head-cheek/weapon shoulder mirror, and boot foot-grounding lift |

For explosion FX frames under a display or Xvfb, run `godot --rendering-method gl_compatibility --path godot --script res://tests/explosion_screenshot.gd`; six PNGs are written to `/tmp/kc_explosion_*.png` from a TDM Heartland match.
| `tests/menu_editor_check.gd` | Startup menu, editing/undo, saved map/collision physics, custom play and multiplayer-tab routing |
| `tests/rig_check.gd` | 3P rig weapon/equipment slots, fixed 24-bit skin color, 2-bone arm IK error (`0.0`), 1P street (6) + BF (9) viewmodels |
| `tests/terrain_check.gd` | All 3030 downtown + southern OSM buildings seated cleanly on terrain (`worst_err=0.0`); verifies count metadata |
| `tests/spawn_check.gd` | Player spawn terrain alignment and floor contact (`on_floor=true`) |
| `tests/smoke.gd` | Main scene boot on the default arena map, world/mode/player up |
| `tests/play_check.gd` | Runtime floor grounding, weapon draw & firing ammo consumption (`12 -> 11`) |
| `tests/audit.gd` | World mesh/collider counts (`379` meshes / `241` static bodies in the current build; includes the 48-node city debris pool), NPCs, vehicles, viewmodels |
| `tests/full_port_check.gd` | End-to-end 1P/3P three-category switching (legacy visual catalogs 6 street + 9 BF), all 7 BF/Arena maps, armed NPC damage & IK, 7/7 vehicles, Freeroam & Conquest |
| `tests/map_check.gd` | Road surfaces/texture budget, 1339+ southern OSM buildings, bridge deck collision/raycast, station roads, Washington Square, fountain, crosswalk mesh, river, anchors and streamed labels |
| `tests/npc_melee_check.gd` | NPC knife draw, shared damage and re-sheath |
| `tests/multiplayer_check.gd` | Chunked custom-map transfer on join and map change, cache, compact loadout replication, plus all 13 MP maps (`heartland` + 6 arenas + 6 authored GLB theatres), all 4 MP modes (Conquest, TDM + HVT, CTF flags, Base Defense + Resupply), EW Blackout jammer, and live 2-peer `127.0.0.1` ENet networking |
| `tests/asset_maps_check.gd` | Six authored GLB theatres: visual size, merged-trimesh face counts, floor raycast coverage, lowest-floor spawn/zone heights, capsule spawn clearance, boundary walls and menu buttons |
| `tests/tactical_infantry_check.gd` | Contextual crouch cover & tucked hit heights (`0.95/0.65`), crouch-bandage (`+35 HP`), lean `0.42` & wall collision block (`0.000`), stances (`0.55/0.35` prone & `SLIDING`), thin-wall penetration, Hardcore HUD stripping, compass, directional damage, and ENet lean/cover/slide sync |
| `tests/weapon_slot_loadout_check.gd` | Three equippable categories, primary/sidearm/special mapping, back/hip/chest holsters, knife visuals and loadout persistence round trip |
| `tests/menu_and_launch_check.gd` | 4-tab Main Menu (`Deploy`, `Multiplayer`, `Loadout`, `Settings`), Free-Roam + all 4 MP mode UI launches, 5-slot Gunsmith & profile save/reload, AI doctrines & suppression, Vehicle `1000/500/250` HP/directional armor/tracks/repair, and ENet health/camera/vehicle sync |

For graphical inspection with a display or Xvfb, run `godot --rendering-method gl_compatibility --path godot --script res://tests/map_screenshot.gd`; eight PNGs are written to `/tmp/kc_map_*.png`, including the West Pennway bridge approaches.
