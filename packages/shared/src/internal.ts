/** Internal helpers for mappers — not part of the public API. */

import type { InventoryItem } from '@rca/types';

export function formatFullName(first: string, last: string): string {
  return `${first.trim()} ${last.trim()}`.replace(/\s+/g, ' ').trim();
}

export function isLowStockSafe(item: Pick<InventoryItem, 'quantity' | 'minimum_stock'>): boolean {
  if (item.minimum_stock <= 0) return false;
  return item.quantity <= item.minimum_stock;
}
