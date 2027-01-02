import type { CheckRecord } from '../assertions.js';
import type { ObservedExchange, RunBoard } from './types.js';

// Pure, directly-testable dedupe key (same pattern as browser.ts's
// classifyRequest/classifyFrameNavigation): same role+kind+method+url+
// detail always collapses to the same key regardless of which
// concurrent worker observed it first, so a shared board across a
// bounded pool never records the same exchange twice. role/kind are
// closed unions that can't contain '|'; url/detail are page-derived
// (a link's href/text) and could in theory, letting two distinct
// exchanges collide into one dedupe key — harmless here (a missed
// duplicate at worst, never a correctness or scope-safety issue), not
// worth escaping for.
export function exchangeDedupeKey(exchange: ObservedExchange): string {
  return [
    exchange.role,
    exchange.kind,
    exchange.method.toUpperCase(),
    exchange.url,
    exchange.detail ?? '',
  ].join('|');
}

export function createRunBoard(): RunBoard {
  const visitedUrls = new Set<string>();
  const exchanges: ObservedExchange[] = [];
  const exchangeKeys = new Set<string>();
  const checks: CheckRecord[] = [];

  return {
    visitedUrls,
    exchanges,
    checks,
    tryVisit(url) {
      if (visitedUrls.has(url)) return false;
      visitedUrls.add(url);
      return true;
    },
    recordExchange(exchange) {
      const key = exchangeDedupeKey(exchange);
      if (exchangeKeys.has(key)) return false;
      exchangeKeys.add(key);
      exchanges.push(exchange);
      return true;
    },
    recordCheck(check) {
      checks.push(check);
    },
  };
}
