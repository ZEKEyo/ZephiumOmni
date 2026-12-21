<script lang="ts">
  import { onMount, tick } from "svelte";
  import {
    ArrowLeft01Icon,
    ArrowRight01Icon,
    Folder01Icon,
    Globe02Icon,
  } from "@hugeicons/core-free-icons";
  import { favicons } from "$domain/favicons";
  import { holdChromeModal } from "$domain/surface";
  import { commands, type BookmarkView } from "$shared/ipc/bindings";
  import FavIcon from "$shared/ui/FavIcon";
  import Icon from "$shared/ui/Icon";
  import * as m from "$shared/i18n/messages";
  import { listFolder } from "../lib/list-folder";

  // Zephium Omni: every folder on the bookmarks bar, its overflow arrow and
  // Other bookmarks open here. The frame draws it, held above the page.
  let {
    anchor,
    roots,
    owner,
    label,
    onclose,
  }: {
    anchor: HTMLElement;
    /** One folder opens with its contents; anything else lists as given. */
    roots: BookmarkView[];
    owner: string;
    label: string;
    onclose: () => void;
  } = $props();

  let dialog: HTMLDialogElement;
  let items = $state.raw<BookmarkView[]>([]);
  let history = $state.raw<BookmarkView[][]>([]);
  let loading = $state(false);
  let failed = $state.raw<BookmarkView | null>(null);
  let limit = $state(64);
  let generation = 0;

  onMount(() => {
    // The native page sits above the frame, even above its top layer.
    const release = holdChromeModal();
    const rect = anchor.getBoundingClientRect();
    dialog.style.top = `${rect.bottom + 4}px`;
    dialog.style.left = `${Math.max(4, Math.min(rect.left, window.innerWidth - 324))}px`;
    dialog.showModal();
    const only = roots.length === 1 ? roots[0] : undefined;
    if (only && only.url === null) {
      void load(only, only.title.startsWith("Imported from "));
    } else {
      display(roots);
    }
    return () => {
      generation++;
      dialog.close();
      release();
      anchor.focus({ preventScroll: true });
    };
  });

  function display(rows: BookmarkView[]) {
    items = rows;
    loading = false;
    failed = null;
    limit = 64;
    dialog.scrollTop = 0;
    void tick().then(() => dialog?.querySelector<HTMLButtonElement>("button")?.focus());
  }

  async function load(folder: BookmarkView, unwrap = false): Promise<void> {
    const read = ++generation;
    loading = true;
    failed = null;
    const result = await listFolder(owner, folder.id);
    if (read !== generation) return;
    if (result.kind !== "listing") {
      display([]);
      failed = folder;
      return;
    }
    const only = result.items[0];
    if (unwrap && result.items.length === 1 && only?.url === null) {
      await load(only);
      return;
    }
    display(result.items);
  }

  function choose(item: BookmarkView, event: MouseEvent) {
    if (item.url === null) {
      history = [...history, items];
      void load(item);
      return;
    }
    const newTab = event.button === 1 || event.ctrlKey || event.metaKey || event.shiftKey;
    onclose();
    void commands.browserOpenUrl(item.url, newTab).catch(() => false);
  }

  function back() {
    const previous = history.at(-1);
    if (!previous) return;
    generation++;
    history = history.slice(0, -1);
    display(previous);
  }
</script>

<dialog
  bind:this={dialog}
  aria-label={label}
  oncancel={onclose}
  onclick={(event) => {
    if (event.target === dialog) onclose();
  }}
>
  <div class="listing">
    {#if history.length}
      <button type="button" onclick={back}
        ><Icon icon={ArrowLeft01Icon} size={15} />{m.bookmarks_back()}</button
      >
    {/if}
    {#if loading}
      <p role="status">{m.surface_loading()}</p>
    {:else if failed}
      <button type="button" class="retry" onclick={() => failed && load(failed)}
        >{m.bookmarks_folder_failed()}</button
      >
    {:else if !items.length}
      <p>{m.bookmarks_empty_folder()}</p>
    {:else}
      {#each items.slice(0, limit) as item (item.id)}
        <button
          type="button"
          class="entry"
          title={item.url ?? item.title}
          onclick={(event) => choose(item, event)}
          onauxclick={(event) => {
            if (event.button === 1 && item.url !== null) {
              event.preventDefault();
              choose(item, event);
            }
          }}
        >
          {#if item.url === null}
            <Icon icon={Folder01Icon} size={15} />
          {:else}
            <FavIcon
              image={favicons.mark(item.icon, item.url)?.image ?? null}
              size={15}
              lit
              fallback={Globe02Icon}
            />
          {/if}
          <span>{item.title.trim() || item.url || m.bookmarks_untitled_folder()}</span>
          {#if item.url === null}<Icon icon={ArrowRight01Icon} size={15} />{/if}
        </button>
      {/each}
      {#if items.length > limit}
        <button type="button" onclick={() => (limit += 64)}
          >{m.bookmarks_next_page({ count: items.length - limit })}</button
        >
      {/if}
    {/if}
  </div>
</dialog>

<style>
  dialog {
    position: fixed;
    margin: 0;
    padding: 0;
    width: min(320px, calc(100vw - 8px));
    max-height: min(480px, 65vh);
    overflow-y: auto;
    background: var(--color-raised);
    border: 1px solid var(--color-border-strong);
    border-radius: var(--radius-card);
    box-shadow: var(--shadow-overlay);
    color: var(--color-text);
    font-size: var(--text-label);
  }

  dialog::backdrop {
    background: transparent;
  }

  .listing {
    padding: 4px;
  }

  button,
  p {
    display: flex;
    gap: 8px;
    align-items: center;
    width: 100%;
    min-height: 32px;
    margin: 0;
    padding: 6px 10px;
    border: 0;
    border-radius: var(--radius-capsule);
    background: none;
    color: inherit;
    text-align: start;
  }

  button:hover,
  button:focus-visible {
    background: var(--row-hover);
  }

  button:focus-visible {
    outline: 2px solid var(--color-ring);
    outline-offset: -2px;
  }

  span {
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>
