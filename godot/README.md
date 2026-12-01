# HEARTLAND — Godot 4.0 Port

This directory contains the native **Godot 4.0** port of Heartland KC, ported from the browser implementation in [`../js/`](../js/).

## Implemented Systems

### Character Rig, Weapons & Viewmodels

The player has exactly three equippable categories (Primary carbine/M4A1, Sidearm pistol, Special RPG-7). The primary and RPG stow on the back, pistol at the hip, and a simple knife stays on the chest rig and draws during melee. A drone special remains planned. Per-slot finish/attachment/optic settings plus standard/light/heavy cosmetic armor and a simple armor-value bonus persist in `user://loadouts.json` and apply on free-roam/multiplayer spawn; these loadouts are local, not network replicated.
- **`scripts/weapons_data.gd`**: Street (`STREET_WEAPONS`, 6 weapons) and Battlefield (`BF_WEAPONS`, 9 weapons) weapon specs, `OPTICS`, `OPTIC_POOL`, `WEAPON_FINISHES`, `WEAPON_ATTACHMENTS`, `MP_RULESETS`, ballistic helpers, and 24-bit RGB `hex(rgb, alpha)` color conversion.
- **`scripts/character_rig.gd`**: Articulated 3P humanoid rig (`CharacterRig`) with fixed 24-bit hex colors, civilian & military outfits/hair/accessories, hitbox `Area3D`s (layer 8), all 9 3P weapon meshes (`SLOT_PISTOL` through `SLOT_AK`) with visual attachments and muzzle flash, plus 2-bone analytical arm IK (`_solve_arms_to_weapon()` / `_grip_arm()`) so both hands grip `weapon_anchor`.
- **`scripts/weapon_viewmodel.gd`**: Dedicated 1P weapon viewmodels (`WeaponViewmodel`) for legacy visual catalogs for 6 street and 9 Battlefield variants (player equips only three categories), complete with arms/sleeves, 3D see-through optics, attachments, muzzle flash, ADS, sway, lean, sprint, and reload animations.
- **`scripts/player.gd`**: First-person and over-shoulder third-person (`V`) controller (`Head/Camera3D/Viewmodel` + 3P `Rig`), stances (stand/`C`/`Ctrl` crouch/`0.34s`-hold or `Z` prone/slide/vault), contextual crouch cover (`0.5`–`1.5m`) with tucked vs peek hit heights & crouch-bandage (`H`), wall-checked lean (`Q`/`E` & shoulder buttons, `0.42` offset), stance spread/recoil modifiers, holster/draw (`U` / `1`-`3`), grenade throw (`G`), melee (`X`), flashlight (`L`), optic/zoom cycling, thin-wall bullet penetration & rockets (`scripts/projectiles.gd`), and vehicle entry/exit (`F`).

### Maps, Landmarks & Props
- **`scripts/kc_world.gd`** (`data/kc_downtown.json`): Kansas City downtown world (`3030` chunked buildings seated on terrain with single-`StaticBody3D` chunk colliders; this includes `1339` added southern OSM building ways, `2495` original roads plus `362` sourced Union Station/Crown Center road fragments, terrain-draped parks, trees, `CHUNK_SIZE = 220.0`, spawn/pedestrian/traffic/vehicle spots, neighbourhood builder, plus `build_mp_zones()` / `clear_mp_zones()` for the `gtb` Urban Grid MP map with 5 sectors). Roads use five batched kind surfaces with repeating markings/sidewalk and shoulder hints; OSM rail strips and water polygons include a clipped Missouri Riverbank. Major shared-vertex intersections and selected OSM place records receive larger, high-contrast chunk-streamed labels and instanced signposts; schematic zebra markings are batched at qualifying shared street vertices.
- **`scripts/landmarks_builder.gd`**: KC skyline and neighborhood landmarks seated on terrain (Power & Light, Kauffman Center, Union Station, Liberty Memorial + flame, T-Mobile Center, River Market, 18th & Vine + smoke, Crossroads Arts, Crown Center, Bartle Hall, West Bottoms, East Crossroads DC-3 airplane, etc.).
- **`scripts/props_builder.gd`**: Street furniture (hydrants, benches, dumpsters, KC Streetcar shelters) and drifting clouds.
- **`scripts/arena_world.gd`** (`data/arena_maps.json`): Arena map builder covering all 6 tactical arenas (`north_sea`, `quarry`, `crossroads`, `kharkiv`, `guam`, `yellow_sea`).
- **`scripts/bf_world.gd`**: Missouri Riverfront (`heartland`) Battlefield conquest map builder (6 sectors, river & piers, airfield, helipads, bunkers, attachment caches, full vehicle roster).
- **`scripts/world_manager.gd`**: Map and environment switcher across `kc_downtown`, `gtb`, `heartland`, and all 6 Arena maps.


