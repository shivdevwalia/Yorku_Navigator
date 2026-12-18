import { useCallback, useEffect } from 'react';
import { useSoundStore } from '../../audio/soundStore';
import { Modal } from '../help/Modal';
import { isPlainKey } from '../help/releaseKeys';
import { modeSwitchUrl, motionHint } from './settings';
import type { AppMode, MotionChoice, QualityChoice, TextSize, Units } from './settings';
import { useSettingsStore } from './settingsStore';
import './settings.css';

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

/** `,` opens settings; with the dialog open the same key closes it (handled by the Modal). */
const SETTINGS_KEYS = [','] as const;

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
  const close = useCallback(() => useSettingsStore.getState().setOpen(false), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== ',' || !isPlainKey(e) || useSettingsStore.getState().open) return;
      useSettingsStore.getState().setOpen(true);
    };
    // Capture phase, registered before any dialog's: `,` still switches to settings from an open help sheet.
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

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
        // A real modal (UI-04): focus trap, Esc / `,` / backdrop close, and game hotkeys can't act behind it.
        <Modal
          labelledBy="set-title"
          onClose={close}
          closeKeys={SETTINGS_KEYS}
          className="set-dialog"
          backdropClassName="set-backdrop"
        >
          <div className="set-head">
            <h2 id="set-title">Settings</h2>
            <button
              className="set-close"
              aria-label="Close settings"
              onClick={close}
              data-autofocus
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
            hint={motionHint(s.reducedMotion, s.reduced)}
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
        </Modal>
      )}
    </>
  );
}
