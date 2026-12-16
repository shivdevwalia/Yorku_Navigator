import { useEffect } from 'react';
import { useWorldStore } from '../world/worldStore';
import { soundDisabled, useSoundStore } from './soundStore';
import './sound.css';

const DISABLED = soundDisabled();

/** Escape hatch for fields where the key press should not toggle sound. */
function isTyping(t: EventTarget | null): boolean {
  return (
    t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))
  );
}

/**
 * Starts audio on the first user gesture (browser autoplay rules), loading the engine as a separate
 * chunk, and renders the mute / volume control. `N` toggles mute. `?sound=0` renders nothing.
 */
export function SoundSystem() {
  const data = useWorldStore((s) => s.data);
  const muted = useSoundStore((s) => s.muted);
  const volume = useSoundStore((s) => s.volume);
  const started = useSoundStore((s) => s.started);

  useEffect(() => {
    if (DISABLED) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'KeyN' || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      if (isTyping(e.target)) return;
      useSoundStore.getState().toggleMute();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (DISABLED || !data) return;
    const Ctor: typeof AudioContext | undefined =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    let engine: { dispose: () => void } | null = null;
    let cancelled = false;
    let done = false;

    const events = ['pointerdown', 'keydown', 'touchend'] as const;
    const stopListening = () => events.forEach((n) => window.removeEventListener(n, onGesture));
    function onGesture() {
      if (done) return;
      done = true;
      stopListening();
      let ctx: AudioContext;
      try {
        ctx = new Ctor!(); // created inside the gesture so the browser lets it play
        void ctx.resume().catch(() => undefined);
      } catch {
        return;
      }
      void import('./engine')
        .then(({ SoundEngine }) => {
          if (cancelled) {
            void ctx.close().catch(() => undefined);
            return;
          }
          engine = new SoundEngine(ctx, data!);
          useSoundStore.getState().setStarted();
        })
        .catch(() => void ctx.close().catch(() => undefined));
    }
    events.forEach((n) => window.addEventListener(n, onGesture, { passive: true }));
    return () => {
      cancelled = true;
      stopListening();
      engine?.dispose();
    };
  }, [data]);

  if (DISABLED) return null;
  const label = muted ? 'Sound off (N)' : 'Sound on (N)';
  return (
    <div className="sound-ctl" data-started={started}>
      <button
        type="button"
        className="sound-btn"
        aria-label={label}
        aria-pressed={!muted}
        title={label}
        onClick={() => useSoundStore.getState().toggleMute()}
      >
        {muted ? '🔇' : volume < 0.4 ? '🔈' : '🔊'}
      </button>
      <input
        className="sound-vol"
        type="range"
        min={0}
        max={1}
        step={0.05}
        value={muted ? 0 : volume}
        aria-label="Volume"
        onChange={(e) => useSoundStore.getState().setVolume(Number(e.target.value))}
      />
    </div>
  );
}
