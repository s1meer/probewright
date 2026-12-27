// Test-only fixture: the three rule names exercised by the golden example
// files (examples/*.qa.md) and by parseQaFile's own test suite. Never
// imported by production code — the public API's default allowlist is
// empty; pass this (or your own set) via parseQaFile's `knownRuleNames`
// option.
export const TEST_KNOWN_RULE_NAMES: ReadonlySet<string> = new Set([
  'fee-matches',
  'credentials-not-logged',
  'history-shows-entry',
]);
