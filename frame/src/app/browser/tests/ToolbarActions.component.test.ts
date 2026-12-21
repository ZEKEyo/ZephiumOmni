import { expect, onTestFinished, test, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import "$styles/global.css";
import type { ToolbarMenuEntry, WebExtensionView } from "$shared/ipc/bindings";
import { preferences } from "$domain/preferences";
import { webext } from "$domain/webext";
import { chooseToolbarRow } from "$session/toolbar-menu";
import ToolbarActions from "../ToolbarActions.svelte";

const native = vi.hoisted(() => ({
  menu: vi.fn(async (_rows: ToolbarMenuEntry[]) => true),
  pin: vi.fn(),
  modal: vi.fn(async (_open: boolean) => {}),
  settings: new Map([["ui.extension-order", "install-9,install-b,install-a"]]),
}));

vi.mock("$shared/ipc/bindings", async () => {
  const { mockBindings } = await import("$shared/testing/bindings");
  return mockBindings({
    webExtensionList: async () => ({
      status: "ok",
      data: [
        extension("a", false),
        extension("b", false),
        ...Array.from({ length: 62 }, (_, index) => extension(String(index), false)),
      ],
    }),
    webExtensionSetPinned: native.pin,
    toolbarMenuPopup: native.menu,
    chromeModal: native.modal,
    settingGet: async (key: string) => native.settings.get(key) ?? null,
    settingSet: async (key: string, value: string) => {
      native.settings.set(key, value);
      return { accepted: true, operation_id: null };
    },
    searchShortcutDefaults: async () => [],
  });
});

function extension(id: string, pinned: boolean): WebExtensionView {
  return {
    profile_id: "profile",
    install_id: `install-${id}`,
    id: `extension-${id}`,
    name: `Extension ${id}`,
    version: "1.0",
    description: "",
    enabled: true,
    icon: null,
    state: "running",
    error: null,
    warnings: [],
    limitations: [],
    access: "all",
    sites: [],
    site_scoped: false,
    has_options: false,
    held_update: null,
    sideloaded: false,
    pinned,
  };
}

test("the puzzle menu keeps the same list open across pin, unpin and refusal", async () => {
  await webext.refresh();
  await preferences.init();
  onTestFinished(() => preferences.dispose());
  native.pin.mockResolvedValue({ status: "ok", data: null });
  const screen = await render(ToolbarActions);
  const puzzle = screen.getByRole("button", { name: "Extensions", exact: true });
  await puzzle.click();
  expect(native.menu.mock.calls[0]![0]).toHaveLength(64);
  const row = native.menu.mock.calls[0]![0].find((item) => item.label === "Pin to toolbar")!;
  expect(chooseToolbarRow("toolbar.menu=" + row.id)).toBe(true);
  const list = screen.getByRole("dialog", { name: "Pin to toolbar" });
  await expect.element(list).toBeVisible();
  const original = list.element();
  // The puzzle sits near the left here; the list must not open past that edge.
  expect(original.getBoundingClientRect().left).toBeGreaterThanOrEqual(0);
  expect(original.querySelectorAll('[role="checkbox"]')).toHaveLength(64);
  const order = () =>
    [...original.querySelectorAll('[role="checkbox"]')].map(
      (row) => row.querySelector("span")!.textContent,
    );
  const numbered = Array.from({ length: 62 }, (_, index) => `Extension ${index}`);
  const without9 = numbered.filter((name) => name !== "Extension 9");
  // Unpinned rows keep their installed order.
  expect(order()).toEqual(["Extension a", "Extension b", ...numbered]);
  const first = list.getByRole("checkbox", { name: "Extension a" });
  const second = list.getByRole("checkbox", { name: "Extension b" });
  native.pin.mockResolvedValueOnce({ status: "error", error: "Refused" });
  await first.click();
  await expect.element(list.getByRole("alert")).toBeVisible();
  await expect.element(first).not.toBeChecked();
  expect(order()).toEqual(["Extension a", "Extension b", ...numbered]);
  await second.click();
  await expect.element(second).toBeChecked();
  await expect.poll(order).toEqual(["Extension b", "Extension a", ...numbered]);
  await first.click();
  await expect.element(first).toBeChecked();
  // Pinned rows follow the saved toolbar order (9, b, a), not install order.
  await expect.poll(order).toEqual(["Extension b", "Extension a", ...numbered]);
  expect(list.element()).toBe(original);
  expect(native.menu).toHaveBeenCalledOnce();
  // A keyboard toggle moves the row to the pinned group and keeps focus on it.
  const ninth = list.getByRole("checkbox", { name: "Extension 9", exact: true });
  ninth.element().focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(ninth).toBeChecked();
  await expect.poll(order).toEqual(["Extension 9", "Extension b", "Extension a", ...without9]);
  await expect.element(ninth).toHaveFocus();
  // The A to Z choice sorts each group by name, numbers numerically, and is saved.
  await list.getByRole("switch", { name: "Sort A to Z" }).click();
  await expect.poll(order).toEqual(["Extension 9", "Extension a", "Extension b", ...without9]);
  expect(native.settings.get("ui.extension-pin-sort")).toBe("true");
  await first.click();
  await expect.element(first).not.toBeChecked();
  await expect.poll(order).toEqual(["Extension 9", "Extension b", ...without9, "Extension a"]);
  expect(native.pin).toHaveBeenLastCalledWith("extension-a", false);
  expect(screen.container.querySelector("[data-pinned-extension='install-b']")).not.toBeNull();
  await userEvent.keyboard("{Escape}");
  await expect.element(list).not.toBeInTheDocument();
  await expect.element(puzzle).toHaveFocus();
  expect(native.modal).toHaveBeenLastCalledWith(false);
});
