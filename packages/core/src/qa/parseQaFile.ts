import { JSON_SCHEMA, load } from 'js-yaml';

export interface QaTest {
  title: string;
  body: string;
}

export interface QaFile {
  frontMatter: Record<string, unknown>;
  tests: QaTest[];
}

const FRONT_MATTER_DELIMITER = '---';
const HEADING_PREFIX = '## ';
const FENCE_OPEN_PATTERN = /^(`{3,}|~{3,})/;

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

function parseTests(bodyLines: string[]): QaTest[] {
  const headings: Array<{ title: string; offset: number }> = [];
  let openFence: string | null = null;
  for (const [offset, line] of bodyLines.entries()) {
    const trimmed = line.trim();
    if (openFence !== null) {
      if (isFenceCloser(trimmed, openFence)) {
        openFence = null;
      }
      continue;
    }
    const fence = matchFenceOpener(trimmed);
    if (fence !== null) {
      openFence = fence;
      continue;
    }
    if (line.startsWith(HEADING_PREFIX)) {
      headings.push({
        title: line.slice(HEADING_PREFIX.length).trim(),
        offset,
      });
    }
  }

  if (headings.length === 0) {
    throw new Error('No top-level ## headings found');
  }

  return headings.map((heading, index) => {
    const next = headings[index + 1];
    const end = next ? next.offset : bodyLines.length;
    const body = bodyLines
      .slice(heading.offset + 1, end)
      .join('\n')
      .trim();
    return { title: heading.title, body };
  });
}

function assertNoPreamble(bodyLines: string[]): void {
  const firstHeadingIndex = bodyLines.findIndex((line) =>
    line.startsWith(HEADING_PREFIX),
  );
  if (firstHeadingIndex === -1) {
    return;
  }

  const preamble = bodyLines.slice(0, firstHeadingIndex);
  if (preamble.some((line) => line.trim() !== '')) {
    throw new Error('Unexpected text before the first ## heading');
  }
}

export function parseQaFile(input: string): QaFile {
  const lines = input.replace(/\r\n?/g, '\n').split('\n');
  const { frontMatter, bodyStart } = parseFrontMatter(lines);
  const bodyLines = lines.slice(bodyStart);
  assertNoPreamble(bodyLines);
  const tests = parseTests(bodyLines);
  return { frontMatter, tests };
}
