<script lang="ts">
  import { onMount, tick } from "svelte";
  import { Settings02Icon } from "@hugeicons/core-free-icons";
  import { extensions } from "$domain/extensions";
  import { holdChromeModal, surface } from "$domain/surface";
  import { tabs } from "$domain/tabs";
  import { webext } from "$domain/webext";
  import * as m from "$shared/i18n/messages";
  import type { ExtensionActionView, WebExtensionView } from "$shared/ipc/bindings";
  import Icon from "$shared/ui/Icon";
  import ExtensionActionIcon from "./ExtensionActionIcon.svelte";
  import { openExtensionSettings } from "../lib/extension-settings";

  // Zephium Omni: the puzzle piece's list, drawn by the frame and held above
  // the page as browser dialogs are. Choosing an extension runs it on this
  // page. One that cannot run here (the new tab page, the browser's own
  // pages) opens its settings instead, so it is never a dead row.
  let { anchor, onpin, onclose }: { anchor: HTMLElement; onpin: () => void; onclose: () => void } =
    $props();
  let dialog: HTMLDialogElement;

  // The page this list opened over. It runs extensions there only.
  const profile = tabs.profile()?.id ?? null;
  const tab = tabs.activeId();

  type Row = { extension: WebExtensionView; action: ExtensionActionView | undefined };
  let rows = $derived.by((): Row[] => {
    const acting = new Map(
      extensions.activeActions(profile, tab).map((action) => [action.runtime.install_id, action]),
    );
    const enabled = webext.list().filter((extension) => extension.enabled);
    // Ones that can run on this page first, then the rest.
    return [
      ...enabled.filter((extension) => acting.has(extension.install_id)),
      ...enabled.filter((extension) => !acting.has(extension.install_id)),
    ].map((extension) => ({ extension, action: acting.get(extension.install_id) }));
  });

  onMount(() => {
    const rect = anchor.getBoundingClientRect();
    dialog.style.top = `${rect.bottom + 4}px`;
    dialog.showModal();
    // Align with the button's end, but never past either window edge.
    const fits = Math.max(4, window.innerWidth - dialog.offsetWidth - 4);
    dialog.style.right = `${Math.min(Math.max(4, window.innerWidth - rect.right), fits)}px`;
    const release = holdChromeModal();
    void tick().then(() => dialog?.querySelector<HTMLButtonElement>("button")?.focus());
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
  <header>{m.webext_page_title()}</header>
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
          {#if runs && row.extension.has_options}
            <button
              type="button"
              class="options"
              aria-label={m.toolbar_extension_options({ name: row.extension.name })}
              title={m.toolbar_extension_options({ name: row.extension.name })}
              onclick={() => settings(row.extension)}
            >
              <Icon icon={Settings02Icon} size={15} />
            </button>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
  <footer>
    {#if rows.length > 0}
      <button type="button" onclick={onpin}>{m.toolbar_pin_extensions()}</button>
    {/if}
    <button type="button" onclick={manage}>{m.webext_manage()}</button>
  </footer>
</dialog>

<style>
  dialog {
    position: fixed;
    left: auto;
    margin: 0;
    padding: 0;
    width: min(320px, calc(100vw - 8px));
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
    padding: 10px 14px 6px;
    font-weight: 600;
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

  .options {
    flex: none;
    justify-content: center;
    width: 32px;
    padding: 0;
    color: var(--color-muted);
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

  footer {
    display: grid;
    margin-top: 4px;
    padding: 4px;
    border-top: 1px solid var(--color-border);
  }
</style>
