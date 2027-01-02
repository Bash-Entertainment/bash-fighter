// Minimal DOM used by panel behavior tests; no browser dependency.
class FakeClassList {
  private readonly el: FakeElement;
  constructor(el: FakeElement) {
    this.el = el;
  }
  private get set(): Set<string> {
    return new Set(this.el.className.split(/\s+/).filter(Boolean));
  }
  private write(s: Set<string>): void {
    this.el.className = [...s].join(' ');
  }
  add(...names: string[]): void {
    const s = this.set;
    for (const n of names) s.add(n);
    this.write(s);
  }
  remove(...names: string[]): void {
    const s = this.set;
    for (const n of names) s.delete(n);
    this.write(s);
  }
  toggle(name: string, force?: boolean): boolean {
    const present = force ?? !this.contains(name);
    if (present) this.add(name);
    else this.remove(name);
    return present;
  }
  contains(name: string): boolean {
    return this.set.has(name);
  }
}

export class FakeElement extends EventTarget {
  tagName: string;
  className = '';
  id = '';
  type = '';
  value = '';
  checked = false;
  children: FakeElement[] = [];
  parent: FakeElement | null = null;
  private _textContent = '';
  classList = new FakeClassList(this);
  // Data attributes and the few element properties the rating row sets on its own nodes.
  dataset: Record<string, string> = {};
  tabIndex = 0;
  maxLength = 0;
  placeholder = '';
  autocomplete = '';
  disabled = false;
  style: Record<string, string> = {};
  isConnected = true;
  /** Simulates the browser's :focus-visible heuristic for keyboard focus. */
  focusVisible = false;

  constructor(tagName: string) {
    super();
    this.tagName = tagName.toUpperCase();
  }

  get textContent(): string {
    return this._textContent + this.children.map((child) => child.textContent).join('');
  }
  set textContent(v: string) {
    this._textContent = v;
    this.children = [];
  }

  appendChild(child: FakeElement): FakeElement {
    child.parent = this;
    this.children.push(child);
    return child;
  }

  /** Takes the node out of its parent, as Element.remove() does. */
  remove(): void {
    const parent = this.parent;
    if (parent === null) return;
    parent.children = parent.children.filter((child) => child !== this);
    this.parent = null;
  }

  insertAdjacentElement(position: string, el: FakeElement): FakeElement | null {
    if (position !== 'afterend') throw new Error(`unsupported position: ${position}`);
    if (this.parent === null) return null;
    const idx = this.parent.children.indexOf(this);
    if (idx === -1) return null;
    this.parent.children.splice(idx + 1, 0, el);
    el.parent = this.parent;
    return el;
  }

  append(...nodes: FakeElement[]): void {
    for (const node of nodes) this.appendChild(node);
  }

  prepend(child: FakeElement): void {
    child.parent = this;
    this.children.unshift(child);
  }

  focus(): void {
    const doc = (globalThis as { document?: { activeElement?: unknown; inputState?: { lastInputWasKeyboard?: boolean } } }).document;
    if (!doc) return;
    doc.activeElement = this;
    // Mirror the browser heuristic: focus() shows :focus-visible only when
    // the keyboard was the last thing used.
    this.focusVisible = doc.inputState?.lastInputWasKeyboard === true;
  }

  blur(): void {
    const doc = (globalThis as { document?: { activeElement?: unknown; body?: unknown } }).document;
    if (doc && doc.activeElement === this) doc.activeElement = doc.body ?? null;
    this.focusVisible = false;
  }

  contains(target: unknown): boolean {
    if (this === target) return true;
    const stack = [...this.children];
    while (stack.length > 0) {
      const el = stack.shift()!;
      if (el === target) return true;
      stack.push(...el.children);
    }
    return false;
  }

  closest(selector: string): FakeElement | null {
    if (!selector.startsWith('.')) return null;
    const cls = selector.slice(1);
    if (this.classList.contains(cls)) return this;
    for (let cur = this.parent; cur; cur = cur.parent) {
      if (cur.classList.contains(cls)) return cur;
    }
    return null;
  }

  matches(selector: string): boolean {
    if (selector === ':focus-visible') {
      const doc = (globalThis as { document?: { activeElement?: unknown } }).document;
      return this.focusVisible && doc?.activeElement === this;
    }
    if (selector.startsWith('.')) return this.classList.contains(selector.slice(1));
    return this.tagName === selector.toUpperCase();
  }

