<script lang="ts">
  import { untrack } from "svelte";
  import { ArrowRight01Icon, Folder01Icon } from "@hugeicons/core-free-icons";
  import type { BookmarkView } from "$shared/ipc/bindings";
  import { commands } from "$shared/ipc/bindings";
  import { browserImport } from "$domain/browser-import";
  import { favicons } from "$domain/favicons";
  import { surface } from "$domain/surface";
  import { tabs } from "$domain/tabs";
  import { uiCommands } from "$domain/ui-commands";
  import {
    folderMenuIcon,
    holdMenu,
    menuIcon,
    openToolbarMenu,
    pageMenuIcon,
    toggleMenu,
    type ToolbarMenuRow,
  } from "$session/toolbar-menu";
  import * as tools from "$session/tools.svelte";
  import FavIcon from "$shared/ui/FavIcon";
  import Icon from "$shared/ui/Icon";
  import * as m from "$shared/i18n/messages";

  // Zephium Omni: the top level of the bookmarks, in a row under the
  // toolbar, as Chrome and Firefox keep them. Native owns the tree; the bar
  // reads it again whenever it may have changed.

  let profile = $derived(tabs.profile()?.id ?? null);
  let items = $state.raw<BookmarkView[]>([]);
  // What an import brought over beside the browser's own bar ("Imported
  // from Firefox") waits behind one button at the row's end, as Chrome
  // keeps "Other bookmarks" there; the row shows the rest.
  const imported = (item: BookmarkView) => item.url === null && /^Imported from /.test(item.title);
  let shown = $derived(items.filter((item) => !imported(item)));
  let others = $derived(items.filter(imported));
  let loaded = $state(false);
  let row = $state<HTMLElement>();
  let overflowing = $state(false);
  let reads = 0;

  async function list(owner: string, folder: string | null): Promise<BookmarkView[] | null> {
    try {
      const response = await commands.bookmarkCall(owner, { kind: "list", folder });
      return response.kind === "listing" ? response.items : null;
    } catch {
      return null;
    }
  }

  async function refresh() {
    const owner = profile;
    const read = ++reads;
    if (owner === null) {
      items = [];
      return;
    }
    const listed = await list(owner, null);
    if (read !== reads || owner !== profile || listed === null) return;
    items = listed;
    loaded = true;
  }

  // A new profile, a bookmark just added, the panel closing after edits, or
  // the window coming back: each may have changed what the bar shows.
  $effect(() => {
    void profile;
    untrack(() => void refresh());
  });
  let handled = 0;
  $effect(() => {
    const command = uiCommands.uiCommand();
    if (command.seq === 0 || command.seq === handled) return;
    handled = command.seq;
    if (command.id.startsWith("bookmark.added=")) untrack(() => void refresh());
  });
  let shownTool: string | null = null;
  $effect(() => {
    const tool = tools.activeTool();
    untrack(() => {
      if (shownTool === "bookmarks" && tool !== "bookmarks") void refresh();
      shownTool = tool;
    });
  });
  // An import finishing, or a browser page such as Settings closing, may
  // have brought bookmarks over.
  $effect(() => {
    void browserImport.current()?.finished;
    void surface.currentPage();
    untrack(() => void refresh());
  });
  $effect(() => {
    const focused = () => void refresh();
    window.addEventListener("focus", focused);
    return () => window.removeEventListener("focus", focused);
  });

  // Whether some of the row is cut off, so the chevron offers the rest.
  $effect(() => {
    void shown;
    const element = row;
    if (!element) return;
    const measure = () => (overflowing = element.scrollWidth > element.clientWidth + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  });

  function open(item: BookmarkView, newTab: boolean) {
    if (item.url) void commands.browserOpenUrl(item.url, newTab);
  }

  function click(event: MouseEvent, item: BookmarkView) {
    if (item.url === null) {
      const target = event.currentTarget;
      if (!(target instanceof HTMLElement)) return;
      const key = `bookmark-folder:${item.id}`;
      toggleMenu(key, () => openFolder(item, target.getBoundingClientRect(), key));
      return;
    }
    open(item, event.ctrlKey || event.metaKey || event.shiftKey);
  }

  function auxclick(event: MouseEvent, item: BookmarkView) {
    if (event.button !== 1 || item.url === null) return;
    event.preventDefault();
    open(item, true);
  }

  // Folders show a folder and pages their site's icon, as in Chrome's
  // bookmark menus. A folder opens in a menu of its own at the same place,
  // which the button that opened the first one also closes.
  function rowsFor(
    entries: readonly BookmarkView[],
    anchor: DOMRect,
    key: string,
  ): ToolbarMenuRow[] {
    return entries.map((item) =>
      item.url === null
        ? {
            label: `${item.title || m.bookmarks_untitled_folder()} ›`,
            icon: folderMenuIcon(),
            choose: () => holdMenu(key, openFolder(item, anchor, key)),
          }
        : {
            label: item.title || item.url,
            icon: menuIcon(favicons.mark(item.icon, item.url)?.image) ?? pageMenuIcon(),
            choose: () => open(item, false),
          },
    );
  }

  async function openFolder(folder: BookmarkView, anchor: DOMRect, key: string) {
    const owner = profile;
    if (owner === null) return;
    const children = await list(owner, folder.id);
    if (children === null || owner !== profile) return;
    if (children.length === 0) {
      await openToolbarMenu(anchor, [
        { label: m.bookmarks_empty_folder(), enabled: false, choose() {} },
      ]);
      return;
    }
    await openToolbarMenu(anchor, rowsFor(children, anchor, key));
  }

  function openRest(event: MouseEvent) {
    const target = event.currentTarget;
    if (!(target instanceof HTMLElement) || !row) return;
    const edge = row.getBoundingClientRect().right;
    const cut = [...row.children].flatMap((child, index) =>
      child.getBoundingClientRect().right > edge + 1 && shown[index] ? [shown[index]] : [],
    );
    if (cut.length === 0) return;
    const anchor = target.getBoundingClientRect();
    toggleMenu("bookmarks-more", () =>
      openToolbarMenu(anchor, rowsFor(cut, anchor, "bookmarks-more")),
    );
  }

  function openOthers(event: MouseEvent) {
    const target = event.currentTarget;
    if (!(target instanceof HTMLElement)) return;
    const anchor = target.getBoundingClientRect();
    // One import opens straight into its folder; several list theirs.
    const key = "bookmarks-other";
    if (others.length === 1) toggleMenu(key, () => openFolder(others[0]!, anchor, key));
    else if (others.length > 1)
      toggleMenu(key, () => openToolbarMenu(anchor, rowsFor(others, anchor, key)));
  }
</script>

<div class="bookmarks-bar" data-tauri-drag-region>
  {#if loaded && shown.length === 0}
    <p class="hint" data-tauri-drag-region>{m.bookmarks_bar_hint()}</p>
  {/if}
  <ul class="row" bind:this={row} aria-label={m.bookmarks_bar()}>
    {#each shown as item (item.id)}
      <li>
        <button
          type="button"
          class="mark"
          title={item.url ?? item.title}
          onclick={(event) => click(event, item)}
          onauxclick={(event) => auxclick(event, item)}
        >
          {#if item.url === null}
            <Icon icon={Folder01Icon} size={14} />
          {:else}
            <FavIcon
              image={favicons.mark(item.icon, item.url)?.image ?? null}
              tone={favicons.mark(item.icon, item.url)?.tone}
              size={14}
            />
          {/if}
          {#if item.title}<span class="title">{item.title}</span>{/if}
        </button>
      </li>
    {/each}
  </ul>
  {#if overflowing}
    <button type="button" class="mark more" aria-label={m.bookmarks_bar_more()} onclick={openRest}>
      <Icon icon={ArrowRight01Icon} size={14} />
    </button>
  {/if}
  {#if others.length > 0}
    <span class="rule" aria-hidden="true"></span>
    <button type="button" class="mark others" aria-haspopup="menu" onclick={openOthers}>
      <Icon icon={Folder01Icon} size={14} />
      <span class="title">{m.bookmarks_other()}</span>
    </button>
  {/if}
</div>

<style>
  .bookmarks-bar {
    display: flex;
    flex: none;
    gap: 2px;
    align-items: center;
    height: 32px;
    padding-block-end: 4px;
    padding-inline: 8px;
    min-width: 0;
  }

  .row {
    display: flex;
    flex: 1;
    gap: 2px;
    min-width: 0;
    margin: 0;
    padding: 0;
    overflow: hidden;
    list-style: none;
  }

  .row:empty {
    display: none;
  }

  .mark {
    display: flex;
    flex: none;
    gap: 6px;
    align-items: center;
    max-width: 180px;
    height: 26px;
    padding-inline: 8px;
    border: 0;
    border-radius: var(--radius-capsule);
    background: none;
    color: var(--color-label-secondary);
    font-size: var(--text-label);
    cursor: default;
  }

  .mark:hover,
  .mark:focus-visible {
    background: var(--row-hover);
    color: var(--color-text);
  }

  .mark:focus-visible {
    outline: 2px solid var(--color-ring);
    outline-offset: -2px;
  }

  .mark:active {
    background: var(--row-pressed);
  }

  .rule {
    flex: none;
    width: 1px;
    height: 16px;
    margin-inline: 2px;
    background: var(--color-border);
  }

  .title {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .hint {
    margin: 0;
    padding-inline: 8px;
    overflow: hidden;
    color: var(--color-muted);
    font-size: var(--text-label);
    white-space: nowrap;
    text-overflow: ellipsis;
  }
</style>
