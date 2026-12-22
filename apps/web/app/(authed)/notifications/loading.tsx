import { PageHeader } from '@/components/shared/page-header';
import { Card, CardContent } from '@/components/ui/card';

/** Route-level skeleton — keeps the header stable while the inbox streams in. */
export default function NotificationsLoading() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Notifications"
        description="Updates and activities for your account."
      />
      <div className="h-10 animate-pulse rounded-md bg-muted" aria-hidden="true" />
      <div className="h-9 max-w-xl animate-pulse rounded-md bg-muted" aria-hidden="true" />
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.08fr)_minmax(20rem,0.92fr)]" aria-busy="true">
        <Card>
          <CardContent className="space-y-0 p-0">
            {Array.from({ length: 6 }, (_, index) => (
              <div key={index} className="flex min-h-[76px] items-start gap-3 border-b border-border px-4 py-3">
                <span className="h-9 w-9 animate-pulse rounded-full bg-muted" />
                <span className="flex-1 space-y-2">
                  <span className="block h-4 w-3/4 animate-pulse rounded bg-muted" />
                  <span className="block h-3 w-full animate-pulse rounded bg-muted" />
                </span>
              </div>
            ))}
          </CardContent>
        </Card>
        <Card>
          <CardContent className="space-y-4 p-5">
            <div className="h-6 w-3/4 animate-pulse rounded bg-muted" />
            <div className="h-20 animate-pulse rounded bg-muted" />
            <div className="h-16 animate-pulse rounded bg-muted" />
            <div className="h-10 animate-pulse rounded bg-muted" />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
