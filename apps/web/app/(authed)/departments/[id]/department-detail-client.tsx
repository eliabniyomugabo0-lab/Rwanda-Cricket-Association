'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { AlertTriangle, Crown, Pencil, Trash2, UserPlus } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog, Dialog } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/feedback';
import { Input, Select } from '@/components/ui/input';
import { Field } from '@/components/ui/label';
import { formatDate, formatFullName, getInitials } from '@rca/shared';
import {
  addDepartmentMemberSchema,
  type AddDepartmentMemberInput,
} from '@rca/validation';
import {
  addMemberAction,
  removeMemberAction,
  setDepartmentHeadAction,
  type ActionResult,
} from '../actions';
import {
  DepartmentForm,
  type DepartmentEditTarget,
  type ProfileOption,
} from '../department-form';

/** Active membership row as embedded by the detail page. */
export interface MemberRow {
  id: string;
  profile_id: string;
  title: string | null;
  is_primary: boolean;
  joined_at: string;
  profile: {
    id: string;
    first_name: string;
    last_name: string;
    email: string;
    position: string | null;
    status: string;
  } | null;
}

/** Add-member form — reuse of the shared profile picker keeps parity with staff. */
function AddMemberForm({
  departmentId,
  memberIds,
  profileOptions,
  onDone,
}: {
  departmentId: string;
  memberIds: string[];
  profileOptions: ProfileOption[];
  onDone: () => void;
}) {
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);

  const form = useForm<z.input<typeof addDepartmentMemberSchema>, any, AddDepartmentMemberInput>({
    resolver: zodResolver(addDepartmentMemberSchema),
    defaultValues: { profileId: '', title: '', isPrimary: true },
  });

  const onSubmit = async (values: AddDepartmentMemberInput) => {
    const result = await addMemberAction(departmentId, values);
    if (!result.ok) {
      setServerError(result.error?.message ?? 'Could not add the member.');
      return;
    }
    setServerError(null);
    onDone();
    router.refresh();
  };

  const candidates = profileOptions.filter((option) => !memberIds.includes(option.id));

  if (candidates.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        Everyone available is already a member of this department.
      </p>
    );
  }

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="space-y-4">
      {serverError && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-md border border-destructive-border bg-destructive-bg px-3 py-2 text-sm text-destructive"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>{serverError}</span>
        </div>
      )}

      <Field
        id="profileId"
        label="Staff member"
        error={form.formState.errors.profileId?.message}
        required
      >
        <Select
          id="profileId"
          invalid={!!form.formState.errors.profileId}
          {...form.register('profileId')}
        >
          <option value="">Choose a staff member</option>
          {candidates.map((profile) => (
            <option key={profile.id} value={profile.id}>
              {profile.first_name} {profile.last_name}
              {profile.position ? ` — ${profile.position}` : ''}
            </option>
          ))}
        </Select>
      </Field>

      <Field
        id="title"
        label="Title in department"
        error={form.formState.errors.title?.message}
        hint="Optional, e.g. “Fixtures Officer”."
      >
        <Input id="title" placeholder="Optional" {...form.register('title')} />
      </Field>

      <Field id="isPrimary" label="Primary department">
        <div className="flex items-center gap-2 pt-1">
          <Input
            id="isPrimary"
            type="checkbox"
            className="h-4 w-4"
            {...form.register('isPrimary')}
          />
          <span className="text-sm text-muted-foreground">
            Make this their main department
          </span>
        </div>
      </Field>

      <div className="flex justify-end gap-2 pt-2">
        <Button type="submit" loading={form.formState.isSubmitting}>
          Add member
        </Button>
      </div>
    </form>
  );
}

/**
 * Interactive half of the department detail page: management toolbar,
 * member list with remove / make-head controls, and the edit + add dialogs.
 */
