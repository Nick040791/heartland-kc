# Game Design Document (GDD) - Living Feature Tracker

> **Removed:** the downtown-Kansas-City world (`kc_downtown`), the `gtb` Urban Grid
> map and the Act I campaign are no longer part of the game. They were too heavy to
> load and have been deleted along with the legacy browser build. The playable map
> set is `heartland` plus the six Arena theatres; `north_sea` is the default map.
> Sections below that describe those features are retained as design history.

**Status:** Active Draft
**Current Product:** Heartland KC / polyGONE
**Primary Project:** Godot 4
**Legacy / Phasing-Out Project:** Browser-based Three.js implementation
**Current Core Modes:** Kansas City open-world sandbox, single-player campaign, Battlefield multiplayer modes, arena modes

## 1. Current Implementation Status

**Godot 4 is the main and target project.** The browser-based Three.js implementation is being phased out as its systems are ported to Godot.

The Godot project now owns the primary native implementation of the character, weapon, viewmodel, map, campaign, NPC, vehicle, battlefield, and audio systems. The Three.js browser build remains a legacy reference and parallel prototype during the porting process. New core implementation work should target `godot/` rather than `js/` unless a task specifically requires maintaining or testing the legacy browser build.

### 1.1 Playable modes

- **Freeroam / open-world (Godot partial):** Explore Kansas City, run landmark contracts (reach the site, clear hostiles, earn cash), customize equipment, enter vehicles, and use street weapons. Character appearance is temporarily fixed to one model. A wanted-response helper can spawn cop NPCs near the player, but no normal gameplay trigger is wired; a vehicle pursuit system is not implemented. Vendors, stashes, purchases and enterable interiors remain legacy/planned, not Godot features.
- **Single-player campaign:** Act I: *Shattered Grid* (*HEARTLAND*) is staged in Kansas City in Godot 4 with 4 scenes, opening 5-shot cinematic code, fast-rope helicopters, militia/USMC allies, an RPG-7 gunship encounter, mission objectives, dialogue subtitles, `user://` checkpoint save/continue persistence, and death rewind. `full_port_check.gd` verifies scene progression/rewind; headless checks do not verify cinematic rendering or every mission interaction.
- **Battlefield modes (Godot partial):** local Conquest, Team Deathmatch (+HVT), Capture the Flag, Base Defense and EW jammers run on built-in maps with AI and vehicles. ENet match configuration and players synchronize, but objectives, AI and vehicle state are not authoritative/replicated.
- **Arena multiplayer:** 6 tactical arena maps (`north_sea`, `quarry`, `crossroads`, `kharkiv`, `guam`, `yellow_sea`) support smaller infantry and combined-arms sessions.
- **Air/vehicle content:** Godot 4 supports 7 drivable/piloted vehicle types (`car`, `police`, `humvee`/`armored`, `tank`, `heli`, `plane`, `boat`) with turret/gun weapons; fixed-wing flight combat remains arcade/partial.

### Godot startup menu and custom map editor (partial)
- The launch scene presents Campaign, Multiplayer, Map Editor, Settings and Quit. Campaign and Multiplayer open their menu flows without starting a campaign. New Campaign confirms before overwriting a save; Continue is disabled without a valid Act I checkpoint. Campaign act/scene/position progress persists in `user://heartland_campaign.json`. Multiplayer offers four modes, built-in maps plus a custom-map name, host/join IP/port/callsign and a 2–17 player host limit. A host sends its loaded custom-map snapshot to joining peers. Back returns to the launch menu.
- The downtown KC editor places collision-backed cover, boxes/buildings and selected street props, plus spawn and visual sector markers. It provides terrain/grid snapping, transforms, undo/redo, and JSON save/load under `user://maps`. Play loads the saved objects into downtown free-roam and uses the first spawn marker. `godot/tests/menu_editor_check.gd` covers the menu/editor round-trip, collision ray and play route; keyboard entry to the editor was checked under Xvfb.
- **Partial:** sector markers are not Conquest objectives. ENet transfers validated, SHA-256-checked custom maps in bounded reliable chunks before starting a client match, caching them under `user://maps_cache`; the host snapshot wins over a same-name local file. Dynamic destruction and objectives remain unsynchronized. Menu buttons use standard Godot keyboard/mouse/focus navigation; full interactive controller usability has not been verified. See `godot/README.md` for limitations.

