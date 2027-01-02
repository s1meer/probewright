import {
  chromium,
  type BrowserContext,
  type Page,
  type Request,
} from 'playwright';
import { hostAllowed, type Action, type QaConfig } from '@probewright/core';
import { OffScopeRequestError } from './errors.js';
import type { LaunchBrowser } from './run.js';

async function runOneAction(
  page: Page,
  action: Action,
  config: QaConfig,
  extracted: Map<string, string>,
): Promise<void> {
  {
    switch (action.kind) {
      case 'navigate': {
        if (!hostAllowed(action.url, config.scope.allowedHosts)) {
          throw new OffScopeRequestError(
            action.url,
            `off-scope navigate: ${action.url}`,
          );
        }
        await page.goto(action.url);
        break;
      }
      case 'click': {
        // Captured before the click, not after: if the click actually
        // lands on some other element (wrong ref, an overlay in the
        // way), re-querying action.ref afterward would describe that
        // wrong element's state, not what we told Playwright to click.
        const hrefBeforeClick = await page
          .locator(action.ref)
          .first()
          .getAttribute('href')
          .catch(() => null);
        const isHashAnchor =
          hrefBeforeClick !== null && hrefBeforeClick.startsWith('#');
        // Only a same-page anchor can be expected to move this page's
        // own hash — the new-tab check below is scoped to that same
        // case, on purpose: an ordinary button/popup opening a new page
        // (window.open, say) is a different, already-covered scenario
        // (see the off-scope-popup tests) and shouldn't pay for the
        // wait below. A native target="_blank" tab isn't necessarily
        // open yet the instant click() resolves (unlike a synchronous
        // window.open() in an onclick handler) — start listening for
        // the context's 'page' event before clicking, same as
        // installScopeGuard's own listener does, so we catch it
        // whenever it actually fires rather than racing a single
        // post-click check.
        const newPagePromise = isHashAnchor
          ? page
              .context()
              .waitForEvent('page', { timeout: 300 })
              .catch(() => null)
          : null;

        await page.click(action.ref);

        if (!isHashAnchor) break;

        const newPage = await newPagePromise;
        if (newPage) {
          // href="#..." but target="_blank" opens a new tab instead of
          // moving this page's hash (Week 5 Round 3c's live finding on
          // sameerray.com.np, confirmed here). installScopeGuard's own
          // 'page' listener is watching the same event, so its
          // navigation is already being checked — wait for it to
          // actually navigate (or fail to, if off-scope and blocked)
          // before closing it, so that check isn't skipped by closing
          // the tab out from under it.
          await newPage
            .waitForLoadState('domcontentloaded', { timeout: 5000 })
            .catch(() => {});
          await newPage.close().catch(() => {});
          throw new Error(
            `link opened a new tab (target=_blank): ${hrefBeforeClick}`,
          );
        }

        const hash = new URL(page.url()).hash;
        if (hash !== hrefBeforeClick) {
          throw new Error("clicked the wrong element or anchor didn't scroll");
        }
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
              // Never interpolate the real extracted/expected values here —
              // either could be a secret the page happened to display (see
              // Week 4 review finding H1). Report shape only: the variable
              // name and the actual value's length, nothing that could
              // itself be the leaked value.
              throw new Error(
                `assertion failed: ${check.variable} expected <redacted> but got <redacted, ${actual.length} chars>`,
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
        // Playwright's own type for textContent() is `string | null` (null
        // on a detached element) — a real possible value per its contract,
        // not dead code, even though naturally triggering it in a
        // deterministic test would need a fake Page. The explicit mock
        // that used to exercise this branch was deleted along with
        // runActionsOnPage (the unguarded test helper it required — see
        // review/2027-01-01-week4-review.md, finding M4); accepted as an
        // explained, untested defensive branch rather than reintroducing
        // a raw-page bypass of the scope guard just for this line.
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

// Resource types a subresourceHosts entry may serve — static assets only.
// Document/navigation, fetch/xhr, websocket, and everything else stay
// off the list on purpose: a subresourceHosts host is for a page's
// passive static dependencies (a CDN script, a webfont, a video), never
// a navigation or scan target, and never a channel for a non-GET request
// (Week 5 Round 3a).
const ALLOWED_SUBRESOURCE_TYPES = new Set([
  'script',
  'stylesheet',
  'font',
  'image',
  'media',
]);

export type RequestClassification =
  'allowed' | 'allowed-subresource' | 'violation';

// Pure classification for any request the scope guard sees, split out so
// it's directly unit-testable without a browser. allowedHosts always
// wins outright; subresourceHosts only ever grants a GET for one of the
// static asset types above — never document navigation (that's
// classifyFrameNavigation's job, and it never consults subresourceHosts
// at all), never fetch/xhr/websocket, never a non-GET method.
export function classifyRequest(
  url: string,
  method: string,
  resourceType: string,
  allowedHosts: string[],
  subresourceHosts: string[],
): RequestClassification {
  if (hostAllowed(url, allowedHosts)) {
    return 'allowed';
  }
  if (
    method === 'GET' &&
    ALLOWED_SUBRESOURCE_TYPES.has(resourceType) &&
    hostAllowed(url, subresourceHosts)
  ) {
    return 'allowed-subresource';
  }
  return 'violation';
}

// Blocks name resolution, inside the browser, for every host outside scope.
// context.route never sees WebSockets, and context.routeWebSocket does not
// see ones opened by a Web Worker, so this is the layer that covers them.
// HTTP(S) requests are unaffected: the route handler fetches those itself.
// Entries that aren't plain hostnames are left out (and so stay blocked), so
// a config value can't add rules of its own.
export function hostResolverRules(hosts: string[]): string {
  const excludes = hosts
    .filter((host) => /^(\*\.)?[a-z0-9.:[\]-]+$/i.test(host))
    .map((host) => `EXCLUDE ${host.replace(/^\[|\]$/g, '')}`);
  return ['MAP * ~NOTFOUND', ...excludes].join(', ');
}

export type FrameNavigationOutcome =
  | { kind: 'ignore' }
  | { kind: 'violation'; url: string }
  | { kind: 'warning'; url: string };

// Pure classification for a `framenavigated` event, split out from
// watchPage below so it's directly unit-testable: a live off-scope child
// frame navigation can't actually be driven through a browser to exercise
// this branch (context.route/watchRequest already block the underlying
// request for every frame before it ever commits, so `framenavigated`
// never fires with an off-scope URL for a child frame in practice) — this
// is a defense-in-depth backstop for if those layers ever miss one
// (review/2027-01-01-week4-review.md, finding L3).
export function classifyFrameNavigation(
  frameUrl: string,
  isMainFrame: boolean,
  allowedHosts: string[],
): FrameNavigationOutcome {
  let parsed: URL;
  try {
    parsed = new URL(frameUrl);
  } catch {
    return { kind: 'ignore' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { kind: 'ignore' };
  }
  const url = parsed.toString();
  if (hostAllowed(url, allowedHosts)) {
    return { kind: 'ignore' };
  }
  return isMainFrame ? { kind: 'violation', url } : { kind: 'warning', url };
}

export interface SubresourceHit {
  host: string;
  count: number;
}

// Sorted by host for a deterministic trace.json across runs.
function subresourceHitsToArray(
  hits: ReadonlyMap<string, number>,
): SubresourceHit[] {
  return [...hits.entries()]
    .map(([host, count]) => ({ host, count }))
    .sort((a, b) => a.host.localeCompare(b.host));
}

interface ScopeGuard {
  // Resolves once the route handler is actually registered — callers
  // should await this before considering the session ready, otherwise
  // closing the browser immediately after opening it can race the
  // (fire-and-forget) route registration and surface as an unhandled
  // "Target closed" rejection.
  ready: Promise<void>;
  violation: Promise<never>;
  // Non-fatal findings recorded during the session — currently just the
  // same-URL 307/308 case below. Same array reference throughout the
  // session's life, so callers can read it at any point, including after
  // the session has closed.
  warnings: string[];
  // Every subresourceHosts host actually contacted this session, with a
  // running request count — so trace.json shows exactly what a page
  // pulled in via the subresource allowance, and an unexpected host
  // stands out immediately (Week 5 Round 3a). Same Map reference
  // throughout the session's life, like warnings above.
  subresourceHits: Map<string, number>;
}

function installScopeGuard(
  context: BrowserContext,
  config: QaConfig,
): ScopeGuard {
  let reject!: (err: Error) => void;
  const violation = new Promise<never>((_, rej) => {
    reject = rej;
  });
  let reported = false;
  const warnings: string[] = [];
  const subresourceHits = new Map<string, number>();

  function recordSubresourceHit(host: string): void {
    subresourceHits.set(host, (subresourceHits.get(host) ?? 0) + 1);
  }

  function isHttpUrl(raw: string): URL | undefined {
    try {
      const parsed = new URL(raw);
      return parsed.protocol === 'http:' || parsed.protocol === 'https:'
        ? parsed
        : undefined;
    } catch {
      return undefined;
    }
  }

  function reportViolation(url: string, message?: string): void {
    if (reported) return;
    reported = true;
    reject(
      new OffScopeRequestError(url, message ?? `off-scope request: ${url}`),
    );
  }

  function watchPage(page: Page): void {
    page.on('framenavigated', (frame) => {
      const outcome = classifyFrameNavigation(
        frame.url(),
        frame === page.mainFrame(),
        config.scope.allowedHosts,
      );
      switch (outcome.kind) {
        case 'ignore':
          return;
        case 'violation':
          reportViolation(outcome.url);
          return;
        case 'warning':
          warnings.push(`off-scope iframe navigation: ${outcome.url}`);
          return;
      }
    });
  }

  function watchRequest(request: Request): void {
    // Defense-in-depth: redirect hops are not always delivered to the
    // context.route handler in Playwright, but they are visible here.
    const url = isHttpUrl(request.url());
    if (url === undefined) return;
    const classification = classifyRequest(
      url.toString(),
      request.method(),
      request.resourceType(),
      config.scope.allowedHosts,
      config.scope.subresourceHosts,
    );
    if (classification === 'violation') {
      reportViolation(url.toString());
    }
  }

  context.on('page', watchPage);
  context.on('request', watchRequest);
  for (const page of context.pages()) {
    watchPage(page);
  }

  // Tradeoff: responses are buffered and non-streaming (an SSE/long-poll
  // response would hang until the fetch timeout, then fail closed) —
  // acceptable for this QA runner's small, same-origin HTML pages, not
  // safe to assume for arbitrary apps with large downloads or streaming
  // responses.
  // WebSockets have their own routing API. The scope check is the same
  // exact host allowlist (subresourceHosts never grants a socket).
  const socketRouteRegistered = context.routeWebSocket(/.*/, async (socket) => {
    const url = socket.url();
    if (hostAllowed(url.replace(/^ws/i, 'http'), config.scope.allowedHosts)) {
      socket.connectToServer();
      return;
    }
    reportViolation(url, `off-scope websocket: ${url}`);
    await socket.close().catch(() => {});
  });

  const routeRegistered = context.route('**/*', async (route, request) => {
    try {
      const requestUrl = isHttpUrl(request.url());
      if (!requestUrl) {
        await route.continue();
        return;
      }
      const classification = classifyRequest(
        requestUrl.toString(),
        request.method(),
        request.resourceType(),
        config.scope.allowedHosts,
        config.scope.subresourceHosts,
      );
      if (classification === 'violation') {
        reportViolation(requestUrl.toString());
        await route.abort('blockedbyclient');
        return;
      }
      if (classification === 'allowed-subresource') {
        recordSubresourceHit(requestUrl.hostname);
      }
      // One unified path for every method: peek once without following
      // redirects, then either block an off-scope redirect target or hand
      // the browser the response we already fetched. Never call
      // route.continue() after the peek — that would re-send the request
      // and duplicate side effects like a login submission.
      let peek;
      try {
        peek = await route.fetch({ maxRedirects: 0 });
      } catch {
        // Could not determine where this would redirect — fail closed,
        // do not let an unverified request proceed.
        reportViolation(requestUrl.toString());
        await route.abort('blockedbyclient');
        return;
      }
      const status = peek.status();
      const location = peek.headers()['location'];
      if (status >= 300 && status < 400 && location !== undefined) {
        let resolvedLocation: URL;
        try {
          resolvedLocation = new URL(location, request.url());
        } catch {
          // Malformed Location on an otherwise in-scope response — can't
          // tell where this would go, so fail closed the same way an
          // unresolvable peek does (review/2027-01-01-week4-review.md,
          // finding L1), instead of leaving the request to hang until
          // Playwright's own timeout.
          reportViolation(
            requestUrl.toString(),
            `malformed redirect Location header on ${requestUrl.toString()}: ${JSON.stringify(location)}`,
          );
          await route.abort('blockedbyclient');
          return;
        }
        const target = isHttpUrl(resolvedLocation.toString());
        if (target) {
          const targetClassification = classifyRequest(
            target.toString(),
            request.method(),
            request.resourceType(),
            config.scope.allowedHosts,
            config.scope.subresourceHosts,
          );
          if (targetClassification === 'violation') {
            // The request to the in-scope URL already happened once as
            // part of this peek; we prevent the browser from following
            // to the off-scope host.
            reportViolation(target.toString());
            await route.abort('blockedbyclient');
            return;
          }
          if (targetClassification === 'allowed-subresource') {
            recordSubresourceHit(target.hostname);
          }
        }
        // 307/308 preserve the original method and body on the follow-up
        // request, unlike 301/302/303 (which downgrade to GET). A target
        // equal to the request's own URL would have the browser re-issue
        // the exact same request a second time once fulfilled with this
        // redirect — the peek above already sent it once (review/2027-01-
        // 01-week4-review.md, finding L2). This is neither off-scope nor
        // unverifiable, so don't report it as a violation or fail the
        // step — fulfill with a neutral, non-redirect response instead of
        // the real one, so the browser has nothing left to follow and the
        // calling action completes normally. The request was sent exactly
        // once, by the peek above, and never again.
        if (
          (status === 307 || status === 308) &&
          target !== undefined &&
          target.toString() === requestUrl.toString()
        ) {
          warnings.push(
            `server redirected ${request.method()} ${requestUrl.toString()} to itself; request sent once, response replaced`,
          );
          await route.fulfill({ status: 200, body: '' });
          return;
        }
      }
      await route.fulfill({ response: peek });
    } catch {
      // Route handler must never produce an unhandled rejection —
      // e.g. route.fulfill()/abort() can reject with "Target closed" once
      // browser.close() races in after a violation.
    }
  });

  return {
    ready: Promise.all([routeRegistered, socketRouteRegistered]).then(() => {}),
    violation,
    warnings,
    subresourceHits,
  };
}

export interface ScopedSession {
  readonly page: Page;
  readonly warnings: readonly string[];
  readonly subresourceHits: ReadonlyMap<string, number>;
  // Populated by 'extract' actions, read by a later 'assert' action's
  // value-equals check and — since Week 5 Round 5a — by a QaExpect's
  // own value-equals check too. Same Map reference for the session's
  // whole life, like warnings/subresourceHits above.
  readonly extracted: ReadonlyMap<string, string>;
  runAction(action: Action): Promise<void>;
  close(): Promise<void>;
}

// A persistent browser session driven one action at a time, for callers
// (e.g. a model-driven run loop) that need to observe page state between
// actions rather than executing a whole pre-planned batch at once.
// launchBrowser below is a thin wrapper over this for the existing
// whole-batch use case.
export async function openScopedSession(
  config: QaConfig,
): Promise<ScopedSession> {
  const browser = await chromium.launch({
    headless: true,
    args: [
      // A proxy would resolve names itself and skip the rules below.
      '--no-proxy-server',
      `--host-resolver-rules=${hostResolverRules([
        ...config.scope.allowedHosts,
        ...config.scope.subresourceHosts,
      ])}`,
    ],
  });
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const page = await context.newPage();
  const { ready, violation, warnings, subresourceHits } = installScopeGuard(
    context,
    config,
  );
  violation.catch(() => {
    // Ensure `violation` always has a handler attached immediately, even
    // if no action is ever run on this session (e.g. an empty batch) —
    // otherwise a later rejection would be an unhandled rejection.
  });
  // Wait for the route handler to actually be registered before
  // considering the session open — otherwise a caller that closes the
  // session immediately can race the (otherwise fire-and-forget) route
  // registration and surface an unhandled "Target closed" rejection.
  await ready;
  // Shared across every runAction call on this session: an extract in
  // one action is visible to a value-equals assert in a later one, for
  // the lifetime of the session (not just within a single runAction
  // call).
  const extracted = new Map<string, string>();
  return {
    page,
    warnings,
    subresourceHits,
    extracted,
    async runAction(action) {
      const actionPromise = runOneAction(page, action, config, extracted);
      actionPromise.catch(() => {
        // The race below observes the original promise; this suppresses an
        // unhandled rejection if the violation wins and the action fails
        // later, after browser.close() races in.
      });
      await Promise.race([actionPromise, violation]);
    },
    async close() {
      await browser.close();
    },
  };
}

export const launchBrowser: LaunchBrowser = async (config, actions) => {
  const session = await openScopedSession(config);
  try {
    for (const action of actions) {
      await session.runAction(action);
    }
  } finally {
    await session.close();
  }
  return {
    warnings: [...session.warnings],
    subresourceHosts: subresourceHitsToArray(session.subresourceHits),
  };
};
