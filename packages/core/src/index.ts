export const version = '0.1.0';

export { parseActions, actionSchema } from './parser/actions.js';
export { parseQaFile } from './qa/parseQaFile.js';
export { checkBatch } from './policy/checkBatch.js';
export type { BatchResult } from './policy/checkBatch.js';
export { hostAllowed } from './policy/hostAllowed.js';
export { parseQaConfig } from './config.js';
export type { QaConfig } from './config.js';
export type { Action } from './types.js';
export type {
  ParseQaFileOptions,
  QaArgValue,
  QaExpect,
  QaFile,
  QaRule,
  QaSecretRef,
  QaStep,
  QaTest,
} from './qa/parseQaFile.js';
