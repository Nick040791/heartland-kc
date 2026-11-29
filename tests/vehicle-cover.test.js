'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const THREE = require('../vendor/three.min.js');

const source = fs.readFileSync(path.join(__dirname, '../js/game.js'), 'utf8');
const code = source.slice(source.indexOf('const losRaycaster ='), source.indexOf('function headingToFace('));

test('vehicle hull blocks shots near its edge without blocking a shot from inside', () => {
  const car = { x: 0, z: 0, y: 0, heading: 0, halfW: 1, halfL: 2, group: { visible: true } };
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 4), new THREE.MeshBasicMaterial());
  mesh.position.y = 1;
  mesh.userData.car = car;
  mesh.updateMatrixWorld(true);
  const ctx = { THREE, city: { rayMeshes: [] }, carHitMeshes: [mesh] };
  vm.createContext(ctx);
  vm.runInContext(code, ctx);
  assert.equal(ctx.hasLineOfSight(new THREE.Vector3(-5, 1, 0), new THREE.Vector3(1.2, 1, 0)), false);
  assert.equal(ctx.hasLineOfSight(new THREE.Vector3(3, 1, 0), new THREE.Vector3(1.5, 1, 0)), true);
  assert.equal(ctx.hasLineOfSight(new THREE.Vector3(0, 1, 0), new THREE.Vector3(5, 1, 0)), true);
});

test('vehicle body and cabin meet without a shoot-through seam', () => {
  const material = new THREE.MeshBasicMaterial();
  const ctx = {
    THREE,
    KC: {},
    GLASS_CAR_MAT: material,
    WHEEL_GEO: new THREE.CylinderGeometry(0.4, 0.4, 0.2),
    HUB_GEO: new THREE.CylinderGeometry(0.2, 0.2, 0.2),
    WHEEL_MAT: material,
    HUB_MAT: material,
    HEADLIGHT_MAT: material,
    TAILLIGHT_MAT: material,
    city: { rayMeshes: [] },
    carHitMeshes: []
  };
  vm.createContext(ctx);
  vm.runInContext(source.slice(source.indexOf('function buildCar('), source.indexOf('function buildTank(')), ctx);
  vm.runInContext(code, ctx);
  for (const style of ['sedan', 'suv', 'pickup', 'van', 'armored', 'humvee']) {
    const model = ctx.buildCar(0x444444, { style });
    const car = { x: 0, z: 0, y: 0, heading: 0, halfW: 1.06, halfL: 2.19, group: model.group };
    ctx.carHitMeshes = [];
    model.group.traverse(mesh => {
      if (mesh.isMesh) {
        mesh.userData.car = car;
        ctx.carHitMeshes.push(mesh);
      }
    });
    model.group.updateMatrixWorld(true);
    assert.equal(ctx.hasLineOfSight(new THREE.Vector3(-4, 0.9, 0), new THREE.Vector3(1.5, 0.9, 0)), false, style);
  }
});
