<script lang="ts">
  import type { Snippet } from "svelte";
  import { onDestroy } from "svelte";
  import { holdChromeModal } from "$domain/surface";
  import {
    COMPACT_WIDTH,
    columnAvoided,
    effectiveWidth,
    expandBriefly,
    hasPanel,
  } from "$session/sidebar-mode.svelte";

  let {
    labelledby,
    describedby,
    children,
  }: { labelledby: string; describedby: string; children: Snippet } = $props();

  const INSET = 8;
  const CENTERED_WIDTH = 380;

  // The page is a native view drawn over the window, so a prompt in the
  // middle of it would sit underneath. It belongs to the sidebar instead: at
  // rail width the full column opens for it and folds away after, and beside
  // an open tool it covers the tool's panel.
  //
  // Zephium Omni: with the column out of the way (tabs above the page, or
  // the sidebar switched off) the column is no place to ask. The rest of the
  // window waits on the answer, so a prompt hidden behind the page left the
  // browser stuck. Native takes the pages off the screen while the browser's
  // own dialog is open, and the prompt stands in the middle of the window.
  const centered = columnAvoided();
  const beside = !centered && hasPanel();
  const restore = centered ? holdChromeModal() : beside ? () => {} : expandBriefly();
  onDestroy(restore);

  const left = beside ? COMPACT_WIDTH + INSET : INSET;
</script>

<div
  role="alertdialog"
  aria-modal="true"
  aria-labelledby={labelledby}
  aria-describedby={describedby}
  class="sheet prompt-sheet"
  data-centered={centered || undefined}
  style:left={centered ? undefined : `${left}px`}
  style:width={centered
    ? `min(${CENTERED_WIDTH}px, calc(100vw - ${INSET * 4}px))`
    : `${Math.max(effectiveWidth() - left - INSET, 220)}px`}
>
  {@render children()}
</div>

<style>
  /* As under the column's own menus, what the prompt lies over steps back
     and holds still; a veil would stop at the column's edge, short of the
     page and the window's frame. */
  :global(body:has(.prompt-sheet) .sidebar-browser-column > *) {
    opacity: 0.18;
    pointer-events: none;
    transition: opacity var(--motion-base) var(--ease-out);
  }

  .sheet {
    position: fixed;
    top: 50%;
    translate: 0 -50%;
    z-index: 51;
    box-sizing: border-box;
    max-height: calc(100vh - 56px);
    overflow-y: auto;
    padding: 16px;
    border: 1px solid var(--color-border-strong);
    border-radius: var(--radius-panel);
    background: var(--color-raised);
    box-shadow: var(--shadow-overlay);
    text-align: start;
    animation: sheet-in var(--motion-slow) var(--ease-out) both;
  }

  .sheet[data-centered] {
    left: 50%;
    translate: -50% -50%;
  }

  @keyframes sheet-in {
    from {
      opacity: 0;
      scale: 0.97;
    }
  }
</style>
