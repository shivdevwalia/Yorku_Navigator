import { useState } from 'react';
import { CHARACTERS, prefetchCharacters } from './characters';
import { usePlayerStore } from './playerStore';
import './player.css';

/** Small, temporary character picker. The choice is remembered in localStorage by the store. */
export function CharacterPicker() {
  const characterId = usePlayerStore((s) => s.characterId);
  const setCharacter = usePlayerStore((s) => s.setCharacter);
  const [open, setOpen] = useState(false);
  const current = CHARACTERS.find((c) => c.id === characterId) ?? CHARACTERS[0]!;

  return (
    <div className="picker" onPointerDown={(e) => e.stopPropagation()}>
      <button
        type="button"
        className="picker-toggle"
        aria-expanded={open}
        aria-label={`Character: ${current.name}. Change character`}
        onClick={(e) => {
          prefetchCharacters();
          setOpen((o) => !o);
          e.currentTarget.blur(); // keep Space/Enter for the game, not for this button
        }}
      >
        <span className="picker-swatch" style={{ background: current.color }} />
        {current.name}
      </button>
      {open && (
        <ul className="picker-list">
          {CHARACTERS.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                className={c.id === characterId ? 'picker-item selected' : 'picker-item'}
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
