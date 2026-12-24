/**
 * Validation unit tests — these encode documented business rules from the
 * RCA specification (FR-04, FR-05) and MUST pass before release.
 */

import {
  changePasswordSchema,
  correctionRequestSchema,
  createStaffSchema,
  createTaskSchema,
  createTransactionSchema,
  createStockRequestSchema,
  decideStockRequestSchema,
  prepareStockIssueSchema,
  cancelStockRequestSchema,
  notificationPreferenceSchema,
  websiteMessageSchema,
  dmsFileMatches,
  createAnnouncementSchema,
  documentMetaSchema,
  educationSchema,
  experienceSchema,
  loginSchema,
  resetStaffPasswordSchema,
  taskListQuerySchema,
  workflowSchema,
  zodErrorDetails,
} from './index';

describe('auth schemas', () => {
  it('rejects an invalid email', () => {
    const result = loginSchema.safeParse({ email: 'not-an-email', password: 'x' });
    expect(result.success).toBe(false);
  });

  describe('website communication schema', () => {
    const message = {
      subject: 'Training schedule',
      body: 'Please review the updated schedule.',
      recipientIds: ['11111111-1111-4111-8111-111111111111'],
      priority: 'normal',
      idempotencyKey: '22222222-2222-4222-8222-222222222222',
    };

    it('accepts a message to an active staff recipient', () => {
      expect(websiteMessageSchema.safeParse(message).success).toBe(true);
    });

    describe('DMS file content checks', () => {
      it('requires PDF, JPEG, and PNG signatures to match MIME type and extension', () => {
        expect(dmsFileMatches(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]), 'policy.pdf', 'application/pdf')).toBe(true);
        expect(dmsFileMatches(new Uint8Array([0xff, 0xd8, 0xff]), 'scan.jpg', 'image/jpeg')).toBe(true);
        expect(dmsFileMatches(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), 'sig.png', 'image/png')).toBe(true);
        expect(dmsFileMatches(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]), 'policy.png', 'image/png')).toBe(false);
        expect(dmsFileMatches(new Uint8Array([0x00, 0x00, 0x00]), 'policy.pdf', 'application/pdf')).toBe(false);
      });
    });

    it('rejects duplicate recipients and messages outside the supported bounds', () => {
      expect(
        websiteMessageSchema.safeParse({
          ...message,
          recipientIds: [...message.recipientIds, ...message.recipientIds],
        }).success,
      ).toBe(false);
      expect(websiteMessageSchema.safeParse({ ...message, body: ' ' }).success).toBe(false);
    });
  });

  it('normalises email to lowercase', () => {
    const result = loginSchema.safeParse({ email: '  USER@RCA.RW ', password: 'secret1234' });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.email).toBe('user@rca.rw');
  });

  it('rejects a password without a number', () => {
    const result = changePasswordSchema.safeParse({
      currentPassword: 'oldpassword1',
      newPassword: 'longpasswordonly',
      confirmPassword: 'longpasswordonly',
    });
    expect(result.success).toBe(false);
  });
});

describe('createTaskSchema (FR-04)', () => {
  const base = {
    title: 'Prepare ground for training',
    priority: 'high',
    source: 'operations',
    departmentId: '',
    assigneeIds: ['3f8b1c9e-0000-4000-8000-000000000001'],
    startDate: '2026-12-11',
    dueDate: '2026-12-15',
    status: 'assigned',
  };

  it('accepts a valid task (TC-TASK-001)', () => {
    const result = createTaskSchema.safeParse(base);
    expect(result.success).toBe(true);
  });

  it('rejects a due date before the start date (TC-TASK-002)', () => {
    const result = createTaskSchema.safeParse({ ...base, startDate: '2026-12-20', dueDate: '2026-12-10' });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(zodErrorDetails(result.error).dueDate?.[0]).toContain('on or after');
    }
  });

  it('rejects a non-draft task with no assignees', () => {
    const result = createTaskSchema.safeParse({ ...base, assigneeIds: [] });
    expect(result.success).toBe(false);
  });

  it('allows a draft task with no assignees', () => {
    const result = createTaskSchema.safeParse({ ...base, status: 'draft', assigneeIds: [] });
    expect(result.success).toBe(true);
  });
});

