import { chromium, type Page } from 'playwright';
import { hostAllowed, type Action, type QaConfig } from '@probewright/core';
import type { LaunchBrowser } from './run.js';

export async function runActionsOnPage(
  page: Page,
  actions: Action[],
  config: QaConfig,
): Promise<void> {
  const extracted = new Map<string, string>();

  for (const action of actions) {
    switch (action.kind) {
      case 'navigate': {
        if (!hostAllowed(action.url, config.scope.allowedHosts)) {
          throw new Error(`off-scope navigate: ${action.url}`);
        }
        await page.goto(action.url);
        break;
      }
      case 'click': {
        await page.click(action.ref);
        break;
      }
      case 'fill': {
        if (action.secret === true) {
          try {
            await page.fill(action.ref, action.value);
          } catch {
            throw new Error(
              `fill failed: ${action.ref} (secret value redacted)`,
            );
          }
        } else {
          await page.fill(action.ref, action.value);
        }
        break;
      }
      case 'select': {
        await page.selectOption(action.ref, action.option);
        break;
      }
      case 'press': {
        await page.keyboard.press(action.key);
        break;
      }
      case 'wait': {
        if (action.for === 'network-idle') {
          await page.waitForLoadState('networkidle', {
            timeout: action.timeoutMs,
          });
        } else {
          if (action.text === undefined) {
            throw new Error('wait for text requires text');
          }
          await page
            .getByText(action.text, { exact: false })
            .first()
            .waitFor({ timeout: action.timeoutMs });
        }
        break;
      }
      case 'assert': {
        const check: Extract<Action, { kind: 'assert' }>['check'] =
          action.check;
        switch (check.kind) {
          case 'text-visible': {
            // Immediate probe, not an auto-wait; assertions do not retry.
            const visible = await page
              .getByText(check.text, { exact: false })
              .first()
              .isVisible();
            if (!visible) {
              throw new Error(
                `assertion failed: text not visible (missing or hidden): ${check.text}`,
              );
            }
            break;
          }
          case 'url-matches': {
            let matches = false;
            try {
              matches = new RegExp(check.pattern).test(page.url());
            } catch {
              matches = false;
            }
            if (!matches) {
              throw new Error(
                `assertion failed: url ${page.url()} does not match /${check.pattern}/`,
              );
            }
            break;
          }
          case 'value-equals': {
            const actual = extracted.get(check.variable);
            if (actual === undefined) {
              throw new Error(
                `assertion failed: ${check.variable} was never extracted`,
              );
            }
            if (actual !== check.expected) {
              throw new Error(
                `assertion failed: ${check.variable} expected ${JSON.stringify(check.expected)} but got ${JSON.stringify(actual)}`,
              );
            }
            break;
          }
          case 'rule': {
            throw new Error(
              `assertion failed: rule assertions (${check.rule}) are out of scope until Week 5`,
            );
          }
          default: {
            const unhandled: never = check;
            throw new Error(
              `unknown assertion kind: ${String((unhandled as { kind?: unknown }).kind)}`,
            );
          }
        }
        break;
      }
      case 'extract': {
        const value = await page.locator(action.ref).first().textContent();
        extracted.set(action.as, value ?? '');
        break;
      }
      case 'done': {
        // No-op: matches core's EFFECTS.done = {kind:'none'}. Trailing actions
        // after done still run (not a break/return), and verdict:'fail' isn't
        // acted on yet — there's no result channel until a later week.
        break;
      }
      default: {
        const unhandled: never = action;
        throw new Error(
          `unknown action kind: ${String((unhandled as { kind?: unknown }).kind)}`,
        );
      }
    }
  }
}

export const launchBrowser: LaunchBrowser = async (config, actions) => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await runActionsOnPage(page, actions, config);
  } finally {
    await browser.close();
  }
};