### 1.2 Supported platforms and multiplayer

- Godot 4 supports keyboard and mouse plus gamepad bindings (movement, jump, sprint, fire/aim triggers, crouch, reload, interact, shoulder-button lean, and right-stick look).
- Godot 4 native multiplayer uses `ENetMultiplayerPeer` for LAN / Direct IP hosting and joining (`MenuUI` + CLI `--host` / `--join`), alongside the legacy Three.js Node/WebSocket/WebRTC transport.
- Legacy proximity voice chat exists in the browser build only (not yet ported to Godot `MultiplayerManager`).
- Godot ENet multiplayer synchronizes match configuration, player position, yaw/pitch, crouch/prone/slide, cover state, lean, aiming/firing/reloading, logical weapon category (Primary/Sidearm/Special), hit damage and 3P IK rigs. Weapon finish/attachment flags, optic selection and armor presets replicate; armor presets currently have no character-model cosmetic effect. Objectives, AI authority and vehicle state do not synchronize.

### 1.3 Current weapons and equipment

The Godot player has exactly three equippable categories: Primary, Sidearm and Special. They map to a carbine/M4A1, pistol and selectable RPG-7 or recon drone; additional rifle families remain source/NPC/visual catalogs rather than separate player slots. NPCs do not use drones. Both 1P and 3P use the selected category; switching is `1`–`3` (plus existing next/previous gamepad or mouse-wheel input), holster/draw is `U`, reload `R`, melee `X`, grenade `G`, optics `P`, zoom `B`, flashlight `L`, and cover bandage `H`. The RPG or drone and primary weapon stow on the back, pistol on the hip, and a simple knife model is chest-sheathed and drawn for the existing melee hit logic. Knife animation is procedural, not motion-captured. Slot attachments/finishes/optics and standard/light/heavy armor bonuses are saved in `user://loadouts.json` and applied in free-roam and Battlefield spawns; finish, attachment flags, optic choice and armor preset replicate to ENet remote rigs (non-iron optics use a generic 3P scope). Armor does not change the fixed character model's appearance.

**Drone (Godot 4.0, partial):** Select SPECIAL: DRONE in Loadout and save; draw slot 3 and fire to launch one disposable quadcopter. WASD/left stick moves, mouse/right stick looks, Space/A rises and C/Ctrl/B descends. Aim (right mouse / left trigger) tags a line-of-sight enemy NPC for 15 seconds (yellow minimap ring and HUD count); F/Y returns to the body, X/melee detonates using the existing 6 m, 150 damage blast. The body remains damageable and the blast also hurts nearby friendlies and the pilot. Battery lasts 90 seconds; expiry returns to the body, and range is approximately 180 m. Exit/expiry consumes the drone; choosing the special again or reinitializing the loadout replenishes it. The HUD shows battery, world-Y altitude, distance and tag count. Existing minimap hostile dots are not gated by spotting. ENet replicates special choice and a non-authoritative drone position/yaw visual at 15 Hz; battery, tags, collisions, explosions and damage are local and not synchronized, including damage to remote players. The campaign RPG pickup replaces the current Special with the launcher for that session. NPC drone use, drone targeting of remote players and authoritative multiplayer gameplay are not implemented. `drone_check.gd` and the two-peer replica portion of `multiplayer_check.gd` exercise headless behavior; visual/controller play has not been verified.

Explosions in Godot are a layered low-poly blast (port of the JS `spawnExplosion`): three faceted fireball shells, six rising dark smoke plumes, a ground shockwave ring, a starburst flash, ember/debris particles, a brief point-light flash, and distance-scaled camera shake; vehicle wrecks add a crash sound. All FX stays low-poly (≤5-segment meshes, one shared procedural 64×64 flash texture, no new texture assets).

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
- **Godot partial:** gunfire line of sight is checked, and bullets can penetrate one qualifying surface up to `0.48m`; blast damage currently uses distance, not a hard-cover LOS check. Shrapnel occlusion is not implemented.
- The player can crouch and bandage (`H`) while in cover (`+35 HP`).
- AI troops in Godot query `get_hit_heights()` for target LOS, aim height, and tucked/prone spread penalties; suppression makes them crouch and move to a calculated offset, not a verified cover location. Duck/peek and suppression flinch remain pending.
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

