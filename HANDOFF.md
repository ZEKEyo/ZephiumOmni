# Zephium Omni: handoff

Unofficial personal fork of [Zephium](https://github.com/zephium-browser/Zephium)
that adds a Chrome/Firefox-style layout: tabs in a row above the page, with
back, forward, reload and the address field in a toolbar under them. It is
not affiliated with the Zephium project.

## Status (2026-12-19)

- First full build passed (run 50291350840): interface checks, layout tests,
  installer and publish. `omni-latest` holds `Zephium.Omni_1.0.5_x64-setup.exe`.
- Not yet installed and checked by hand on a real Windows machine.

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
  and never auto-updates (`desktop/src/updates.rs` only updates `app.zephium`).
- `.github/workflows/omni.yml` checks the interface, runs the layout tests
  and builds the Windows installer on every push to `omni`, then publishes
  it as the `omni-latest` release. Upstream workflows are disabled in the
  fork.
- English setting labels mention the address bar.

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
- Page permission prompts still appear in the sidebar; with the sidebar put
  away they show when it slides out.
- The sidebar head keeps its own back/forward/reload while it is visible.
- Upstream policy checks (`cargo xtask`, `cargo deny`, nextest matrix) are not
  run by the fork's workflow.
