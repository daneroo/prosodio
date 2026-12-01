/**
 * Server function: the performance meter's timed run (gauge toggle, ▶ button)
 * reports its one-line summary here, and the server prints it to its own
 * terminal. Measurements are taken on other devices (hardy, the iPad); this
 * puts the numbers where they can be read without copying across machines.
 */
import { createServerFn } from "@tanstack/react-start";

const MAX_LINE = 1000;

function validReport(report: { line: string; device: string }) {
  const ok = (value: unknown) =>
    typeof value === "string" && value.length <= MAX_LINE;
  if (!ok(report.line) || !ok(report.device)) {
    throw new Error("Invalid perf report.");
  }
  return report;
}

export const reportPerf = createServerFn({ method: "POST" })
  .validator(validReport)
  .handler(({ data }) => {
    console.log(`[perf] ${data.line} | device ${data.device}`);
  });
