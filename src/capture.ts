import { spawn } from 'node:child_process';
import { redactCredentials } from './sanitize.js';
import type { Camera } from './config.js';

const JPEG_MAGIC = Buffer.from([0xff, 0xd8, 0xff]);

export interface CaptureResult {
  data: Buffer;
  mimeType: 'image/jpeg';
  capturedAt: string;
}

export interface CaptureError {
  error: true;
  message: string;
  capturedAt: string;
}

export type CaptureOutcome = CaptureResult | CaptureError;

export type FfmpegRunner = (
  args: string[],
  timeoutMs: number
) => Promise<Buffer>;

export async function defaultFfmpegRunner(
  args: string[],
  timeoutMs: number
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const chunks: Buffer[] = [];
    const errChunks: Buffer[] = [];

    proc.stdout.on('data', (d: Buffer) => chunks.push(d));
    proc.stderr.on('data', (d: Buffer) => errChunks.push(d));

    const timer = setTimeout(() => {
      proc.kill('SIGKILL');
      reject(new Error('ffmpeg timed out'));
    }, timeoutMs);

    proc.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) {
        resolve(Buffer.concat(chunks));
      } else {
        const stderr = redactCredentials(Buffer.concat(errChunks).toString());
        reject(new Error(`ffmpeg exited ${code}: ${stderr}`));
      }
    });

    proc.on('error', (err) => {
      clearTimeout(timer);
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        reject(new Error('ffmpeg not found. Install ffmpeg and ensure it is in PATH.'));
      } else {
        reject(new Error(redactCredentials(err.message)));
      }
    });
  });
}

function buildFfmpegArgs(camera: Camera): string[] {
  const { protocol, url, snapshotUrl } = camera;

  if (protocol === 'http' || (snapshotUrl && protocol !== 'rtsp' && protocol !== 'hls')) {
    // HTTP snapshot: handled via fetch, not ffmpeg
    return [];
  }

  if (protocol === 'rtsp' || protocol === 'onvif') {
    return [
      '-rtsp_transport', 'tcp',
      '-i', url,
      '-vframes', '1',
      '-f', 'image2',
      '-vcodec', 'mjpeg',
      'pipe:1',
    ];
  }

  if (protocol === 'hls') {
    return [
      '-i', url,
      '-vframes', '1',
      '-f', 'image2',
      '-vcodec', 'mjpeg',
      'pipe:1',
    ];
  }

  return [
    '-i', url,
    '-vframes', '1',
    '-f', 'image2',
    '-vcodec', 'mjpeg',
    'pipe:1',
  ];
}

async function fetchHttpSnapshot(url: string, timeoutMs: number): Promise<Buffer> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} ${res.statusText}`);
    }
    const arrayBuf = await res.arrayBuffer();
    return Buffer.from(arrayBuf);
  } finally {
    clearTimeout(timer);
  }
}

export async function captureSnapshot(
  camera: Camera,
  timeoutMs: number,
  runner: FfmpegRunner = defaultFfmpegRunner
): Promise<CaptureOutcome> {
  const capturedAt = new Date().toISOString();

  try {
    let data: Buffer;

    // Prefer snapshotUrl for HTTP fetches
    if (camera.snapshotUrl) {
      data = await fetchHttpSnapshot(camera.snapshotUrl, timeoutMs);
    } else if (camera.protocol === 'http') {
      data = await fetchHttpSnapshot(camera.url, timeoutMs);
    } else {
      const args = buildFfmpegArgs(camera);
      if (args.length === 0) {
        throw new Error(`Unsupported protocol for ffmpeg capture: ${camera.protocol}`);
      }
      data = await runner(args, timeoutMs);
    }

    // Validate JPEG magic bytes
    if (data.length < 3 || !data.subarray(0, 3).equals(JPEG_MAGIC)) {
      throw new Error('Captured data is not a valid JPEG image');
    }

    return { data, mimeType: 'image/jpeg', capturedAt: new Date().toISOString() };
  } catch (err) {
    return {
      error: true,
      message: redactCredentials(String(err instanceof Error ? err.message : err)),
      capturedAt,
    };
  }
}

export function isCaptureError(outcome: CaptureOutcome): outcome is CaptureError {
  return 'error' in outcome && outcome.error === true;
}
