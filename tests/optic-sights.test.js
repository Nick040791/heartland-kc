'use strict';

/* First-person sights must be hollow: the frame is geometry, but the aperture holds only
   transparent glass plus a reticle dot, and the dot must sit on the camera axis when aiming. */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const THREE = require('../vendor/three.min.js');

const source = fs.readFileSync(path.join(__dirname, '../js/game.js'), 'utf8');

function canvasStub() {
  const gradient = { addColorStop() {} };
  const ctx = {
    fillStyle: '', strokeStyle: '', font: '', textAlign: '', textBaseline: '',
    fillRect() {}, strokeRect() {}, clearRect() {}, fillText() {}, beginPath() {},
    moveTo() {}, lineTo() {}, stroke() {}, fill() {}, arc() {},
    createRadialGradient: () => gradient, createLinearGradient: () => gradient,
    getImageData: () => ({ data: new Uint8ClampedArray(4) }),
    putImageData() {}
  };
  return { width: 1, height: 1, getContext: () => ctx, style: {} };
}

function loadViewmodels() {
  const ctx = {
    THREE,
    console,
    window: { innerWidth: 1600, innerHeight: 900, devicePixelRatio: 1 },
    document: { createElement: () => canvasStub(), querySelector: () => null },
    FX_GLOW_TEX: new THREE.Texture(),
    G: { gameMode: 'gtb' },
    state: { ammo: [1, 1, 1, 1, 1] },
    weaponRoot: new THREE.Group(),
    cinematic: { active: false },
    KC: { makeGlowTexture: () => new THREE.Texture() }
  };
  vm.createContext(ctx);
  const start = source.indexOf('const weaponScene = new THREE.Scene();');
  const end = source.indexOf('function setupWeapons()');
  vm.runInContext(
    source.slice(start, end) + '\nthis.builders = { buildPistolView, buildRifleView, buildShotgunView, buildSniperView,' +
    ' buildBattlefieldPistolView, buildBattlefieldM4View, buildBattlefieldAKView, buildBattlefieldRPGView,' +
    ' buildBattlefieldSMGView, buildBattlefieldShotgunView, buildBattlefieldLMGView, buildBattlefieldDMRView,' +
    ' buildOpticSight, buildOpticScope, makeBattlefieldCamoTexture };',
    ctx
  );
  return ctx;
}

function apertureMeshes(sight) {
  const frame = [];
  const glass = [];
  const dots = [];
  sight.traverse(object => {
    if (object.isSprite) { dots.push(object); return; }
    if (!object.isMesh) return;
    const transparent = !!object.material.transparent;
    const geometry = object.geometry.type;
    if (!transparent && geometry === 'TorusGeometry') frame.push(object);
    else if (transparent) glass.push(object);
  });
  return { frame, glass, dots };
}

