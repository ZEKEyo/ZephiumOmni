<script lang="ts">
  import * as m from "$shared/i18n/messages";
  import { MoreVerticalIcon, PuzzleIcon } from "@hugeicons/core-free-icons";
  import { commands } from "$shared/ipc/bindings";
  import { extensions } from "$domain/extensions";
  import { webext } from "$domain/webext";
  import { tabs } from "$domain/tabs";
  import { surface } from "$domain/surface";
  import {
    holdMenu,
    openToolbarMenu,
    toggleMenu,
    type ToolbarMenuRow,
  } from "$session/toolbar-menu";
  import * as notices from "$session/notice.svelte";
  import IconButton from "$shared/ui/IconButton";
  import { loadToolbarPins, PinnedExtensions } from "$features/extensions";

  type PinList = Awaited<ReturnType<typeof loadToolbarPins>>["default"];
  let pinList = $state.raw<{
    anchor: HTMLElement;
    profile: string | null;
    View: PinList;
  } | null>(null);

  // The checklist is code only this choice needs; it stays out of startup.
  function openPinList(anchor: HTMLElement, profile: string | null) {
    void loadToolbarPins().then(
      ({ default: View }) => {
        if (anchor.isConnected && (tabs.profile()?.id ?? null) === profile)
          pinList = { anchor, profile, View };
      },
      () => notices.show(m.panel_action_failed(), "data"),
    );
  }

  // Zephium Omni: what Chrome and Firefox keep at the end of the toolbar.
  // Pinned extensions, every extension behind the puzzle piece, and the
  // browser's menu. The native menu hands pinning to a persistent checklist.

  function anchorOf(event: MouseEvent): DOMRect | null {
    const target = event.currentTarget;
    return target instanceof HTMLElement ? target.getBoundingClientRect() : null;
  }

  function openExtensions(event: MouseEvent) {
    const trigger = event.currentTarget;
    if (!(trigger instanceof HTMLElement)) return null;
    const anchor = trigger.getBoundingClientRect();
    const profile = tabs.profile()?.id ?? null;
    const tab = tabs.activeId();
    // Each extension once, by its icon and name, as Chrome's puzzle menu
    // lists them: choosing one runs it on this page. Pinning sits behind one
    // row below, a check mark per extension, so the list stays one row each.
    const rows: ToolbarMenuRow[] = [];
    const enabled = webext.list().filter((extension) => extension.enabled);
    const actions = profile !== null && tab !== null ? extensions.activeActions(profile, tab) : [];
    for (const action of actions) {
      const installed = webext.byInstall(action.runtime.install_id);
      const name = action.label || installed?.name || m.webext_action();
      rows.push({
        label: action.badge ? `${name} (${action.badge})` : name,
        icon: action.icon_rgba_base64,
        enabled: action.enabled,
        choose: () => {
          // The page may have changed while the menu was open.
          if (profile === null || tab === null) return;
          if (tabs.profile()?.id !== profile || tabs.activeId() !== tab) return;
          // Opened from the toolbar, a popup never brings the column out.
          void extensions.invoke(profile, tab, action, anchor);
        },
      });
    }
    // Extensions with no action on this page (the new tab page, the
    // browser's own pages) still have a row, unavailable here.
    for (const extension of enabled) {
      const acting = actions.some((action) => action.runtime.install_id === extension.install_id);
      if (!acting)
        rows.push({
          label: m.toolbar_extension_resting({ name: extension.name }),
          enabled: false,
          choose() {},
        });
    }
    // Keep Pin and Manage reachable even at the native menu's 64-row limit.
    if (rows.length > 60) {
      const rest = rows.splice(59);
      rows.push({
        label: m.tool_more(),
        choose: () => holdMenu("extensions", openToolbarMenu(anchor, rest)),
      });
    }
    if (enabled.length > 0) {
      rows.push("separator", {
        label: m.toolbar_pin_extensions(),
        choose: () => openPinList(trigger, profile),
      });
    }
    if (rows.length > 0) rows.push("separator");
    rows.push({ label: m.webext_manage(), choose: () => void surface.open("extensions") });
    return openToolbarMenu(anchor, rows);
  }

  function openMenu(event: MouseEvent) {
    const anchor = anchorOf(event);
    if (!anchor) return null;
    return commands.profileMenuPopup(anchor.left, anchor.bottom).catch(() => false);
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
      onclick={(event: MouseEvent) => toggleMenu("extensions", () => openExtensions(event))}
    />
  {/if}
  <IconButton
    icon={MoreVerticalIcon}
    label={m.toolbar_menu()}
    buttonSize={28}
    size={16}
    haspopup="menu"
    onclick={(event: MouseEvent) => toggleMenu("browser", () => openMenu(event))}
  />
</div>

{#if pinList && pinList.profile === (tabs.profile()?.id ?? null) && webext.isAvailable()}
  <pinList.View anchor={pinList.anchor} onclose={() => (pinList = null)} />
{/if}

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
