import Link from 'next/link';
import { ArrowDownLeft, ArrowUpRight, Mail, Plus } from 'lucide-react';
import { PageHeader } from '@/components/shared/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/feedback';
import { requirePagePermission, hasPermission } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { formatRelativeTime } from '@rca/shared';

export const metadata = { title: 'Communication Center' };

type MessageRow = {
  id: string;
  sender_id: string;
  subject: string;
  body: string;
  priority: 'low' | 'normal' | 'high' | 'critical';
  sent_at: string;
  sender: { first_name: string; last_name: string } | null;
};

type RecipientRow = { message_id: string; user_id: string; read_at: string | null };

const priorityVariant = (priority: MessageRow['priority']) => {
  if (priority === 'critical') return 'danger';
  if (priority === 'high') return 'warning';
  if (priority === 'low') return 'outline';
  return 'secondary';
};

export default async function CommunicationCenterPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const user = await requirePagePermission('communication.view');
  const params = await searchParams;
  const tab = params.tab === 'sent' ? 'sent' : 'inbox';
  const supabase = await createClient();

  const [
    { count: inboxCount, error: inboxCountError },
    { count: unreadCount, error: unreadCountError },
    { count: sentCount, error: sentCountError },
    { data: messageRows, error: messagesError },
  ] = await Promise.all([
    supabase.from('communication_recipients').select('message_id', { count: 'exact', head: true }).eq('user_id', user.id),
    supabase.from('communication_recipients').select('message_id', { count: 'exact', head: true }).eq('user_id', user.id).is('read_at', null),
    supabase.from('communication_messages').select('id', { count: 'exact', head: true }).eq('sender_id', user.id),
    supabase
      .from('communication_messages')
      .select('id, sender_id, subject, body, priority, sent_at, sender:profiles!communication_messages_sender_id_fkey(first_name, last_name)')
      .order('sent_at', { ascending: false })
      .limit(100),
  ]);

  const countError = inboxCountError ?? unreadCountError ?? sentCountError;
  if (countError || messagesError) {
    const error = countError ?? messagesError;
    return (
      <div className="space-y-6">
        <PageHeader title="Communication Center" />
        <EmptyState title="Messages are unavailable" description={error?.message ?? 'Could not load messages.'} />
      </div>
    );
  }

  const messages = ((messageRows ?? []) as unknown as MessageRow[]).filter((message) =>
    tab === 'sent' ? message.sender_id === user.id : message.sender_id !== user.id,
  );
  const messageIds = messages.map((message) => message.id);
  const { data: recipientRows, error: recipientsError } = messageIds.length
    ? await supabase
        .from('communication_recipients')
        .select('message_id, user_id, read_at')
        .in('message_id', messageIds)
    : { data: [], error: null };

  if (recipientsError) {
    return (
      <div className="space-y-6">
        <PageHeader title="Communication Center" />
        <EmptyState title="Message delivery status is unavailable" description={recipientsError.message} />
      </div>
    );
  }

  const recipientMap = new Map<string, RecipientRow[]>();
  for (const recipient of (recipientRows ?? []) as RecipientRow[]) {
    recipientMap.set(recipient.message_id, [...(recipientMap.get(recipient.message_id) ?? []), recipient]);
  }

  const canCompose = hasPermission(user.profile, 'communication.create');
  const tabs = [
    { id: 'inbox', label: `Inbox (${inboxCount ?? 0})`, icon: ArrowDownLeft },
    { id: 'sent', label: `Sent (${sentCount ?? 0})`, icon: ArrowUpRight },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Communication Center"
        description="Private website messages are separate from system notifications and RCA Connect."
        actions={canCompose ? (
          <Link href="/communications/new">
            <Button><Plus className="h-4 w-4" aria-hidden /> Compose message</Button>
          </Link>
        ) : undefined}
      />

      <div className="grid gap-4 sm:grid-cols-3">
        {[
          { label: 'Inbox', value: inboxCount ?? 0, icon: Mail },
          { label: 'Unread', value: unreadCount ?? 0, icon: ArrowDownLeft },
          { label: 'Sent', value: sentCount ?? 0, icon: ArrowUpRight },
        ].map(({ label, value, icon: Icon }) => (
          <Card key={label}>
            <CardContent className="flex items-center justify-between p-5">
              <div><p className="text-sm text-muted-foreground">{label}</p><p className="mt-1 text-2xl font-bold tabular-nums">{value}</p></div>
              <Icon className="h-5 w-5 text-primary" aria-hidden />
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="flex gap-2 border-b border-border" role="tablist" aria-label="Message folders">
        {tabs.map(({ id, label, icon: Icon }) => (
          <Link
            key={id}
            href={`/communications?tab=${id}`}
            role="tab"
            aria-selected={tab === id}
            className={`inline-flex items-center gap-2 border-b-2 px-3 py-2 text-sm font-medium ${tab === id ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'}`}
          >
            <Icon className="h-4 w-4" aria-hidden /> {label}
          </Link>
        ))}
      </div>

      {messages.length === 0 ? (
        <Card><CardContent className="p-6"><EmptyState icon={<Mail className="h-8 w-8" aria-hidden />} title={tab === 'sent' ? 'No sent messages yet' : 'Your inbox is empty'} description={tab === 'sent' ? 'Messages you send will appear here.' : 'Messages addressed to you will appear here.'} /></CardContent></Card>
      ) : (
        <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
          {messages.map((message) => {
            const relatedRecipients = recipientMap.get(message.id) ?? [];
            const read = relatedRecipients.find((recipient) => recipient.user_id === user.id)?.read_at;
            const senderName = message.sender
              ? `${message.sender.first_name} ${message.sender.last_name}`.trim()
              : 'RCA staff';
            const preview = message.body.replace(/\s+/g, ' ').trim();
            return (
              <Link
                key={message.id}
                href={`/communications/${message.id}`}
                className="block p-4 transition-colors hover:bg-surface-raised focus-ring"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 font-semibold">
                      <span className="truncate">{message.subject}</span>
                      {tab === 'inbox' && !read && <Badge variant="info">Unread</Badge>}
                    </p>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {tab === 'sent' ? `${relatedRecipients.length} recipient${relatedRecipients.length === 1 ? '' : 's'}` : `From ${senderName}`}
                      {' · '}{formatRelativeTime(message.sent_at)}
                    </p>
                    <p className="mt-2 line-clamp-2 text-sm text-muted-foreground">{preview}</p>
                  </div>
                  <Badge variant={priorityVariant(message.priority)}>{message.priority}</Badge>
                </div>
              </Link>
            );
          })}
        </div>
      )}
      {messages.length === 100 && <p className="text-xs text-muted-foreground">Showing the 100 most recent messages.</p>}
    </div>
  );
}
