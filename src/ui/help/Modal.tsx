import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { isPlainKey, releaseHeldKeys } from './releaseKeys';

const FOCUSABLE = 'button, a[href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

/**
 * Centered modal with a focus trap. Esc closes. While open, other keys (WASD, C, Q, P …) are kept
 * away from the game's own key handlers; Tab / Enter / Space still work for the buttons.
 * Key *releases* are deliberately not swallowed: if the sheet opens mid-movement, the held key's keyup must still
 * reach the input handlers, or W/E/Q (walk, fly up/down) would stay stuck on. On open the held keys are
 * released anyway (a key held while the dialog opens would otherwise keep walking behind it).
 * `closeKeys` (e.g. `?` / `H` for help, `,` for settings) close it like Esc, so a hotkey toggles its own dialog.
 */
export function Modal({
  label,
  onClose,
  onKey,
  closeKeys,
  className = 'hlp-modal',
  backdropClassName = 'hlp-backdrop',
  labelledBy,
  children,
}: {
  label?: string;
  /** Id of the element that names the dialog (instead of `label`). */
  labelledBy?: string;
  /** Keys (KeyboardEvent.key) that also close the dialog. */
  closeKeys?: readonly string[];
  className?: string;
  backdropClassName?: string;
  onClose: () => void;
  /** Extra key handling (e.g. arrows in the tutorial). */
  onKey?: (e: KeyboardEvent) => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    releaseHeldKeys();
    const prev = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const first = ref.current?.querySelector<HTMLElement>('[data-autofocus]') ?? ref.current;
    first?.focus();
    return () => prev?.focus?.();
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        onClose();
        return;
      }
      if (closeKeys?.includes(e.key) && isPlainKey(e)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        onClose();
        return;
      }
      if (e.key === 'Tab') {
        const items = Array.from(ref.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);
        if (items.length === 0) return;
        const first = items[0]!;
        const last = items[items.length - 1]!;
        const active = document.activeElement;
        if (!ref.current?.contains(active)) {
          e.preventDefault();
          first.focus();
        } else if (e.shiftKey && active === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && active === last) {
          e.preventDefault();
          first.focus();
        }
        return;
      }
      onKey?.(e);
      // Keep movement and panel hotkeys from reaching the game; default actions (button clicks) stay.
      e.stopImmediatePropagation();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [onClose, onKey, closeKeys]);

  return (
    <div
      className={backdropClassName}
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={className}
        role="dialog"
        aria-modal="true"
        aria-label={labelledBy ? undefined : label}
        aria-labelledby={labelledBy}
        ref={ref}
        tabIndex={-1}
      >
        {children}
      </div>
    </div>
  );
}
