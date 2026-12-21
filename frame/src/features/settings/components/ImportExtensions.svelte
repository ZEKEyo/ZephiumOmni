<script lang="ts">
  import { onMount } from "svelte";
  import * as m from "$shared/i18n/messages";
  import {
    browserImport,
    hasExtensions,
    listExtensions,
    storePage,
    type ImportedExtension,
  } from "$domain/browser-import";
  import { webext } from "$domain/webext";
  import { commands } from "$shared/ipc/bindings";
  import SettingsRow from "$shared/ui/SettingsRow";
  import Select from "$shared/ui/Select";
  import Button from "$shared/ui/Button";

  // Zephium Omni: lists another browser's extensions, each with a button
  // that opens it in the Chrome Web Store. Installing stays there, under the
  // store page's own button and Zephium's review.

  type Choice = { key: string; source: string; profile: string; browser: string; label: string };

  let choices = $derived<Choice[]>(
    (browserImport.found() ?? [])
      .filter((source) => hasExtensions(source.browser) && !source.needsPermission)
      .flatMap((source) =>
        source.profiles.map((profile) => ({
          key: `${source.id}:${profile.id}`,
          source: source.id,
          profile: profile.id,
          browser: source.name,
          label: source.profiles.length > 1 ? `${source.name} · ${profile.name}` : source.name,
        })),
      ),
  );
  let chosen = $state<string | null>(null);
  let pick = $derived(choices.find((choice) => choice.key === chosen) ?? choices[0] ?? null);
  let listed = $state.raw<{ key: string; extensions: ImportedExtension[] } | null>(null);
  let shown = $derived(listed && listed.key === pick?.key ? listed.extensions : null);
  let looking = $state(false);
  let opened = $state.raw<string[]>([]);
  let request = 0;

  let status = $derived.by(() => {
    if (browserImport.found() === null) return m.import_looking();
    if (choices.length === 0) return m.omni_extensions_no_browser();
    return m.omni_extensions_help();
  });

  onMount(() => {
    if (browserImport.found() === null) void browserImport.detect();
    void webext.refresh().catch(() => {});
  });

  async function look() {
    const target = pick;
    if (!target) return;
    const ticket = ++request;
    looking = true;
    const extensions = await listExtensions(target.source, target.profile);
    if (ticket !== request) return;
    listed = { key: target.key, extensions };
    looking = false;
  }

  function choose(key: string) {
    chosen = key;
    request++;
    looking = false;
  }

  const added = (id: string) => webext.list().some((extension) => extension.id === id);

  function get(extension: ImportedExtension) {
    const page = storePage(extension);
    if (!page) return;
    if (!opened.includes(extension.id)) opened = [...opened, extension.id];
    void commands.browserOpenUrl(page, true).catch(() => {});
  }
</script>

<SettingsRow title={m.omni_extensions_title()} description={status}>
  {#if pick}
    <Button size="compact" variant="primary" pending={looking} onclick={() => void look()}
      >{m.omni_extensions_find()}</Button
    >
  {/if}
</SettingsRow>
{#if choices.length > 1 && pick}
  <SettingsRow title={m.omni_extensions_from()}>
    <Select
      label={m.omni_extensions_from()}
      labelHidden
      value={pick.key}
      options={choices.map((choice) => ({ value: choice.key, label: choice.label }))}
      onchange={choose}
    />
  </SettingsRow>
{/if}
{#if shown && pick}
  {#if shown.length === 0}
    <p class="none">{m.omni_extensions_none({ browser: pick.browser })}</p>
  {:else}
    <ul class="extensions" aria-label={m.omni_extensions_list({ browser: pick.browser })}>
      {#each shown as extension (extension.id)}
        <li>
          <span class="name">{extension.name || m.omni_extensions_unnamed()}</span>
          {#if added(extension.id)}
            <span class="added">{m.omni_extensions_added()}</span>
          {:else if storePage(extension)}
            <Button
              size="compact"
              variant={opened.includes(extension.id) ? "ghost" : "secondary"}
              onclick={() => get(extension)}
              >{opened.includes(extension.id)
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
{/if}

<style>
  .none {
    margin: 0;
    padding: 0 18px 14px;
    color: var(--color-muted);
    font-size: var(--text-label);
  }

  .extensions {
    display: grid;
    margin: 0;
    padding: 0 18px 12px;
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

  .added {
    color: var(--color-muted);
    font-size: var(--text-label);
  }
</style>
