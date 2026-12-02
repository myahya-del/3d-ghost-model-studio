import assert from 'node:assert/strict';
import test from 'node:test';
import { animationExportSize, stillExportSize } from '../app/export-rules.js';

test('PNG dimensions are 4K in the same orientation as the preview', () => {
  assert.deepEqual(stillExportSize(1100, 800), { width: 3840, height: 2160 });
  assert.deepEqual(stillExportSize(380, 600), { width: 2160, height: 3840 });
});

test('APNG keeps the preview proportions with its long edge capped at 640 pixels', () => {
  assert.deepEqual(animationExportSize(1600, 900), { width: 640, height: 360 });
  assert.deepEqual(animationExportSize(900, 1600), { width: 360, height: 640 });
  assert.deepEqual(animationExportSize(0, 0), { width: 1, height: 1 });
});
