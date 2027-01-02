export interface ModelElement {
  ref: string; // CSS-selector-style ref usable by fill/click/etc. — a
  // generated [data-pw-ref="..."] attribute selector, not necessarily
  // the element's own id (Week 5 Round 3c: role/text-based collection).
  tag: string; // lowercase tag name, e.g. 'input', 'button', 'a'
  type?: string; // the element's `type` attribute when present
  role?: string; // the element's `role` attribute when present
  href?: string; // the element's `href` attribute when present (links)
  idHint?: string; // the element's own id, when present — a hint only,
  // never the ref itself; some pages have none at all.
  text: string; // accessible name: label/aria-label/placeholder/name, '' if none
}

export interface ModelRequest {
  /** Step instruction, non-secret {{vars}} already resolved to literal
   * values by the caller. Never contains a secret value — only
   * `secretNames` names them. NOT safe to log/trace as-is: it carries
   * resolved page/test data. */
  instruction: string;
  /** The page's own base URL (QaConfig.baseUrl) — for absolute navigate
   * targets. Distinct from a model config's own `baseUrl` (the API
   * endpoint) — do not conflate the two. */
  pageBaseUrl: string;
  pageUrl: string;
  pageTitle: string;
  elements: ModelElement[];
  /** Secret names available this step (never values). */
  secretNames: string[];
  retry?: { previousReply: string; parseError: string };
}

export interface ModelUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface ModelReply {
  /** Raw reply text, expected to be exactly one JSON Action object or a
   * small JSON array of them. NOT safe to log/trace as-is. */
  text: string;
  usage: ModelUsage;
}

export interface ModelAdapter {
  generate(request: ModelRequest): Promise<ModelReply>;
}

export interface ModelSettings {
  provider: string;
  model: string;
  baseUrl?: string;
}
