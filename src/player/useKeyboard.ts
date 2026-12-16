import { useEffect } from 'react';
import { joystick, keyboard, mergeMoveInput, pressJump, releaseJump } from './input';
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

/** Debug "turbo" multiplier toggled with the T key, for crossing the campus quickly while testing. */
const TURBO = 3;

/** Wires WASD / arrow keys, Shift (run), Space (jump) and T (turbo) into the shared input state. */
export function useKeyboard(): void {
  useEffect(() => {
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
      } else if (e.code === 'KeyT' && !e.repeat) {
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

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', reset);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', reset);
      reset();
      joystick.x = 0;
      joystick.y = 0;
    };
  }, []);
}
