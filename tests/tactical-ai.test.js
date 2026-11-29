'use strict';

/* Tests coordinated NPC fireteam tactics:
   - Bounding overwatch role assignment (base_of_fire vs maneuver + boundParity swap + wounded cover_retreat)
   - Fireteam contact sharing & expiry in updateSquadTactics
   - Smart cover reservation (no teammate stacking), advance cover closer to threat, flank cover laterally
   - Targeted suppression (suppressTeamNear pins opposing team only & drives exposed troops into seeking_cover) */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const THREE = require('../vendor/three.min.js');

const gameSource = fs.readFileSync(path.join(__dirname, '../js/game.js'), 'utf8');

function loadFireteamBoard() {
  const ctx = {
    Math,
    gameTime: 10,
    G: { gameMode: 'bf' },
    KC: { WORLD_LIMIT: 260 },
    city: null,
    bfZones: [{ x: 0, z: 0, owner: 'neutral' }],
    mpMatch: { mode: 'tdm', tdm: {}, ew: { active: false }, ctf: {}, defense: {} },
    allies: [],
    thugs: [],
    dist2: (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz)
  };
  vm.createContext(ctx);
  const start = gameSource.indexOf('const squadBoard = Object.create(null);');
  const end = gameSource.indexOf('const bfZones = [];', start);
  assert.ok(start >= 0 && end > start, 'missing squadBoard slice');
  vm.runInContext(gameSource.slice(start, end), ctx);
  return ctx;
}

function loadCoverAndSuppression(colliders = []) {
  const allies = [];
  const thugs = [];
  const ctx = {
    THREE,
    Math,
    G: { gameMode: 'bf', mode: 'playing' },
    KC: { WORLD_LIMIT: 260 },
    activeVehicle: null,
    player: { pos: { x: 0, z: 100 }, shake: 0 },
    city: {
      getNearbyColliders: (px, pz, r) => colliders.filter((c) => Math.hypot(c.x - px, c.z - pz) <= r + 4)
    },
    cars: [],
    allies,
    thugs,
    cops: [],
    dist2: (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz),
    collidesCircle: (x, z, r) => colliders.some((c) => Math.abs(x - c.x) < c.w * 0.5 + r && Math.abs(z - c.z) < c.d * 0.5 + r),
    hasLineOfSight: () => true
  };
  vm.createContext(ctx);
  const start = gameSource.indexOf('function findCoverPosition(');
  const end = gameSource.indexOf('/* ---------------- Pedestrians', start);
  assert.ok(start >= 0 && end > start, 'missing findCoverPosition..suppressNearbyHostiles slice');
  vm.runInContext(gameSource.slice(start, end), ctx);
  return ctx;
}

test('assignFireteamRole divides fireteams into base_of_fire, maneuver, and wounded cover_retreat', () => {
  const ctx = loadFireteamBoard();
  const ft = ctx.getFireteam('player', 0);

  assert.equal(ctx.assignFireteamRole({ tacticalRole: 'marksman', hp: 100, maxHp: 100, magAmmo: 12 }, ft), 'base_of_fire');
  assert.equal(ctx.assignFireteamRole({ tacticalRole: 'defender', hp: 100, maxHp: 100, magAmmo: 12 }, ft), 'base_of_fire');
  assert.equal(ctx.assignFireteamRole({ tacticalRole: 'flanker', hp: 100, maxHp: 100, magAmmo: 12 }, ft), 'maneuver');

  const assaulter0 = { tacticalRole: 'assaulter', squadId: 0, hp: 100, maxHp: 100, magAmmo: 12 };
  const assaulter1 = { tacticalRole: 'assaulter', squadId: 1, hp: 100, maxHp: 100, magAmmo: 12 };
  assert.equal(ctx.assignFireteamRole(assaulter0, ft), 'base_of_fire');
  assert.equal(ctx.assignFireteamRole(assaulter1, ft), 'maneuver');

  /* Bounding parity flip swaps overwatch vs bounding elements */
  ft.phaseTimer = 0.05;
  ctx.updateSquadTactics(0.1, 10);
  assert.equal(ft.boundParity, 1);
  assert.equal(ctx.assignFireteamRole(assaulter0, ft), 'maneuver');
  assert.equal(ctx.assignFireteamRole(assaulter1, ft), 'base_of_fire');

  /* Wounded or out-of-ammo retreats to cover first */
  assert.equal(ctx.assignFireteamRole({ tacticalRole: 'flanker', hp: 35, maxHp: 100, magAmmo: 10 }, ft), 'cover_retreat');
  assert.equal(ctx.assignFireteamRole({ tacticalRole: 'assaulter', hp: 100, maxHp: 100, magAmmo: 1 }, ft), 'cover_retreat');
});

