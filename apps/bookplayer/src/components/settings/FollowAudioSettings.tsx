/** The settings panel's Audio group in follow mode, where the audio is
 *  another client's: how far to lead it, and how to stop following it. */

import { useNavigate } from "@tanstack/react-router";
import { MoveHorizontal, createLucideIcon } from "lucide-react";

import {
  ActionRow,
  SettingsGroup,
  StepperRow,
} from "#/components/settings/rows";
import { nudgeFollowOffset } from "#/lib/follow-session";

/** Lucide has no eject: a triangle over a bar, in its stroke style. */
const Eject = createLucideIcon("eject", [
  ["path", { d: "M12 5 19 14H5Z", key: "triangle" }],
  ["path", { d: "M5 19h14", key: "bar" }],
]);

interface FollowAudioSettingsProps {
  bookId: string;
  /** Absent when follow mode is not configured: there is nothing to lead. */
  offsetSec?: number;
}

export function FollowAudioSettings({
  bookId,
  offsetSec,
}: FollowAudioSettingsProps) {
  const navigate = useNavigate();
  return (
    <SettingsGroup title="Audio">
      {offsetSec !== undefined && (
        <StepperRow
          icon={MoveHorizontal}
          name="Offset"
          value={`${offsetSec > 0 ? "+" : ""}${offsetSec.toFixed(1)} s`}
          canStep={{ down: true, up: true }}
          onStep={nudgeFollowOffset}
        />
      )}
      {/* Back to local mode, on the same book. */}
      <ActionRow
        icon={Eject}
        name="Stop following"
        onPress={() =>
          void navigate({ to: "/player/$bookId", params: { bookId } })
        }
      />
    </SettingsGroup>
  );
}
