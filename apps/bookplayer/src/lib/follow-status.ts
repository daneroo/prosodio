/**
 * Follow status: what follow mode's bottom bar says about the connection and
 * the remote clock, as icons, and as a message in place of the times while
 * there is no audio position to show. Pure. Everything is quiet unless
 * something is wrong; a freeze is a pause, and a late tick freezes the clock
 * for a moment too, so it is quiet.
 */

import type { FollowState } from "#/lib/follow-session";
import { FREEZE_AFTER_MS } from "#/lib/remote-clock";
import type { ClockReading } from "#/lib/remote-clock";

export type StatusTone = "quiet" | "warning" | "error";

export type StatusIconName =
  | "connected"
  | "connecting"
  | "disconnected"
  | "playing"
  | "frozen"
  | "waiting"
  | "not-in-library";

export interface StatusIcon {
  name: StatusIconName;
  label: string;
  tone: StatusTone;
}

export interface FollowReport {
  icons: Array<StatusIcon>;
  /** null while the times show. */
  message: { text: string; tone: StatusTone } | null;
  /** This device needs an API key, which the follow page asks for. */
  needsKey: boolean;
}

/** `session` is null when follow mode is not configured; `reading` is the
 *  audio position in the open book, null while there is none. */
export function followStatus(
  session: Pick<FollowState, "status" | "resolution"> | null,
  reading: ClockReading | null,
): FollowReport {
  const connection = connectionIcon(session);
  const needsKey =
    session?.status === "no-key" || session?.status === "rejected";
  const blocked = session === null || needsKey;
  const clock = blocked && !reading ? null : clockIcon(session, reading);
  // The most useful thing to say: what stops the connection, then what is
  // wrong with the item, then what the connection is doing.
  const about =
    clock &&
    (clock.name === "not-in-library" || connection.name === "connected")
      ? clock
      : connection;
  return {
    icons: clock ? [connection, clock] : [connection],
    message: reading ? null : { text: about.label, tone: about.tone },
    needsKey,
  };
}

function connectionIcon(
  session: Pick<FollowState, "status"> | null,
): StatusIcon {
  switch (session?.status) {
    case undefined:
      return {
        name: "disconnected",
        label: "Follow mode is not configured",
        tone: "error",
      };
    case "no-key":
      return { name: "disconnected", label: "No key: set one", tone: "error" };
    case "rejected":
      return {
        name: "disconnected",
        label: "Key rejected: set a new key",
        tone: "error",
      };
    case "idle":
    case "connecting":
      return { name: "connecting", label: "Connecting", tone: "quiet" };
    case "reconnecting":
      return { name: "connecting", label: "Reconnecting", tone: "warning" };
    case "authenticated":
      return { name: "connected", label: "Connected", tone: "quiet" };
  }
}

function clockIcon(
  session: Pick<FollowState, "resolution"> | null,
  reading: ClockReading | null,
): StatusIcon {
  if (reading) {
    return reading.frozen
      ? {
          name: "frozen",
          label: `Frozen: no tick for ${FREEZE_AFTER_MS / 1000} s`,
          tone: "quiet",
        }
      : { name: "playing", label: "Playing", tone: "quiet" };
  }
  // audiobookshelf moved to an item that won't open a book here.
  const result = session?.resolution?.result;
  if (result && "unmatched" in result) {
    return {
      name: "not-in-library",
      label: `Not in this library: ${result.title}`,
      tone: "warning",
    };
  }
  if (result && "unknown" in result) {
    return {
      name: "not-in-library",
      label: "Can't identify the item playing yet",
      tone: "warning",
    };
  }
  return { name: "waiting", label: "Waiting for playback", tone: "quiet" };
}

/** At most three characters for four days, so that the bar doesn't shift: 9s,
 *  75s, 12m, 3h. */
export function formatTickAge(ms: number): string {
  const sec = Math.round(ms / 1000);
  if (sec < 100) return `${sec}s`;
  const min = Math.round(sec / 60);
  return min < 100 ? `${min}m` : `${Math.round(min / 60)}h`;
}
