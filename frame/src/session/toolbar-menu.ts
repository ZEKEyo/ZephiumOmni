import { commands } from "$shared/ipc/bindings";

/** Zephium Omni: one row of a menu the toolbar opens, or a rule between rows. */
export type ToolbarMenuRow =
  | {
      label: string;
      /** 32×32 RGBA, base64, as an extension's action already holds it. */
      icon?: string | null;
      enabled?: boolean;
      /** A check mark beside the row, set or not. */
      checked?: boolean;
      /** Neighbouring rows naming the same submenu open from one row of
       *  that name. */
      submenu?: string;
      choose: () => void;
    }
  | "separator";

/** Native relays the chosen row as this, followed by the row's id. */
const CHOSEN = "toolbar.menu=";
/** As many rows as native draws. */
const MAX_ROWS = 64;

let generation = 0;
let open = new Map<string, () => void>();

/**
 * Opens a native menu under `anchor`. Pages are native views above the
 * frame, so a menu drawn by the frame would fall behind them; a native one
 * stands over everything. Each row's id carries the menu's generation, so a
 * choice relayed from an older menu is never taken for a row of this one.
 */
export function openToolbarMenu(anchor: DOMRect, rows: readonly ToolbarMenuRow[]): void {
  const menu = ++generation;
  const next = new Map<string, () => void>();
  const entries = rows.slice(0, MAX_ROWS).map((row, index) => {
    if (row === "separator")
      return { id: "", label: "", icon: null, enabled: false, checked: null, submenu: null };
    const id = `${menu}.${index}`;
    next.set(id, row.choose);
    return {
      id,
      label: row.label,
      icon: row.icon ?? null,
      enabled: row.enabled ?? true,
      checked: row.checked ?? null,
      submenu: row.submenu ?? null,
    };
  });
  if (next.size === 0) return;
  open = next;
  void commands
    .toolbarMenuPopup(entries, Math.max(0, anchor.left), Math.max(0, anchor.bottom))
    .catch(() => false);
}

/** Runs the row a relayed command names. False when it names none of the
 *  latest menu's rows. */
export function chooseToolbarRow(command: string): boolean {
  if (!command.startsWith(CHOSEN)) return false;
  const choose = open.get(command.slice(CHOSEN.length));
  if (!choose) return false;
  open = new Map();
  choose();
  return true;
}
