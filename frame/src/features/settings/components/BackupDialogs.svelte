<script lang="ts">
  import { untrack } from "svelte";
  import { Dialog } from "bits-ui";
  import * as m from "$shared/i18n/messages";
  import {
    closeBackup,
    restoreBackup,
    saveBackup,
    unlockBackup,
    type BackupContents,
    type BackupParts,
    type BackupRestored,
  } from "$domain/browser-backup";
  import { storePage, type ImportedExtension } from "$domain/browser-import";
  import { settle } from "$domain/operations";
  import { webext } from "$domain/webext";
  import { commands } from "$shared/ipc/bindings";
  import Button from "$shared/ui/Button";
  import Checkbox from "$shared/ui/Checkbox";
  import Field from "$shared/ui/Field";
  import type { BackupNotice, BackupRequest } from "../lib/backup";

  // Zephium Omni: the dialogs behind the backup rows, loaded on first use.
  // Saving chooses the parts and an optional password; restoring unlocks a
  // locked file, chooses the parts, then offers its extensions again.

  let {
    request,
    onclose,
  }: { request: BackupRequest; onclose: (notice: BackupNotice | null) => void } = $props();

  type Part = keyof BackupParts;
  const PARTS: ReadonlyArray<{ part: Part; label: () => string; help: () => string }> = [
    { part: "bookmarks", label: m.backup_part_bookmarks, help: m.backup_part_bookmarks_help },
    { part: "history", label: m.backup_part_history, help: m.backup_part_history_help },
    { part: "settings", label: m.backup_part_settings, help: m.backup_part_settings_help },
    { part: "extensions", label: m.backup_part_extensions, help: m.backup_part_extensions_help },
  ];
  const ALL: BackupParts = { bookmarks: true, history: true, settings: true, extensions: true };
  const numbers = new Intl.NumberFormat();
  const dates = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

  const initial = untrack(() => request);
  const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;

  function returnFocus(event: Event) {
    if (opener?.isConnected) {
      event.preventDefault();
      opener.focus();
    }
  }

  // Saving.
  let saveOpen = $state(initial.kind === "save");
  let saveParts = $state<BackupParts>({ ...ALL });
  let lock = $state(false);
  let password = $state("");
  let confirm = $state("");
  let saving = $state(false);
  let saveFailure = $state<"failed" | "private" | null>(null);
  let mismatch = $derived(lock && confirm.length > 0 && password !== confirm);
  let canSave = $derived(
    Object.values(saveParts).some(Boolean) &&
      (!lock || (password.length > 0 && password === confirm)),
  );

  function closeSave(notice: BackupNotice | null = null) {
    password = "";
    confirm = "";
    saveOpen = false;
    onclose(notice);
  }

  async function save() {
    if (!canSave || saving) return;
    saving = true;
    saveFailure = null;
    const outcome = await saveBackup({ ...saveParts }, lock ? password : null);
    saving = false;
    if (outcome === "saved") {
      closeSave("saved");
    } else if (outcome !== "cancelled") {
      saveFailure = outcome;
    }
  }

  // Restoring.
  type Step =
    | { kind: "locked"; wrong: boolean }
    | { kind: "choose"; contents: BackupContents }
    | {
        kind: "done";
        contents: BackupContents;
        result: BackupRestored | null;
        parts: BackupParts;
      };
  let restoreOpen = $state(initial.kind === "restore");
  let step = $state.raw<Step | null>(null);
  let unlockPassword = $state("");
  let restoreParts = $state<BackupParts>({ ...ALL });
  let restoring = $state(false);
  let fetched = $state.raw<string[]>([]);
  let fetching = $state(false);
  let fetchFailed = $state(false);

  const added = (id: string) => webext.list().some((extension) => extension.id === id);
  let offered = $derived(
    step?.kind === "done" && step.parts.extensions ? (step.contents.extensions ?? []) : [],
  );
  let waiting = $derived(
    offered.filter(
      (extension) =>
        !added(extension.id) && !fetched.includes(extension.id) && storePage(extension),
    ),
  );

  function choose(contents: BackupContents) {
    restoreParts = {
      bookmarks: contents.bookmarks !== null,
      history: contents.history !== null,
      settings: contents.settings !== null,
      extensions: contents.extensions !== null,
    };
    step = { kind: "choose", contents };
  }

  if (initial.kind === "restore") {
    if (initial.opened.status === "opened") choose(initial.opened.contents);
    else step = { kind: "locked", wrong: false };
  }

  async function unlock() {
    if (step?.kind !== "locked" || !unlockPassword || restoring) return;
    restoring = true;
    const result = await unlockBackup(unlockPassword);
    restoring = false;
    if (result.status === "opened") {
      unlockPassword = "";
      choose(result.contents);
    } else if (result.status === "wrong_password") {
      step = { kind: "locked", wrong: true };
    } else {
      finish("unreadable");
    }
  }

  async function restore() {
    if (step?.kind !== "choose" || restoring) return;
    const { contents } = step;
    const parts = { ...restoreParts };
    if (!Object.values(parts).some(Boolean)) return;
    restoring = true;
    const result = await restoreBackup(parts);
    restoring = false;
    fetched = [];
    fetchFailed = false;
    step = { kind: "done", contents, result, parts };
    if (parts.extensions && contents.extensions?.length) void webext.refresh().catch(() => {});
  }

  /** Closes the dialog and lets native go of the file. */
  function finish(notice: BackupNotice | null = null) {
    restoreOpen = false;
    step = null;
    unlockPassword = "";
    closeBackup();
    onclose(notice);
  }

  async function get(extensions: ImportedExtension[]) {
    if (fetching) return;
    fetching = true;
    fetchFailed = false;
    for (const extension of extensions) {
      const page = storePage(extension);
      if (!page || added(extension.id)) continue;
      const result = await settle(commands.browserOpenUrl(page, true));
      if (result.outcome !== "applied" && result.outcome !== "deferred") {
        fetchFailed = true;
        break;
      }
      if (!fetched.includes(extension.id)) fetched = [...fetched, extension.id];
    }
    fetching = false;
  }

  function counted(contents: BackupContents, part: Part): string | null {
    if (part === "extensions") {
      return contents.extensions === null
        ? null
        : m.backup_count_extensions({ count: numbers.format(contents.extensions.length) });
    }
    const count = contents[part];
    if (count === null) return null;
    const label = {
      bookmarks: m.backup_count_bookmarks,
      history: m.backup_count_history,
      settings: m.backup_count_settings,
    }[part];
    return label({ count: numbers.format(count) });
  }

  function summary(result: BackupRestored): string[] {
    const lines: string[] = [];
    if (result.bookmarks !== null)
      lines.push(m.backup_restored_bookmarks({ count: numbers.format(result.bookmarks) }));
    if (result.history !== null)
      lines.push(m.backup_restored_history({ count: numbers.format(result.history) }));
    if (result.settings !== null)
      lines.push(m.backup_restored_settings({ count: numbers.format(result.settings) }));
    const counts = [result.bookmarks, result.history, result.settings].filter((n) => n !== null);
    if (!result.incomplete && counts.length > 0 && counts.every((n) => n === 0))
      return [m.backup_restored_nothing()];
    return lines;
  }
