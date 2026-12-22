import { afterEach, expect, onTestFinished, test, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import "$styles/global.css";
import type { WebExtensionView } from "$shared/ipc/bindings";
import { preferences } from "$domain/preferences";
import { webext } from "$domain/webext";
import ToolbarActions from "../ToolbarActions.svelte";

const native = vi.hoisted(() => ({
  menu: vi.fn(async (_rows: unknown[]) => true),
  pin: vi.fn(),
  options: vi.fn(async (_id: string) => ({ status: "ok" as const, data: null })),
  invoke: vi.fn(async (..._args: unknown[]) => {}),
  actions: [] as unknown[],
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
    webExtensionOpenOptions: native.options,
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
vi.mock("$domain/tabs", () => ({
  tabs: { profile: () => ({ id: "profile" }), activeId: () => "tab" },
}));
vi.mock("$domain/extensions", () => ({
  extensions: {
    activeActions: () => native.actions,
    isInvoking: () => false,
    invoke: native.invoke,
  },
}));

const action = (id: string, enabled = true) => ({
  runtime: { install_id: `install-${id}`, generation: "g" },
  revision: "r1",
  label: `Extension ${id}`,
  badge: "",
  unread_badge: false,
  enabled,
  presents_popup: true,
  icon_rgba_base64: null,
});

afterEach(() => {
  native.actions = [];
  vi.clearAllMocks();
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
    has_options: id === "a" || id === "b",
    held_update: null,
    sideloaded: false,
    pinned,
  };
}

test("on a browser page each extension opens its settings instead of resting greyed out", async () => {
  await webext.refresh();
  const screen = await render(ToolbarActions);
  const puzzle = screen.getByRole("button", { name: "Extensions", exact: true });
  await puzzle.click();
  const panel = screen.getByRole("dialog", { name: "Extensions" });
  await expect.element(panel).toBeVisible();
  expect(native.modal).toHaveBeenLastCalledWith(true);
  const row = panel.getByRole("button", { name: /^Extension a\b.*run on this page/u });
  await expect.element(row).toBeEnabled();
  await row.click();
  expect(native.options).toHaveBeenCalledWith("extension-a");
  expect(native.invoke).not.toHaveBeenCalled();
  await expect.element(panel).not.toBeInTheDocument();
  await expect.element(puzzle).toHaveFocus();
  expect(native.modal).toHaveBeenLastCalledWith(false);
  expect(native.menu).not.toHaveBeenCalled();
});

test("on a web page choosing an extension runs it and its gear opens its settings", async () => {
  native.actions = [action("a"), action("b", false)];
  await webext.refresh();
  const screen = await render(ToolbarActions);
  const puzzle = screen.getByRole("button", { name: "Extensions", exact: true });
  await puzzle.click();
  const panel = screen.getByRole("dialog", { name: "Extensions" });
  await expect.element(panel).toBeVisible();
  await panel.getByRole("button", { name: "Extension a", exact: true }).click();
  expect(native.invoke).toHaveBeenCalledWith(
    "profile",
    "tab",
    expect.objectContaining({ runtime: { install_id: "install-a", generation: "g" } }),
    expect.any(DOMRect),
  );
  await expect.element(panel).not.toBeInTheDocument();
  await puzzle.click();
  await screen.getByRole("button", { name: "Extension a settings" }).click();
  expect(native.options).toHaveBeenLastCalledWith("extension-a");
  // An action switched off on this page opens settings instead.
  await puzzle.click();
  await screen.getByRole("button", { name: /^Extension b\b.*run on this page/u }).click();
  expect(native.options).toHaveBeenLastCalledWith("extension-b");
  expect(native.invoke).toHaveBeenCalledOnce();
});

test("each row’s thumbtack pins it in place, and the list sorts pinned first", async () => {
  await webext.refresh();
  await preferences.init();
  onTestFinished(() => preferences.dispose());
  native.pin.mockResolvedValue({ status: "ok", data: null });
  const screen = await render(ToolbarActions);
  const puzzle = screen.getByRole("button", { name: "Extensions", exact: true });
  await puzzle.click();
  const list = screen.getByRole("dialog", { name: "Extensions" });
  await expect.element(list).toBeVisible();
  const original = list.element();
  // The puzzle sits near the left here; the list must not open past that edge.
  expect(original.getBoundingClientRect().left).toBeGreaterThanOrEqual(0);
  expect(original.querySelectorAll("button[aria-pressed]")).toHaveLength(64);
  // There is no separate pin list any more.
  await expect
    .element(list.getByRole("button", { name: "Pin to toolbar" }))
    .not.toBeInTheDocument();
  const order = () => [...original.querySelectorAll(".name")].map((name) => name.textContent);
  const numbered = Array.from({ length: 62 }, (_, index) => `Extension ${index}`);
  const without9 = numbered.filter((name) => name !== "Extension 9");
  // Unpinned rows keep their installed order.
  expect(order()).toEqual(["Extension a", "Extension b", ...numbered]);
  const first = list.getByRole("button", { name: "Pin Extension a to the toolbar" });
  const second = list.getByRole("button", { name: "Pin Extension b to the toolbar" });
  // Only extensions with settings show the gear.
  await expect.element(list.getByRole("button", { name: "Extension a settings" })).toBeVisible();
  await expect
    .element(list.getByRole("button", { name: "Extension 0 settings" }))
    .not.toBeInTheDocument();
  native.pin.mockResolvedValueOnce({ status: "error", error: "Refused" });
  await first.click();
  await expect.element(list.getByRole("alert")).toBeVisible();
  await expect.element(first).toHaveAttribute("aria-pressed", "false");
  expect(order()).toEqual(["Extension a", "Extension b", ...numbered]);
  await second.click();
  await expect.element(second).toHaveAttribute("aria-pressed", "true");
  // A pinned thumbtack is solid and heavier, not only another colour.
  const glyph = (button: Element) => button.querySelector("svg")!;
  expect(getComputedStyle(glyph(first.element())).fill).toBe("none");
  expect(getComputedStyle(glyph(second.element())).fill).not.toBe("none");
  const weight = (button: Element) =>
    Number(glyph(button).querySelector("path")!.getAttribute("stroke-width"));
  expect(weight(second.element())).toBeGreaterThan(weight(first.element()));
  await expect.poll(order).toEqual(["Extension b", "Extension a", ...numbered]);
  await first.click();
  await expect.element(first).toHaveAttribute("aria-pressed", "true");
  // Pinned rows follow the saved toolbar order (9, b, a), not install order.
  await expect.poll(order).toEqual(["Extension b", "Extension a", ...numbered]);
  // Pinning leaves the list open and runs nothing.
  expect(list.element()).toBe(original);
  expect(native.invoke).not.toHaveBeenCalled();
  expect(native.options).not.toHaveBeenCalled();
  expect(native.menu).not.toHaveBeenCalled();
  // A keyboard toggle moves the row to the pinned group and keeps focus on it.
  const ninth = list.getByRole("button", { name: "Pin Extension 9 to the toolbar" });
  ninth.element().focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(ninth).toHaveAttribute("aria-pressed", "true");
  await expect.poll(order).toEqual(["Extension 9", "Extension b", "Extension a", ...without9]);
  await expect.element(ninth).toHaveFocus();
  // The A to Z choice sorts each group by name, numbers numerically, and is saved.
  await list.getByRole("switch", { name: "Sort A to Z" }).click();
  await expect.poll(order).toEqual(["Extension 9", "Extension a", "Extension b", ...without9]);
  expect(native.settings.get("ui.extension-pin-sort")).toBe("true");
  await first.click();
  await expect.element(first).toHaveAttribute("aria-pressed", "false");
  await expect.poll(order).toEqual(["Extension 9", "Extension b", ...without9, "Extension a"]);
  expect(native.pin).toHaveBeenLastCalledWith("extension-a", false);
  expect(screen.container.querySelector("[data-pinned-extension='install-b']")).not.toBeNull();
  await userEvent.keyboard("{Escape}");
  await expect.element(list).not.toBeInTheDocument();
  await expect.element(puzzle).toHaveFocus();
  expect(native.modal).toHaveBeenLastCalledWith(false);
});
