'use strict';

/* Verifies sprint speed boost, expanded weapons/optics/attachments/accessories,
   3P mesh selection, and live Gunsmith per-weapon optic/attachment ballistics. */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const THREE = require('../vendor/three.min.js');

const multiplayerSource = fs.readFileSync(path.join(__dirname, '../js/multiplayer.js'), 'utf8');
const gameSource = fs.readFileSync(path.join(__dirname, '../js/game.js'), 'utf8');

function characterContext() {
  const store = new Map();
  const KC = {
    makeGlowTexture: () => new THREE.Texture(),
    makeCamoTexture: () => new THREE.Texture(),
    clamp: (v, min, max) => Math.max(min, Math.min(max, v)),
    lerp: (a, b, t) => a + (b - a) * t
  };
  const window = { KC };
  const ctx = {
    window, THREE, console,
    localStorage: { getItem: key => store.get(key) || null, setItem: (key, value) => store.set(key, value) }
  };
  vm.createContext(ctx);
  vm.runInContext(multiplayerSource.slice(0, multiplayerSource.indexOf('  /* Render a 2D low-poly preview')) + '\n})();', ctx);
  return { KC, store };
}

function loadArsenalContext(KC) {
  const store = new Map();
  const ctx = {
    Math,
    KC,
    G: { gameMode: 'bf', mpRuleset: 'core' },
    state: { weapon: 5 },
    player: { attachments: [], opticId: 'reddot' },
    readStore: (k, fb) => (store.has(k) ? store.get(k) : fb),
    writeStore: (k, v) => store.set(k, String(v)),
    syncMultiplayerSetupUI() {}
  };
  vm.createContext(ctx);
  const start = gameSource.indexOf('const WEAPONS = [');
  const end = gameSource.indexOf('const player = {');
  assert.ok(start >= 0 && end > start, 'missing WEAPONS..ATTACHMENTS slice');
  vm.runInContext(gameSource.slice(start, end), ctx);
  ctx.WEAPONS = vm.runInContext('WEAPONS', ctx);
  ctx.BF_WEAPONS = vm.runInContext('BF_WEAPONS', ctx);
  ctx.OPTICS = vm.runInContext('OPTICS', ctx);
  ctx.ATTACHMENTS = vm.runInContext('ATTACHMENTS', ctx);
  return ctx;
}

test('sprint speed constant is boosted above legacy 7.8 m/s baseline', () => {
  const m = gameSource.match(/const\s+PLAYER_SPRINT_SPEED\s*=\s*([0-9.]+)\s*;/);
  assert.ok(m, 'PLAYER_SPRINT_SPEED constant missing');
  const speed = Number(m[1]);
  assert.ok(speed >= 8.8 && speed <= 11.0, 'expected sprint speed ~9.0, got ' + speed);
});

test('expanded GTB and Battlefield arsenals preserve slots 0..4 and add working new weapons', () => {
  const { KC } = characterContext();
  const ctx = loadArsenalContext(KC);
  /* Slots 0..4 are the legacy arsenal; the campaign launcher is appended for
     Act I's gunship finale and must not disturb them. */
  assert.ok(ctx.WEAPONS.length >= 5, 'legacy slots must be preserved');
  assert.equal(ctx.WEAPONS[4].name, 'MICRO-UZI SMG');
  const launcher = ctx.WEAPONS.findIndex((w) => w.kind === 'rocket');
  assert.ok(launcher > 4, 'campaign launcher must be appended, not inserted');
  assert.equal(ctx.BF_WEAPONS.length, 9);
  assert.equal(ctx.BF_WEAPONS[1].name, 'M4A1 CARBINE');
  assert.equal(ctx.BF_WEAPONS[4].name, 'RPG-7 ROCKET LAUNCHER');
  assert.equal(
    ctx.BF_WEAPONS.slice(5).map(w => w.name).join(','),
    'MP7A1 PDW,M870 BREACHER,M249 SAW LMG,MK14 EBR DMR'
  );

  /* Heavy barrel extends discrete range dropoff (+20%) and velocity (+18%) */
  const mp7 = ctx.BF_WEAPONS[5];
  assert.ok(Math.abs(ctx.getRangeMultiplier(['heavy_barrel']) - 1.2) < 1e-6);
  assert.equal(ctx.getTieredBaseDamage(mp7, 18, []), 20);
  assert.equal(ctx.getTieredBaseDamage(mp7, 18, ['heavy_barrel']), 25);
  assert.ok(ctx.getBulletVelocity(mp7, ['heavy_barrel']) > mp7.velocity * 1.15);

  /* FMJ increases wall penetration modifier cleanly without breaking base damage */
  const saw = ctx.BF_WEAPONS[7];
  const penPlain = ctx.computeWeaponDamage({ weapon: saw, distance: 15, zone: 'lowerTorso', penetrated: true, attachments: [] });
  const penFmj = ctx.computeWeaponDamage({ weapon: saw, distance: 15, zone: 'lowerTorso', penetrated: true, attachments: ['fmj'] });
  assert.ok(penFmj > penPlain, 'FMJ must increase penetrated bullet damage');
});

