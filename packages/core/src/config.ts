import { z } from 'zod';

const modelSchema = z.object({
  provider: z.string().min(1),
  model: z.string().min(1),
  baseUrl: z.string().url().optional(),
  /** USD price per input token for this model (optional; required to enforce budgets.maxCostUsd). */
  costPerInputTokenUsd: z.number().nonnegative().optional(),
  /** USD price per output token for this model (optional; required to enforce budgets.maxCostUsd). */
  costPerOutputTokenUsd: z.number().nonnegative().optional(),
});

const scanSchema = z
  .object({
    mode: z.enum(['off', 'passive', 'active']).default('off'),
  })
  .strict();

const scopeSchema = z.object({
  allowedHosts: z.array(z.string().min(1)).min(1),
  authorizedBy: z.string().min(1),
});

const budgetsSchema = z.object({
  /** Maximum number of steps allowed in a single run/scan. */
  maxStepsPerRun: z.number().int().min(1).default(40),
  /** Maximum number of actions allowed in a single planned batch (enforced by checkBatch; schema caps at 8). */
  maxActionsPerBatch: z.number().int().min(1).max(8).default(8),
  /** Maximum number of model tokens allowed across a single run (optional). */
  maxTokensPerRun: z.number().int().min(1).optional(),
  /** Maximum model cost in USD allowed across a single run (optional). */
  maxCostUsd: z.number().positive().optional(),
  /** Maximum number of model.generate calls (including retries) allowed across a single run (optional). */
  maxModelCallsPerRun: z.number().int().min(1).optional(),
});

export const qaConfigSchema = z.object({
  baseUrl: z.string().url(),
  scope: scopeSchema,
  scan: scanSchema.default({ mode: 'off' }),
  budgets: budgetsSchema.default({ maxStepsPerRun: 40, maxActionsPerBatch: 8 }),
  models: z.object({
    planner: modelSchema,
    writer: modelSchema,
    judge: modelSchema,
  }),
});

export type QaConfig = z.infer<typeof qaConfigSchema>;

export function parseQaConfig(input: unknown): QaConfig {
  return qaConfigSchema.parse(input);
}
