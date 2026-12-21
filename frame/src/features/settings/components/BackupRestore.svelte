<script lang="ts">
  import type { Component } from "svelte";
  import * as m from "$shared/i18n/messages";
  import { closeBackup, openBackup } from "$domain/browser-backup";
  import Button from "$shared/ui/Button";
  import SettingsRow from "$shared/ui/SettingsRow";
  import type { BackupNotice, BackupRequest } from "../lib/backup";

  // Zephium Omni: one file that carries bookmarks, history, settings and the
  // extensions list to another install. Native reads, locks and writes it;
  // restoring goes through the import path, so nothing already here doubles.
  // The dialogs load on first use, keeping the pages that show these rows
  // small.

  type DialogsProps = {
    request: BackupRequest;
    onclose: (notice: BackupNotice | null) => void;
  };

  let dialogs = $state.raw<{ View: Component<DialogsProps>; request: BackupRequest } | null>(null);
  let loading = $state<"save" | "restore" | null>(null);
  let notice = $state<BackupNotice | "failed" | null>(null);

  const load = () => import("./BackupDialogs.svelte");

  async function start(kind: "save" | "restore") {
    if (loading || dialogs) return;
    notice = null;
    loading = kind;
    try {
      const View = (await load()).default;
      if (kind === "save") {
        dialogs = { View, request: { kind: "save" } };
        return;
      }
      const opened = await openBackup();
      if (opened.status === "opened" || opened.status === "locked")
        dialogs = { View, request: { kind: "restore", opened } };
      else if (opened.status !== "cancelled") notice = "unreadable";
    } catch {
      closeBackup();
      notice = "failed";
    } finally {
      loading = null;
    }
  }

  function closed(next: BackupNotice | null) {
    dialogs = null;
    if (next) notice = next;
  }
</script>

<div data-setting="general.backup">
  <SettingsRow title={m.backup_save_title()} description={m.backup_save_help()}>
    <Button
      pending={loading === "save"}
      disabled={loading !== null}
      onclick={() => void start("save")}>{m.backup_save_button()}</Button
    >
  </SettingsRow>
  <SettingsRow title={m.backup_restore_title()} description={m.backup_restore_help()}>
    <Button
      pending={loading === "restore"}
      disabled={loading !== null}
      onclick={() => void start("restore")}>{m.backup_restore_button()}</Button
    >
  </SettingsRow>
  {#if notice === "saved"}<p class="result" role="status">{m.backup_saved()}</p>
  {:else if notice === "unreadable"}<p class="result error" role="alert">
      {m.backup_unreadable()}
    </p>
  {:else if notice === "failed"}<p class="result error" role="alert">
      {m.panel_action_failed()}
    </p>{/if}
</div>

{#if dialogs}
  <dialogs.View request={dialogs.request} onclose={closed} />
{/if}

<style>
  .result {
    margin: 12px 18px;
    color: var(--color-muted);
    font-size: var(--text-body);
  }

  .error {
    color: var(--color-danger);
  }
</style>