test('every first-person weapon sight is hollow glass with a reticle dot', () => {
  const ctx = loadViewmodels();
  const B = ctx.builders;
  const camo = B.makeBattlefieldCamoTexture();
  const views = [
    ['gtb pistol', B.buildPistolView()],
    ['gtb carbine', B.buildRifleView()],
    ['gtb shotgun', B.buildShotgunView()],
    ['sniper', B.buildSniperView()],
    ['bf pistol', B.buildBattlefieldPistolView(camo)],
    ['bf carbine', B.buildBattlefieldM4View(camo)],
    ['bf rifle', B.buildBattlefieldAKView(camo)],
    ['bf smg', B.buildBattlefieldSMGView(camo)],
    ['bf shotgun', B.buildBattlefieldShotgunView(camo)],
    ['bf lmg', B.buildBattlefieldLMGView(camo)],
    ['bf dmr', B.buildBattlefieldDMRView(camo)]
  ];
  for (const [name, view] of views) {
    const sight = view.sight;
    assert.ok(sight, name + ' needs a 3D sight');
    const { frame, glass, dots } = apertureMeshes(sight);
    assert.ok(frame.length >= 1, name + ' needs an open frame');
    assert.ok(glass.length >= 1, name + ' needs a lens');
    assert.equal(dots.length, 1, name + ' needs exactly one reticle dot');
    for (const lens of glass) {
      assert.ok(lens.material.transparent, name + ' lens must be transparent');
      assert.ok(lens.material.opacity <= 0.2, name + ' lens must be nearly clear');
    }
    /* Nothing opaque may sit in the middle of the aperture: shoot a ray down the bore and
       require every hit to be the see-through lens rather than frame geometry. This is the
       property that was broken when the optic was a solid box. */
    sight.updateMatrixWorld(true);
    /* Probe only the solid meshes: sprites need a camera to raycast. The ray starts at the
       optical centre of the aperture and runs down the sight's own axis, which is the line of
       sight the player looks down. */
    const solid = [];
    sight.traverse(object => {
      if (!object.isMesh) return;
      if (object.material.transparent) return;
      object.updateMatrixWorld(true);
      solid.push(object);
    });
    const origin = new THREE.Vector3();
    sight.getWorldPosition(origin);
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(sight.getWorldQuaternion(new THREE.Quaternion()));
    const raycaster = new THREE.Raycaster(origin, forward, 0, 2);
    const blockers = raycaster.intersectObjects(solid, false);
    assert.equal(blockers.length, 0, name + ' blocks the centre of the sight picture');
  }
});

test('aiming down the sights puts the reticle dot on the camera axis', () => {
  const ctx = loadViewmodels();
  const B = ctx.builders;
  const camera = new THREE.PerspectiveCamera(58, 1600 / 900, 0.01, 5);
  camera.updateMatrixWorld();
  const camo = B.makeBattlefieldCamoTexture();
  const views = [
    ['gtb pistol', B.buildPistolView()],
    ['gtb carbine', B.buildRifleView()],
    ['gtb shotgun', B.buildShotgunView()],
    ['sniper', B.buildSniperView()],
    ['bf pistol', B.buildBattlefieldPistolView(camo)],
    ['bf carbine', B.buildBattlefieldM4View(camo)],
    ['bf rifle', B.buildBattlefieldAKView(camo)],
    ['bf smg', B.buildBattlefieldSMGView(camo)],
    ['bf shotgun', B.buildBattlefieldShotgunView(camo)],
    ['bf lmg', B.buildBattlefieldLMGView(camo)],
    ['bf dmr', B.buildBattlefieldDMRView(camo)]
  ];
  for (const [name, view] of views) {
    const ud = view.userData;
    view.position.copy(ud.adsPos);
    view.rotation.copy(ud.adsRot);
    view.updateMatrixWorld(true);
    const dot = view.sight.userData.dot;
    const world = new THREE.Vector3();
    dot.getWorldPosition(world);
    const projected = world.project(camera);
    assert.ok(Math.abs(projected.x) < 0.02, name + ' dot is off-centre horizontally: ' + projected.x.toFixed(3));
    assert.ok(Math.abs(projected.y) < 0.02, name + ' dot is off-centre vertically: ' + projected.y.toFixed(3));
  }
});

test('the scope attachment is an open tube with clear lenses', () => {
  const ctx = loadViewmodels();
  const scope = ctx.builders.buildOpticScope({ radius: 0.09, length: 0.3 });
  const openTube = [];
  const lenses = [];
  scope.traverse(object => {
    if (!object.isMesh) return;
    if (object.material.transparent) lenses.push(object);
    else if (object.geometry.type === 'CylinderGeometry' && object.geometry.parameters.openEnded) openTube.push(object);
  });
  assert.ok(openTube.length >= 1, 'scope tube must be open-ended so the view is unobstructed');
  assert.equal(lenses.length, 2, 'scope needs a clear front and rear lens');
  for (const lens of lenses) assert.ok(lens.material.opacity <= 0.2);
});

