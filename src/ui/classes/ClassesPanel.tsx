import { useEffect, useMemo, useRef, useState } from 'react';
import {
  DAY_NAMES,
  FAILURE_TEXT,
  compareByDayAndTime,
  formatDays,
  formatMinutes,
  formatWhen,
  nextClass,
  parseSchedule,
} from '../../core/schedule';
import type { ClassEntry } from '../../core/schedule';
import { fromTime } from '../../core/schedule';
import type { Draft } from './classesStore';
import { floorLabel } from '../../core/room';
import { useWorldStore } from '../../world/worldStore';
import {
  courseName,
  formProblem,
  goToClass,
  resolveLocation,
  useClassesStore,
} from './classesStore';
import './classes.css';

function isTyping(e: KeyboardEvent): boolean {
  const t = e.target;
  return (
    t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))
  );
}

const toTime = (m: number) => formatMinutes(m);

const EMPTY: Draft = {
  id: null,
  course: '',
  location: '',
  days: [1, 3],
  start: '10:00',
  end: '11:30',
  termStart: '',
  termEnd: '',
};

function LocationBadge({ location }: { location: string }) {
  useWorldStore((s) => s.data); // re-resolve once the map has loaded
  if (!location.trim()) return null;
  const p = resolveLocation(location);
  if (!p.building) {
    return (
      <span className="cls-warn" title="No building with this code on the Keele map">
        ⚠ unknown building
      </span>
    );
  }
  const floor = floorLabel(p.room);
  return (
    <span className="cls-ok">
      ✓ {p.building.name}
      {p.room && ` · Room ${p.room}`}
      {floor && ` · ${floor}`}
    </span>
  );
}

function ClassForm({ initial, onDone }: { initial: Draft; onDone: () => void }) {
  const [d, setD] = useState<Draft>(initial);
  const store = useClassesStore.getState();
  const start = fromTime(d.start);
  const end = fromTime(d.end);
  const problem = formProblem(d);
  const valid = problem === null;
  const toggle = (day: number) =>
    setD({ ...d, days: d.days.includes(day) ? d.days.filter((x) => x !== day) : [...d.days, day] });

  const save = () => {
    if (!valid || start === null || end === null) return;
    const entry: Omit<ClassEntry, 'id'> = {
      course: d.course.trim(),
      location: d.location.trim(),
      days: [...d.days].sort((a, b) => a - b),
      start,
      end,
      ...(d.termStart ? { termStart: d.termStart } : {}),
      ...(d.termEnd ? { termEnd: d.termEnd } : {}),
    };
    if (d.id) store.update({ ...entry, id: d.id });
    else store.add(entry);
    onDone();
  };

  return (
    <form
      className="cls-form"
      onKeyDown={(e) => {
        // Esc leaves the form, not the whole panel (GAME-12).
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          onDone();
        }
      }}
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <label>
        Course
        <input
          value={d.course}
          placeholder="EECS 2030"
          onChange={(e) => setD({ ...d, course: e.target.value })}
          autoFocus
        />
      </label>
      <label>
        Room
        <input
          value={d.location}
          placeholder="CLH 110"
          onChange={(e) => setD({ ...d, location: e.target.value })}
        />
        <LocationBadge location={d.location} />
      </label>
      <div className="cls-days" role="group" aria-label="Days">
        {DAY_NAMES.map((n, i) => (
          <button
            type="button"
            key={n}
            className={d.days.includes(i) ? 'on' : ''}
            aria-pressed={d.days.includes(i)}
            onClick={() => toggle(i)}
          >
            {n}
          </button>
        ))}
      </div>
      <div className="cls-row">
        <label>
          Start
          <input
            type="time"
            value={d.start}
            onChange={(e) => setD({ ...d, start: e.target.value })}
          />
        </label>
        <label>
          End
          <input type="time" value={d.end} onChange={(e) => setD({ ...d, end: e.target.value })} />
        </label>
      </div>
      <div className="cls-row">
        <label>
          Term starts (optional)
          <input
            type="date"
            value={d.termStart}
            onChange={(e) => setD({ ...d, termStart: e.target.value })}
          />
        </label>
        <label>
          Term ends (optional)
          <input
            type="date"
            value={d.termEnd}
            onChange={(e) => setD({ ...d, termEnd: e.target.value })}
          />
        </label>
      </div>
      {problem && (
        <p className="cls-hint" id="cls-form-problem" role="status">
          {problem}
        </p>
      )}
      <div className="cls-actions">
        <button
          type="submit"
          className="nav-btn primary"
          disabled={!valid}
          aria-describedby={problem ? 'cls-form-problem' : undefined}
        >
          {d.id ? 'Save' : 'Add class'}
        </button>
        <button type="button" className="nav-btn ghost" onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function ImportBox({ onDone }: { onDone: () => void }) {
  const [text, setText] = useState('');
  const [msg, setMsg] = useState('');
  const run = () => {
    const { classes, errors } = parseSchedule(text);
    if (classes.length) useClassesStore.getState().addParsed(classes);
    if (errors.length) {
      setText(errors.map((e) => e.line).join('\n'));
      const n = errors.length;
      setMsg(
        `Added ${classes.length}. Couldn’t read ${n} line${n > 1 ? 's' : ''} — fix below:\n` +
          errors.map((e) => `• “${e.line}”: ${FAILURE_TEXT[e.reason]}`).join('\n'),
      );
    } else onDone();
  };
  return (
    <div
      className="cls-form"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          onDone();
        }
      }}
    >
      <label>
        Paste one class per line
        <textarea
          rows={5}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={
            'EECS 2030 LEC Mon/Wed 10:00-11:30 CLH 110\nMATH 1025 Tue/Thu 1:00pm-2:30pm LAS C'
          }
        />
      </label>
      {msg && (
        <p className="cls-warn cls-import-msg" role="status">
          {msg}
        </p>
      )}
      <div className="cls-actions">
        <button className="nav-btn primary" disabled={!text.trim()} onClick={run}>
          Import
        </button>
        <button className="nav-btn ghost" onClick={onDone}>
          Cancel
        </button>
      </div>
    </div>
  );
}

