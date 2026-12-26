import { z } from 'zod';

const modelSchema = z.object({
  provider: z.string().min(1),
  model: z.string().min(1),
  baseUrl: z.string().url().optional(),
});

const scanSchema = z.object({
  mode: z.enum(['off', 'passive', 'active']).default('off'),
  allowActive: z.boolean().default(false),
});

const scopeSchema = z.object({
  allowedHosts: z.array(z.string().min(1)).min(1),
  authorizedBy: z.string().min(1),
});

const budgetsSchema = z.object({
  maxSteps: z.number().int().positive().default(40),
});

export const qaConfigSchema = z.object({
  baseUrl: z.string().url(),
  scope: scopeSchema,
  scan: scanSchema.default({ mode: 'off', allowActive: false }),
  budgets: budgetsSchema.default({ maxSteps: 40 }),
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
