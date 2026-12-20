'use client';

import { Pencil, Power } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog, Dialog } from '@/components/ui/dialog';
import { Select } from '@/components/ui/input';
import { Field } from '@/components/ui/label';
import type { Department, Profile } from '@rca/types';
import { setStaffStatusAction, type ActionResult } from '../actions';
import { StaffForm } from '../staff-form';

/**
 * Edit + account lifecycle controls on the staff profile page.
 * Destructive actions always go through a confirmation dialog.
 */
export function StaffEditPanel({
  profile,
  departments,
  supervisors = [],
  canEdit,
  canManageRoles,
  canDeactivate,
  isSelf,
}: {
  profile: Profile;
  departments: Department[];
  supervisors?: { id: string; name: string }[];
  canEdit: boolean;
  canManageRoles: boolean;
  canDeactivate: boolean;
  isSelf: boolean;
}) {
  const [editOpen, setEditOpen] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const [nextStatus, setNextStatus] = useState<Profile['status']>(
    profile.status === 'active' ? 'inactive' : 'active',
  );
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const applyStatus = async () => {
    setConfirming(true);
    setError(null);
    const result: ActionResult = await setStaffStatusAction(profile.id, { status: nextStatus });
    setConfirming(false);

    if (!result.ok) {
      setError(result.error?.message ?? 'Could not update the account status.');
      return;
    }
    setStatusOpen(false);
  };

  if (!canEdit && !canDeactivate) return null;

  return (
    <>
      {canEdit && (
        <Button variant="outline" onClick={() => setEditOpen(true)}>
          <Pencil className="h-4 w-4" aria-hidden />
          Edit
        </Button>
      )}

      {canDeactivate && !isSelf && (
        <Button
          variant={profile.status === 'active' ? 'destructive' : 'default'}
          onClick={() => {
            setNextStatus(profile.status === 'active' ? 'inactive' : 'active');
            setError(null);
            setStatusOpen(true);
          }}
        >
          <Power className="h-4 w-4" aria-hidden />
          {profile.status === 'active' ? 'Deactivate' : 'Reactivate'}
        </Button>
      )}

      <Dialog
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title="Edit staff member"
        description="Update profile and organisational details."
        className="sm:max-w-2xl"
      >
        <StaffForm
          mode="edit"
          profile={profile}
          departments={departments}
          supervisors={supervisors}
          canManageRoles={canManageRoles}
          onCancel={() => setEditOpen(false)}
          onDone={() => setEditOpen(false)}
        />
      </Dialog>

      <ConfirmDialog
        open={statusOpen}
        onClose={() => setStatusOpen(false)}
        onConfirm={applyStatus}
        title={nextStatus === 'active' ? 'Reactivate account?' : 'Deactivate account?'}
        message={
          nextStatus === 'active'
            ? `${profile.first_name} ${profile.last_name} will be able to sign in again.`
            : `${profile.first_name} ${profile.last_name} will be signed out immediately and will no longer be able to sign in. Their records and history are preserved.`
        }
        confirmLabel={nextStatus === 'active' ? 'Reactivate' : 'Deactivate'}
        destructive={nextStatus !== 'active'}
        loading={confirming}
      />

      {error && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {error}
        </p>
      )}
    </>
  );
}
