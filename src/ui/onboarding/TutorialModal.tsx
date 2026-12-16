import { useCallback } from 'react';
import { useIsTouch } from '../../player/useIsTouch';
import { Modal } from '../help/Modal';
import { useHelpStore } from '../help/helpStore';
import { markOnboarded, nextStep, prevStep, tutorialScreens } from './onboardingRules';

/** The 3-screen first-visit tutorial (also reachable from the help sheet). */
export function TutorialModal() {
  const touch = useIsTouch();
  const step = useHelpStore((s) => s.step);
  const setStep = useHelpStore((s) => s.setStep);
  const close = useHelpStore((s) => s.close);
  const screens = tutorialScreens(touch);
  const screen = screens[Math.min(step, screens.length - 1)]!;

  const finish = useCallback(() => {
    markOnboarded();
    close();
  }, [close]);
  const next = useCallback(() => {
    const n = nextStep(step);
    if (n === null) finish();
    else setStep(n);
  }, [step, setStep, finish]);
  const back = useCallback(() => setStep(prevStep(step)), [step, setStep]);

  const onKey = useCallback(
    (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') next();
      else if (e.key === 'ArrowLeft') back();
    },
    [next, back],
  );

  const last = step >= screens.length - 1;
  return (
    <Modal label="Quick tour" onClose={finish} onKey={onKey}>
      <div className="hlp-tour-icon" aria-hidden="true">
        {screen.icon}
      </div>
      <div className="hlp-step">
        Step {step + 1} of {screens.length}
      </div>
      <h2 className="hlp-title">{screen.title}</h2>
      <div aria-live="polite">
        {screen.lines.map((l) => (
          <p key={l} className="hlp-text">
            {l}
          </p>
        ))}
      </div>
      <div className="hlp-dots" aria-hidden="true">
        {screens.map((s, i) => (
          <span key={s.title} className={`hlp-dot${i === step ? ' on' : ''}`} />
        ))}
      </div>
      <div className="hlp-row">
        <button type="button" className="hlp-btn ghost" onClick={finish}>
          Skip
        </button>
        <span className="hlp-spacer" />
        {step > 0 && (
          <button type="button" className="hlp-btn ghost" onClick={back}>
            Back
          </button>
        )}
        <button type="button" className="hlp-btn" onClick={next} data-autofocus>
          {last ? "Let's go" : 'Next'}
        </button>
      </div>
    </Modal>
  );
}