test('fireteam contacts share across sibling squads and expire after 6 seconds', () => {
  const ctx = loadFireteamBoard();
  const ft0 = ctx.getFireteam('player', 0);
  const ft1 = ctx.getFireteam('player', 1);
  ctx.allies.push({ alive: true, squadId: 0, aiState: 'suppressing' });
  ctx.allies.push({ alive: true, squadId: 3, aiState: 'patrol' });

  ctx.reportFireteamContact('player', 0, 22, -18, 1.2, null, 10);
  assert.equal(ft0.contact.x, 22);
  assert.equal(ft1.contact.x, 22);
  assert.equal(ft1.contact.relayed, true);

  ctx.updateSquadTactics(0.1, 12);
  assert.equal(ft0.suppressingCount, 1);
  assert.equal(ft0.memberCount, 1);
  assert.ok(ft0.contact, 'contact must remain active at +2s');

  ctx.updateSquadTactics(0.1, 16.5);
  assert.equal(ft0.contact, null, 'contact must expire past 6s');
  assert.equal(ft1.contact, null);
});

test('findCoverPosition reserves occupied spots and respects advance/flank bounding modes', () => {
  const colliders = [
    { active: true, tag: 'cover', x: -2, z: 12, w: 3, d: 1.5 },
    { active: true, tag: 'cover', x: 4, z: 2, w: 3, d: 1.5 },
    { active: true, tag: 'cover', x: 14, z: 6, w: 3, d: 1.5 }
  ];
  const ctx = loadCoverAndSuppression(colliders);
  const a0 = { type: 'ally', group: { position: { x: 0, z: 18 } }, flankSign: 1 };
  const a1 = { type: 'ally', group: { position: { x: 0, z: 18 } }, flankSign: 1 };

  /* Threat is north at (0, -25). a0 reserves closest defensive cover at (x=-2, z=12) */
  const c0 = ctx.findCoverPosition(a0, 0, -25, { mode: 'defend', teammates: [a0, a1] });
  assert.ok(c0 && Math.hypot(c0.x - (-2), c0.z - 13.7) < 3.0);
  a0.coverPos = c0;

  /* a1 should avoid stacking on a0's spot and spread to another cover position */
  const c1 = ctx.findCoverPosition(a1, 0, -25, { mode: 'defend', teammates: [a0, a1] });
  assert.ok(c1);
  assert.ok(Math.hypot(c1.x - c0.x, c1.z - c0.z) >= 2.4, 'teammates must spread across separate cover slots');

  /* Advancing bound chooses forward cover closer to threat (z=2..6 vs z=12) */
  const adv = ctx.findCoverPosition(a1, 0, -25, { mode: 'advance', teammates: [a1] });
  assert.ok(adv && adv.z < 10, 'advance mode must choose forward cover closer to threat, got z=' + adv?.z);

  /* Flanking bound chooses right-hand lateral cover when flankSign = 1 */
  const flk = ctx.findCoverPosition(a1, 0, -25, { mode: 'flank', flankSign: 1, teammates: [a1] });
  assert.ok(flk && flk.x > 6, 'flankSign=1 must prefer lateral right cover, got x=' + flk?.x);
});

test('suppressTeamNear suppresses only the opposing team and drives exposed targets to cover', () => {
  const colliders = [{ active: true, tag: 'cover', x: 6, z: 4, w: 3, d: 1.5 }];
  const ctx = loadCoverAndSuppression(colliders);
  const enemy = { alive: true, type: 'thug', aiState: 'aiming', crouching: false, suppressedTimer: 0, flinchTimer: 0, group: { position: { x: 2, z: 0 } } };
  const friendly = { alive: true, type: 'ally', aiState: 'aiming', crouching: false, suppressedTimer: 0, flinchTimer: 0, group: { position: { x: 2, z: 1 } } };
  ctx.thugs.push(enemy);
  ctx.allies.push(friendly);

  ctx.suppressTeamNear('enemy', 2.5, 0.2, 2, -25, 8.5);
  assert.ok(enemy.suppressedTimer >= 2.0, 'opposing enemy must be suppressed');
  assert.equal(enemy.aiState, 'seeking_cover', 'exposed enemy near cover must sprint into cover');
  assert.ok(enemy.coverPos, 'enemy must pick cover position');
  assert.equal(friendly.suppressedTimer, 0, 'ally must NOT be suppressed by friendly fire');
  assert.equal(friendly.aiState, 'aiming');
});
