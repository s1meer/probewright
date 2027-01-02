import type { Page } from 'playwright';
import {
  checkBatch,
  parseActions,
  type Action,
  type QaConfig,
  type QaStep,
  type QaTest,
} from '@probewright/core';
import type { ScopedSession } from './browser.js';
import type {
  ModelAdapter,
  ModelElement,
  ModelRequest,
} from './model/types.js';
import { redactKnownSecrets, resolveVars } from './textHelpers.js';
import { runExpect, runRule, type CheckRecord } from './assertions.js';
import { MissingSecretError } from './errors.js';

const SECRET_PLACEHOLDER_PATTERN = /^\{\{([A-Za-z_][A-Za-z0-9_-]*)\}\}$/;

export interface DriveTestOptions {
  test: QaTest;
  frontMatter: Record<string, unknown>;
  config: QaConfig;
  session: ScopedSession;
  model: ModelAdapter;
}

// Computed from state.checks once every step has run (Week 5 Round 5a):
// - any check FAILED                      -> 'FAIL'
// - else any check is UNVERIFIED          -> 'UNVERIFIED'
// - else at least one check, all PASS     -> 'PASS'
// - else (no Expect:/rule: lines at all)  -> 'UNVERIFIED'
// A thrown step (budget/policy/parse-error/an action itself failing) is
// unchanged: driveQaTest still throws rather than returning a 'FAIL'
// result for THAT — a caller that wants a value for its own trace/
// summary catches the throw and records it there (getPartialUsage
// above covers the token/cost side of the same thing). This status
// field is specifically about Expect:/rule: outcomes on steps that did
// complete.
export type DriveTestStatus = 'PASS' | 'UNVERIFIED' | 'FAIL';

export interface DriveTestResult {
  status: DriveTestStatus;
  stepsRun: number;
  modelCalls: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  warnings: string[];
  checks: CheckRecord[];
}

// Exported for reuse by the autonomous agent's non-scripted workers
// (agent/logic.ts, agent/passiveSecurity.ts, agent/authz.ts) — they
// build their own CheckRecord[] outside of a .qa.md's steps, but the
// PASS/FAIL/UNVERIFIED rollup rule (see DriveTestStatus above) must
// stay exactly one rule, not drift into a second copy.
export function computeStatus(checks: CheckRecord[]): DriveTestStatus {
  if (checks.some((c) => c.status === 'FAIL')) return 'FAIL';
  if (checks.some((c) => c.status === 'UNVERIFIED')) return 'UNVERIFIED';
  if (checks.length > 0) return 'PASS';
  return 'UNVERIFIED';
}

