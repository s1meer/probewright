import type { QaConfig } from '@probewright/core';
import type { CheckRecord } from '../assertions.js';
import type { ModelAdapter } from '../model/types.js';

// Week 6 Round 1 implemented exactly one role — the deterministic,
// zero-LLM surface-map explorer (agent/explorer.ts). Round 2 adds four
// more: flow (agent/flow.ts), logic (agent/logic.ts), passive-security
// (agent/passiveSecurity.ts), and authz (agent/authz.ts).
export type AgentRole =
  'explorer' | 'flow' | 'logic' | 'passive-security' | 'authz';

// One thing a single agent observed — a link/form field it found on a
// page, or an endpoint its session actually requested. Not necessarily
// a model prompt/reply pair (the explorer makes zero model calls) —
// "exchange" here means any one observed interaction worth recording on
// the shared board, broad enough for a later round's model-driven roles
// to record their own model exchanges through the same shape.
export interface ObservedExchange {
  role: AgentRole;
  kind: 'navigate' | 'endpoint' | 'link' | 'form-field';
  method: string;
  url: string;
  /** Free-text context: an element's accessible name, a resource type, etc. */
  detail?: string;
  observedAt: number;
}

// Shared state every worker in a bounded pool (agent/coordinator.ts)
// reads from and writes to, so concurrent agents don't duplicate work
// or double-record the same observation. Mutation only ever happens
// through the methods below (agent/board.ts's createRunBoard) — the
// data properties are read-only views.
export interface RunBoard {
  readonly visitedUrls: ReadonlySet<string>;
  readonly exchanges: readonly ObservedExchange[];
  /** Reuses the existing Expect:/rule: check shape — empty until a
   * later round's role actually runs assertions; the explorer never
   * populates this (it makes no pass/fail judgment, only maps the
   * surface). */
  readonly checks: readonly CheckRecord[];
  /** Claims a URL for the caller; true the first time, false on every
   * later call for the same URL (from any worker). */
  tryVisit(url: string): boolean;
  /** Records an exchange unless an earlier one (from any worker) had
   * the exact same deterministic dedupe key; returns whether it was
   * newly recorded. */
  recordExchange(exchange: ObservedExchange): boolean;
  recordCheck(check: CheckRecord): void;
}

// The minimal shape every worker (agent/flow.ts, agent/logic.ts,
// agent/passiveSecurity.ts, agent/authz.ts) needs from the pool: the
// shared board and the target's own config. agent/coordinator.ts's
// WorkerContext extends this with callModel/readOnly for the one role
// (flow) that actually calls a model — every other role's function
// signature stays narrowed to just this, so a test for them never has
// to fabricate a fake callModel it'll never use. A full WorkerContext
// satisfies this structurally, so runWorkerPool's own context can be
// passed to any worker function unchanged.
export interface WorkerBoardContext {
  readonly board: RunBoard;
  readonly qaConfig: QaConfig;
}

export interface AutonomousConfig {
  qaConfig: QaConfig;
  model: ModelAdapter;
  /** Defaults to 2, capped at 3 — see agent/coordinator.ts's resolveMaxConcurrency. */
  maxConcurrency?: number;
  /** Per-agent step/model-call ceiling, independent of the pool's shared budget. */
  maxStepsPerAgent?: number;
  /** Defaults to true — see agent/coordinator.ts's normalizeAutonomousConfig. */
  readOnly?: boolean;
}
