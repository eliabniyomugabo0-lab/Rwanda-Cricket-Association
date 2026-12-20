/**
 * Events, announcements and notification schemas (FR-07).
 */

import { z } from 'zod';
import {
  isoDateTimeSchema,
  mediumTextSchema,
  paginationSchema,
  shortTextSchema,
  sortSchema,
  uuidSchema,
} from './common';

export const eventStatusEnum = z.enum(['draft', 'published', 'ongoing', 'completed', 'cancelled']);
export const audienceEnum = z.enum(['all', 'department']);

export const createEventSchema = z
  .object({
    title: shortTextSchema.max(150),
    description: z.string().trim().max(5000).optional().or(z.literal('')),
    startDate: isoDateTimeSchema,
    endDate: isoDateTimeSchema.optional().or(z.literal('')),
    location: z.string().trim().max(150).optional().or(z.literal('')),
    status: eventStatusEnum.default('draft'),
  })
  .refine((v) => !v.endDate || v.endDate >= v.startDate, {
    message: 'End must be on or after start',
    path: ['endDate'],
  });
export type CreateEventInput = z.infer<typeof createEventSchema>;

export const updateEventSchema = z
  .object({
    title: shortTextSchema.max(150).optional(),
    description: z.string().trim().max(5000).optional().or(z.literal('')),
    startDate: isoDateTimeSchema.optional(),
    endDate: isoDateTimeSchema.optional().or(z.literal('')),
    location: z.string().trim().max(150).optional().or(z.literal('')),
    status: eventStatusEnum.optional(),
  })
  .refine((v) => !v.startDate || !v.endDate || v.endDate >= v.startDate, {
    message: 'End must be on or after start',
    path: ['endDate'],
  });
export type UpdateEventInput = z.infer<typeof updateEventSchema>;

export const eventListQuerySchema = paginationSchema.merge(sortSchema).extend({
  search: z.string().trim().max(100).optional(),
  status: z.enum(['draft', 'published', 'ongoing', 'completed', 'cancelled']).optional(),
  from: z.string().optional(),
  to: z.string().optional(),
});
export type EventListQueryInput = z.infer<typeof eventListQuerySchema>;

export const createAnnouncementSchema = z
  .object({
    title: shortTextSchema.max(150),
    body: mediumTextSchema.max(5000),
    audience: audienceEnum.default('all'),
    departmentId: uuidSchema.optional().or(z.literal('')),
  })
  .refine((v) => v.audience !== 'department' || !!v.departmentId, {
    message: 'Select the department for a department announcement',
    path: ['departmentId'],
  });
export type CreateAnnouncementInput = z.infer<typeof createAnnouncementSchema>;

export const markNotificationsReadSchema = z.object({
  ids: z.array(uuidSchema).min(1).max(200),
  /** When true, marks every unread notification of the caller as read. */
  all: z.boolean().default(false),
});
export type MarkNotificationsReadInput = z.infer<typeof markNotificationsReadSchema>;

export const notificationListQuerySchema = paginationSchema.merge(sortSchema).extend({
  unreadOnly: z.coerce.boolean().default(false),
  type: z.string().trim().max(40).optional(),
});
export type NotificationListQueryInput = z.infer<typeof notificationListQuerySchema>;
