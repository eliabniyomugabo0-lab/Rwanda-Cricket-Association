import Link from 'next/link';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { ButtonLink } from '@/components/ui/button';

/**
 * Pagination for lists rendered by Server Components.
 *
 * The shared `Pagination` control is a Client Component that takes an
 * `onPageChange` callback — functions cannot cross the Server → Client
 * boundary, so server-rendered lists need real links instead. Paging then
 * works with no client JavaScript at all.
 */
export function LinkPagination({
  page,
  totalPages,
  total,
  pageSize,
  basePath,
  params = {},
  label = 'results',
}: {
  page: number;
  totalPages: number;
  total: number;
  pageSize: number;
  /** Route the pager points at, e.g. `/notifications`. */
  basePath: string;
  /** Query parameters that must survive paging (filters, tabs, …). */
  params?: Record<string, string>;
  label?: string;
}) {
  const hrefFor = (next: number) => {
    const search = new URLSearchParams(params);
    if (next <= 1) search.delete('page');
    else search.set('page', String(next));
    const query = search.toString();
    return query ? `${basePath}?${query}` : basePath;
  };

  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
      <p className="text-sm text-muted-foreground" aria-live="polite">
        {total === 0 ? `No ${label}` : `Showing ${from}–${to} of ${total} ${label}`}
      </p>

      <div className="flex items-center gap-2">
        {page > 1 && (
          <ButtonLink href={hrefFor(page - 1)} variant="outline" size="sm" rel="prev">
            <ChevronLeft className="h-4 w-4" aria-hidden />
            Previous
          </ButtonLink>
        )}

        <span className="text-sm text-muted-foreground">
          Page {page} of {Math.max(totalPages, 1)}
        </span>

        {page < totalPages && (
          <ButtonLink href={hrefFor(page + 1)} variant="outline" size="sm" rel="next">
            Next
            <ChevronRight className="h-4 w-4" aria-hidden />
          </ButtonLink>
        )}
      </div>
    </div>
  );
}
