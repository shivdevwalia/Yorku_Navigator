import { STYLE_IDS, STYLE_PRESETS } from './stylePreset';
import { useStyleStore } from './styleStore';
import './stylePicker.css';

/** Temporary corner picker for the art direction test (`?style=a|b|c`, remembered in localStorage). */
export function StylePicker() {
  const styleId = useStyleStore((s) => s.styleId);
  const setStyle = useStyleStore((s) => s.setStyle);
  return (
    <div className="style-picker" role="group" aria-label="Art style (temporary)">
      <div className="style-picker-title">Style test</div>
      {STYLE_IDS.map((id) => (
        <button
          key={id}
          type="button"
          className={id === styleId ? 'active' : undefined}
          aria-pressed={id === styleId}
          title={STYLE_PRESETS[id].tagline}
          onClick={() => setStyle(id)}
        >
          <b>{id.toUpperCase()}</b> {STYLE_PRESETS[id].name}
        </button>
      ))}
    </div>
  );
}
