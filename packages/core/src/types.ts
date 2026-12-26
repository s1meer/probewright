export type ElementRef = string;

export type PressKey = 'Enter' | 'Tab' | 'Escape' | 'ArrowDown' | 'ArrowUp';
export type WaitFor = 'network-idle' | 'text';
export type Verdict = 'pass' | 'fail';

export type Assertion =
  | { kind: 'text-visible'; text: string }
  | { kind: 'url-matches'; pattern: string }
  | { kind: 'value-equals'; variable: string; expected: string }
  | { kind: 'rule'; rule: string; args: Record<string, string> };

export type Action =
  | { kind: 'navigate'; url: string }
  | { kind: 'click'; ref: ElementRef; why: string }
  | { kind: 'fill'; ref: ElementRef; value: string; secret?: boolean }
  | { kind: 'select'; ref: ElementRef; option: string }
  | { kind: 'press'; key: PressKey }
  | { kind: 'wait'; for: WaitFor; text?: string; timeoutMs?: number }
  | { kind: 'assert'; check: Assertion }
  | { kind: 'extract'; ref: ElementRef; as: string }
  | { kind: 'done'; verdict: Verdict; reason: string };

export type Effect =
  | { kind: 'read' }
  | { kind: 'navigate'; host: string }
  | { kind: 'input'; sensitive: boolean }
  | { kind: 'submit' }
  | { kind: 'none' };

type ActionKind = Action['kind'];

type EffectFn = (action: Action) => Effect;

export const EFFECTS: Record<ActionKind, EffectFn> = {
  navigate: (action) => {
    const a = action as Extract<Action, { kind: 'navigate' }>;
    let url: URL;
    try {
      url = new URL(a.url);
    } catch {
      return { kind: 'navigate', host: '' };
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return { kind: 'navigate', host: '' };
    }
    return { kind: 'navigate', host: url.host };
  },
  click: (action) => {
    const a = action as Extract<Action, { kind: 'click' }>;
    const why = a.why.toLowerCase();
    if (
      why.includes('submit') ||
      why.includes('pay') ||
      why.includes('send') ||
      why.includes('confirm')
    ) {
      return { kind: 'submit' };
    }
    return { kind: 'none' };
  },
  fill: (action) => {
    const a = action as Extract<Action, { kind: 'fill' }>;
    return { kind: 'input', sensitive: a.secret === true };
  },
  select: () => ({ kind: 'read' }),
  press: () => ({ kind: 'none' }),
  wait: () => ({ kind: 'read' }),
  assert: () => ({ kind: 'read' }),
  extract: () => ({ kind: 'read' }),
  done: () => ({ kind: 'none' }),
};

export function effectFor(action: Action): Effect {
  return EFFECTS[action.kind](action);
}
