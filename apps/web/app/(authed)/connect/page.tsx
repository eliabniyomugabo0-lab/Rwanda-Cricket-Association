import { MessagesSquare } from 'lucide-react';
import Link from 'next/link';
import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export const metadata = { title: 'RCA Connect' };

/**
 * RCA Connect placeholder (Communication Phase C6). The full internal
 * messaging module (direct messages, groups, department channels) is
 * sequenced after the notification engine (C1) — see
 * docs/communication-notifications-audit.md. Until then, official
 * communication uses Announcements and system notifications.
 */
export default function ConnectPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        title="RCA Connect"
        description="Internal communication for RCA staff and management."
      />

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <MessagesSquare className="h-5 w-5 text-primary" aria-hidden />
            Internal messaging is on its way
          </CardTitle>
          <CardDescription>
            Direct messages, team groups and department channels will live here. They are
            sequenced after the notification engine (Communication Phase C1) and the document
            signing rollout, so conversations inherit the same permissions and audit model.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
            <li>Private direct messages between staff members</li>
            <li>Team group chats (Operations, Development, Management, Facilities…)</li>
            <li>Department channels tied to your department</li>
            <li>File attachments in private storage, read receipts, and realtime delivery</li>
          </ul>
          <p className="text-sm text-muted-foreground">
            Chat will never record approvals or signatures — official acts stay in the document
            workflow. For now, use{' '}
            <Link href="/announcements" className="text-primary hover:underline">
              Announcements
            </Link>{' '}
            for official notices and your{' '}
            <Link href="/notifications" className="text-primary hover:underline">
              notifications
            </Link>{' '}
            for updates.
          </p>
          <div className="flex flex-wrap gap-2">
            <Link href="/notifications">
              <Button variant="outline">Open notifications</Button>
            </Link>
            <Link href="/announcements">
              <Button variant="outline">View announcements</Button>
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
