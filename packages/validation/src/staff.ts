/**
 * Staff (profile) management schemas (FR-02).
 */

import { z } from 'zod';
import { isoDateSchema, paginationSchema, passwordSchema, sortSchema, uuidSchema } from './common';

/** Allowed roles when assigning a role to a staff member. */
export const roleEnum = z.enum([
  'super_admin',
  'association_management',
  'operations_manager',
  'department_head',
  'staff',
  'external_user',
]);

export const employeeStatusEnum = z.enum(['active', 'inactive', 'on_leave']);

/* Mirrors @rca/types enums + migration 00004 CHECK constraints. */
export const genderEnum = z.enum(['female', 'male', 'other', 'prefer_not_to_say']);
export const maritalStatusEnum = z.enum(['single', 'married', 'divorced', 'widowed', 'other']);
export const employmentTypeEnum = z.enum(['full_time', 'part_time', 'contract', 'seasonal', 'intern', 'volunteer']);
export const positionStatusEnum = z.enum(['substantive', 'acting', 'interim']);
export const educationLevelEnum = z.enum(['primary', 'secondary', 'certificate', 'diploma', 'bachelor', 'master', 'doctorate', 'other']);
export const documentCategoryEnum = z.enum([
  'employment_contract', 'appointment_letter', 'national_id', 'academic_certificate',
  'professional_certificate', 'cv_resume', 'recommendation_letter', 'training_certificate', 'other',
]);
export const documentMimeEnum = z.enum(['application/pdf', 'image/jpeg', 'image/png']);
export const verificationStatusEnum = z.enum(['pending', 'verified', 'rejected']);
export const correctionFieldEnum = z.enum([
  'first_name', 'last_name', 'middle_name', 'legal_name', 'phone', 'alternate_phone',
  'personal_email', 'residential_address', 'marital_status', 'gender', 'date_of_birth',
]);
export const vacancyStatusEnum = z.enum(['open', 'closed', 'filled', 'on_hold']);

const phonePattern = /^[+0-9()\-.\s]*$/;

/** Optional-at-RCA completion fields shared by create/update. */
const completionFields = {
  middleName: z.string().trim().min(2).max(60).optional().or(z.literal('')),
  legalName: z.string().trim().max(161).optional().or(z.literal('')),
  dateOfBirth: isoDateSchema.optional().or(z.literal('')),
  gender: genderEnum.optional().or(z.literal('')),
  maritalStatus: maritalStatusEnum.optional().or(z.literal('')),
  alternatePhone: z.string().trim().regex(phonePattern, 'Phone number contains invalid characters').optional().or(z.literal('')),
  personalEmail: z.email('Enter a valid email address').max(254).optional().or(z.literal('')),
  residentialAddress: z.string().trim().max(255).optional().or(z.literal('')),
  employmentType: employmentTypeEnum.optional().or(z.literal('')),
  positionStatus: positionStatusEnum.optional().or(z.literal('')),
  workLocation: z.string().trim().max(120).optional().or(z.literal('')),
  contractStartDate: isoDateSchema.optional().or(z.literal('')),
  contractEndDate: isoDateSchema.optional().or(z.literal('')),
  supervisorId: uuidSchema.optional().or(z.literal('')),
};

function contractDatesRefine(v: { contractStartDate?: string; contractEndDate?: string }): boolean {
  return !v.contractStartDate || !v.contractEndDate || v.contractEndDate >= v.contractStartDate;
}

/** Create a staff record. `email` is required because the account must exist.
 *  `password` is the member's initial sign-in password, set by the
 *  administrator creating the account (never shared between members). */