describe('createTransactionSchema (FR-05)', () => {
  const itemId = '3f8b1c9e-0000-4000-8000-000000000001';

  it('requires a recipient for issuance', () => {
    const result = createTransactionSchema.safeParse({
      itemId,
      type: 'issuance',
      quantity: 2,
      requiresApproval: false,
    });
    expect(result.success).toBe(false);
  });

  it('requires a reason for adjustments', () => {
    const result = createTransactionSchema.safeParse({
      itemId,
      type: 'adjustment',
      quantity: 1,
      notes: '',
      requiresApproval: true,
    });
    expect(result.success).toBe(false);
  });

  it('rejects a quantity below 1', () => {
    const result = createTransactionSchema.safeParse({
      itemId,
      type: 'addition',
      quantity: 0,
      requiresApproval: false,
    });
    expect(result.success).toBe(false);
  });
});

describe('document workflow schema', () => {
  const workflow = {
    categoryId: '11111111-1111-4111-8111-111111111111',
    name: 'Standard approval',
    steps: [
      {
        kind: 'review',
        title: 'Review document',
        assigneeKind: 'role',
        assigneeRef: 'association_management',
      },
      {
        kind: 'issue',
        title: 'Issue document',
        assigneeKind: 'role',
        assigneeRef: 'association_management',
      },
    ],
  };

  it('requires exactly one required sequential issue step at the end', () => {
    expect(workflowSchema.safeParse(workflow).success).toBe(true);
    expect(workflowSchema.safeParse({
      ...workflow,
      steps: workflow.steps.map((step) => ({ ...step, kind: 'review' })),
    }).success).toBe(false);
    expect(workflowSchema.safeParse({
      ...workflow,
      steps: [
        { ...workflow.steps[0]!, kind: 'issue' },
        workflow.steps[1]!,
      ],
    }).success).toBe(false);
    expect(workflowSchema.safeParse({
      ...workflow,
      steps: [
        workflow.steps[0]!,
        { ...workflow.steps[1]!, required: false },
      ],
    }).success).toBe(false);
  });
});

describe('stock request workflow schemas (FR-05)', () => {
  const itemId = '3f8b1c9e-0000-4000-8000-000000000001';
  const requestItemId = '3f8b1c9e-0000-4000-8000-000000000002';

  it('requires a valid line and prevents duplicate item lines', () => {
    const base = { purpose: 'Training equipment', items: [{ itemId, quantity: 2 }] };
    expect(createStockRequestSchema.safeParse(base).success).toBe(true);
    expect(createStockRequestSchema.safeParse({
      ...base,
      items: [...base.items, { itemId, quantity: 1 }],
    }).success).toBe(false);
    expect(createStockRequestSchema.safeParse({ ...base, items: [] }).success).toBe(false);
  });

  it('requires a reason to reject and some approved quantity to approve', () => {
    expect(decideStockRequestSchema.safeParse({ decision: 'reject', notes: '' }).success).toBe(false);
    expect(decideStockRequestSchema.safeParse({ decision: 'approve', approvedItems: [] }).success).toBe(false);
    expect(decideStockRequestSchema.safeParse({
      decision: 'approve',
      approvedItems: [{ requestItemId, quantity: 1 }],
    }).success).toBe(true);
  });

  it('requires positive issue quantity and a cancellation reason', () => {
    expect(prepareStockIssueSchema.safeParse({ requestItemId, quantity: 0 }).success).toBe(false);
    expect(cancelStockRequestSchema.safeParse({ reason: 'duplicate' }).success).toBe(true);
    expect(cancelStockRequestSchema.safeParse({ reason: ' ' }).success).toBe(false);
  });
});

