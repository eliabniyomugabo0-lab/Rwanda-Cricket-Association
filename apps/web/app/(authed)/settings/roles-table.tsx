import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/feedback';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { SystemRole } from '@rca/types';

/** One `roles` row with its permissions joined through `role_permissions`. */
export interface RolePermissionsRow {
  id: string;
  name: SystemRole;
  display_name: string;
  description: string | null;
  role_permissions: {
    permission: { code: string; module: string; description: string | null } | null;
  }[];
}

/**
 * Role → permission matrix (FR-08 administration).
 *
 * Read-only by design: editing grants is an administrator workflow that is
 * enforced by the `role_permissions_manage` policy, not by this screen.
 */
export function RolesTable({ roles }: { roles: RolePermissionsRow[] }) {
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
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Role</TableHead>
              <TableHead>Permissions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {roles.map((role) => {
              const grants = role.role_permissions
                .flatMap((row) => (row.permission ? [row.permission] : []))
                .sort((a, b) =>
                  a.module === b.module ? a.code.localeCompare(b.code) : a.module.localeCompare(b.module),
                );

              return (
                <TableRow key={role.id}>
                  <TableCell>
                    <span className="block font-medium">{role.display_name}</span>
                    <span className="block text-xs text-muted-foreground">
                      {role.description ?? role.name}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {grants.length} permission{grants.length === 1 ? '' : 's'}
                    </span>
                  </TableCell>
                  <TableCell>
                    {grants.length === 0 ? (
                      <span className="text-sm text-muted-foreground">
                        No permissions — read-only access
                      </span>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        {grants.map((permission) => (
                          <Badge
                            key={permission.code}
                            variant="outline"
                            title={permission.description ?? permission.module}
                          >
                            {permission.code}
                          </Badge>
                        ))}
                      </div>
                    )}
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
