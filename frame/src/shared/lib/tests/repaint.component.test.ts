import { afterEach, expect, test, vi } from "vitest";
import { keepPainted } from "../repaint";

let visibility: DocumentVisibilityState = "visible";
Object.defineProperty(document, "visibilityState", {
  configurable: true,
  get: () => visibility,
});
afterEach(() => {
  visibility = "visible";
});

const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));

// Zephium Omni: a canvas drawn while the window was hidden, or whose context
// the engine dropped, came back blank; it is drawn again each time it may be.
test("a kept canvas draws again when its context returns or the window comes back, until stopped", async () => {
  const canvas = document.createElement("canvas");
  const paint = vi.fn();
  const stop = keepPainted(canvas, paint);
  expect(paint).toHaveBeenCalledTimes(1);
  await frame();
  expect(paint).toHaveBeenCalledTimes(2);

  canvas.dispatchEvent(new Event("contextrestored"));
  expect(paint).toHaveBeenCalledTimes(3);
  visibility = "hidden";
  document.dispatchEvent(new Event("visibilitychange"));
  expect(paint).toHaveBeenCalledTimes(3);
  visibility = "visible";
  document.dispatchEvent(new Event("visibilitychange"));
  expect(paint).toHaveBeenCalledTimes(4);
  window.dispatchEvent(new Event("focus"));
  expect(paint).toHaveBeenCalledTimes(5);

  stop();
  canvas.dispatchEvent(new Event("contextrestored"));
  document.dispatchEvent(new Event("visibilitychange"));
  window.dispatchEvent(new Event("focus"));
  expect(paint).toHaveBeenCalledTimes(5);
});

test("a canvas stopped before its frame does not draw again", async () => {
  const paint = vi.fn();
  keepPainted(document.createElement("canvas"), paint)();
  await frame();
  expect(paint).toHaveBeenCalledOnce();
});
