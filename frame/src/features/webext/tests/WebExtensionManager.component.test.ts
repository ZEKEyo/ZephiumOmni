import { expect, test, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import { page } from "vitest/browser";
import "$styles/global.css";
import type { WebExtensionView } from "$shared/ipc/bindings";
import WebExtensionManager from "../components/WebExtensionManager.svelte";

const native = vi.hoisted(() => ({
  list: vi.fn(),
  check: vi.fn(),
  retry: vi.fn(),
  close: vi.fn(),
}));
vi.mock("$shared/ipc/bindings", async () => {
  const { mockBindings } = await import("$shared/testing/bindings");
  return mockBindings({
    webExtensionList: native.list,
    webExtensionCheckUpdates: native.check,
    webExtensionRetry: native.retry,
  });
});
vi.mock("$domain/surface", () => ({ surface: { close: native.close } }));
vi.mock("../lib/catalog", () => ({ catalog: [], storeListing: () => "" }));

const extension: WebExtensionView = {
  profile_id: "profile-a",
  install_id: "install-a",
  id: "same-extension",
  name: "Fixture",
  version: "1.0",
  description: "",
  enabled: true,
  icon: null,
  state: "starting",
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
};

test("startup preparation failure becomes visible and retry retains the displayed installation", async () => {
  const message =
    "The extension package could not be prepared. Retry, or reinstall it from its original source.";
  native.list.mockResolvedValueOnce({ status: "ok", data: [extension] });
  native.list.mockResolvedValue({
    status: "ok",
    data: [{ ...extension, state: "failed", error: message }],
  });
  native.retry.mockImplementation(async () => {
    native.list.mockResolvedValue({ status: "ok", data: [{ ...extension, state: "running" }] });
    return { status: "ok", data: null };
  });
  render(WebExtensionManager);
  await expect.element(page.getByText("Starting…")).toBeVisible();
  await expect.element(page.getByText(`Couldn't start: ${message}`)).toBeVisible();
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  expect(native.retry).toHaveBeenCalledExactlyOnceWith("profile-a", "install-a");
  await expect.element(page.getByText("Version 1.0")).toBeVisible();
});

test("checks disabled store extensions in the displayed profile and refreshes held updates", async () => {
  const off = { ...extension, enabled: false, state: "disabled" };
  native.list.mockResolvedValue({ status: "ok", data: [off] });
  let finish!: () => void;
  native.check.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = () => resolve({ status: "ok", data: null });
      }),
  );
  const screen = await render(WebExtensionManager);
  await screen.getByRole("button", { name: "Check for updates" }).click();
  expect(native.check).toHaveBeenCalledExactlyOnceWith("profile-a");
  await expect
    .element(screen.getByRole("button", { name: /Checking for updates/u }))
    .toBeDisabled();
  native.list.mockResolvedValue({ status: "ok", data: [{ ...off, held_update: "2.0" }] });
  finish();
  await expect.element(screen.getByText("Extension update check complete.")).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "Review" })).toBeVisible();
});

test("reports an incomplete check and offers another try", async () => {
  native.list.mockResolvedValue({ status: "ok", data: [{ ...extension, state: "running" }] });
  native.check.mockResolvedValueOnce({ status: "error", error: "unavailable" });
  const screen = await render(WebExtensionManager);
  const button = screen.getByRole("button", { name: "Check for updates" });
  await button.click();
  await expect.element(screen.getByRole("alert")).toHaveTextContent(/could not be checked/u);
  await expect.element(button).toBeEnabled();
});

test("explains why file-only installations have no store check", async () => {
  native.list.mockResolvedValue({
    status: "ok",
    data: [{ ...extension, state: "running", sideloaded: true }],
  });
  const screen = await render(WebExtensionManager);
  await expect.element(screen.getByText(/updated manually/u)).toBeVisible();
  await expect
    .element(screen.getByRole("button", { name: "Check for updates" }))
    .not.toBeInTheDocument();
});
