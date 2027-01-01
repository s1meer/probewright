import { chromium, type Page } from 'playwright';
import { hostAllowed, type Action, type QaConfig } from '@probewright/core';
import type { LaunchBrowser } from './run.js';

export async function runActionsOnPage(
  page: Page,
  actions: Action[],
  config: QaConfig,
): Promise<void> {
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
        await page.fill(action.ref, action.value);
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
      case 'assert':
      case 'extract':
      case 'done': {
        throw new Error(`${action.kind} not implemented until Week 3 Round 4`);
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
