import { surface } from "$domain/surface";
import { webext } from "$domain/webext";
import * as notices from "$session/notice.svelte";
import * as m from "$shared/i18n/messages";
import type { WebExtensionView } from "$shared/ipc/bindings";

/**
 * Zephium Omni: opens an extension's own settings, as its options page, or
 * the Extensions page for one without. Works from any page, including the
 * browser's own pages, where the extension itself cannot run.
 */
export async function openExtensionSettings(extension: WebExtensionView): Promise<void> {
  if (!extension.has_options) {
    void surface.open("extensions");
    return;
  }
  const opened = await webext.openOptions(extension.id).catch(() => false);
  if (!opened) notices.show(m.panel_action_failed(), "data");
}
