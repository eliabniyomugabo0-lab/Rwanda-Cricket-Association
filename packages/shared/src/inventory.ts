/**
 * Inventory business rules (FR-05).
 */

import type { InventoryItem, InventoryTransactionType } from '@rca/types';
import { STOCK_DECREASING_TRANSACTION_TYPES } from './constants';

/** Does this transaction type consume stock? */
export function isStockDecreasing(type: InventoryTransactionType): boolean {
  return STOCK_DECREASING_TRANSACTION_TYPES.includes(type);
}

/** Quantity delta implied by a transaction (negative when stock leaves). */
export function transactionDelta(
  type: InventoryTransactionType,
  quantity: number,
): number {
  return isStockDecreasing(type) ? -Math.abs(quantity) : Math.abs(quantity);
}

/** An item is "low stock" when it has hit its reorder threshold. */
export function isLowStock(item: Pick<InventoryItem, 'quantity' | 'minimum_stock'>): boolean {
  if (item.minimum_stock <= 0) return false;
  return item.quantity <= item.minimum_stock;
}

/** Stock that would remain after applying a proposed transaction. */
export function projectedQuantity(
  current: number,
  type: InventoryTransactionType,
  quantity: number,
): number {
  return current + transactionDelta(type, quantity);
}

/**
 * Whether a proposed transaction would drive stock below zero.
 * The database enforces this too (FOR UPDATE + CHECK); this helper gives
 * immediate form-level feedback.
 */
export function wouldGoNegative(
  current: number,
  type: InventoryTransactionType,
  quantity: number,
): boolean {
  return projectedQuantity(current, type, quantity) < 0;
}

/** Approval is mandatory for adjustments and disposals. */
export function requiresApprovalByDefault(type: InventoryTransactionType): boolean {
  return type === 'adjustment' || type === 'disposal';
}
