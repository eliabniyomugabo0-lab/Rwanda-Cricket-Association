import { Pencil, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { PageHeader } from '@/components/shared/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/feedback';
import { hasPermission, requireUser } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import {
  EMPLOYEE_STATUS_LABELS,
  ROLE_LABELS,
  USER_STATUS_LABELS,
  cn,
  formatDate,
  formatFullName,
} from '@rca/shared';
import { SYSTEM_ROLES } from '@rca/types';
import { ChangePasswordForm } from './change-password-form';
import { AppearanceSettings } from './appearance-settings';
import { RolesTable, type PermissionRow, type RolePermissionsRow } from './roles-table';

export const metadata = { title: 'Settings' };

type SettingsTab = 'profile' | 'security' | 'roles';

const TABS: { id: SettingsTab; label: string }[] = [
  { id: 'profile', label: 'Profile' },
  { id: 'security', label: 'Security' },
  { id: 'roles', label: 'Roles & permissions' },
];

/** Read-only identity fact — settings never edits the profile in place. */
function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-sm text-foreground">{children}</dd>
    </div>
  );
}

/**
 * Settings shell.
 *
 * The sidebar only exposes this route to holders of `settings.manage`, but the
 * page itself is deliberately open to every active member: the profile and
 * security tabs are self-service. Only the roles tab is permission-gated.
 */
export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const user = await requireUser();
  const params = await searchParams;

  const canManageRoles = hasPermission(user.profile, 'user.roles.manage');
  const canEditProfile = hasPermission(user.profile, 'staff.view');

  const requested = params.tab;
  const tab: SettingsTab =
    requested === 'security' || requested === 'roles' ? requested : 'profile';

  const profile = user.profile;

  let department: { name: string; code: string } | null = null;
  let roles: RolePermissionsRow[] = [];
  let permissions: PermissionRow[] = [];
  let rolesError: string | null = null;

  const supabase = await createClient();

  if (profile.department_id) {
    const { data } = await supabase
      .from('departments')
      .select('name, code')
      .eq('id', profile.department_id)
      .maybeSingle();
    department = (data ?? null) as { name: string; code: string } | null;
  }

  if (canManageRoles && tab === 'roles') {
    const [{ data, error }, { data: permissionData, error: permissionError }] = await Promise.all([
      supabase
        .from('roles')
        .select(
          `id, name, display_name, description,
           role_permissions(permission:permissions(id, code, module, description))`,
        )
        .order('name'),
      supabase
        .from('permissions')
        .select('id, code, module, description')
        .order('module')
        .order('code'),
    ]);
    if (error) rolesError = error.message;
    if (!rolesError && permissionError) rolesError = permissionError.message;
    roles = ((data ?? []) as unknown as RolePermissionsRow[])
      .slice()
      .sort((a, b) => SYSTEM_ROLES.indexOf(a.name) - SYSTEM_ROLES.indexOf(b.name));
    permissions = (permissionData ?? []) as PermissionRow[];
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings"
        description="Your account, sign-in security and the role catalogue."
      />

      <div className="flex flex-wrap gap-1 border-b border-border" role="tablist">
        {TABS.filter((item) => item.id !== 'roles' || canManageRoles).map((item) => (
          <Link
            key={item.id}
            href={`/settings?tab=${item.id}`}
            role="tab"
            aria-selected={tab === item.id}
            aria-current={tab === item.id ? 'page' : undefined}
            className={cn(
              'focus-ring rounded-t-md px-4 py-2 text-sm font-medium transition-colors',
              tab === item.id
                ? 'border-b-2 border-primary text-foreground'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {item.label}
          </Link>
        ))}
      </div>

      {tab === 'profile' && (
        <>
          <AppearanceSettings />
        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <div>
              <CardTitle>Profile</CardTitle>
              <CardDescription>Identity details held in the staff directory</CardDescription>
            </div>
            {canEditProfile && (
              <Link href={`/staff/${profile.id}`}>
                <Button variant="outline" size="sm">
                  <Pencil className="h-4 w-4" aria-hidden />
                  Edit profile
                </Button>
              </Link>
            )}
          </CardHeader>
          <CardContent>
            <dl className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              <Fact label="Full name">{formatFullName(profile.first_name, profile.last_name)}</Fact>
              <Fact label="Email address">{profile.email}</Fact>
              <Fact label="Phone">{profile.phone ?? '—'}</Fact>
              <Fact label="Position">{profile.position ?? '—'}</Fact>
              <Fact label="Employee number">{profile.employee_number ?? '—'}</Fact>
              <Fact label="Role">
                <Badge variant="secondary">{ROLE_LABELS[profile.role]}</Badge>
              </Fact>
              <Fact label="Department">
                {department ? `${department.name} (${department.code})` : '—'}
              </Fact>
              <Fact label="Account status">
                <Badge variant={profile.status === 'active' ? 'success' : 'outline'}>
                  {USER_STATUS_LABELS[profile.status]}
                </Badge>
              </Fact>
              <Fact label="Employment status">
                <Badge variant={profile.employee_status === 'active' ? 'success' : 'warning'}>
                  {EMPLOYEE_STATUS_LABELS[profile.employee_status]}
                </Badge>
              </Fact>
              <Fact label="Joined">{formatDate(profile.hire_date ?? profile.created_at)}</Fact>
              <Fact label="Last seen">
                {profile.last_seen_at ? formatDate(profile.last_seen_at) : '—'}
              </Fact>
            </dl>

            {!canEditProfile && (
              <p className="mt-5 border-t border-border pt-4 text-sm text-muted-foreground">
                Contact an administrator to change your personal details.
              </p>
            )}
          </CardContent>
        </Card>
        </>
      )}

      {tab === 'security' && (
        <Card className="max-w-2xl">
          <CardHeader>
            <CardTitle>Change password</CardTitle>
            <CardDescription>
              Choose a secret you do not use anywhere else. Changing it signs your other
              sessions out.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ChangePasswordForm email={profile.email} />
          </CardContent>
        </Card>
      )}

      {tab === 'roles' &&
        (!canManageRoles ? (
          <EmptyState
            title="You do not have access to the role catalogue"
            description="Only administrators can review role permissions."
          />
        ) : rolesError ? (
          <EmptyState title="Could not load roles" description={rolesError} />
        ) : (
          <div className="space-y-3">
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden />
              Permission codes are seeded by the database migrations; Row Level Security is the
              authoritative enforcement point.
            </p>
            <RolesTable roles={roles} permissions={permissions} />
          </div>
        ))}
    </div>
  );
}