### 2.2b Third-person shoulder

- In third person the over-shoulder camera sits on the right shoulder by default; **middle mouse button** or the gamepad **BACK/SELECT** button (`switch_shoulder` in `godot/project.godot`) flips between left and right shoulder. The stance pill shows `R SHOULDER`/`L SHOULDER · 3P`.
- Leaning (`Q`/`E` or shoulder buttons) temporarily moves the camera to the peeking side so the weapon clears the cover edge; releasing lean returns to the selected shoulder.
- The 3P rig mirrors the shoulder and commits to a proper two-handed aim stance: the torso squares up and yaws toward the stock side so the chest-mounted barrel stays parallel to the camera ray (verified ≤3° in `tests/shoulder_feedback_check.gd`), the spine pitches slightly into the stock, the support elbow drops, and the weapon anchor shifts laterally to the active shoulder (`shoulderSide` pose key in `character_rig.gd`). The head stays upright and tracks aim pitch instead of cheeking separately. Shoulder side is synced to multiplayer peers via `_rpc_peer_state(..., shoulder_val)`.
- 3P bullets always originate at the muzzle and fly toward the crosshair hit (`player._fire()`), so the shooting line matches the visual barrel.
- Movement spread now bleeds proportionally with speed (`(speed−1)/（SPRINT−1)`) instead of snapping to full `move_spread` at any movement, so aiming while walking is usable.
- The rig raycasts its procedural boot probes each grounded frame (`_ground_feet()` in `character_rig.gd`) and lifts/tilts the root. The imported model is fitted approximately; foot placement on slopes and objects remains unverified.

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

Godot weapons now render from the GLB models in `godot/assets/weapons/` (first-person viewmodel, third-person/NPC rig, back/hip holsters), normalized at load by `weapon_model_loader.gd` (barrel on -Z, real-world length, textures capped at 256 px) with the procedural meshes kept as a fallback. Verified by `tests/weapon_glb_check.gd` and render inspection; limitations: finish tints and the pistol slide/magazine animation do not apply to GLB meshes, all sidearms use the Glock model, SMG/LMG/DMR reuse the M4A1/Mosin models, and the legacy procedural sight is hidden: weapons default to no sight (iron), and choosing the Aimpoint red-dot optic mounts `assets/weapons/attachments/sights/Meshy_AI_RedDot_HollowTube_LowPoly_20261202_texture.glb` (hollow see-through tube, 256 px texture) in the first-person viewmodel only (the Holo and ACOG optics use `Meshy_AI_HoloSight_...glb` and `Meshy_AI_ACOG_Sight_...glb` the same way, with the ACOG lens made translucent; aligned to the old ADS height; not yet on the third-person rig, and ADS alignment is only render-checked).

Typical locational modifiers:

- Head: 1.5x-1.6x
- Upper torso/chest: 1.0x-1.2x
- Lower torso/stomach: 1.0x
- Limbs: 0.9x-1.0x

Crouching and ADS tighten weapon spread and recoil. Movement and firing increase spread. The same weapon systems are used for the 1P viewmodel and 3P character rig.

### 4.2 AI cover behavior

**Godot partial:** NPCs use sight checks, firing bursts, distance-based approach/retreat and strafing. Suppression adds spread, crouching and movement to an offset away/sideways from the impact; low health also causes crouching. This is not a hard-cover search, reload simulation, purposeful peek/flinch, or verified flank planning. NPC LOS treats light cover as opaque, even though their fired bullets use the shared penetration code. Richer cover behavior is a design/legacy target.

## 5. Multiplayer and Match Modes

### 5.1 Battlefield Conquest

