import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { computePixelDiff } from '../src/motion.js';

describe('computePixelDiff', () => {
  test('returns 0 for identical buffers', () => {
    const buf = Buffer.from([100, 150, 200, 50, 75]);
    const score = computePixelDiff(buf, buf);
    assert.strictEqual(score, 0);
  });

  test('returns 100 for maximally different buffers', () => {
    const buf1 = Buffer.alloc(10, 0);
    const buf2 = Buffer.alloc(10, 255);
    const score = computePixelDiff(buf1, buf2);
    assert.strictEqual(score, 100);
  });

  test('returns correct score for partial difference', () => {
    // 10 pixels, all off by 128 → mean diff = 128/255 * 100 ≈ 50.2%
    const buf1 = Buffer.alloc(10, 0);
    const buf2 = Buffer.alloc(10, 128);
    const score = computePixelDiff(buf1, buf2);
    const expected = (128 / 255) * 100;
    assert.ok(
      Math.abs(score - expected) < 0.01,
      `Expected ~${expected.toFixed(2)}, got ${score}`
    );
  });

  test('returns 0 for empty buffers', () => {
    const score = computePixelDiff(Buffer.alloc(0), Buffer.alloc(0));
    assert.strictEqual(score, 0);
  });

  test('uses min length when buffers differ in size', () => {
    const buf1 = Buffer.from([0, 0, 0]);
    const buf2 = Buffer.from([255, 255, 255, 255, 255]);
    const score = computePixelDiff(buf1, buf2);
    // Only first 3 bytes compared, all 255 diff
    assert.strictEqual(score, 100);
  });

  test('computes real per-pixel differences', () => {
    const buf1 = Buffer.from([0, 100, 200]);
    const buf2 = Buffer.from([50, 100, 150]);
    // diffs: 50, 0, 50 → mean = 100/3, percent = (100/3)/255*100
    const expected = ((50 + 0 + 50) / 3 / 255) * 100;
    const score = computePixelDiff(buf1, buf2);
    assert.ok(
      Math.abs(score - expected) < 0.001,
      `Expected ${expected.toFixed(4)}, got ${score}`
    );
  });
});
