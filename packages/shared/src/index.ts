/**
 * `@rca/shared` — platform-agnostic business logic and helpers.
 *
 * Rules of this package:
 *  - NO React, React Native, DOM or Supabase imports;
 *  - pure functions only, so web, mobile and tests share one implementation;
 *  - business rules live here, never duplicated in either app.
 */

export * from './cn';
export * from './constants';
export * from './format';
export * from './task';
export * from './inventory';
export * from './permissions';
export * from './errors';
export * from './mappers';
export * from './document-workflow';
