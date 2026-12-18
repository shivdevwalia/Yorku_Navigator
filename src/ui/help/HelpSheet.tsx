import { useIsTouch } from '../../player/useIsTouch';
import { INTRO_SEEN_KEY } from '../../intro/introRules';
import { Modal } from './Modal';
import { KEYBOARD_CONTROLS, TOUCH_CONTROLS } from './controls';
import type { ControlGroup } from './controls';
import { useHelpStore } from './helpStore';

function Groups({ groups }: { groups: ControlGroup[] }) {
  return (
    <>
      {groups.map((g) => (
        <section key={g.title} className="hlp-group">
          <h3>{g.title}</h3>
          <dl>
            {g.rows.map(([k, v]) => (
              <div key={k} className="hlp-ctl">
                <dt>
                  <kbd>{k}</kbd>
                </dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </>
  );
}

/** Reload with the intro forced (clears the seen flag, so it also plays on later plain visits). */
function replayIntro() {
  try {
    window.localStorage.removeItem(INTRO_SEEN_KEY);
  } catch {
    // storage blocked: ?intro=1 below still forces it
  }
  const url = new URL(window.location.href);
  url.searchParams.set('intro', '1');
  url.searchParams.set('tutorial', '0');
  for (const k of ['to', 'from', 'class']) url.searchParams.delete(k);
  window.location.assign(url.toString());
}

/** The keys that open help also close it (UI-03). */
const HELP_KEYS = ['?', 'h', 'H'] as const;

export function HelpSheet() {
  const touch = useIsTouch();
  const open = useHelpStore((s) => s.open);
  const close = useHelpStore((s) => s.close);
  return (
    <Modal label="Help and controls" onClose={close} closeKeys={HELP_KEYS}>
      <div className="hlp-head">
        <h2 className="hlp-title">Help &amp; controls</h2>
        <button type="button" className="hlp-x" onClick={close} aria-label="Close" data-autofocus>
          ✕
        </button>
      </div>
      <div className="hlp-scroll">
        <Groups groups={touch ? TOUCH_CONTROLS : KEYBOARD_CONTROLS} />
        <details className="hlp-other">
          <summary>{touch ? 'Keyboard controls' : 'Touch controls'}</summary>
          <Groups groups={touch ? KEYBOARD_CONTROLS : TOUCH_CONTROLS} />
        </details>
      </div>
      <div className="hlp-row wrap">
        <button type="button" className="hlp-btn" onClick={() => open('tutorial')}>
          Replay tutorial
        </button>
        <button type="button" className="hlp-btn" onClick={replayIntro}>
          Replay intro
        </button>
        <button type="button" className="hlp-btn ghost" onClick={() => open('about')}>
          About
        </button>
      </div>
    </Modal>
  );
}
