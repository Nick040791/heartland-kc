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

- **Freeroam / open-world:** Explore Kansas City, run roleplay contracts, customize a character, enter vehicles, collect stashes, use vendors, and equip street weapons.
- **Single-player campaign:** Act I: *Shattered Grid* is staged in Kansas City. The campaign uses mission scenes, objectives, dialogue, checkpoints, and death rewind.
- **Battlefield multiplayer:** Conquest and other battlefield rules use Kansas City or theatre maps, AI squads, capture sectors, vehicles, and faction/team presentation.
- **Arena multiplayer:** Tactical arena maps provide smaller infantry and combined-arms sessions.
- **Air/vehicle content:** Battlefield and arena worlds support drivable ground vehicles and some aircraft/vehicle systems. The browser implementation is vehicle-oriented rather than a fully finished fixed-wing flight product.

### 1.2 Supported platforms and multiplayer

- Browser controls support mouse and keyboard plus gamepad input.
- Multiplayer supports a Node/WebSocket host, WebRTC/P2P fallback, LAN, public tunnels, and static-hosted peer session discovery.
- Proximity voice chat is integrated with the multiplayer transport.
- Multiplayer state synchronizes player position, stance, aiming/firing, lean, vehicle state, health, and match objectives through the browser networking layer.

### 1.3 Current weapons and equipment

The browser implementation has separate street and Battlefield weapon pools. Battlefield loadouts include assault rifles, pistols, rocket launchers, SMGs, shotguns, LMGs, DMRs, attachments, grenades, and field equipment. The player can draw, holster, reload, aim down sights, switch optics, inspect attachments, and use melee or a flashlight.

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
- Hard cover is checked for shrapnel, explosions, and gunfire line of sight.
- The player can crouch and bandage while in cover.
- AI troops seek nearby hard cover, duck in cover, peek out to attack, and bound from cover to cover.
- Vehicles serve as hard cover and are included in player and AI cover selection.

### 2.2 Lean

Lean is independent of the cover state and does not require cover. The player can lean left or right at any supported stance.

- **Keyboard:** `Q` leans left and `E` leans right.
- **Gamepad:** the lean buttons are bound to the shoulder button inputs.
- Lean has a smoothed range of `-1` (left) to `+1` (right).
- Lean moves the camera sideways by up to 0.42 units.
- Lean applies a small camera roll and weapon cant to communicate the exposed position.
- Lean is blocked when the intended lean position would collide with a wall or solid surface.
- The standing/crouching/prone stance system remains active while leaning.
- Multiplayer sends the smoothed lean value to peers for 1P/3P animation synchronization.

`E` is also the default interact key in some states. It retains interaction behavior unless the player is currently aiming, in which case it is prioritized for leaning. Lean left/right HUD status appears as `LEAN L` or `LEAN R`.

### 2.3 Stances

- **Crouch:** tap C/Ctrl on keyboard or the crouch gamepad button. A tap from standing enters crouch; a tap while crouched returns to standing.
- **Prone:** hold crouch for approximately 0.34 seconds while starting from standing or crouch.
- **Stand:** from prone, press crouch once to step to crouch; hold longer to stand.
- **Slide:** sprint at sufficient speed and tap crouch to initiate a timed tactical slide.
- **Jump / vault:** jump over qualifying low obstacles or stand up after crouching.
- **Prone movement:** slow movement and a lower eye/body profile.

Stance changes affect movement speed, eye height, weapon spread, recoil, AI hit chance, and player hit-height calculation.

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
- The browser HUD tracks tickets, sector ownership, capture state, minimap indicators, team status, and reinforcements.

### 5.2 Additional modes

The UI and match configuration include Conquest, Team Deathmatch, Capture the Flag, and Base Defense. These modes are implemented through the browser match/mode state and should be tracked by their live behavior as the living implementation is expanded.

### 5.3 Multiplayer fidelity

Peers synchronize:

- Position and movement
- Camera mode
- Crouch/prone/slide state
- Cover state
- Lean state
- Aim/firing/reload state
- Health and respawn state
- Vehicle and weapon state where applicable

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

- Compass/objective markers
- Real downtown Kansas City or Battlefield minimap
- Stance, camera, flashlight, and zoom status
- Weapon silhouette, ammunition, attachments, and fire mode
- Capture-sector and ticket feedback
- Hitmarkers and directional damage indicators
- Hardcore presentation should remove nonessential HUD elements

### 7.2 Stance/status presentation

The status pill reflects the current stance and camera mode:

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

- MBT: 1,000 HP
- IFV: 500 HP
- Light tactical/MRAP: 250 HP

Directional armor, track damage, turret damage, APS, smoke, repair, and repair-torch roles are intended systems. Implemented/verified behavior should be recorded here only after its browser or Godot runtime is tested.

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
- Drive or enter vehicles.
- Complete roleplay contracts and recoveries.
- Purchase or collect street equipment.
- Switch between civilian roleplay and Battlefield loadouts.
- Enter landmarks and interiors.
- Use the weather/time-of-day, flashlight, NVG, or vehicle systems.
- Join multiplayer sessions or continue a local campaign save.

## 12. Backlog and Next Implementation Targets

- [ ] Finish cover transitions when entering/leaving crouch, aiming, or firing.
- [ ] Validate lean wall collision consistently across both browser and Godot implementations.
- [ ] Add and document tests for cover hit heights and lean camera offsets.
- [ ] Finish complete Act II and Act III campaign scenes.
- [ ] Finish fixed-wing flight control and lock-on loops.
- [ ] Finish directional vehicle armor and repair/subsystem damage.
- [ ] Complete faction progression and unlock economy.
- [ ] Expand map roster: Kansas City, Eastern Europe, Pacific, Arctic.
- [ ] Expand AI doctrine differences and squad tactics.
- [ ] Finalize map and match-mode verification in automated tests.
