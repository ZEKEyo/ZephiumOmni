<script lang="ts">
  import * as m from "$shared/i18n/messages";
  import { preferences } from "$domain/preferences";
  import { IS_WINDOWS } from "$shared/platform";
  import Select from "$shared/ui/Select";
  import SettingsGroup from "$shared/ui/SettingsGroup";
  import SettingsRow from "$shared/ui/SettingsRow";
  import BackupRestore from "../BackupRestore.svelte";
  import ClassicPreset from "../ClassicPreset.svelte";
  import ImportExtensions from "../ImportExtensions.svelte";
  import PreferenceSelect from "../PreferenceSelect.svelte";
  import PreferenceSwitch from "../PreferenceSwitch.svelte";

  // Zephium Omni: every setting the fork adds or leans on, in one place, for
  // someone coming from Zephium. Each stays on its own page too; these rows
  // write the same preferences.
  const CHANGES = [
    m.omni_change_toolbar,
    m.omni_change_extensions,
    m.omni_change_star,
    m.omni_change_bar,
    m.omni_change_prompts,
    m.omni_change_sidebar,
    m.omni_change_import_extensions,
  ];
</script>

<p class="omni-intro">{m.omni_intro()}</p>

<SettingsGroup title={m.settings_classic_group()}><ClassicPreset /></SettingsGroup>

<SettingsGroup title={m.omni_group_layout()}>
  <PreferenceSelect id="tabs.layout" preference="ui.tab-layout" />
  <PreferenceSwitch id="tabs.bookmarks-bar" preference="ui.bookmarks-bar" />
  <PreferenceSwitch id="tabs.extension-pin-sort" preference="ui.extension-pin-sort" />
  <PreferenceSelect id="tabs.page-edges" preference="ui.page-edges" />
  {#if IS_WINDOWS}<PreferenceSelect
      id="tabs.window-controls"
      preference="ui.window-controls"
    />{/if}
  <SettingsRow
    settingId="appearance.sidebar"
    title={m.settings_sidebar()}
    description={m.settings_sidebar_desc()}
  >
    <Select
      label={m.settings_sidebar()}
      labelHidden
      value={preferences.value("sidebar.mode")}
      disabled={preferences.saving()}
      options={[
        { value: "default", label: m.settings_expanded() },
        IS_WINDOWS
          ? { value: "compact", label: m.settings_compact() }
          : { value: "hidden", label: m.settings_hidden() },
        { value: "off", label: m.settings_sidebar_off() },
      ]}
      onchange={(v) => void preferences.set("sidebar.mode", v)}
    />
  </SettingsRow>
</SettingsGroup>

<SettingsGroup title={m.omni_extensions_title()}><ImportExtensions /></SettingsGroup>

<SettingsGroup title={m.pref_general_backup()}><BackupRestore /></SettingsGroup>

<SettingsGroup title={m.omni_group_changes()}>
  <ul class="omni-changes">
    {#each CHANGES as change (change)}<li>{change()}</li>{/each}
  </ul>
</SettingsGroup>

<style>
  .omni-intro {
    margin: 0 0 16px;
    color: var(--color-label-secondary);
    font-size: var(--text-label);
    line-height: 1.5;
  }

  .omni-changes {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin: 0;
    padding: 12px 16px 12px 32px;
    color: var(--color-text);
    font-size: var(--text-label);
    line-height: 1.45;
  }
</style>
