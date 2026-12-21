import { afterEach, expect, test, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import { userEvent } from "vitest/browser";
import "$styles/global.css";
import type { BookmarkCall, BookmarkResponse, BookmarkView } from "$shared/ipc/bindings";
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

const native = vi.hoisted(() => ({
  call: vi.fn(),
  modal: vi.fn(async (_open: boolean) => {}),
  navigate: vi.fn(async () => ({ operation_id: null, accepted: true })),
  menu: vi.fn(async (_entries: unknown[], _x: number | null, _y: number | null) => true),
}));
vi.mock("$shared/ipc/bindings", async () => {
  const { mockBindings } = await import("$shared/testing/bindings");
  return mockBindings({
    bookmarkCall: native.call,
    browserOpenUrl: native.navigate,
    chromeModal: native.modal,
    toolbarMenuPopup: native.menu,
  });
});
vi.mock("$domain/tabs", () => ({ tabs: { profile: () => ({ id: "p" }) } }));

function answer(call: BookmarkCall): BookmarkResponse {
  if (call.kind !== "list") return { kind: "saved", id: null };
  const items = folders[call.folder ?? "top"] ?? [];
  return { kind: "listing", folder: call.folder, path: [], items };
}

afterEach(() => vi.clearAllMocks());

test("other bookmarks opens the only imported root directly and keeps nested folders", async () => {
  native.call.mockImplementation(async (_profile: string, call: BookmarkCall) => answer(call));
  const screen = await render(BookmarksBar);
  await expect.element(screen.getByRole("button", { name: "Google" })).toBeVisible();
  // The import stays off the row, behind its own button.
  await expect
    .element(screen.getByRole("button", { name: /Imported from/u }))
    .not.toBeInTheDocument();

  await screen.getByRole("button", { name: "Other bookmarks" }).click();
  const dropdown = screen.getByRole("dialog", { name: "Other bookmarks" });
  await expect.element(dropdown).toBeVisible();
  await expect.element(dropdown.getByRole("button", { name: "Recipes" })).toBeVisible();
  expect(native.modal).toHaveBeenCalledWith(true);
  expect(native.menu).not.toHaveBeenCalled();
  await dropdown.getByRole("button", { name: "Mozilla Firefox" }).click();
  await dropdown.getByRole("button", { name: "Get Help" }).click();
  expect(native.navigate).toHaveBeenCalledWith("https://support.mozilla.org/", false);
  await expect.element(dropdown).not.toBeInTheDocument();
  expect(native.modal).toHaveBeenLastCalledWith(false);
});

test("Other bookmarks opens before the read completes and Escape dismisses it", async () => {
  let finish!: (response: BookmarkResponse) => void;
  const pending = new Promise<BookmarkResponse>((resolve) => (finish = resolve));
  native.call.mockImplementation(async (_profile: string, call: BookmarkCall) =>
    call.kind === "list" && call.folder === "f" ? pending : answer(call),
  );
  const screen = await render(BookmarksBar);
  const button = screen.getByRole("button", { name: "Other bookmarks" });
  await button.click();
  await expect.element(screen.getByRole("status")).toBeVisible();
  await userEvent.keyboard("{Escape}");
  finish(answer({ kind: "list", folder: "f" }));
  await expect.element(screen.getByRole("dialog")).not.toBeInTheDocument();
  await expect.element(button).toHaveFocus();
});

test("a refused folder stays visible and retry opens the same folder", async () => {
  let refuse = true;
  native.call.mockImplementation(async (_profile: string, call: BookmarkCall) => {
    if (call.kind === "list" && call.folder === "m" && refuse) {
      refuse = false;
      return { kind: "error", error: "unavailable" };
    }
    return answer(call);
  });
  const screen = await render(BookmarksBar);
  await screen.getByRole("button", { name: "Other bookmarks" }).click();
  await screen.getByRole("button", { name: /Try again/u }).click();
  await screen.getByRole("button", { name: "Mozilla Firefox" }).click();
  await screen.getByRole("button", { name: "Back" }).click();
  await expect.element(screen.getByRole("button", { name: "Recipes" })).toBeVisible();
  await userEvent.keyboard("{Escape}");
});

test("a literal Other Bookmarks folder opens below its button and reaches link 70", async () => {
  native.call.mockImplementation(async (_profile: string, call: BookmarkCall) => {
    if (call.kind !== "list") return answer(call);
    const items =
      call.folder === null
        ? [view("other", "Other Bookmarks", null, 70)]
        : Array.from({ length: 70 }, (_, i) =>
            view(String(i), "Link " + (i + 1), "https://example.org/" + i),
          );
    return { kind: "listing", folder: call.folder, items, path: [] };
  });
  const screen = await render(BookmarksBar);
  const trigger = screen.getByRole("button", { name: "Other Bookmarks" });
  await trigger.click();
  const dropdown = screen.getByRole("dialog");
  await expect.element(dropdown).toBeVisible();
  const rect = dropdown.element().getBoundingClientRect();
  expect(rect.top).toBeGreaterThanOrEqual(trigger.element().getBoundingClientRect().bottom);
  expect(rect.right).toBeLessThanOrEqual(window.innerWidth);
  await dropdown.getByRole("button", { name: /More bookmarks/u }).click();
  await dropdown.getByRole("button", { name: "Link 70" }).click();
  expect(native.navigate).toHaveBeenCalledWith("https://example.org/69", false);
});

test("any bar folder opens the dropdown and reaches links past the first 64", async () => {
  native.call.mockImplementation(async (_profile: string, call: BookmarkCall) => {
    if (call.kind !== "list") return answer(call);
    const items =
      call.folder === null
        ? [view("1", "Large", null, 70)]
        : Array.from({ length: 70 }, (_, i) =>
            view(String(i + 2), "Link " + i, "https://example.org/" + i),
          );
    return { kind: "listing", folder: call.folder, items, path: [] };
  });
  const screen = await render(BookmarksBar);
  await screen.getByRole("button", { name: "Large" }).click();
  const dropdown = screen.getByRole("dialog", { name: "Large" });
  await expect.element(dropdown.getByRole("button", { name: "Link 0", exact: true })).toBeVisible();
  await dropdown.getByRole("button", { name: /More bookmarks/u }).click();
  await dropdown.getByRole("button", { name: "Link 69" }).click();
  expect(native.navigate).toHaveBeenCalledWith("https://example.org/69", false);
  expect(native.menu).not.toHaveBeenCalled();
});

test("the overflow arrow lists only the cut-off bookmarks and opens their folders", async () => {
  native.call.mockImplementation(async (_profile: string, call: BookmarkCall) => {
    if (call.kind !== "list") return answer(call);
    const items =
      call.folder === null
        ? [
            ...Array.from({ length: 30 }, (_, i) =>
              view(`s${i}`, `Site ${i}`, `https://site${i}.example/`),
            ),
            view("deep", "Deep folder", null, 1),
          ]
        : call.folder === "deep"
          ? [view("in", "Inside", "https://inside.example/")]
          : [];
    return { kind: "listing", folder: call.folder, items, path: [] };
  });
  const screen = await render(BookmarksBar);
  const more = screen.getByRole("button", { name: "More bookmarks", exact: true });
  await more.click();
  const dropdown = screen.getByRole("dialog", { name: "More bookmarks" });
  await expect.element(dropdown.getByRole("button", { name: "Site 29" })).toBeVisible();
  // The row still shows the first bookmark, so the dropdown leaves it out.
  expect(dropdown.getByRole("button", { name: "Site 0", exact: true }).query()).toBeNull();
  await dropdown.getByRole("button", { name: "Deep folder" }).click();
  await dropdown.getByRole("button", { name: "Inside" }).click();
  expect(native.navigate).toHaveBeenCalledWith("https://inside.example/", false);
  await expect.element(dropdown).not.toBeInTheDocument();
  expect(native.menu).not.toHaveBeenCalled();
});
