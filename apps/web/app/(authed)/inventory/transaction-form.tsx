'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { AlertTriangle } from 'lucide-react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import type { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Input, Select, Textarea } from '@/components/ui/input';
import { Field, Label } from '@/components/ui/label';
import {
  cn,
  formatFullName,
  formatNumber,
  INVENTORY_TRANSACTION_LABELS,
  projectedQuantity,
  requiresApprovalByDefault,
  wouldGoNegative,
} from '@rca/shared';
import {
  INVENTORY_CONDITIONS,
  INVENTORY_TRANSACTION_TYPES,
  type InventoryCondition,
  type InventoryTransactionType,
} from '@rca/types';
import { createTransactionSchema, type CreateTransactionInput } from '@rca/validation';
import { createTransactionAction, type ActionResult } from './actions';

export interface TransactionItemOption {
  id: string;
  name: string;
  code: string;
  quantity: number;
  unit: string;
  condition: InventoryCondition;
}

export interface RecipientOption {
  id: string;
  first_name: string;
  last_name: string;
}

/**
 * Record a stock movement (FR-05). The item list supplies the live quantity
 * so the form can project the resulting balance before anything is written;
 * the server repeats the check against fresh data.
 */
export function TransactionForm({
  items,
  recipients,
  defaultItemId,
  onDone,
  onCancel,
}: {
  items: TransactionItemOption[];
  recipients: RecipientOption[];
  defaultItemId?: string;
  onDone?: () => void;
  onCancel?: () => void;
}) {
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);
  const [serverDetails, setServerDetails] = useState<Record<string, string[]> | undefined>(
    undefined,
  );
  // Held outside the form: the schema accepts “no change” as `undefined`
  // only, so an empty select must never reach it as `''`.
  const [conditionAfter, setConditionAfter] = useState<InventoryCondition | undefined>(undefined);

  const form = useForm<z.input<typeof createTransactionSchema>, any, CreateTransactionInput>({
    resolver: zodResolver(createTransactionSchema),
    defaultValues: {
      itemId: defaultItemId || items[0]?.id || '',
      type: 'addition',
      quantity: 1,
      conditionAfter: undefined,
      conditionBefore: undefined,
      reference: '',
      notes: '',
      recipientId: '',
      requiresApproval: false,
    },
  });

  const type = useWatch({ control: form.control, name: 'type' });
  const itemId = useWatch({ control: form.control, name: 'itemId' });
  const quantity = useWatch({ control: form.control, name: 'quantity' });

  const selected = items.find((item) => item.id === itemId);
  const numericQuantity = Number(quantity) || 0;
  const projected = selected ? projectedQuantity(selected.quantity, type, numericQuantity) : null;
  const overdraw = selected ? wouldGoNegative(selected.quantity, type, numericQuantity) : false;
  const needsRecipient = type === 'issuance';

  /** Server-side field errors are merged over the client-side messages. */
  const errorFor = (key: string, client?: string): string | undefined =>
    client ?? serverDetails?.[key]?.[0];
  const hasError = (key: string, client?: unknown): boolean =>
    !!client || !!serverDetails?.[key];

  const onSubmit = async (values: CreateTransactionInput) => {
    if (items.length === 0) return;
    const result: ActionResult = await createTransactionAction({
      ...values,
      conditionAfter,
    });
    if (!result.ok) {
      setServerError(result.error?.message ?? 'Something went wrong.');
      setServerDetails(result.error?.details);
      return;
    }
    setServerError(null);
    setServerDetails(undefined);
    onDone?.();
    router.refresh();
  };

  const typeRegistration = form.register('type');

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="space-y-4">
      {serverError && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-md border border-destructive-border bg-destructive-bg px-3 py-2 text-sm text-destructive"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>{serverError}</span>
        </div>
      )}

      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No inventory items are available yet — create an item before recording a movement.
        </p>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              id="itemId"
              label="Item"
              error={errorFor('itemId', form.formState.errors.itemId?.message)}
              required
            >
              <Select
                id="itemId"
                invalid={hasError('itemId', form.formState.errors.itemId)}
                {...form.register('itemId')}
              >
                {items.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.code} — {item.name}
                  </option>
                ))}
              </Select>
            </Field>

            <Field
              id="type"
              label="Movement type"
              error={errorFor('type', form.formState.errors.type?.message)}
              required
            >
              <Select
                id="type"
                invalid={hasError('type', form.formState.errors.type)}
                {...typeRegistration}
                onChange={(event) => {
                  typeRegistration.onChange(event);
                  form.setValue(
                    'requiresApproval',
                    requiresApprovalByDefault(event.target.value as InventoryTransactionType),
                    { shouldValidate: true },
                  );
                }}
              >
                {INVENTORY_TRANSACTION_TYPES.filter((movementType) => movementType !== 'issuance').map((movementType) => (
                  <option key={movementType} value={movementType}>
                    {INVENTORY_TRANSACTION_LABELS[movementType]}
                  </option>
                ))}
              </Select>
            </Field>

            <Field
              id="quantity"
              label="Quantity"
              error={errorFor('quantity', form.formState.errors.quantity?.message)}
              required
            >
              <Input
                id="quantity"
                type="number"
                min={1}
                step={1}
                invalid={hasError('quantity', form.formState.errors.quantity)}
                {...form.register('quantity')}
              />
              {selected && projected !== null && (
                <p
                  className={cn(
                    'text-xs',
                    overdraw ? 'font-medium text-destructive' : 'text-muted-foreground',
                  )}
                >
                  {formatNumber(selected.quantity)} {selected.unit} available · after this
                  movement {formatNumber(projected)} {selected.unit}
                </p>
              )}
            </Field>

            <Field
              id="conditionAfter"
              label="Condition after"
              hint="Leave as “No change” unless the movement altered the condition"
              error={errorFor('conditionAfter', form.formState.errors.conditionAfter?.message)}
            >
              <Select
                id="conditionAfter"
                value={conditionAfter ?? ''}
                onChange={(event) =>
                  setConditionAfter(
                    (event.target.value || undefined) as InventoryCondition | undefined,
                  )
                }
              >
                <option value="">No change</option>
                {INVENTORY_CONDITIONS.map((condition) => (
                  <option key={condition} value={condition}>
                    {condition.charAt(0).toUpperCase() + condition.slice(1)}
                  </option>
                ))}
              </Select>
            </Field>

            <Field
              id="reference"
              label="Reference"
              hint="Docket, requisition or voucher number"
              error={errorFor('reference', form.formState.errors.reference?.message)}
            >
              <Input id="reference" placeholder="e.g. REQ-2026-014" {...form.register('reference')} />
            </Field>

            {needsRecipient && (
              <Field
                id="recipientId"
                label="Issued to"
                error={errorFor('recipientId', form.formState.errors.recipientId?.message)}
                required
              >
                <Select
                  id="recipientId"
                  invalid={hasError('recipientId', form.formState.errors.recipientId)}
                  {...form.register('recipientId')}
                >
                  <option value="">Select a recipient…</option>
                  {recipients.map((recipient) => (
                    <option key={recipient.id} value={recipient.id}>
                      {formatFullName(recipient.first_name, recipient.last_name)}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
          </div>

          <p className="rounded-md border border-primary/20 bg-primary/5 px-3 py-2 text-sm text-muted-foreground">
            Stock issues must be requested and approved before preparation.{' '}
            <Link href="/inventory/requests?new=1" className="font-medium text-primary underline underline-offset-2">
              Create a stock request
            </Link>
            .
          </p>

          <Field
            id="notes"
            label="Notes"
            error={errorFor('notes', form.formState.errors.notes?.message)}
            hint={type === 'adjustment' ? 'Adjustments must state a reason' : undefined}
          >
            <Textarea id="notes" rows={3} placeholder="Context for this movement" {...form.register('notes')} />
          </Field>

          {requiresApprovalByDefault(type) && (
            <div className="space-y-1.5">
              <Label htmlFor="requiresApproval" className="flex items-center gap-2">
                <input
                  id="requiresApproval"
                  type="checkbox"
                  className="h-4 w-4 rounded border-input accent-primary"
                  {...form.register('requiresApproval')}
                />
                Record as pending approval
              </Label>
              <p className="text-xs text-muted-foreground">
                Adjustments and disposals are held in the approval queue until an approver signs
                them off.
              </p>
            </div>
          )}
        </>
      )}

      <div className="flex justify-end gap-2 pt-2">
        {onCancel && (
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button type="submit" loading={form.formState.isSubmitting} disabled={items.length === 0}>
          Record movement
        </Button>
      </div>
    </form>
  );
}