The active Battlefield implementation is a team-based sector-control mode. Players and AI squads capture and contest zones, receive ticket pressure, deploy around captured territory, and engage across combined-arms maps.

- Conquest uses five or more selectable sectors.
- Capturing sectors changes team ownership and objective flow.
- AI squads rally toward high-priority sectors.
- Vehicles, infantry, and armor share the same world and combat systems.
- Godot HUD (`hud.gd`) tracks tickets/kills/captures/waves/Core HP, sector ownership, EW Jammer status, ENet peer count, minimap indicators, compass bearing, and directional incoming damage.

### 5.2 Additional modes

**Godot partial:** four local mode implementations exist: Conquest, Team Deathmatch with HVT, CTF and Base Defense with five-wave logic and EW jammers. `tests/multiplayer_check.gd` loads all eight maps with one selected mode/ruleset per map and separately checks representative objectives; it does not test the full map × mode × ruleset matrix. Match configuration and player state are sent over ENet, but objective/score state and AI are not authoritative or replicated, so synchronized multiplayer mode outcomes are not established.

### 5.3 Multiplayer fidelity

Godot ENet peers (`scripts/multiplayer_manager.gd`) synchronize:

- Position and movement
- Camera mode (`third_person`)
- Crouch/prone/slide state
- Cover state (`in_cover`)
- Lean state (`lean`)
- Aim/firing/reload/weapon slot & tracers
- Per-slot finish/attachment flags and optic selection, plus armor preset (the fixed character model does not display armor variants)
- Drone special selection and visual craft position/yaw (not battery, tags, explosion or damage authority)
- Health & remote hit damage
- Vehicle occupancy metadata (`in_vehicle`, `vehicle_kind`) & match config (`mode`, `map`, `ruleset`); actual vehicles, seats, damage and authority are **not** replicated

## 6. Arsenal

### 6.1 US/allied

The arsenal supports US, UK, Ukrainian, German, Russian, Chinese, and North Korean faction identities, with authentic weapon and vehicle families planned or represented across campaign and Battlefield customization.

Implemented browser weapon families include pistols, assault rifles, carbines/SMGs, DMRs, LMGs, shotguns, and rocket launchers. The native data layer also carries Battlefield weapon names and specifications.

### 6.2 Ground and air vehicles

**Godot partial:** vehicles have first-person low-poly interiors and type-specific HUDs in both views. Ground gear/RPM are estimates, aircraft altitude is world Y, helicopter LIFT is signed collective input (not simulated throttle), and tank ammunition is unlimited with fixed sight zoom. Aircraft and vehicle combat remain arcade/partial. Rotor shadows are disabled and the cockpit camera excludes its solid exterior; a synthetic stationary Forward+ rotor-frame check passed, but the reported strobe has not been reproduced during real flight.

Player vehicle exits move clear before restoring collision on the next physics frame; the side offset accounts for wider vehicles. Exit positions are not checked for surrounding obstructions, and exiting airborne can cause a fall.

Offline NPCs can board same-team vehicles as invisible passengers and military AI with distant assigned objectives can drive eligible ground vehicles directly toward them. Drivers leave on arrival or after getting stuck; there is no pathfinding, seated animation, passenger firing or seat selection. AI boarding is disabled in network matches, and vehicles/seats/damage are not network authoritative. Player/NPC bodies persist until manager/mode cleanup; they are static, not ragdolls, and may accumulate in long sessions. Managed wrecks persist until cleanup or FIFO eviction above 12. KC buildings have partial local explosion damage; distance streaming can hide building chunks. See `godot/README.md` for capacity, ejection and test limitations.

The native port exposes drivable vehicle classes and Battlefield/arena vehicle setup. Ground vehicles include tactical cars/trucks and armored vehicles; aircraft and helicopter systems are represented across vehicle, camera, HUD, and audio infrastructure.

Full fixed-wing flight combat and missile lock/countermeasure loops remain future or partial. Ground vehicle HP tiers, directional armor, track damage and repair are implemented and covered by `menu_and_launch_check.gd` (see §9). Aircraft have health/damage handling, but not a verified full aircraft damage model.

