<script lang="ts">
  import { onMount, tick } from "svelte";
  import { SvelteSet } from "svelte/reactivity";
  import { PinIcon, Settings02Icon } from "@hugeicons/core-free-icons";
  import { extensions } from "$domain/extensions";
  import { preferences } from "$domain/preferences";
  import { holdChromeModal, surface } from "$domain/surface";
  import { tabs } from "$domain/tabs";
  import { webext } from "$domain/webext";
  import * as notices from "$session/notice.svelte";
  import * as m from "$shared/i18n/messages";
  import type { ExtensionActionView, WebExtensionView } from "$shared/ipc/bindings";
  import Icon from "$shared/ui/Icon";
  import Switch from "$shared/ui/Switch";
  import ExtensionActionIcon from "./ExtensionActionIcon.svelte";
  import { openExtensionSettings } from "../lib/extension-settings";
  import { inToolbarOrder } from "../lib/toolbar-order";

  // Zephium Omni: the puzzle piece's list, drawn by the frame and held above
  // the page as browser dialogs are. Choosing an extension runs it on this
  // page. On the new tab page and the browser's own pages, one with a popup
  // opens it; one that cannot run here (no popup, or turned off) opens its
  // settings instead, so it is never a dead row. Each row's thumbtack pins it
  // to the toolbar and leaves the list open.
  let { anchor, onclose }: { anchor: HTMLElement; onclose: () => void } = $props();
  let dialog: HTMLDialogElement;

  // The page this list opened over. It runs extensions there only.
  const profile = tabs.profile()?.id ?? null;
  const tab = tabs.activeId();

  const pending = new SvelteSet<string>();
  const failed = new SvelteSet<string>();
  const sortKey = "ui.extension-pin-sort";
  let alphabetical = $derived(preferences.value(sortKey) === "true");
  const collator = new Intl.Collator(document.documentElement.lang || undefined, {
    numeric: true,
    sensitivity: "base",
  });

  type Row = { extension: WebExtensionView; action: ExtensionActionView | undefined };
  // Pinned first, as they sit in the toolbar, then the rest as installed.
  // The A to Z choice sorts each group by name instead.
  let rows = $derived.by((): Row[] => {
    const acting = new Map(
      extensions.activeActions(profile, tab).map((action) => [action.runtime.install_id, action]),
    );
    const enabled = webext.list().filter((extension) => extension.enabled);
    const pinned = enabled.filter((extension) => extension.pinned);
    const rest = enabled.filter((extension) => !extension.pinned);
    const byName = (a: WebExtensionView, b: WebExtensionView) => collator.compare(a.name, b.name);
    const ordered = alphabetical
      ? [...pinned.toSorted(byName), ...rest.toSorted(byName)]
      : [...inToolbarOrder(pinned, (extension) => extension.install_id), ...rest];
    return ordered.map((extension) => ({ extension, action: acting.get(extension.install_id) }));
  });

  onMount(() => {
    const rect = anchor.getBoundingClientRect();
    dialog.style.top = `${rect.bottom + 4}px`;
    dialog.showModal();
    // Align with the button's end, but never past either window edge.
    const fits = Math.max(4, window.innerWidth - dialog.offsetWidth - 4);
    dialog.style.right = `${Math.min(Math.max(4, window.innerWidth - rect.right), fits)}px`;
    const release = holdChromeModal();
    void tick().then(() =>
      (
        dialog?.querySelector<HTMLButtonElement>(".choice") ?? dialog?.querySelector("button")
      )?.focus(),
    );
    return () => {
      dialog.close();
      release();
      anchor.focus({ preventScroll: true });
    };
  });

  function choose({ extension, action }: Row) {
    const rect = anchor.getBoundingClientRect();
    onclose();
    if (action?.enabled !== true) {
      void openExtensionSettings(extension);
      return;
    }
    // The page may have changed while the list was open.
    if (profile === null || tab === null) return;
    if (tabs.profile()?.id !== profile || tabs.activeId() !== tab) return;
    void extensions.invoke(profile, tab, action, rect);
  }

  function settings(extension: WebExtensionView) {
    onclose();
    void openExtensionSettings(extension);
  }

  async function pin(extension: WebExtensionView, button: HTMLButtonElement) {
    const key = extension.install_id;
    if (pending.has(key)) return;
    const focused = document.activeElement === button;
    pending.add(key);
    failed.delete(key);
    try {
      if (!(await webext.setPinned(extension.id, !extension.pinned))) failed.add(key);
    } catch {
      failed.add(key);
    } finally {
      pending.delete(key);
    }
    // The row may move to the other group. Keep keyboard focus with it.
    await tick();
    if (focused && button.isConnected && document.activeElement !== button) button.focus();
  }

  async function sortByName(next: boolean) {
    await preferences.set(sortKey, String(next));
    if (preferences.value(sortKey) !== String(next))
      notices.show(m.connections_save_failed(), "data");
  }

  function manage() {
    onclose();
    void surface.open("extensions");
  }
</script>

