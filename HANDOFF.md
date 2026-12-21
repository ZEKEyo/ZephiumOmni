# Zephium Omni: handoff

Unofficial personal fork of [Zephium](https://github.com/zephium-browser/Zephium)
that adds a Chrome/Firefox-style layout: tabs in a row above the page, with
back, forward, reload and the address field in a toolbar under them. It is
not affiliated with the Zephium project.

## Status (2026-12-21)

- Build 20 (`1.0.5-omni.20`, `84bf5b14b`, run 50809747778) is live on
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
- The user confirmed everything else in build 18 works. Backup is not
  tested yet.
- Build 15 (`1.0.5-omni.15`, `5d66b84e9`, run 50768124893) was live on
  `omni-latest`. All five jobs passed. Verified `latest.json` version and
  the signature's `windows-x86_64-nsis` target. It ships:
  - Other bookmarks opens its own dropdown (`OtherBookmarks.svelte`). The
    grey "Remove from Zephium" bar is gone.
  - Puzzle menu → Pin to toolbar opens a checklist (`ToolbarPins.svelte`,
    lazy-loaded) that stays open while pinning. Pinned extensions come first
    in toolbar order, then the rest in install order. Optional A to Z via
    `ui.extension-pin-sort`, on the list, Tabs and Omni pages.
  - Drag or Alt+Arrow reorders toolbar pins. Saved in `ui.extension-order`.
  - Windows extension cap raised from 8 to 64 across profiles
    (`WINDOWS_RUNNING_EXTENSIONS`), with one extra native view for a popup or
    removal. Release CI compiled it and ran the preference tests. It does not
    run the shell admission tests or the native probe. 64 live extensions
    have not been measured.
  - Verified on Windows before the push: 80 targeted Chromium component
    tests, all 1,778 unit tests (`TZ=UTC`, `--maxWorkers=4`), typecheck,
    ESLint, Stylelint, Prettier, build within the bundle budget, and emitted
    styles. No live app or macOS checks.
  - User confirmed Other bookmarks works.
- Build 18 (`1.0.5-omni.18`, `68f06d09f`, run 50795459054) was live on
  `omni-latest`. All five jobs passed; `latest.json` lists both Windows
  targets. Runs 16 and 17 were branch checks that did not publish. It adds
  Backup & Restore:
  - Settings → General and Omni → "Back up and restore". "Back up…" writes
    one `.zephium-backup` file with bookmarks (as a tree), history, the
    settings a person owns and the installed extensions list. It can be
    locked with a password (AES-256-GCM, PBKDF2-HMAC-SHA256 600k rounds,
    `desktop/src/data_backup.rs`).
  - "Restore…" opens the file, asks for its password, then lets the person
    pick parts. Bookmarks and history go through the import path, which
    skips what the profile already has. Settings go through `apply_setting`,
    the same checks as a settings row. Extensions come back as Chrome Web
    Store links to install again.
  - Not carried: passwords, extension pins/order, each extension's own
    settings, first-run state, seen notices, Work screenshots
    (`zephium_core::backup::NOT_CARRIED`). Private profiles refuse a backup.
  - Format and bounds are in `crates/zephium-core/src/backup.rs`. The dialogs
    are a lazy chunk (`BackupDialogs.svelte`) to keep the General page in
    budget.
  - Rust was compiled and tested only by fork CI (dispatch run 50792367441
    on the branch): core `backup` 5/5, shell `export` 7/7, desktop
    `data_backup` 7/7. The regenerated bindings match. The fork workflow
    does not run clippy or rustfmt. No local Rust toolchain.
  - The frame passed typecheck, lint, knip, build, styles, 1,784 unit
    tests and 347 component tests on Windows Chromium. No live app or
    macOS checks.
  - Next idea the user raised: account sync. Planned first step is an
    auto-backup into a cloud-synced folder. Not started.
- Also in build 18, from `fix/toolbar-dropdowns`:
  - Native toolbar menus (`toolbar_menu_popup`) whose rows carry icons fail
    on the user's Windows PC: the puzzle menu did not open on web pages and
    the bar's overflow arrow showed an empty menu. Icon-free ones (puzzle on
    browser pages, bookmark star) work. Native cause not found; no local
    Cargo or app to reproduce it.
  - Every bar folder and the overflow arrow now open `BookmarksDropdown`
    (renamed from `OtherBookmarks`). The puzzle piece opens a frame panel
    (`ExtensionsMenu.svelte`, lazy). Rows that cannot run on the page, and
    such toolbar pins, open the extension's options (or the Extensions page).
  - `action-host.js` drops Chromium's `<<declarativeNetRequestActionCount>>`
    badge placeholder, which uBlock Origin Lite's blocked-count option
    produced. Windows cannot read the real count.
  - Verified on Windows: 84 Chromium component tests, 1,778 unit tests, the
    action host Node tests, typecheck, lint, build and styles. No live app.
- Build 14 (`831f32128`, run 50757459113) fixed build 13's updater
  signature, which lacked the Windows target. Release CI now rejects a
  signature without that target.
- Build 13 (`1.0.5-omni.13`, `e94a15e0f`) passed all five jobs in run
  50744217566.
- Other bookmarks opens a sole imported root directly. Menus paginate and
  folder reads retry on capacity errors. The user's exact failure has not
  been reproduced. Wait for their bar and panel test before declaring it fixed.
- Chrome import shows enabled, disabled and unknown states. Only enabled
  candidates start selected. Get, middle-click and bulk open use background
  tabs from Settings. The in-page store button remains, the duplicate Add
  bar is gone. Extensions → Installed → Check for updates checks this
  profile's store extensions, including disabled ones, and preserves review.
