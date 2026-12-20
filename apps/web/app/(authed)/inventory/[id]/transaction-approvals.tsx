'use client';

import { CheckCircle2, XCircle } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/dialog';
import { INVENTORY_TRANSACTION_LABELS } from '@rca/shared';
import type { InventoryTransactionType } from '@rca/types';
import { approveTransactionAction, type ActionResult } from '../actions';

export interface PendingTransaction {
  id: string;
  type: string;
  quantity: number;
  notes: string | null;
}

/**
 * Approval queue shown on the item page (FR-05). The decision is made by a
 * server action that re-checks `inventory.approve`; the database additionally
 * guarantees only one approver can decide a given row.
 */
export function TransactionApprovals({ transactions }: { transactions: PendingTransaction[] }) {
  const router = useRouter();
  const [deciding, setDeciding] = useState<{
    id: string;
    decision: 'approve' | 'reject';
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const applyDecision = async () => {
    if (!deciding) return;
    setBusy(true);
    setError(null);

    const result: ActionResult = await approveTransactionAction(deciding.id, {
      decision: deciding.decision,
    });

    setBusy(false);

    if (!result.ok) {
      setError(result.error?.message ?? 'Could not save the decision.');
      setDeciding(null);
      return;
    }

    setDeciding(null);
    router.refresh();
  };

  return (
    <div
      role="region"
      aria-label="Pending approvals"
      className="rounded-lg border border-warning-border bg-warning-bg p-4"
    >
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-warning">
            {transactions.length} movement{transactions.length === 1 ? '' : 's'} awaiting approval
          </p>
          <p className="text-xs text-muted-foreground">
            Approved movements update stock immediately; rejected ones stay in the history.
          </p>
        </div>
      </div>

      {error && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {error}
        </p>
      )}

      <ul className="mt-3 space-y-2">
        {transactions.map((transaction) => (
          <li
            key={transaction.id}
            className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-warning-border bg-surface px-3 py-2"
          >
            <span className="text-sm">
              <span className="font-medium">
                {INVENTORY_TRANSACTION_LABELS[transaction.type as InventoryTransactionType] ??
                  transaction.type}
              </span>{' '}
              · {transaction.quantity} unit{transaction.quantity === 1 ? '' : 's'}
              {transaction.notes && (
                <span className="block max-w-[46ch] truncate text-xs text-muted-foreground">
                  {transaction.notes}
                </span>
              )}
            </span>
            <span className="flex gap-2">
              <Button
                size="sm"
                onClick={() => setDeciding({ id: transaction.id, decision: 'approve' })}
              >
                <CheckCircle2 className="h-4 w-4" aria-hidden />
                Approve
              </Button>
              <Button
                size="sm"
                variant="destructive"
                onClick={() => setDeciding({ id: transaction.id, decision: 'reject' })}
              >
                <XCircle className="h-4 w-4" aria-hidden />
                Reject
              </Button>
            </span>
          </li>
        ))}
      </ul>

      <ConfirmDialog
        open={deciding !== null}
        onClose={() => setDeciding(null)}
        onConfirm={applyDecision}
        title={deciding?.decision === 'reject' ? 'Reject this movement?' : 'Approve this movement?'}
        message={
          deciding?.decision === 'reject'
            ? 'The stock level will not change and the movement stays in the history as rejected.'
            : 'The item quantity will be updated immediately and the movement becomes immutable.'
        }
        confirmLabel={deciding?.decision === 'reject' ? 'Reject' : 'Approve'}
        destructive={deciding?.decision === 'reject'}
        loading={busy}
      />
    </div>
  );
}
