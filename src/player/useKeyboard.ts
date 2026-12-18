import { useEffect } from 'react';
import { joystick, keyboard, mergeMoveInput, onInputClear, pressJump, releaseJump } from './input';
import { currentMode } from '../modes/modeStore';
import { usePlayerStore } from './playerStore';

const KEY_DIRS: Record<string, 'up' | 'down' | 'left' | 'right'> = {
  KeyW: 'up',
  ArrowUp: 'up',
  KeyS: 'down',
  ArrowDown: 'down',
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyD: 'right',
  ArrowRight: 'right',
};

/** Debug "turbo" multiplier toggled with the T key (only with `?debug`), for testing. */
const TURBO = 3;

function debugEnabled(): boolean {
  return typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('debug');
}

/**
 * Wires WASD / arrow keys, Shift (run) and Space (jump) into the shared input state (plus T for
 * turbo with `?debug`). Focus moving into a dialog or a text field stops the character.
 */
export function useKeyboard(): void {
  useEffect(() => {
    const debug = debugEnabled();
    const down = new Set<'up' | 'down' | 'left' | 'right'>();

    const refresh = () => {
      keyboard.x = (down.has('right') ? 1 : 0) - (down.has('left') ? 1 : 0);
      keyboard.y = (down.has('up') ? 1 : 0) - (down.has('down') ? 1 : 0);
      mergeMoveInput();
    };

    const isTyping = (e: KeyboardEvent) => {
      const t = e.target;
      return (
        t instanceof HTMLElement &&
        (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))
      );
    };

    const onKeyDown = (e: KeyboardEvent) => {
      // Ctrl is the drone's "down" key, so WASD must still work with it held in fly mode.
      if (isTyping(e) || (e.ctrlKey && currentMode() !== 'fly') || e.metaKey || e.altKey) return;
      const dir = KEY_DIRS[e.code];
      if (dir) {
        down.add(dir);
        e.preventDefault();
        refresh();
      } else if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
        keyboard.run = true;
        mergeMoveInput();
      } else if (e.code === 'Space') {
        e.preventDefault();
        if (!e.repeat) pressJump();
      } else if (debug && e.code === 'KeyT' && !e.repeat) {
        const s = usePlayerStore.getState();
        s.setSpeedMultiplier(s.speedMultiplier === 1 ? TURBO : 1);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const dir = KEY_DIRS[e.code];
      if (dir) {
        down.delete(dir);
        refresh();
      } else if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
        keyboard.run = e.shiftKey;
        mergeMoveInput();
      } else if (e.code === 'Space') {
        releaseJump();
      }
    };

    const reset = () => {
      down.clear();
      keyboard.run = false;
      releaseJump();
      refresh();
    };

    // A dialog (help, settings …) or a text field (search) took focus: stop walking.
    const onFocusIn = (e: FocusEvent) => {
      const t = e.target;
      if (!(t instanceof HTMLElement)) return;
      const typing = t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName);
      if (typing || t.closest('[aria-modal="true"], [role="dialog"]')) {
        reset();
        joystick.x = 0;
        joystick.y = 0;
        joystick.run = false;
        mergeMoveInput();
      }
    };

    const offClear = onInputClear(() => down.clear());
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', reset);
    window.addEventListener('focusin', onFocusIn);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', reset);
      window.removeEventListener('focusin', onFocusIn);
      offClear();
      reset();
      joystick.x = 0;
      joystick.y = 0;
    };
  }, []);
}
