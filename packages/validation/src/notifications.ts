import { z } from 'zod';
import { NOTIFICATION_TYPES } from '@rca/types';

export const notificationPreferenceSchema = z.object({
  eventKey: z.enum(NOTIFICATION_TYPES),
  enabled: z.boolean(),
});
export type NotificationPreferenceInput = z.infer<typeof notificationPreferenceSchema>;
