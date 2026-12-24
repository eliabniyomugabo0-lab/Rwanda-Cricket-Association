'use client';

import { useState, useTransition } from 'react';
import { Button } from '@/components/ui/button';
import { markWebsiteMessageReadAction } from '../actions';

export function MarkReadButton({ messageId }: { messageId: string }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="space-y-2">
      <Button
        type="button"
        variant="outline"
        disabled={pending}
        onClick={() => {
          setError(null);
          startTransition(async () => {
            const result = await markWebsiteMessageReadAction(messageId);
            if (!result.ok) setError(result.error ?? 'Could not mark the message as read.');
          });
        }}
      >
        {pending ? 'Updating…' : 'Mark as read'}
      </Button>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </div>
  );
}
