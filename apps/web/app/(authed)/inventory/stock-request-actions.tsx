'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';
import {
  cancelStockRequestAction,
  cancelPreparedStockIssueAction,
  confirmStockReceiptAction,
  decideStockRequestAction,
  prepareStockIssueAction,
  type ActionResult,
} from './actions';

export interface RequestLineRow {
  id: string;
  itemId: string;
  itemName: string;
  unit: string;
  requested: number;
  approved: number;
  fulfilled: number;
}

export interface PendingIssueRow {
  id: string;
  requestItemId: string;
  quantity: number;
  performedBy: string;
}

export function StockRequestActions({
  requestId,
  status,
  requesterId,
  recipientId,
  currentUserId,
  canApprove,
  canIssue,
  lines,
  pendingIssues,
}: {
  requestId: string;
  status: string;
  requesterId: string;
  recipientId: string;
  currentUserId: string;
  canApprove: boolean;
  canIssue: boolean;
  lines: RequestLineRow[];
  pendingIssues: PendingIssueRow[];
}) {
  const router = useRouter();
  const [approved, setApproved] = useState<Record<string, number>>(
    Object.fromEntries(lines.map((line) => [line.id, line.requested])),
  );
  const [issueQty, setIssueQty] = useState<Record<string, number>>({});
  const [notes, setNotes] = useState('');
  const [cancelReason, setCancelReason] = useState('');
  const [issueCancelReason, setIssueCancelReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (operation: () => Promise<ActionResult>) => {
    setBusy(true);
    setError(null);
    const result = await operation();
    setBusy(false);
    if (!result.ok) {
      setError(result.error?.message ?? 'Could not complete the request action.');
      return;
    }
    setNotes('');
    setCancelReason('');
    setIssueCancelReason('');
    router.refresh();
  };

  const openForIssue = ['approved', 'partially_approved', 'partially_fulfilled'].includes(status);
  const cancellable = requesterId === currentUserId && ['pending_approval', 'approved', 'partially_approved'].includes(status);
  const hasPendingReceipt = pendingIssues.length > 0 && recipientId === currentUserId;

  return (
    <div className="space-y-3 border-t border-border pt-3">
      {error && <p role="alert" className="rounded-md border border-destructive-border bg-destructive-bg px-3 py-2 text-sm text-destructive">{error}</p>}
      {canApprove && status === 'pending_approval' && requesterId !== currentUserId && (
        <div className="space-y-2">
          <p className="text-sm font-semibold">Approval quantities</p>
          {lines.map((line) => (
            <label key={line.id} className="grid grid-cols-[minmax(0,1fr)_6rem] items-center gap-2 text-sm">
              <span>{line.itemName} · requested {line.requested} {line.unit}</span>
              <Input
                aria-label={`Approve quantity for ${line.itemName}`}
                type="number"
                min={0}
                max={line.requested}
                value={approved[line.id] ?? 0}
                onChange={(event) => setApproved((current) => ({ ...current, [line.id]: Number(event.target.value) }))}
              />
            </label>
          ))}
          <Textarea rows={2} placeholder="Decision notes or rejection reason" value={notes} onChange={(event) => setNotes(event.target.value)} />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={busy} onClick={() => void run(() => decideStockRequestAction(requestId, {
              decision: 'approve',
              notes,
              approvedItems: lines.map((line) => ({ requestItemId: line.id, quantity: approved[line.id] ?? 0 })),
            }))}>Approve selected quantities</Button>
            <Button size="sm" variant="destructive" disabled={busy || notes.trim().length < 2} onClick={() => void run(() => decideStockRequestAction(requestId, {
              decision: 'reject', notes, approvedItems: [],
            }))}>Reject request</Button>
          </div>
        </div>
      )}

      {canIssue && openForIssue && (
        <div className="space-y-2">
          <p className="text-sm font-semibold">Prepare issue for recipient confirmation</p>
          {lines.filter((line) => line.approved > line.fulfilled).map((line) => (
            <div key={line.id} className="grid grid-cols-[minmax(0,1fr)_6rem_auto] items-center gap-2">
              <span className="truncate text-sm">{line.itemName} · {line.approved - line.fulfilled} {line.unit} approved remaining</span>
              <Input
                aria-label={`Issue quantity for ${line.itemName}`}
                type="number"
                min={1}
                max={line.approved - line.fulfilled}
                value={issueQty[line.id] ?? 1}
                onChange={(event) => setIssueQty((current) => ({ ...current, [line.id]: Number(event.target.value) }))}
              />
              <Button size="sm" variant="outline" disabled={busy} onClick={() => void run(() => prepareStockIssueAction({
                requestItemId: line.id,
                quantity: issueQty[line.id] ?? 1,
              }))}>Prepare</Button>
            </div>
          ))}
        </div>
      )}

      {hasPendingReceipt && (
        <div className="space-y-2">
          <p className="text-sm font-semibold">Confirm received stock</p>
          {pendingIssues.map((issue) => (
            <div key={issue.id} className="space-y-2 rounded-md bg-surface-raised px-3 py-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm">{issue.quantity} unit{issue.quantity === 1 ? '' : 's'} prepared for you</span>
                <Button size="sm" disabled={busy} onClick={() => void run(() => confirmStockReceiptAction(issue.id))}>Confirm receipt</Button>
              </div>
              {issue.performedBy === currentUserId && (
                <div className="flex flex-wrap gap-2">
                  <Input value={issueCancelReason} onChange={(event) => setIssueCancelReason(event.target.value)} placeholder="Reason to cancel prepared issue" aria-label="Reason to cancel prepared issue" />
                  <Button size="sm" variant="ghost" disabled={busy || issueCancelReason.trim().length < 2} onClick={() => void run(() => cancelPreparedStockIssueAction(issue.id, { reason: issueCancelReason }))}>Cancel preparation</Button>
                </div>
              )}
            </div>
          ))}
          <p className="text-xs text-muted-foreground">Stock is deducted only after you confirm receipt.</p>
        </div>
      )}

      {cancellable && (
        <div className="space-y-2">
          <label htmlFor={`cancel-${requestId}`} className="text-xs font-medium text-muted-foreground">Cancellation reason</label>
          <div className="flex flex-wrap gap-2">
            <Input id={`cancel-${requestId}`} className="min-w-52 flex-1" value={cancelReason} onChange={(event) => setCancelReason(event.target.value)} placeholder="Why are you cancelling?" />
            <Button size="sm" variant="ghost" disabled={busy || cancelReason.trim().length < 2} onClick={() => void run(() => cancelStockRequestAction(requestId, { reason: cancelReason }))}>Cancel request</Button>
          </div>
        </div>
      )}
    </div>
  );
}
