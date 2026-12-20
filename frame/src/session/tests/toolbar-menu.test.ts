import { afterEach, describe, expect, it, vi } from "vitest";

const native = vi.hoisted(() => ({
  popup: vi.fn(async (..._args: unknown[]) => true),
}));

vi.mock("$shared/ipc/bindings", async () => {
  const { mockBindings } = await import("$shared/testing/bindings");
  return mockBindings({ toolbarMenuPopup: native.popup });
});

const { chooseToolbarRow, holdMenu, menuIcon, openToolbarMenu, toggleMenu } =
  await import("../toolbar-menu");

/** A native menu that stays open until the test closes it. */
function menu() {
  let close = () => {};
  const closed = new Promise<boolean>((resolve) => (close = () => resolve(true)));
  return { closed, close, show: vi.fn(() => closed) };
}

describe("toolbar menus", () => {
  afterEach(() => {
    vi.useRealTimers();
    native.popup.mockClear();
  });

  it("closes the menu instead of opening it again on a second press of its button", async () => {
    vi.useFakeTimers();
    const first = menu();
    toggleMenu("extensions", first.show);
    expect(first.show).toHaveBeenCalledTimes(1);

    // Windows passes the press that dismisses the menu on to the button.
    first.close();
    await first.closed;
    const second = menu();
    toggleMenu("extensions", second.show);
    expect(second.show).not.toHaveBeenCalled();

    // The next press opens it again.
    toggleMenu("extensions", second.show);
    expect(second.show).toHaveBeenCalledTimes(1);
  });

  it("treats a press that arrives before the menu answers as the closing one", () => {
    const first = menu();
    toggleMenu("browser", first.show);
    const second = menu();
    toggleMenu("browser", second.show);
    expect(second.show).not.toHaveBeenCalled();
  });

  it("opens a menu for a press long after the last one closed", async () => {
    vi.useFakeTimers();
    const first = menu();
    toggleMenu("bookmark-star", first.show);
    first.close();
    await first.closed;
    vi.advanceTimersByTime(1000);
    const second = menu();
    toggleMenu("bookmark-star", second.show);
    expect(second.show).toHaveBeenCalledTimes(1);
  });

  it("opens another button's menu at once", async () => {
    const first = menu();
    toggleMenu("extensions", first.show);
    first.close();
    await first.closed;
    const other = menu();
    toggleMenu("browser", other.show);
    expect(other.show).toHaveBeenCalledTimes(1);
  });

  it("keeps a folder opened from a menu row under the button that began it", async () => {
    const first = menu();
    toggleMenu("bookmarks-other", first.show);
    first.close();
    await first.closed;
    const folder = menu();
    holdMenu("bookmarks-other", folder.closed);
    const press = menu();
    toggleMenu("bookmarks-other", press.show);
    expect(press.show).not.toHaveBeenCalled();
  });

  it("relays only the latest menu's rows", async () => {
    const chosen = vi.fn();
    await openToolbarMenu({ left: 0, bottom: 10 } as DOMRect, [{ label: "Row", choose: chosen }]);
    expect(native.popup).toHaveBeenCalledTimes(1);
    expect(chooseToolbarRow("toolbar.menu=0.0")).toBe(false);
    const [entries] = native.popup.mock.calls[0] as [Array<{ id: string }>];
    expect(chooseToolbarRow(`toolbar.menu=${entries[0]!.id}`)).toBe(true);
    expect(chosen).toHaveBeenCalledTimes(1);
    expect(chooseToolbarRow(`toolbar.menu=${entries[0]!.id}`)).toBe(false);
  });

  it("gives a row an icon only from a 32 by 32 raster", () => {
    expect(menuIcon(null)).toBeNull();
    const raster = (side: number) =>
      ({ width: side, height: side, data: new Uint8ClampedArray(side * side * 4) }) as ImageData;
    expect(menuIcon(raster(16))).toBeNull();
    const icon = menuIcon(raster(32));
    expect(icon).not.toBeNull();
    expect(atob(icon!)).toHaveLength(32 * 32 * 4);
  });
});
