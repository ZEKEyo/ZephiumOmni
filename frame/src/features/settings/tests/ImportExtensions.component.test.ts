import { afterEach, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import "$styles/global.css";
import { browserImport, type ImportAdapter, type ImportSource } from "$domain/browser-import";
import type { WebExtensionView } from "$shared/ipc/bindings";
import ImportExtensions from "../components/ImportExtensions.svelte";

const installed = (id: string): WebExtensionView => ({
  profile_id: "p",
  install_id: `install-${id}`,
  id,
  name: "Already Here",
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
  pinned: false,
});

const native = vi.hoisted(() => ({
  list: vi.fn(async (_source: string, _profile: string) => [
    { id: "a".repeat(32), name: "Alpha Blocker", enabled: true, chrome_store: true },
    { id: "b".repeat(32), name: "Edge Only", enabled: false, chrome_store: false },
    { id: "c".repeat(32), name: "Already Here", enabled: true, chrome_store: true },
    { id: "d".repeat(32), name: "", enabled: null, chrome_store: false },
  ]),
  open: vi.fn(async (_url: string, _newTab: boolean) => ({ operation_id: null, accepted: true })),
}));
vi.mock("$shared/ipc/bindings", async () => {
  const { mockBindings } = await import("$shared/testing/bindings");
  return mockBindings({
    importExtensions: native.list,
    browserOpenUrl: native.open,
    webExtensionList: async () => ({ status: "ok" as const, data: [installed("c".repeat(32))] }),
  });
});

afterEach(() => {
  browserImport.provide(null);
  native.list.mockClear();
  native.open.mockClear();
});

const source = (id: string, name: string, profiles = [{ id: "Default", name: "Person" }]) =>
  ({
    id,
    browser: id,
    name,
    profiles,
    kinds: ["bookmarks"],
    needsPermission: false,
    running: false,
  }) satisfies ImportSource;

function provide(sources: ImportSource[]) {
  const adapter: ImportAdapter = {
    sources: async () => sources,
    start: async () => true,
    cancel: async () => {},
    onProgress: () => () => {},
    openPermissionSettings: async () => {},
  };
  browserImport.provide(adapter);
}

test("lists Chrome's extensions and opens each one in the Chrome Web Store", async () => {
  provide([source("chrome", "Chrome")]);
  const screen = await render(ImportExtensions);

  await screen.getByRole("button", { name: "Find extensions" }).click();

  expect(native.list).toHaveBeenCalledWith("chrome", "Default");
  const list = screen.getByRole("list", { name: "Extensions in Chrome" });
  await expect.element(list).toBeVisible();
  await expect.element(list.getByText("Unnamed extension")).toBeVisible();
  await expect.element(list.getByText("Added")).toBeVisible();

  await list.getByRole("button", { name: "Get" }).click();
  expect(native.open).toHaveBeenCalledWith(
    `https://chromewebstore.google.com/detail/${"a".repeat(32)}`,
    true,
  );
  await expect.element(list.getByRole("button", { name: "Opened" })).toBeVisible();

  // Another store's extension is looked for by name; one with no name has
  // nothing to look for.
  await list.getByRole("button", { name: "Search store" }).click();
  expect(native.open).toHaveBeenLastCalledWith(
    "https://chromewebstore.google.com/search/Edge%20Only",
    true,
  );
  expect(native.open).toHaveBeenCalledTimes(2);
});

test("selects enabled extensions only and opens the chosen store tabs", async () => {
  provide([source("chrome", "Chrome")]);
  const screen = await render(ImportExtensions);
  await screen.getByRole("button", { name: "Find extensions" }).click();
  await expect.element(screen.getByText("Disabled in Chrome")).toBeVisible();
  await expect.element(screen.getByText("Status unknown")).toBeVisible();
  await expect.element(screen.getByRole("checkbox", { name: "Alpha Blocker" })).toBeChecked();
  const disabled = screen.getByRole("checkbox", { name: "Edge Only" });
  await expect.element(disabled).not.toBeChecked();
  await disabled.click();
  await screen.getByRole("button", { name: "Open selected in new tabs (2)" }).click();
  await vi.waitFor(() => expect(native.open).toHaveBeenCalledTimes(2));
  expect(native.open.mock.calls.every(([, newTab]) => newTab)).toBe(true);
  await expect
    .element(screen.getByRole("button", { name: "Open selected in new tabs (0)" }))
    .toBeDisabled();
});

test("middle click opens a new tab and a refusal leaves the selection intact", async () => {
  provide([source("chrome", "Chrome")]);
  const screen = await render(ImportExtensions);
  await screen.getByRole("button", { name: "Find extensions" }).click();
  native.open.mockResolvedValueOnce({ operation_id: null, accepted: false });
  await screen.getByRole("button", { name: "Get" }).click({ button: "middle" });
  await expect.element(screen.getByRole("alert")).toBeVisible();
  expect(native.open).toHaveBeenCalledWith(
    `https://chromewebstore.google.com/detail/${"a".repeat(32)}`,
    true,
  );
  await expect.element(screen.getByRole("checkbox", { name: "Alpha Blocker" })).toBeChecked();
});

test("offers only browsers built on Chromium, one choice per profile", async () => {
  provide([
    source("firefox", "Firefox"),
    source("edge", "Edge", [
      { id: "Default", name: "Work" },
      { id: "Profile 1", name: "Home" },
    ]),
  ]);
  const screen = await render(ImportExtensions);
  const from = screen.getByRole("button", { name: "From" });

  await expect.element(from).toBeVisible();
  await expect.element(screen.getByText("Firefox")).not.toBeInTheDocument();
  await from.click();
  await page.getByRole("option", { name: "Edge · Home" }).click();
  await screen.getByRole("button", { name: "Find extensions" }).click();

  expect(native.list).toHaveBeenCalledWith("edge", "Profile 1");
});

test("says so when no Chromium browser is on the device", async () => {
  provide([source("firefox", "Firefox")]);
  const screen = await render(ImportExtensions);

  await expect
    .element(
      screen.getByText("No Chrome or Chromium browser with extensions was found on this device."),
    )
    .toBeVisible();
  await expect
    .element(screen.getByRole("button", { name: "Find extensions" }))
    .not.toBeInTheDocument();
});

test("says so when the browser has no extensions to add", async () => {
  native.list.mockResolvedValueOnce([]);
  provide([source("brave", "Brave")]);
  const screen = await render(ImportExtensions);

  await screen.getByRole("button", { name: "Find extensions" }).click();

  await expect
    .element(screen.getByText("Brave has no extensions Zephium Omni can add."))
    .toBeVisible();
});
