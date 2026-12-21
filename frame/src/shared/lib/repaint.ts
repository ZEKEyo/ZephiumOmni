/**
 * Zephium Omni: keeps a canvas painted. A 2D canvas drawn while the window
 * was hidden, or whose context the engine lost and gave back, can come back
 * blank, and nothing else draws it again: site icons in the tab row and the
 * bookmarks bar stayed empty while the same icons drawn later showed. Each
 * canvas draws again when its context returns, when the window comes back
 * into view or into focus, and on the frame after it first draws. One set of
 * listeners serves every canvas.
 */

type Paint = () => void;

const painters = new Set<Paint>();
let listening = false;

function paintAll() {
  for (const paint of painters) paint();
}

function shown() {
  if (document.visibilityState === "visible") paintAll();
}

function listen() {
  if (listening) return;
  listening = true;
  document.addEventListener("visibilitychange", shown);
  window.addEventListener("focus", paintAll);
  window.addEventListener("pageshow", paintAll);
}

function unlisten() {
  if (!listening || painters.size) return;
  listening = false;
  document.removeEventListener("visibilitychange", shown);
  window.removeEventListener("focus", paintAll);
  window.removeEventListener("pageshow", paintAll);
}

/** Calls `paint` now, and again whenever `canvas` may have come back blank.
 *  Returns what stops it. */
export function keepPainted(canvas: HTMLCanvasElement, paint: Paint): () => void {
  painters.add(paint);
  listen();
  canvas.addEventListener("contextrestored", paint);
  paint();
  const frame = requestAnimationFrame(paint);
  return () => {
    cancelAnimationFrame(frame);
    canvas.removeEventListener("contextrestored", paint);
    painters.delete(paint);
    unlisten();
  };
}
