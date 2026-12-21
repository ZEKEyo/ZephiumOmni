import { commands } from "$shared/ipc/bindings";

/** Zephium Omni: an extension another browser has, to fetch again from the
 *  Chrome Web Store. Listing installs nothing; each still gets its review. */
export type ImportedExtension = {
  id: string;
  /** Empty when the other browser's package does not say. */
  name: string;
  /** The Chrome Web Store lists it under the same id. */
  chromeStore: boolean;
  enabled: boolean | null;
};

/** Browsers whose extensions Zephium can install: those built on Chromium. */
const CHROMIUM: readonly string[] = [
  "arc",
  "chrome",
  "brave",
  "helium",
  "dia",
  "edge",
  "vivaldi",
  "opera",
  "opera-gx",
  "comet",
  "chromium",
];

export const hasExtensions = (browser: string) => CHROMIUM.includes(browser);

export async function listExtensions(source: string, profile: string) {
  const listed = await commands.importExtensions(source, profile).catch(() => []);
  return listed.map((extension): ImportedExtension => ({
    id: extension.id,
    name: extension.name,
    chromeStore: extension.chrome_store,
    enabled:
      "enabled" in extension && typeof extension.enabled === "boolean" ? extension.enabled : null,
  }));
}

/** Where the Chrome Web Store offers it: its own listing, or a search for
 *  its name when another store published it. */
export function storePage(extension: ImportedExtension): string | null {
  if (extension.chromeStore && /^[a-p]{32}$/.test(extension.id))
    return `https://chromewebstore.google.com/detail/${extension.id}`;
  const name = extension.name.trim();
  return name ? `https://chromewebstore.google.com/search/${encodeURIComponent(name)}` : null;
}