#### Downtown data and visual budget
- Geographic geometry and the new place records are © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL 1.0; terrain also uses Open-Elevation. The river is OSM multipolygon relation `18039550`, clipped to the existing terrain bounds and split along terrain mesh triangles. Added place records retain their OSM IDs. The southern road import retains source way IDs and filters overlap with the original extract; Washington Square Park uses way `132573664`, the Crown Center Square Fountain uses way `50902100`, and the square label uses relation `15011532`. `tools/import_kc_station_roads.py` and `tools/import_kc_south_buildings.py` document the road/building imports and projection. Existing legacy landmark anchors/models are approximate and have not all been independently verified.
- Five procedural road textures and one rail texture are each **64×64 RGBA8**, mipmapped and shared by class (about 128 KiB total with mipmaps). No reference-map image or new texture asset is shipped. Street/place labels use Godot `Label3D` and its engine-managed font glyph atlas, not per-sign image files; labels are distance-limited and attached to streamed 220 m chunks.
- This is a partial geographic representation: roads/rails/river follow simplified terrain and water levels are not surveyed. OSM `bridge=yes` roads now use elevated decks with static collision and terrain-following approaches; clearance is an approximate `2.4`–`4.8m` by road class with roughly `10:1` ramp length, not surveyed bridge elevation/grade, and untagged overpasses remain terrain-draped. Road stripes, sidewalks and shoulders are visual texture hints; crosswalks are schematic shared-vertex estimates, not a surveyed inventory, and stop bars and highway barriers are missing. Overlapping road fragments can flicker. Washington Square is a park; no matching Washington Lake feature was confirmed in the queried OSM place results, so no lake was invented. The four original small water features remain unnamed. The southern extension now contains `1339` sourced OSM building-way footprints represented as oriented low-poly boxes; exact footprint detail and some parcels remain absent. Legacy landmark models/anchors can be misplaced. Penn Valley Park, the Federal Reserve/Money Museum and Kemper/Hale arenas extend outside the terrain. Labels can overlap or be occluded; signs are approximate, not surveyed curb placements.

