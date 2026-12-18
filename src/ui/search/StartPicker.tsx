import { useMemo, useState } from 'react';
import { ensureStations, useRouteStore } from '../../route/routeStore';
import { placeRows } from './placeSearch';
import { buildingPlace } from '../../route/startPoint';

/**
 * "Start from" row of the destination card: My position (default), the subway stations, or any
 * building found by search. Picking one re-plans the route from there.
 */
export function StartPicker() {
  const startPlace = useRouteStore((s) => s.startPlace);
  const stations = useRouteStore((s) => s.stations);
  const destinationId = useRouteStore((s) => s.destination?.id);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const results = useMemo(
    () =>
      open && query.trim()
        ? placeRows(query, 6, null)
            .filter((r) => r.kind === 'building' && r.building.id !== destinationId)
            .map((r) => r.building)
            .slice(0, 5)
        : [],
    [open, query, destinationId],
  );

  const choose = (place: ReturnType<typeof buildingPlace> | null) => {
    useRouteStore.getState().setStartPlace(place);
    setOpen(false);
    setQuery('');
  };

  return (
    <div className="nav-start">
      <button
        type="button"
        className="nav-start-toggle"
        aria-expanded={open}
        onClick={() => {
          if (!open) ensureStations();
          setOpen((o) => !o);
        }}
      >
        <span className="nav-start-label">Start from</span>
        <strong>{startPlace ? startPlace.name : 'My position'}</strong>
        <span aria-hidden="true">{open ? '▴' : '▾'}</span>
      </button>
      {open && (
        <div className="nav-start-menu" role="listbox" aria-label="Start from">
          <button
            type="button"
            role="option"
            aria-selected={!startPlace}
            className={!startPlace ? 'nav-start-opt active' : 'nav-start-opt'}
            onClick={() => choose(null)}
          >
            My position
          </button>
          {stations.map((s) => (
            <button
              key={s.id}
              type="button"
              role="option"
              aria-selected={startPlace?.id === s.id}
              className={startPlace?.id === s.id ? 'nav-start-opt active' : 'nav-start-opt'}
              onClick={() => choose(s)}
            >
              {s.name}
            </button>
          ))}
          <input
            type="text"
            className="nav-start-input"
            placeholder="Another building…"
            aria-label="Start from another building"
            autoComplete="off"
            spellCheck={false}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && results[0]) choose(buildingPlace(results[0]));
              if (e.key === 'Escape') setOpen(false);
              e.stopPropagation();
            }}
          />
          {results.map((b) => (
            <button
              key={b.id}
              type="button"
              role="option"
              aria-selected={startPlace?.id === b.id}
              className="nav-start-opt"
              onClick={() => choose(buildingPlace(b))}
            >
              {b.name}
              {b.code && <span className="nav-chip">{b.code}</span>}
            </button>
          ))}
          {query.trim() !== '' && results.length === 0 && (
            <div className="nav-start-empty">No match for “{query.trim()}”.</div>
          )}
        </div>
      )}
    </div>
  );
}
