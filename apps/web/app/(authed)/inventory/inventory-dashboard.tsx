import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  Boxes,
  ClipboardList,
  CircleAlert,
  Package,
  Plus,
  RotateCw,
  ShieldCheck,
} from 'lucide-react';
import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/feedback';
import { formatDateTime, formatNumber } from '@rca/shared';
import { createClient } from '@/lib/supabase/server';
import { TransactionApprovals, type PendingTransaction } from './[id]/transaction-approvals';

interface DashboardItem {
  id: string;
  name: string;
  quantity: number;
  minimum_stock: number;
  condition: string;
  category: { name: string } | { name: string }[] | null;
}

interface DashboardTransaction {
  id: string;
  type: 'addition' | 'issuance' | 'return' | 'adjustment' | 'disposal';
  quantity: number;
  status: 'pending' | 'approved' | 'rejected';
  reference: string | null;
  created_at: string;
  item: { name: string } | { name: string }[] | null;
  performer: { first_name: string; last_name: string } | { first_name: string; last_name: string }[] | null;
}

const MONTHS = 6;
const DISPLAY_LIMIT = 1000;

function joined<T>(value: T | T[] | null): T | null {
  return Array.isArray(value) ? value[0] ?? null : value;
}

function monthStart(offset: number, now: Date): Date {
  return new Date(now.getFullYear(), now.getMonth() + offset, 1);
}

function transactionDelta(transaction: DashboardTransaction): number {
  if (transaction.status !== 'approved') return 0;
  return transaction.type === 'issuance' || transaction.type === 'disposal'
    ? -transaction.quantity
    : transaction.quantity;
}

async function loadInventoryItems(supabase: Awaited<ReturnType<typeof createClient>>) {
  const rows: DashboardItem[] = [];
  for (let offset = 0; ; offset += DISPLAY_LIMIT) {
    const { data, error } = await supabase
      .from('inventory_items')
      .select('id, name, quantity, minimum_stock, condition, category:inventory_categories(name)')
      .eq('is_active', true)
      .order('name')
      .order('id')
      .range(offset, offset + DISPLAY_LIMIT - 1);
    if (error) return { data: rows, error };
    const page = (data ?? []) as unknown as DashboardItem[];
    rows.push(...page);
    if (page.length < DISPLAY_LIMIT) break;
  }
  return { data: rows, error: null };
}

async function loadInventoryTransactions(
  supabase: Awaited<ReturnType<typeof createClient>>,
  from: Date,
) {
  const rows: DashboardTransaction[] = [];
  for (let offset = 0; ; offset += DISPLAY_LIMIT) {
    const { data, error } = await supabase
      .from('inventory_transactions')
      .select(
        `id, type, quantity, status, reference, created_at,
         item:inventory_items(name),
         performer:profiles!inventory_transactions_performed_by_fkey(first_name, last_name)`,
      )
      .gte('created_at', from.toISOString())
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(offset, offset + DISPLAY_LIMIT - 1);
    if (error) return { data: rows, error };
    const page = (data ?? []) as unknown as DashboardTransaction[];
    rows.push(...page);
    if (page.length < DISPLAY_LIMIT) break;
  }
  return { data: rows, error: null };
}

function Metric({
  title,
  value,
  detail,
  icon: Icon,
  tone,
}: {
  title: string;
  value: string;
  detail: string;
  icon: typeof Package;
  tone: 'blue' | 'green' | 'amber' | 'red' | 'indigo';
}) {
  const tones = {
    blue: 'border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-200',
    green: 'border-green-200 bg-green-50 text-green-800 dark:border-green-900 dark:bg-green-950/40 dark:text-green-200',
    amber: 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200',
    red: 'border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200',
    indigo: 'border-indigo-200 bg-indigo-50 text-indigo-800 dark:border-indigo-900 dark:bg-indigo-950/40 dark:text-indigo-200',
  };

  return (
    <Card className={tones[tone]}>
      <CardContent className="flex min-h-24 items-center justify-between gap-3 p-4">
        <div className="min-w-0">
          <p className="text-sm font-medium opacity-80">{title}</p>
          <p className="mt-1 text-2xl font-bold tabular-nums">{value}</p>
          <p className="mt-1 text-xs opacity-75">{detail}</p>
        </div>
        <Icon className="h-9 w-9 shrink-0 opacity-80" aria-hidden />
      </CardContent>
    </Card>
  );
}