### Multiplayer Modes, Networking, NPCs, Vehicles & UI
- **`scripts/modes_manager.gd`**: Free-Roam Downtown KC (`freeroam`) plus all 4 Multiplayer/Skirmish modes (`conquest`, `tdm`, `ctf`, `base_defense`) with TDM High-Value Target (`★ HVT +3`), 3D CTF pickup/carry/drop/capture flags, 5-wave Base Defense Command Core + Resupply Crate + Wave 5 Boss, and destroyable 3D Electronic Warfare (EW) Blackout Jammer beacons.
- **`scripts/multiplayer_manager.gd`**: Native Godot 4 `ENetMultiplayerPeer` networking (`HOST MATCH`, `JOIN MATCH`, `DISCONNECT`, 15 Hz state sync with remote `CharacterRig` 2-bone weapon IK, match config broadcast `_rpc_sync_match`, tracer broadcast `_rpc_weapon_fire`, and reliable remote hit damage `_rpc_player_hit`).
- **`scripts/npc_actor.gd` & `scripts/npc_manager.gd`**: Armed civilian/militia/squad/enemy NPCs using `CharacterRig` with weapon IK, combat/AI states, tactical objective routing, and hitbox damage.
- **`scripts/vehicle.gd` & `scripts/vehicle_manager.gd`**: Drivable vehicles (cars, police cruisers, humvees, tanks, helicopters, jets, boats), enter/exit (`F`), first/third-person toggle (`V`), cockpit geometry and vehicle telemetry. NPC vehicle use is partial; see below.
- **`scripts/campaign.gd` & `scripts/cinematic_camera.gd`**: Act I campaign progression, mission objectives, rewind support, and letterboxed cinematic camera sequences.
- **`scripts/day_night_weather.gd`**: Dynamic time-of-day lighting, weather/rain particle effects, and NVG / thermal vision toggles.
- **`scripts/audio_manager.gd`** (`assets/audio/sfx/`): 25 WAV/MP3 SFX assets with a 16-player 3D audio pool.
- **`scripts/projectiles.gd`** explosion FX: layered low-poly blast ported from `js/game.js` `spawnExplosion` — three faceted fireball shells (yellow→orange→red unshaded, tumbling), six rising dark smoke plumes, a ground shockwave ring, a billboarded starburst flash quad (procedural 64×64 texture shared with the muzzle flash), 36 ember/debris cube particles with gravity and ground bounce, a brief `OmniLight3D` flash, and distance-scaled camera shake on the player (`player.add_blast_shake`). Vehicle destruction also plays the `crash` SFX.
- **`scripts/hud.gd`, `scripts/menu_ui.gd`, `scripts/game.gd`**: Full HUD (minimap with EW jamming, compass, edge arcs and vignette for incoming damage, scope overlay, hitmarkers, stance pills, Hardcore HUD stripping, objectives/banners, mode-specific BF scoreboard), 4-tab Main/Pause Menu (`Campaign`, `Multiplayer`, `Loadout` with full character + 5-slot Gunsmith, `Settings` with FOV/sens/profile persistence), and CLI quick-launch flags (`scenes/main.tscn`).

### Vehicle interiors, damage and NPC seats (partial)
- Both vehicle views show a type-specific HUD: ground speed, estimated gear/RPM and health; tank turret bearing, unlimited ammunition and fixed sight zoom; or aircraft world-Y altitude, total speed, pitch, heading and control input. The helicopter model has no throttle simulation, so its signed collective input is labeled **LIFT**; jet **THR** is throttle. The tank first-person view has a gunner reticle. Car-style interiors have an animated steering wheel and dash; aircraft have a simple frame and instruments. `V` switches views.
- The previous cockpit camera was embedded in solid exterior geometry; its own exterior is now hidden only from that cockpit camera. Helicopter rotor blades no longer cast shadows, removing a plausible rapid shadow source; their exterior geometry remains visible. A synthetic stationary cockpit with rotating blades was checked under Godot 4.0 Forward+ on Xvfb, but real flight, different weather and the original reported strobe have not been independently reproduced/verified.
- Direct bullets report their launch position for damage direction; blasts report the explosion position. The local player sees a fading edge arc and red vignette, including while driving if the vehicle is hit. Explosions now damage each entity once even if it belongs to multiple damageable groups; an occupied vehicle shields occupants from separate blast damage until ejected. ENet bullet hits carry a source position, but vehicle state, occupancy, vehicle damage and blast authority are not network-synchronized.
- NPC and player bodies and destroyed vehicle wrecks persist until relevant manager/mode cleanup; bodies are static poses, not ragdolls. Destroyed vehicles keep their visible, collidable burnt hull and receive up to three short-lived non-colliding fragments plus 12 seconds of cheap mesh fire/smoke. KC building chunks now take damage from explosions, tank rockets and mounted heavy rounds: at 180 damage their upper half/collision is removed; at 360 they are hidden and collision is disabled. A per-world 48-fragment pool is used for both damage stages and fragments expire after 2.5 seconds while following chunk visibility. Building damage is runtime-only; neither destruction effects nor vehicle state are network-replicated. Persistent wrecks/corpses can still accumulate until cleanup.
- Offline, nearby same-team NPCs may board a driven vehicle as invisible passengers (two in cars/boats, three in humvees/armored vehicles/helicopters, none in tank/jet). A military NPC with a distant assigned objective may drive an unoccupied ground vehicle if the player is not nearby; it steers directly toward the objective and exits on arrival or after being stuck. Occupants disembark on driver exit/destruction; aircraft passengers can fall if exited airborne. There is no road pathfinding, obstacle avoidance, passenger firing, visible seated rig, manual seat choice or individual passenger exit. AI boarding is disabled in ENet matches; player vehicle use remains local-only, not authoritative or replicated.

