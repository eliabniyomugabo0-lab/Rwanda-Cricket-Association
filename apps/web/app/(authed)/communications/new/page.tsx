import { PageHeader } from '@/components/shared/page-header';
import { EmptyState } from '@/components/ui/feedback';
import { requirePermission, hasPermission } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { MessageComposer, type RecipientOption } from '../message-composer';

export const metadata = { title: 'Compose website message' };

export default async function NewCommunicationPage() {
  const user = await requirePermission('communication.create');
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('profiles')
    .select('id, first_name, last_name, position, role')
    .eq('status', 'active')
    .neq('role', 'external_user')
    .neq('id', user.id)
    .order('last_name', { ascending: true })
    .limit(200);

  if (error) {
    return (
      <div className="space-y-6">
        <PageHeader title="Compose website message" />
        <EmptyState title="Recipient directory unavailable" description={error.message} />
      </div>
    );
  }

  const recipients = ((data ?? []) as {
    id: string;
    first_name: string;
    last_name: string;
    position: string | null;
    role: string;
  }[]).map((recipient): RecipientOption => ({
    id: recipient.id,
    name: `${recipient.first_name} ${recipient.last_name}`.trim(),
    position: recipient.position,
  }));

  if (recipients.length === 0) {
    return (
      <div className="space-y-6">
        <PageHeader title="Compose website message" />
        <EmptyState title="No eligible recipients" description="There are no other active staff accounts to message." />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        title="Compose website message"
        description="Send a private, in-system message to active RCA staff."
        breadcrumb={[{ label: 'Communication Center', href: '/communications' }]}
      />
      <MessageComposer
        recipients={recipients}
        canSendBulk={hasPermission(user.profile, 'communication.send_bulk')}
      />
    </div>
  );
}
