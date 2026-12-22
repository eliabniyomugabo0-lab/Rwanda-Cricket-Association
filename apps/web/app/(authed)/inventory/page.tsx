import { ArrowLeftRight, Package, Plus } from 'lucide-react';
import Link from 'next/link';
import { Suspense } from 'react';
import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { EmptyState, ErrorState, TableSkeleton } from '@/components/ui/feedback';
import { hasPermission, requirePagePermission } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { INVENTORY_CONDITIONS, type InventoryCondition } from '@rca/types';
import { InventoryDirectory, type InventoryItemRow } from './inventory-directory';
import { InventoryDashboard } from './inventory-dashboard';
import type { CategoryOption } from './item-form';
import type { RecipientOption, TransactionItemOption } from './transaction-form';

export const metadata = { title: 'Inventory' };

const PAGE_SIZE = 20;
/**
 * PostgREST cannot compare two columns in one filter, so the low-stock set
 * is derived from a bounded read (the dashboard uses the same approach).
 */
const LOW_STOCK_SCAN_LIMIT = 500;
/** Upper bound for the pickers used by the movement dialog. */
const OPTION_SCAN_LIMIT = 500;

export default async function InventoryPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    page?: string;
    categoryId?: string;
    lowStock?: string;
    condition?: string;
    new?: string;
    move?: string;
    itemId?: string;
  }>;
}) {
  const user = await requirePagePermission('inventory.view');
  const params = await searchParams;

  const canView = hasPermission(user.profile, 'inventory.view');
  if (!canView) {
    return (
      <div className="space-y-6">
        <PageHeader title="Inventory" />
        <EmptyState
          title="You do not have access to the inventory"
          description="Contact an administrator if you believe this is incorrect."
        />
      </div>
    );
  }

  const page = Math.max(1, Number.parseInt(params.page ?? '1', 10) || 1);
  const search = (params.q ?? '').trim();
  const categoryId = (params.categoryId ?? '').trim();
  const lowStock = params.lowStock === 'true';
  // Unknown values are dropped so a hand-edited URL cannot trip the
  // database CHECK constraint with a confusing error.
  const conditions = (params.condition ?? '')
    .split(',')
    .map((value) => value.trim())
    .filter((value): value is InventoryCondition =>
      (INVENTORY_CONDITIONS as readonly string[]).includes(value),
    );

  const canManage = hasPermission(user.profile, 'inventory.manage');
  const canTransact = hasPermission(user.profile, 'inventory.transaction');
  const canApprove = hasPermission(user.profile, 'inventory.approve');
  const canRequest = hasPermission(user.profile, 'inventory.request.create');

  // The create and movement dialogs live inside the directory, so it has to
  // stay mounted while a deep link asks for one — even with an empty list.
  const dialogRequested = params.new === '1' || params.move === '1';

  return (
    <div className="space-y-6">
      <PageHeader
        title="Inventory"
        description="Association stock: quantities, thresholds, condition and movement history."
        actions={
          <>
            {canTransact && (
              <Link href="/inventory?move=1">
                <Button variant="outline">
                  <ArrowLeftRight className="h-4 w-4" aria-hidden />
                  Record movement
                </Button>
              </Link>
            )}
            {canRequest && (
              <Link href="/inventory/requests?new=1">
                <Button variant="outline">
                  <Package className="h-4 w-4" aria-hidden />
                  New stock request
                </Button>
              </Link>
            )}
            {canManage && (
              <Link href="/inventory?new=1">
                <Button>
                  <Plus className="h-4 w-4" aria-hidden />
                  New item
                </Button>
              </Link>
            )}
          </>
        }
      />

      <InventoryDashboard
        canApprove={canApprove}
        canManage={canManage}
        canRequest={canRequest}
        canTransact={canTransact}
        canViewReports={hasPermission(user.profile, 'report.view')}
      />

      <Card>
        <CardContent className="p-0">
          {/* Streams a skeleton instead of blocking the whole page on the query. */}
          <Suspense fallback={<TableSkeleton rows={8} columns={9} />}>
            <InventoryList
              page={page}
              search={search}
              categoryId={categoryId}
              lowStock={lowStock}
              conditions={conditions}
              canManage={canManage}
              canTransact={canTransact}
              dialogRequested={dialogRequested}
            />
          </Suspense>
        </CardContent>
      </Card>
    </div>
  );
}

