import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const LINE_PATTERN = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/;

function unquote(value: string): string {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

// Parses a .env.local-style file: KEY=VALUE per line, blank lines and
// #-comments ignored, optional matching quotes stripped. No variable
// expansion, no multi-line values — deliberately minimal, matching this
// repo's existing no-dotenv-dependency stance (see CONTRIBUTING.md).
export function parseEnvFile(content: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const rawLine of content.split('\n')) {
    const line = rawLine.trim();
    if (line === '' || line.startsWith('#')) continue;
    const match = LINE_PATTERN.exec(line);
    if (!match) continue;
    result[match[1]!] = unquote(match[2]!);
  }
  return result;
}

// Loads <cwd>/.env.local into process.env, never overwriting a variable
// that's already set (a real env var always wins over the file) —
// silently does nothing when the file doesn't exist, since the key can
// come from the environment instead.
export function loadEnvLocal(cwd: string): void {
  let content: string;
  try {
    content = readFileSync(resolve(cwd, '.env.local'), 'utf8');
  } catch {
    return;
  }
  for (const [key, value] of Object.entries(parseEnvFile(content))) {
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}
