import { z } from 'zod';
import { type Action } from '../types.js';

export const assertionSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('text-visible'),
      text: z.string(),
    })
    .strict(),
  z
    .object({
      kind: z.literal('url-matches'),
      pattern: z.string(),
    })
    .strict(),
  z
    .object({
      kind: z.literal('value-equals'),
      variable: z.string(),
      expected: z.string(),
    })
    .strict(),
  z
    .object({
      kind: z.literal('rule'),
      rule: z.string(),
      // Check raw input: JSON.parse creates a real own `__proto__` property, which z.record drops when rebuilding.
      args: z
        .record(z.string())
        .and(
          z.custom<Record<string, string>>((args) =>
            ['__proto__', 'constructor', 'prototype'].every(
              (key) => !Object.keys(Object(args)).includes(key),
            ),
          ),
        ),
    })
    .strict(),
]);

export const actionSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('navigate'),
      url: z.string(),
    })
    .strict(),
  z
    .object({
      kind: z.literal('click'),
      ref: z.string(),
      why: z.string(),
    })
    .strict(),
  z
    .object({
      kind: z.literal('fill'),
      ref: z.string(),
      value: z.string(),
      secret: z.boolean().optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal('select'),
      ref: z.string(),
      option: z.string(),
    })
    .strict(),
  z
    .object({
      kind: z.literal('press'),
      key: z.enum(['Enter', 'Tab', 'Escape', 'ArrowDown', 'ArrowUp']),
    })
    .strict(),
  z
    .object({
      kind: z.literal('wait'),
      for: z.enum(['network-idle', 'text']),
      text: z.string().optional(),
      timeoutMs: z.number().optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal('assert'),
      check: assertionSchema,
    })
    .strict(),
  z
    .object({
      kind: z.literal('extract'),
      ref: z.string(),
      as: z.string(),
    })
    .strict(),
  z
    .object({
      kind: z.literal('done'),
      verdict: z.enum(['pass', 'fail']),
      reason: z.string(),
    })
    .strict(),
]);

const actionListSchema = z.array(actionSchema);

export function parseActions(input: unknown): Action[] {
  if (Array.isArray(input)) {
    return actionListSchema.parse(input);
  }
  return actionListSchema.parse([input]);
}
