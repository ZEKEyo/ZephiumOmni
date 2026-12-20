<script lang="ts">
  import * as m from "$shared/i18n/messages";
  import { MoreVerticalIcon, PuzzleIcon } from "@hugeicons/core-free-icons";
  import { commands } from "$shared/ipc/bindings";
  import { extensions } from "$domain/extensions";
  import { webext } from "$domain/webext";
  import { tabs } from "$domain/tabs";
  import { surface } from "$domain/surface";
  import { holdWhilePopupOpen } from "$session/popup-hold";
  import { openToolbarMenu, type ToolbarMenuRow } from "$session/toolbar-menu";
  import IconButton from "$shared/ui/IconButton";
  import { PinnedExtensions } from "$features/extensions";

  // Zephium Omni: what Chrome and Firefox keep at the end of the toolbar.
  // Pinned extensions, every extension behind the puzzle piece, and the
  // browser's menu. Each menu is native, so it stands over the page.

  function anchorOf(event: MouseEvent): DOMRect | null {
    const target = event.currentTarget;
    return target instanceof HTMLElement ? target.getBoundingClientRect() : null;
  }

  function openExtensions(event: MouseEvent) {
    const anchor = anchorOf(event);
    const profile = tabs.profile()?.id ?? null;
    const tab = tabs.activeId();
    if (!anchor) return;
    const rows: ToolbarMenuRow[] = [];
    // Pinning, as Chrome's puzzle menu offers it: a pinned extension's
    // button stands in the toolbar beside this one.
    const pins: ToolbarMenuRow[] = [];
    if (profile !== null && tab !== null) {
      for (const action of extensions.activeActions(profile, tab)) {
        const installed = webext.byInstall(action.runtime.install_id);
        const name = action.label || installed?.name || m.webext_action();
        if (installed) {
          const pinned = installed.pinned;
          const title = installed.name || name;
          pins.push({
            label: pinned
              ? m.toolbar_unpin_extension({ name: title })
              : m.toolbar_pin_extension({ name: title }),
            choose: () => void webext.setPinned(installed.id, !pinned),
          });
        }
        rows.push({
          label: action.badge ? `${name} (${action.badge})` : name,
          icon: action.icon_rgba_base64,
          enabled: action.enabled,
          choose: () => {
            // The page may have changed while the menu was open.
            if (tabs.profile()?.id !== profile || tabs.activeId() !== tab) return;
            if (action.presents_popup) holdWhilePopupOpen();
            void extensions.invoke(profile, tab, action, anchor);
          },
        });
      }
    }
    if (pins.length > 0) rows.push("separator", ...pins);
    if (rows.length > 0) rows.push("separator");
    rows.push({ label: m.webext_manage(), choose: () => void surface.open("extensions") });
    openToolbarMenu(anchor, rows);
  }

  function openMenu(event: MouseEvent) {
    const anchor = anchorOf(event);
    if (anchor) void commands.profileMenuPopup(anchor.left, anchor.bottom).catch(() => false);
  }
</script>

<div class="toolbar-actions" role="group" aria-label={m.utilities()}>
  <PinnedExtensions toolbar />
  {#if webext.isAvailable()}
    <IconButton
      icon={PuzzleIcon}
      label={m.webext_page_title()}
      buttonSize={28}
      size={16}
      haspopup="menu"
      onclick={openExtensions}
    />
  {/if}
  <IconButton
    icon={MoreVerticalIcon}
    label={m.toolbar_menu()}
    buttonSize={28}
    size={16}
    haspopup="menu"
    onclick={openMenu}
  />
</div>

<style>
  .toolbar-actions {
    display: flex;
    flex: none;
    gap: 2px;
    align-items: center;
    min-width: 0;
    height: 34px;
  }
</style>
