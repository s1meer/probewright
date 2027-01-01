import { describe, expect, it, vi } from 'vitest';
import { parseQaConfig } from '@probewright/core';
import { launchBrowser } from './browser.js';

type Handler = (...args: unknown[]) => unknown;

interface FakeRequest {
  url: () => string;
  isNavigationRequest: () => boolean;
}

interface FakeResponse {
  status: () => number;
  headers: () => Record<string, string>;
}

interface FakeRoute {
  fetch: ReturnType<typeof vi.fn>;
  continue: ReturnType<typeof vi.fn>;
  abort: ReturnType<typeof vi.fn>;
}

interface RouteRegistration {
  pattern: string;
  handler: (route: FakeRoute, request: FakeRequest) => Promise<void>;
}

const harness = vi.hoisted(() => {
  let mainUrl = 'about:blank';
  let popupUrl = 'about:blank';
  const mainFrame = { url: () => mainUrl };
  const popupMainFrame = { url: () => popupUrl };
  const otherFrame = { url: () => 'https://evil.example/' };

  const pageHandlers = new Map<string, Handler>();
  const popupHandlers = new Map<string, Handler>();
  const contextHandlers = new Map<string, Handler>();
  const routes: RouteRegistration[] = [];
  const newContextCalls: unknown[] = [];
  let closed = false;

  const page = {
    mainFrame: () => mainFrame,
    on: (event: string, handler: Handler) => {
      pageHandlers.set(event, handler);
    },
  };

  const popupPage = {
    mainFrame: () => popupMainFrame,
    on: (event: string, handler: Handler) => {
      popupHandlers.set(event, handler);
    },
  };

  const context = {
    newPage: async () => page,
    pages: () => [page],
    route: async (
      pattern: string,
      handler: (route: FakeRoute, request: FakeRequest) => Promise<void>,
    ) => {
      routes.push({ pattern, handler });
    },
    on: (event: string, handler: Handler) => {
      contextHandlers.set(event, handler);
    },
  };

  const browser = {
    newContext: async (options: unknown) => {
      newContextCalls.push(options);
      return context;
    },
    close: async () => {
      closed = true;
    },
  };

  return {
    mainFrame,
    popupMainFrame,
    otherFrame,
    setMainUrl: (url: string) => {
      mainUrl = url;
    },
    setPopupUrl: (url: string) => {
      popupUrl = url;
    },
    pageHandlers,
    popupHandlers,
    contextHandlers,
    routes,
    newContextCalls,
    isClosed: () => closed,
    page,
    popupPage,
    context,
    browser,
  };
});

vi.mock('playwright', () => ({
  chromium: {
    launch: async () => harness.browser,
  },
}));

function makeRoute(
  fetchResult: { status: number; headers: Record<string, string> } | Error = {
    status: 200,
    headers: {},
  },
): FakeRoute {
  const fetch = vi.fn(async () => {
    if (fetchResult instanceof Error) throw fetchResult;
    const response: FakeResponse = {
      status: () => fetchResult.status,
      headers: () => fetchResult.headers,
    };
    return response;
  });
  return {
    fetch,
    continue: vi.fn(async () => {}),
    abort: vi.fn(async () => {}),
  };
}

function makeRequest(url: string, navigation = false): FakeRequest {
  return {
    url: () => url,
    isNavigationRequest: () => navigation,
  };
}

