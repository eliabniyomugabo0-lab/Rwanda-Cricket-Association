'use client';

import { useState, useTransition } from 'react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/feedback';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { SystemRole } from '@rca/types';
import { setRolePermissionAction } from './actions';

/** One `roles` row with its permissions joined through `role_permissions`. */
export interface RolePermissionsRow {
  id: string;
  name: SystemRole;
  display_name: string;
  description: string | null;
  role_permissions: {
    permission: { id: string; code: string; module: string; description: string | null } | null;
  }[];
}

export interface PermissionRow {
  id: string;
  code: string;
  module: string;
  description: string | null;
}

/**
 * Role → permission matrix (FR-08 administration).
 *
 * Mutations are rechecked by the server action and the
 * `role_permissions_manage` RLS policy.
 */
export function RolesTable({
  roles,
  permissions,
}: {
  roles: RolePermissionsRow[];
  permissions: PermissionRow[];
}) {
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  if (roles.length === 0) {
    return (
      <EmptyState
        title="No roles found"
        description="The role catalogue is seeded by the database migrations."
      />
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Roles &amp; permissions</CardTitle>
        <CardDescription>
          Every system role and the permission codes it has been granted.
        </CardDescription>
      </CardHeader>
      <CardContent className="p-0">
        {error && (
          <p role="alert" className="mx-4 mb-3 rounded-md border border-destructive-border bg-destructive-bg px-3 py-2 text-sm text-destructive">
            {error}
          </p>
        )}
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Role</TableHead>
              <TableHead>Permissions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {roles.map((role) => {
              const grantedIds = new Set(
                role.role_permissions.flatMap((row) =>
                  row.permission ? [row.permission.id] : [],
                ),
              );

              return (
                <TableRow key={role.id}>
                  <TableCell>
                    <span className="block font-medium">{role.display_name}</span>
                    <span className="block text-xs text-muted-foreground">
                      {role.description ?? role.name}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {grantedIds.size} permission{grantedIds.size === 1 ? '' : 's'}
                    </span>
                  </TableCell>
                  <TableCell>
                    <div className="flex max-h-72 flex-col gap-1 overflow-y-auto pr-2">
                      {[...permissions]
                        .sort((a, b) => a.module === b.module
                          ? a.code.localeCompare(b.code)
                          : a.module.localeCompare(b.module))
                        .map((permission) => {
                          const key = `${role.id}:${permission.id}`;
                          const checked = grantedIds.has(permission.id);
                          return (
                            <label
                              key={permission.id}
                              className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-sm hover:bg-surface-raised"
                              title={permission.description ?? permission.module}
                            >
                              <input
                                type="checkbox"
                                className="h-4 w-4 accent-primary"
                                checked={checked}
                                disabled={isPending}
                                onChange={(event) => {
                                  setPending(key);
                                  setError(null);
                                  startTransition(async () => {
                                    const result = await setRolePermissionAction(
                                      role.id,
                                      permission.id,
                                      event.target.checked,
                                    );
                                    if (!result.ok) {
                                      setError(result.error?.message ?? 'Could not update permission.');
                                    }
                                    setPending(null);
                                  });
                                }}
                              />
                              <span className="min-w-0 flex-1">{permission.code}</span>
                              {pending === key && <Badge variant="secondary">Saving</Badge>}
                            </label>
                          );
                        })}
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
