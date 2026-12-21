<script lang="ts">
  import { listFolder } from "../lib/list-folder";
  import { untrack } from "svelte";
  import { ArrowRight01Icon, Folder01Icon, Globe02Icon } from "@hugeicons/core-free-icons";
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
    const response = await listFolder(owner, folder);
    return response.kind === "listing" ? response.items : null;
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
    items = [];
    loaded = false;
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

  // Pages show their site's icon, as in Chrome's bookmark menus. A folder in
  // a menu opens as a submenu holding what it holds, so pointing at it shows
  // its bookmarks; a folder too deep or too full for that opens a menu of its
  // own at the same place, which the button that opened the first one also
  // closes.
  const MENU_ROWS = 64;
  const SUBMENU_ROWS = 24;
  const SUBMENU_FOLDERS = 16;

  const folderName = (item: BookmarkView) => item.title.trim() || m.bookmarks_untitled_folder();

  function pageRow(item: BookmarkView, submenu?: string): ToolbarMenuRow {
    return {
      label: item.title.trim() || item.url || "",
      icon: menuIcon(favicons.mark(item.icon, item.url)?.image) ?? pageMenuIcon(),
      submenu,
      choose: () => open(item, false),
    };
  }

  function folderRow(
    item: BookmarkView,
    anchor: DOMRect,
    key: string,
    submenu?: string,
  ): ToolbarMenuRow {
    return {
      label: `${folderName(item)} ›`,
      icon: folderMenuIcon(),
      submenu,
      choose: () => holdMenu(key, openFolder(item, anchor, key)),
    };
  }

  /** The rows of a menu listing `entries`. Native draws at most MENU_ROWS
   *  rows, submenus' rows included, so folders become submenus in order
   *  while there is room. */
  async function menuRows(
    owner: string,
    entries: readonly BookmarkView[],
    anchor: DOMRect,
    key: string,
  ): Promise<ToolbarMenuRow[]> {
    const morePages = entries.length > MENU_ROWS;
    const listed = entries.slice(0, morePages ? MENU_ROWS - 1 : MENU_ROWS);
    let room = MENU_ROWS - listed.length - Number(morePages);
    let previews = 0;
    const names: string[] = [];
    const rows: ToolbarMenuRow[] = [];
    for (const item of listed) {
      if (item.url !== null) {
        rows.push(pageRow(item));
        continue;
      }
      // Fetch previews one at a time and only when they could fit.
      if (owner !== profile) return [];
      const preview =
        previews < SUBMENU_FOLDERS && Math.min(item.children, SUBMENU_ROWS + 1) <= room + 1;
      if (preview) previews++;
      const children = preview ? await list(owner, item.id) : null;
      if (!children) {
        rows.push(folderRow(item, anchor, key));
        continue;
      }
      const shown = children.slice(0, SUBMENU_ROWS);
      const more = children.length > shown.length;
      // The submenu takes the folder's own row and as many again as it shows.
      const takes = Math.max(1, shown.length + (more ? 1 : 0)) - 1;
      if (takes > room) {
        rows.push(folderRow(item, anchor, key));
        continue;
      }
      room -= takes;
      // Neighbouring rows naming one submenu share it, so two folders of
      // one name are told apart by a mark that draws nothing.
      let name = folderName(item);
      while (names.includes(name)) name += "\u200b";
      names.push(name);
      if (shown.length === 0)
        rows.push({
          label: m.bookmarks_empty_folder(),
          enabled: false,
          submenu: name,
          choose() {},
        });
      for (const child of shown)
        rows.push(child.url === null ? folderRow(child, anchor, key, name) : pageRow(child, name));
      if (more)
        rows.push({
          label: m.bookmarks_folder_rest({ count: children.length }),
          submenu: name,
          choose: () => holdMenu(key, openFolder(item, anchor, key)),
        });
    }
    if (morePages) {
      const rest = entries.slice(listed.length);
      rows.push({
        label: m.bookmarks_next_page({ count: rest.length }),
        choose: () => holdMenu(key, openEntries(owner, rest, anchor, key)),
      });
    }
    return rows;
  }

  async function openFolder(folder: BookmarkView, anchor: DOMRect, key: string, unwrap = true) {
    const owner = profile;
    if (owner === null) return;
    const children = await list(owner, folder.id);
    if (owner !== profile) return;
    if (children === null) {
      await openToolbarMenu(anchor, [
        {
          label: m.bookmarks_folder_failed(),
          choose: () => {
            if (owner === profile) holdMenu(key, openFolder(folder, anchor, key));
          },
        },
      ]);
      return;
    }
    // A single imported root often contains just "Other Bookmarks" or
    // "Bookmarks Menu". Open its contents directly instead of a lone submenu.
    if (
      unwrap &&
      key === "bookmarks-other" &&
      imported(folder) &&
      children.length === 1 &&
      children[0]?.url === null
    ) {
      await openFolder(children[0], anchor, key, false);
      return;
    }
    if (children.length === 0) {
      await openToolbarMenu(anchor, [
        { label: m.bookmarks_empty_folder(), enabled: false, choose() {} },
      ]);
      return;
    }
    await openEntries(owner, children, anchor, key);
  }

  async function openEntries(
    owner: string,
    entries: readonly BookmarkView[],
    anchor: DOMRect,
    key: string,
  ) {
    const rows = await menuRows(owner, entries, anchor, key);
    if (owner !== profile) return;
    await openToolbarMenu(anchor, rows);
  }

  function openRest(event: MouseEvent) {
    const target = event.currentTarget;
    if (!(target instanceof HTMLElement) || !row || profile === null) return;
    const owner = profile;
    const edge = row.getBoundingClientRect().right;
    const cut = [...row.children].flatMap((child, index) =>
      child.getBoundingClientRect().right > edge + 1 && shown[index] ? [shown[index]] : [],
    );
    if (cut.length === 0) return;
    const anchor = target.getBoundingClientRect();
    toggleMenu("bookmarks-more", () => openEntries(owner, cut, anchor, "bookmarks-more"));
  }

  function openOthers(event: MouseEvent) {
    const target = event.currentTarget;
    if (!(target instanceof HTMLElement) || profile === null) return;
    const owner = profile;
    const anchor = target.getBoundingClientRect();
    // One import opens straight into its folder; several list theirs.
    const key = "bookmarks-other";
    if (others.length === 1) toggleMenu(key, () => openFolder(others[0]!, anchor, key));
    else if (others.length > 1) toggleMenu(key, () => openEntries(owner, others, anchor, key));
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
              lit
              fallback={Globe02Icon}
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
