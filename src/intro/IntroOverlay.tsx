import { useEffect, useRef } from 'react';
import { introClock, useIntroStore } from './introState';
import { titleOpacity } from './introTimeline';
import './intro.css';

/** Title card + Skip button over the flyover. The card fades with the flight clock. */
export function IntroOverlay() {
  const phase = useIntroStore((s) => s.phase);
  const card = useRef<HTMLDivElement>(null);
  const live = phase === 'waiting' || phase === 'playing' || phase === 'skipping';

  useEffect(() => {
    if (!live) return;
    let raf = 0;
    const tick = () => {
      const { phase: p } = useIntroStore.getState();
      const el = card.current;
      if (el) {
        const o = p === 'playing' ? titleOpacity(introClock.elapsed) : 0;
        el.style.opacity = String(o);
        el.style.transform = `translateY(${(1 - o) * 10}px)`;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [live]);

  if (!live) return null;
  return (
    <div className={`intro${phase === 'skipping' ? ' skipping' : ''}`}>
      <div className="intro-bars top" />
      <div className="intro-bars bottom" />
      <div className="intro-card" ref={card} aria-hidden="true">
        <div className="intro-title">YorkU Navigator</div>
        <div className="intro-sub">Keele Campus</div>
      </div>
      <button
        type="button"
        className="intro-skip"
        onClick={() => useIntroStore.getState().skip()}
      >
        Skip ›
      </button>
    </div>
  );
}
