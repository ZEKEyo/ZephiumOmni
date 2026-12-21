<script lang="ts">
  import * as m from "$shared/i18n/messages";
  import SettingsGroup from "$shared/ui/SettingsGroup";
  import PreferenceSelect from "../PreferenceSelect.svelte";
  import PreferenceSwitch from "../PreferenceSwitch.svelte";
  import { IS_WINDOWS } from "$shared/platform";
</script>

<SettingsGroup title={m.settings_appearance()}>
  <PreferenceSelect id="tabs.layout" preference="ui.tab-layout" />
  <PreferenceSelect id="tabs.page-edges" preference="ui.page-edges" />
  <PreferenceSwitch id="tabs.bookmarks-bar" preference="ui.bookmarks-bar" />
  <PreferenceSwitch id="tabs.extension-pin-sort" preference="ui.extension-pin-sort" />
  {#if IS_WINDOWS}<PreferenceSelect
      id="tabs.window-controls"
      preference="ui.window-controls"
    />{/if}
</SettingsGroup>
<SettingsGroup title={m.tabs_group_opening()}
  ><PreferenceSelect id="tabs.new-position" preference="tabs.new-position" /><PreferenceSelect
    id="tabs.external"
    preference="tabs.external-position"
  /><PreferenceSwitch id="tabs.duplicates" preference="tabs.switch-to-open" /><PreferenceSwitch
    id="tabs.automatic-pip"
    preference="tabs.automatic-pip"
  /></SettingsGroup
>
<SettingsGroup title={m.tabs_group_closing()}
  ><PreferenceSelect id="tabs.close" preference="tabs.after-close" /><PreferenceSelect
    id="tabs.close-button"
    preference="tabs.close-button"
  /></SettingsGroup
>
<SettingsGroup title={m.tabs_group_archive()}
  ><PreferenceSelect id="tabs.archive" preference="tabs.archive" /></SettingsGroup
>