export interface DriveTestUsage {
  stepsRun: number;
  modelCalls: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

// Every model call's usage is added to `state` as it happens (in
// callModel below) and checked against budgets immediately — that part
// already counted a failing run's calls toward maxCostUsd. What a throw
// used to lose is the *report*: driveQaTest never returns state on that
// path, so a caller had no way to see what the calls that DID happen
// cost. Attached via a Symbol (never enumerable, never serialized by
// JSON.stringify(error) or a naive {...error} spread) so it can't leak
// into a trace.json some other way — getPartialUsage below is the only
// sanctioned way to read it (Week 5 Round 3d).
const PARTIAL_USAGE = Symbol('driveTestPartialUsage');

interface ErrorWithPartialUsage extends Error {
  [PARTIAL_USAGE]?: DriveTestUsage;
}

export function getPartialUsage(error: unknown): DriveTestUsage | undefined {
  if (!(error instanceof Error)) return undefined;
  return (error as ErrorWithPartialUsage)[PARTIAL_USAGE];
}

// Drives a QaTest's steps through the model, one at a time: resolve
// non-secret {{vars}} in the instruction text (never secrets — those stay
// as {{NAME}} tokens the model sees only by name), ask the model for one
// action, parse it through the existing strict parser (one retry with the
// parse error on failure), gate it, resolve any {{NAME}} secret
// placeholder to the real env value only now — after parsing, right
// before execution — and run it on the persistent session. Once a step's
// action has run, its Expect:/rule: lines are checked too (assertions.ts)
// — deterministic code against the DOM, never a model judgment call; see
// DriveTestStatus above for how those roll up into one result.
export async function driveQaTest(
  options: DriveTestOptions,
): Promise<DriveTestResult> {
  const { test, frontMatter, config, session, model } = options;
  checkMaxCostUsdConfigured(config);
  const vars = extractStringMap(frontMatter, 'vars');
  const secretNames = extractStringArray(frontMatter, 'secrets');
  const state: DriveTestResult = {
    status: 'UNVERIFIED',
    stepsRun: 0,
    modelCalls: 0,
    inputTokens: 0,
    outputTokens: 0,
    costUsd: 0,
    warnings: [],
    checks: [],
  };
  // Persists across steps (unlike the per-step StepContext) so the next
  // step's first call can still be projected from the last step's last
  // call, not just within a single step's retry.
  const lastCallUsage: LastCallUsage = {};

  try {
    for (const step of test.steps) {
      if (state.stepsRun >= config.budgets.maxStepsPerRun) {
        throw new Error(
          `exceeded maxStepsPerRun (${config.budgets.maxStepsPerRun})`,
        );
      }
      await driveOneStep(step, {
        vars,
        secretNames,
        config,
        session,
        model,
        state,
        lastCallUsage,
      });
      state.stepsRun += 1;
    }
  } catch (error) {
    if (error instanceof Error) {
      (error as ErrorWithPartialUsage)[PARTIAL_USAGE] = {
        stepsRun: state.stepsRun,
        modelCalls: state.modelCalls,
        inputTokens: state.inputTokens,
        outputTokens: state.outputTokens,
        costUsd: state.costUsd,
      };
    }
    throw error;
  }

  state.warnings = [...session.warnings];
  state.status = computeStatus(state.checks);
  return state;
}

// Validated once up front, before any model call, so a misconfigured
// maxCostUsd (no price on the planner model to project it from) fails the
// run immediately instead of only after the first paid call has already
// happened (review/2027-01-01-week4-review.md, finding L4). The post-call
// checkTokenAndCostBudget below still re-checks this on every call — that
// stays the real backstop; this is just the up-front version of the same
// config error, raised before any cost is incurred.
function checkMaxCostUsdConfigured(config: QaConfig): void {
  if (config.budgets.maxCostUsd === undefined) return;
  const planner = config.models.planner;
  if (
    planner.costPerInputTokenUsd === undefined ||
    planner.costPerOutputTokenUsd === undefined
  ) {
    throw new Error(
      'budgets.maxCostUsd is set but models.planner is missing costPerInputTokenUsd/costPerOutputTokenUsd',
    );
  }
}

interface LastCallUsage {
  inputTokens?: number;
  outputTokens?: number;
}

interface StepContext {
  vars: Record<string, string>;
  secretNames: string[];
  config: QaConfig;
  session: ScopedSession;
  model: ModelAdapter;
  state: DriveTestResult;
  lastCallUsage: LastCallUsage;
}

const STEP_MARKER_PATTERN = /^(?:\d+\.|-)\s+/;

function stripStepMarker(text: string): string {
  return text.replace(STEP_MARKER_PATTERN, '');
}

async function driveOneStep(step: QaStep, ctx: StepContext): Promise<void> {
  const instruction = resolveVars(stripStepMarker(step.text), ctx.vars);
  checkInstructionForLiteralSecrets(instruction, step.line, ctx.secretNames);

  const firstReply = await callModel(instruction, undefined, ctx);
  let actions: Action[];
  try {
    actions = parseAndValidateReply(firstReply);
  } catch (firstError) {
    const parseError = describeError(firstError);
    const retryReply = await callModel(
      instruction,
      { previousReply: firstReply, parseError },
      ctx,
    );
    try {
      actions = parseAndValidateReply(retryReply);
    } catch (secondError) {
      throw new Error(
        `model reply did not parse after one retry: ${describeError(secondError)}`,
      );
    }
  }
  const rawAction = actions[0]!;

  const gateResult = checkBatch(
    [rawAction],
    ctx.config.scope.allowedHosts,
    ctx.config.budgets.maxActionsPerBatch,
  );
  if (!gateResult.ok) {
    throw new Error(
      `policy gate refused the model's action: ${gateResult.reason}`,
    );
  }

  const resolvedAction = resolveSecretPlaceholder(rawAction, ctx.secretNames);

  await ctx.session.runAction(resolvedAction);

  // Only for a step that actually completed — a thrown action above
  // already aborts the whole run before any of this runs.
  const checkCtx = {
    page: ctx.session.page,
    extracted: ctx.session.extracted,
    secretNames: ctx.secretNames,
  };
  for (const expect of step.expects) {
    ctx.state.checks.push(await runExpect(expect, ctx.vars, checkCtx));
  }
  for (const rule of step.rules) {
    ctx.state.checks.push(await runRule(rule, checkCtx));
  }
}

async function callModel(
  instruction: string,
  retry: { previousReply: string; parseError: string } | undefined,
  ctx: StepContext,
): Promise<string> {
  checkModelCallBudget(ctx);
  checkProjectedTokenAndCostBudget(ctx);
  const elements = await collectElements(ctx.session.page, ctx.secretNames);
  const request: ModelRequest = {
    instruction,
    pageBaseUrl: ctx.config.baseUrl,
    pageUrl: ctx.session.page.url(),
    pageTitle: await ctx.session.page.title(),
    elements,
    secretNames: ctx.secretNames,
    ...(retry ? { retry } : {}),
  };
  const reply = await ctx.model.generate(request);
  ctx.state.modelCalls += 1;
  ctx.state.inputTokens += reply.usage.inputTokens;
  ctx.state.outputTokens += reply.usage.outputTokens;
  ctx.lastCallUsage.inputTokens = reply.usage.inputTokens;
  ctx.lastCallUsage.outputTokens = reply.usage.outputTokens;
  checkTokenAndCostBudget(ctx);
  return reply.text;
}

function checkModelCallBudget(ctx: StepContext): void {
  const { maxModelCallsPerRun } = ctx.config.budgets;
  if (
    maxModelCallsPerRun !== undefined &&
    ctx.state.modelCalls >= maxModelCallsPerRun
  ) {
    throw new Error(`exceeded maxModelCallsPerRun (${maxModelCallsPerRun})`);
  }
}

// Best-effort, run before every call starting with the second one: project
// this call's usage from the last call's *actual* usage and refuse to make
// a call very likely to push the run over budget, rather than spending on
// it first and discovering that after (review/2027-01-01-week4-review.md,
// finding M2). Can't run before the very first call — there's nothing to
// project from yet, so that one is still only caught by the existing
// post-call checkTokenAndCostBudget below, unchanged. And because it's a
// projection rather than a guarantee (a call can always use more than the
// last one did), checkTokenAndCostBudget stays as the real backstop in
// every case, not just the first.
function checkProjectedTokenAndCostBudget(ctx: StepContext): void {
  const { inputTokens: lastInput, outputTokens: lastOutput } =
    ctx.lastCallUsage;
  if (lastInput === undefined || lastOutput === undefined) {
    return;
  }
  const { budgets } = ctx.config;
  if (budgets.maxTokensPerRun !== undefined) {
    const projected =
      ctx.state.inputTokens + ctx.state.outputTokens + lastInput + lastOutput;
    if (projected > budgets.maxTokensPerRun) {
      throw new Error(
        `exceeded maxTokensPerRun (${budgets.maxTokensPerRun}): the next call is projected to use ${projected} total, based on the last call's usage`,
      );
    }
  }
  if (budgets.maxCostUsd !== undefined) {
    const planner = ctx.config.models.planner;
    // No missing-price-config check here (unlike checkTokenAndCostBudget
    // below): if that misconfiguration exists, the post-call check after
    // the very first call already throws before a second call is ever
    // attempted, so this function never runs with maxCostUsd set and the
    // price fields missing — re-validating it here would be unreachable.
    if (
      planner.costPerInputTokenUsd !== undefined &&
      planner.costPerOutputTokenUsd !== undefined
    ) {
      const projectedCost =
        (ctx.state.inputTokens + lastInput) * planner.costPerInputTokenUsd +
        (ctx.state.outputTokens + lastOutput) * planner.costPerOutputTokenUsd;
      if (projectedCost > budgets.maxCostUsd) {
        throw new Error(
          `exceeded maxCostUsd (${budgets.maxCostUsd}): the next call is projected to cost $${projectedCost.toFixed(6)}, based on the last call's usage`,
        );
      }
    }
  }
}

// Only reads config/state — narrower than the full StepContext so it's
// directly unit-testable without a session/model (Week 5 Round 4).
export interface TokenAndCostBudgetContext {
  config: QaConfig;
  state: DriveTestResult;
}

// The shared, post-call run path every model call goes through
// (callModel below), regardless of caller — checkMaxCostUsdConfigured
// is a fast up-front check for the common case, not a substitute for
// this one: that check runs once, before the first call, and nothing
// stops some future caller from reaching callModel without ever having
// run it first. This function re-verifies the same invariant itself,
// every call, so misconfiguration can't silently produce a wrong
// (or NaN) costUsd no matter how callModel got invoked (Week 5 Round 4
// — restored after Round 3a's "unreachable in practice" removal turned
// out to assume a precondition this function has no way to enforce on
// its own).
export function checkTokenAndCostBudget(ctx: TokenAndCostBudgetContext): void {
  const { budgets } = ctx.config;
  if (budgets.maxTokensPerRun !== undefined) {
    const total = ctx.state.inputTokens + ctx.state.outputTokens;
    if (total > budgets.maxTokensPerRun) {
      throw new Error(
        `exceeded maxTokensPerRun (${budgets.maxTokensPerRun}): used ${total}`,
      );
    }
  }
  if (budgets.maxCostUsd !== undefined) {
    const planner = ctx.config.models.planner;
    if (
      planner.costPerInputTokenUsd === undefined ||
      planner.costPerOutputTokenUsd === undefined
    ) {
      throw new Error(
        'budgets.maxCostUsd is set but models.planner is missing costPerInputTokenUsd/costPerOutputTokenUsd',
      );
    }
    ctx.state.costUsd =
      ctx.state.inputTokens * planner.costPerInputTokenUsd +
      ctx.state.outputTokens * planner.costPerOutputTokenUsd;
    if (ctx.state.costUsd > budgets.maxCostUsd) {
      throw new Error(
        `exceeded maxCostUsd (${budgets.maxCostUsd}): spent $${ctx.state.costUsd.toFixed(6)}`,
      );
    }
  }
}

// Catches an authoring mistake the parser can't: a .qa.md step typed with
// a secret's real value directly in its text instead of the {{NAME}}
// placeholder (review/2027-01-01-week4-review.md, finding L5). Runs on
// the fully resolved instruction — exactly what would otherwise reach the
// model — before any model call is made. Deliberately names only the
// step, not which secret matched or its value: an author debugging this
// can see their own step text; nothing here widens what an error log or
// CI output reveals.
function checkInstructionForLiteralSecrets(
  instruction: string,
  line: number,
  secretNames: string[],
): void {
  for (const name of secretNames) {
    const value = process.env[name];
    if (value && instruction.includes(value)) {
      throw new Error(
        `step at line ${line} appears to type a secret's real value directly — use a {{NAME}} placeholder instead`,
      );
    }
  }
}

function parseReply(text: string): Action[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error(`model reply is not valid JSON: ${describeError(error)}`);
  }
  return parseActions(parsed);
}