<dialog
  bind:this={dialog}
  aria-label={m.webext_page_title()}
  oncancel={onclose}
  onclick={(event) => {
    if (event.target === dialog) onclose();
  }}
>
  <header>
    <strong>{m.webext_page_title()}</strong>
    {#if rows.length > 1}
      <Switch
        label={m.toolbar_pin_sort_name()}
        checked={alphabetical}
        disabled={preferences.saving() || preferences.unread(sortKey)}
        onchange={(next) => void sortByName(next)}
      />
    {/if}
  </header>
  {#if rows.length > 0}
    <ul class="list">
      {#each rows as row (row.extension.install_id)}
        {@const runs = row.action?.enabled === true}
        {@const name = row.action?.label || row.extension.name}
        <li>
          <button
            type="button"
            class="choice"
            title={runs ? name : m.toolbar_extension_settings_here({ name: row.extension.name })}
            onclick={() => choose(row)}
          >
            <span class="glyph">
              {#if row.action}
                <ExtensionActionIcon rgba={row.action.icon_rgba_base64} />
              {:else if row.extension.icon}
                <img src={row.extension.icon} alt="" draggable="false" />
              {/if}
            </span>
            <span class="text">
              <span class="name">{name}</span>
              {#if !runs}<span class="note">{m.toolbar_extension_not_here()}</span>{/if}
            </span>
          </button>
          {#if row.extension.has_options}
            <button
              type="button"
              class="tool"
              aria-label={m.toolbar_extension_options({ name: row.extension.name })}
              title={m.toolbar_extension_options({ name: row.extension.name })}
              onclick={() => settings(row.extension)}
            >
              <Icon icon={Settings02Icon} size={15} />
            </button>
          {:else}
            <span class="tool" aria-hidden="true"></span>
          {/if}
          <button
            type="button"
            class="tool pin"
            aria-label={m.toolbar_extension_pin({ name: row.extension.name })}
            aria-pressed={row.extension.pinned}
            aria-disabled={pending.has(row.extension.install_id)}
            title={row.extension.pinned ? m.toolbar_unpin_extension() : m.toolbar_pin_extensions()}
            onclick={(event) => void pin(row.extension, event.currentTarget)}
          >
            <Icon icon={PinIcon} size={15} strokeWidth={row.extension.pinned ? 2.4 : 1.5} />
          </button>
        </li>
        {#if failed.has(row.extension.install_id)}
          <li class="failed"><span role="alert">{m.panel_action_failed()}</span></li>
        {/if}
      {/each}
    </ul>
  {/if}
  <footer>
    <button type="button" onclick={manage}>{m.webext_manage()}</button>
  </footer>
</dialog>

<style>
  dialog {
    position: fixed;
    left: auto;
    margin: 0;
    padding: 0;
    width: min(340px, calc(100vw - 8px));
    max-height: min(520px, 70vh);
    overflow-y: auto;
    background: var(--color-raised);
    color: var(--color-text);
    border: 1px solid var(--color-border-strong);
    border-radius: var(--radius-card);
    box-shadow: var(--shadow-overlay);
    font-size: var(--text-label);
  }

  dialog::backdrop {
    background: transparent;
  }

  header {
    position: sticky;
    top: 0;
    z-index: 1;
    display: flex;
    gap: 8px;
    align-items: center;
    justify-content: space-between;
    padding: 8px 10px 6px 14px;
    background: var(--color-raised);
  }

  .list {
    margin: 0;
    padding: 0 4px;
    list-style: none;
  }

  li {
    display: flex;
    gap: 2px;
    align-items: center;
  }

  button {
    display: flex;
    gap: 10px;
    align-items: center;
    min-height: 32px;
    padding: 6px 10px;
    border: 0;
    border-radius: var(--radius-inset);
    background: none;
    color: inherit;
    text-align: start;
  }

  .choice {
    flex: 1;
    min-width: 0;
  }

  .tool {
    flex: none;
    justify-content: center;
    width: 32px;
    padding: 0;
    color: var(--color-muted);
  }

  .pin[aria-pressed="true"] {
    color: var(--color-accent);
  }

  /* Pinned reads as a solid pin, not only another colour. */
  .pin[aria-pressed="true"] :global(svg) {
    fill: currentcolor;
  }

  .pin[aria-disabled="true"] {
    opacity: 0.5;
  }

  button:hover,
  button:focus-visible {
    background: var(--row-hover);
  }

  button:focus-visible {
    outline: 2px solid var(--color-ring);
    outline-offset: -2px;
  }

  .glyph {
    display: grid;
    flex: none;
    place-items: center;
    width: 16px;
    height: 16px;
  }

  .glyph img,
  .glyph :global(canvas) {
    width: 16px;
    height: 16px;
  }

  .text {
    display: grid;
    min-width: 0;
  }

  .name,
  .note {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .note {
    color: var(--color-muted);
    font-size: var(--text-caption);
  }

  .failed {
    padding: 0 10px 4px;
    color: var(--color-danger);
    font-size: var(--text-caption);
  }

  footer {
    display: grid;
    margin-top: 4px;
    padding: 4px;
    border-top: 1px solid var(--color-border);
  }
</style>
