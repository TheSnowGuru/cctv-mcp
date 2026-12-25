import { readFileSync, existsSync } from 'node:fs';
import { z } from 'zod';
import { redactCredentials } from './sanitize.js';

const OnvifConfigSchema = z.object({
  url: z.string().url(),
  username: z.string(),
  password: z.string(),
  profileToken: z.string().optional(),
});

const CameraSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  protocol: z.enum(['rtsp', 'hls', 'http', 'onvif']),
  url: z.string().url(),
  snapshotUrl: z.string().url().optional(),
  onvif: OnvifConfigSchema.optional(),
  allowPtz: z.boolean().optional().default(false),
  motionThreshold: z.number().min(0).max(100).optional(),
});

const ConfigSchema = z.object({
  snapshotTimeoutMs: z.number().int().positive().optional().default(10000),
  maxFrameAgeSec: z.number().int().positive().optional().default(30),
  cameras: z.array(CameraSchema).min(1),
});

export type OnvifConfig = z.infer<typeof OnvifConfigSchema>;
export type Camera = z.infer<typeof CameraSchema>;
export type Config = z.infer<typeof ConfigSchema>;

export function loadConfig(): Config {
  const configPath = process.env.CCTV_MCP_CONFIG ?? './cameras.json';

  if (!existsSync(configPath)) {
    throw new Error(
      `Camera config not found at ${redactCredentials(configPath)}. ` +
      `Set CCTV_MCP_CONFIG env var or create cameras.json. ` +
      `See cameras.example.json for format.`
    );
  }

  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(configPath, 'utf8'));
  } catch (err) {
    throw new Error(
      `Failed to parse camera config at ${redactCredentials(configPath)}: ` +
      redactCredentials(String(err))
    );
  }

  const result = ConfigSchema.safeParse(raw);
  if (!result.success) {
    const issues = result.error.issues
      .map(i => `  - ${i.path.join('.')}: ${i.message}`)
      .join('\n');
    throw new Error(`Invalid camera config:\n${issues}`);
  }

  return result.data;
}
