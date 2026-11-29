'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const THREE = require('../vendor/three.min.js');

const source = fs.readFileSync(path.join(__dirname, '../js/world.js'), 'utf8');
const start = source.indexOf('KC.makeTerrainRayMeshes =');
const end = source.indexOf('/* ============================================================', start);
const ctx = { KC: {}, THREE };
vm.createContext(ctx);
vm.runInContext(source.slice(start, end), ctx);

test('terrain ray chunks match the rendered mesh across slopes and chunk boundaries', () => {
  const geometry = new THREE.PlaneGeometry(32, 24, 16, 12);
  geometry.rotateX(-Math.PI / 2);
  const positions = geometry.attributes.position;
  for (let i = 0; i < positions.count; i++) {
    positions.setY(i, Math.sin(positions.getX(i) * 0.3) + Math.cos(positions.getZ(i) * 0.2));
  }
  geometry.computeVertexNormals();
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const position = new THREE.Vector3(10, 0, -7);
  const ground = new THREE.Mesh(geometry, material);
  ground.position.copy(position);
  ground.updateMatrixWorld(true);
  const chunks = ctx.KC.makeTerrainRayMeshes(geometry, material, position, 16, 12, 4);
  const raycaster = new THREE.Raycaster();
  for (let x = -6; x <= 26; x += 2) {
    for (let z = -19; z <= 5; z += 2) {
      raycaster.set(new THREE.Vector3(x, 8, z), new THREE.Vector3(0, -1, 0));
      const original = raycaster.intersectObject(ground);
      const partitioned = raycaster.intersectObjects(chunks);
      assert.equal(!!partitioned.length, !!original.length, `${x},${z}`);
      if (original.length) assert.ok(Math.abs(partitioned[0].distance - original[0].distance) < 1e-6);
    }
  }
  raycaster.set(new THREE.Vector3(-15, 2, -15), new THREE.Vector3(1, -0.07, 0.2).normalize());
  const original = raycaster.intersectObject(ground);
  const partitioned = raycaster.intersectObjects(chunks);
  assert.equal(!!partitioned.length, !!original.length);
  if (original.length) assert.ok(Math.abs(partitioned[0].distance - original[0].distance) < 1e-6);
});
