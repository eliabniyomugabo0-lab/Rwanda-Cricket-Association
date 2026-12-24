/**
 * RCA validation schemas — single source of input rules.
 *
 *   import { createTaskSchema, type CreateTaskInput } from '@rca/validation';
 *
 * Client: pass to `zodResolver(schema)` in React Hook Form.
 * Server: call `schema.safeParse(body)` in every Route Handler / Edge Function.
 */

export * from './common';
export * from './auth';
export * from './staff';
export * from './departments';
export * from './tasks';
export * from './inventory';
export * from './facilities';
export * from './events';
export * from './reports';
export * from './documents';
export * from './notifications';
export * from './communications';
