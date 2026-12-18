import { useEffect, useRef } from 'react';
import { create } from 'zustand';
import { useGameStore } from '../game/gameStore';
import { useClassesStore } from '../ui/classes/classesStore';
import { useHelpStore } from '../ui/help/helpStore';
import { useSettingsStore } from '../ui/settings/settingsStore';
import { CHARACTERS, prefetchCharacters } from './characters';
import { usePlayerStore } from './playerStore';
import './player.css';

/** Whether the character list is open. A store (not local state) so it can join the one-panel rule. */
const usePickerStore = create<{ open: boolean; setOpen: (open: boolean) => void }>((set) => ({
  open: false,
  setOpen: (open) => {
    if (open) {
      // One panel at a time (UI-05): the picker closes help / settings / classes / quests / progress.
      useHelpStore.getState().close();
      useSettingsStore.getState().setOpen(false);
      useClassesStore.getState().setOpen(false);
      useGameStore.getState().setPanel('none');
    }
    set({ open });
  },
}));

// …and opening any of those closes the picker.
const closePicker = () => {
  if (usePickerStore.getState().open) usePickerStore.setState({ open: false });
};
useHelpStore.subscribe((h) => h.panel !== 'none' && closePicker());
useSettingsStore.subscribe((s) => s.open && closePicker());
useClassesStore.subscribe((c) => c.open && closePicker());
useGameStore.subscribe((g) => g.panel !== 'none' && closePicker());

/** Character picker. The choice is remembered in localStorage by the store. */
export function CharacterPicker() {
  const characterId = usePlayerStore((s) => s.characterId);
  const setCharacter = usePlayerStore((s) => s.setCharacter);
  const open = usePickerStore((s) => s.open);
  const setOpen = usePickerStore((s) => s.setOpen);
  const root = useRef<HTMLDivElement>(null);
  const current = CHARACTERS.find((c) => c.id === characterId) ?? CHARACTERS[0]!;

  // Esc or a press anywhere outside closes the list (UI-05).
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation(); // Esc closes the list only (not fly mode, panels …)
      setOpen(false);
    };
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', onDown, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('pointerdown', onDown, true);
    };
  }, [open, setOpen]);

  return (
    <div className="picker" ref={root} onPointerDown={(e) => e.stopPropagation()}>
      <button
        type="button"
        className="picker-toggle"
        aria-expanded={open}
        aria-haspopup="true"
        aria-label={`Character: ${current.name}. Change character`}
        onClick={(e) => {
          prefetchCharacters();
          setOpen(!open);
          e.currentTarget.blur(); // keep Space/Enter for the game, not for this button
        }}
      >
        <span className="picker-swatch" style={{ background: current.color }} />
        <span className="picker-name">{current.name}</span>
      </button>
      {open && (
        <ul className="picker-list">
          {CHARACTERS.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                className={c.id === characterId ? 'picker-item selected' : 'picker-item'}
                aria-pressed={c.id === characterId}
                onClick={(e) => {
                  setCharacter(c.id);
                  setOpen(false);
                  e.currentTarget.blur();
                }}
              >
                <span className="picker-swatch" style={{ background: c.color }} />
                {c.name}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
