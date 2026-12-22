'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input, Select, Textarea } from '@/components/ui/input';
import { Field } from '@/components/ui/label';
import { createStockRequestAction } from './actions';

export interface StockRequestItemOption {
  id: string;
  name: string;
  code: string;
  unit: string;
  quantity: number;
}

interface RequestLine {
  key: number;
  itemId: string;
  quantity: number;
}

export function StockRequestForm({ items }: { items: StockRequestItemOption[] }) {
  const router = useRouter();
  const [purpose, setPurpose] = useState('');
  const [neededBy, setNeededBy] = useState('');
  const [lines, setLines] = useState<RequestLine[]>([{ key: 0, itemId: items[0]?.id ?? '', quantity: 1 }]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const nextKey = lines.reduce((value, line) => Math.max(value, line.key), -1) + 1;

  const addLine = () => setLines((current) => [...current, { key: nextKey, itemId: '', quantity: 1 }]);
  const updateLine = (key: number, patch: Partial<RequestLine>) =>
    setLines((current) => current.map((line) => line.key === key ? { ...line, ...patch } : line));

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    const result = await createStockRequestAction({
      purpose,
      neededBy,
      items: lines.map(({ itemId, quantity }) => ({ itemId, quantity })),
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.error?.message ?? 'Could not submit the request.');
      return;
    }
    setPurpose('');
    setNeededBy('');
    setLines([{ key: 0, itemId: items[0]?.id ?? '', quantity: 1 }]);
    setMessage(`Request ${result.data?.id ?? ''} was submitted for approval.`);
    router.refresh();
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      {error && (
        <p role="alert" className="flex items-start gap-2 rounded-md border border-destructive-border bg-destructive-bg px-3 py-2 text-sm text-destructive">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />{error}
        </p>
      )}
      {message && <p role="status" className="rounded-md border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-800">{message}</p>}
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">No active items are available to request.</p>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="stockRequestPurpose" label="Purpose" required>
              <Textarea id="stockRequestPurpose" rows={2} maxLength={2000} value={purpose} onChange={(event) => setPurpose(event.target.value)} required />
            </Field>
            <Field id="stockRequestNeededBy" label="Needed by (optional)">
              <Input id="stockRequestNeededBy" type="date" value={neededBy} onChange={(event) => setNeededBy(event.target.value)} />
            </Field>
          </div>
          <div className="space-y-3">
            {lines.map((line) => {
              const selected = items.find((item) => item.id === line.itemId);
              return (
                <div key={line.key} className="grid gap-3 rounded-md border border-border p-3 sm:grid-cols-[minmax(0,1fr)_8rem_auto] sm:items-end">
                  <Field id={`request-item-${line.key}`} label="Item" required>
                    <Select
                      id={`request-item-${line.key}`}
                      value={line.itemId}
                      onChange={(event) => updateLine(line.key, { itemId: event.target.value })}
                      required
                    >
                      <option value="">Choose inventory item</option>
                      {items.map((item) => <option key={item.id} value={item.id}>{item.code} · {item.name}</option>)}
                    </Select>
                    {selected && <span className="text-xs text-muted-foreground">Available: {selected.quantity} {selected.unit}</span>}
                  </Field>
                  <Field id={`request-quantity-${line.key}`} label="Quantity" required>
                    <Input
                      id={`request-quantity-${line.key}`}
                      type="number"
                      min={1}
                      max={100000}
                      step={1}
                      value={line.quantity}
                      onChange={(event) => updateLine(line.key, { quantity: Number(event.target.value) })}
                      required
                    />
                  </Field>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="Remove item line"
                    title="Remove item line"
                    disabled={lines.length === 1}
                    onClick={() => setLines((current) => current.filter((entry) => entry.key !== line.key))}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden />
                  </Button>
                </div>
              );
            })}
            <Button type="button" variant="outline" size="sm" onClick={addLine}>
              <Plus className="h-4 w-4" aria-hidden /> Add another item
            </Button>
          </div>
          <div className="flex justify-end">
            <Button type="submit" loading={busy} disabled={items.length === 0}>Submit for approval</Button>
          </div>
        </>
      )}
    </form>
  );
}
