import { JSON_SCHEMA, load } from 'js-yaml';
import { assertionSchema } from '../parser/actions.js';

export interface QaSecretRef {
  readonly secret: string;
}

export type QaArgValue = string | QaSecretRef;

export interface QaRule {
  name: string;
  args: Record<string, QaArgValue>;
  line: number;
}

export interface QaExpect {
  text: string;
  line: number;
}

export interface QaStep {
  text: string;
  line: number;
  expects: QaExpect[];
  rules: QaRule[];
}

export interface QaTest {
  title: string;
  body: string;
  steps: QaStep[];
}

export interface QaFile {
  frontMatter: Record<string, unknown>;
  tests: QaTest[];
}

const FRONT_MATTER_DELIMITER = '---';
const HEADING_PREFIX = '## ';
const FENCE_OPEN_PATTERN = /^(`{3,}|~{3,})/;
const NUMBERED_STEP_PATTERN = /^\d+\.\s+\S/;
const DASH_STEP_PATTERN = /^-\s+\S/;
const EXPECT_PREFIX = 'Expect:';
const RULE_PREFIX = 'rule:';
const VAR_TOKEN_PATTERN = /\{\{([A-Za-z_][A-Za-z0-9_-]*)\}\}/g;
const SINGLE_VAR_TOKEN_PATTERN = /^\{\{([A-Za-z_][A-Za-z0-9_-]*)\}\}$/;

// Week-5 placeholder: today this only proves the name/args parsing and
// resolution mechanism works end-to-end. The real registry and the rules'
// actual check logic belong to Week 5 ("CLI and fintech rules").
export const KNOWN_RULE_NAMES: ReadonlySet<string> = new Set([
  'fee-matches',
  'credentials-not-logged',
  'history-shows-entry',
]);

interface QaLine {
  text: string;
  line: number;
  inFence: boolean;
}

function isFenceCloser(line: string, opener: string): boolean {
  const fenceChar = opener.charAt(0);
  return (
    line.length >= opener.length &&
    line.charAt(0) === fenceChar &&
    line === fenceChar.repeat(line.length)
  );
}

function matchFenceOpener(trimmed: string): string | null {
  const match = FENCE_OPEN_PATTERN.exec(trimmed);
  if (match === null) {
    return null;
  }
  const marker = match[0];
  if (marker.charAt(0) === '`' && trimmed.slice(marker.length).includes('`')) {
    return null;
  }
  return marker;
}

function annotateLines(lines: string[], startLine: number): QaLine[] {
  const annotated: QaLine[] = [];
  let openFence: string | null = null;
  for (const [index, text] of lines.entries()) {
    let inFence = false;
    const trimmed = text.trim();
    if (openFence !== null) {
      inFence = true;
      if (isFenceCloser(trimmed, openFence)) {
        openFence = null;
      }
    } else {
      const fence = matchFenceOpener(trimmed);
      if (fence !== null) {
        inFence = true;
        openFence = fence;
      }
    }
    annotated.push({ text, line: startLine + index, inFence });
  }
  return annotated;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    Object.getPrototypeOf(value) === Object.prototype
  );
}

function parseFrontMatter(lines: string[]): {
  frontMatter: Record<string, unknown>;
  bodyStart: number;
} {
  if (lines[0] !== FRONT_MATTER_DELIMITER) {
    throw new Error('Missing front matter: file must start with ---');
  }

  const closingIndex = lines.indexOf(FRONT_MATTER_DELIMITER, 1);
  if (closingIndex === -1) {
    throw new Error('Unterminated front matter: missing closing ---');
  }

  const block = lines.slice(1, closingIndex).join('\n');
  let parsed: unknown;
  try {
    parsed = load(block, { schema: JSON_SCHEMA });
  } catch (error) {
    throw new Error(`Invalid front matter YAML: ${String(error)}`, {
      cause: error,
    });
  }

  if (!isPlainObject(parsed)) {
    throw new Error('Front matter must be a YAML mapping');
  }

  return { frontMatter: parsed, bodyStart: closingIndex + 1 };
}

function parseVars(frontMatter: Record<string, unknown>): Map<string, string> {
  const raw = frontMatter.vars;
  if (raw === undefined) {
    return new Map();
  }
  if (
    !isPlainObject(raw) ||
    !Object.values(raw).every((value) => typeof value === 'string')
  ) {
    throw new Error('Front matter "vars" must be a mapping of strings');
  }
  return new Map(Object.entries(raw) as Array<[string, string]>);
}

function parseSecrets(frontMatter: Record<string, unknown>): Set<string> {
  const raw = frontMatter.secrets;
  if (raw === undefined) {
    return new Set();
  }
  if (
    !Array.isArray(raw) ||
    !raw.every((value) => typeof value === 'string' && value.length > 0)
  ) {
    throw new Error('Front matter "secrets" must be a list of strings');
  }
  return new Set(raw as string[]);
}

function assertNoVarSecretOverlap(
  vars: Map<string, string>,
  secrets: Set<string>,
): void {
  for (const name of vars.keys()) {
    if (secrets.has(name)) {
      throw new Error(`"${name}" is listed as both a var and a secret`);
    }
  }
}

function varNamesIn(text: string): string[] {
  const names: string[] = [];
  for (const match of text.matchAll(VAR_TOKEN_PATTERN)) {
    names.push(match[0].slice(2, -2));
  }
  return names;
}

function validateTokens(
  text: string,
  line: number,
  vars: Map<string, string>,
  secrets: Set<string>,
): void {
  for (const name of varNamesIn(text)) {
    if (!vars.has(name) && !secrets.has(name)) {
      throw new Error(`Undefined variable "${name}" (line ${line})`);
    }
  }
}

function parseTests(
  bodyLines: QaLine[],
  vars: Map<string, string>,
  secrets: Set<string>,
): QaTest[] {
  const headings: Array<{ title: string; bodyIndex: number }> = [];
  for (const [index, line] of bodyLines.entries()) {
    if (line.inFence) {
      continue;
    }
    if (line.text.startsWith(HEADING_PREFIX)) {
      headings.push({
        title: line.text.slice(HEADING_PREFIX.length).trim(),
        bodyIndex: index,
      });
    }
  }

  if (headings.length === 0) {
    throw new Error('No top-level ## headings found');
  }

  return headings.map((heading, index) => {
    const next = headings[index + 1];
    const end = next ? next.bodyIndex : bodyLines.length;
    const region = bodyLines.slice(heading.bodyIndex + 1, end);
    const body = region
      .map((line) => line.text)
      .join('\n')
      .trim();
    const steps: QaStep[] = [];
    let currentStep: QaStep | null = null;
    for (const line of region) {
      if (line.inFence) {
        continue;
      }
      if (isStepLine(line.text)) {
        validateTokens(line.text, line.line, vars, secrets);
        currentStep = {
          text: line.text,
          line: line.line,
          expects: [],
          rules: [],
        };
        steps.push(currentStep);
        continue;
      }
      if (line.text.startsWith(EXPECT_PREFIX)) {
        if (currentStep === null) {
          throw new Error(
            `Expect without a preceding step (line ${line.line})`,
          );
        }
        const expectText = line.text.slice(EXPECT_PREFIX.length).trim();
        validateTokens(expectText, line.line, vars, secrets);
        currentStep.expects.push({
          text: expectText,
          line: line.line,
        });
        continue;
      }
      if (line.text.startsWith(RULE_PREFIX)) {
        if (currentStep === null) {
          throw new Error(`Rule without a preceding step (line ${line.line})`);
        }
        currentStep.rules.push(
          parseRuleLine(line.text, line.line, vars, secrets),
        );
      }
    }
    return { title: heading.title, body, steps };
  });
}

function isStepLine(text: string): boolean {
  return NUMBERED_STEP_PATTERN.test(text) || DASH_STEP_PATTERN.test(text);
}

function resolveArgValue(
  value: string,
  vars: Map<string, string>,
  secrets: Set<string>,
  line: number,
): QaArgValue {
  const trimmed = value.trim();
  const single = SINGLE_VAR_TOKEN_PATTERN.exec(trimmed);
  if (single !== null) {
    const name = single[0].slice(2, -2);
    if (secrets.has(name)) {
      return { secret: name };
    }
  }
  return value.replace(VAR_TOKEN_PATTERN, (token) => {
    const name = token.slice(2, -2);
    if (secrets.has(name)) {
      throw new Error(
        `Secret "${name}" cannot be combined with other text (line ${line})`,
      );
    }
    const resolved = vars.get(name);
    if (resolved === undefined) {
      throw new Error(`Undefined variable "${name}" (line ${line})`);
    }
    return resolved;
  });
}

function parseRuleLine(
  rawText: string,
  line: number,
  vars: Map<string, string>,
  secrets: Set<string>,
): QaRule {
  const rest = rawText.slice(RULE_PREFIX.length).trim();
  const firstSpace = rest.search(/\s/);
  const name = firstSpace === -1 ? rest : rest.slice(0, firstSpace);
  let parsedArgs: unknown = {};
  if (firstSpace !== -1) {
    const rawArgs = rest.slice(firstSpace).trim();
    try {
      parsedArgs = JSON.parse(rawArgs);
    } catch (error) {
      throw new Error(`Invalid JSON in rule arguments (line ${line})`, {
        cause: error,
      });
    }
  }
  const result = assertionSchema.safeParse({
    kind: 'rule',
    rule: name,
    args: parsedArgs,
  });
  if (!result.success) {
    const issue = result.error.issues[0]!;
    throw new Error(`Invalid rule arguments: ${issue.message} (line ${line})`);
  }
  if (!KNOWN_RULE_NAMES.has(name)) {
    throw new Error(`Unknown rule "${name}" (line ${line})`);
  }
  const data = result.data as {
    kind: 'rule';
    rule: string;
    args: Record<string, string>;
  };
  const args: Record<string, QaArgValue> = {};
  for (const [key, value] of Object.entries(data.args)) {
    args[key] = resolveArgValue(value, vars, secrets, line);
  }
  return { name: data.rule, args, line };
}

function assertNoPreamble(bodyLines: QaLine[]): void {
  const firstHeadingIndex = bodyLines.findIndex(
    (line) => !line.inFence && line.text.startsWith(HEADING_PREFIX),
  );
  if (firstHeadingIndex === -1) {
    return;
  }

  const preamble = bodyLines.slice(0, firstHeadingIndex);
  if (preamble.some((line) => line.text.trim() !== '')) {
    throw new Error('Unexpected text before the first ## heading');
  }
}

export function parseQaFile(input: string): QaFile {
  const lines = input.replace(/\r\n?/g, '\n').split('\n');
  const { frontMatter, bodyStart } = parseFrontMatter(lines);
  const vars = parseVars(frontMatter);
  const secrets = parseSecrets(frontMatter);
  assertNoVarSecretOverlap(vars, secrets);
  const bodyLines = annotateLines(lines.slice(bodyStart), bodyStart + 1);
  assertNoPreamble(bodyLines);
  const tests = parseTests(bodyLines, vars, secrets);
  return { frontMatter, tests };
}
