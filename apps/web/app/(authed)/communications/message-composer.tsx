'use client';

import { useMemo, useRef, useState, useTransition, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { sendWebsiteMessageAction } from './actions';

export interface RecipientOption {
  id: string;
  name: string;
  position: string | null;
}

export function MessageComposer({
  recipients,
  canSendBulk,
}: {
  recipients: RecipientOption[];
  canSendBulk: boolean;
}) {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [priority, setPriority] = useState<'low' | 'normal' | 'high' | 'critical'>('normal');
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const idempotencyKey = useRef<string | null>(null);

  const filteredRecipients = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return recipients.filter((recipient) =>
      !needle || `${recipient.name} ${recipient.position ?? ''}`.toLowerCase().includes(needle),
    );
  }, [query, recipients]);

  const toggleRecipient = (id: string) => {
    setSelectedIds((current) => {
      if (current.includes(id)) return current.filter((value) => value !== id);
      if (!canSendBulk && current.length > 0) return current;
      return [...current, id];
    });
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    const requestKey = idempotencyKey.current ?? crypto.randomUUID();
    idempotencyKey.current = requestKey;

    startTransition(async () => {
      const result = await sendWebsiteMessageAction({
        subject,
        body,
        recipientIds: selectedIds,
        priority,
        idempotencyKey: requestKey,
      });
      if (!result.ok || !result.id) {
        setError(result.error ?? 'Could not send the message.');
        return;
      }
      router.push(`/communications/${result.id}`);
      router.refresh();
    });
  };

  return (
    <form onSubmit={submit} className="space-y-6">
      {error && (
        <p role="alert" className="rounded-md border border-destructive-border bg-destructive-bg px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Recipients</CardTitle>
          <CardDescription>
            Select active RCA staff. Multi-recipient messages require bulk-send permission.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <Input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search staff"
            aria-label="Search staff recipients"
          />
          <div className="max-h-72 divide-y divide-border overflow-y-auto rounded-md border border-border">
            {filteredRecipients.length === 0 ? (
              <p className="p-4 text-sm text-muted-foreground">No eligible staff match.</p>
            ) : filteredRecipients.map((recipient) => {
              const checked = selectedIds.includes(recipient.id);
              const disabled = !canSendBulk && selectedIds.length > 0 && !checked;
              return (
                <label key={recipient.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={disabled || isPending}
                    onChange={() => toggleRecipient(recipient.id)}
                    className="h-4 w-4 accent-primary"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{recipient.name}</span>
                    {recipient.position && <span className="block text-xs text-muted-foreground">{recipient.position}</span>}
                  </span>
                </label>
              );
            })}
          </div>
          <p className="text-xs text-muted-foreground" aria-live="polite">
            {selectedIds.length} recipient{selectedIds.length === 1 ? '' : 's'} selected
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Message</CardTitle>
          <CardDescription>This message will be delivered to the recipients’ secure RCA website inbox.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <label className="block space-y-1 text-sm font-medium">
            <span>Subject</span>
            <Input required maxLength={200} value={subject} onChange={(event) => setSubject(event.target.value)} />
          </label>
          <label className="block space-y-1 text-sm font-medium">
            <span>Message</span>
            <textarea
              required
              maxLength={5000}
              rows={8}
              value={body}
              onChange={(event) => setBody(event.target.value)}
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-ring"
            />
            <span className="block text-right text-xs font-normal text-muted-foreground">{body.length}/5000</span>
          </label>
          <label className="block max-w-xs space-y-1 text-sm font-medium">
            <span>Priority</span>
            <select
              value={priority}
              onChange={(event) => setPriority(event.target.value as typeof priority)}
              className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-ring"
            >
              <option value="low">Low</option>
              <option value="normal">Normal</option>
              <option value="high">High</option>
              <option value="critical">Critical</option>
            </select>
          </label>
        </CardContent>
      </Card>

      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={isPending || selectedIds.length === 0}>
          {isPending ? 'Sending…' : 'Send website message'}
        </Button>
        <Button type="button" variant="outline" onClick={() => router.push('/communications')}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
