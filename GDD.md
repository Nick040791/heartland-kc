# Game Design Document (GDD) - Living Feature Tracker

**Status:** Active Draft
**Current Product:** Heartland KC / polyGONE
**Primary Project:** Godot 4
**Legacy / Phasing-Out Project:** Browser-based Three.js implementation
**Current Core Modes:** Kansas City open-world sandbox, single-player campaign, Battlefield multiplayer modes, arena modes

## 1. Current Implementation Status

**Godot 4 is the main and target project.** The browser-based Three.js implementation is being phased out as its systems are ported to Godot.

The Godot project now owns the primary native implementation of the character, weapon, viewmodel, map, campaign, NPC, vehicle, battlefield, and audio systems. The Three.js browser build remains a legacy reference and parallel prototype during the porting process. New core implementation work should target `godot/` rather than `js/` unless a task specifically requires maintaining or testing the legacy browser build.

### 1.1 Playable modes

- **Freeroam / open-world:** Explore Kansas City, run contracts, customize a character, trigger wanted-star police pursuits, enter vehicles, and equip street weapons (`godot/` Freeroam; vendors, stashes, and enterable interiors remain legacy/pending in Godot).
- **Single-player campaign:** Act I: *Shattered Grid* (*HEARTLAND*) is staged in Kansas City in Godot 4 with 4 scenes, opening 5-shot cinematics, fast-rope helicopters, militia/USMC allies, RPG-7 gunship encounter, mission objectives, dialogue subtitles, `user://` checkpoint save/continue persistence, and death rewind.
- **Battlefield multiplayer:** Conquest, Team Deathmatch (+HVT), Capture the Flag, Base Defense, and EW Blackout Jammers run across Kansas City (`gtb` Urban Grid), Missouri Riverfront (`heartland`), and tactical theatres with AI squads, sectors/objectives, and vehicles.
- **Arena multiplayer:** 6 tactical arena maps (`north_sea`, `quarry`, `crossroads`, `kharkiv`, `guam`, `yellow_sea`) support smaller infantry and combined-arms sessions.
- **Air/vehicle content:** Godot 4 supports 7 drivable/piloted vehicle types (`car`, `police`, `humvee`/`armored`, `tank`, `heli`, `plane`, `boat`) with turret/gun weapons; fixed-wing flight combat remains arcade/partial.

### Godot startup menu and custom map editor (partial)
- The Godot launch scene presents Campaign, Multiplayer, Map Editor, Settings and Quit. Existing `main.tscn` direct loads retain the campaign boot; Multiplayer and Settings reuse its menu tabs.
- The downtown KC editor places collision-backed cover, boxes/buildings and selected street props, plus spawn and visual sector markers. It provides terrain/grid snapping, transforms, undo/redo, and JSON save/load under `user://maps`. Play loads the saved objects into downtown free-roam and uses the first spawn marker. `godot/tests/menu_editor_check.gd` covers the menu/editor round-trip, collision ray and play route; keyboard entry to the editor was checked under Xvfb.
- **Partial:** sector markers are not Conquest objectives; no custom-map multiplayer selection, host transmission, client synchronization, or network collision agreement exists. Editor controls, cover gameplay and controller use have not received full interactive verification. See `godot/README.md` for controls and limitations.

### 1.2 Supported platforms and multiplayer

- Godot 4 supports keyboard and mouse plus gamepad bindings (movement, jump, sprint, fire/aim triggers, crouch, reload, interact, shoulder-button lean, and right-stick look).
- Godot 4 native multiplayer uses `ENetMultiplayerPeer` for LAN / Direct IP hosting and joining (`MenuUI` + CLI `--host` / `--join`), alongside the legacy Three.js Node/WebSocket/WebRTC transport.
- Legacy proximity voice chat exists in the browser build only (not yet ported to Godot `MultiplayerManager`).
- Godot ENet multiplayer synchronizes match configuration, player position, yaw/pitch, crouch/prone/slide, cover state, lean, aiming/firing/reloading, weapon slots, hit damage, and 3P 2-bone IK rigs (vehicle occupancy sync in ENet remains pending).

