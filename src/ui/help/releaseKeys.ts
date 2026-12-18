/**
 * Let go of every held movement key (WASD / arrows / Shift / Space, fly up/down). Called when a modal
 * opens: the keyup of a key held at that moment may never reach the game, and the character would keep
 * walking behind the dialog (QA WALK-12). The keyboard handlers in `useKeyboard` and `ModeControls`
 * already reset everything on window `blur`, so a synthetic blur reuses that one code path.
 */
export function releaseHeldKeys(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event('blur'));
}

const NON_TEXT_INPUTS = new Set([
  'radio',
  'checkbox',
  'range',
  'button',
  'submit',
  'reset',
  'color',
]);

/** True when `target` takes typed text (so letter keys must not act as hotkeys). */
export function isTextEntry(target: EventTarget | null): boolean {
  if (typeof HTMLElement === 'undefined' || !(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target.tagName === 'TEXTAREA') return true;
  if (target.tagName === 'INPUT') {
    return !NON_TEXT_INPUTS.has(((target as HTMLInputElement).type || 'text').toLowerCase());
  }
  return false;
}

/** True when a key event should act as a panel hotkey (no modifiers, not auto-repeat, not typing). */
export function isPlainKey(e: KeyboardEvent): boolean {
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return false;
  return !isTextEntry(e.target);
}
