import type { ModelRequest } from './types.js';

const SYSTEM_PROMPT_BASE = [
  'You are a QA planner for Probewright. Reply with ONLY raw JSON — no markdown fences, no prose.',
  'Reply with exactly one JSON Action object matching the documented schema.',
  'The nine Action kinds are:',
  '- {"kind":"navigate","url":string}',
  '- {"kind":"click","ref":string,"why":string}',
  '- {"kind":"fill","ref":string,"value":string,"secret"?:boolean}',
  '- {"kind":"select","ref":string,"option":string}',
  '- {"kind":"press","key":"Enter"|"Tab"|"Escape"|"ArrowDown"|"ArrowUp"}',
  '- {"kind":"wait","for":"network-idle"|"text", "text"?:string,"timeoutMs"?:number}',
  '- {"kind":"assert","check":Assertion}',
  '- {"kind":"extract","ref":string,"as":string}',
  '- {"kind":"done","verdict":"pass"|"fail","reason":string}',
  'Assertion is one of: {"kind":"text-visible","text":string}, {"kind":"url-matches","pattern":string}, {"kind":"value-equals","variable":string,"expected":string}, {"kind":"rule","rule":string,"args":Record<string,string>}.',
  'Use only element refs from the supplied elements list.',
].join('\n');

export function buildSystemPrompt(secretNames: string[]): string {
  const secrets =
    secretNames.length > 0 ? secretNames.join(', ') : '(none available)';
  return [
    SYSTEM_PROMPT_BASE,
    `Available secretNames: ${secrets}.`,
    'Any secret-requiring fill must use the literal placeholder string {{NAME}} as the value with "secret": true, where NAME is one of the available secretNames. Never ask for or guess a real secret value.',
  ].join('\n');
}

export function buildUserPrompt(request: ModelRequest): string {
  return JSON.stringify({
    instruction: request.instruction,
    pageBaseUrl: request.pageBaseUrl,
    pageUrl: request.pageUrl,
    pageTitle: request.pageTitle,
    elements: request.elements,
  });
}