### Startup menu and custom KC maps (partial)
- The startup menu offers Campaign, Multiplayer, Map Editor, Settings and Quit; buttons are keyboard/mouse navigable and use Godot focus/gamepad UI navigation. Campaign, Multiplayer and Settings open the existing in-game tabs without starting a campaign. New Campaign asks before replacing an existing save; Continue is disabled without a valid Act I checkpoint. Progress persists to `user://heartland_campaign.json`; launch tabs have Back. Multiplayer links to the editor, offers built-in maps and a typed custom-map name, and allows a 2–17 player host limit including the host (1–16 ENet clients). Direct loading `scenes/main.tscn` still boots Act I. CLI multiplayer flags bypass the startup menu.
- The editor uses the downtown KC terrain. Hold right mouse and use WASD, Space/C to fly; move the mouse to look. Select a type and **Place at aim** (the center +), click a collider or use **Select next** (also for markers). I/J/K/L move, Page Up/Down change height, Q/E rotate, +/- uniformly scale, Delete removes; Ctrl-Z/Y undo/redo. Grid toggle controls 1 m placement/movement; **Terrain snap** resets height. Movement in X/Z also resets height to terrain. The selected object has a label.
- Name a map using letters, numbers, `_` or `-`; Save/Load uses `user://maps/<name>.json`. Play saves and starts downtown free-roam with those objects; the first spawn marker sets the player start. Without a spawn marker, the normal free-roam spawn is used. Reload an existing map in the editor and press Play to select it again. There is no in-game return-to-editor shortcut; quit and reopen the editor to continue editing.
- Walls, crates, sandbags, boxes/buildings and existing hydrant/bench/dumpster props have layer-1 static collision; cover depends on actual object height and existing player cover rules. Spawn and sector markers are non-colliding; sector markers are visual only and **do not create Conquest objectives**. Placement is terrain-height snapped, not rooftop/bridge snapped. Objects are not streamed individually; large maps can be expensive.
- **Multiplayer limitation:** the menu can select a custom map name; host/client load `user://maps/<map_name>.json` locally. The map JSON is not sent to peers; every peer needs an identical file. Custom marker objectives and collision agreement are not networked, and remote ENet play on custom maps is unverified.
- Headless `menu_editor_check` verifies menu construction/focus, editing/undo, JSON round-trip, a layer-1 physics ray, custom free-roam loading/spawn, and the multiplayer tab route. Keyboard navigation into the editor was exercised under Xvfb; controller navigation, visual editing/cover, multiplayer custom maps, and broader interactive play remain unverified. The requested Godot 4.0 headless checks passed without script or parse errors, but the dummy renderer emits `mesh_get_surface_count` shutdown errors; `play_check` also reports resources still in use on exit.

