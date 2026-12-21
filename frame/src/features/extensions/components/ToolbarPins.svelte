<script lang="ts">
  import { onMount, tick } from "svelte";
  import { SvelteSet } from "svelte/reactivity";
  import { preferences } from "$domain/preferences";
  import { holdChromeModal } from "$domain/surface";
  import { webext } from "$domain/webext";
  import * as notices from "$session/notice.svelte";
  import * as m from "$shared/i18n/messages";
  import type { WebExtensionView } from "$shared/ipc/bindings";
  import Button from "$shared/ui/Button";
  import Switch from "$shared/ui/Switch";
  import { inToolbarOrder } from "../lib/toolbar-order";

  let { anchor, onclose }: { anchor: HTMLElement; onclose: () => void } = $props();
  let dialog: HTMLDialogElement;
  const pending = new SvelteSet<string>();
  const failed = new SvelteSet<string>();
  const sortKey = "ui.extension-pin-sort";
  let alphabetical = $derived(preferences.value(sortKey) === "true");
  const collator = new Intl.Collator(document.documentElement.lang || undefined, {
    numeric: true,
    sensitivity: "base",
  });
  // Pinned first, as they sit in the toolbar, then the rest as installed.
  // The A to Z choice sorts each group by name instead.
  let choices = $derived.by(() => {
    const enabled = webext.list().filter((item) => item.enabled);
    const pinned = enabled.filter((item) => item.pinned);
    const rest = enabled.filter((item) => !item.pinned);
    if (alphabetical) {
      const byName = (a: WebExtensionView, b: WebExtensionView) => collator.compare(a.name, b.name);
      return [...pinned.toSorted(byName), ...rest.toSorted(byName)];
    }
    return [...inToolbarOrder(pinned, (item) => item.install_id), ...rest];
  });

  async function sortByName(next: boolean) {
    await preferences.set(sortKey, String(next));
    if (preferences.value(sortKey) !== String(next))
      notices.show(m.connections_save_failed(), "data");
  }

  onMount(() => {
    const rect = anchor.getBoundingClientRect();
    dialog.style.top = `${rect.bottom + 4}px`;
    dialog.showModal();
    // Align with the button's end, but never past either window edge.
    const fits = Math.max(4, window.innerWidth - dialog.offsetWidth - 4);
    dialog.style.right = `${Math.min(Math.max(4, window.innerWidth - rect.right), fits)}px`;
    const release = holdChromeModal();
    return () => {
      dialog.close();
      release();
      onclose();
      anchor.focus({ preventScroll: true });
    };
  });

  async function toggle(extension: WebExtensionView, row: HTMLElement) {
    const key = extension.install_id;
    if (pending.has(key)) return;
    const focused = document.activeElement === row;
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
    if (focused && row.isConnected && document.activeElement !== row) row.focus();
  }
</script>

<dialog
  bind:this={dialog}
  aria-label={m.toolbar_pin_extensions()}
  oncancel={onclose}
  onclick={(event) => {
    if (event.target === dialog) onclose();
  }}
>
  <header>
    <strong>{m.toolbar_pin_extensions()}</strong>
    <Button size="compact" variant="secondary" onclick={onclose}>{m.webext_done()}</Button>
  </header>
  <div class="sort">
    <Switch
      label={m.toolbar_pin_sort_name()}
      checked={alphabetical}
      disabled={preferences.saving() || preferences.unread(sortKey)}
      onchange={(next) => void sortByName(next)}
    />
  </div>
  <div class="choices">
    {#each choices as extension (extension.install_id)}
      <button
        type="button"
        role="checkbox"
        aria-checked={extension.pinned}
        aria-disabled={pending.has(extension.install_id)}
        onclick={(event) => void toggle(extension, event.currentTarget)}
      >
        {#if extension.icon}<img src={extension.icon} alt="" width="16" height="16" />{/if}
        <span>{extension.name}</span>
        <span aria-hidden="true">{extension.pinned ? "✓" : ""}</span>
      </button>
      {#if failed.has(extension.install_id)}
        <p role="alert">{m.panel_action_failed()}</p>
      {/if}
    {/each}
  </div>
</dialog>

<style>
  dialog {
    position: fixed;
    left: auto;
    margin: 0;
    padding: 0;
    width: min(320px, calc(100vw - 48px));
    background: var(--color-raised);
    color: var(--color-text);
    border: 1px solid var(--color-border-strong);
    border-radius: var(--radius-card);
    box-shadow: var(--shadow-overlay);
    font-size: var(--text-label);
  }

  header,
  button {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 8px 12px;
  }

  header,
  .sort {
    border-bottom: 1px solid var(--color-border);
  }

  .sort {
    padding: 6px 12px;
  }

  .choices {
    max-height: min(440px, 60vh);
    overflow-y: auto;
    padding: 4px;
  }

  button {
    width: 100%;
    background: none;
    color: inherit;
    border: 0;
    border-radius: var(--radius-inset);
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

  span:first-of-type {
    flex: 1;
    overflow-wrap: anywhere;
  }

  p {
    color: var(--color-danger);
    padding-inline: 12px;
  }
</style>