export function DepartmentDetailClient({
  department,
  members,
  profileOptions,
  canManage,
}: {
  department: DepartmentEditTarget;
  members: MemberRow[];
  profileOptions: ProfileOption[];
  canManage: boolean;
}) {
  const router = useRouter();
  const [editOpen, setEditOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [removing, setRemoving] = useState<MemberRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const removeMember = async () => {
    if (!removing) return;
    setBusy(true);
    setError(null);
    const result: ActionResult = await removeMemberAction(department.id, {
      memberId: removing.id,
    });
    setBusy(false);

    if (!result.ok) {
      setError(result.error?.message ?? 'Could not remove the member.');
      return;
    }
    setRemoving(null);
    router.refresh();
  };

  const makeHead = async (member: MemberRow) => {
    setBusy(true);
    setError(null);
    const result: ActionResult = await setDepartmentHeadAction(department.id, {
      headId: member.profile_id,
    });
    setBusy(false);

    if (!result.ok) {
      setError(result.error?.message ?? 'Could not update the department head.');
      return;
    }
    router.refresh();
  };

  const memberIds = members.map((member) => member.profile_id);

  return (
    <>
      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <div>
            <CardTitle>Members</CardTitle>
            <CardDescription>
              {members.length} active member{members.length === 1 ? '' : 's'}
            </CardDescription>
          </div>
          {canManage && (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}>
                <Pencil className="h-4 w-4" aria-hidden />
                Edit
              </Button>
              <Button size="sm" onClick={() => setAddOpen(true)}>
                <UserPlus className="h-4 w-4" aria-hidden />
                Add member
              </Button>
            </div>
          )}
        </CardHeader>

        <CardContent>
          {error && (
            <div
              role="alert"
              className="mb-4 flex items-start gap-2 rounded-md border border-destructive-border bg-destructive-bg px-3 py-2 text-sm text-destructive"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              <span>{error}</span>
            </div>
          )}

          {members.length === 0 ? (
            <EmptyState
              title="No members yet"
              description={
                canManage
                  ? 'Add staff to this department to start assigning work.'
                  : 'Nobody has been added to this department yet.'
              }
            />
          ) : (
            <ul className="divide-y divide-border">
              {members.map((member) => {
                const name = member.profile
                  ? formatFullName(member.profile.first_name, member.profile.last_name)
                  : 'Unknown member';
                const isHead = department.head_id === member.profile_id;
                return (
                  <li
                    key={member.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-3"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary-100 text-xs font-semibold text-primary">
                        {getInitials(
                          member.profile?.first_name ?? '',
                          member.profile?.last_name ?? '',
                        )}
                      </span>
                      <span className="min-w-0">
                        <span className="flex flex-wrap items-center gap-2">
                          <Link
                            href={`/staff/${member.profile_id}`}
                            className="truncate font-medium hover:underline focus-ring rounded"
                          >
                            {name}
                          </Link>
                          {member.is_primary && (
                            <Badge variant="secondary">Primary</Badge>
                          )}
                          {isHead && <Badge variant="info">Head</Badge>}
                        </span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {[
                            member.profile?.position ?? member.profile?.email ?? '',
                            member.title,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-xs text-muted-foreground">
                        Joined {formatDate(member.joined_at)}
                      </span>
                      {canManage && !isHead && (
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={busy}
                          onClick={() => void makeHead(member)}
                        >
                          <Crown className="h-4 w-4" aria-hidden />
                          Make head
                        </Button>
                      )}
                      {canManage && (
                        <Button
                          variant="ghost"
                          size="icon"
                          disabled={busy}
                          aria-label={`Remove ${name} from this department`}
                          onClick={() => {
                            setError(null);
                            setRemoving(member);
                          }}
                        >
                          <Trash2 className="h-4 w-4" aria-hidden />
                        </Button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      <Dialog
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title="Edit department"
        description="Update the department's details and head."
        className="sm:max-w-xl"
      >
        <DepartmentForm
          mode="edit"
          department={department}
          profileOptions={profileOptions}
          onCancel={() => setEditOpen(false)}
          onDone={() => setEditOpen(false)}
        />
      </Dialog>

      <Dialog
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Add member"
        description="Add a staff member to this department."
        className="sm:max-w-lg"
      >
        <AddMemberForm
          departmentId={department.id}
          memberIds={memberIds}
          profileOptions={profileOptions}
          onDone={() => setAddOpen(false)}
        />
      </Dialog>

      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        onConfirm={removeMember}
        title="Remove member?"
        message={
          removing?.profile
            ? `${formatFullName(removing.profile.first_name, removing.profile.last_name)} will no longer be a member of ${department.name}. Their task history is preserved.`
            : 'This person will no longer be a member of this department.'
        }
        confirmLabel="Remove"
        destructive
        loading={busy}
      />
    </>
  );
}
