import { chromium, type Browser, type Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  executeDeterministicCheck,
  mapExpectToCheck,
  type DeterministicCheck,
} from './assertions.js';

describe('negated and ambiguous Expect: lines', () => {
  it.each([
    'the page does not show "Error"',
    'the page doesn’t display "Error"',
    'the page never shows "Error"',
    'the page should not show "Error"',
  ])('maps %s to text-hidden', (line) => {
    expect(mapExpectToCheck(line)).toEqual({
      kind: 'text-hidden',
      text: 'Error',
    });
  });

  it.each([
    'no banner says "Error"',
    'the page shows nothing like "Error"',
    'the banner "Error" is not hidden',
    'the page can’t show "Error"',
    'the page shows "A" and "B"',
    'the page shows "A" but not "B"',
    'total never equals "5"',
    'the page fails to show "Error"',
    'the page refuses to display "Error"',
    'we expect the page to avoid showing "Error"',
    'the page shows "Error" only after a failure',
    'it is false that the page shows "Error"',
    'no error banner shows "Error"',
  ])('leaves %s unverified', (line) => {
    expect(mapExpectToCheck(line)).toBeUndefined();
  });

  it.each([
    'the page shows "Saved"',
    'the welcome banner should show "Saved"',
    '"Saved" is visible',
    'the "Saved" heading is visible',
    'the status message "Saved" is now visible.',
  ])('maps %s to text-visible', (line) => {
    expect(mapExpectToCheck(line)).toEqual({
      kind: 'text-visible',
      text: 'Saved',
    });
  });

  it('ignores negation words inside the quoted text', () => {
    expect(mapExpectToCheck('the page shows "Not found"')).toEqual({
      kind: 'text-visible',
      text: 'Not found',
    });
  });
});

describe('text checks look at every match', () => {
  let browser: Browser;
  let page: Page;

  beforeAll(async () => {
    browser = await chromium.launch();
    page = await browser.newPage();
  });
  afterAll(async () => {
    await browser.close();
  });

  const run = (check: DeterministicCheck) =>
    executeDeterministicCheck(check, {
      page,
      extracted: new Map(),
      secretNames: [],
    });

  it('sees a visible match behind a hidden one', async () => {
    await page.setContent('<p style="display:none">Boom</p><p>Boom</p>');
    expect((await run({ kind: 'text-hidden', text: 'Boom' })).status).toBe(
      'FAIL',
    );
    expect((await run({ kind: 'text-visible', text: 'Boom' })).status).toBe(
      'PASS',
    );
  });

  it('never passes when the page cannot be queried', async () => {
    const closed = await browser.newPage();
    await closed.close();
    for (const kind of ['text-hidden', 'text-visible'] as const) {
      const outcome = await executeDeterministicCheck(
        { kind, text: 'Boom' },
        { page: closed, extracted: new Map(), secretNames: [] },
      );
      expect(outcome.status).toBe('UNVERIFIED');
    }
  });
});
