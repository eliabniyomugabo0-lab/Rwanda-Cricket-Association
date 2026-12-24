import { notFound } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { PageHeader } from '@/components/shared/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { requirePagePermission } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { formatDateTime } from '@rca/shared';
import { MarkReadButton } from './mark-read-button';

export const metadata = { title: 'Website message' };

type MessageDetail = {
  id: string;
  sender_id: string;
  subject: string;
  body: string;
  priority: 'low' | 'normal' | 'high' | 'critical';
  sent_at: string;
  sender: { first_name: string; last_name: string; position: string | null } | null;
};

type RecipientDetail = {
  user_id: string;
  read_at: string | null;
  recipient: { first_name: string; last_name: string; position: string | null } | null;
};

const priorityVariant = (priority: MessageDetail['priority']) => {
  if (priority === 'critical') return 'danger';
  if (priority === 'high') return 'warning';
  if (priority === 'low') return 'outline';
  return 'secondary';
};

export default async function CommunicationMessagePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requirePagePermission('communication.view');
  const { id } = await params;
  const supabase = await createClient();
  const [{ data: messageData }, { data: recipientData, error: recipientError }] = await Promise.all([
    supabase
      .from('communication_messages')
      .select('id, sender_id, subject, body, priority, sent_at, sender:profiles!communication_messages_sender_id_fkey(first_name, last_name, position)')
      .eq('id', id)
      .maybeSingle(),
    supabase
      .from('communication_recipients')
      .select('user_id, read_at, recipient:profiles!communication_recipients_user_id_fkey(first_name, last_name, position)')
      .eq('message_id', id),
  ]);

  if (!messageData) notFound();
  if (recipientError) {
    return (
      <div className="space-y-6">
        <PageHeader title="Website message" />
        <Card><CardContent className="p-6"><p role="alert" className="text-sm text-destructive">{recipientError.message}</p></CardContent></Card>
      </div>
    );
  }

  const message = messageData as unknown as MessageDetail;
  const recipients = (recipientData ?? []) as unknown as RecipientDetail[];
  const isRecipient = recipients.some((recipient) => recipient.user_id === user.id);
  const myReceipt = recipients.find((recipient) => recipient.user_id === user.id);
  const senderName = message.sender
    ? `${message.sender.first_name} ${message.sender.last_name}`.trim()
    : 'RCA staff';

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        title={message.subject}
        description="Secure website message"
        breadcrumb={[{ label: 'Communication Center', href: '/communications' }]}
        actions={<Link href="/communications"><Button variant="outline"><ArrowLeft className="h-4 w-4" aria-hidden /> Back to messages</Button></Link>}
      />

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle>{message.subject}</CardTitle>
              <CardDescription className="mt-1">
                From {senderName}{message.sender?.position ? ` · ${message.sender.position}` : ''} · {formatDateTime(message.sent_at)}
              </CardDescription>
            </div>
            <Badge variant={priorityVariant(message.priority)}>{message.priority} priority</Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-5">
          <p className="whitespace-pre-wrap break-words text-sm leading-7">{message.body}</p>
          {isRecipient && !myReceipt?.read_at && <MarkReadButton messageId={message.id} />}
          {isRecipient && myReceipt?.read_at && (
            <p className="text-xs text-muted-foreground">Read {formatDateTime(myReceipt.read_at)}</p>
          )}
        </CardContent>
      </Card>

      {message.sender_id === user.id && (
        <Card>
          <CardHeader>
            <CardTitle>Recipients</CardTitle>
            <CardDescription>Read status reflects this secure website inbox only.</CardDescription>
          </CardHeader>
          <CardContent>
            {recipients.length === 0 ? <p className="text-sm text-muted-foreground">No recipients recorded.</p> : (
              <ul className="divide-y divide-border">
                {recipients.map((recipient) => (
                  <li key={recipient.user_id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                    <span>
                      {recipient.recipient
                        ? `${recipient.recipient.first_name} ${recipient.recipient.last_name}`.trim()
                        : 'RCA staff'}
                      {recipient.recipient?.position ? ` · ${recipient.recipient.position}` : ''}
                    </span>
                    <Badge variant={recipient.read_at ? 'success' : 'outline'}>
                      {recipient.read_at ? 'Read' : 'Unread'}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