describe('installScopeGuard branch coverage', () => {
  it('exercises every guard branch deterministically', async () => {
    const config = parseQaConfig({
      baseUrl: 'https://allowed.test',
      scope: { allowedHosts: ['allowed.test'], authorizedBy: 'tester' },
      budgets: { maxStepsPerRun: 40, maxActionsPerBatch: 8 },
      models: {
        planner: { provider: 'p', model: 'm' },
        writer: { provider: 'p', model: 'm' },
        judge: { provider: 'p', model: 'm' },
      },
    });

    await launchBrowser(config, []);
    expect(harness.newContextCalls).toEqual([{ serviceWorkers: 'block' }]);
    expect(harness.isClosed()).toBe(true);
    expect(harness.routes).toHaveLength(1);
    expect(harness.routes[0]?.pattern).toBe('**/*');

    const routeHandler = harness.routes[0]?.handler;
    const requestHandler = harness.contextHandlers.get('request');
    const pageHandler = harness.contextHandlers.get('page');
    const frameHandler = harness.pageHandlers.get('framenavigated');
    expect(routeHandler).toBeDefined();
    expect(requestHandler).toBeDefined();
    expect(pageHandler).toBeDefined();
    expect(frameHandler).toBeDefined();

    // Non-navigation: allowed http/https continue; non-http and unparseable
    // also continue without being fetched.
    for (const url of [
      'https://allowed.test/page',
      'http://allowed.test/page',
      'data:text/html,ok',
      'not a url',
    ]) {
      const route = makeRoute();
      await routeHandler?.(route, makeRequest(url));
      expect(route.continue).toHaveBeenCalledOnce();
      expect(route.abort).not.toHaveBeenCalled();
      expect(route.fetch).not.toHaveBeenCalled();
    }

    // Non-navigation: first off-scope request reports and aborts; later ones
    // still abort.
    for (let i = 0; i < 2; i += 1) {
      const route = makeRoute();
      await routeHandler?.(route, makeRequest('https://evil.example/'));
      expect(route.abort).toHaveBeenCalledWith('blockedbyclient');
      expect(route.continue).not.toHaveBeenCalled();
      expect(route.fetch).not.toHaveBeenCalled();
    }

    // Non-navigation: handler swallows continue/abort rejections.
    const failingContinue = makeRoute();
    failingContinue.continue.mockRejectedValueOnce(new Error('Target closed'));
    await expect(
      routeHandler?.(failingContinue, makeRequest('http://allowed.test/page')),
    ).resolves.toBeUndefined();

    const failingAbort = makeRoute();
    failingAbort.abort.mockRejectedValueOnce(new Error('Target closed'));
    await expect(
      routeHandler?.(failingAbort, makeRequest('https://evil.example/')),
    ).resolves.toBeUndefined();

    // Navigation: non-http and malformed request URLs continue without peeking.
    for (const url of ['data:text/html,ok', 'not a url']) {
      const route = makeRoute();
      await routeHandler?.(route, makeRequest(url, true));
      expect(route.continue).toHaveBeenCalledOnce();
      expect(route.abort).not.toHaveBeenCalled();
      expect(route.fetch).not.toHaveBeenCalled();
    }

    // Navigation: off-scope request URL aborts immediately without fetching.
    const offScopeNavigation = makeRoute();
    await routeHandler?.(
      offScopeNavigation,
      makeRequest('https://evil.example/', true),
    );
    expect(offScopeNavigation.abort).toHaveBeenCalledWith('blockedbyclient');
    expect(offScopeNavigation.continue).not.toHaveBeenCalled();
    expect(offScopeNavigation.fetch).not.toHaveBeenCalled();

    // Navigation: peek throws -> continue.
    const throwingPeek = makeRoute(new Error('fetch failed'));
    await routeHandler?.(
      throwingPeek,
      makeRequest('http://allowed.test/page', true),
    );
    expect(throwingPeek.fetch).toHaveBeenCalledWith({ maxRedirects: 0 });
    expect(throwingPeek.continue).toHaveBeenCalledOnce();
    expect(throwingPeek.abort).not.toHaveBeenCalled();

    // Navigation: non-redirect peek -> continue.
    const okPeek = makeRoute({ status: 200, headers: {} });
    await routeHandler?.(okPeek, makeRequest('http://allowed.test/page', true));
    expect(okPeek.continue).toHaveBeenCalledOnce();

    // Navigation: 400 with a location header is not in the 3xx range.
    const badRequestPeek = makeRoute({
      status: 400,
      headers: { location: 'https://evil.example/' },
    });
    await routeHandler?.(
      badRequestPeek,
      makeRequest('http://allowed.test/page', true),
    );
    expect(badRequestPeek.continue).toHaveBeenCalledOnce();
    expect(badRequestPeek.abort).not.toHaveBeenCalled();

    // Navigation: 3xx without a location header -> continue.
    const noLocationPeek = makeRoute({ status: 302, headers: {} });
    await routeHandler?.(
      noLocationPeek,
      makeRequest('http://allowed.test/page', true),
    );
    expect(noLocationPeek.continue).toHaveBeenCalledOnce();

    // Navigation: 3xx with an in-scope relative location -> continue.
    const inScopePeek = makeRoute({
      status: 302,
      headers: { location: '/dashboard' },
    });
    await routeHandler?.(
      inScopePeek,
      makeRequest('http://allowed.test/login', true),
    );
    expect(inScopePeek.continue).toHaveBeenCalledOnce();
    expect(inScopePeek.abort).not.toHaveBeenCalled();

    // Navigation: 3xx to a non-http(s) location -> continue.
    const nonHttpPeek = makeRoute({
      status: 302,
      headers: { location: 'javascript:void(0)' },
    });
    await routeHandler?.(
      nonHttpPeek,
      makeRequest('http://allowed.test/page', true),
    );
    expect(nonHttpPeek.continue).toHaveBeenCalledOnce();
    expect(nonHttpPeek.abort).not.toHaveBeenCalled();

    // Navigation: 3xx to an off-scope location -> abort before following.
    const offScopePeek = makeRoute({
      status: 302,
      headers: { location: 'https://evil.example/' },
    });
    await routeHandler?.(
      offScopePeek,
      makeRequest('http://allowed.test/redirect', true),
    );
    expect(offScopePeek.fetch).toHaveBeenCalledWith({ maxRedirects: 0 });
    expect(offScopePeek.abort).toHaveBeenCalledWith('blockedbyclient');
    expect(offScopePeek.continue).not.toHaveBeenCalled();

    // Request listener handles allowed, non-http, malformed, and off-scope.
    for (const url of [
      'http://allowed.test/page',
      'data:text/html,ok',
      'not a url',
      'https://evil.example/',
    ]) {
      expect(() => requestHandler?.({ url: () => url })).not.toThrow();
    }

    // Main-frame framenavigated filter: subframe ignored, non-http and
    // allowed ignored, off-scope reported.
    frameHandler?.(harness.otherFrame);
    harness.setMainUrl('data:text/html,ok');
    frameHandler?.(harness.mainFrame);
    harness.setMainUrl('http://allowed.test/page');
    frameHandler?.(harness.mainFrame);
    harness.setMainUrl('https://evil.example/');
    frameHandler?.(harness.mainFrame);

    // New popup gets the same framenavigated guard.
    pageHandler?.(harness.popupPage);
    const popupFrameHandler = harness.popupHandlers.get('framenavigated');
    expect(popupFrameHandler).toBeDefined();
    harness.setPopupUrl('https://evil.example/');
    popupFrameHandler?.(harness.popupMainFrame);
    popupFrameHandler?.(harness.otherFrame);
  });
});
