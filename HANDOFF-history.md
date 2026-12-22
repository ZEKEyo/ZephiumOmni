# Zephium Omni: past builds (up to build 18)

History only. The current state is in [HANDOFF.md](HANDOFF.md).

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
