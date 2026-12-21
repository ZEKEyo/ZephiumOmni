import { afterEach, expect, test, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import "$styles/global.css";
import type { BookmarkCall, BookmarkResponse, BookmarkView } from "$shared/ipc/bindings";
import { chooseToolbarRow } from "$session/toolbar-menu";
import BookmarksBar from "../components/BookmarksBar.svelte";

const view = (id: string, title: string, url: string | null, children = 0): BookmarkView => ({
  id,
  title,
  url,
  icon: null,
  children,
  parent: null,
});

// Zephium Omni: a Firefox import keeps its menu's bookmarks in a folder of
// their own inside "Imported from Firefox", behind "Other bookmarks".
const folders: Record<string, BookmarkView[]> = {
  top: [
    view("g", "Google", "https://www.google.com/"),
    view("f", "Imported from Firefox", null, 1),
  ],
  f: [view("m", "Bookmarks Menu", null, 2)],
  m: [view("r", "Recipes", "https://recipes.example/"), view("x", "Mozilla Firefox", null, 1)],
  x: [view("h", "Get Help", "https://support.mozilla.org/")],
};

type Entry = { id: string; label: string; submenu: string | null; enabled: boolean };

const native = vi.hoisted(() => ({
  call: vi.fn(),
  menu: vi.fn(async (_entries: unknown[], _x: number | null, _y: number | null) => true),
}));
vi.mock("$shared/ipc/bindings", async () => {
  const { mockBindings } = await import("$shared/testing/bindings");
  return mockBindings({
    bookmarkCall: native.call,
    browserOpenUrl: async () => ({ operation_id: null, accepted: true }),
    toolbarMenuPopup: native.menu,
  });
});
vi.mock("$domain/tabs", () => ({ tabs: { profile: () => ({ id: "p" }) } }));

function answer(call: BookmarkCall): BookmarkResponse {
  if (call.kind !== "list") return { kind: "saved", id: null };
  const items = folders[call.folder ?? "top"] ?? [];
  return { kind: "listing", folder: call.folder, path: [], items };
}

const rows = (call: number) =>
  (native.menu.mock.calls[call]![0] as Entry[]).map(({ label, submenu, enabled }) => ({
    label,
    submenu,
    enabled,
  }));

afterEach(() => vi.clearAllMocks());

test("other bookmarks shows an import's folders as submenus holding their bookmarks", async () => {
  native.call.mockImplementation(async (_profile: string, call: BookmarkCall) => answer(call));
  const screen = await render(BookmarksBar);
  await expect.element(screen.getByRole("button", { name: "Google" })).toBeVisible();
  // The import stays off the row, behind its own button.
  await expect
    .element(screen.getByRole("button", { name: /Imported from/u }))
    .not.toBeInTheDocument();

  await screen.getByRole("button", { name: "Other bookmarks" }).click();
  await vi.waitFor(() => expect(native.menu).toHaveBeenCalledOnce());
  expect(rows(0)).toEqual([
    { label: "Recipes", submenu: "Bookmarks Menu", enabled: true },
    { label: "Mozilla Firefox ›", submenu: "Bookmarks Menu", enabled: true },
  ]);

  // A folder inside a submenu opens a menu of its own when chosen.
  const entries = native.menu.mock.calls[0]![0] as Entry[];
  expect(chooseToolbarRow(`toolbar.menu=${entries[1]!.id}`)).toBe(true);
  await vi.waitFor(() => expect(native.menu).toHaveBeenCalledTimes(2));
  expect(rows(1)).toEqual([{ label: "Get Help", submenu: null, enabled: true }]);
});
