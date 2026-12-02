import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { config } from "./config.ts";

function ensureDir(dir: string): void {
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
}

/**
 * Get WAV cache path. Caller provides full base name (e.g., "hobbit" or "hobbit-seg00-d10m").
 */
export function getWavCachePath(
  baseName: string,
  cacheDir = config.cacheDir,
): string {
  const dir = join(cacheDir, "wav");
  ensureDir(dir);
  return join(dir, `${baseName}.wav`);
}

/**
 * Get VTT cache path. Caller provides full base name.
 * durationSec is the segment transcription duration in seconds (0 = full).
 */
export function getVttCachePath(
  baseName: string,
  model: string,
  wordTimestamps: boolean,
  durationSec: number = 0,
  cacheDir = config.cacheDir,
): string {
  const dir = join(cacheDir, "vtt");
  ensureDir(dir);
  const m = model.replace(/\./g, "-");
  const wt = wordTimestamps ? "wt1" : "wt0";
  const dur = durationSec > 0 ? `-dur${durationSec}s` : "";
  return join(dir, `${baseName}-m${m}-${wt}${dur}.vtt`);
}