describe('notification preference schema (FR-07)', () => {
  it('accepts known events and rejects unknown event keys', () => {
    expect(notificationPreferenceSchema.safeParse({ eventKey: 'inventory_low_stock', enabled: false }).success).toBe(true);
    expect(notificationPreferenceSchema.safeParse({ eventKey: 'not_a_notification', enabled: false }).success).toBe(false);
  });
});

describe('createAnnouncementSchema (FR-07)', () => {
  it('requires a department when audience is department', () => {
    const result = createAnnouncementSchema.safeParse({
      title: 'Pitch closed',
      body: 'The main pitch is closed for renovation.',
      audience: 'department',
      departmentId: '',
    });
    expect(result.success).toBe(false);
  });
});

describe('taskListQuerySchema', () => {
  it('coerces comma-separated status filters', () => {
    const result = taskListQuerySchema.parse({ status: 'assigned,in_progress', page: '2' });
    expect(result.status).toEqual(['assigned', 'in_progress']);
    expect(result.page).toBe(2);
  });

  it('applies default pagination', () => {
    const result = taskListQuerySchema.parse({});
    expect(result.page).toBe(1);
    expect(result.pageSize).toBe(20);
  });
});

describe('staff credentials (FR-02)', () => {
  const staffBase = {
    email: 'coach@rca.rw',
    firstName: 'Test',
    lastName: 'Coach',
    role: 'staff' as const,
  };

  it('requires an administrator-set password on create', () => {
    expect(createStaffSchema.safeParse(staffBase).success).toBe(false);
    expect(
      createStaffSchema.safeParse({ ...staffBase, password: 'SetByAdmin2026' }).success,
    ).toBe(true);
  });

  it('rejects weak passwords on create and reset', () => {
    expect(createStaffSchema.safeParse({ ...staffBase, password: 'weak' }).success).toBe(false);
    expect(
      resetStaffPasswordSchema.safeParse({
        userId: '3f8b1c9e-0000-4000-8000-000000000001',
        password: 'longpasswordonly',
      }).success,
    ).toBe(false);
    expect(
      resetStaffPasswordSchema.safeParse({
        userId: '3f8b1c9e-0000-4000-8000-000000000001',
        password: 'ResetByAdmin2026',
      }).success,
    ).toBe(true);
  });

  it('rejects contract end before contract start', () => {
    const result = createStaffSchema.safeParse({
      ...staffBase,
      password: 'SetByAdmin2026',
      contractStartDate: '2027-01-01',
      contractEndDate: '2026-01-01',
    });
    expect(result.success).toBe(false);
  });
});

describe('staff profile completion schemas (FR-02)', () => {
  it('rejects education completion before start year', () => {
    const result = educationSchema.safeParse({
      institution: 'University of Rwanda',
      level: 'bachelor',
      startYear: 2020,
      endYear: 2018,
    });
    expect(result.success).toBe(false);
  });

  it('rejects experience end before start', () => {
    const result = experienceSchema.safeParse({
      employer: 'Rwanda Cricket',
      position: 'Coach',
      startDate: '2024-02-01',
      endDate: '2024-01-01',
    });
    expect(result.success).toBe(false);
  });

  it('rejects documents over 10 MB or with unapproved mime types', () => {
    const base = {
      title: 'Contract',
      category: 'employment_contract',
      storagePath: 'abc/file.pdf',
      fileName: 'file.pdf',
      mimeType: 'application/pdf',
      fileSizeBytes: 1024,
    };
    expect(documentMetaSchema.safeParse(base).success).toBe(true);
    expect(documentMetaSchema.safeParse({ ...base, fileSizeBytes: 11 * 1024 * 1024 }).success).toBe(false);
    expect(documentMetaSchema.safeParse({ ...base, mimeType: 'text/plain' }).success).toBe(false);
  });

  it('only allows whitelisted correction fields', () => {
    expect(
      correctionRequestSchema.safeParse({ fieldName: 'role', requestedValue: 'super_admin' }).success,
    ).toBe(false);
    expect(
      correctionRequestSchema.safeParse({ fieldName: 'phone', requestedValue: '+250788000000' }).success,
    ).toBe(true);
  });
});
