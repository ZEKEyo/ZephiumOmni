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
export function openToolbarMenu(
  anchor: DOMRect,
  rows: readonly ToolbarMenuRow[],
): Promise<boolean> {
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
  if (next.size === 0) return Promise.resolve(false);
  open = next;
  return commands
    .toolbarMenuPopup(entries, Math.max(0, anchor.left), Math.max(0, anchor.bottom))
    .catch(() => false);
}

/** A press on a menu's button this soon after the menu closed is the press
 *  that closed it. */
const CLOSING_PRESS_MS = 400;
let held: { key: string; open: boolean; closedAt: number } | null = null;

/** Zephium Omni: notes that the menu `key` names stays open until `closed`
 *  settles. Native menus answer once they close. */
export function holdMenu(key: string, closed: Promise<unknown>): void {
  const entry = { key, open: true, closedAt: 0 };
  held = entry;
  const settle = () => {
    entry.open = false;
    entry.closedAt = performance.now();
  };
  closed.then(settle, settle);
}

/** Zephium Omni: true when this press on the button that opens `key` is the
 *  one that just closed that menu. Windows hands the click that dismisses a
 *  native menu on to the window below, so without this a second press on
 *  the button would open its menu again instead of closing it. */
function pressClosesMenu(key: string): boolean {
  const entry = held;
  if (entry?.key !== key) return false;
  if (!entry.open && performance.now() - entry.closedAt > CLOSING_PRESS_MS) return false;
  held = null;
  return true;
}

/** Zephium Omni: opens the menu `key` names with `show`, or leaves it closed
 *  when this press is the one that closed it, as a browser's menu buttons
 *  toggle. */
export function toggleMenu(key: string, show: () => Promise<unknown> | null | undefined): void {
  if (pressClosesMenu(key)) return;
  const closed = show();
  if (closed) holdMenu(key, closed);
}

/** Zephium Omni: a 32×32 raster as a menu row's icon. */
export function menuIcon(image: ImageData | null | undefined): string | null {
  if (!image || image.width !== 32 || image.height !== 32) return null;
  let binary = "";
  for (const byte of image.data) binary += String.fromCharCode(byte);
  return btoa(binary);
}

const drawn = new Map<string, string | null>();

/** A 32×32 icon drawn once in a neutral grey that reads on light and dark
 *  menus alike. Null where there is no canvas to draw it on. */
function drawnIcon(name: string, draw: (context: CanvasRenderingContext2D) => void): string | null {
  if (drawn.has(name)) return drawn.get(name) ?? null;
  let icon: string | null = null;
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 32;
    canvas.height = 32;
    const context = canvas.getContext("2d");
    if (context) {
      context.fillStyle = "#8a8f98";
      context.strokeStyle = "#8a8f98";
      context.lineWidth = 2.5;
      draw(context);
      icon = menuIcon(context.getImageData(0, 0, 32, 32));
    }
  } catch {
    icon = null;
  }
  drawn.set(name, icon);
  return icon;
}

/** Zephium Omni: a folder, for menu rows that open one. */
export function folderMenuIcon(): string | null {
  return drawnIcon("folder", (context) => {
    context.beginPath();
    context.roundRect(3, 6, 12, 6, 2);
    context.fill();
    context.beginPath();
    context.roundRect(3, 9, 26, 18, 3);
    context.fill();
  });
}

/** Zephium Omni: a globe, for a page whose site's icon has not arrived. */
export function pageMenuIcon(): string | null {
  return drawnIcon("page", (context) => {
    context.beginPath();
    context.arc(16, 16, 12, 0, Math.PI * 2);
    context.stroke();
    context.beginPath();
    context.ellipse(16, 16, 5, 12, 0, 0, Math.PI * 2);
    context.stroke();
    context.beginPath();
    context.moveTo(4, 16);
    context.lineTo(28, 16);
    context.stroke();
  });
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
