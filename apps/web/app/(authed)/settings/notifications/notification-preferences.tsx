'use client';

import { useState } from 'react';
import { Bell, CheckCircle2, Mail, MessageCircle, Smartphone, Volume2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { setNotificationPreferenceAction } from '../../notifications/actions';
import { NOTIFICATION_TYPE_LABELS } from '@rca/shared';
import type { NotificationType } from '@rca/types';

const GROUPS: Array<{ title: string; types: NotificationType[] }> = [
  { title: 'Tasks & activities', types: ['task_assigned', 'task_status_changed', 'task_due_soon', 'task_overdue', 'task_approved', 'task_rejected'] },
  { title: 'Inventory', types: ['inventory_low_stock', 'inventory_transaction', 'inventory_request_submitted', 'inventory_request_approved', 'inventory_request_rejected'] },
  { title: 'Documents & signatures', types: ['document_review_required', 'document_changes_requested', 'document_rejected', 'document_signed', 'document_issued', 'document_revoked'] },
  { title: 'Staff, events & communication', types: ['staff_profile_created', 'staff_profile_updated', 'event_created', 'event_updated', 'announcement', 'connect_message', 'communication_message', 'maintenance_update', 'system', 'security_alert'] },
];

const MANDATORY = new Set<NotificationType>(['task_overdue', 'document_revoked', 'security_alert']);

const CHANNELS = [
  { id: 'in-app', label: 'In-app', icon: Bell, available: true },
  { id: 'push', label: 'Browser / mobile push', icon: Smartphone, available: false },
  { id: 'email', label: 'Email', icon: Mail, available: false },
  { id: 'whatsapp', label: 'WhatsApp', icon: MessageCircle, available: false },
  { id: 'sms', label: 'SMS', icon: Volume2, available: false },
] as const;

export function NotificationPreferences({
  initialPreferences,
}: {
  initialPreferences: Partial<Record<NotificationType, boolean>>;
}) {
  const [preferences, setPreferences] = useState(initialPreferences);
  const [pending, setPending] = useState<NotificationType | null>(null);
  const [error, setError] = useState<string | null>(null);

  const toggle = async (eventKey: NotificationType) => {
    if (MANDATORY.has(eventKey) || pending) return;
    const enabled = preferences[eventKey] === false;
    setPending(eventKey);
    setError(null);
    const result = await setNotificationPreferenceAction({ eventKey, enabled });
    if (result.ok) setPreferences((current) => ({ ...current, [eventKey]: enabled }));
    else setError(result.error ?? 'Could not save this preference.');
    setPending(null);
  };

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader>
          <CardTitle>Delivery channels</CardTitle>
          <CardDescription>In-app delivery is active. External channels remain unavailable until RCA configures and approves a provider.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
          {CHANNELS.map(({ id, label, icon: Icon, available }) => (
            <div key={id} className="flex items-center gap-2 rounded-md border border-border px-3 py-2">
              <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
              <span className="min-w-0 flex-1 text-sm">{label}</span>
              <Badge variant={available ? 'success' : 'outline'}>{available ? 'Active' : 'Not configured'}</Badge>
            </div>
          ))}
        </CardContent>
      </Card>

      {error && <p role="alert" className="rounded-md border border-destructive-border bg-destructive-bg px-3 py-2 text-sm text-destructive">{error}</p>}

      {GROUPS.map((group) => (
        <Card key={group.title}>
          <CardHeader><CardTitle className="text-base">{group.title}</CardTitle></CardHeader>
          <CardContent className="divide-y divide-border p-0">
            {group.types.map((type) => {
              const mandatory = MANDATORY.has(type);
              const enabled = preferences[type] !== false;
              return (
                <div key={type} className="flex min-h-14 items-center gap-3 px-4 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">{NOTIFICATION_TYPE_LABELS[type]}</p>
                    {mandatory && <p className="flex items-center gap-1 text-xs text-muted-foreground"><CheckCircle2 className="h-3 w-3" aria-hidden /> Required security/policy alert</p>}
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={enabled}
                    aria-label={`${NOTIFICATION_TYPE_LABELS[type]} in-app notification`}
                    disabled={mandatory || pending !== null}
                    onClick={() => void toggle(type)}
                    className={`focus-ring relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-70 ${enabled ? 'bg-primary' : 'bg-muted-foreground/30'}`}
                  >
                    <span className={`h-4 w-4 rounded-full bg-white transition-transform ${enabled ? 'translate-x-6' : 'translate-x-1'}`} />
                  </button>
                </div>
              );
            })}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
