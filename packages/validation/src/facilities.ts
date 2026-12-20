/**
 * Stadium & facility management schemas (FR-06).
 */

import { z } from 'zod';
import {
  csvArraySchema,
  isoDateSchema,
  optionalTextSchema,
  paginationSchema,
  shortTextSchema,
  sortSchema,
  uuidSchema,
} from './common';

export const facilityTypeEnum = z.enum([
  'ground',
  'pitch',
  'pavilion',
  'stand',
  'nets',
  'storage',
  'office',
  'car_park',
  'utility',
  'other',
]);

export const facilityConditionEnum = z.enum(['excellent', 'good', 'fair', 'poor', 'critical']);
export const facilityStatusEnum = z.enum(['operational', 'restricted', 'closed']);

export const maintenanceStatusEnum = z.enum([
  'reported',
  'assigned',
  'in_progress',
  'on_hold',
  'completed',
  'cancelled',
]);

export const maintenancePriorityEnum = z.enum(['low', 'medium', 'high', 'urgent']);

export const createFacilitySchema = z.object({
  name: shortTextSchema.max(100),
  type: facilityTypeEnum,
  location: z.string().trim().max(120).optional().or(z.literal('')),
  condition: facilityConditionEnum.default('good'),
  status: facilityStatusEnum.default('operational'),
  capacity: z.coerce.number().int().min(0).optional().or(z.literal('')),
  description: optionalTextSchema,
});
export type CreateFacilityInput = z.infer<typeof createFacilitySchema>;

export const updateFacilitySchema = z.object({
  name: shortTextSchema.max(100).optional(),
  type: facilityTypeEnum.optional(),
  location: z.string().trim().max(120).optional().or(z.literal('')),
  condition: facilityConditionEnum.optional(),
  status: facilityStatusEnum.optional(),
  capacity: z.coerce.number().int().min(0).optional().or(z.literal('')),
  description: optionalTextSchema.optional(),
});
export type UpdateFacilityInput = z.infer<typeof updateFacilitySchema>;

export const createMaintenanceSchema = z
  .object({
    facilityId: uuidSchema.optional().or(z.literal('')),
    title: shortTextSchema.max(150),
    description: optionalTextSchema,
    priority: maintenancePriorityEnum.default('medium'),
    assignedTo: uuidSchema.optional().or(z.literal('')),
    scheduledDate: isoDateSchema.optional().or(z.literal('')),
  })
  .refine((v) => !!v.facilityId || !!v.description, {
    message: 'Provide a facility or describe the issue',
    path: ['facilityId'],
  });
export type CreateMaintenanceInput = z.infer<typeof createMaintenanceSchema>;

export const updateMaintenanceSchema = z.object({
  title: shortTextSchema.max(150).optional(),
  description: optionalTextSchema.optional(),
  status: maintenanceStatusEnum.optional(),
  priority: maintenancePriorityEnum.optional(),
  assignedTo: uuidSchema.optional().or(z.literal('')),
  scheduledDate: isoDateSchema.optional().or(z.literal('')),
  resolutionNotes: z.string().trim().max(2000).optional().or(z.literal('')),
});
export type UpdateMaintenanceInput = z.infer<typeof updateMaintenanceSchema>;

export const maintenanceListQuerySchema = paginationSchema.merge(sortSchema).extend({
  search: z.string().trim().max(100).optional(),
  status: csvArraySchema,
  priority: csvArraySchema,
  facilityId: uuidSchema.optional(),
  assignedTo: uuidSchema.optional(),
  overdue: z.coerce.boolean().optional(),
});
export type MaintenanceListQueryInput = z.infer<typeof maintenanceListQuerySchema>;

export const facilityListQuerySchema = paginationSchema.merge(sortSchema).extend({
  search: z.string().trim().max(100).optional(),
  type: csvArraySchema,
  condition: csvArraySchema,
  status: csvArraySchema,
});
export type FacilityListQueryInput = z.infer<typeof facilityListQuerySchema>;