test('leaning while aiming keeps every 3D sight reticle locked on the camera axis', () => {
  const vmBuilders = loadViewmodels().builders;
  const camera = new THREE.PerspectiveCamera(58, 1600 / 900, 0.01, 5);
  camera.updateMatrixWorld();
  const camo = vmBuilders.makeBattlefieldCamoTexture();

  const gtbViews = [
    vmBuilders.buildPistolView(),
    vmBuilders.buildRifleView(),
    vmBuilders.buildShotgunView(),
    vmBuilders.buildSniperView()
  ];
  const bfViews = [
    vmBuilders.buildBattlefieldPistolView(camo),
    vmBuilders.buildBattlefieldM4View(camo),
    vmBuilders.buildBattlefieldAKView(camo),
    vmBuilders.buildBattlefieldSMGView(camo),
    vmBuilders.buildBattlefieldShotgunView(camo),
    vmBuilders.buildBattlefieldLMGView(camo),
    vmBuilders.buildBattlefieldDMRView(camo)
  ];
  const weaponRoot = new THREE.Group();
  for (const v of [...gtbViews, ...bfViews]) weaponRoot.add(v);

  const fnStart = source.indexOf('function updateWeaponView(dt)');
  const fnEnd = source.indexOf('\n/* ============================================================', fnStart);
  assert.ok(fnStart >= 0 && fnEnd > fnStart, 'missing updateWeaponView slice');

  const ctx = {
    THREE,
    Math,
    activeVehicle: null,
    hasNativeWeapons: () => false,
    G: { mode: 'playing', gameMode: 'gtb' },
    state: {
      weapon: 0,
      ammo: [12, 30, 8, 5, 1],
      recoilPitch: 0,
      recoilYaw: 0,
      reloading: false,
      reloadTimer: 0,
      firing: false,
      muzzleTimer: 0,
      weaponLowered: false,
      meleeTimer: 0
    },
    player: {
      cameraMode: '1p',
      climbing: false,
      aiming: true,
      adsBlend: 1,
      leanAmount: 0,
      vel: { x: 0, z: 0 },
      bobPhase: 0,
      sprintBlend: 0,
      equipBlend: 0,
      swayX: 0,
      swayY: 0,
      loweredBlend: 0
    },
    pointer: { aiming: false, firing: false },
    gamepadState: { vehAim: false, vehFire: false, sprint: false },
    isControlDown: () => false,
    cinematic: { active: false },
    weaponRoot,
    weaponGroups: gtbViews,
    battlefieldWeaponGroups: bfViews,
    getWeaponSpec: () => ({ recoil: 0.02, reload: 1.5, kind: 'rifle' }),
    getOptic: () => ({ overlay: 'sight', reticle: 'dot' }),
    weaponHasScope: () => false,
    $: () => null,
    gameTime: 0,
    clamp: (v, lo, hi) => Math.max(lo, Math.min(hi, v)),
    lerp: (a, b, t) => a + (b - a) * t,
    rand: (lo, hi) => (lo + hi) * 0.5
  };
  vm.createContext(ctx);
  vm.runInContext(source.slice(fnStart, fnEnd), ctx);

  const cases = [
    ['gtb', 0, 'gtb pistol', gtbViews[0]],
    ['gtb', 1, 'gtb carbine', gtbViews[1]],
    ['gtb', 2, 'gtb shotgun', gtbViews[2]],
    ['gtb', 3, 'sniper', gtbViews[3]],
    ['bf', 0, 'bf pistol', bfViews[0]],
    ['bf', 1, 'bf carbine', bfViews[1]],
    ['bf', 2, 'bf rifle', bfViews[2]],
    ['bf', 3, 'bf smg', bfViews[3]],
    ['bf', 4, 'bf shotgun', bfViews[4]],
    ['bf', 5, 'bf lmg', bfViews[5]],
    ['bf', 6, 'bf dmr', bfViews[6]]
  ];

  for (const [mode, idx, name, view] of cases) {
    ctx.G.gameMode = mode;
    ctx.state.weapon = idx;
    ctx.player.aiming = true;
    ctx.player.adsBlend = 1;
    for (const lean of [-1, 0, 1]) {
      ctx.player.leanAmount = lean;
      ctx.updateWeaponView(0);
      weaponRoot.updateMatrixWorld(true);
      if (lean === 1) assert.ok(weaponRoot.rotation.z < -0.1, name + ' right lean should cant weaponRoot clockwise');
      else if (lean === -1) assert.ok(weaponRoot.rotation.z > 0.1, name + ' left lean should cant weaponRoot counter-clockwise');
      else assert.ok(Math.abs(weaponRoot.rotation.z) < 1e-6, name + ' center lean should leave weaponRoot level');

      const dot = view.sight.userData.dot;
      const world = new THREE.Vector3();
      dot.getWorldPosition(world);
      const projected = world.project(camera);
      assert.ok(Math.abs(projected.x) < 0.02, `${name} lean=${lean} dot off-centre horizontally: ${projected.x.toFixed(3)}`);
      assert.ok(Math.abs(projected.y) < 0.02, `${name} lean=${lean} dot off-centre vertically: ${projected.y.toFixed(3)}`);
    }

    /* Hip-fire keeps lean offset/tilt on the gun while leaving weaponRoot unrotated */
    ctx.player.aiming = false;
    ctx.player.adsBlend = 0;
    ctx.player.leanAmount = 1;
    ctx.updateWeaponView(0);
    assert.ok(Math.abs(weaponRoot.rotation.z) < 1e-6, name + ' hip-fire should not rotate weaponRoot');
    assert.ok(view.position.x > view.userData.basePos.x + 0.02, name + ' hip-fire should still keep lean shift');
    assert.ok(view.rotation.z < view.userData.baseRot.z - 0.1, name + ' hip-fire should still keep lean tilt');
  }
});

