/**
 * Authentication & account schemas (FR-01).
 */

import { z } from 'zod';
import { emailSchema, passwordSchema, uuidSchema } from './common';

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Password is required'),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const forgotPasswordSchema = z.object({
  email: emailSchema,
});
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;

export const resetPasswordSchema = z
  .object({
    password: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((v) => v.password === v.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

/**
 * Change-password requires the CURRENT password even for an authenticated
 * session — protects against session-hijack privilege escalation.
 */
export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Current password is required'),
    newPassword: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((v) => v.newPassword === v.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  })
  .refine((v) => v.currentPassword !== v.newPassword, {
    message: 'New password must differ from current password',
    path: ['newPassword'],
  });
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

export const updateProfileSchema = z.object({
  firstName: z.string().trim().min(2, 'First name must be at least 2 characters').max(60),
  lastName: z.string().trim().min(2, 'Last name must be at least 2 characters').max(60),
  phone: z
    .string()
    .trim()
    .max(20)
    .regex(/^[+0-9()\-.\s]*$/, 'Phone number contains invalid characters')
    .optional()
    .or(z.literal('')),
  position: z.string().trim().max(80).optional().or(z.literal('')),
  bio: z.string().trim().max(1000).optional().or(z.literal('')),
});
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;

export const activateAccountSchema = z.object({
  userId: uuidSchema,
  role: z.enum([
    'super_admin',
    'association_management',
    'operations_manager',
    'department_head',
    'staff',
    'external_user',
  ]),
  departmentId: uuidSchema.optional(),
});
export type ActivateAccountInput = z.infer<typeof activateAccountSchema>;