  querySelectorAll(selector: string): FakeElement[] {
    const tags = new Set(
      selector
        .split(',')
        .map((part) => part.trim().split('[')[0]!.split(':')[0]!.toUpperCase())
        .filter(Boolean),
    );
    const out: FakeElement[] = [];
    const stack = [...this.children];
    while (stack.length > 0) {
      const el = stack.shift()!;
      if (tags.has(el.tagName)) out.push(el);
      stack.unshift(...el.children);
    }
    return out;
  }

  setAttribute(name: string, value: string): void {
    if (name === 'class') this.className = value;
    else if (name === 'type') this.type = value;
    else (this as unknown as Record<string, unknown>)[name] = value;
  }

  removeAttribute(name: string): void {
    if (name === 'class') this.className = '';
    else if (name === 'type') this.type = '';
    else delete (this as unknown as Record<string, unknown>)[name];
  }

  getAttribute(name: string): string | null {
    if (name === 'class') return this.className || null;
    if (name === 'type') return this.type || null;
    const v = (this as unknown as Record<string, unknown>)[name];
    if (typeof v === 'string') return v;
    if (v === true) return '';
    return null;
  }

  set innerHTML(html: string) {
    this.children = parseHtml(html);
    for (const child of this.children) child.parent = this;
  }

  querySelector(selector: string): FakeElement | null {
    const byId = selector.startsWith('#');
    if (!byId && !selector.startsWith('.')) throw new Error(`unsupported selector: ${selector}`);
    const name = selector.slice(1);
    const stack = [...this.children];
    while (stack.length) {
      const el = stack.shift()!;
      if (byId ? el.id === name : el.classList.contains(name)) return el;
      stack.push(...el.children);
    }
    return null;
  }
}

/** Minimal recursive-descent parser for the small, fixed HTML vocabulary
 * SettingsPanel's template uses (div/button/label/span/input, class/
 * type/aria-label/min/max/step attributes, no nesting beyond a few
 * levels). Not a general HTML parser -- just enough of one. */
function parseHtml(html: string): FakeElement[] {
  const VOID_TAGS = new Set(['input']);
  const tagRe = /<(\/?)(\w+)((?:\s+[\w-]+(?:="[^"]*")?)*)\s*\/?>|([^<]+)/g;
  const root = new FakeElement('root');
  const stack: FakeElement[] = [root];
  let match: RegExpExecArray | null;
  while ((match = tagRe.exec(html))) {
    const [, closing, tag, attrsRaw, text] = match;
    const top = stack[stack.length - 1]!;
    if (text !== undefined) {
      const trimmed = text.trim();
      if (trimmed) top.appendChild(Object.assign(new FakeElement('#text'), { textContent: trimmed }));
      continue;
    }
    if (closing) {
      if (stack.length > 1) stack.pop();
      continue;
    }
    const el = new FakeElement(tag ?? 'div');
    const attrRe = /([\w-]+)(?:="([^"]*)")?/g;
    let attrMatch: RegExpExecArray | null;
    while ((attrMatch = attrRe.exec(attrsRaw ?? ''))) {
      const [, name, value] = attrMatch;
      if (name === 'class') el.className = value ?? '';
      else if (name === 'type') el.type = value ?? '';
      else if (name === 'disabled') el.disabled = true;
      else if (name === 'maxlength') el.maxLength = Number(value ?? 0);
      else if (name === 'placeholder') el.placeholder = value ?? '';
      else if (name === 'autocomplete') el.autocomplete = value ?? '';
      else if (name) (el as unknown as Record<string, unknown>)[name] = value ?? '';
    }
    top.appendChild(el);
    if (!VOID_TAGS.has(tag ?? '')) stack.push(el);
  }
  return root.children;
}

export function installFakeDom(): { restore: () => void } {
  const g = globalThis as Record<string, unknown>;
  const prev = { document: g.document, window: g.window };
  const body = new FakeElement('body');
  const inputState = { lastInputWasKeyboard: false };
  const win = new EventTarget();
  win.addEventListener('keydown', () => { inputState.lastInputWasKeyboard = true; }, true);
  win.addEventListener('pointerdown', () => { inputState.lastInputWasKeyboard = false; }, true);
  win.addEventListener('mousedown', () => { inputState.lastInputWasKeyboard = false; }, true);
  g.document = {
    body,
    activeElement: body,
    inputState,
    createElement: (tag: string) => new FakeElement(tag),
    createElementNS: (_ns: string, tag: string) => new FakeElement(tag),
  };
  g.window = win;
  return {
    restore(): void {
      g.document = prev.document;
      g.window = prev.window;
    },
  };
}
