import { describe, expect, it, vi } from 'vitest';
import { parseQaConfig } from '@probewright/core';
import { launchBrowser } from './browser.js';

type Handler = (...args: unknown[]) => unknown;

interface FakeRoute {
  request: () => { url: () => string };
  continue: ReturnType<typeof vi.fn>;
  abort: ReturnType<typeof vi.fn>;
}

interface RouteRegistration {
  pattern: string;
  handler: (route: FakeRoute) => Promise<void>;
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
      handler: (route: FakeRoute) => Promise<void>,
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

function makeRoute(url: string): FakeRoute {
  return {
    request: () => ({ url: () => url }),
    continue: vi.fn(async () => {}),
    abort: vi.fn(async () => {}),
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

    // Allowed http/https continue; non-http and unparseable also continue.
    for (const url of [
      'https://allowed.test/page',
      'http://allowed.test/page',
      'data:text/html,ok',
      'not a url',
    ]) {
      const route = makeRoute(url);
      await routeHandler?.(route);
      expect(route.continue).toHaveBeenCalledOnce();
      expect(route.abort).not.toHaveBeenCalled();
    }

    // First off-scope request reports and aborts; later ones still abort.
    for (let i = 0; i < 2; i += 1) {
      const route = makeRoute('https://evil.example/');
      await routeHandler?.(route);
      expect(route.abort).toHaveBeenCalledWith('blockedbyclient');
      expect(route.continue).not.toHaveBeenCalled();
    }

    // Route handler swallows continue/abort rejections.
    const failingContinue = makeRoute('http://allowed.test/page');
    failingContinue.continue.mockRejectedValueOnce(new Error('Target closed'));
    await expect(routeHandler?.(failingContinue)).resolves.toBeUndefined();

    const failingAbort = makeRoute('https://evil.example/');
    failingAbort.abort.mockRejectedValueOnce(new Error('Target closed'));
    await expect(routeHandler?.(failingAbort)).resolves.toBeUndefined();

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
