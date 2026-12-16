import { soundDisabled, useSoundStore } from '../audio/soundStore';

let ctx: AudioContext | null = null;

/** A short two-note chime for achievements and pickups. Silent when muted, disabled or unsupported. */
export function playChime(high = false): void {
  try {
    if (soundDisabled()) return;
    const sound = useSoundStore.getState();
    if (sound.muted || sound.volume <= 0) return;
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    ctx ??= new Ctor();
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
    const t0 = ctx.currentTime;
    const notes = high ? [784, 1175] : [659, 988];
    notes.forEach((f, i) => {
      const o = ctx!.createOscillator();
      const g = ctx!.createGain();
      o.type = 'sine';
      o.frequency.value = f;
      const t = t0 + i * 0.09;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.12 * sound.volume, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
      o.connect(g).connect(ctx!.destination);
      o.start(t);
      o.stop(t + 0.4);
    });
  } catch {
    // Audio is optional.
  }
}