### Light cover, carried weapons and destruction (partial/implemented subset)
- Bullets use `surface_type` metadata on a `StaticBody3D`: `wood`, `sheet_metal`, `drywall`, `glass`, `foliage`, `sandbags`, `concrete`, `brick` or `steel`. Penetration of one light layer uses weapon power, FMJ and measured thickness (at most 0.48 m); exit speed and damage decrease. Unknown tagged types stop bullets; untagged bodies retain legacy thin-wall behavior. Editor objects and KC building bodies are tagged; other map props are not comprehensively classified. Impact color varies, with glass-specific audio and a shared sound otherwise. NPC bullets use the same path, but AI LOS is still blocked by light cover; a reverse probe blocked by another collider fails closed. Remote hit damage includes the falloff; world/destruction synchronization is not implemented.
- Player 3P rigs display the pistol at the hip and primary plus RPG across the back, except when held; a knife stays on the chest rig and is procedurally drawn during melee. Military/militia rigs show a chest utility pouch; grenade visibility follows the player grenade count and a simple grenade prop is configured for military/militia NPCs. Switching carry/held models blends over `0.22s`; the held 3P weapon leaves its holster. Player inventory is limited to the three categories; NPCs retain their existing rig-slot loadouts. Knife melee reuses existing proximity/team damage logic, with a simple 1P viewmodel and 3P chest-rig animation; NPC AI has no melee behavior. Attachments and armor loadouts are not replicated, and the visual fit has not received a full interactive pass.
- KC buildings have chunk-local stable instance/shape records, two damage stages and deferred collision updates. A world-local 48-piece visual-only pool caps debris; each fragment expires after 2.5s and follows its chunk visibility. Blast damage is distance-based and affected buildings are not saved or synchronized. Other map buildings and landmarks are not included.
- Vehicles keep a visible, collidable burnt hull; up to three small parts are hidden and recycled as non-colliding debris through a 48-piece pool. Cheap mesh fire/smoke runs for 12s. Wrecks persist until manager cleanup; damage/effects do not replicate. See `docs/destruction_and_holsters.md` for precise implementation boundaries.

## Running the Game & Multiplayer

### Interactive Menu (`Tab` / `Esc`)
```bash
~/Downloads/Godot_v4.0-stable_linux.x86_64 --path godot
```
Press `Tab` or `Esc` in-game to choose any of the **4 Multiplayer Modes** (`CONQUEST`, `TDM`, `CTF`, `BASE_DEFENSE`), **8 Maps** (`gtb`, `heartland`, `north_sea`, `quarry`, `crossroads`, `kharkiv`, `guam`, `yellow_sea`), **Ruleset** (`Core 100 HP` / `Hardcore 30 HP`), **Team** (`BLUEFOR` / `OPFOR`), and **Host / Join Match** over LAN or Direct IP (default port `7777`).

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
- `--mp-map=<gtb|heartland|north_sea|quarry|crossroads|kharkiv|guam|yellow_sea>`
- `--mp-ruleset=<core|hardcore>`
- `--team=<blue|red>`
- `--host` or `--join=<ip>`
- `--port=<port>` (default `7777`)
- `--callsign=<name>`

## Headless Verification Suite

```bash
for t in destruction_check holster_visibility_check light_cover_check holster_check rig_check terrain_check spawn_check smoke play_check audit full_port_check map_check multiplayer_check tactical_infantry_check menu_and_launch_check menu_editor_check campaign_menu_check vehicle_hud_check explosion_fx_check; do
  timeout 30 ~/Downloads/Godot_v4.0-stable_linux.x86_64 --headless --path godot --script "res://tests/${t}.gd"
done
```

| Test Script | Coverage |
|---|---|
| `tests/light_cover_check.gd` | Material, thickness, weapon resistance, exit speed and damage falloff using physics rays |
| `tests/destruction_check.gd` | KC building blast/heavy-round stages, collision updates, chunk streaming, debris caps/lifetimes and persistent vehicle wreck visibility/effects |
| `tests/holster_visibility_check.gd` | Chest RPG/grenade/utility visibility, held-weapon hide/show and switch transition state for player/NPC rigs |
| `tests/holster_check.gd` | Hip/back visibility, held-model switching and NPC carried-slot behavior |
| `tests/vehicle_hud_check.gd` | HUD types, cockpit culling, rotor shadow flag, damage direction/deduplication, persistent bodies/wrecks, seats and simple AI driving |
| `tests/explosion_fx_check.gd` | Layered explosion FX composition (fireball/smoke/shockwave/flash/particles/light counts), shadow-free FX nodes, player blast shake, FX expiry and `clear_all()` |

