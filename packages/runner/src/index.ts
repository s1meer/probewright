export const version = '0.1.0';

export { openScopedSession } from './browser.js';
export type { ScopedSession } from './browser.js';
export { driveQaTest, getPartialUsage } from './driveTest.js';
export type {
  DriveTestOptions,
  DriveTestResult,
  DriveTestStatus,
  DriveTestUsage,
} from './driveTest.js';
export { createModelAdapter } from './model/createModelAdapter.js';
export type { ModelAdapter, ModelSettings } from './model/types.js';
export { KNOWN_RULE_NAMES } from './assertions.js';
export type { CheckRecord, CheckStatus } from './assertions.js';
export { MissingSecretError, OffScopeRequestError } from './errors.js';