## 7. HUD and Presentation

The visual style is low-poly realistic with high-contrast tactical information.

### 7.1 Infantry HUD

- Heading compass (`N..NW  deg°`) and objective markers
- Real downtown Kansas City or Battlefield minimap (jammed during EW Blackout)
- Stance, camera, flashlight, grenade, and optic/zoom status
- Weapon name and ammunition counter
- Capture-sector, ticket, TDM/CTF score, Base Defense wave/Core HP, and ENet peer feedback
- Hitmarkers, directional incoming-damage labels and screen-edge arc plus red vignette; bullet direction uses launch position and blast direction uses explosion position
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

**Godot character model (partial):** The player, NPCs, remote peers and bodies share `godot/assets/chars/Nicholas_Beighley.glb`. Its skeleton follows the existing procedural poses and IK, not the GLB's walking/running clips. Third-person held hands point along the weapon and walking/running knees bend more; foot placement remains approximate. First-person arms use the character's skinned mesh with procedural weapon and knife poses; the GLB has no finger bones, so hands cannot close around equipment and may intersect it. Third-person weapons have been refitted and the character mesh bounds enlarged for close cameras. Character appearance options are disabled and faction/armor outfits are not shown; armor bonuses still apply. Static poses were rendered and headlessly checked, not fully playtested. Later characters require compatible bones, skin layout, proportions, rest pose and orientation or further retargeting.

The broader design includes:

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

Godot `vehicle.gd` implements `1000 / 500 / 250 HP` tiers for tanks, armored vehicles and light vehicles. Front/side/rear damage multipliers (`0.55x / 1.0x / 1.65x`) and track damage slowing to `40%` apply to tank and armored kinds; `repair()` restores health and track HP. `menu_and_launch_check.gd` verifies tank armor and repair behavior. APS, repair-torch equipment and a player repair interaction remain pending.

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
- Complete landmark contracts (reach the site, clear hostiles, and receive a cash reward); recovery-objective gameplay is not implemented.
- Purchase or collect street equipment (**legacy/planned for Godot**: vendors and stashes are not ported).
- Switch between civilian roleplay and Battlefield loadouts.
- Enter landmarks and interiors (**legacy/planned for Godot**; most Godot landmarks are exterior geometry).
- Use the weather/time-of-day, flashlight, NVG, or vehicle systems.
- Join multiplayer sessions or continue a local campaign save.

## 12. Backlog and Next Implementation Targets

- [x] Finish cover transitions when entering/leaving crouch, aiming, or firing (Godot `player.gd`: contextual `0.5`–`1.5m` cover, tucked vs peek, crouch-bandage, verified in `tactical_infantry_check.gd`).
- [ ] Validate lean wall collision consistently across both implementations (Godot `compute_allowed_lean()` + `0.42` camera offset and ENet lean sync have headless coverage; browser parity not verified here).
- [x] Add and document tests for cover hit heights and lean camera offsets (`godot/tests/tactical_infantry_check.gd`).
- [ ] Finish complete Act II and Act III campaign scenes.
- [ ] Finish fixed-wing flight control and lock-on loops.
- [x] Implement baseline vehicle HP tiers, tank/armored directional armor, track damage and repair (`vehicle.gd`, covered by `menu_and_launch_check.gd`).
- [ ] Add APS, vehicle smoke systems and a player repair interaction; these remain pending.
- [ ] Complete faction progression and unlock economy (plus Freeroam vendors/stashes; `user://` campaign checkpoint & profile persistence are now implemented).
- [x] Expand map roster: Kansas City (`kc_downtown`/`gtb`/`heartland`), Eastern Europe (`crossroads`, `kharkiv`), Pacific (`guam`, `yellow_sea`), Arctic/Maritime (`north_sea`, `quarry`).
- [x] Expand AI doctrine differences and squad tactics in Godot (`npc_actor.gd` implements `coalition`/`dprk`/`russia`/`pla` doctrines, suppression offset movement, and wounded crouching; verified in `menu_and_launch_check.gd`).
- [ ] Complete map and match-mode verification: existing checks sample the maps and local modes but do not cover the full combination matrix or replicated objective outcomes.
- [ ] Port proximity voice chat to Godot; it remains a legacy browser feature and is not implemented in `MultiplayerManager`.