export const createStaffSchema = z.object({
  email: z.email('Enter a valid email address').max(254),
  password: passwordSchema,
  firstName: z.string().trim().min(2, 'First name must be at least 2 characters').max(60),
  lastName: z.string().trim().min(2, 'Last name must be at least 2 characters').max(60),
  phone: z
    .string()
    .trim()
    .regex(/^[+0-9()\-.\s]*$/, 'Phone number contains invalid characters')
    .optional()
    .or(z.literal('')),
  position: z.string().trim().max(80).optional().or(z.literal('')),
  employeeNumber: z.string().trim().max(30).optional().or(z.literal('')),
  hireDate: isoDateSchema.optional().or(z.literal('')),
  departmentId: uuidSchema.optional().or(z.literal('')),
  role: roleEnum.default('staff'),
  bio: z.string().trim().max(1000).optional().or(z.literal('')),
  ...completionFields,
}).refine(contractDatesRefine, {
  path: ['contractEndDate'],
  message: 'Contract end must be on or after the start date',
});
export type CreateStaffInput = z.infer<typeof createStaffSchema>;

/** Update an existing staff record. All fields optional (partial update). */
export const updateStaffSchema = z.object({
  firstName: z.string().trim().min(2).max(60).optional(),
  lastName: z.string().trim().min(2).max(60).optional(),
  phone: z
    .string()
    .trim()
    .regex(/^[+0-9()\-.\s]*$/, 'Phone number contains invalid characters')
    .optional()
    .or(z.literal('')),
  position: z.string().trim().max(80).optional().or(z.literal('')),
  employeeNumber: z.string().trim().max(30).optional().or(z.literal('')),
  hireDate: isoDateSchema.optional().or(z.literal('')),
  departmentId: uuidSchema.optional().or(z.literal('')),
  role: roleEnum.optional(),
  status: z.enum(['active', 'inactive', 'suspended']).optional(),
  employeeStatus: employeeStatusEnum.optional(),
  bio: z.string().trim().max(1000).optional().or(z.literal('')),
  avatarUrl: z.string().trim().max(2048).optional().or(z.literal('')),
  ...completionFields,
}).refine(contractDatesRefine, {
  path: ['contractEndDate'],
  message: 'Contract end must be on or after the start date',
});
export type UpdateStaffInput = z.infer<typeof updateStaffSchema>;

/** Directory listing filters. */
export const staffListQuerySchema = paginationSchema.merge(sortSchema).extend({
  search: z.string().trim().max(100).optional(),
  departmentId: uuidSchema.optional(),
  role: roleEnum.optional(),
  status: z.enum(['active', 'inactive', 'suspended']).optional(),
  employmentStatus: employeeStatusEnum.optional(),
  position: z.string().trim().max(80).optional(),
});
export type StaffListQuery = z.infer<typeof staffListQuerySchema>;

/** Change a staff member's account status (activate / deactivate / suspend). */
export const setStaffStatusSchema = z.object({
  status: z.enum(['active', 'inactive', 'suspended']),
  reason: z.string().trim().max(500).optional(),
});
export type SetStaffStatusInput = z.infer<typeof setStaffStatusSchema>;

/** Administrator-set password reset for an existing member (FR-02). */
export const resetStaffPasswordSchema = z.object({
  userId: uuidSchema,
  password: passwordSchema,
});
export type ResetStaffPasswordInput = z.infer<typeof resetStaffPasswordSchema>;

/** One education record on a staff profile. */
export const educationSchema = z
  .object({
    institution: z.string().trim().min(2, 'Institution is required').max(160),
    level: educationLevelEnum,
    qualification: z.string().trim().max(160).optional().or(z.literal('')),
    fieldOfStudy: z.string().trim().max(160).optional().or(z.literal('')),
    startYear: z.coerce.number().int().min(1950).max(2100).optional(),
    endYear: z.coerce.number().int().min(1950).max(2100).optional(),
    certificateDocumentId: uuidSchema.optional().or(z.literal('')),
  })
  .refine((v) => v.endYear === undefined || v.startYear === undefined || v.endYear >= v.startYear, {
    path: ['endYear'],
    message: 'Completion year must be on or after the start year',
  });
export type EducationInput = z.infer<typeof educationSchema>;

