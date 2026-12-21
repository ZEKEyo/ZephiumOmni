<script lang="ts">
  import { on } from "svelte/events";
  import { extensions } from "$domain/extensions";
  import { preferences } from "$domain/preferences";
  import * as notices from "$session/notice.svelte";
  import { createPointerDrag } from "$shared/lib/pointer-drag.svelte";
  import { tabs } from "$domain/tabs";
  import { webext } from "$domain/webext";
  import * as m from "$shared/i18n/messages";
  import { openExtensionSettings } from "../lib/extension-settings";
  import { inToolbarOrder, TOOLBAR_ORDER_KEY } from "../lib/toolbar-order";
  import ExtensionActionIcon from "./ExtensionActionIcon.svelte";
  import { holdWhilePopupOpen } from "$session/popup-hold";
  import { openButtonMenu } from "../lib/button-menu";
  import { pinnedButtonAnchor } from "../lib/button-anchor";

  /** Zephium Omni: in the toolbar the buttons are always in view, as in
   *  Chrome and Firefox, instead of waiting for the pointer in the column. */
  let { toolbar = false }: { toolbar?: boolean } = $props();

  let profileId = $derived(tabs.profile()?.id ?? null);
  let tabId = $derived(tabs.activeId());
  let pinned = $derived(
    extensions
      .activeActions(profileId, tabId)
      .filter((action) => webext.byInstall(action.runtime.install_id)?.pinned),
  );
  const orderKey = TOOLBAR_ORDER_KEY;
  let strip = $state<HTMLDivElement>();
  let buttons = $derived.by(() => {
    if (!toolbar)
      return pinned.map((action) => ({
        id: action.runtime.install_id,
        action,
        installed: webext.byInstall(action.runtime.install_id),
      }));
    // Order installations, not per-tab actions. Inactive icons keep their slot.
    const actions = new Map(pinned.map((action) => [action.runtime.install_id, action]));
    return inToolbarOrder(
      webext
        .list()
        .filter((entry) => entry.enabled && entry.pinned)
        .map((installed) => ({
          id: installed.install_id,
          action: actions.get(installed.install_id),
          installed,
        })),
      (button) => button.id,
    );
  });
  let scrollable = $derived(toolbar || pinned.length > 3);

  async function move(id: string, to: number) {
    const ids = buttons.map((button) => button.id);
    const from = ids.indexOf(id);
    if (!toolbar || from < 0 || to === from || to < 0 || to >= ids.length) return;
    if (preferences.saving() || preferences.unread(orderKey)) {
      notices.show(m.connections_save_failed(), "data");
      return;
    }
    ids.splice(from, 1);
    ids.splice(to, 0, id);
    // Installation IDs are globally unique. Preserve other profiles and hidden pins.
    const previous = preferences
      .value(orderKey)
      .split(",")
      .filter((key) => key && !ids.includes(key));
    const next = [...ids, ...previous].slice(0, 1024).join(",");
    await preferences.set(orderKey, next);
    if (preferences.value(orderKey) !== next) notices.show(m.connections_save_failed(), "data");
  }

  function landing(x: number, y: number) {
    if (!strip) return -1;
    const bounds = strip.getBoundingClientRect();
    if (x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom) return -1;
    return [...strip.children].findIndex((button) => {
      const rect = button.getBoundingClientRect();
      return x >= rect.left - 1 && x <= rect.right + 1;
    });
  }

  const drag = createPointerDrag<string>({
    ondrop: (id, _target, at) => void move(id, landing(at.x, at.y)),
  });
  let destination = $state(-1);
  $effect(() => {
    const row = strip;
    if (!row || !drag.item) {
      destination = -1;
      return;
    }
    const { x, y } = drag.at;
    let frame = 0;
    function update(row: HTMLDivElement) {
      const rect = row.getBoundingClientRect();
      const delta = x < rect.left + 12 ? -5 : x > rect.right - 12 ? 5 : 0;
      const before = row.scrollLeft;
      if (delta && x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom)
        row.scrollLeft += delta;
      destination = landing(x, y);
      if (row.scrollLeft !== before) frame = requestAnimationFrame(() => update(row));
    }
    update(row);
    return () => cancelAnimationFrame(frame);
  });

  function begin(event: PointerEvent, id: string) {
    if (!toolbar || event.button !== 0 || !event.isPrimary) return;
    const target = event.currentTarget;
    if (!(target instanceof HTMLElement)) return;
    target.setPointerCapture(event.pointerId);
    drag.begin(event, id);
  }

  function keydown(event: KeyboardEvent, id: string, index: number) {
    if (!toolbar || !event.altKey || !strip || !["ArrowLeft", "ArrowRight"].includes(event.key))
      return;
    event.preventDefault();
    event.stopPropagation();
    const rtl = getComputedStyle(strip).direction === "rtl";
    const delta = (event.key === "ArrowRight") !== rtl ? 1 : -1;
    const target = event.currentTarget;
    void move(id, index + delta).then(() => {
      if (target instanceof HTMLElement && target === document.activeElement)
        target.scrollIntoView({ block: "nearest", inline: "nearest" });
    });
  }

  function scrollWithWheel(row: HTMLDivElement) {
    return on(
      row,
      "wheel",
      (event) => {
        const mode = event.deltaMode;
        if (
          event.ctrlKey ||
          event.shiftKey ||
          event.deltaX !== 0 ||
          event.deltaY === 0 ||
          row.scrollWidth <= row.clientWidth
        )
          return;

        const unit =
          mode === WheelEvent.DOM_DELTA_LINE
            ? 16
            : mode === WheelEvent.DOM_DELTA_PAGE
              ? row.clientWidth
              : 1;
        const direction = getComputedStyle(row).direction === "rtl" ? -1 : 1;
        const start = row.scrollLeft;
        row.scrollBy({ left: event.deltaY * unit * direction, behavior: "instant" });
        if (row.scrollLeft !== start) event.preventDefault();
      },
      { passive: false },
    );
  }

  function invoke(event: MouseEvent, action: (typeof pinned)[number]) {
    const target = event.currentTarget;
    if (profileId === null || tabId === null || !(target instanceof HTMLElement)) return;
    const anchor = pinnedButtonAnchor(target);
    if (anchor === null) return;
    // The column holds out while a popup hangs from it; the toolbar
    // never brings the column out.
    if (action.presents_popup && !toolbar) holdWhilePopupOpen();
    void extensions.invoke(profileId, tabId, action, anchor);
  }

  function openMenu(event: MouseEvent, action: (typeof pinned)[number]) {
    event.preventDefault();
    const target = event.currentTarget;
    if (profileId === null || !(target instanceof HTMLElement)) return;
    const anchor = pinnedButtonAnchor(target);
    if (anchor !== null) openButtonMenu(profileId, action, anchor);
  }
