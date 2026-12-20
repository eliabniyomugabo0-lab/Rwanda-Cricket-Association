/**
 * Department management schemas (FR-03).
 */

import { z } from 'zod';
import { paginationSchema, sortSchema, uuidSchema } from './common';

/** Department code — short, uppercase, URL-friendly. */
export const departmentCodeSchema = z
  .string()
  .trim()
  .min(2, 'Code must be at least 2 characters')
  .max(12, 'Code must be 12 characters or fewer')
  .regex(/^[A-Z0-9_-]+$/, 'Code may only contain uppercase letters, numbers, - and _')
  .transform((v) => v.toUpperCase());

export const createDepartmentSchema = z.object({
  name: z.string().trim().min(2, 'Department name must be at least 2 characters').max(80),
  code: departmentCodeSchema,
  description: z.string().trim().max(1000).optional().or(z.literal('')),
  headId: uuidSchema.optional().or(z.literal('')),
});
export type CreateDepartmentInput = z.infer<typeof createDepartmentSchema>;

export const updateDepartmentSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  code: departmentCodeSchema.optional(),
  description: z.string().trim().max(1000).optional().or(z.literal('')),
  headId: uuidSchema.optional().or(z.literal('')),
  isActive: z.boolean().optional(),
});
export type UpdateDepartmentInput = z.infer<typeof updateDepartmentSchema>;

export const departmentListQuerySchema = paginationSchema.merge(sortSchema).extend({
  search: z.string().trim().max(100).optional(),
  includeInactive: z.coerce.boolean().default(false),
});
export type DepartmentListQuery = z.infer<typeof departmentListQuerySchema>;

export const addDepartmentMemberSchema = z.object({
  profileId: uuidSchema,
  title: z.string().trim().max(80).optional().or(z.literal('')),
  isPrimary: z.boolean().default(true),
});
export type AddDepartmentMemberInput = z.infer<typeof addDepartmentMemberSchema>;

export const removeDepartmentMemberSchema = z.object({
  memberId: uuidSchema,
});
