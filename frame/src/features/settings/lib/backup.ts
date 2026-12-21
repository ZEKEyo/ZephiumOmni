import type { BackupOpened } from "$domain/browser-backup";

/** Zephium Omni: what the backup dialogs open to, choosing what to save or a
 *  backup native has already opened. */
export type BackupRequest =
  | { kind: "save" }
  | { kind: "restore"; opened: Extract<BackupOpened, { status: "opened" | "locked" }> };

/** What the rows say once the dialogs close. */
export type BackupNotice = "saved" | "unreadable";
