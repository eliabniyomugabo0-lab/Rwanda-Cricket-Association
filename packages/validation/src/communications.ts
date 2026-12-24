import { z } from 'zod';
import { uuidSchema } from './common';

export const websiteMessageSchema = z.object({
  subject: z.string().trim().min(1, 'Enter a subject').max(200),
  body: z.string().trim().min(1, 'Enter a message').max(5000),
  recipientIds: z.array(uuidSchema).min(1, 'Choose at least one recipient').max(100),
  priority: z.enum(['low', 'normal', 'high', 'critical']),
  idempotencyKey: uuidSchema,
}).superRefine((value, context) => {
  if (new Set(value.recipientIds).size !== value.recipientIds.length) {
    context.addIssue({
      code: 'custom',
      path: ['recipientIds'],
      message: 'A recipient can only be selected once',
    });
  }
});

export type WebsiteMessageInput = z.infer<typeof websiteMessageSchema>;
