import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, unlinkSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { loadConfig } from '../src/config.js';

function withTempConfig(content: unknown, fn: (path: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), 'cctv-mcp-test-'));
  const path = join(dir, 'cameras.json');
  writeFileSync(path, JSON.stringify(content));
  const prev = process.env.CCTV_MCP_CONFIG;
  process.env.CCTV_MCP_CONFIG = path;
  try {
    fn(path);
  } finally {
    process.env.CCTV_MCP_CONFIG = prev ?? undefined as unknown as string;
    if (prev === undefined) delete process.env.CCTV_MCP_CONFIG;
    try { unlinkSync(path); } catch { /* ignore */ }
  }
}

describe('loadConfig', () => {
  test('loads a valid config', () => {
    const raw = {
      cameras: [{
        id: 'cam1',
        name: 'Camera 1',
        protocol: 'rtsp',
        url: 'rtsp://192.168.1.1:554/stream',
      }],
    };
    withTempConfig(raw, () => {
      const config = loadConfig();
      assert.strictEqual(config.cameras.length, 1);
      assert.strictEqual(config.cameras[0].id, 'cam1');
      assert.strictEqual(config.snapshotTimeoutMs, 10000);
      assert.strictEqual(config.maxFrameAgeSec, 30);
    });
  });

  test('applies default allowPtz: false', () => {
    const raw = {
      cameras: [{
        id: 'cam1',
        name: 'Camera 1',
        protocol: 'rtsp',
        url: 'rtsp://192.168.1.1:554/stream',
      }],
    };
    withTempConfig(raw, () => {
      const config = loadConfig();
      assert.strictEqual(config.cameras[0].allowPtz, false);
    });
  });

  test('respects explicit allowPtz: true', () => {
    const raw = {
      cameras: [{
        id: 'cam1',
        name: 'Camera 1',
        protocol: 'rtsp',
        url: 'rtsp://192.168.1.1:554/stream',
        allowPtz: true,
      }],
    };
    withTempConfig(raw, () => {
      const config = loadConfig();
      assert.strictEqual(config.cameras[0].allowPtz, true);
    });
  });

  test('applies custom snapshotTimeoutMs and maxFrameAgeSec', () => {
    const raw = {
      snapshotTimeoutMs: 5000,
      maxFrameAgeSec: 60,
      cameras: [{
        id: 'cam1',
        name: 'Camera 1',
        protocol: 'http',
        url: 'http://192.168.1.1/snapshot.jpg',
      }],
    };
    withTempConfig(raw, () => {
      const config = loadConfig();
      assert.strictEqual(config.snapshotTimeoutMs, 5000);
      assert.strictEqual(config.maxFrameAgeSec, 60);
    });
  });

  test('throws on missing cameras array', () => {
    withTempConfig({ snapshotTimeoutMs: 5000 }, () => {
      assert.throws(() => loadConfig(), /Invalid camera config/);
    });
  });

  test('throws on empty cameras array', () => {
    withTempConfig({ cameras: [] }, () => {
      assert.throws(() => loadConfig(), /Invalid camera config/);
    });
  });

  test('throws on invalid protocol', () => {
    const raw = {
      cameras: [{
        id: 'cam1',
        name: 'Camera 1',
        protocol: 'ftp',
        url: 'ftp://192.168.1.1/stream',
      }],
    };
    withTempConfig(raw, () => {
      assert.throws(() => loadConfig(), /Invalid camera config/);
    });
  });

  test('throws when config file missing', () => {
    const prev = process.env.CCTV_MCP_CONFIG;
    process.env.CCTV_MCP_CONFIG = '/tmp/does-not-exist-cctv-mcp.json';
    try {
      assert.throws(() => loadConfig(), /not found/);
    } finally {
      process.env.CCTV_MCP_CONFIG = prev ?? undefined as unknown as string;
      if (prev === undefined) delete process.env.CCTV_MCP_CONFIG;
    }
  });

  test('loads onvif config', () => {
    const raw = {
      cameras: [{
        id: 'ptz-cam',
        name: 'PTZ Camera',
        protocol: 'onvif',
        url: 'rtsp://192.168.1.1:554/stream',
        onvif: {
          url: 'http://192.168.1.1:80/onvif/device_service',
          username: 'admin',
          password: 'pass',
          profileToken: 'Profile_1',
        },
        allowPtz: true,
      }],
    };
    withTempConfig(raw, () => {
      const config = loadConfig();
      assert.ok(config.cameras[0].onvif);
      assert.strictEqual(config.cameras[0].onvif!.username, 'admin');
    });
  });
});