</script>

<Dialog.Root
  bind:open={saveOpen}
  onOpenChange={(open) => {
    if (!open) closeSave();
  }}
>
  <Dialog.Portal>
    <Dialog.Overlay class="settings-dialog-overlay" />
    <Dialog.Content class="settings-dialog" onCloseAutoFocus={returnFocus}>
      <Dialog.Title class="settings-dialog-title">{m.backup_save_title()}</Dialog.Title>
      <Dialog.Description class="settings-dialog-description"
        >{m.backup_save_description()}</Dialog.Description
      >
      <form
        onsubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <div class="settings-dialog-body">
          <div class="choices">
            {#each PARTS as choice (choice.part)}
              <Checkbox
                label={choice.label()}
                description={choice.help()}
                checked={saveParts[choice.part]}
                disabled={saving}
                onchange={(value) => (saveParts[choice.part] = value)}
              />
            {/each}
          </div>
          <Checkbox
            label={m.backup_lock()}
            description={m.backup_lock_help()}
            checked={lock}
            disabled={saving}
            onchange={(value) => (lock = value)}
          />
          {#if lock}
            <div class="passwords">
              <Field
                label={m.backup_password()}
                type="password"
                autocomplete="new-password"
                disabled={saving}
                bind:value={password}
              />
              <Field
                label={m.backup_password_confirm()}
                type="password"
                autocomplete="new-password"
                disabled={saving}
                error={mismatch ? m.backup_password_mismatch() : undefined}
                bind:value={confirm}
              />
            </div>
          {/if}
          {#if saveFailure}<p class="result error" role="alert">
              {saveFailure === "private" ? m.backup_private() : m.backup_save_failed()}
            </p>{/if}
        </div>
        <footer>
          <Button onclick={() => closeSave()}>{m.action_cancel()}</Button>
          <Button type="submit" variant="primary" disabled={!canSave} pending={saving}
            >{m.backup_save_apply()}</Button
          >
        </footer>
      </form>
    </Dialog.Content>
  </Dialog.Portal>
</Dialog.Root>

<Dialog.Root
  bind:open={restoreOpen}
  onOpenChange={(open) => {
    if (!open) finish();
  }}
>
  <Dialog.Portal>
    <Dialog.Overlay class="settings-dialog-overlay" />
    <Dialog.Content class="settings-dialog" onCloseAutoFocus={returnFocus}>
      {#if step?.kind === "locked"}
        <Dialog.Title class="settings-dialog-title">{m.backup_unlock_title()}</Dialog.Title>
        <Dialog.Description class="settings-dialog-description"
          >{m.backup_unlock_description()}</Dialog.Description
        >
        <form
          onsubmit={(event) => {
            event.preventDefault();
            void unlock();
          }}
        >
          <div class="settings-dialog-body">
            <Field
              label={m.backup_password()}
              type="password"
              autocomplete="current-password"
              disabled={restoring}
              error={step.wrong ? m.backup_wrong_password() : undefined}
              bind:value={unlockPassword}
            />
          </div>
          <footer>
            <Button onclick={() => finish()}>{m.action_cancel()}</Button>
            <Button type="submit" variant="primary" disabled={!unlockPassword} pending={restoring}
              >{m.backup_unlock_apply()}</Button
            >
          </footer>
        </form>
      {:else if step?.kind === "choose"}
        {@const contents = step.contents}
        <Dialog.Title class="settings-dialog-title">{m.backup_restore_title()}</Dialog.Title>
        <Dialog.Description class="settings-dialog-description"
          >{contents.createdAt
            ? m.backup_choose_description({ date: dates.format(contents.createdAt) })
            : m.backup_choose_description_undated()}</Dialog.Description
        >
        <form
          onsubmit={(event) => {
            event.preventDefault();
            void restore();
          }}
        >
          <div class="settings-dialog-body">
            <div class="choices">
              {#each PARTS as choice (choice.part)}
                {@const count = counted(contents, choice.part)}
                {#if count !== null}
                  <Checkbox
                    label={choice.label()}
                    description={count}
                    checked={restoreParts[choice.part]}
                    disabled={restoring}
                    onchange={(value) => (restoreParts[choice.part] = value)}
                  />
                {/if}
              {/each}
            </div>
          </div>
          <footer>
            <Button onclick={() => finish()}>{m.action_cancel()}</Button>
            <Button
              type="submit"
              variant="primary"
              disabled={!Object.values(restoreParts).some(Boolean)}
              pending={restoring}>{m.backup_restore_apply()}</Button
            >
          </footer>
        </form>
      {:else if step?.kind === "done"}
        {@const result = step.result}
        <Dialog.Title class="settings-dialog-title">{m.backup_restored_title()}</Dialog.Title>
        <div class="settings-dialog-body done">
          {#if result === null}
            <p class="result error" role="alert">{m.backup_restore_failed()}</p>
          {:else}
            <ul class="summary" role="status">
              {#each summary(result) as line (line)}<li>{line}</li>{/each}
            </ul>
            {#if result.incomplete}<p class="result error" role="alert">
                {m.backup_restore_incomplete()}
              </p>{/if}
          {/if}
          {#if offered.length > 0}
            <p>{m.backup_extensions_help()}</p>
            {#if waiting.length > 1}
              <div class="bulk">
                <Button size="compact" disabled={fetching} onclick={() => void get(waiting)}
                  >{m.backup_extensions_all({ count: waiting.length })}</Button
                >
              </div>
            {/if}
            {#if fetchFailed}<p class="result error" role="alert">
                {m.backup_extensions_failed()}
              </p>{/if}
            <ul class="extensions" aria-label={m.backup_extensions_list()}>
              {#each offered as extension (extension.id)}
                <li>
                  <span class="name">{extension.name || m.omni_extensions_unnamed()}</span>
                  {#if added(extension.id)}
                    <span class="state">{m.omni_extensions_added()}</span>
                  {:else if storePage(extension)}
                    <Button
                      size="compact"
                      variant={fetched.includes(extension.id) ? "ghost" : "secondary"}
                      disabled={fetching}
                      onclick={() => void get([extension])}
                      >{fetched.includes(extension.id)
                        ? m.omni_extensions_opened()
                        : extension.chromeStore
                          ? m.omni_extensions_get()
                          : m.omni_extensions_search()}</Button
                    >
                  {/if}
                </li>
              {/each}
            </ul>
          {/if}
        </div>
        <footer>
          <Button variant="primary" onclick={() => finish()}>{m.backup_done()}</Button>
        </footer>
      {/if}
    </Dialog.Content>
  </Dialog.Portal>
</Dialog.Root>

<style>
  .choices,
  .passwords {
    display: grid;
    gap: 14px;
  }

  .result {
    margin: 12px 18px;
    color: var(--color-muted);
    font-size: var(--text-body);
  }

  .settings-dialog-body .result {
    margin-inline: 0;
  }

  .error {
    color: var(--color-danger);
  }

  .summary {
    display: grid;
    gap: 6px;
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: var(--text-body);
  }

  .done > p {
    margin: 0;
  }

  .bulk {
    display: flex;
    justify-content: flex-end;
  }

  .extensions {
    display: grid;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .extensions li {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 40px;
    border-top: 1px solid var(--color-border);
  }

  .name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    color: var(--color-text);
    font-size: var(--text-label);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .state {
    color: var(--color-muted);
    font-size: var(--text-label);
  }
</style>
