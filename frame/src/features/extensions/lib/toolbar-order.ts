import { preferences } from "$domain/preferences";

/** Installation identities in toolbar order, saved by dragging a pin. */
export const TOOLBAR_ORDER_KEY = "ui.extension-order";

/**
 * Sorts installations by their saved toolbar slot. Ones without a slot, such
 * as a newly pinned extension, follow in their existing order.
 */
export function inToolbarOrder<T>(items: readonly T[], installId: (item: T) => string): T[] {
  const slots = new Map(
    preferences
      .value(TOOLBAR_ORDER_KEY)
      .split(",")
      .map((id, index) => [id, index]),
  );
  const slot = (item: T) => slots.get(installId(item)) ?? slots.size;
  return items.toSorted((a, b) => slot(a) - slot(b));
}
