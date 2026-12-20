<script lang="ts">
  import { untrack } from "svelte";
  import { StarIcon } from "@hugeicons/core-free-icons";
  import { commands } from "$shared/ipc/bindings";
  import { surface } from "$domain/surface";
  import { tabs } from "$domain/tabs";
  import { uiCommands } from "$domain/ui-commands";
  import { openToolbarMenu, toggleMenu } from "$session/toolbar-menu";
  import * as tools from "$session/tools.svelte";
  import IconButton from "$shared/ui/IconButton";
  import * as m from "$shared/i18n/messages";

  // Zephium Omni: the star at the end of the address field, as Chrome and
  // Firefox keep it. Empty, it bookmarks the page; filled, it offers to take
  // the bookmark away again. Native owns the bookmarks; the star reads again
  // whenever they or the page may have changed.

  let profile = $derived(tabs.profile()?.id ?? null);
  let url = $derived(tabs.activeTab()?.url ?? null);
  let web = $derived(surface.currentPage() === null && url !== null && /^https?:\/\//i.test(url));
  /** The bookmarks of exactly this address. */
  let marks = $state.raw<string[]>([]);
  let reads = 0;

  async function refresh() {
    const owner = profile;
    const address = url;
    const read = ++reads;
    if (owner === null || address === null || !web) {
      marks = [];
      return;
    }
    let found: string[] = [];
    try {
      const response = await commands.bookmarkCall(owner, { kind: "search", query: address });
      if (response.kind === "results")
        found = response.items.filter((item) => item.url === address).map((item) => item.id);
    } catch {
      // Unread, the star shows the page as not bookmarked.
    }
    if (read === reads && owner === profile && address === url) marks = found;
  }

  $effect(() => {
    void profile;
    void url;
    void web;
    untrack(() => void refresh());
  });
  let handled = 0;
  $effect(() => {
    const command = uiCommands.uiCommand();
    if (command.seq === 0 || command.seq === handled) return;
    handled = command.seq;
    if (command.id.startsWith("bookmark.")) untrack(() => void refresh());
  });
  // The bookmarks panel closing after edits may have changed this page's.
  let shownTool: string | null = null;
  $effect(() => {
    const tool = tools.activeTool();
    untrack(() => {
      if (shownTool === "bookmarks" && tool !== "bookmarks") void refresh();
      shownTool = tool;
    });
  });
  $effect(() => {
    const focused = () => void refresh();
    window.addEventListener("focus", focused);
    return () => window.removeEventListener("focus", focused);
  });

  async function remove() {
    const owner = profile;
    if (owner === null) return;
    for (const id of marks) {
      try {
        await commands.bookmarkCall(owner, { kind: "remove", id });
      } catch {
        // What was not removed shows again on the next read.
      }
    }
    void refresh();
  }

  function click(event: MouseEvent) {
    if (!web) return;
    if (marks.length === 0) {
      // Native bookmarks the page in front and names it as added.
      void commands.runCommand("bookmark.add").catch(() => {});
      return;
    }
    const target = event.currentTarget;
    if (!(target instanceof HTMLElement)) return;
    toggleMenu("bookmark-star", () =>
      openToolbarMenu(target.getBoundingClientRect(), [
        { label: m.bookmark_star_remove(), choose: () => void remove() },
      ]),
    );
  }
</script>

{#if web}
  <span class="bookmark-star" data-marked={marks.length > 0 || undefined}>
    <IconButton
      icon={StarIcon}
      label={marks.length > 0 ? m.bookmark_star_edit() : m.bookmark_star_add()}
      size={14}
      buttonSize={24}
      haspopup={marks.length > 0 ? "menu" : false}
      onclick={click}
    />
  </span>
{/if}

<style>
  .bookmark-star {
    display: contents;
  }

  .bookmark-star[data-marked] :global(svg) {
    color: var(--color-accent);
  }

  .bookmark-star[data-marked] :global(svg path) {
    fill: currentcolor;
  }
</style>
