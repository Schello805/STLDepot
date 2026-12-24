import { it } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../client/node_modules/three/build/three.module.js';
import { fitPreview, previewBackground } from '../client/src/utils/threeUtils.js';
import { importTitle } from '../client/src/utils/formatUtils.js';

it('applies ordered literal import rules before formatting', () => {
  const rules = [{ find: '_', replace: ' ' }, { find: 'ae', replace: 'ä' }];
  assert.equal(importTitle('Decke_Aufhaenger.stl', rules), 'Decke Aufhänger');
  assert.equal(importTitle('Teil.3mf', [{ find: 'Teil', replace: '' }]), 'Teil');
});

it('uses a light background for black filament and dark vertex colors', () => {
  const geometry = new THREE.BoxGeometry();
  assert.equal(previewBackground(geometry, '#ffffff').getHex(), 0x1e293b);
  assert.equal(previewBackground(geometry, '#000000').getHex(), 0xcbd5e1);
  geometry.setAttribute('color', new THREE.Float32BufferAttribute([0, 0, 0], 3));
  assert.equal(previewBackground(geometry, '#ffffff').getHex(), 0xcbd5e1);
});

it('faces the broad surface of flat parts and uses ISO for deep models', () => {
  for (const [dimensions, axis] of [[[250, 254, 0.9], 'z'], [[1, 80, 90], 'x'], [[80, 1, 90], 'y'], [[80, 90, 75], null]]) {
    const camera = new THREE.PerspectiveCamera(45, 0.8);
    const box = new THREE.Box3(new THREE.Vector3(), new THREE.Vector3(...dimensions));
    const center = new THREE.Vector3();
    fitPreview(camera, box, center);
    const direction = camera.position.clone().sub(center).normalize();
    if (axis) assert.ok(Math.abs(direction[axis]) > 0.99);
    else assert.ok(direction.toArray().every(value => value > 0.4));
  }
});