### 1.3 Current weapons and equipment

Godot 4 implements both separate weapon pools (`STREET_WEAPONS` 6 slots, `BF_WEAPONS` 9 slots): pistols, carbines/assault rifles, SMGs, shotguns, sniper rifles, LMGs, DMRs, and RPG-7 rocket launchers, with dedicated 1P viewmodels and 3P IK rigs. The player can draw/holster (`U`), switch slots (`1`–`9`), reload (`R`), aim down sights, cycle optics (`P`), cycle zoom (`B`), throw grenades (`G`), melee (`X`), toggle flashlight (`L`), and bandage in cover (`H`).

## 2. Cover and Lean System

### 2.1 Cover

Cover is a contextual crouch-based position system. The player enters cover by crouching near a qualifying solid object or vehicle.

- Cover activates only while standing on the ground, crouching, and not prone.
- City colliders and parked vehicles are considered.
- Nearby surfaces must be between 0.5 and 1.5 units taller than the player's feet position.
- The player is pulled toward the nearest qualifying face and the cover normal is stored as the cover direction.
- Moving toward the cover surface does not pull the player farther away.
- Entering combat actions, climbing, vaulting, sliding, or standing clears/changes the cover state.
- In the HUD, active cover status is shown as `COVER`.

When tucked behind cover, the character lowers the upper body and eye position. Tucked cover also changes hit-height evaluation used by enemy AI and ballistics:

- Prone: head 0.55 units, body 0.35 units
- Tucked in cover: head 0.95 units, body 0.65 units
- Leaned out from cover: head 1.62 units, body 1.40 units
- Crouched: head 1.35 units, body 0.85 units
- Standing: head 1.65 units, body 1.15 units

Tucked state currently requires that the player remain in cover, is not aiming, is not firing, and has no active muzzle-timer state. Aiming or firing exposes the normal crouch/stand profile rather than leaving the player tucked.

Cover also contributes to gameplay behavior:

- Crouched and tucked positions reduce AI hit chance and enemy targeting exposure.
- Hard cover is checked for shrapnel, explosions, and gunfire line of sight (plus thin-wall penetration up to `0.48m` in Godot `ProjectileManager`).
- The player can crouch and bandage (`H`) while in cover (`+35 HP`).
- AI troops in Godot query `get_hit_heights()` for target LOS, aim height, and tucked/prone spread penalties; full AI cover-seeking, duck/peek, and suppression flinch remain backlog targets in Godot.
- Vehicles are included in Godot's `collision_mask = 1 | 2` cover rays for player cover selection.

*(Godot 4 runtime verification: `tests/tactical_infantry_check.gd` verifies `0.5`–`1.5m` barrier snap, tucked `0.95/0.65` vs peek `1.62/1.40` hit heights, crouch-bandage healing, and stand exit.)*

### 2.2 Lean

Lean is independent of the cover state and does not require cover. The player can lean left or right at any supported stance.

- **Keyboard:** `Q` leans left and `E` leans right.
- **Gamepad:** the lean buttons are bound to the shoulder button inputs (`JoypadButton` 9 / 10 in `godot/project.godot`).
- Lean has a smoothed range of `-1` (left) to `+1` (right).
- Lean moves the camera sideways by up to 0.42 units (`LEAN_MAX_OFFSET := 0.42`).
- Lean applies a small camera roll (`0.10` in 1P, `0.06` in 3P) and weapon cant to communicate the exposed position.
- Lean is blocked when the intended lean position would collide with a wall or solid surface (`compute_allowed_lean()` in `player.gd`).
- The standing/crouching/prone stance system remains active while leaning.
- Godot ENet multiplayer sends the smoothed `lean` value to peers for 3P animation synchronization.

