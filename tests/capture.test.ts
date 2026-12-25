import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { captureSnapshot, isCaptureError, type FfmpegRunner } from '../src/capture.js';
import type { Camera } from '../src/config.js';

const JPEG_MAGIC = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);

function makeCamera(overrides: Partial<Camera> = {}): Camera {
  return {
    id: 'test-cam',
    name: 'Test Camera',
    protocol: 'rtsp',
    url: 'rtsp://192.168.1.1:554/stream',
    allowPtz: false,
    ...overrides,
  };
}

function successRunner(data: Buffer): FfmpegRunner {
  return async (_args, _timeout) => data;
}

function failRunner(message: string): FfmpegRunner {
  return async (_args, _timeout) => {
    throw new Error(message);
  };
}

describe('captureSnapshot', () => {
  test('returns valid result for mocked RTSP camera', async () => {
    const jpegData = Buffer.concat([JPEG_MAGIC, Buffer.alloc(100, 0)]);
    const camera = makeCamera();
    const result = await captureSnapshot(camera, 5000, successRunner(jpegData));

    assert.ok(!isCaptureError(result), 'should not be an error');
    if (!isCaptureError(result)) {
      assert.strictEqual(result.mimeType, 'image/jpeg');
      assert.ok(result.data.length > 0);
      assert.ok(result.capturedAt, 'should have capturedAt');
      const ts = new Date(result.capturedAt);
      assert.ok(!isNaN(ts.getTime()), 'capturedAt should be valid ISO date');
    }
  });

  test('returns error for non-JPEG data', async () => {
    const badData = Buffer.from('not a jpeg at all');
    const camera = makeCamera();
    const result = await captureSnapshot(camera, 5000, successRunner(badData));

    assert.ok(isCaptureError(result), 'should be an error for non-JPEG');
    if (isCaptureError(result)) {
      assert.ok(result.message.includes('JPEG'), 'error should mention JPEG');
    }
  });

  test('returns error when runner throws', async () => {
    const camera = makeCamera();
    const result = await captureSnapshot(camera, 5000, failRunner('Connection refused'));

    assert.ok(isCaptureError(result), 'should be an error');
    if (isCaptureError(result)) {
      assert.ok(result.message.includes('Connection refused'));
    }
  });

  test('redacts credentials in error messages', async () => {
    const camera = makeCamera({ url: 'rtsp://admin:supersecret@192.168.1.1:554/stream' });
    const result = await captureSnapshot(
      camera,
      5000,
      failRunner('error connecting to rtsp://admin:supersecret@192.168.1.1:554/stream')
    );

    assert.ok(isCaptureError(result), 'should be error');
    if (isCaptureError(result)) {
      assert.ok(!result.message.includes('supersecret'), 'password must be redacted in error');
    }
  });

  test('capturedAt is a valid ISO timestamp', async () => {
    const camera = makeCamera();
    const result = await captureSnapshot(camera, 5000, failRunner('timeout'));

    assert.ok(isCaptureError(result));
    if (isCaptureError(result)) {
      const ts = new Date(result.capturedAt);
      assert.ok(!isNaN(ts.getTime()), 'capturedAt should be valid ISO date even on error');
    }
  });

  test('returns error when runner throws ffmpeg missing error', async () => {
    const camera = makeCamera();
    const result = await captureSnapshot(
      camera,
      5000,
      failRunner('ffmpeg not found. Install ffmpeg and ensure it is in PATH.')
    );

    assert.ok(isCaptureError(result));
    if (isCaptureError(result)) {
      assert.ok(result.message.includes('ffmpeg'), 'error should mention ffmpeg');
    }
  });
});
