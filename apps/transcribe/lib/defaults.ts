/**
 * The CLI's run defaults, in one place: `transcribe.ts` offers them as option
 * defaults, and the TUI always runs with them (spec #86).
 */
export const RUN_DEFAULTS = {
  model: "tiny.en",
  threads: 6,
  cache: true,
} as const;
