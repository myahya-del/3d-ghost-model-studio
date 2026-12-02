import assert from 'node:assert/strict';
import test from 'node:test';
import { FABRIC_OPTIONS, mixFabric, selectArtworkFiles } from '../app/studio-rules.js';

test('material properties follow the selected proportions', () => {
  const mixed = mixFabric('cotton', 'polyester', 50);
  assert.ok(Math.abs(mixed.roughness - 0.69) < 1e-12);
  assert.equal(mixed.metalness, 0.0075);
  assert.deepEqual(mixFabric('cotton', 'denim', 0), { roughness: 0.9, metalness: 0 });
});

test('out-of-range and nonnumeric fabric ratios use safe bounds', () => {
  assert.deepEqual(mixFabric('cotton', 'polyester', 200), { roughness: 0.48, metalness: 0.015 });
  assert.deepEqual(mixFabric('cotton', 'polyester', -5), { roughness: 0.9, metalness: 0 });
  assert.deepEqual(mixFabric('constructor', 'unknown', NaN), { roughness: 0.9, metalness: 0 });
});

test('the same mixer can use an added fabric without changing its algorithm', () => {
  const fabrics = { ...FABRIC_OPTIONS, canvas: { roughness: 0.98, metalness: 0 } };
  assert.deepEqual(mixFabric('canvas', 'cotton', 0, fabrics), { roughness: 0.98, metalness: 0 });
});

test('invalid artwork is reported while supported files in the same batch are kept', () => {
  const png = { type: 'image/png' };
  assert.deepEqual(selectArtworkFiles([{ type: 'text/plain' }, png], 0), {
    accepted: [png], message: 'Choose a PNG, JPG, or WebP image.',
  });
});

test('new uploads cannot exceed eight prints', () => {
  const webp = { type: 'image/webp' };
  const jpeg = { type: 'image/jpeg' };
  assert.deepEqual(selectArtworkFiles([webp, jpeg], 7), {
    accepted: [webp], message: 'You can add up to eight prints.',
  });
  assert.deepEqual(selectArtworkFiles([webp], 8).accepted, []);
});