export async function InventoryDashboard({
  canApprove,
  canManage,
  canRequest,
  canTransact,
  canViewReports,
}: {
  canApprove: boolean;
  canManage: boolean;
  canRequest: boolean;
  canTransact: boolean;
  canViewReports: boolean;
}) {
  const supabase = await createClient();
  const now = new Date();
  const from = monthStart(-(MONTHS - 1), now);

  const [itemResult, transactionResult, pendingRequestResult] = await Promise.all([
    loadInventoryItems(supabase),
    loadInventoryTransactions(supabase, from),
    supabase
      .from('stock_requests')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'pending_approval'),
  ]);

  const items = (itemResult.data ?? []) as unknown as DashboardItem[];
  const transactions = (transactionResult.data ?? []) as unknown as DashboardTransaction[];
  const requestSchemaMissing = ['PGRST205', '42P01'].includes(pendingRequestResult.error?.code ?? '');
  const totalUnits = items.reduce((sum, item) => sum + item.quantity, 0);
  const inStockCount = items.filter((item) => item.quantity > 0).length;
  const lowStock = items.filter(
    (item) => item.minimum_stock > 0 && item.quantity <= item.minimum_stock,
  );
  const damagedCount = items.filter((item) =>
    ['poor', 'unserviceable'].includes(item.condition),
  ).length;
  const issuedInPeriod = transactions
    .filter((transaction) => transaction.type === 'issuance' && transaction.status === 'approved')
    .reduce((sum, transaction) => sum + transaction.quantity, 0);
  const pendingTransactions = transactions
    .filter((transaction) => transaction.status === 'pending' && transaction.type !== 'issuance')
    .slice(0, 5);
  const recentTransactions = transactions.slice(0, 5);

  const categoryTotals = new Map<string, { items: number; units: number }>();
  for (const item of items) {
    const category = joined(item.category)?.name ?? 'Uncategorised';
    const current = categoryTotals.get(category) ?? { items: 0, units: 0 };
    current.items += 1;
    current.units += item.quantity;
    categoryTotals.set(category, current);
  }
  const categories = [...categoryTotals.entries()]
    .map(([name, totals]) => ({ name, ...totals }))
    .sort((a, b) => b.units - a.units)
    .slice(0, 5);

  const monthData = Array.from({ length: MONTHS }, (_, index) => {
    const start = monthStart(index - (MONTHS - 1), now);
    const end = monthStart(index - (MONTHS - 2), now);
    const inMonth = transactions.filter((transaction) => {
      const date = new Date(transaction.created_at);
      return date >= start && date < end && transaction.status === 'approved';
    });
    const received = inMonth
      .filter((transaction) => transaction.type === 'addition' || transaction.type === 'return')
      .reduce((sum, transaction) => sum + transaction.quantity, 0);
    const issued = inMonth
      .filter((transaction) => transaction.type === 'issuance' || transaction.type === 'disposal')
      .reduce((sum, transaction) => sum + transaction.quantity, 0);
    const deltaAfter = transactions
      .filter((transaction) => new Date(transaction.created_at) >= end)
      .reduce((sum, transaction) => sum + transactionDelta(transaction), 0);
    return {
      label: start.toLocaleDateString('en', { month: 'short' }),
      received,
      issued,
      closing: Math.max(0, totalUnits - deltaAfter),
    };
  });
  const chartMax = Math.max(1, ...monthData.flatMap((month) => [month.received, month.issued, month.closing]));

  const pendingForApproval: PendingTransaction[] = pendingTransactions.map((transaction) => ({
    id: transaction.id,
    type: transaction.type,
    quantity: transaction.quantity,
    notes: transaction.reference,
  }));

  return (
    <section aria-label="Inventory dashboard" className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Inventory overview</h2>
          <p className="text-sm text-muted-foreground">
            Live stock and movement summary from recorded inventory data.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canManage && <Link href="/inventory?new=1">
            <Button size="sm" variant="outline">
              <Package className="h-4 w-4" aria-hidden /> Add inventory item
            </Button>
          </Link>}
          {canRequest && <Link href="/inventory/requests?new=1">
            <Button size="sm">
              <Plus className="h-4 w-4" aria-hidden /> New stock request
            </Button>
          </Link>}
          {canTransact && <Link href="/inventory?move=1">
            <Button size="sm" variant="outline">
              <ArrowDownToLine className="h-4 w-4" aria-hidden /> Receive stock
            </Button>
          </Link>}
        </div>
      </div>

      {itemResult.error || transactionResult.error || (pendingRequestResult.error && !requestSchemaMissing) ? (
        <div role="alert" className="rounded-md border border-destructive-border bg-destructive-bg p-3 text-sm text-destructive">
          Could not load the inventory dashboard. {itemResult.error?.message ?? transactionResult.error?.message ?? pendingRequestResult.error?.message}
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Package className="h-8 w-8" />}
          title="No inventory stock recorded yet"
          description="Add items or receive stock to populate the dashboard with live figures."
        />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
            <Metric title="Item types" value={formatNumber(items.length)} detail="Active catalogue items" icon={Package} tone="blue" />
            <Metric title="Units in stock" value={formatNumber(totalUnits)} detail={`${formatNumber(inStockCount)} item types with stock`} icon={Boxes} tone="green" />
            <Metric title="Low stock" value={formatNumber(lowStock.length)} detail="At or below minimum level" icon={AlertTriangle} tone="amber" />
            <Metric
              title="Pending requests"
              value={pendingRequestResult.error ? '—' : formatNumber(pendingRequestResult.count ?? 0)}
              detail={pendingRequestResult.error ? 'Workflow migration required' : 'Waiting for a decision'}
              icon={ClipboardList}
              tone="indigo"
            />
            <Metric title="Issued · 6 months" value={formatNumber(issuedInPeriod)} detail="Approved issued units" icon={ArrowUpFromLine} tone="indigo" />
            <Metric title="Poor-condition types" value={formatNumber(damagedCount)} detail="Item types marked poor or unserviceable" icon={CircleAlert} tone="red" />
          </div>

          <div className="grid gap-4 xl:grid-cols-12">
            <Card className="xl:col-span-6">
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-base">
                  <RotateCw className="h-4 w-4 text-primary" aria-hidden /> Stock movement · 6 months
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-blue-600" /> Received</span>
                  <span className="inline-flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-orange-500" /> Issued / disposed</span>
                  <span className="inline-flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-green-600" /> Closing units</span>
                </div>
                <div className="grid h-36 grid-cols-6 items-end gap-2 border-b border-border px-1">
                  {monthData.map((month) => (
                    <div key={month.label} className="flex h-full min-w-0 flex-col justify-end">
                      <div className="flex h-[calc(100%-1.25rem)] items-end justify-center gap-1">
                        {[
                          ['received', 'bg-blue-600'],
                          ['issued', 'bg-orange-500'],
                          ['closing', 'bg-green-600'],
                        ].map(([key, color]) => {
                          const amount = month[key as 'received' | 'issued' | 'closing'];
                          return (
                            <span
                              key={key}
                              title={`${month.label}: ${key} ${formatNumber(amount)}`}
                              className={`w-3 max-w-[28%] rounded-t-sm ${color}`}
                              style={{ height: `${Math.max(3, (amount / chartMax) * 100)}%` }}
                            />
                          );
                        })}
                      </div>
                      <span className="mt-1 truncate text-center text-[11px] text-muted-foreground">{month.label}</span>
                    </div>
                  ))}
                </div>
                {transactions.length === 0 && (
                  <p className="mt-3 text-xs text-muted-foreground">No stock movements in this period yet.</p>
                )}
              </CardContent>
            </Card>

            <Card className="xl:col-span-3">
              <CardHeader className="pb-2"><CardTitle className="text-base">Inventory categories</CardTitle></CardHeader>
              <CardContent className="space-y-2">
                {categories.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No categories assigned.</p>
                ) : categories.map((category) => (
                  <div key={category.name} className="flex items-center justify-between gap-2 rounded-md bg-surface-raised px-3 py-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{category.name}</p>
                      <p className="text-xs text-muted-foreground">{formatNumber(category.items)} item types</p>
                    </div>
                    <Badge variant="secondary">{formatNumber(category.units)}</Badge>
                  </div>
                ))}
              </CardContent>
            </Card>

            <Card className="xl:col-span-3">
              <CardHeader className="pb-2"><CardTitle className="text-base">Quick actions</CardTitle></CardHeader>
              <CardContent className="grid gap-2">
                {canRequest && <Link href="/inventory/requests?new=1"><Button variant="outline" className="w-full justify-start"><Plus className="h-4 w-4" aria-hidden /> New stock request</Button></Link>}
                {canManage && <Link href="/inventory?new=1"><Button variant="outline" className="w-full justify-start"><Package className="h-4 w-4" aria-hidden /> Add inventory item</Button></Link>}
                {canTransact && <Link href="/inventory?move=1"><Button variant="outline" className="w-full justify-start"><ArrowDownToLine className="h-4 w-4" aria-hidden /> Receive stock</Button></Link>}
                {canTransact && <Link href="/inventory/requests"><Button variant="outline" className="w-full justify-start"><ArrowUpFromLine className="h-4 w-4" aria-hidden /> Prepare approved issue</Button></Link>}
                <Link href="/inventory?lowStock=true"><Button variant="outline" className="w-full justify-start"><AlertTriangle className="h-4 w-4" aria-hidden /> Reorder alerts</Button></Link>
                {canViewReports && <Link href="/reports?module=stock_movements"><Button variant="outline" className="w-full justify-start"><ShieldCheck className="h-4 w-4" aria-hidden /> Inventory reports</Button></Link>}
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-4 xl:grid-cols-12">
            <Card className="xl:col-span-7">
              <CardHeader className="flex-row items-center justify-between gap-2 pb-2">
                <CardTitle className="text-base">Recent transactions</CardTitle>
                <Link href="/reports?module=stock_movements" className="text-sm text-primary hover:underline">View report</Link>
              </CardHeader>
              <CardContent className="p-0">
                {recentTransactions.length === 0 ? (
                  <p className="px-4 pb-4 text-sm text-muted-foreground">No transactions have been recorded.</p>
                ) : (
                  <div className="table-scroll">
                    <table className="data-table">
                      <thead><tr><th>Date</th><th>Type</th><th>Item</th><th>Qty</th><th>By</th><th>Reference</th></tr></thead>
                      <tbody>
                        {recentTransactions.map((transaction) => {
                          const item = joined(transaction.item);
                          const performer = joined(transaction.performer);
                          const isOut = transaction.type === 'issuance' || transaction.type === 'disposal';
                          return (
                            <tr key={transaction.id}>
                              <td className="whitespace-nowrap text-xs text-muted-foreground">{formatDateTime(transaction.created_at)}</td>
                              <td><Badge variant={transaction.status === 'pending' ? 'warning' : isOut ? 'info' : 'success'}>{transaction.type}</Badge></td>
                              <td>{item?.name ?? 'Unknown item'}</td>
                              <td className={isOut ? 'text-right tabular-nums text-orange-700' : 'text-right tabular-nums text-green-700'}>{isOut ? '−' : '+'}{formatNumber(transaction.quantity)}</td>
                              <td className="text-muted-foreground">{performer ? `${performer.first_name} ${performer.last_name}` : '—'}</td>
                              <td className="text-xs text-muted-foreground">{transaction.reference ?? '—'}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>

            <div className="space-y-4 xl:col-span-5">
              <Card>
                <CardHeader className="flex-row items-center justify-between gap-2 pb-2">
                  <CardTitle className="flex items-center gap-2 text-base"><AlertTriangle className="h-4 w-4 text-amber-600" aria-hidden /> Stock alerts</CardTitle>
                  <Link href="/inventory?lowStock=true" className="text-sm text-primary hover:underline">View all</Link>
                </CardHeader>
                <CardContent className="space-y-2">
                  {lowStock.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No items are at or below minimum stock.</p>
                  ) : lowStock.slice(0, 5).map((item) => (
                    <Link key={item.id} href={`/inventory/${item.id}`} className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2 hover:bg-surface-raised">
                      <span className="min-w-0 truncate text-sm">{item.name}</span>
                      <Badge variant={item.quantity === 0 ? 'danger' : 'warning'}>{item.quantity === 0 ? 'Out of stock' : `${formatNumber(item.quantity)} / ${formatNumber(item.minimum_stock)}`}</Badge>
                    </Link>
                  ))}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2"><CardTitle className="text-base">Pending approvals</CardTitle></CardHeader>
                <CardContent>
                  {pendingForApproval.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No stock movements are awaiting approval.</p>
                  ) : canApprove ? (
                    <TransactionApprovals transactions={pendingForApproval} />
                  ) : (
                    <p className="text-sm text-muted-foreground">{formatNumber(pendingForApproval.length)} movement approvals are waiting for an authorised approver.</p>
                  )}
                </CardContent>
              </Card>
            </div>
          </div>
        </>
      )}
    </section>
  );
}