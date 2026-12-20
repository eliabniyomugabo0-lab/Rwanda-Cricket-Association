import Link from 'next/link';
import { Package, Search, Users, ListChecks } from 'lucide-react';
import { PageHeader } from '@/components/shared/page-header';
import { TaskPriorityBadge, TaskStatusBadge } from '@/components/shared/status-badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/feedback';
import { hasPermission, requireUser } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { ROLE_LABELS } from '@rca/shared';
import type { SystemRole, Task } from '@rca/types';

export const metadata = { title: 'Search' };

interface StaffHit {
  id: string;
  first_name: string;
  last_name: string;
  email: string;
  role: string;
  status: string;
}

interface TaskHit {
  id: string;
  reference: string;
  title: string;
  status: Task['status'];
  priority: Task['priority'];
  due_date: string | null;
}

interface InventoryHit {
  id: string;
  code: string;
  name: string;
  unit: string;
  quantity: number;
  minimum_stock: number;
}

/** Strip PostgREST filter-syntax characters so user input cannot break out. */
function sanitizeQuery(value: string): string {
  return value.replace(/[,()%\\]/g, ' ').trim().replace(/\s+/g, ' ');
}

/**
 * Global search (top-bar). Results are RLS-scoped like every other screen:
 * sections the caller's role cannot open are hidden entirely, and rows the
 * caller may not see never leave the database.
 */
export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const user = await requireUser();
  const { q } = await searchParams;
  const query = sanitizeQuery(q ?? '');
  const supabase = await createClient();

  const canSeeStaff = hasPermission(user.profile, 'staff.view');
  const canSeeInventory = hasPermission(user.profile, 'inventory.view');

  const [staffResult, taskResult, inventoryResult] = await Promise.all([
    query && canSeeStaff
      ? supabase
          .from('profiles')
          .select('id, first_name, last_name, email, role, status')
          .or(
            `first_name.ilike.%${query}%,last_name.ilike.%${query}%,email.ilike.%${query}%`,
          )
          .order('first_name', { ascending: true })
          .limit(8)
      : Promise.resolve({ data: [] as StaffHit[] }),
    query
      ? supabase
          .from('tasks')
          .select('id, reference, title, status, priority, due_date')
          .or(`title.ilike.%${query}%,reference.ilike.%${query}%`)
          .order('created_at', { ascending: false })
          .limit(8)
      : Promise.resolve({ data: [] as TaskHit[] }),
    query && canSeeInventory
      ? supabase
          .from('inventory_items')
          .select('id, code, name, unit, quantity, minimum_stock')
          .eq('is_active', true)
          .or(`name.ilike.%${query}%,code.ilike.%${query}%`)
          .order('name', { ascending: true })
          .limit(8)
      : Promise.resolve({ data: [] as InventoryHit[] }),
  ]);

  const staff = (staffResult.data ?? []) as unknown as StaffHit[];
  const tasks = (taskResult.data ?? []) as unknown as TaskHit[];
  const inventory = (inventoryResult.data ?? []) as unknown as InventoryHit[];
  const totalHits = staff.length + tasks.length + inventory.length;

  if (!query) {
    return (
      <div className="space-y-6">
        <PageHeader title="Search" description="Find staff, tasks and inventory across the association." />
        <EmptyState
          title="Type to search"
          description="Use the search box in the top bar — for example “grounds”, “pitch” or an item code."
          icon={<Search className="h-8 w-8" aria-hidden />}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Results for “${query}”`}
        description={
          totalHits === 0
            ? 'No matches in the areas your role can access.'
            : `${totalHits} match${totalHits === 1 ? '' : 'es'} across staff, tasks and inventory.`
        }
      />

      {canSeeStaff && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Users className="h-4 w-4 text-primary" aria-hidden /> Staff
            </CardTitle>
          </CardHeader>
          <CardContent>
            {staff.length === 0 ? (
              <p className="text-sm text-muted-foreground">No staff match “{query}”.</p>
            ) : (
              <ul className="divide-y divide-border">
                {staff.map((person) => (
                  <li key={person.id}>
                    <Link
                      href={`/staff/${person.id}`}
                      className="focus-ring flex items-center gap-3 rounded px-2 py-3 transition-colors hover:bg-surface-raised"
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
                        {person.first_name[0]}
                        {person.last_name[0]}
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium">
                          {person.first_name} {person.last_name}
                        </span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {person.email} · {ROLE_LABELS[person.role as SystemRole] ?? person.role}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ListChecks className="h-4 w-4 text-primary" aria-hidden /> Tasks
          </CardTitle>
        </CardHeader>
        <CardContent>
          {tasks.length === 0 ? (
            <p className="text-sm text-muted-foreground">No tasks match “{query}”.</p>
          ) : (
            <ul className="divide-y divide-border">
              {tasks.map((task) => (
                <li key={task.id}>
                  <Link
                    href={`/tasks/${task.id}`}
                    className="focus-ring flex items-center gap-3 rounded px-2 py-3 transition-colors hover:bg-surface-raised"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{task.title}</span>
                      <span className="block text-xs text-muted-foreground">{task.reference}</span>
                    </span>
                    <TaskPriorityBadge priority={task.priority} />
                    <TaskStatusBadge status={task.status} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {canSeeInventory && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Package className="h-4 w-4 text-primary" aria-hidden /> Inventory
            </CardTitle>
          </CardHeader>
          <CardContent>
            {inventory.length === 0 ? (
              <p className="text-sm text-muted-foreground">No inventory items match “{query}”.</p>
            ) : (
              <ul className="divide-y divide-border">
                {inventory.map((item) => (
                  <li key={item.id}>
                    <Link
                      href={`/inventory/${item.id}`}
                      className="focus-ring flex items-center justify-between gap-3 rounded px-2 py-3 transition-colors hover:bg-surface-raised"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium">{item.name}</span>
                        <span className="block text-xs text-muted-foreground">{item.code}</span>
                      </span>
                      <span className="shrink-0 text-sm font-medium tabular-nums">
                        {item.quantity} <span className="text-xs text-muted-foreground">{item.unit}</span>
                      </span>
                    </Link>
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