/** "My classes": button (and `C`), schedule list, add/edit/import, route to the next class. */
export function ClassesPanel() {
  const open = useClassesStore((s) => s.open);
  const classes = useClassesStore((s) => s.classes);
  const ready = useWorldStore((s) => s.status === 'ready');
  const [mode, setMode] = useState<'list' | 'form' | 'import'>('list');
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [now, setNow] = useState(() => new Date());
  const [err, setErr] = useState('');
  const [undo, setUndo] = useState<{ entry: ClassEntry; index: number } | null>(null);
  const modeRef = useRef(mode);
  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      if (e.code === 'KeyC' && !isTyping(e)) {
        // Don't let this key press type a "c" into a field that gets focus (GAME-12).
        e.preventDefault();
        useClassesStore.getState().setOpen(!useClassesStore.getState().open);
      } else if (e.key === 'Escape' && useClassesStore.getState().open) {
        if (modeRef.current !== 'list') setMode('list');
        else useClassesStore.getState().setOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // A closed panel reopens on the list, never mid-form (reset while rendering, so a quick
  // close + reopen can't skip it).
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (!open) {
      setMode('list');
      setUndo(null);
    }
  }

  // The delete's Undo lasts 8 s.
  useEffect(() => {
    if (!undo) return;
    const id = window.setTimeout(() => setUndo(null), 8000);
    return () => window.clearTimeout(id);
  }, [undo]);

  useEffect(() => {
    if (!open) return;
    const tick = () => setNow(new Date());
    const first = window.setTimeout(tick, 0);
    const id = window.setInterval(tick, 30_000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(id);
    };
  }, [open]);

  const next = useMemo(() => nextClass(classes, now), [classes, now]);
  const sorted = useMemo(() => [...classes].sort(compareByDayAndTime), [classes]);

  const go = (location: string) => {
    if (!goToClass(location)) setErr(`Can’t find the building for “${location || 'no room'}”.`);
    else setErr('');
  };

  if (!ready) return null;
  return (
    <>
      <button
        className="cls-fab"
        aria-label="My classes (C)"
        onClick={() => useClassesStore.getState().setOpen(!open)}
        aria-expanded={open}
        title="My classes (C)"
      >
        📚 <span>My classes</span>
      </button>
      {open && (
        <section className="cls-panel" role="dialog" aria-modal="true" aria-label="My classes">
          <header className="cls-head">
            <h2>My classes</h2>
            <button
              className="cls-x"
              aria-label="Close"
              onClick={() => useClassesStore.getState().setOpen(false)}
            >
              ×
            </button>
          </header>

          {mode === 'form' && <ClassForm initial={draft} onDone={() => setMode('list')} />}
          {mode === 'import' && <ImportBox onDone={() => setMode('list')} />}
          {mode === 'list' && (
            <>
              <div className="cls-next">
                {next ? (
                  <>
                    <div>
                      <strong>
                        {next.startsInMin < 0 ? 'Now' : 'Next'}: {courseName(next.cls)}
                      </strong>
                      <div className="cls-sub">
                        {formatWhen(next)} · {next.cls.location || 'no room'}
                      </div>
                    </div>
                    <button className="nav-btn primary" onClick={() => go(next.cls.location)}>
                      Route to next class
                    </button>
                  </>
                ) : (
                  <p className="cls-sub">
                    {classes.length
                      ? 'No upcoming classes.'
                      : 'Add your classes to get routed to the next one.'}
                  </p>
                )}
              </div>
              {err && <p className="cls-warn">{err}</p>}
              {undo && (
                <div className="cls-undo" role="status">
                  <span>Deleted {courseName(undo.entry)}.</span>
                  <button
                    className="nav-btn"
                    onClick={() => {
                      useClassesStore.getState().restore(undo.entry, undo.index);
                      setUndo(null);
                    }}
                  >
                    Undo
                  </button>
                </div>
              )}
              <ul className="cls-list">
                {sorted.map((c) => (
                  <li key={c.id} className={next?.cls.id === c.id ? 'next' : ''}>
                    <div className="cls-main">
                      <strong>{courseName(c)}</strong>
                      <span className="cls-sub">
                        {formatDays(c.days)} {toTime(c.start)}–{toTime(c.end)}
                      </span>
                      <span className="cls-sub">{c.location || 'no room'}</span>
                      <LocationBadge location={c.location} />
                    </div>
                    <div className="cls-btns">
                      <button className="nav-btn primary" onClick={() => go(c.location)}>
                        Go
                      </button>
                      <button
                        className="nav-btn"
                        onClick={() => {
                          setDraft({
                            id: c.id,
                            course: c.course,
                            location: c.location,
                            days: c.days,
                            start: toTime(c.start),
                            end: toTime(c.end),
                            termStart: c.termStart ?? '',
                            termEnd: c.termEnd ?? '',
                          });
                          setMode('form');
                        }}
                      >
                        Edit
                      </button>
                      <button
                        className="nav-btn ghost"
                        aria-label={`Delete ${courseName(c)}`}
                        onClick={() => {
                          const index = classes.findIndex((x) => x.id === c.id);
                          useClassesStore.getState().remove(c.id);
                          setUndo({ entry: c, index });
                        }}
                      >
                        Delete
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
              <div className="cls-actions">
                <button
                  className="nav-btn primary"
                  onClick={() => {
                    setDraft(EMPTY);
                    setMode('form');
                  }}
                >
                  + Add class
                </button>
                <button className="nav-btn" onClick={() => setMode('import')}>
                  Paste schedule
                </button>
              </div>
              <p className="cls-foot">Saved on this device only. Times are Toronto time.</p>
            </>
          )}
        </section>
      )}
    </>
  );
}