- User confirmed bookmark icons and the download prompt work. Still awaiting
  live update and extension checks. RawShuffle v1.7.6 was released separately
  on GitHub. Store approval and playback behavior remain unconfirmed.
- Windows Chromium passed 75 targeted component tests. All 1,778 unit tests
  passed with `TZ=UTC pnpm --dir frame run test --maxWorkers=4` after an About
  test timed out at default concurrency. Build and emitted styles passed.
  No live app or macOS checks.

## Earlier status (2026-12-20)

- Builds publish to `omni-latest` on every push. Run 50559037282 (bar
  import, window-button corner, pinning, tab row on browser pages, intro
  sound) passed.
- Second hand test: run 50583914991 carries the fixes (permission prompt
  freeze, puzzle menu, pinned extensions on every page, star, Other
  bookmarks, sidebar close button, tools as pages, Omni settings page).
  It passed every job and published; the bindings job showed no drift for
  the hand-written `ToolbarMenuEntry`.
- Third round (user test of build e32734c3b): the RawShuffle "Spotify web"
  permission still froze Windows. Access requests are macOS-only
  (`zephium_webext_macos`); on Windows WebView2 asks in its own window owned
  under the extension popup, and the popup closed itself on `WA_INACTIVE`,
  taking the question with it and leaving the browser window disabled.
  `webext_windows_popup.rs` now follows the foreground (`FOLLOW_TIMER`) and
  keeps the popup open while such a window (`is_prompt`) is in front; after
  any popup closes, `release_owner` re-enables a disabled browser window that
  has no visible window of its own over it. Not reproduced or run natively.
- Menu buttons toggle (`toggleMenu` in `session/toolbar-menu.ts`): Windows
  passes the click that dismisses a native menu on to the window, so a press
  within 400 ms of the menu closing (or while its IPC call is pending) is
  taken as the closing one. Used by the puzzle, ⋮, star, bookmarks bar
  folders, chevron, Other bookmarks, sidebar menu and media menu.
- Bookmark menus show a drawn folder icon for folders and the site's
  favicon (or a drawn globe) for pages.
- Run 50617912883 (head 035a1728e) passed every job and published to
  `omni-latest`. The user's hand test: Close sidebar, ⋮ toggling and the
  permission window now work.
- Fourth round (2026-12-20), from that test:
  - Other bookmarks opened a one-row menu with no title. Its menu now builds
    one level of native submenus (`menuRows` in `BookmarksBar.svelte`, up to
    64 rows, 24 per submenu, "Show all N in this folder" past that); deeper
    folders open their own menu.
  - Blank favicons on the bar and tabs: canvases drawn while the window was
    hidden came back empty. `shared/lib/repaint.ts` `keepPainted` repaints on
    `contextrestored`, visibility, focus, `pageshow` and the next frame
    (`FavIcon.svelte`, `ExtensionActionIcon.svelte`).
  - "Zephium" became "Zephium Omni" in English messages, window titles,
    native menus, command titles and the Windows "Run at login" value
    (`login_item::claim`). Service names (Zephium AI, account, servers) and
    the new-tab wordmark keep "Zephium". The volume mixer's
    "msedgewebview2"/"Unknown app" comes from WebView2's audio process and
    cannot be renamed.
  - RawShuffle could not tell which tab was in front: WebView2 reports the
    focused page. A tab chosen in the top tab row now gets keyboard focus
    (`tabs_focus_page` → `Command::FocusPage` → `focus_active_page`).
  - Extensions from another browser: `zephium_import::extensions` reads a
    Chromium profile's `Extensions` folder (names from `_locales`, no themes
    or apps, `chrome_store` from `update_url`); `ImportExtensions.svelte`
    (General page and the Omni page) opens each Chrome Web Store listing,
    or a store search by name for another store's extension.
  - Self-update: the fork has its own updater key (private key and password
    in the repo secrets `TAURI_SIGNING_PRIVATE_KEY(_PASSWORD)`; the user's
    copy is in `%USERPROFILE%\.tauri\zephium-omni-updater.key*`). Builds are
    versioned `<desktop version>-omni.<run number>`, signed, and published
    with `latest.json` on `omni-latest`; `updates.rs` admits
    `app.zephium.omni`. Omni versions link to the fork's release page.
  - "Allow downloads from this site" (and the other address-field request
    cards: sign-in, pop-ups, external apps) dropped from the toolbar's
    address field and sat behind the page under the bookmarks bar. With
    `columnAvoided()` `PageRequestCard.svelte` now stands centred and holds
    `holdChromeModal()`.
  - YouTube autoplay paused every few songs with the window in the
    background: sleeping tabs suspended a hidden tab as soon as the speaker
    hid (2 s after sound stopped), which can fall between two tracks.
    `TabAudio::heard_recently` keeps a page that made sound in the last
    `RECENTLY_AUDIBLE` (60 s) running, as Chrome does. Workaround for older
    builds: Settings → Performance, turn off sleeping tabs.
  - Not fixed: RawShuffle replays about a second of the current song before
    the next. Its `enforceStartZeroIfNeeded` (`page-bridge.js`) treats 1.2 s
    after a skip as "on the new track" even when the old video still plays,
    and seeks that one to 0:00; slower track changes in WebView2 hit that.
    The fix belongs in RawShuffle; not changed without the user's go-ahead.
  - Component tests on this PC: Work test files can close the test browser
    (`WorkEnvironmentWorkspace`, `WorkSaveNote`), and `SidebarResizeHandle`
    fails to import since upstream 70cfe231d (its `$shared/platform` mock
    lacks `IS_WINDOWS`).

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
  a puzzle menu and the profile menu. Toolbar menus are native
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
- The puzzle menu lists each extension once (choosing runs it); a "Pin to
  toolbar" submenu has a check row per extension. Native toolbar menus take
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