async function InventoryList({
  page,
  search,
  categoryId,
  lowStock,
  conditions,
  canManage,
  canTransact,
  dialogRequested,
}: {
  page: number;
  search: string;
  categoryId: string;
  lowStock: boolean;
  conditions: InventoryCondition[];
  canManage: boolean;
  canTransact: boolean;
  dialogRequested: boolean;
}) {
  const supabase = await createClient();

  let loadError: string | null = null;
  let items: InventoryItemRow[] = [];
  let total = 0;

  const { data: categoryRows, error: categoryError } = await supabase
    .from('inventory_categories')
    .select('id, name, code')
    .order('name', { ascending: true });

  if (categoryError) loadError = categoryError.message;

  const categories: CategoryOption[] = (
    (categoryRows ?? []) as unknown as { id: string; name: string; code: string }[]
  ).map(({ id, name }) => ({ id, name }));

  let query = supabase
    .from('inventory_items')
    .select('*, category:inventory_categories(id, name)', { count: 'exact' })
    .eq('is_active', true);

  if (search) {
    // PostgREST cannot ILIKE across several columns in one filter, so an
    // `or` chain is used. Characters that could break the grammar are
    // stripped from the user's input first.
    const pattern = `%${search.replace(/[%_,().]/g, ' ')}%`;
    query = query.or(
      `name.ilike.${pattern},code.ilike.${pattern},location.ilike.${pattern}`,
    );
  }
  if (categoryId) query = query.eq('category_id', categoryId);
  if (conditions.length > 0) query = query.in('condition', conditions);

  if (!loadError) {
    if (lowStock) {
      const { data, error } = await query
        .gt('minimum_stock', 0)
        .order('name', { ascending: true })
        .limit(LOW_STOCK_SCAN_LIMIT);

      if (error) loadError = error.message;
      const lowItems = ((data ?? []) as unknown as InventoryItemRow[]).filter(
        (item) => item.quantity <= item.minimum_stock,
      );
      total = lowItems.length;
      items = lowItems.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
    } else {
      const { data, count, error } = await query
        .order('name', { ascending: true })
        .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);

      if (error) loadError = error.message;
      items = (data ?? []) as unknown as InventoryItemRow[];
      total = count ?? 0;
    }
  }

  // The movement dialog needs item quantities and potential recipients; both
  // are fetched only while a deep link can open it, so the common load stays
  // at a single table read.
  let transactionItems: TransactionItemOption[] = [];
  let recipients: RecipientOption[] = [];

  if (!loadError && canTransact && dialogRequested) {
    const [itemResult, recipientResult] = await Promise.all([
      supabase
        .from('inventory_items')
        .select('id, name, code, quantity, unit, condition')
        .eq('is_active', true)
        .order('name', { ascending: true })
        .limit(OPTION_SCAN_LIMIT),
      supabase
        .from('profiles')
        .select('id, first_name, last_name')
        .eq('status', 'active')
        .order('first_name', { ascending: true })
        .limit(OPTION_SCAN_LIMIT),
    ]);

    if (itemResult.error) loadError = itemResult.error.message;
    transactionItems = (itemResult.data ?? []) as unknown as TransactionItemOption[];
    recipients = (recipientResult.data ?? []) as unknown as RecipientOption[];
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  if (loadError) {
    return (
      <div className="p-6">
        <ErrorState title="Could not load the inventory" description={loadError} />
      </div>
    );
  }

  const hasFilters =
    Boolean(search) || Boolean(categoryId) || lowStock || conditions.length > 0;

  if (items.length === 0 && !dialogRequested) {
    return (
      <div className="p-6">
        <EmptyState
          icon={<Package className="h-8 w-8" />}
          title={hasFilters ? 'No items match your search' : 'No inventory items yet'}
          description={
            hasFilters
              ? 'Try a different name, code or category.'
              : 'Add the first item to start tracking association stock.'
          }
          action={
            canManage ? (
              <Link href="/inventory?new=1">
                <Button>
                  <Plus className="h-4 w-4" aria-hidden />
                  New item
                </Button>
              </Link>
            ) : undefined
          }
        />
      </div>
    );
  }

  return (
    <InventoryDirectory
      items={items}
      categories={categories}
      transactionItems={transactionItems}
      recipients={recipients}
      page={page}
      totalPages={totalPages}
      total={total}
      pageSize={PAGE_SIZE}
      search={search}
      categoryId={categoryId}
      lowStock={lowStock}
      conditions={conditions}
      canManage={canManage}
      canTransact={canTransact}
    />
  );
}
