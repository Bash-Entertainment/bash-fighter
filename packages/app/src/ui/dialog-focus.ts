// Shared accessibility and focus management for modal panels (#378):
// sets ARIA dialog attributes, moves focus to the Close button on open,
// keeps Tab navigation inside the dialog, and returns focus on close only
// when opened from the keyboard (so pointer clicks never leave Space
// re-activating an opening button, #377).

interface WindowInputState {
  lastInputWasKeyboard: boolean;
}

const inputStateByWindow = new WeakMap<object, WindowInputState>();

function ensureInputTracker(win: Window): WindowInputState {
  const existing = inputStateByWindow.get(win);
  if (existing) return existing;

  const state: WindowInputState = { lastInputWasKeyboard: false };
  inputStateByWindow.set(win, state);

  const markKeyboard = (): void => {
    state.lastInputWasKeyboard = true;
  };
  const markPointer = (): void => {
    state.lastInputWasKeyboard = false;
  };
  const onClickCapture = (e: Event): void => {
    if (typeof (e as MouseEvent).detail === 'number' && (e as MouseEvent).detail > 0) {
      state.lastInputWasKeyboard = false;
    }
  };

  win.addEventListener('keydown', markKeyboard, true);
  win.addEventListener('pointerdown', markPointer, true);
  win.addEventListener('mousedown', markPointer, true);
  win.addEventListener('click', onClickCapture, true);
  return state;
}

interface FocusableLike {
  focus?: () => void;
  blur?: () => void;
  isConnected?: boolean;
  disabled?: boolean;
  closest?: (selector: string) => unknown;
  style?: { display?: string };
}

function activeElement(): FocusableLike | null {
  if (typeof document === 'undefined') return null;
  return (document.activeElement as FocusableLike | null) ?? null;
}

function rootContains(root: HTMLElement, target: FocusableLike | null): boolean {
  if (!target) return false;
  const r = root as unknown as { contains?: (node: unknown) => boolean; children?: unknown[] };
  if (typeof r.contains === 'function') return r.contains(target);
  const stack: unknown[] = [...(r.children ?? [])];
  while (stack.length > 0) {
    const node = stack.shift() as { children?: unknown[] };
    if (node === target) return true;
    if (node.children) stack.push(...node.children);
  }
  return false;
}

function isHiddenOrDisabled(el: FocusableLike): boolean {
  if (el.disabled) return true;
  if (el.style?.display === 'none') return true;
  if (typeof el.closest === 'function' && el.closest('.hidden')) return true;
  return false;
}

export class DialogFocusController {
  private readonly root: HTMLElement;
  private readonly closeBtn: HTMLButtonElement;
  private returnFocusTo: FocusableLike | null = null;
  private readonly trapHandler = (e: KeyboardEvent): void => this.handleTab(e);

  constructor(root: HTMLElement, titleEl: HTMLElement, closeBtn: HTMLButtonElement, titleId: string) {
    this.root = root;
    this.closeBtn = closeBtn;
    if (!titleEl.id) titleEl.id = titleId;
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-labelledby', titleEl.id);
    if (typeof window !== 'undefined') ensureInputTracker(window);
  }

  onOpen(): void {
    const state = typeof window !== 'undefined' ? ensureInputTracker(window) : { lastInputWasKeyboard: false };
    const current = activeElement();
    if (!rootContains(this.root, current)) {
      // Never return focus to a hidden element: switching Controls <-> Moves
      // by keyboard leaves focus on the panel that just hid (#477).
      this.returnFocusTo = state.lastInputWasKeyboard && current && !isHiddenOrDisabled(current) ? current : null;
    }
    if (typeof window !== 'undefined') {
      // Bubble phase so Controls' capture-phase key-rebind listener still sees keys first.
      window.addEventListener('keydown', this.trapHandler);
    }
    (this.closeBtn as unknown as FocusableLike).focus?.();
  }

  onClose(): void {
    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown', this.trapHandler);
    }
    const target = this.returnFocusTo;
    this.returnFocusTo = null;
    if (target && target.isConnected !== false && typeof target.focus === 'function') {
      target.focus();
    }
    const current = activeElement();
    if (rootContains(this.root, current)) {
      current?.blur?.();
    }
  }

  private handleTab(e: KeyboardEvent): void {
    if (e.key !== 'Tab' || this.root.classList.contains('hidden')) return;
    if (typeof this.root.querySelectorAll !== 'function') return;
    const candidates = Array.from(
      this.root.querySelectorAll(
        'button, input, textarea, select, a[href], [tabindex]:not([tabindex="-1"])',
      ) as unknown as ArrayLike<FocusableLike>,
    ).filter((el) => !isHiddenOrDisabled(el));
    if (candidates.length === 0) return;

    const first = candidates[0]!;
    const last = candidates[candidates.length - 1]!;
    const current = activeElement();
    const inside = rootContains(this.root, current);

    if (e.shiftKey) {
      if (!inside || current === first) {
        e.preventDefault();
        last.focus?.();
      }
    } else if (!inside || current === last) {
      e.preventDefault();
      first.focus?.();
    }
  }
}
