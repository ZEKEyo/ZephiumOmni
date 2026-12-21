import { afterEach, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import "$styles/global.css";
import type { BackupContentsView } from "$shared/ipc/bindings";
import BackupRestore from "../components/BackupRestore.svelte";

const native = vi.hoisted(() => ({
  save: vi.fn(),
  open: vi.fn(),
  unlock: vi.fn(),
  restore: vi.fn(),
  close: vi.fn(async () => true),
  openUrl: vi.fn(async (_url: string, _newTab: boolean) => ({
    operation_id: null,
    accepted: true,
  })),
}));
vi.mock("$shared/ipc/bindings", async () => {
  const { mockBindings } = await import("$shared/testing/bindings");
  return mockBindings({
    backupSave: native.save as never,
    backupOpen: native.open as never,
    backupUnlock: native.unlock as never,
    backupRestore: native.restore as never,
    backupClose: native.close as never,
    browserOpenUrl: native.openUrl,
    webExtensionList: async () => ({ status: "ok" as const, data: [] }),
  });
});

afterEach(() => {
  for (const mock of Object.values(native)) mock.mockClear();
  native.save.mockReset();
  native.open.mockReset();
  native.unlock.mockReset();
  native.restore.mockReset();
});

const contents: BackupContentsView = {
  created_at: "1766300000",
  bookmarks: 12,
  history: 340,
  settings: 40,
  extensions: [
    { id: "a".repeat(32), name: "Alpha Blocker", chrome_store: true, enabled: true },
    { id: "b".repeat(32), name: "Folder Tool", chrome_store: false, enabled: false },
  ],
};

const ALL = { bookmarks: true, history: true, settings: true, extensions: true };

test("saves the chosen parts, locked only once both passwords match", async () => {
  native.save.mockResolvedValue("saved");
  await render(BackupRestore);

  await page.getByRole("button", { name: "Back up…" }).click();
  const dialog = page.getByRole("dialog");
  await expect.element(dialog).toHaveTextContent("Back up your browser");
  await page.getByRole("checkbox", { name: "History" }).click();
  await page.getByRole("checkbox", { name: "Lock with a password" }).click();
  await page.getByLabelText("Password", { exact: true }).fill("secret");
  await page.getByLabelText("Type the password again").fill("secreX");
  await expect.element(dialog).toHaveTextContent("The passwords don’t match.");
  await expect.element(page.getByRole("button", { name: "Save backup" })).toBeDisabled();

  await page.getByLabelText("Type the password again").fill("secret");
  await page.getByRole("button", { name: "Save backup" }).click();

  expect(native.save).toHaveBeenCalledExactlyOnceWith({ ...ALL, history: false }, "secret");
  await expect.element(page.getByRole("status")).toHaveTextContent("Backup saved.");
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
});

test("a plain backup sends no password, and nothing chosen saves nothing", async () => {
  native.save.mockResolvedValue("saved");
  await render(BackupRestore);

  await page.getByRole("button", { name: "Back up…" }).click();
  for (const name of ["Bookmarks", "History", "Settings", "Extensions list"])
    await page.getByRole("checkbox", { name }).click();
  await expect.element(page.getByRole("button", { name: "Save backup" })).toBeDisabled();
  await page.getByRole("checkbox", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Save backup" }).click();

  expect(native.save).toHaveBeenCalledExactlyOnceWith(
    { bookmarks: false, history: false, settings: true, extensions: false },
    null,
  );
});

test("closing the save dialog keeps the backup dialog open; a private window explains itself", async () => {
  native.save.mockResolvedValueOnce("cancelled").mockResolvedValueOnce("private");
  await render(BackupRestore);

  await page.getByRole("button", { name: "Back up…" }).click();
  await page.getByRole("button", { name: "Save backup" }).click();
  await vi.waitFor(() => expect(native.save).toHaveBeenCalledTimes(1));
  await expect.element(page.getByRole("dialog")).toBeVisible();
  await expect.element(page.getByRole("alert")).not.toBeInTheDocument();

  await page.getByRole("button", { name: "Save backup" }).click();
  await expect
    .element(page.getByRole("alert"))
    .toHaveTextContent("A private window keeps no bookmarks or history to back up.");
});

test("a locked backup opens with its password, restores what was chosen and offers its extensions", async () => {
  native.open.mockResolvedValue({ status: "locked" });
  native.unlock
    .mockResolvedValueOnce({ status: "wrong_password" })
    .mockResolvedValueOnce({ status: "opened", contents });
  native.restore.mockResolvedValue({
    bookmarks: 10,
    history: 300,
    settings: null,
    incomplete: false,
  });
  await render(BackupRestore);

  await page.getByRole("button", { name: "Restore…" }).click();
  const dialog = page.getByRole("dialog");
  await expect.element(dialog).toHaveTextContent("This backup is locked");
  await page.getByLabelText("Password", { exact: true }).fill("wrong");
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect.element(dialog).toHaveTextContent("That password didn’t open it.");
  await page.getByLabelText("Password", { exact: true }).fill("right");
  await page.getByRole("button", { name: "Unlock" }).click();
  expect(native.unlock).toHaveBeenLastCalledWith("right");

  await expect.element(dialog).toHaveTextContent(/Made .+ Choose what to bring back/u);
  await expect.element(dialog).toHaveTextContent("Links: 12");
  await expect.element(dialog).toHaveTextContent("Visits: 340");
  await expect.element(dialog).toHaveTextContent("Settings: 40");
  await expect.element(dialog).toHaveTextContent("Extensions: 2");
  await page.getByRole("checkbox", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Restore", exact: true }).click();

  expect(native.restore).toHaveBeenCalledExactlyOnceWith({ ...ALL, settings: false });
  await expect.element(dialog).toHaveTextContent("Bookmarks: 10 added.");
  await expect.element(dialog).toHaveTextContent("History: 300 visits added.");
  const list = page.getByRole("list", { name: "Extensions in this backup" });
  await expect.element(list).toHaveTextContent("Alpha Blocker");
  await expect.element(list).toHaveTextContent("Folder Tool");

  await page.getByRole("button", { name: "Open all in new tabs (2)" }).click();
  await vi.waitFor(() => expect(native.openUrl).toHaveBeenCalledTimes(2));
  expect(native.openUrl).toHaveBeenNthCalledWith(
    1,
    `https://chromewebstore.google.com/detail/${"a".repeat(32)}`,
    true,
  );
  expect(native.openUrl).toHaveBeenNthCalledWith(
    2,
    "https://chromewebstore.google.com/search/Folder%20Tool",
    true,
  );
  await expect.element(list).toHaveTextContent("Opened");

  await page.getByRole("button", { name: "Done" }).click();
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  expect(native.close).toHaveBeenCalled();
});

test("a file that is not a backup says so without opening a dialog", async () => {
  native.open.mockResolvedValue({ status: "unreadable" });
  await render(BackupRestore);

  await page.getByRole("button", { name: "Restore…" }).click();
  await expect
    .element(page.getByRole("alert"))
    .toHaveTextContent("That file isn’t a Zephium backup this version can open.");
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
});

test("only the parts a backup holds are offered, and a failed restore says to open it again", async () => {
  native.open.mockResolvedValue({
    status: "opened",
    contents: { ...contents, history: null, extensions: null },
  });
  native.restore.mockResolvedValue(null);
  await render(BackupRestore);

  await page.getByRole("button", { name: "Restore…" }).click();
  await expect.element(page.getByRole("checkbox", { name: "Bookmarks" })).toBeVisible();
  await expect.element(page.getByRole("checkbox", { name: "History" })).not.toBeInTheDocument();
  await expect
    .element(page.getByRole("checkbox", { name: "Extensions list" }))
    .not.toBeInTheDocument();
  await page.getByRole("button", { name: "Restore", exact: true }).click();

  expect(native.restore).toHaveBeenCalledExactlyOnceWith({
    bookmarks: true,
    history: false,
    settings: true,
    extensions: false,
  });
  await expect
    .element(page.getByRole("alert"))
    .toHaveTextContent("Couldn’t restore this backup. Choose Restore… and open the file again.");
});

test("a restore with nothing new says so", async () => {
  native.open.mockResolvedValue({ status: "opened", contents });
  native.restore.mockResolvedValue({ bookmarks: 0, history: 0, settings: 0, incomplete: false });
  await render(BackupRestore);

  await page.getByRole("button", { name: "Restore…" }).click();
  await page.getByRole("button", { name: "Restore", exact: true }).click();
  await expect
    .element(page.getByRole("dialog"))
    .toHaveTextContent("Nothing new to add. You already had all of it.");
});

test("cancelling a restore lets native go of the file", async () => {
  native.open.mockResolvedValue({ status: "opened", contents });
  await render(BackupRestore);

  await page.getByRole("button", { name: "Restore…" }).click();
  await expect.element(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();

  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  expect(native.close).toHaveBeenCalled();
  expect(native.restore).not.toHaveBeenCalled();
});
