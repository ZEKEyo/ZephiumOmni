<script lang="ts">
  import * as m from "$shared/i18n/messages";
  import { ArrowLeft02Icon, ArrowRight02Icon, Refresh01Icon } from "@hugeicons/core-free-icons";
  import { tabs } from "$domain/tabs";
  import { commands } from "$shared/ipc/bindings";
  import IconButton from "$shared/ui/IconButton";

  let active = $derived(tabs.activeTab());

  // As in the sidebar's head: a held press or a right click lists the pages
  // behind or ahead in a native menu.
  function openHistoryMenu(forward: boolean, anchor: DOMRect) {
    const id = tabs.activeId();
    if (id) void commands.historyMenuPopup(id, forward, anchor.left, anchor.bottom);
  }
</script>

<!-- Back, forward and reload ahead of the address field when tabs sit on top. -->
<div class="page-navigation" role="group" aria-label={m.ui_navigation()}>
  <IconButton
    icon={ArrowLeft02Icon}
    label={m.ui_back()}
    buttonSize={28}
    size={16}
    disabled={active?.can_go_back !== true}
    onclick={tabs.backActive}
    onmenu={(anchor) => openHistoryMenu(false, anchor)}
  />
  <IconButton
    icon={ArrowRight02Icon}
    label={m.ui_forward()}
    buttonSize={28}
    size={16}
    disabled={active?.can_go_forward !== true}
    onclick={tabs.forwardActive}
    onmenu={(anchor) => openHistoryMenu(true, anchor)}
  />
  <IconButton
    icon={Refresh01Icon}
    label={m.ui_reload()}
    buttonSize={28}
    size={16}
    disabled={active === undefined}
    onclick={tabs.reloadActive}
  />
</div>

<style>
  .page-navigation {
    display: flex;
    flex: none;
    gap: 2px;
    align-items: center;
    height: 34px;
  }
</style>
