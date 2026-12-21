<script lang="ts">
  import * as m from "$shared/i18n/messages";
  import { MoreVerticalIcon, PuzzleIcon } from "@hugeicons/core-free-icons";
  import { commands } from "$shared/ipc/bindings";
  import { webext } from "$domain/webext";
  import { tabs } from "$domain/tabs";
  import { toggleMenu } from "$session/toolbar-menu";
  import * as notices from "$session/notice.svelte";
  import IconButton from "$shared/ui/IconButton";
  import { loadExtensionsMenu, PinnedExtensions } from "$features/extensions";

  // Zephium Omni: what Chrome and Firefox keep at the end of the toolbar.
  // Pinned extensions, every extension behind the puzzle piece, and the
  // browser's menu. The puzzle's list, where extensions are also pinned, is
  // drawn by the frame, held above the page; only the browser's menu is
  // native.

  type Loaded<T extends () => Promise<{ default: unknown }>> = Awaited<ReturnType<T>>["default"];
  type Open<View> = { anchor: HTMLElement; profile: string | null; View: View };
  let list = $state.raw<Open<Loaded<typeof loadExtensionsMenu>> | null>(null);
  const profileNow = () => tabs.profile()?.id ?? null;

  // The list is code only this choice needs; it stays out of startup.
  function openList(anchor: HTMLElement) {
    const profile = profileNow();
    void loadExtensionsMenu().then(
      ({ default: View }) => {
        if (anchor.isConnected && profileNow() === profile) list = { anchor, profile, View };
      },
      () => notices.show(m.panel_action_failed(), "data"),
    );
  }

  function openMenu(event: MouseEvent) {
    const target = event.currentTarget;
    if (!(target instanceof HTMLElement)) return null;
    const anchor = target.getBoundingClientRect();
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
      haspopup="dialog"
      onclick={(event: MouseEvent) => {
        if (event.currentTarget instanceof HTMLElement) openList(event.currentTarget);
      }}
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

{#if list && list.profile === profileNow() && webext.isAvailable()}
  <list.View anchor={list.anchor} onclose={() => (list = null)} />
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
