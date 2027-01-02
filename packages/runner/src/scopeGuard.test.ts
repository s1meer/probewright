import { describe, expect, it, vi } from 'vitest';
import { parseQaConfig, type QaConfig } from '@probewright/core';
import { launchBrowser } from './browser.js';

type Handler = (...args: unknown[]) => unknown;

interface FakeRequest {
  url: () => string;
  method: () => string;
  resourceType: () => string;
  isNavigationRequest: () => boolean;
}

interface FakeResponse {
  status: () => number;
  headers: () => Record<string, string>;
}

interface FakeRoute {
  fetch: ReturnType<typeof vi.fn>;
  fulfill: ReturnType<typeof vi.fn>;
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
    routeWebSocket: async () => {},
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

function makeConfig(subresourceHosts: string[] = []): QaConfig {
  return parseQaConfig({
    baseUrl: 'https://allowed.test',
    scope: {
      allowedHosts: ['allowed.test'],
      authorizedBy: 'tester',
      subresourceHosts,
    },
    budgets: { maxStepsPerRun: 40, maxActionsPerBatch: 8 },
    models: {
      planner: { provider: 'p', model: 'm' },
      writer: { provider: 'p', model: 'm' },
      judge: { provider: 'p', model: 'm' },
    },
  });
}

async function loadGuard(
  subresourceHosts: string[] = [],
): Promise<(route: FakeRoute, request: FakeRequest) => Promise<void>> {
  await launchBrowser(makeConfig(subresourceHosts), []);
  const registration = harness.routes.at(-1);
  if (!registration) throw new Error('route handler was not registered');
  expect(registration.pattern).toBe('**/*');
  return registration.handler;
}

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
    fulfill: vi.fn(async () => {}),
    continue: vi.fn(async () => {}),
    abort: vi.fn(async () => {}),
  };
}

async function expectFulfilledWithPeek(route: FakeRoute): Promise<void> {
  const peek = await route.fetch.mock.results[0]?.value;
  expect(peek).toBeDefined();
  expect(route.fulfill).toHaveBeenCalledOnce();
  expect(route.fulfill).toHaveBeenCalledWith({ response: peek });
  expect(route.continue).not.toHaveBeenCalled();
  expect(route.abort).not.toHaveBeenCalled();
}

function makeRequest(
  url: string,
  options: {
    method?: string;
    navigation?: boolean;
    resourceType?: string;
  } = {},
): FakeRequest {
  return {
    url: () => url,
    method: () => options.method ?? 'GET',
    resourceType: () => options.resourceType ?? 'document',
    isNavigationRequest: () => options.navigation ?? false,
  };
}

