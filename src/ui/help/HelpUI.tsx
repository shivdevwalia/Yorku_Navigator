import { useEffect, useRef } from 'react';
import { useIntroStore } from '../../intro/introState';
import { useWorldStore } from '../../world/worldStore';
import { AboutPanel } from '../about/AboutPanel';
import { TutorialModal } from '../onboarding/TutorialModal';
import { decideTutorialForPage, markOnboarded } from '../onboarding/onboardingRules';
import { HelpSheet } from './HelpSheet';
import { useHelpStore } from './helpStore';
import './help.css';

function isTyping(e: KeyboardEvent): boolean {
  const t = e.target;
  return (
    t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))
  );
}

/**
 * Help button (`?` / `H`), first-visit tutorial, help sheet, About screen, and the permanent
 * attribution line (replaces the old static one in App).
 */
export function HelpUI() {
  const panel = useHelpStore((s) => s.panel);
  const introPhase = useIntroStore((s) => s.phase);
  const worldReady = useWorldStore((s) => s.status === 'ready');
  const introActive =
    introPhase === 'waiting' || introPhase === 'playing' || introPhase === 'skipping';
  const decided = useRef(false);

  // First visit: show the tutorial once the loading screen and the intro are out of the way.
  useEffect(() => {
    if (decided.current || !worldReady || introActive) return;
    decided.current = true;
    if (!decideTutorialForPage().show) return;
    const t = window.setTimeout(() => {
      if (useHelpStore.getState().panel === 'none') {
        useHelpStore.getState().open('tutorial');
        markOnboarded();
      }
    }, 900);
    return () => window.clearTimeout(t);
  }, [worldReady, introActive]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || isTyping(e)) return;
      if (e.key !== '?' && e.key !== 'h' && e.key !== 'H') return;
      const s = useHelpStore.getState();
      if (useIntroStore.getState().phase !== 'off' && useIntroStore.getState().phase !== 'done')
        return;
      if (s.panel === 'help') s.close();
      else if (s.panel === 'none') s.open('help');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <>
      {!introActive && (
        <button
          type="button"
          className="hlp-fab"
          onClick={() => useHelpStore.getState().open('help')}
          aria-label="Help and controls"
          title="Help and controls (?)"
        >
          ?
        </button>
      )}
      {!introActive && (
        <div className="attribution hlp-attr">
          <a
            href="https://www.openstreetmap.org/copyright"
            target="_blank"
            rel="noopener noreferrer"
          >
            © OpenStreetMap contributors
          </a>{' '}
          · Contains information licensed under the Open Government Licence – Toronto ·{' '}
          <button type="button" onClick={() => useHelpStore.getState().open('about')}>
            About
          </button>
        </div>
      )}
      {panel === 'tutorial' && <TutorialModal />}
      {panel === 'help' && <HelpSheet />}
      {panel === 'about' && <AboutPanel />}
    </>
  );
}
