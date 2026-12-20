/**
 * Reporting & audit query schemas (FR-08).
 */

import { z } from 'zod';
import { dateRangeSchema, paginationSchema, sortSchema, uuidSchema } from './common';

export const reportModuleEnum = z.enum([
  'staff',
  'departments',
  'tasks',
  'inventory',
  'stock_movements',
  'maintenance',
  'activity',
]);

export const reportQuerySchema = dateRangeSchema.extend({
  module: reportModuleEnum,
  departmentId: uuidSchema.optional(),
  format: z.enum(['json', 'csv']).default('json'),
});
export type ReportQueryInput = z.infer<typeof reportQuerySchema>;

export const auditLogQuerySchema = paginationSchema.merge(sortSchema).extend({
  action: z.string().trim().max(30).optional(),
  tableName: z.string().trim().max(60).optional(),
  userId: uuidSchema.optional(),
  from: z.string().optional(),
  to: z.string().optional(),
});
export type AuditLogQueryInput = z.infer<typeof auditLogQuerySchema>;

export const exportRequestSchema = z.object({
  module: reportModuleEnum,
  format: z.enum(['csv', 'xlsx']).default('csv'),
  from: z.string().optional(),
  to: z.string().optional(),
});
export type ExportRequestInput = z.infer<typeof exportRequestSchema>;
