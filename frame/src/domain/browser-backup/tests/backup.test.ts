import { afterEach, expect, test, vi } from "vitest";

const native = vi.hoisted(() => ({
  save: vi.fn(),
  open: vi.fn(),
  unlock: vi.fn(),
  restore: vi.fn(),
  close: vi.fn(),
}));
vi.mock("$shared/ipc/bindings", async () => {
  const { mockBindings } = await import("$shared/testing/bindings");
  return mockBindings({
    backupSave: native.save as never,
    backupOpen: native.open as never,
    backupUnlock: native.unlock as never,
    backupRestore: native.restore as never,
    backupClose: native.close as never,
  });
});

import { closeBackup, openBackup, restoreBackup, saveBackup, unlockBackup } from "..";

afterEach(() => {
  for (const mock of Object.values(native)) mock.mockReset();
});

const parts = { bookmarks: true, history: false, settings: true, extensions: false };

test("saving passes the parts and password and returns what native answered", async () => {
  native.save.mockResolvedValueOnce("saved");
  expect(await saveBackup(parts, "pw")).toBe("saved");
  expect(native.save).toHaveBeenCalledExactlyOnceWith(parts, "pw");
  native.save.mockRejectedValueOnce(new Error("ipc"));
  expect(await saveBackup(parts, null)).toBe("failed");
});

test("an opened backup reads its date and extensions for the frame", async () => {
  native.open.mockResolvedValueOnce({
    status: "opened",
    contents: {
      created_at: "1766300000",
      bookmarks: 3,
      history: null,
      settings: 2,
      extensions: [{ id: "a".repeat(32), name: "A", chrome_store: true, enabled: false }],
    },
  });
  expect(await openBackup()).toEqual({
    status: "opened",
    contents: {
      createdAt: new Date(1_766_300_000_000),
      bookmarks: 3,
      history: null,
      settings: 2,
      extensions: [{ id: "a".repeat(32), name: "A", chromeStore: true, enabled: false }],
    },
  });
});

test("a date the file does not give sensibly is left out", async () => {
  native.unlock.mockResolvedValueOnce({
    status: "opened",
    contents: { created_at: "x", bookmarks: null, history: null, settings: null, extensions: null },
  });
  const opened = await unlockBackup("pw");
  expect(opened.status === "opened" && opened.contents.createdAt).toBeNull();
  expect(native.unlock).toHaveBeenCalledExactlyOnceWith("pw");
});

test("other answers pass through, and a call that throws reads as unreadable", async () => {
  native.open.mockResolvedValueOnce({ status: "locked" });
  expect(await openBackup()).toEqual({ status: "locked" });
  native.unlock.mockResolvedValueOnce({ status: "wrong_password" });
  expect(await unlockBackup("pw")).toEqual({ status: "wrong_password" });
  native.open.mockRejectedValueOnce(new Error("ipc"));
  expect(await openBackup()).toEqual({ status: "unreadable" });
  native.unlock.mockRejectedValueOnce(new Error("ipc"));
  expect(await unlockBackup("pw")).toEqual({ status: "unreadable" });
});

test("a restore that cannot be asked for reads as null", async () => {
  const result = { bookmarks: 1, history: null, settings: 4, incomplete: false };
  native.restore.mockResolvedValueOnce(result);
  expect(await restoreBackup(parts)).toEqual(result);
  native.restore.mockRejectedValueOnce(new Error("ipc"));
  expect(await restoreBackup(parts)).toBeNull();
});

test("letting go never throws", () => {
  native.close.mockResolvedValueOnce(true);
  closeBackup();
  native.close.mockRejectedValueOnce(new Error("ipc"));
  closeBackup();
  native.close.mockImplementationOnce(() => {
    throw new Error("sync");
  });
  expect(() => closeBackup()).not.toThrow();
  expect(native.close).toHaveBeenCalledTimes(3);
});
