/** The settings panel's App group, the same on every page. */

import { useRouter } from "@tanstack/react-router";
import { FlaskConical, Gauge, KeyRound, RefreshCw } from "lucide-react";

import {
  ActionRow,
  LinkRow,
  SettingsGroup,
  SwitchRow,
} from "#/components/settings/rows";
import { forgetApiKey, useHasApiKey } from "#/lib/follow-session";
import { perfMeterOn } from "#/lib/perf-meter-runtime";
import { createStore, useStore } from "#/lib/store";
import { triggerRescan } from "#/server/library";

/** Outside the component: the panel can close and open while a rescan runs. */
const rescanning = createStore(false);

export function AppSettings() {
  const router = useRouter();
  const scanning = useStore(rescanning);
  const meterOn = useStore(perfMeterOn);
  const hasApiKey = useHasApiKey();

  const rescan = async () => {
    rescanning.set(true);
    try {
      await triggerRescan();
      await router.invalidate();
    } finally {
      rescanning.set(false);
    }
  };

  return (
    <SettingsGroup title="App">
      <ActionRow
        icon={RefreshCw}
        name={scanning ? "Scanning…" : "Rescan library"}
        busy={scanning}
        onPress={() => void rescan()}
      />
      {import.meta.env.DEV && (
        <LinkRow icon={FlaskConical} name="Lab" href="/lab" />
      )}
      <SwitchRow
        icon={Gauge}
        name="Performance meter"
        on={meterOn}
        onChange={perfMeterOn.set}
      />
      {hasApiKey && (
        <ActionRow
          icon={KeyRound}
          name="Forget audiobookshelf key"
          onPress={forgetApiKey}
        />
      )}
    </SettingsGroup>
  );
}