test('weapon viewmodels are stoutly proportioned relative to their sights', () => {
  const B = loadViewmodels().builders;
  const camo = B.makeBattlefieldCamoTexture();
  const views = [
    ['gtb pistol', B.buildPistolView()],
    ['gtb carbine', B.buildRifleView()],
    ['gtb shotgun', B.buildShotgunView()],
    ['sniper', B.buildSniperView()],
    ['bf pistol', B.buildBattlefieldPistolView(camo)],
    ['bf carbine', B.buildBattlefieldM4View(camo)],
    ['bf rifle', B.buildBattlefieldAKView(camo)],
    ['bf smg', B.buildBattlefieldSMGView(camo)],
    ['bf shotgun', B.buildBattlefieldShotgunView(camo)],
    ['bf lmg', B.buildBattlefieldLMGView(camo)],
    ['bf dmr', B.buildBattlefieldDMRView(camo)]
  ];
  for (const [name, view] of views) {
    assert.ok(view.scale.x >= 0.64, `${name} viewmodel scale too small: ${view.scale.x}`);
    view.position.set(0, 0, 0);
    view.rotation.set(0, 0, 0);
    view.updateMatrixWorld(true);
    const bodyBox = new THREE.Box3();
    view.traverse((obj) => {
      if (!obj.isMesh) return;
      let p = obj;
      let insideSight = false;
      while (p) {
        if (p === view.sight) { insideSight = true; break; }
        p = p.parent;
      }
      if (!insideSight) bodyBox.expandByObject(obj);
    });
    const bodyWidth = bodyBox.max.x - bodyBox.min.x;
    const sightOuterWidth = (view.sight.userData.radius + 0.01) * 2 * view.scale.x;
    assert.ok(
      bodyWidth > sightOuterWidth,
      `${name} gun width (${bodyWidth.toFixed(3)}) must exceed sight outer diameter (${sightOuterWidth.toFixed(3)})`
    );
  }
});