/** One previous-employment record on a staff profile. */
export const experienceSchema = z
  .object({
    employer: z.string().trim().min(2, 'Employer is required').max(160),
    position: z.string().trim().min(2, 'Position is required').max(120),
    industry: z.string().trim().max(80).optional().or(z.literal('')),
    startDate: isoDateSchema,
    endDate: isoDateSchema.optional().or(z.literal('')),
    responsibilities: z.string().trim().max(1000).optional().or(z.literal('')),
    skills: z.string().trim().max(500).optional().or(z.literal('')),
  })
  .refine((v) => !v.endDate || v.endDate >= v.startDate, {
    path: ['endDate'],
    message: 'End date must be on or after the start date',
  });
export type ExperienceInput = z.infer<typeof experienceSchema>;

/** Emergency contact record (confidential). */
export const emergencyContactSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required').max(120),
  relationship: z.string().trim().min(2, 'Relationship is required').max(60),
  primaryPhone: z.string().trim().regex(phonePattern, 'Enter a valid phone number').min(7).max(20),
  alternatePhone: z.string().trim().regex(phonePattern, 'Phone number contains invalid characters').max(20).optional().or(z.literal('')),
  address: z.string().trim().max(255).optional().or(z.literal('')),
  isPrimary: z.boolean().optional(),
});
export type EmergencyContactInput = z.infer<typeof emergencyContactSchema>;

/** Metadata registered after a document file has been uploaded. */
export const documentMetaSchema = z
  .object({
    title: z.string().trim().min(2, 'Title is required').max(160),
    category: documentCategoryEnum,
    storagePath: z.string().trim().min(1).max(500),
    fileName: z.string().trim().min(1).max(255),
    mimeType: documentMimeEnum,
    fileSizeBytes: z.number().int().positive().max(10485760, 'File must be 10 MB or smaller'),
    issueDate: isoDateSchema.optional().or(z.literal('')),
    expiryDate: isoDateSchema.optional().or(z.literal('')),
    supersedesId: uuidSchema.optional().or(z.literal('')),
  })
  .refine((v) => !v.expiryDate || !v.issueDate || v.expiryDate >= v.issueDate, {
    path: ['expiryDate'],
    message: 'Expiry date must be on or after the issue date',
  });
export type DocumentMetaInput = z.infer<typeof documentMetaSchema>;

/** Document verification decision (authorised HR only). */
export const verifyDocumentSchema = z.object({
  status: verificationStatusEnum,
  notes: z.string().trim().max(500).optional().or(z.literal('')),
});
export type VerifyDocumentInput = z.infer<typeof verifyDocumentSchema>;

/** Staff self-service correction request. */
export const correctionRequestSchema = z.object({
  fieldName: correctionFieldEnum,
  requestedValue: z.string().trim().min(1, 'Enter the corrected value').max(500),
  reason: z.string().trim().max(500).optional().or(z.literal('')),
});
export type CorrectionRequestInput = z.infer<typeof correctionRequestSchema>;

/** Review decision for a correction request. */
export const reviewCorrectionSchema = z.object({
  status: z.enum(['approved', 'rejected']),
  notes: z.string().trim().max(500).optional().or(z.literal('')),
});
export type ReviewCorrectionInput = z.infer<typeof reviewCorrectionSchema>;

/** Recruitment vacancy (separate from employee profiles). */
export const vacancySchema = z
  .object({
    title: z.string().trim().min(2, 'Title is required').max(120),
    departmentId: uuidSchema.optional().or(z.literal('')),
    description: z.string().trim().max(2000).optional().or(z.literal('')),
    qualifications: z.string().trim().max(1000).optional().or(z.literal('')),
    employmentType: employmentTypeEnum.optional().or(z.literal('')),
    positionsCount: z.coerce.number().int().min(1).max(100).default(1),
    status: vacancyStatusEnum.optional(),
    postedDate: isoDateSchema.optional().or(z.literal('')),
    closingDate: isoDateSchema.optional().or(z.literal('')),
  })
  .refine((v) => !v.closingDate || !v.postedDate || v.closingDate >= v.postedDate, {
    path: ['closingDate'],
    message: 'Closing date must be on or after the posted date',
  });
export type VacancyInput = z.infer<typeof vacancySchema>;
