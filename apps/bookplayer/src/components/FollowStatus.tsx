/**
 * How follow mode's bottom bar draws the follow status: its icons, and its
 * message while there are no times. Both lead to the follow page when this
 * device needs an API key.
 */

import { Link } from "@tanstack/react-router";
import {
  Check,
  CircleAlert,
  Ellipsis,
  LoaderCircle,
  Play,
  Snowflake,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import type {
  FollowReport,
  StatusIconName,
  StatusTone,
} from "#/lib/follow-status";

const ICONS: Record<StatusIconName, LucideIcon> = {
  connected: Check,
  connecting: LoaderCircle,
  disconnected: X,
  playing: Play,
  frozen: Snowflake,
  waiting: Ellipsis,
  "not-in-library": CircleAlert,
};

const MOTION: Partial<Record<StatusIconName, string>> = {
  connecting: "animate-spin",
};

/** "quiet" is all well: as dim as the rest of the bottom bar. */
const TONES: Record<StatusTone, string> = {
  quiet: "text-faint",
  warning: "text-warning",
  error: "text-error",
};

export function FollowIcons({ status }: { status: FollowReport }) {
  return (
    <KeyLink needed={status.needsKey}>
      <span className="flex items-center gap-1">
        {status.icons.map(({ name, label, tone }) => {
          const Icon = ICONS[name];
          return (
            <span key={name} role="img" aria-label={label} title={label}>
              <Icon
                className={`h-4 w-4 ${TONES[tone]} ${MOTION[name] ?? ""}`}
                aria-hidden
              />
            </span>
          );
        })}
      </span>
    </KeyLink>
  );
}

export function FollowMessage({ status }: { status: FollowReport }) {
  if (!status.message) return null;
  const { text, tone } = status.message;
  return (
    <KeyLink needed={status.needsKey}>
      <p className={`truncate ${TONES[tone]}`} title={text}>
        {text}
      </p>
    </KeyLink>
  );
}

function KeyLink({
  needed,
  children,
}: {
  needed: boolean;
  children: ReactNode;
}) {
  return needed ? (
    <Link
      to="/player/follow"
      className="block py-2 outline-none focus-visible:ring-2 focus-visible:ring-focus"
    >
      {children}
    </Link>
  ) : (
    children
  );
}
