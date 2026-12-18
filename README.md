# Zephium Omni

An unofficial fork of [Zephium](https://github.com/zephium-browser/Zephium), the fast browser written in Rust. For everything about Zephium itself, see the original repository. This fork isn't affiliated with the Zephium project.

## What this fork changes

Zephium keeps your tabs and address bar in a sidebar. Zephium Omni adds the layout Chrome and Firefox use: tabs along the top of the window, with the address bar and back, forward and reload buttons under them.

- Tabs above the page, from upstream pull request [#1030](https://github.com/zephium-browser/Zephium/pull/1030).
- The address bar and navigation buttons in a toolbar under the tabs.
- It installs as "Zephium Omni" next to official Zephium, with its own profile, and never updates itself to the official build.

## Try it

1. Download the setup from the [omni-latest release](https://github.com/ZEKEyo/ZephiumOmni/releases/tag/omni-latest). It's Windows only and unsigned, so Windows asks before running it: choose More info, then Run anyway.
2. In Settings → Tabs, set Tab layout to "Above the page, with the address bar".
3. To hide the sidebar, set Settings → Appearance → Sidebar to Compact. It slides out when you move the pointer to the left edge.

To build it yourself on Windows, follow the original repository's setup, then run `pnpm build:omni`. [HANDOFF.md](HANDOFF.md) explains how the fork stays current with upstream.

Zephium is licensed under [MPL-2.0](LICENSE), and so is this fork.
