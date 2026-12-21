# Zephium Omni

An unofficial fork of [Zephium](https://github.com/zephium-browser/Zephium), the fast browser written in Rust, set up to look and work like Chrome or Firefox. It isn't affiliated with the Zephium project. For everything about Zephium itself, see the original repository.

## What's different from Zephium

Zephium keeps your tabs and address bar in a sidebar. Zephium Omni puts them where Chrome and Firefox do.

### Layout

- Tabs sit in a row along the top of the window, from upstream pull request [#1030](https://github.com/zephium-browser/Zephium/pull/1030). Under them, a toolbar holds back, forward, reload and the address bar.
- A star at the end of the address bar bookmarks the page. When the page is already bookmarked, the star offers Remove.
- A bookmarks bar under the toolbar shows what you kept on Chrome's or Firefox's bar. Everything else you imported is under Other bookmarks at the end of the bar, and its folders open as menus with submenus, as in Chrome.
- Pages can run edge to edge, with square corners.
- The sidebar can be turned off for good. With tabs on top or the sidebar off, History, Downloads, Notes, Tasks and Time open as pages, and the sidebar has a Close sidebar button whenever it comes out.
- The Windows minimize, maximize and close buttons keep their own corner of the tab row.
- The tab row stays in place over Settings, Extensions and other browser pages.

### Toolbar

- The puzzle piece lists your extensions, one row each. You can pin any of them to the toolbar, and pinned extensions stay there on every page.
- The ⋮ menu and the profile menu sit at the end of the toolbar.
- Toolbar menus are native Windows menus, so a page never covers them. Clicking a menu's button again closes it.
- Bookmark menus show each site's icon, and a folder icon for folders.

### Settings

- Settings → General → Classic browser is one switch for the whole Chrome-style layout. It also turns off Work, AI, Notes, Tasks and Time.
- Settings → Zephium Omni Specific Settings has every setting the fork adds in one place. Each one also stays on its usual page, so changing it in either place changes both.
- Extensions from another browser (on the Zephium Omni page, and under Settings → General next to Import) lists the extensions Chrome, Edge, Brave or another Chromium browser has. Get opens an extension's Chrome Web Store page, where you add it and review what it can do. Extensions from another store are looked up in the Chrome Web Store by name.

### Other changes

- Permission questions appear in the middle of the window instead of in the sidebar. So do the questions that used to drop from the address bar, such as "Allow downloads from this site?" and site sign-ins, which could end up behind the page.
- A background tab that was playing sound stays awake for a minute after it goes quiet, as in Chrome, so music doesn't stop in the gap between two songs.
- When Windows asks a permission question over an extension's popup, the popup stays open until you answer. Before, the window froze.
- Choosing a tab in the tab row gives that page the keyboard, as Chrome does, so extensions can tell which tab is in front.
- Site icons on the bookmarks bar and on tabs are drawn again when the window appears, so they no longer go blank.
- Onboarding plays no intro sound.
- It installs as "Zephium Omni" next to official Zephium, with its own profile. The taskbar, window titles, menus and the "Run at login" entry use that name too.
- It updates itself from this repository's releases.

## Install

1. Download `ZephiumOmni-Windows-x64-setup.exe` from the [omni-latest release](https://github.com/ZEKEyo/ZephiumOmni/releases/tag/omni-latest). It's Windows only and isn't code-signed, so Windows asks before running it: choose More info, then Run anyway.
2. Turn on Settings → General → Classic browser, or pick settings one at a time on the Zephium Omni Specific Settings page.

## Updates

Every push to the `omni` branch builds a new installer and publishes it as the omni-latest release. Zephium Omni checks that release on its own and installs a new build when you restart it. Settings → About shows your version and has a button to check now.

The fork signs its updates with its own key, so an installed copy only accepts builds from this repository. Builds from before updates were added can't update themselves. Install the latest build by hand once, and it keeps itself current after that.

## Known limits

- Only Windows is built and tested. The fork hasn't been checked on macOS.
- Windows' volume mixer and media controls name the sound "msedgewebview2" or "Unknown app". Pages play audio through Microsoft's WebView2 process, and Zephium can't rename it.
- Firefox extensions can't be brought over. Look for the same extension in the Chrome Web Store instead.
- The address bar's site info and blocker panels can still open behind the page.

## Build it yourself

Follow the original repository's setup on Windows, then run `pnpm build:omni`. [HANDOFF.md](HANDOFF.md) explains how the fork stays current with upstream.

## License

Zephium is licensed under [MPL-2.0](LICENSE), and so is this fork.
