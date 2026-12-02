/**
 * Audio utilities for whisper-bench
 */

/**
 * Get the duration of an audio file in seconds using ffprobe
 * @param audioFile - Path to the audio file
 * @returns Duration in seconds as a float, or -1 if file doesn't exist or can't be read
 */
export async function getAudioFileDuration(
  audioFile: string,
  stderrLogPath?: string,
): Promise<number> {
  // ffprobe command parameters:
  // -v error           : Only show errors, no other output
  // -show_entries      : Show specific entries from input
  // format=duration    : Get duration from format section
  // -of               : Output format
  // default=          : Default format settings
  // noprint_wrappers=1: Don't print section headers
  // nokey=1           : Don't print key names
  const proc = Bun.spawn(
    [
      "ffprobe",
      "-v",
      "error",
      "-show_entries",
      "format=duration",
      "-of",
      "default=noprint_wrappers=1:nokey=1",
      audioFile,
    ],
    {
      stdin: "ignore",
      stdout: "pipe",
      stderr: stderrLogPath ? Bun.file(stderrLogPath) : "ignore",
    },
  );

  try {
    const exitCode = await proc.exited;
    if (exitCode !== 0) {
      throw Object.assign(new Error(`Could not get duration of ${audioFile}`), {
        logPath: stderrLogPath,
      });
    }
    const output = await new Response(proc.stdout).text();
    return parseFloat(output.trim());
  } catch (error) {
    if (stderrLogPath) throw error;
    console.warn(`Could not get duration of ${audioFile}`);
    return -1;
  }
}
