/**
 * Match-quality badge (plan thoughts/plans/lab-routes-refined.md, S3;
 * decision D2b). Extracted out of lab.corpora.index.tsx unchanged so
 * Corpora, Epub, and VTT render the same exact/near/mismatch/absent chip.
 */

import type { MatchClass } from "@prosodio/corpus";

export function MatchBadge({ match }: { match: MatchClass }) {
  if (match === "absent") {
    return <span className="text-faint">{"—"}</span>;
  }
  const tones: Record<Exclude<MatchClass, "absent">, string> = {
    exact: "bg-success-tint text-success",
    near: "bg-warning-tint text-warning",
    mismatch: "bg-error-tint text-error",
  };
  return (
    <span
      className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${tones[match]}`}
    >
      {match}
    </span>
  );
}
