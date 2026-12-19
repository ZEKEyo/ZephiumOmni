<script lang="ts">
  import * as m from "$shared/i18n/messages";
  import { preferences, type PreferenceKey } from "$domain/preferences";
  import SettingsRow from "$shared/ui/SettingsRow";
  import Switch from "$shared/ui/Switch";

  // Zephium Omni: one switch for a browser that looks and works like Chrome
  // or Firefox, and back. Each setting is still its own; this only writes
  // them, one after another, as the store admits each write.
  const CLASSIC: readonly (readonly [PreferenceKey, string, string])[] = [
    // key, classic value, Zephium's own
    ["ui.tab-layout", "horizontal", "vertical"],
    ["sidebar.mode", "off", "default"],
    ["ui.page-edges", "edge", "framed"],
    ["ui.window-controls", "always", "hover"],
    ["ui.bookmarks-bar", "true", "false"],
    ["tabs.close-button", "always", "hover"],
    ["work.enabled", "false", "true"],
    ["ai.enabled", "false", "true"],
    ["notes.enabled", "false", "true"],
    ["tasks.enabled", "false", "true"],
    ["time.enabled", "false", "true"],
  ];

  let applying = $state(false);
  let classic = $derived(CLASSIC.every(([key, value]) => preferences.value(key) === value));

  async function choose(on: boolean) {
    if (applying) return;
    applying = true;
    try {
      for (const [key, value, own] of CLASSIC) {
        await preferences.set(key, on ? value : own);
        if (preferences.saveFailed()) break;
      }
    } finally {
      applying = false;
    }
  }
</script>

<SettingsRow
  settingId="general.classic"
  title={m.settings_classic()}
  description={m.settings_classic_desc()}
>
  <Switch
    label={m.settings_classic()}
    labelHidden
    checked={classic}
    disabled={applying || preferences.saving()}
    onchange={(value) => void choose(value)}
  />
</SettingsRow>
