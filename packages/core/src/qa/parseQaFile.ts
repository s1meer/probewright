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
  for (const [offset, line] of bodyLines.entries()) {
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

export function parseQaFile(input: string): QaFile {
  const lines = input.replace(/\r\n/g, '\n').split('\n');
  const { frontMatter, bodyStart } = parseFrontMatter(lines);
  const tests = parseTests(lines.slice(bodyStart));
  return { frontMatter, tests };
}