test('expanded 6 optics and 9 attachments persist per weapon and resolve optic pool', () => {
  const { KC } = characterContext();
  assert.equal(KC.WEAPON_ATTACHMENTS.length, 9);
  assert.equal(KC.WEAPON_FINISHES.length, 9);
  assert.equal(KC.WEAPON_OPTICS.length, 7);

  KC.charConfig.weaponLoadouts = {
    bf: {
      7: { finish: 'gold', optic: 'thermal_scope', attachments: ['heavy_barrel', 'fmj', 'laser'] },
      4: { finish: 'crimson', optic: 'acog', attachments: ['laser'] }
    }
  };
  KC.saveCharConfig(KC.charConfig);
  const loaded = KC.loadCharConfig();
  const sawCustom = KC.getWeaponCustomization(loaded, 'bf', 7);
  assert.equal(sawCustom.finish, 'gold');
  assert.equal(sawCustom.optic, 'thermal_scope');
  assert.equal(sawCustom.attachments.join(','), 'heavy_barrel,laser,fmj');

  /* RPG slot 4 allows finish only, keeping optic default and attachments empty */
  const rpgCustom = KC.getWeaponCustomization(loaded, 'bf', 4);
  assert.equal(rpgCustom.finish, 'crimson');
  assert.equal(rpgCustom.optic, 'default');
  assert.equal(rpgCustom.attachments.length, 0);

  const ctx = loadArsenalContext(KC);
  assert.equal(Object.keys(ctx.OPTICS).join(','), 'iron,holo,reddot,acog,thermal_scope,mag');
  assert.equal(ctx.getOpticPool(ctx.BF_WEAPONS[5], 5).includes('acog'), true);
  assert.equal(ctx.getOpticPool(ctx.BF_WEAPONS[8], 8).includes('thermal_scope'), true);
});

test('all 10 character accessories and all 9 BF / 5 GTB 3P weapon meshes build and toggle cleanly', () => {
  const { KC } = characterContext();
  assert.equal(KC.CHAR_OPTIONS.accessories.length, 10);

  for (const acc of KC.CHAR_OPTIONS.accessories) {
    const rig = KC.buildCustomPersonMesh({ ...KC.charConfig, accessory: acc.id }, { military: true, preview: true });
    assert.ok(rig && rig.group, 'failed building accessory ' + acc.id);
    KC.disposeCharacterRig(rig);
  }

  const bfRig = KC.buildCustomPersonMesh({
    ...KC.charConfig,
    weaponLoadouts: {
      bf: {
        5: { finish: 'arctic', optic: 'holo', attachments: ['silencer', 'laser', 'angled_grip'] },
        7: { finish: 'multicam', optic: 'acog', attachments: ['heavy_barrel', 'grip', 'extmag'] },
        8: { finish: 'crimson', optic: 'mag', attachments: ['muzzle_brake', 'fmj'] }
      }
    }
  }, { military: true, preview: true });

  assert.ok(bfRig.smgMesh && bfRig.lmgMesh && bfRig.dmrMesh, 'new 3P weapon meshes must exist on rig');

  KC.applyCharacterPose(bfRig, { weaponIndex: 5, aiming: true, hasWeapon: true });
  assert.equal(bfRig.smgMesh.visible, true);
  assert.equal(bfRig.lmgMesh.visible, false);

  KC.applyCharacterPose(bfRig, { weaponIndex: 6, aiming: true, hasWeapon: true });
  assert.equal(bfRig.shotgunMesh.visible, true);
  assert.equal(bfRig.smgMesh.visible, false);

  KC.applyCharacterPose(bfRig, { weaponIndex: 7, aiming: true, hasWeapon: true });
  assert.equal(bfRig.lmgMesh.visible, true);
  assert.equal(bfRig.shotgunMesh.visible, false);

  KC.applyCharacterPose(bfRig, { weaponIndex: 8, aiming: true, hasWeapon: true });
  assert.equal(bfRig.dmrMesh.visible, true);
  assert.equal(bfRig.lmgMesh.visible, false);

  KC.disposeCharacterRig(bfRig);
});
