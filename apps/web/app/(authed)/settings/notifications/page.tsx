import Link from 'next/link';
import { ArrowLeft, Bell } from 'lucide-react';
import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/feedback';
import { requireUser } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { NOTIFICATION_TYPES, type NotificationType } from '@rca/types';
import { NotificationPreferences } from './notification-preferences';

export const metadata = { title: 'Notification preferences' };

interface PreferenceRow {
  event_key: NotificationType;
  enabled: boolean;
}

export default async function NotificationPreferencesPage() {
  const user = await requireUser();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('notification_preferences')
    .select('event_key, enabled')
    .eq('user_id', user.id);

  const preferences = Object.fromEntries(
    ((data ?? []) as PreferenceRow[]).map((row) => [row.event_key, row.enabled]),
  ) as Partial<Record<NotificationType, boolean>>;
  const missingTable = error?.code === 'PGRST205' || error?.code === '42P01';

  return (
    <div className="space-y-5">
      <PageHeader
        title="Notification preferences"
        description="Choose which in-app updates appear in your notifications inbox. Required security alerts remain on."
        breadcrumb={[{ label: 'Settings', href: '/settings' }, { label: 'Notifications' }]}
        actions={<Link href="/notifications"><Button variant="outline" size="sm"><ArrowLeft className="h-4 w-4" aria-hidden /> Inbox</Button></Link>}
      />
      {error ? (
        <Card>
          <CardHeader><CardTitle>Preferences unavailable</CardTitle></CardHeader>
          <CardContent>
            <EmptyState
              icon={<Bell className="h-8 w-8" />}
              title={missingTable ? 'Notification preferences are not installed yet' : 'Could not load preferences'}
              description={missingTable ? 'The in-app delivery migration is pending approval and must be applied before preferences can be saved.' : error.message}
            />
          </CardContent>
        </Card>
      ) : (
        <NotificationPreferences initialPreferences={preferences} />
      )}
      <p className="text-xs text-muted-foreground">
        Preferences are private to your account. Current channels: in-app. Push, email, WhatsApp and SMS require separate RCA provider configuration.
      </p>
      <span className="sr-only">{NOTIFICATION_TYPES.length} notification event types</span>
    </div>
  );
}
