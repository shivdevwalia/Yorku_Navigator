import { useEffect, useRef } from 'react';
import { useSoundStore } from '../../audio/soundStore';
import { modeSwitchUrl } from './settings';
import type { AppMode, MotionChoice, QualityChoice, TextSize, Units } from './settings';
import { useSettingsStore } from './settingsStore';
import './settings.css';

function isTyping(t: EventTarget | null): boolean {
  return (
    t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))
  );
}

interface SegProps<T extends string> {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (v: T) => void;
  hint?: string;
}

function Segmented<T extends string>({ label, value, options, onChange, hint }: SegProps<T>) {
  return (
    <fieldset className="set-row">
      <legend>{label}</legend>
      <div className="set-seg">
        {options.map((o) => (
          <label key={o.value} className={value === o.value ? 'on' : ''}>
            <input
              type="radio"
              name={label}
              value={o.value}
              checked={value === o.value}
              onChange={() => onChange(o.value)}
            />
            <span>{o.label}</span>
          </label>
        ))}
      </div>
      {hint && <p className="set-hint">{hint}</p>}
    </fieldset>
  );
}

/** Gear button (and `,` key) + the settings dialog. Rendered in both the 3D and 2D apps. */
export function SettingsPanel({
  appMode,
  soundAvailable,
}: {
  appMode: AppMode;
  soundAvailable: boolean;
}) {
  const s = useSettingsStore();
  const volume = useSoundStore((v) => v.volume);
  const muted = useSoundStore((v) => v.muted);
  const dialogRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && useSettingsStore.getState().open) {
        e.stopPropagation();
        useSettingsStore.getState().setOpen(false);
        return;
      }
      if (e.key !== ',' || e.ctrlKey || e.metaKey || e.altKey || e.repeat || isTyping(e.target))
        return;
      const st = useSettingsStore.getState();
      st.setOpen(!st.open);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  useEffect(() => {
    if (s.open) {
      openerRef.current = document.activeElement as HTMLElement | null;
      dialogRef.current?.querySelector<HTMLElement>('input,button,select')?.focus();
    } else {
      openerRef.current?.focus?.();
      openerRef.current = null;
    }
  }, [s.open]);

  // Keep Tab inside the dialog.
  const onDialogKey = (e: React.KeyboardEvent) => {
    if (e.key !== 'Tab') return;
    const items = dialogRef.current?.querySelectorAll<HTMLElement>('input,button,select');
    if (!items || items.length === 0) return;
    const first = items[0]!;
    const last = items[items.length - 1]!;
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  const switchMode = () => {
    const to: AppMode = appMode === '3d' ? '2d' : '3d';
    s.set('plainMap', to === '2d');
    const { search, hash, pathname } = window.location;
    window.location.href = modeSwitchUrl(search, hash, pathname, to);
  };

  return (
    <>
      <button
        className="set-gear"
        aria-label="Settings"
        aria-haspopup="dialog"
        title="Settings (,)"
        onClick={() => s.setOpen(true)}
      >
        <span aria-hidden="true">⚙</span>
      </button>
      {s.open && (
        <div className="set-backdrop" onClick={() => s.setOpen(false)}>
          <div
            ref={dialogRef}
            className="set-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="set-title"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={onDialogKey}
          >
            <div className="set-head">
              <h2 id="set-title">Settings</h2>
              <button
                className="set-close"
                aria-label="Close settings"
                onClick={() => s.setOpen(false)}
              >
                ✕
              </button>
            </div>
            {appMode === '3d' && (
              <Segmented<QualityChoice>
                label="Graphics quality"
                value={s.quality}
                onChange={(v) => s.set('quality', v)}
                options={[
                  { value: 'auto', label: 'Auto' },
                  { value: 'high', label: 'High' },
                  { value: 'low', label: 'Low' },
                ]}
                hint="Low is faster on older laptops and phones."
              />
            )}
            <Segmented<MotionChoice>
              label="Reduced motion"
              value={s.reducedMotion}
              onChange={(v) => s.set('reducedMotion', v)}
              options={[
                { value: 'auto', label: 'Auto' },
                { value: 'on', label: 'On' },
                { value: 'off', label: 'Off' },
              ]}
              hint={`Auto follows your device. Currently ${s.reduced ? 'reduced' : 'full'} motion.`}
            />
            <Segmented<TextSize>
              label="Text size"
              value={s.textSize}
              onChange={(v) => s.set('textSize', v)}
              options={[
                { value: 'normal', label: 'Normal' },
                { value: 'large', label: 'Large' },
              ]}
            />
            <fieldset className="set-row">
              <legend>High-contrast interface</legend>
              <label className="set-check">
                <input
                  type="checkbox"
                  checked={s.highContrast}
                  onChange={(e) => s.set('highContrast', e.target.checked)}
                />
                <span>Stronger colours and borders</span>
              </label>
            </fieldset>
            {soundAvailable && (
              <fieldset className="set-row">
                <legend>Sound volume</legend>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round((muted ? 0 : volume) * 100)}
                  aria-label="Sound volume"
                  onChange={(e) => useSoundStore.getState().setVolume(Number(e.target.value) / 100)}
                />
              </fieldset>
            )}
            <Segmented<Units>
              label="Route summary"
              value={s.units}
              onChange={(v) => s.set('units', v)}
              options={[
                { value: 'm', label: 'Metres + time' },
                { value: 'min', label: 'Minutes only' },
              ]}
            />
            <div className="set-row">
              <button className="set-mode" onClick={switchMode}>
                {appMode === '3d' ? 'Switch to plain 2D map' : 'Switch to 3D map'}
              </button>
              <p className="set-hint">
                {appMode === '3d'
                  ? 'A simple top-down map: no graphics card needed, works with screen readers.'
                  : 'The full 3D campus (needs WebGL).'}
              </p>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
