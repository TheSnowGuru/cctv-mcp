import { spawn } from 'node:child_process';
import { redactCredentials } from './sanitize.js';
import type { Camera } from './config.js';
import { captureSnapshot, isCaptureError, type FfmpegRunner, defaultFfmpegRunner } from './capture.js';

const MOTION_WIDTH = 64;
const MOTION_HEIGHT = 36;
const DEFAULT_INTER_FRAME_MS = 1500;
const DEFAULT_MOTION_THRESHOLD = 1.5;

export interface MotionResult {
  motionScore: number;
  motionDetected: boolean;
  threshold: number;
  frame1CapturedAt: string;
  frame2CapturedAt: string;
}

export interface MotionError {
  error: true;
  message: string;
}

export type MotionOutcome = MotionResult | MotionError;

async function extractGrayscale(
  jpegData: Buffer,
  runner: FfmpegRunner
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', [
      '-f', 'image2pipe',
      '-i', 'pipe:0',
      '-vf', `scale=${MOTION_WIDTH}:${MOTION_HEIGHT},format=gray`,
      '-f', 'rawvideo',
      '-pix_fmt', 'gray',
      'pipe:1',
    ], { stdio: ['pipe', 'pipe', 'pipe'] });

    const chunks: Buffer[] = [];
    const errChunks: Buffer[] = [];

    proc.stdout.on('data', (d: Buffer) => chunks.push(d));
    proc.stderr.on('data', (d: Buffer) => errChunks.push(d));

    proc.stdin.write(jpegData);
    proc.stdin.end();

    proc.on('close', (code) => {
      if (code === 0) {
        resolve(Buffer.concat(chunks));
      } else {
        const stderr = redactCredentials(Buffer.concat(errChunks).toString());
        reject(new Error(`ffmpeg grayscale extraction failed (${code}): ${stderr}`));
      }
    });

    proc.on('error', (err) => {
      reject(new Error(redactCredentials(err.message)));
    });
  });
}

export function computePixelDiff(gray1: Buffer, gray2: Buffer): number {
  const len = Math.min(gray1.length, gray2.length);
  if (len === 0) return 0;

  let totalDiff = 0;
  for (let i = 0; i < len; i++) {
    totalDiff += Math.abs(gray1[i] - gray2[i]);
  }
  // Mean absolute difference as percentage of max (255)
  return (totalDiff / len / 255) * 100;
}

export async function checkMotion(
  camera: Camera,
  options: {
    interFrameMs?: number;
    timeoutMs?: number;
    runner?: FfmpegRunner;
  } = {}
): Promise<MotionOutcome> {
  const {
    interFrameMs = DEFAULT_INTER_FRAME_MS,
    timeoutMs = 10000,
    runner = defaultFfmpegRunner,
  } = options;

  const threshold = camera.motionThreshold ?? DEFAULT_MOTION_THRESHOLD;

  const frame1Result = await captureSnapshot(camera, timeoutMs, runner);
  if (isCaptureError(frame1Result)) {
    return { error: true, message: `Frame 1 capture failed: ${frame1Result.message}` };
  }

  await new Promise((resolve) => setTimeout(resolve, interFrameMs));

  const frame2Result = await captureSnapshot(camera, timeoutMs, runner);
  if (isCaptureError(frame2Result)) {
    return { error: true, message: `Frame 2 capture failed: ${frame2Result.message}` };
  }

  try {
    const [gray1, gray2] = await Promise.all([
      extractGrayscale(frame1Result.data, runner),
      extractGrayscale(frame2Result.data, runner),
    ]);

    const motionScore = computePixelDiff(gray1, gray2);

    return {
      motionScore: Math.round(motionScore * 100) / 100,
      motionDetected: motionScore >= threshold,
      threshold,
      frame1CapturedAt: frame1Result.capturedAt,
      frame2CapturedAt: frame2Result.capturedAt,
    };
  } catch (err) {
    return {
      error: true,
      message: redactCredentials(String(err instanceof Error ? err.message : err)),
    };
  }
}

export function isMotionError(outcome: MotionOutcome): outcome is MotionError {
  return 'error' in outcome && outcome.error === true;
}
