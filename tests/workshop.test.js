import test from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry, Matrix4 } from 'three';
import { bindDrape, loadColorways, saveColorways, updateDrape } from '../app/workshop.js';

test('drape changes the same original shape and returns to it at zero', () => {
  const geometry = new BoxGeometry(1, 2, 1);
  const positions = geometry.getAttribute('position').array;
  const original = positions.slice();
  const binding = bindDrape(geometry, new Matrix4(), 2);
  updateDrape(binding, 100);
  const draped = positions.slice();
  assert.notDeepEqual(draped, original);
  updateDrape(binding, 100);
  assert.deepEqual(positions, draped);
  updateDrape(binding, 0);
  assert.deepEqual(positions, original);
  geometry.dispose();
});

test('colorways survive reload and broken browser storage is handled', () => {
  let value;
  const storage = { getItem: () => value, setItem: (_, entry) => { value = entry; } };
  const sample = {
    name: 'Olive and gold', modelKey: 'stitchedStreetwear',
    garmentColor: '#6f7561', stitchColor: '#d7a91e', mannequinColor: '#171717',
    seamColors: { 'Hood opening': '#ffffff' }, primaryFabric: 'cotton',
    secondaryFabric: 'polyester', secondaryFabricPercent: 30, textureScale: 3, drape: 60,
  };
  assert.equal(saveColorways(storage, [sample]), true);
  assert.deepEqual(loadColorways(storage), [sample]);
  value = '<broken>';
  assert.deepEqual(loadColorways(storage), []);
  assert.equal(saveColorways({ setItem() { throw Error('full'); } }, [sample]), false);
});