describe('installScopeGuard branch coverage', () => {
  it('exercises every guard branch deterministically', async () => {
    const routeHandler = await loadGuard();
    expect(harness.newContextCalls).toContainEqual({
      serviceWorkers: 'block',
    });
    expect(harness.isClosed()).toBe(true);

    const requestHandler = harness.contextHandlers.get('request');
    const pageHandler = harness.contextHandlers.get('page');
    const frameHandler = harness.pageHandlers.get('framenavigated');
    expect(requestHandler).toBeDefined();
    expect(pageHandler).toBeDefined();
    expect(frameHandler).toBeDefined();

    // Non-http and unparseable request URLs continue without peeking.
    for (const url of ['data:text/html,ok', 'not a url']) {
      const route = makeRoute();
      await routeHandler(route, makeRequest(url));
      expect(route.continue).toHaveBeenCalledOnce();
      expect(route.abort).not.toHaveBeenCalled();
      expect(route.fulfill).not.toHaveBeenCalled();
      expect(route.fetch).not.toHaveBeenCalled();
    }

    // First off-scope request reports and aborts; later ones still abort.
    for (let i = 0; i < 2; i += 1) {
      const route = makeRoute();
      await routeHandler(route, makeRequest('https://evil.example/'));
      expect(route.abort).toHaveBeenCalledWith('blockedbyclient');
      expect(route.continue).not.toHaveBeenCalled();
      expect(route.fulfill).not.toHaveBeenCalled();
      expect(route.fetch).not.toHaveBeenCalled();
    }

    // HEAD and POST go through the same unified peek-and-fulfill path.
    const headRoute = makeRoute();
    await routeHandler(
      headRoute,
      makeRequest('http://allowed.test/page', { method: 'HEAD' }),
    );
    expect(headRoute.fetch).toHaveBeenCalledWith({ maxRedirects: 0 });
    await expectFulfilledWithPeek(headRoute);

    const postRoute = makeRoute();
    await routeHandler(
      postRoute,
      makeRequest('http://allowed.test/submit', { method: 'POST' }),
    );
    expect(postRoute.fetch).toHaveBeenCalledWith({ maxRedirects: 0 });
    await expectFulfilledWithPeek(postRoute);

    // GET peek: 200 non-redirect -> fulfill with the peeked response.
    const okPeek = makeRoute({ status: 200, headers: {} });
    await routeHandler(okPeek, makeRequest('http://allowed.test/page'));
    expect(okPeek.fetch).toHaveBeenCalledWith({ maxRedirects: 0 });
    await expectFulfilledWithPeek(okPeek);

    // GET peek: 400 with location is not in the 3xx range -> fulfill.
    const badRequestPeek = makeRoute({
      status: 400,
      headers: { location: 'https://evil.example/' },
    });
    await routeHandler(badRequestPeek, makeRequest('http://allowed.test/page'));
    await expectFulfilledWithPeek(badRequestPeek);

    // GET peek: 3xx without location -> fulfill.
    const noLocationPeek = makeRoute({ status: 302, headers: {} });
    await routeHandler(noLocationPeek, makeRequest('http://allowed.test/page'));
    await expectFulfilledWithPeek(noLocationPeek);

    // GET peek: 3xx with in-scope relative location -> fulfill.
    const inScopePeek = makeRoute({
      status: 302,
      headers: { location: '/dashboard' },
    });
    await routeHandler(inScopePeek, makeRequest('https://allowed.test/login'));
    await expectFulfilledWithPeek(inScopePeek);

    // GET peek: 3xx to a non-http(s) location -> fulfill.
    const nonHttpPeek = makeRoute({
      status: 302,
      headers: { location: 'javascript:void(0)' },
    });
    await routeHandler(nonHttpPeek, makeRequest('http://allowed.test/page'));
    await expectFulfilledWithPeek(nonHttpPeek);

    // GET peek: 3xx to an off-scope location -> abort before following.
    const offScopePeek = makeRoute({
      status: 302,
      headers: { location: 'https://evil.example/' },
    });
    await routeHandler(
      offScopePeek,
      makeRequest('http://allowed.test/redirect'),
    );
    expect(offScopePeek.fetch).toHaveBeenCalledWith({ maxRedirects: 0 });
    expect(offScopePeek.abort).toHaveBeenCalledWith('blockedbyclient');
    expect(offScopePeek.continue).not.toHaveBeenCalled();
    expect(offScopePeek.fulfill).not.toHaveBeenCalled();

    // Handler swallows continue/fulfill/abort rejections.
    const failingContinue = makeRoute();
    failingContinue.continue.mockRejectedValueOnce(new Error('Target closed'));
    await expect(
      routeHandler(failingContinue, makeRequest('data:text/html,ok')),
    ).resolves.toBeUndefined();

    const failingFulfill = makeRoute();
    failingFulfill.fulfill.mockRejectedValueOnce(new Error('Target closed'));
    await expect(
      routeHandler(failingFulfill, makeRequest('http://allowed.test/page')),
    ).resolves.toBeUndefined();

    const failingAbort = makeRoute();
    failingAbort.abort.mockRejectedValueOnce(new Error('Target closed'));
    await expect(
      routeHandler(failingAbort, makeRequest('https://evil.example/')),
    ).resolves.toBeUndefined();

    // Request listener handles allowed, non-http, malformed, and off-scope.
    for (const url of [
      'http://allowed.test/page',
      'data:text/html,ok',
      'not a url',
      'https://evil.example/',
    ]) {
      expect(() =>
        requestHandler?.({
          url: () => url,
          method: () => 'GET',
          resourceType: () => 'document',
        }),
      ).not.toThrow();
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

  it('fails closed when a GET or POST peek throws', async () => {
    const routeHandler = await loadGuard();

    for (const method of ['GET', 'POST']) {
      const route = makeRoute(new Error('peek failed'));

      await routeHandler(
        route,
        makeRequest('http://allowed.test/page', { method }),
      );

      expect(route.fetch).toHaveBeenCalledWith({ maxRedirects: 0 });
      expect(route.abort).toHaveBeenCalledWith('blockedbyclient');
      expect(route.continue).not.toHaveBeenCalled();
      expect(route.fulfill).not.toHaveBeenCalled();
    }
  });

  it('blocks a non-navigation GET whose redirect target is off-scope', async () => {
    const routeHandler = await loadGuard();
    const route = makeRoute({
      status: 302,
      headers: { location: 'https://evil.example/asset' },
    });

    await routeHandler(
      route,
      makeRequest('http://allowed.test/image.png', {
        method: 'GET',
        navigation: false,
      }),
    );

    expect(route.fetch).toHaveBeenCalledWith({ maxRedirects: 0 });
    expect(route.abort).toHaveBeenCalledWith('blockedbyclient');
    expect(route.continue).not.toHaveBeenCalled();
    expect(route.fulfill).not.toHaveBeenCalled();
  });

  it('aborts a POST whose own URL is off-scope without peeking or fulfilling', async () => {
    const routeHandler = await loadGuard();
    const route = makeRoute();

    await routeHandler(
      route,
      makeRequest('https://evil.example/submit', { method: 'POST' }),
    );

    expect(route.abort).toHaveBeenCalledWith('blockedbyclient');
    expect(route.fetch).not.toHaveBeenCalled();
    expect(route.continue).not.toHaveBeenCalled();
    expect(route.fulfill).not.toHaveBeenCalled();
  });

  it('blocks a POST to an in-scope URL whose peeked response redirects off-scope', async () => {
    const routeHandler = await loadGuard();
    const route = makeRoute({
      status: 302,
      headers: { location: 'https://evil.example/' },
    });

    await routeHandler(
      route,
      makeRequest('http://allowed.test/login', { method: 'POST' }),
    );

    expect(route.fetch).toHaveBeenCalledWith({ maxRedirects: 0 });
    expect(route.abort).toHaveBeenCalledWith('blockedbyclient');
    expect(route.fulfill).not.toHaveBeenCalled();
    expect(route.continue).not.toHaveBeenCalled();
  });

  it('fulfills a POST to an in-scope URL whose peeked response redirects in-scope', async () => {
    const routeHandler = await loadGuard();
    const route = makeRoute({
      status: 302,
      headers: { location: '/dashboard' },
    });

    await routeHandler(
      route,
      makeRequest('http://allowed.test/login', { method: 'POST' }),
    );

    expect(route.fetch).toHaveBeenCalledWith({ maxRedirects: 0 });
    await expectFulfilledWithPeek(route);
  });

  it('fulfills a POST to an in-scope URL whose peeked response is not a redirect', async () => {
    const routeHandler = await loadGuard();
    const route = makeRoute({ status: 200, headers: {} });

    await routeHandler(
      route,
      makeRequest('http://allowed.test/submit', { method: 'POST' }),
    );

    expect(route.fetch).toHaveBeenCalledWith({ maxRedirects: 0 });
    await expectFulfilledWithPeek(route);
  });
});

describe('installScopeGuard: subresourceHosts (Week 5 Round 3a)', () => {
  const cdnHost = 'cdn.example.test';

  it('fulfills a GET script/stylesheet/font/image/media request to a subresourceHosts-only host', async () => {
    const routeHandler = await loadGuard([cdnHost]);

    for (const resourceType of [
      'script',
      'stylesheet',
      'font',
      'image',
      'media',
    ]) {
      const route = makeRoute({ status: 200, headers: {} });
      await routeHandler(
        route,
        makeRequest(`https://${cdnHost}/asset`, {
          method: 'GET',
          resourceType,
        }),
      );
      expect(route.fetch).toHaveBeenCalledWith({ maxRedirects: 0 });
      await expectFulfilledWithPeek(route);
    }
  });

  it('blocks document navigation to a subresourceHosts-only host', async () => {
    const routeHandler = await loadGuard([cdnHost]);
    const route = makeRoute();

    await routeHandler(
      route,
      makeRequest(`https://${cdnHost}/`, {
        method: 'GET',
        resourceType: 'document',
      }),
    );

    expect(route.abort).toHaveBeenCalledWith('blockedbyclient');
    expect(route.fetch).not.toHaveBeenCalled();
    expect(route.continue).not.toHaveBeenCalled();
    expect(route.fulfill).not.toHaveBeenCalled();
  });

  it('blocks fetch/xhr to a subresourceHosts-only host even as a GET', async () => {
    const routeHandler = await loadGuard([cdnHost]);

    for (const resourceType of ['fetch', 'xhr', 'websocket']) {
      const route = makeRoute();
      await routeHandler(
        route,
        makeRequest(`https://${cdnHost}/api`, {
          method: 'GET',
          resourceType,
        }),
      );
      expect(route.abort).toHaveBeenCalledWith('blockedbyclient');
      expect(route.fetch).not.toHaveBeenCalled();
    }
  });

  it('blocks a non-GET request to a subresourceHosts-only host even for an allowed resource type', async () => {
    const routeHandler = await loadGuard([cdnHost]);
    const route = makeRoute();

    await routeHandler(
      route,
      makeRequest(`https://${cdnHost}/asset.js`, {
        method: 'POST',
        resourceType: 'script',
      }),
    );

    expect(route.abort).toHaveBeenCalledWith('blockedbyclient');
    expect(route.fetch).not.toHaveBeenCalled();
  });

  it('still blocks a host in neither allowedHosts nor subresourceHosts', async () => {
    const routeHandler = await loadGuard([cdnHost]);
    const route = makeRoute();

    await routeHandler(
      route,
      makeRequest('https://evil.example/asset.js', {
        method: 'GET',
        resourceType: 'script',
      }),
    );

    expect(route.abort).toHaveBeenCalledWith('blockedbyclient');
    expect(route.fetch).not.toHaveBeenCalled();
  });

  it('blocks an in-scope GET script that redirects to an off-scope host', async () => {
    const routeHandler = await loadGuard([cdnHost]);
    const route = makeRoute({
      status: 302,
      headers: { location: 'https://evil.example/asset.js' },
    });

    await routeHandler(
      route,
      makeRequest(`https://${cdnHost}/asset.js`, {
        method: 'GET',
        resourceType: 'script',
      }),
    );

    expect(route.fetch).toHaveBeenCalledWith({ maxRedirects: 0 });
    expect(route.abort).toHaveBeenCalledWith('blockedbyclient');
    expect(route.fulfill).not.toHaveBeenCalled();
  });

  it('fulfills a GET script that redirects from one subresourceHosts host to another', async () => {
    const otherCdnHost = 'cdn2.example.test';
    const routeHandler = await loadGuard([cdnHost, otherCdnHost]);
    const route = makeRoute({
      status: 302,
      headers: { location: `https://${otherCdnHost}/asset.js` },
    });

    await routeHandler(
      route,
      makeRequest(`https://${cdnHost}/asset.js`, {
        method: 'GET',
        resourceType: 'script',
      }),
    );

    expect(route.fetch).toHaveBeenCalledWith({ maxRedirects: 0 });
    await expectFulfilledWithPeek(route);
  });
});
