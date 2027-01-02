import type {
  ModelAdapter,
  ModelElement,
  ModelReply,
  ModelRequest,
} from './types.js';

// Deterministic fake usage numbers for CI — not real token accounting.
const FAKE_INPUT_TOKENS = 10;
const FAKE_OUTPUT_TOKENS = 5;

function findElementByField(
  elements: ModelElement[],
  field: string,
): ModelElement | undefined {
  const keyword = field.toLowerCase();
  return (
    elements.find((element) => element.type?.toLowerCase() === keyword) ??
    elements.find((element) => element.text.toLowerCase().includes(keyword))
  );
}

function fillAction(
  request: ModelRequest,
  field: string,
  rawValue: string,
): string {
  const element = findElementByField(request.elements, field);
  if (!element) {
    throw new Error(
      `fake adapter: no element matching field "${field}" in instruction: ${request.instruction}`,
    );
  }

  const looksLikeSecretReference = /\b(password|secret)\b/i.test(rawValue);
  if (looksLikeSecretReference) {
    const secretName = request.secretNames[0];
    if (!secretName) {
      throw new Error(
        `fake adapter: no secret name available for instruction: ${request.instruction}`,
      );
    }
    return JSON.stringify({
      kind: 'fill',
      ref: element.ref,
      value: `{{${secretName}}}`,
      secret: true,
    });
  }

  return JSON.stringify({
    kind: 'fill',
    ref: element.ref,
    value: rawValue,
  });
}

function normalizeText(text: string): string {
  return text.toLowerCase().replace(/\s+/g, '');
}

function clickAction(request: ModelRequest, targetName: string): string {
  const keyword = normalizeText(targetName);
  const matches = request.elements.filter((element) =>
    normalizeText(element.text).includes(keyword),
  );
  const element =
    matches.find(
      (candidate) => candidate.tag === 'button' || candidate.tag === 'a',
    ) ?? matches[0];
  if (!element) {
    throw new Error(
      `fake adapter: no element matching "${targetName}" in instruction: ${request.instruction}`,
    );
  }
  return JSON.stringify({
    kind: 'click',
    ref: element.ref,
    why: `instruction requested clicking ${keyword}`,
  });
}

function planAction(request: ModelRequest): string {
  const instruction = request.instruction.trim();

  const navigateMatch = /^Navigate to (.+)$/.exec(instruction);
  if (navigateMatch) {
    const path = navigateMatch[1]!;
    return JSON.stringify({
      kind: 'navigate',
      url: new URL(path, request.pageBaseUrl).toString(),
    });
  }

  const fillMatch = /^Fill the (.+?) field with (.+)$/.exec(instruction);
  if (fillMatch) {
    const field = fillMatch[1]!;
    const value = fillMatch[2]!;
    return fillAction(request, field, value);
  }

  const clickMatch = /^Click the (.+?) (?:button|nav link|link)$/.exec(
    instruction,
  );
  if (clickMatch) {
    const targetName = clickMatch[1]!;
    return clickAction(request, targetName);
  }

  throw new Error(
    `fake adapter: unrecognized instruction: ${request.instruction}`,
  );
}

export function createFakeAdapter(): ModelAdapter {
  return {
    async generate(request: ModelRequest): Promise<ModelReply> {
      return {
        text: planAction(request),
        usage: {
          inputTokens: FAKE_INPUT_TOKENS,
          outputTokens: FAKE_OUTPUT_TOKENS,
        },
      };
    },
  };
}