</script>

<!--
  Pinned extensions keep their buttons at the head of the tab list, beside
  the plus. The address tray lists every action.
-->
{#if buttons.length > 0}
  <div
    bind:this={strip}
    class="pins"
    data-pins-overflow={scrollable ? "" : undefined}
    data-toolbar={toolbar || undefined}
    role="group"
    aria-label={m.webext_page_title()}
    {@attach scrollable ? scrollWithWheel : undefined}
  >
    {#each buttons as { id, action, installed }, index (id)}
      {@const runs = action?.enabled === true}
      {@const busy = extensions.isInvoking(id)}
      {@const inactive = !runs || busy}
      <!-- In the toolbar, one that cannot run on this page opens its settings. -->
      {@const name =
        runs || !toolbar || !installed
          ? action?.label || installed?.name || m.webext_action()
          : m.toolbar_extension_settings_here({ name: installed.name })}
      <button
        type="button"
        class="pin"
        class:carrying={drag.item === id}
        class:landing={destination === index && drag.item !== id}
        title={name}
        aria-label={name}
        aria-haspopup={runs && action?.presents_popup ? "dialog" : undefined}
        disabled={!toolbar && inactive}
        aria-disabled={(toolbar ? busy : inactive) || undefined}
        aria-keyshortcuts={toolbar ? "Alt+ArrowLeft Alt+ArrowRight" : undefined}
        data-pinned-extension={id}
        onpointerdown={(event) => begin(event, id)}
        onpointermove={drag.move}
        onpointerup={drag.end}
        onpointercancel={drag.cancel}
        onlostpointercapture={drag.cancel}
        onkeydown={(event) => keydown(event, id, index)}
        onclick={(event) => {
          if (drag.absorbClick()) return;
          if (action && !inactive) invoke(event, action);
          else if (toolbar && !runs && installed) void openExtensionSettings(installed);
        }}
        oncontextmenu={(event) => action && openMenu(event, action)}
      >
        <span class="glyph">
          {#if action}
            <ExtensionActionIcon rgba={action.icon_rgba_base64} />
            {#if action.badge.length > 0}
              <span aria-hidden="true" class="badge" data-unread={action.unread_badge}
                >{action.badge}</span
              >
            {/if}
          {:else if installed?.icon}
            <img src={installed.icon} alt="" draggable="false" />
          {/if}
        </span>
      </button>
    {/each}
  </div>
{/if}

<style>
  /* Beside the plus that opens a tab, in the row's own shape, and shown as
     the address tray's glyph is: with the pointer in the column after a
     beat, at once over the row or with one of them in hand. */
  .pins {
    display: flex;
    flex: none;
    align-items: center;
    gap: 2px;
    opacity: 0;
    transition: opacity var(--motion-slow) var(--ease-smooth);
  }

  .pins[data-pins-overflow] {
    flex: 0 1 auto;
    min-inline-size: 0;
    max-inline-size: 100%;
    overflow-x: auto;
    scrollbar-width: none;
  }

  :global(.new-tab-slot > .new-tab:has(+ .pins[data-pins-overflow])) {
    flex: 1 0 auto;
    width: max-content;
  }

  .pins::-webkit-scrollbar {
    display: none;
  }

  .pins:focus-within,
  .pins[data-toolbar] {
    opacity: 1;
  }

  :global(.browser-sidebar[data-pointer-in="true"]) .pins {
    opacity: 1;
    transition-delay: 120ms;
  }

  :global(.browser-sidebar[data-peek]) .pins,
  :global(.browser-sidebar[data-pointer-in="true"] .space-bar:hover) .pins,
  :global(.browser-sidebar[data-pointer-in="true"] .new-tab-slot:hover) .pins {
    opacity: 1;
    transition-delay: 0ms;
  }

  .pin {
    display: grid;
    flex: none;
    place-items: center;
    inline-size: 30px;
    block-size: 30px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: none;
    cursor: default;
    outline: none;
    transition: background-color var(--motion-instant) var(--ease-smooth);
  }

  :where(.pins[data-toolbar]) .pin {
    touch-action: none;
    user-select: none;
  }

  .pin:hover,
  .pin:focus-visible {
    background: var(--row-hover);
  }

  .pin:focus-visible {
    outline: 2px solid var(--color-ring);
    outline-offset: -2px;
  }

  .pin:active {
    background: var(--row-pressed);
  }

  .pins[data-toolbar] {
    max-inline-size: 32vw;
  }

  .pin.landing {
    background: var(--row-pressed);
    box-shadow: inset 0 0 0 2px var(--color-ring);
  }

  .pin.carrying {
    cursor: grabbing;
  }

  .pin.carrying,
  .pin[aria-disabled="true"],
  .pin:disabled {
    opacity: 0.45;
  }

  .glyph {
    position: relative;
    display: grid;
    place-items: center;
    width: 16px;
    height: 16px;
  }

  .glyph img,
  .glyph :global(canvas) {
    width: 16px;
    height: 16px;
  }

  .badge {
    position: absolute;
    top: -5px;
    right: -8px;
    max-width: 26px;
    overflow: hidden;
    padding-inline: 3px;
    border-radius: var(--radius-capsule);
    background: var(--color-accent);
    font-size: 9px;
    font-weight: 600;
    line-height: 13px;
    color: var(--color-on-accent);
    white-space: nowrap;
    text-overflow: ellipsis;
    pointer-events: none;
  }

  .badge[data-unread="true"] {
    background: var(--color-warning);
  }
</style>
