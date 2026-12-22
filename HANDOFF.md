# Zephium Omni: handoff

Unofficial personal fork of [Zephium](https://github.com/zephium-browser/Zephium)
that adds a Chrome/Firefox-style layout: tabs in a row above the page, with
back, forward, reload and the address field in a toolbar under them. It is
not affiliated with the Zephium project.

## Status (2026-12-21)

- Build 20 (`1.0.5-omni.20`, `84bf5b14b`, run 50809747778) was published to
  `omni-latest`. All five jobs passed; `latest.json` reads `1.0.5-omni.20`.
  Run 19 was the branch check. It adds, with the user's go-ahead:
  - `feat/puzzle-pins`: the puzzle menu (`ExtensionsMenu.svelte`) pins with
    a thumbtack on each row (`aria-pressed`, list stays open). It lists
    pinned extensions first in toolbar order, then the rest, with the
    "Sort A to Z" switch in its header. Gears show for every extension with
    options. The "Pin to toolbar" checklist (`ToolbarPins.svelte`) is gone.
    Verified on Windows Chromium: 9 toolbar/pin component tests, typecheck,
    ESLint, Stylelint, knip, build within budgets, emitted styles.
  - `feat/browser-page-popups`: extension popups open on the new tab page
    and the browser's own pages (Settings, Extensions), as in Chrome. Those
    tabs have no WebView2 view, so `extension_actions_snapshot` in
    `crates/zephium-engine/src/host/webext_windows.rs` now binds them with
    no native window (`Action.binding` is `(ItemId, Option<i64>)`) and the
    hidden host page reads the default action state
    (`__zephiumRefreshDefault` in `action-host.js`). The popup opens with a
    `pageless` binding: `popup-target.js` answers active-tab queries with
    no tabs. Click-to-run actions report disabled there, so the frame still
    opens their settings. A pageless popup closes when its tab gains a page
    or stops being active; its web links open as ordinary new tabs
    (`NewWindowRequested`). No shell or IPC change.
  - Verified: the Windows helper script tests (31, 6 new) now run in the
    fork workflow's interface job; dispatch run 50806799004 compiled the
    Rust and passed all four jobs with no bindings drift. Not run: a live
    popup on the new tab page, macOS (unchanged), the native qualification
    probe. Extensions that need the current page show their own error or
    nothing on these pages.
- Build 22 (`1.0.5-omni.22`, `ff704ee24`, run 50983604355) was published to
  `omni-latest`; all five jobs passed. The user measured about
  200-800 MB in total with a video playing and 1.2 GB peaks on page load. It
  adds `perf/memory`:
  - Pinned thumbtacks in the puzzle menu are solid with a heavier outline.
  - Page views start at WebView2's low memory target. Every 30 s a timer in
    `desktop/src/lib.rs` renews it for visible pages
    (`trim_visible_memory`) and the frame (`trim_chrome_memory`).
    Skipped while minimized.
  - Measured in a standalone WebView2 159 host (14 public extensions, muted
    YouTube at 720p; excludes Zephium's own process and frame): private
    working set 921-971 MB before, 205-465 MB after. Commit is unchanged
    (about 1.4 GB): idle memory is paged out, not freed. Trimming
    mid-scroll added no dropped frames.
  - Same host, no extensions and no trimming: 580 MB. Media buffer, GPU
    memory, low-end device, V8 size and renderer limit flags did not help.
  - Next real saving: closing the hidden host page of each extension freed
    about 170 MB of commit, but loses live badges while closed.
- Build 24 (`1.0.5-omni.24`, `c8a696803`, run 50990942604) was published to
  `omni-latest`. The user measured about 400 MB in total, with some spikes,
  and accepts that. Pages are trimmed every 3 s, the
  frame every 15 s. Same test host, sampled each second, private working set:
  - Steady video, average: 1068 MB untrimmed, 690 MB at 30 s, 342-354 MB at
    3 s. Page load peak: 1393, 1373 and 990-1016 MB.
  - No more CPU or dropped frames. 2 s gained little; at 1 s the video was not
    playing at the end of the one run (cause unknown).
- Build 26 (`1.0.5-omni.26`, `e8d8d2068`, run 51000695348) is live on
  `omni-latest`. The user confirmed Volume Master, and Shazam and AHA Music
  after a few refreshes. Extensions that need the
  person's click (`activeTab`, `tabCapture`) failed, because Chromium never
  learned of clicks on Zephium's own toolbar ("Extension has not been invoked
  for the current page"). Reported with Volume Master, Shazam and AHA Music.
  - `extensions::invoke` (`platform/windows/extensions.rs`) makes Chromium
    record it: the host page adds a menu item, a right click hidden from the
    page (`invoke-shield.js`) asks for the menu, `choose_invocation` picks the
    item unseen. About 15 ms; short timeouts, then the popup opens without it.
  - `windows::prepare` adds `contextMenus` to those extensions only (manifest
    revision v3). `popup-target.js` points popup capture at the page under it;
    `worker-compat.js` hides the item from the extension.
  - Rejected: `--allowlisted-extension-id` (one extension only, and it opens
    Edge's private APIs to it). WebView2 has no `Extensions.triggerAction`.
  - The shipped scripts passed in a standalone WebView2 159 host with those
    three extensions, one without a popup, an offscreen recorder, and pages
    that cancel right clicks.
- Released next, being built: `fix/extension-popup-growth`, from the user's build 26 report.
  - Shazam's song list never opened: the popup followed only the body box, so
    overflowing content stayed cut off under overlay scrollbars.
    `popup-size.js` now also follows page changes and looks every 250 ms.
    Reproduced and fixed in the standalone host (251 to 496 px and back).
  - Popups wait up to 400 ms for content instead of flashing a 25 px strip,
    and sit on white as in Chrome (Shazam's black text was on near-black).
  - A page busy for over 0.4 s missed the hidden click: no access, and its real
    menu then flashed. The wait is now 1.5 s and a late menu is swallowed
    (`LATE_UNTIL` in `platform/windows/extensions.rs`). Likely cause of the
    first failed tries; not confirmed in Zephium.
- Same build, not yet tried by the user: `perf/extension-startup` (on top of the branch above). The user
  reported 5-6 s after launch before anything responds.
  - Cause: each extension was added to WebView2 again on every launch, one after
    another on the window's thread, ahead of all other work. In the standalone
    host 15 public extensions took 5.5 s, and 4.4 s on a second launch.
  - `webext_windows_startup.rs` records which package each was added from
    (`zephium-extensions.json` in the profile) and only switches a match on:
    0.13 s for all 15. Host pages (about 2 s in total) load one at a time with
    gaps for the person's own work.
  - The record is written 30 s after an add: a browser killed 1 s after one
    forgets it, 30 s after keeps it. So the first launch after an update is
    still slow, and the gain needs that session to last over 30 s.
- The user confirmed everything else in build 18 works. Backup is not
  tested yet.
- Notes for build 18 and earlier are in [HANDOFF-history.md](HANDOFF-history.md).

## Still open from earlier builds

- Native toolbar menus (`toolbar_menu_popup`) whose rows carry icons fail on
  the user's Windows PC. Cause not found. Bar folders, the overflow arrow and
  the puzzle piece use frame panels instead (`BookmarksDropdown`,
  `ExtensionsMenu.svelte`).
- The user's Other bookmarks failure was never reproduced. They confirmed the
  menu works after build 15.
- 64 live extensions (`WINDOWS_RUNNING_EXTENSIONS`) have not been measured.
- Backup & Restore does not carry passwords, extension pins/order, each
  extension's own settings or Work screenshots
  (`zephium_core::backup::NOT_CARRIED`).
- RawShuffle replays about a second of the current song before the next. The
  fix belongs in RawShuffle (`enforceStartZeroIfNeeded` in `page-bridge.js`);
  not changed without the user's go-ahead.
- Idea the user raised: account sync. Planned first step is an auto-backup
  into a cloud-synced folder. Not started.

## Test and release notes

- Run unit tests with `TZ=UTC pnpm --dir frame run test --maxWorkers=4`; an
  About test timed out at default concurrency.
- Component tests on this PC: Work test files can close the test browser
  (`WorkEnvironmentWorkspace`, `WorkSaveNote`), and `SidebarResizeHandle`
  fails to import since upstream 70cfe231d (its `$shared/platform` mock lacks
  `IS_WINDOWS`).
- There is no local Rust toolchain. Fork CI compiles and tests Rust but does
  not run clippy or rustfmt.
- The updater key is in the repo secrets `TAURI_SIGNING_PRIVATE_KEY(_PASSWORD)`;
  the user's copy is in `%USERPROFILE%\.tauri\zephium-omni-updater.key*`.
  Release CI rejects a signature without the Windows target.

## Branches and remotes

- `omni` is the fork's working branch and its GitHub default branch.
- `origin` is `ZEKEyo/ZephiumOmni`; `upstream` is `zephium-browser/Zephium`
  (push disabled).
- The local `master` branch only holds the original project placeholder.

## What the fork changes

- Merges upstream PR #1030 (mydd7, horizontal tab strip; still open upstream).
- `frame/src/app/browser/Shell.svelte`: with Settings → Tabs → Tab layout set to
  "Above the page", the address field moves out of the sidebar into a toolbar
  under the tabs, with `PageNavigation.svelte` (back/forward/reload). Exactly
  one address field is ever mounted, because the presentation barrier verifies
  the page through it.
- `crates/zephium-core/src/layout.rs`: the band reserved above the page is the
  tab row (40px) plus the toolbar (42px).
- Identity `app.zephium.omni` / "Zephium Omni"
  (`desktop/tauri.omni.conf.json`, admitted in `zephium-private-fs` and
  `zephium-store`). It installs beside official Zephium with its own profile
  and updates itself only from the fork's own feed and key
  (`tauri.omni.conf.json` `plugins.updater`).
- `.github/workflows/omni.yml` checks the interface, runs the layout tests
  and builds the signed Windows installer on every push to `omni`, then
  publishes it with its `.sig` and `latest.json` as the `omni-latest`
  release. Upstream workflows are disabled in the fork. Losing the updater
  key means installed builds can't update until reinstalled by hand.
  To check Rust from a feature branch without publishing, run
  `gh workflow run omni.yml -R ZEKEyo/ZephiumOmni --ref <branch>`. The
  publish job runs only for `omni`.
- English setting labels mention the address bar.
- Settings → Tabs: Page edges (`ui.page-edges`, native drops the window
  padding and squares page corners), Bookmarks bar (`ui.bookmarks-bar`,
  native adds `layout::BOOKMARKS_BAR_HEIGHT` to the band), Window buttons
  (`ui.window-controls`, pins the Windows caption).
- Settings → Appearance → Sidebar → Off (`sidebar.mode=off`): hidden, and the
  window's edge never brings it out.
- Settings → General → Classic browser: one switch writing all of the above
  plus turning Work, AI, Notes, Tasks and Time off (`ClassicPreset.svelte`).
- Toolbar end (`app/browser/ToolbarActions.svelte`): pinned extensions,
  a puzzle menu and the profile menu. Most other toolbar menus are native
  (`toolbar_menu_popup`, relayed as `toolbar.menu=<id>`), because pages are
  native views above the frame and would hide HTML menus.
- The `bindings` workflow job regenerates the IPC bindings on Windows and
  uploads them; compare them when a command is added by hand.
- Imports: what Firefox keeps on its toolbar (Chrome: its bookmarks bar)
  lands on the top level, which the bookmarks bar shows; the rest keeps the
  "Imported from …" folder (`zephium_import::Bookmarks { bar, rest }`,
  `BookmarkRequest::Import { bar, .. }`). The top level lists folders before
  links, as upstream's panel does.
- With tabs above the page the Windows caption buttons keep their own corner
  of the tab row, always out, never over a page (`windows_caption.rs
  set_corner`, driven by `preference.ui.tab-layout`). `ui.window-controls`
  only matters with tabs in the sidebar.
- The tab row stays over Settings, Extensions and other browser pages.
- The puzzle menu (`ExtensionsMenu.svelte`) lists each extension once
  (choosing runs it); a thumbtack on each row pins it. Native toolbar menus take
  `ToolbarMenuEntry` rows (`checked`, `submenu`). Pinned extensions keep a
  dimmed toolbar button on pages where they cannot run, and a toolbar popup
  never brings the hidden sidebar out (no `holdWhilePopupOpen`).
- Backup & Restore: `zephium_core::backup` (file format),
  `ExportKind::Backup` (shell reads), `desktop/src/data_backup.rs` (commands,
  password lock, restore), `domain/browser-backup` and
  `features/settings/components/BackupRestore.svelte` (General and Omni
  pages).
- Onboarding plays no intro sound.
- `columnAvoided()` (`session/sidebar-mode.svelte.ts`): tabs above the page
  or `sidebar.mode=off`. Then extension permission prompts hold
  `holdChromeModal()` and stand centred over the window (a prompt in the
  covered column froze the inert window before); page permission prompts use
  native's window sheet (no `SidebarPagePermission` host); History,
  Downloads, Notes, Tasks and Time open as pages (`session/tools.svelte.ts`);
  a "Close sidebar" button heads the column whenever it comes out; Ctrl+D
  does not open the bookmarks panel.
- Bookmark star at the end of the address field (`BookmarkStar.svelte`,
  search by URL then exact match; filled offers Remove).
- The bookmarks bar keeps top-level "Imported from …" folders behind an
  "Other bookmarks" button at its end.
- Settings → "Zephium Omni Specific Settings" (`OmniPage.svelte`, its own
  `omni` group first): Classic switch, layout settings, list of changes.
  New fork settings go both on their own page and here.
- `frame/bundle-budgets.json`: only the browser JS entry was raised
  (520181), for the fork's startup chrome.

## Use it

1. Download the setup from the fork's `omni-latest` release and install it
   (it is unsigned, so SmartScreen asks: More info → Run anyway).
2. Settings → Tabs → Tab layout → "Above the page, with the address bar".
3. Optional: Settings → Appearance → Sidebar → Compact (Windows) to put the
   sidebar away; it slides out from the left edge on hover.

## Bring in upstream changes

```sh
git fetch upstream
git switch omni
git merge upstream/main
git push origin omni
```

The fork has its own short README.md; if upstream edits theirs, keep ours when
the merge conflicts. If #1030 is merged upstream, the merge of `pr-1030`
becomes a no-op. If
upstream changes the tab strip, re-check `Shell.svelte` and `layout.rs`.

## Known gaps

- Only Windows is built. The native layout has not been checked on macOS.
- Not done yet (user asked 2026-12-20): sidebar on the right side (native
  layout), Bookmarks as a page instead of a sidebar panel, Settings' section
  list still uses the sidebar column, Firefox extensions (no install path in
  WebView2), extension keyboard shortcuts (`commands`) are untested.
- The address field's own tray (site info, blocker) still drops an HTML
  panel, which falls behind the page with tabs on top.
- The sidebar head keeps its own back/forward/reload while it is visible.
- Upstream policy checks (`cargo xtask`, `cargo deny`, nextest matrix) are not
  run by the fork's workflow.
- Bookmarks imported before the bar fix sit inside "Imported from Firefox";
  delete that folder and import again to get them on the bar.