For explosion FX frames under a display or Xvfb, run `godot --rendering-method gl_compatibility --path godot --script res://tests/explosion_screenshot.gd`; six PNGs are written to `/tmp/kc_explosion_*.png` from a TDM Heartland match.
| `tests/menu_editor_check.gd` | Startup menu, editing/undo, saved map/collision physics, custom play and multiplayer-tab routing |
| `tests/rig_check.gd` | 3P rig 9 weapon models, fixed 24-bit skin color, 2-bone arm IK error (`0.0`), 1P street (6) + BF (9) viewmodels |
| `tests/terrain_check.gd` | All 3030 downtown + southern OSM buildings seated cleanly on terrain (`worst_err=0.0`); verifies count metadata |
| `tests/spawn_check.gd` | Player spawn terrain alignment and floor contact (`on_floor=true`) |
| `tests/smoke.gd` | Main scene boot, landmarks (`17`), campaign Act I active, unarmed campaign start |
| `tests/play_check.gd` | Runtime floor grounding, weapon draw & firing ammo consumption (`12 -> 11`) |
| `tests/audit.gd` | World mesh/collider counts (`379` meshes / `241` static bodies in the current build; includes the 48-node city debris pool), NPCs, vehicles, viewmodels |
| `tests/full_port_check.gd` | End-to-end 1P/3P three-category switching (legacy visual catalogs 6 street + 9 BF), all 7 BF/Arena maps, armed NPC damage & IK, 7/7 vehicles, campaign scenes & rewind, Freeroam & Conquest |
| `tests/map_check.gd` | Road surfaces/texture budget, 1339+ southern OSM buildings, bridge deck collision/raycast, station roads, Washington Square, fountain, crosswalk mesh, river, anchors and streamed labels |
| `tests/multiplayer_check.gd` | All 8 MP maps (`gtb` 5 sectors + `heartland` + 6 arenas), all 4 MP modes (Conquest, TDM + HVT, CTF flags, Base Defense + Resupply), EW Blackout jammer, and live 2-peer `127.0.0.1` ENet networking |
| `tests/tactical_infantry_check.gd` | Contextual crouch cover & tucked hit heights (`0.95/0.65`), crouch-bandage (`+35 HP`), lean `0.42` & wall collision block (`0.000`), stances (`0.55/0.35` prone & `SLIDING`), thin-wall penetration, Hardcore HUD stripping, compass, directional damage, and ENet lean/cover/slide sync |
| `tests/campaign_menu_check.gd` | Campaign launch save protection, New confirmation, Continue, custom-map selection/host loading, host player limit and Back |
| `tests/weapon_slot_loadout_check.gd` | Three equippable categories, primary/sidearm/special mapping, back/hip/chest holsters, knife visuals and loadout persistence round trip |
| `tests/menu_and_launch_check.gd` | 4-tab Main Menu (`Campaign`, `Multiplayer`, `Loadout`, `Settings`), Campaign `user://` checkpoint save/continue, Free-Roam + all 4 MP mode UI launches, 5-slot Gunsmith & profile save/reload, AI doctrines & suppression, Vehicle `1000/500/250` HP/directional armor/tracks/repair, and ENet health/camera/vehicle sync |

For graphical inspection with a display or Xvfb, run `godot --rendering-method gl_compatibility --path godot --script res://tests/map_screenshot.gd`; eight PNGs are written to `/tmp/kc_map_*.png`, including the West Pennway bridge approaches.