`E` leans right (vehicle/interact is bound to `F` in `godot/project.godot`). Lean left/right HUD status appears as `LEAN L` or `LEAN R`.

### 2.3 Stances

- **Crouch:** tap `C`/`Ctrl` on keyboard or the crouch gamepad button. A tap from standing enters crouch; a tap while crouched returns to standing.
- **Prone:** hold crouch (`C`/`Ctrl`) for `0.34` seconds (`PRONE_HOLD_TIME`) while starting from standing or crouch, or toggle directly via `Z`.
- **Stand:** from prone, tap crouch once to step to crouch; hold crouch (`0.34s`) to stand.
- **Slide:** sprint at sufficient speed (`> 5.5`) and tap crouch to initiate a timed tactical slide (`0.55s`).
- **Jump / vault:** jump or vault over qualifying low obstacles (`_try_vault()`).
- **Prone movement:** slow movement (`1.2`) and a lower eye/body profile (`0.55`/`0.35`).

Stance changes affect movement speed, eye height, weapon spread (`0.72x` crouch, `0.50x` prone), recoil (`0.78x` crouch, `0.62x` prone), AI hit chance/spread, and player hit-height calculation.

## 3. Campaign

The campaign uses an act-and-scene structure rather than a sequence of disconnected missions.

### 3.1 Act I: Shattered Grid

Act I opens in Kansas City during a cyber-enabled raid targeting regional defense infrastructure. The player character is Cole Vance, a USMC corporal defending the city alongside civilians, local police, and Reservists before USMC reinforcements arrive.

The campaign currently includes scene staging, mission objectives, dialogue subtitles, campaign checkpoints, map footprint control, and rewind after death. It saves local campaign progress and supports multiple checkpointed beats in one act.

The intended faction and narrative structure remains:

- **Allied Coalition:** US, UK, Ukraine, Germany
- **Axis Coalition:** China, Russia, North Korea
- **Three-act structure:** Shattered Grid, Holding the Line, Breaking the Axis

## 4. Infantry Combat

### 4.1 Health and rulesets

- Core multiplayer: 100 HP
- Hardcore: 30 HP
- The native/Godot implementation supports selectable core and hardcore rule values.

Weapons use per-weapon damage, range tiers, locational hit multipliers, penetration, and attachment modifiers. The browser and native implementations share the intended rule model.

Typical locational modifiers:

- Head: 1.5x-1.6x
- Upper torso/chest: 1.0x-1.2x
- Lower torso/stomach: 1.0x
- Limbs: 0.9x-1.0x

Crouching and ADS tighten weapon spread and recoil. Movement and firing increase spread. The same weapon systems are used for the 1P viewmodel and 3P character rig.

### 4.2 AI cover behavior

NPC squads use sight checks, suppression, fireteam roles, and hard-cover searches. AI can seek cover, crouch behind it, reload, suppress positions, step sideways to expose themselves, pursue targets, retreat, or maneuver around the player's flank.

Suppressive impacts make nearby troops flinch and seek cover. Wounded AI units can sprint for cover and change their immediate combat state.

## 5. Multiplayer and Match Modes

### 5.1 Battlefield Conquest

The active Battlefield implementation is a team-based sector-control mode. Players and AI squads capture and contest zones, receive ticket pressure, deploy around captured territory, and engage across combined-arms maps.

- Conquest uses five or more selectable sectors.
- Capturing sectors changes team ownership and objective flow.
- AI squads rally toward high-priority sectors.
- Vehicles, infantry, and armor share the same world and combat systems.
- Godot HUD (`hud.gd`) tracks tickets/kills/captures/waves/Core HP, sector ownership, EW Jammer status, ENet peer count, minimap indicators, compass bearing, and directional incoming damage.

### 5.2 Additional modes

