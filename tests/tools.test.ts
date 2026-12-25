import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { Config } from '../src/config.js';
import { registerTools } from '../src/tools.js';

function makeConfig(overrides: Partial<Config> = {}): Config {
  return {
    snapshotTimeoutMs: 10000,
    maxFrameAgeSec: 30,
    cameras: [
      {
        id: 'cam-readonly',
        name: 'Read-Only Camera',
        protocol: 'rtsp',
        url: 'rtsp://192.168.1.1:554/stream',
        allowPtz: false,
      },
      {
        id: 'cam-ptz',
        name: 'PTZ Camera',
        protocol: 'onvif',
        url: 'rtsp://192.168.1.2:554/stream',
        onvif: {
          url: 'http://192.168.1.2:80/onvif/device_service',
          username: 'admin',
          password: 'secret',
        },
        allowPtz: true,
      },
    ],
    ...overrides,
  };
}

// Extract tool handlers by intercepting server.tool() calls
function extractToolHandlers(config: Config): Map<string, Function> {
  const handlers = new Map<string, Function>();
  const server = {
    tool: (name: string, _description: string, _schema: unknown, handler: Function) => {
      handlers.set(name, handler);
    },
  } as unknown as McpServer;
  registerTools(server, config);
  return handlers;
}

describe('list_cameras tool', () => {
  test('returns camera list with redacted URLs', async () => {
    const config = makeConfig();
    const handlers = extractToolHandlers(config);
    const handler = handlers.get('list_cameras');
    assert.ok(handler, 'list_cameras handler should exist');

    const result = await handler!({});
    assert.ok(result.content, 'should have content');
    const text = result.content[0].text;
    const cameras = JSON.parse(text);
    assert.strictEqual(cameras.length, 2);
    assert.strictEqual(cameras[0].id, 'cam-readonly');
    assert.strictEqual(cameras[0].ptzEnabled, false);
    assert.strictEqual(cameras[1].id, 'cam-ptz');
    assert.strictEqual(cameras[1].ptzEnabled, true);
  });

  test('never exposes raw credentials in camera list', async () => {
    const config = makeConfig({
      cameras: [{
        id: 'cam1',
        name: 'Camera',
        protocol: 'rtsp',
        url: 'rtsp://admin:topsecret@192.168.1.1:554/stream',
        allowPtz: false,
      }],
    });
    const handlers = extractToolHandlers(config);
    const handler = handlers.get('list_cameras');
    const result = await handler!({});
    const text = result.content[0].text;
    assert.ok(!text.includes('topsecret'), 'credentials must be redacted in list output');
  });
});

describe('move_camera tool safety guard', () => {
  test('rejects move when allowPtz is false', async () => {
    const config = makeConfig();
    const handlers = extractToolHandlers(config);
    const handler = handlers.get('move_camera');
    assert.ok(handler, 'move_camera handler should exist');

    const result = await handler!({ camera_id: 'cam-readonly', pan: 0.5 });
    assert.ok(result.isError, 'should return isError for read-only camera');
    assert.ok(result.content[0].text.includes('allowPtz'), 'error message should mention allowPtz');
  });

  test('rejects move for unknown camera', async () => {
    const config = makeConfig();
    const handlers = extractToolHandlers(config);
    const handler = handlers.get('move_camera');

    const result = await handler!({ camera_id: 'nonexistent', pan: 0.5 });
    assert.ok(result.isError, 'should return isError for unknown camera');
    assert.ok(result.content[0].text.includes('nonexistent'), 'error should name the camera');
  });
});

describe('goto_preset tool safety guard', () => {
  test('rejects preset goto when allowPtz is false', async () => {
    const config = makeConfig();
    const handlers = extractToolHandlers(config);
    const handler = handlers.get('goto_preset');
    assert.ok(handler, 'goto_preset handler should exist');

    const result = await handler!({ camera_id: 'cam-readonly', preset_token: 'Preset_1' });
    assert.ok(result.isError, 'should return isError for read-only camera');
    assert.ok(result.content[0].text.includes('allowPtz'), 'error message should mention allowPtz');
  });

  test('rejects preset goto for unknown camera', async () => {
    const config = makeConfig();
    const handlers = extractToolHandlers(config);
    const handler = handlers.get('goto_preset');

    const result = await handler!({ camera_id: 'unknown-cam', preset_token: 'Preset_1' });
    assert.ok(result.isError);
    assert.ok(result.content[0].text.includes('unknown-cam'));
  });
});

describe('tool registration', () => {
  test('registers all 8 tools', () => {
    const config = makeConfig();
    const handlers = extractToolHandlers(config);
    const expectedTools = [
      'list_cameras',
      'test_camera',
      'get_snapshot',
      'ask_camera',
      'check_motion',
      'watch_camera',
      'move_camera',
      'goto_preset',
    ];
    for (const toolName of expectedTools) {
      assert.ok(handlers.has(toolName), `Tool '${toolName}' should be registered`);
    }
    assert.strictEqual(handlers.size, 8, 'should register exactly 8 tools');
  });
});
