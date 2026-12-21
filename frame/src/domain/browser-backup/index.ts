import { commands } from "$shared/ipc/bindings";
import type {
  BackupOpenView,
  BackupPartsView,
  BackupRestoreView,
  ExportOutcomeView,
} from "$shared/ipc/bindings";
import type { ImportedExtension } from "$domain/browser-import";

/** Zephium Omni: the parts of a backup, chosen when saving and restoring. */
export type BackupParts = BackupPartsView;
/** `cancelled` is the person closing the save dialog; `private` means the
 *  window keeps no bookmarks or history to back up. */
export type BackupSaved = ExportOutcomeView;
/** What a restore put back; a part not asked for, or not in the file, is
 *  null. */
export type BackupRestored = BackupRestoreView;

/** What a backup holds; a part it lacks is null. */
export type BackupContents = {
  /** When it was made, or null when the file does not say sensibly. */
  createdAt: Date | null;
  /** Links. */
  bookmarks: number | null;
  /** Visits. */
  history: number | null;
  /** Settings this build would put back. */
  settings: number | null;
  extensions: ImportedExtension[] | null;
};

export type BackupOpened =
  | { status: "opened"; contents: BackupContents }
  | { status: "locked" }
  | { status: "wrong_password" }
  | { status: "cancelled" }
  | { status: "unreadable" };

function opened(view: BackupOpenView): BackupOpened {
  if (view.status !== "opened") return { status: view.status };
  const { contents } = view;
  const seconds = Number(contents.created_at);
  return {
    status: "opened",
    contents: {
      createdAt: Number.isFinite(seconds) && seconds > 0 ? new Date(seconds * 1000) : null,
      bookmarks: contents.bookmarks,
      history: contents.history,
      settings: contents.settings,
      extensions:
        contents.extensions?.map((extension) => ({
          id: extension.id,
          name: extension.name,
          chromeStore: extension.chrome_store,
          enabled: extension.enabled,
        })) ?? null,
    },
  };
}

/** Native reads the chosen parts of the focused profile, locks the file when
 *  a password is given, asks where to save it and writes it. */
export async function saveBackup(
  parts: BackupParts,
  password: string | null,
): Promise<BackupSaved> {
  try {
    return await commands.backupSave(parts, password);
  } catch {
    return "failed";
  }
}

/** Native asks for a backup file and holds what it read for
 *  {@link restoreBackup}. */
export async function openBackup(): Promise<BackupOpened> {
  try {
    return opened(await commands.backupOpen());
  } catch {
    return { status: "unreadable" };
  }
}

/** Opens the held, locked backup; a wrong password keeps it held. */
export async function unlockBackup(password: string): Promise<BackupOpened> {
  try {
    return opened(await commands.backupUnlock(password));
  } catch {
    return { status: "unreadable" };
  }
}

/** Puts the chosen parts of the held backup back and lets go of it. Null when
 *  nothing was held or native could not be asked. */
export async function restoreBackup(parts: BackupParts): Promise<BackupRestored | null> {
  try {
    return await commands.backupRestore(parts);
  } catch {
    return null;
  }
}

/** Lets go of the backup native holds. Nothing waits on the answer. */
export function closeBackup(): void {
  try {
    void commands.backupClose().catch(() => false);
  } catch {
    // Native lets go on the next open anyway.
  }
}
