import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { useRouteStore } from '../../route/routeStore';
import { useWorldStore } from '../../world/worldStore';
import { noMatchHint } from '../../core/places';
import { ensureVenues, placeRows, useVenueStore } from './placeSearch';

/** True when the key event came from something you type into. */
function isTyping(e: KeyboardEvent | globalThis.KeyboardEvent): boolean {
  const t = e.target;
  return (
    t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))
  );
}

/**
 * Top-centre "Where do you want to go?" bar: fuzzy results, ↑ ↓ Enter Esc, and `/` to focus.
 * The key handling in `useKeyboard` ignores events from inputs, so typing never walks the player.
 */
export function SearchBar() {
  const ready = useWorldStore((s) => s.status === 'ready');
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();

  const venues = useVenueStore((s) => s.index);
  const results = useMemo(
    () => (ready && open ? placeRows(query, 8, venues) : []),
    [ready, open, query, venues],
  );

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === '/' && !isTyping(e) && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        input.current?.focus();
        input.current?.select();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const choose = (index: number) => {
    const row = results[index];
    if (!row) return;
    useRouteStore.getState().setDestination(row.building.id, row.room);
    setQuery('');
    setOpen(false);
    input.current?.blur(); // hand the keyboard back to the character
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      setActive((a) => (results.length ? (a + 1) % results.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => (results.length ? (a - 1 + results.length) % results.length : 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      choose(active);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      if (query) setQuery('');
      else input.current?.blur();
      setOpen(false);
    }
  };

  return (
    <div className="nav-search" role="search">
      {/* The whole pill (icon, padding) focuses the input, not just the text area (MOB-04). */}
      <div
        className="nav-search-field"
        style={{ cursor: 'text' }}
        onMouseDown={(e) => {
          // Don't let a press on the icon/padding blur an already focused input.
          if (e.target !== input.current) e.preventDefault();
        }}
        onClick={(e) => {
          if (e.target !== input.current) input.current?.focus();
        }}
      >
        <svg className="nav-search-icon" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" strokeWidth="2.4" />
          <path
            d="M15.5 15.5 21 21"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
        </svg>
        <input
          ref={input}
          type="text"
          role="combobox"
          aria-expanded={open && results.length > 0}
          aria-controls={listId}
          aria-activedescendant={results.length ? `${listId}-${active}` : undefined}
          aria-label="Where do you want to go?"
          placeholder={ready ? 'Where do you want to go?' : 'Loading campus…'}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="go"
          disabled={!ready}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
            setOpen(true);
          }}
          onFocus={() => {
            ensureVenues();
            setOpen(true);
            setActive(0);
          }}
          onBlur={() => setOpen(false)}
          onKeyDown={onKeyDown}
        />
        <kbd className="nav-search-hint" aria-hidden="true">
          /
        </kbd>
      </div>
      {open && results.length > 0 && (
        <ul className="nav-results" id={listId} role="listbox">
          {results.map((r, i) => (
            <li
              key={r.key}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              className={i === active ? 'nav-result active' : 'nav-result'}
              // mousedown (not click) so the input does not blur and close the list first
              onMouseDown={(e) => {
                e.preventDefault();
                choose(i);
              }}
              onMouseEnter={() => setActive(i)}
            >
              <span className="nav-result-name">
                {r.title}
                {r.detail && (
                  <span className="nav-result-detail" style={{ color: '#5f6166', fontWeight: 400 }}>
                    {' '}
                    — {r.detail}
                  </span>
                )}
              </span>
              {r.code && <span className="nav-chip">{r.code}</span>}
            </li>
          ))}
        </ul>
      )}
      {open && query.trim() !== '' && results.length === 0 && ready && (
        <div className="nav-results nav-empty">
          No match for “{query.trim()}”.
          {noMatchHint(query) && <> {noMatchHint(query)}</>}
        </div>
      )}
    </div>
  );
}