All four multiplayer modes (**Conquest**, **Team Deathmatch** with promotable `+3` HVT, **Capture the Flag** with 3D pickup/carry/drop/capture flags, and **Base Defense** with 5 waves, 1,000 HP Command Core, Resupply Crate, Wave 5 Boss, and EW Blackout Jammers) are implemented and verified in Godot (`scripts/modes_manager.gd`, `tests/multiplayer_check.gd`) across all 8 maps (`gtb`, `heartland`, `north_sea`, `quarry`, `crossroads`, `kharkiv`, `guam`, `yellow_sea`).

### 5.3 Multiplayer fidelity

Godot ENet peers (`scripts/multiplayer_manager.gd`) synchronize:

- Position and movement
- Camera mode (`third_person`)
- Crouch/prone/slide state
- Cover state (`in_cover`)
- Lean state (`lean`)
- Aim/firing/reload/weapon slot & tracers
- Health & remote hit damage
- Vehicle occupancy (`in_vehicle`, `vehicle_kind`) & match config (`mode`, `map`, `ruleset`)

## 6. Arsenal

### 6.1 US/allied

The arsenal supports US, UK, Ukrainian, German, Russian, Chinese, and North Korean faction identities, with authentic weapon and vehicle families planned or represented across campaign and Battlefield customization.

Implemented browser weapon families include pistols, assault rifles, carbines/SMGs, DMRs, LMGs, shotguns, and rocket launchers. The native data layer also carries Battlefield weapon names and specifications.

### 6.2 Ground and air vehicles

The native port exposes drivable vehicle classes and Battlefield/arena vehicle setup. Ground vehicles include tactical cars/trucks and armored vehicles; aircraft and helicopter systems are represented across vehicle, camera, HUD, and audio infrastructure.

Full fixed-wing flight combat, directional armor, missile lock loops, and aircraft damage are future or partial feature areas and should not be described as complete unless explicitly implemented and verified.

## 7. HUD and Presentation

The visual style is low-poly realistic with high-contrast tactical information.

### 7.1 Infantry HUD

- Heading compass (`N..NW  deg°`) and objective markers
- Real downtown Kansas City or Battlefield minimap (jammed during EW Blackout)
- Stance, camera, flashlight, grenade, and optic/zoom status
- Weapon name and ammunition counter
- Capture-sector, ticket, TDM/CTF score, Base Defense wave/Core HP, and ENet peer feedback
- Hitmarkers and directional incoming damage indicators (`▲ FRONT`, `▼ REAR`, `◀ LEFT`, `▶ RIGHT`)
- Hardcore mode (`ruleset == "hardcore"`) strips nonessential HUD elements (`minimap`, `health_bar`, `armor_bar`, `ammo_label`, `compass_label`, `crosshair`)

*(Pending in Godot: weapon silhouette icons and selector fire-mode indicator.)*

### 7.2 Stance/status presentation

The status pill (`player.get_stance_pill()`) reflects the current stance and camera mode:

- `STAND · 1P/3P`
- `CROUCH · 1P/3P`
- `PRONE · 1P/3P`
- `SLIDING · 1P/3P`
- `COVER · 1P/3P`
- `LEAN L · 1P/3P`
- `LEAN R · 1P/3P`

## 8. Character and Attachment System

Players can customize:

- Skin tone
- Hair style and color
- Shirt/accent/pants
- Outfit
- Military camouflage pattern
- Weapon finish
- Attachments

Five attachment slots are represented in the game data model:

- Optic
- Barrel
- Muzzle
- Underbarrel
- Magazine/ammunition

Attachment effects may alter recoil, spread, damage range, bullet velocity, wall penetration, ADS speed, reload behavior, or minimap signature.

## 9. Ground Combat and Vehicle Damage

Ground vehicles use hull and subsystem damage models in the Battlefield design:

- MBT (`tank`): 1,000 HP
- IFV (`armored`): 500 HP
- Light tactical/MRAP (`humvee`, `car`, `suv`, `police`, `boat`): 250 HP