// Parsing and the one-action-per-step requirement share the same one-retry
// budget: a reply that parses fine but answers with zero or several actions
// is just as recoverable as a malformed one, and gets exactly the same
// second chance, not an extra one stacked on top.
function parseAndValidateReply(text: string): Action[] {
  const actions = parseReply(text);
  if (actions.length !== 1) {
    throw new Error(
      `expected exactly one action from the model, got ${actions.length}`,
    );
  }
  return actions;
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function resolveSecretPlaceholder(
  action: Action,
  secretNames: string[],
): Action {
  if (action.kind !== 'fill' || action.secret !== true) {
    return action;
  }
  const match = SECRET_PLACEHOLDER_PATTERN.exec(action.value);
  if (!match) {
    throw new Error(
      `secret fill for ${action.ref} did not use a {{NAME}} placeholder`,
    );
  }
  const name = match[1]!;
  if (!secretNames.includes(name)) {
    throw new Error(
      `secret fill for ${action.ref} referenced an unknown secret name: ${name}`,
    );
  }
  const value = process.env[name];
  if (!value) {
    throw new MissingSecretError(name);
  }
  return { ...action, value };
}

function extractStringMap(
  frontMatter: Record<string, unknown>,
  key: string,
): Record<string, string> {
  const raw = frontMatter[key];
  if (typeof raw !== 'object' || raw === null) {
    return {};
  }
  const result: Record<string, string> = {};
  for (const [name, value] of Object.entries(raw)) {
    if (typeof value === 'string') {
      result[name] = value;
    }
  }
  return result;
}

function extractStringArray(
  frontMatter: Record<string, unknown>,
  key: string,
): string[] {
  const raw = frontMatter[key];
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw.filter((value): value is string => typeof value === 'string');
}

// Raw per-element data the browser-side $$eval callback extracts — kept
// as small as the visible/enabled filter and ref-stamping require, field
// reads otherwise (V8 coverage can't instrument code that runs inside
// the browser context, so every statement in it is structurally
// uncounted — same root cause as a pure .d.ts file, just with real
// statements this time). The actual accessible-name decision logic lives
// in accessibleName below, a plain Node-side function that's fully unit
// tested directly.
export interface RawElementInfo {
  ref: string;
  tag: string;
  type?: string;
  role?: string;
  href?: string;
  idHint?: string;
  labelText: string | null;
  ariaLabel: string | null;
  placeholder: string | null;
  textContent: string | null;
}

// Interactive elements collected by role, not by id (Week 5 Round 3c):
// a real page — sameerray.com.np, for instance — has no reason to put
// ids on its nav links, and the old id-only selector made those
// invisible to the model entirely, which could silently pick some
// unrelated id'd element instead (Round 3b's false-positive PASS).
// Each matched, visible, enabled element gets a generated
// data-pw-ref="eN" attribute stamped onto the real DOM node, and `ref`
// is the [data-pw-ref="eN"] selector for it — click/fill/select already
// take any CSS selector, so no change is needed where a ref is used,
// only in how one is produced. An element's own id (if it has one) is
// carried as `idHint` only — extra context for the model, never the ref.
const INTERACTIVE_SELECTOR = [
  'a[href]',
  'button',
  '[role="button"]',
  '[role="link"]',
  '[role="tab"]',
  '[role="menuitem"]',
  'input',
  'select',
  'textarea',
  'summary',
].join(', ');

async function collectRawElements(page: Page): Promise<RawElementInfo[]> {
  return page.$$eval(INTERACTIVE_SELECTOR, (nodes) => {
    function isDisabled(element: Element): boolean {
      if (element.getAttribute('aria-disabled') === 'true') return true;
      return 'disabled' in element
        ? Boolean((element as unknown as { disabled: boolean }).disabled)
        : false;
    }

    return nodes
      .filter((element) => {
        const rect = element.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 && !isDisabled(element);
      })
      .map((element, index) => {
        const ref = `[data-pw-ref="e${index}"]`;
        element.setAttribute('data-pw-ref', `e${index}`);
        const id = element.id || undefined;
        const label = id ? document.querySelector(`label[for="${id}"]`) : null;
        return {
          ref,
          tag: element.tagName.toLowerCase(),
          type: element.getAttribute('type') ?? undefined,
          role: element.getAttribute('role') ?? undefined,
          href: element.getAttribute('href') ?? undefined,
          idHint: id,
          labelText: label ? label.textContent : null,
          ariaLabel: element.getAttribute('aria-label'),
          placeholder: element.getAttribute('placeholder'),
          textContent: element.textContent,
        };
      });
  });
}

export function accessibleName(info: RawElementInfo): string {
  if (info.labelText && info.labelText.trim()) {
    return info.labelText.trim();
  }
  if (info.ariaLabel) {
    return info.ariaLabel;
  }
  if (info.placeholder) {
    return info.placeholder;
  }
  return (info.textContent ?? '').trim();
}

// Exported for reuse by the zero-LLM autonomous explorer
// (packages/runner/src/agent/explorer.ts), which needs the same
// role-based element collection this model-driven pipeline uses —
// not a second, separately-maintained selector/accessible-name
// implementation.
export async function collectElements(
  page: Page,
  secretNames: string[],
): Promise<ModelElement[]> {
  const raw = await collectRawElements(page);
  return raw.map((info) => ({
    ref: info.ref,
    tag: info.tag,
    type: info.type,
    role: info.role,
    href: info.href && redactKnownSecrets(info.href, secretNames),
    idHint: info.idHint,
    text: redactKnownSecrets(accessibleName(info), secretNames),
  }));
}
