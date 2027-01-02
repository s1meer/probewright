import { hostAllowed, type QaConfig } from '@probewright/core';
import { openScopedSession } from '../browser.js';
import { collectElements } from '../driveTest.js';
import type { ModelElement } from '../model/types.js';
import type { RunBoard } from './types.js';

const FORM_FIELD_TAGS = new Set(['input', 'select', 'textarea']);

export interface SurfaceLink {
  url: string;
  text: string;
  inScope: boolean;
}

export interface SurfaceFormField {
  tag: string;
  type?: string;
  text: string;
}

export interface SurfaceEndpoint {
  method: string;
  url: string;
  resourceType: string;
}

export interface SurfaceMap {
  url: string;
  pageTitle: string;
  links: SurfaceLink[];
  formFields: SurfaceFormField[];
  endpoints: SurfaceEndpoint[];
}

// Exported for its own direct unit test (same reasoning as cli/commands/
// run.ts's errorMessage) — a base URL makes new URL() resolve almost
// any relative href, so the rare genuinely-malformed case (e.g. a
// broken IPv6 literal) is hard to hit through a real page's markup.
export function resolveLinkUrl(
  href: string,
  pageBaseUrl: string,
): string | undefined {
  try {
    return new URL(href, pageBaseUrl).toString();
  } catch {
    // Left out of the surface map rather than recorded as a broken link.
    return undefined;
  }
}

// Exported for its own direct unit test, same reasoning as
// resolveLinkUrl above — the malformed-href branch it relies on is
// hard to exercise through a real page's actual markup.
export function classifyElements(
  elements: ModelElement[],
  config: QaConfig,
): { links: SurfaceLink[]; formFields: SurfaceFormField[] } {
  const links: SurfaceLink[] = [];
  const formFields: SurfaceFormField[] = [];

  for (const element of elements) {
    if (element.tag === 'a' && element.href !== undefined) {
      const url = resolveLinkUrl(element.href, config.baseUrl);
      if (url === undefined) continue;
      links.push({
        url,
        text: element.text,
        inScope: hostAllowed(url, config.scope.allowedHosts),
      });
      continue;
    }
    if (FORM_FIELD_TAGS.has(element.tag)) {
      formFields.push({
        tag: element.tag,
        type: element.type,
        text: element.text,
      });
    }
  }

  return { links, formFields };
}

// Deterministic, zero-LLM surface mapping: open baseUrl once, collect
// whatever the existing role-based element collector (driveTest.ts's
// collectElements — the model-driven pipeline's own selector/
// accessible-name logic, reused rather than reinvented) finds on that
// one page, and log whatever endpoints the scope guard's own route
// handler actually saw (browser.ts's ScopedSession.endpoints). No
// clicking, no form submission, no path guessing — a second navigate,
// a crawl across discovered links, or probing for hidden routes is
// future-round scope, not this one.
export async function exploreSurface(
  config: QaConfig,
  board: RunBoard,
): Promise<SurfaceMap> {
  const session = await openScopedSession(config);
  try {
    await session.runAction({ kind: 'navigate', url: config.baseUrl });
    const url = session.page.url();
    board.tryVisit(url);

    const elements = await collectElements(session.page, []);
    const pageTitle = await session.page.title();
    const { links, formFields } = classifyElements(elements, config);

    for (const link of links) {
      if (!link.inScope) continue;
      board.recordExchange({
        role: 'explorer',
        kind: 'link',
        method: 'GET',
        url: link.url,
        detail: link.text,
        observedAt: Date.now(),
      });
    }
    for (const field of formFields) {
      board.recordExchange({
        role: 'explorer',
        kind: 'form-field',
        method: 'GET',
        url,
        detail: [field.tag, field.type, field.text].filter(Boolean).join(':'),
        observedAt: Date.now(),
      });
    }
    for (const endpoint of session.endpoints) {
      board.recordExchange({
        role: 'explorer',
        kind: 'endpoint',
        method: endpoint.method,
        url: endpoint.url,
        detail: endpoint.resourceType,
        observedAt: Date.now(),
      });
    }

    return {
      url,
      pageTitle,
      links,
      formFields,
      endpoints: [...session.endpoints],
    };
  } finally {
    await session.close();
  }
}