## 13. Destruction, cover materials and carried equipment

- **Building destruction — implemented, partial (Godot 4.0):** KC explosions, tagged heavy rounds and vehicle impacts damage a 2 x 3 x 2 grid with deferred matching collision and at most eight of twelve sections removed. At most 32 affected buildings per world; 512 body/roof instances, 384 extra colliders, 32 persistent visual rubble boxes, and a 48-piece temporary visual debris pool. Chunk culling hides damage but does not unload it. Other maps/landmarks, saves and networking are not supported. The 30-blast headless stress check verifies caps, not rendered frame rate.
- **Vehicle destruction — implemented, partial (Godot 4.0):** normal-speed, mass-scaled building impacts hurt vehicles and buildings; fast aircraft crash into a wreck with existing explosion FX. Tank/car/heli/jet wreck variants use three shared-material primitives, retain an approximate vehicle box collider, emit three visual fragments into a separate 48-piece pool, and have 12-second fire/smoke. The vehicle manager caps wrecks at 12 and evicts the oldest; the projectile system caps live explosion/impact/trail FX at 192, including four explosion lights and 48 trail puffs. It skips trails first and smoke next under pressure, and skips trails and explosion visuals beyond 180 m from the active camera or player fallback; gameplay damage, sound and shake remain independent. Other effects and player/NPC bodies are not covered. State is not network-authoritative. Interactive appearance and target-hardware performance remain unverified.
- **Light cover — partial (Godot):** `surface_type` collider metadata defines wood, sheet metal, drywall, glass, foliage and sandbags versus impenetrable concrete, brick and steel. One layer at most, maximum `0.48m` along the ray; weapon penetration, FMJ, material resistance and measured thickness affect whether it passes and remaining damage/speed. Known editor objects and downtown building bodies are tagged; untagged static bodies retain the old generic thin-wall behavior for compatibility, so material coverage is incomplete. Impact colors vary by surface; only glass has a distinct sound (other surfaces share the existing metal impact). The same projectile path serves NPCs and players, but NPC LOS still prevents intentional firing through cover. Remote hit damage includes penetration falloff; world/destruction synchronization is not implemented. Reverse-ray exit detection conservatively fails when another collider blocks the probe. `light_cover_check` covers representative physics cases; `tactical_infantry_check` covers a target behind an untagged thin wall.
- **NPC melee — partial (Godot):** active armed NPCs (outside hold/insertion states) within 2.2 m and line of sight draw the chest knife, strike using the shared 55-damage melee helper, then re-sheath; strike-time range and line of sight are checked. NPC decisions and melee effects are not network-authoritative. `npc_melee_check.gd` checks the draw/strike/sheath sequence.
- **Holsters — implemented visual behavior, partial inventory (Godot):** the 3P rig reuses models for a hip sidearm, last-selected long gun on the back, and RPG or drone on the back; a drawn RPG leaves the holster while the drone remains stowed until launch. Military/militia rigs have a chest utility pouch, and the player grenade count drives a chest grenade model; NPC military/militia rigs show a grenade prop, but do not simulate grenade inventory/use. Switching weapons blends the 3P model between carry and hand positions over `0.22s`, alongside the existing held-weapon scale blend. Player slots remain the available weapon pool rather than a separately managed inventory. Remote finish/attachment flags, generic optic overlay and armor presets have headless ENet coverage; grenade counts are not replicated. First-person character equipment display and subjective visual fit remain unverified. `holster_check.gd` and `holster_visibility_check.gd` cover rig state and visibility.

**Godot/legacy audit:** status statements in this document were checked against the Godot source and the cited tests in this pass; all Godot behavior is distinguished from legacy Three.js-only or aspirational behavior above. This is a source/test audit, not a claim that every visual detail, platform, complete map × mode × ruleset combination, or networked outcome received interactive verification. The requested headless suite and any renderer-only limitations are recorded in `godot/README.md`.
