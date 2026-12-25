import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { Config } from './config.js';
import { captureSnapshot, isCaptureError } from './capture.js';
import { checkMotion, isMotionError } from './motion.js';
import { moveCameraPtz, gotoPreset } from './onvif.js';
import { redactUrl } from './sanitize.js';

const PTZ_BLOCKED_MSG =
  'PTZ control is disabled for this camera. Set allowPtz: true in cameras.json to enable.';

export function registerTools(server: McpServer, config: Config): void {
  // 1. list_cameras
  server.tool(
    'list_cameras',
    'List all configured cameras',
    {},
    async () => {
      const cameras = config.cameras.map((cam) => ({
        id: cam.id,
        name: cam.name,
        protocol: cam.protocol,
        url: redactUrl(cam.url),
        ptzEnabled: cam.allowPtz ?? false,
      }));
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(cameras, null, 2) }],
      };
    }
  );

  // 2. test_camera
  server.tool(
    'test_camera',
    'Test live connectivity and capture latency for a camera',
    { camera_id: z.string().describe('Camera ID to test') },
    async ({ camera_id }) => {
      const camera = config.cameras.find((c) => c.id === camera_id);
      if (!camera) {
        return {
          isError: true,
          content: [{ type: 'text' as const, text: `Camera '${camera_id}' not found` }],
        };
      }
      const start = Date.now();
      const result = await captureSnapshot(camera, config.snapshotTimeoutMs);
      const latencyMs = Date.now() - start;

      if (isCaptureError(result)) {
        return {
          isError: true,
          content: [{
            type: 'text' as const,
            text: JSON.stringify({ status: 'offline', error: result.message, capturedAt: result.capturedAt }),
          }],
        };
      }
      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            status: 'online',
            latencyMs,
            capturedAt: result.capturedAt,
            imageSizeBytes: result.data.length,
          }),
        }],
      };
    }
  );

  // 3. get_snapshot
  server.tool(
    'get_snapshot',
    'Get a live JPEG snapshot from a camera',
    { camera_id: z.string().describe('Camera ID') },
    async ({ camera_id }) => {
      const camera = config.cameras.find((c) => c.id === camera_id);
      if (!camera) {
        return {
          isError: true,
          content: [{ type: 'text' as const, text: `Camera '${camera_id}' not found` }],
        };
      }
      const result = await captureSnapshot(camera, config.snapshotTimeoutMs);
      if (isCaptureError(result)) {
        return {
          isError: true,
          content: [{ type: 'text' as const, text: result.message }],
        };
      }
      return {
        content: [
          {
            type: 'image' as const,
            data: result.data.toString('base64'),
            mimeType: 'image/jpeg',
          },
          {
            type: 'text' as const,
            text: JSON.stringify({ capturedAt: result.capturedAt }),
          },
        ],
      };
    }
  );

  // 4. ask_camera
  server.tool(
    'ask_camera',
    'Ask a question about what a camera currently sees (returns live frame + context)',
    {
      camera_id: z.string().describe('Camera ID'),
      question: z.string().describe('Question to answer about the live frame'),
    },
    async ({ camera_id, question }) => {
      const camera = config.cameras.find((c) => c.id === camera_id);
      if (!camera) {
        return {
          isError: true,
          content: [{ type: 'text' as const, text: `Camera '${camera_id}' not found` }],
        };
      }
      const result = await captureSnapshot(camera, config.snapshotTimeoutMs);
      if (isCaptureError(result)) {
        return {
          isError: true,
          content: [{ type: 'text' as const, text: `Camera offline: ${result.message}` }],
        };
      }

      const ageMs = Date.now() - new Date(result.capturedAt).getTime();
      const ageSec = ageMs / 1000;
      if (ageSec > config.maxFrameAgeSec) {
        return {
          isError: true,
          content: [{
            type: 'text' as const,
            text: `Frame is stale (${Math.round(ageSec)}s old, max ${config.maxFrameAgeSec}s). Camera may be lagging.`,
          }],
        };
      }

      return {
        content: [
          {
            type: 'image' as const,
            data: result.data.toString('base64'),
            mimeType: 'image/jpeg',
          },
          {
            type: 'text' as const,
            text: JSON.stringify({
              capturedAt: result.capturedAt,
              cameraName: camera.name,
              question,
              instruction: 'Answer the question based on the live frame above.',
            }),
          },
        ],
      };
    }
  );

  // 5. check_motion
  server.tool(
    'check_motion',
    'Detect motion by comparing two live frames from a camera',
    {
      camera_id: z.string().describe('Camera ID'),
      inter_frame_ms: z.number().int().min(100).max(10000).optional()
        .describe('Milliseconds between frames (default 1500)'),
    },
    async ({ camera_id, inter_frame_ms }) => {
      const camera = config.cameras.find((c) => c.id === camera_id);
      if (!camera) {
        return {
          isError: true,
          content: [{ type: 'text' as const, text: `Camera '${camera_id}' not found` }],
        };
      }
      const result = await checkMotion(camera, {
        interFrameMs: inter_frame_ms,
        timeoutMs: config.snapshotTimeoutMs,
      });
      if (isMotionError(result)) {
        return {
          isError: true,
          content: [{ type: 'text' as const, text: result.message }],
        };
      }
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(result, null, 2) }],
      };
    }
  );

  // 6. watch_camera
  server.tool(
    'watch_camera',
    'Capture a live frame and motion check for evaluating a user rule',
    {
      camera_id: z.string().describe('Camera ID'),
      rule: z.string().describe('Plain-language rule to evaluate, e.g. "Is a person near the door?"'),
    },
    async ({ camera_id, rule }) => {
      const camera = config.cameras.find((c) => c.id === camera_id);
      if (!camera) {
        return {
          isError: true,
          content: [{ type: 'text' as const, text: `Camera '${camera_id}' not found` }],
        };
      }

      const [snapshotResult, motionResult] = await Promise.all([
        captureSnapshot(camera, config.snapshotTimeoutMs),
        checkMotion(camera, { timeoutMs: config.snapshotTimeoutMs }),
      ]);

      if (isCaptureError(snapshotResult)) {
        return {
          isError: true,
          content: [{ type: 'text' as const, text: `Camera offline: ${snapshotResult.message}` }],
        };
      }

      const motionContext = isMotionError(motionResult)
        ? { motionError: motionResult.message }
        : {
            motionScore: motionResult.motionScore,
            motionDetected: motionResult.motionDetected,
            threshold: motionResult.threshold,
          };

      return {
        content: [
          {
            type: 'image' as const,
            data: snapshotResult.data.toString('base64'),
            mimeType: 'image/jpeg',
          },
          {
            type: 'text' as const,
            text: JSON.stringify({
              capturedAt: snapshotResult.capturedAt,
              cameraName: camera.name,
              rule,
              motion: motionContext,
              instruction: 'Evaluate the rule based on the live frame and motion data above.',
            }),
          },
        ],
      };
    }
  );

  // 7. move_camera
  server.tool(
    'move_camera',
    'Control camera PTZ movement via ONVIF (requires allowPtz: true)',
    {
      camera_id: z.string().describe('Camera ID'),
      pan: z.number().min(-1).max(1).optional().describe('Pan speed (-1 to 1)'),
      tilt: z.number().min(-1).max(1).optional().describe('Tilt speed (-1 to 1)'),
      zoom: z.number().min(-1).max(1).optional().describe('Zoom speed (-1 to 1)'),
    },
    async ({ camera_id, pan, tilt, zoom }) => {
      const camera = config.cameras.find((c) => c.id === camera_id);
      if (!camera) {
        return {
          isError: true,
          content: [{ type: 'text' as const, text: `Camera '${camera_id}' not found` }],
        };
      }
      if (!camera.allowPtz) {
        return {
          isError: true,
          content: [{ type: 'text' as const, text: PTZ_BLOCKED_MSG }],
        };
      }
      if (!camera.onvif) {
        return {
          isError: true,
          content: [{ type: 'text' as const, text: 'ONVIF config not set for this camera' }],
        };
      }
      const result = await moveCameraPtz(camera.onvif, { pan, tilt, zoom });
      if (!result.success) {
        return {
          isError: true,
          content: [{ type: 'text' as const, text: result.message }],
        };
      }
      return {
        content: [{ type: 'text' as const, text: result.message }],
      };
    }
  );

  // 8. goto_preset
  server.tool(
    'goto_preset',
    'Jump to a saved ONVIF PTZ preset (requires allowPtz: true)',
    {
      camera_id: z.string().describe('Camera ID'),
      preset_token: z.string().describe('ONVIF preset token to jump to'),
    },
    async ({ camera_id, preset_token }) => {
      const camera = config.cameras.find((c) => c.id === camera_id);
      if (!camera) {
        return {
          isError: true,
          content: [{ type: 'text' as const, text: `Camera '${camera_id}' not found` }],
        };
      }
      if (!camera.allowPtz) {
        return {
          isError: true,
          content: [{ type: 'text' as const, text: PTZ_BLOCKED_MSG }],
        };
      }
      if (!camera.onvif) {
        return {
          isError: true,
          content: [{ type: 'text' as const, text: 'ONVIF config not set for this camera' }],
        };
      }
      const result = await gotoPreset(camera.onvif, preset_token);
      if (!result.success) {
        return {
          isError: true,
          content: [{ type: 'text' as const, text: result.message }],
        };
      }
      return {
        content: [{ type: 'text' as const, text: result.message }],
      };
    }
  );
}