Godot `vehicle.gd` implements the `1000 / 500 / 250 HP` tiers, directional armor (`0.55x` front / `1.0x` side / `1.65x` rear), track subsystem damage (`track_hp` slowing vehicle movement to `40%`), and `repair()`. APS, smoke, and handheld repair-torch equipment remain pending.

## 10. Air Combat

The long-term air-combat design includes:

- F/A-18 and F-22 role differences
- Expert and standard flight-control schemes
- Afterburners, flares, eject, cockpit and exterior cameras
- 20mm cannon, IR missiles, radar missiles, RWR, chaff, and flare counterplay
- Hull integrity and critical-state presentation
- Air-to-ground payloads and ground-to-air defenses

These remain aspirational or partial until each mechanic has browser/Godot runtime verification.

## 11. Open-World / Sandbox Loop

The Kansas City experience combines combat, roleplay, traffic, landmarks, and contracts:

- Explore a streamed low-poly downtown world.
  - **Godot, partial:** OSM-derived road classes use small tiled markings/sidewalk hints; the station-area road extract, Washington Square Park, Crown Center fountain, rail strips and Missouri Riverbank are represented. `3030` low-poly buildings include `1339` southern OSM building ways. OSM `bridge=yes` roads have elevated collision decks and terrain-following approaches, using approximate class-based clearance rather than surveyed elevations. Water levels, road/intersection details, several requested sites and some parcels remain incomplete. No matching Washington Lake feature was confirmed in the queried OSM place results, so no lake was invented; legacy landmark anchors remain approximate. See `godot/README.md` for sources, texture budget and limitations.
- Drive or enter vehicles.
- Complete roleplay contracts and recoveries.
- Purchase or collect street equipment.
- Switch between civilian roleplay and Battlefield loadouts.
- Enter landmarks and interiors.
- Use the weather/time-of-day, flashlight, NVG, or vehicle systems.
- Join multiplayer sessions or continue a local campaign save.

## 12. Backlog and Next Implementation Targets

- [x] Finish cover transitions when entering/leaving crouch, aiming, or firing (Godot `player.gd`: contextual `0.5`–`1.5m` cover, tucked vs peek, crouch-bandage, verified in `tactical_infantry_check.gd`).
- [x] Validate lean wall collision consistently across both browser and Godot implementations (Godot `compute_allowed_lean()` + `0.42` camera offset + ENet `lean` sync verified).
- [x] Add and document tests for cover hit heights and lean camera offsets (`godot/tests/tactical_infantry_check.gd`).
- [ ] Finish complete Act II and Act III campaign scenes.
- [ ] Finish fixed-wing flight control and lock-on loops.
- [ ] Finish directional vehicle armor and repair/subsystem damage (`vehicle.gd` now implements 1000/500/250 HP, front/rear multipliers, track damage, and `repair()`; APS/smoke/repair-torch pending).
- [ ] Complete faction progression and unlock economy (plus Freeroam vendors/stashes; `user://` campaign checkpoint & profile persistence are now implemented).
- [x] Expand map roster: Kansas City (`kc_downtown`/`gtb`/`heartland`), Eastern Europe (`crossroads`, `kharkiv`), Pacific (`guam`, `yellow_sea`), Arctic/Maritime (`north_sea`, `quarry`).
- [x] Expand AI doctrine differences and squad tactics in Godot (`npc_actor.gd` implements `coalition`/`dprk`/`russia`/`pla` doctrines, suppression cover-seeking, and wounded retreat; verified in `menu_and_launch_check.gd`).
- [x] Finalize map and match-mode verification in automated tests (`godot/tests/multiplayer_check.gd`, `godot/tests/full_port_check.gd`, & `godot/tests/menu_and_launch_check.gd`).
- [ ] Port proximity voice chat to Godot (`multiplayer_manager.gd` now syncs health/camera/vehicle, and `menu_ui.gd` exposes full character + 5-slot gunsmith UI).
