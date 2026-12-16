/**
 * Procedural Web Audio engine: surface-dependent footsteps, a landing thud and an ambient campus
 * soundscape. No audio files. Alive nodes: master gain, 3 looping noise layers (wind, traffic,
 * crowd), 2 cricket oscillators, plus short-lived one-shot nodes for steps and bird chirps.
 * Driven by `requestAnimationFrame`; nothing is allocated per frame.
 */
import { solarPosition } from '../core/sun';
import { useModeStore } from '../modes/modeStore';
import { usePlayerStore } from '../player/playerStore';
import type { WorldData } from '../world/worldData';
import { gameNow } from './clock';
import { advanceStepClock, landingStrength, stepLoudness } from './footsteps';
import type { StepClock } from './footsteps';
import { computeMix, daylightFromAltitude } from './mix';
import type { Mix } from './mix';
import { insectSeason } from './mix';
import type { Season } from '../world/season/season';
import { seasonState } from '../world/season/seasonState';
import { masterGain, useSoundStore } from './soundStore';
import { SurfaceMap } from './surfaceMap';
import { STEP_BURSTS, applyWinter } from './surfaces';
import type { Surface } from './surfaces';

const MIX_INTERVAL = 0.2; // s between ambient mix updates
const CLOCK_INTERVAL = 2; // s between sun / season / calendar refreshes
const MAX_ROAD_DIST = 120;
const CROWD_SPOT_RE = /vari hall|central square|york lanes/i;

// Ceiling gain of each ambient layer at weight 1 (before the master).
const LAYER_GAIN = { wind: 0.16, traffic: 0.2, crowd: 0.14, birds: 0.13, crickets: 0.035 };

function makeNoise(ctx: AudioContext, seconds: number, brown: boolean): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let last = 0;
  let max = 0;
  for (let i = 0; i < len; i++) {
    const w = Math.random() * 2 - 1;
    if (brown) {
      last = (last + 0.02 * w) / 1.02;
      d[i] = last;
      max = Math.max(max, Math.abs(last));
    } else {
      d[i] = w;
    }
  }
  if (brown && max > 0) for (let i = 0; i < len; i++) d[i] = d[i]! / max;
  return buf;
}

function findCrowdSpots(data: WorldData): { x: number; z: number }[] {
  const spots: { x: number; z: number }[] = [];
  for (const b of data.buildings) {
    if (b.named && CROWD_SPOT_RE.test(b.name)) spots.push({ x: b.centroid.x, z: b.centroid.z });
  }
  return spots;
}

export class SoundEngine {
  private readonly ctx: AudioContext;
  private readonly surfaces: SurfaceMap;
  private readonly crowdSpots: { x: number; z: number }[];
  private readonly master: GainNode;
  private readonly stepBus: GainNode;
  private readonly ambientBus: GainNode;
  private readonly white: AudioBuffer;
  private readonly wind: GainNode;
  private readonly windFilter: BiquadFilterNode;
  private readonly traffic: GainNode;
  private readonly crowd: GainNode;
  private readonly crickets: GainNode;
  private readonly stepClock: StepClock = { phase: 0.65 };
  private readonly mix: Mix = { wind: 0, traffic: 0, birds: 0, crowd: 0, crickets: 0 };
  private sources: AudioScheduledSourceNode[] = [];
  private raf = 0;
  private lastT = 0;
  private mixTimer = 0;
  private clockTimer = CLOCK_INTERVAL;
  private wasGrounded = true;
  private airStart = 0;
  private flip = 1;
  private t = 0;
  private nextBird = 2;
  private daylight = 1;
  private winter = false;
  private seasonName: Season = 'summer';
  private insects = 0;
  private hour = 12;
  private weekday = true;
  private surface: Surface = 'paved';
  private unsub: () => void;
  private suspendTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(ctx: AudioContext, data: WorldData) {
    this.ctx = ctx;
    this.surfaces = new SurfaceMap({ paths: data.paths, landuse: data.landuse });
    this.crowdSpots = findCrowdSpots(data);
    this.white = makeNoise(ctx, 1.5, false);
    const brown = makeNoise(ctx, 6, true);

    this.master = ctx.createGain();
    this.master.gain.value = 0;
    this.master.connect(ctx.destination);
    this.stepBus = ctx.createGain();
    this.stepBus.connect(this.master);
    this.ambientBus = ctx.createGain();
    this.ambientBus.connect(this.master);

    const loop = (buffer: AudioBuffer, offset: number): AudioBufferSourceNode => {
      const s = ctx.createBufferSource();
      s.buffer = buffer;
      s.loop = true;
      s.start(0, offset);
      this.sources.push(s);
      return s;
    };

    // Wind: brown noise through a slowly moving low-pass.
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'lowpass';
    this.windFilter.frequency.value = 500;
    this.wind = ctx.createGain();
    this.wind.gain.value = 0;
    loop(brown, 0).connect(this.windFilter);
    this.windFilter.connect(this.wind);
    this.wind.connect(this.ambientBus);

    // Distant traffic: a low rumble.
    const trafficFilter = ctx.createBiquadFilter();
    trafficFilter.type = 'lowpass';
    trafficFilter.frequency.value = 220;
    this.traffic = ctx.createGain();
    this.traffic.gain.value = 0;
    loop(brown, 2.3).connect(trafficFilter);
    trafficFilter.connect(this.traffic);
    this.traffic.connect(this.ambientBus);

    // Crowd murmur: band-passed noise in the speech range.
    const crowdFilter = ctx.createBiquadFilter();
    crowdFilter.type = 'bandpass';
    crowdFilter.frequency.value = 600;
    crowdFilter.Q.value = 0.6;
    this.crowd = ctx.createGain();
    this.crowd.gain.value = 0;
    loop(this.white, 0.4).connect(crowdFilter);
    crowdFilter.connect(this.crowd);
    this.crowd.connect(this.ambientBus);

    // Crickets: a high carrier chopped by a ~28 Hz pulse.
    const carrier = ctx.createOscillator();
    carrier.type = 'sine';
    carrier.frequency.value = 4300;
    const chirpGain = ctx.createGain();
    chirpGain.gain.value = 0;
    const pulse = ctx.createOscillator();
    pulse.type = 'sine';
    pulse.frequency.value = 27;
    const pulseDepth = ctx.createGain();
    pulseDepth.gain.value = 0.5;
    pulse.connect(pulseDepth);
    pulseDepth.connect(chirpGain.gain);
    this.crickets = ctx.createGain();
    this.crickets.gain.value = 0;
    carrier.connect(chirpGain);
    chirpGain.connect(this.crickets);
    this.crickets.connect(this.ambientBus);
    carrier.start();
    pulse.start();
    this.sources.push(carrier, pulse);

    this.refreshClock();
    this.applyMaster();
    this.unsub = useSoundStore.subscribe(() => this.applyMaster());
    document.addEventListener('visibilitychange', this.onVisibility);
    this.lastT = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  // -------------------------------------------------------------------------------------------
  // Master / lifecycle
  // -------------------------------------------------------------------------------------------

  private applyMaster(): void {
    const { muted, volume } = useSoundStore.getState();
    const target = masterGain(volume, muted);
    const now = this.ctx.currentTime;
    if (this.suspendTimer) {
      clearTimeout(this.suspendTimer);
      this.suspendTimer = null;
    }
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setTargetAtTime(target, now, 0.08);
    if (muted || document.hidden) {
      // Fade out, then stop the audio thread entirely.
      this.suspendTimer = setTimeout(() => void this.ctx.suspend().catch(() => undefined), 500);
    } else {
      void this.ctx.resume().catch(() => undefined);
    }
  }

  private readonly onVisibility = (): void => this.applyMaster();

  dispose(): void {
    cancelAnimationFrame(this.raf);
    this.unsub();
    document.removeEventListener('visibilitychange', this.onVisibility);
    if (this.suspendTimer) clearTimeout(this.suspendTimer);
    for (const s of this.sources) {
      try {
        s.stop();
      } catch {
        // already stopped
      }
    }
    this.sources = [];
    void this.ctx.close().catch(() => undefined);
  }

  // -------------------------------------------------------------------------------------------
  // Frame loop
  // -------------------------------------------------------------------------------------------

  private readonly frame = (nowMs: number): void => {
    this.raf = requestAnimationFrame(this.frame);
    const dt = Math.min(0.1, (nowMs - this.lastT) / 1000);
    this.lastT = nowMs;
    if (dt <= 0 || this.ctx.state !== 'running') return;
    this.t += dt;

    const p = usePlayerStore.getState();
    const { x, z } = p.position;

    // Footsteps and landing.
    if (this.wasGrounded && !p.grounded) {
      this.airStart = this.t;
    } else if (!this.wasGrounded && p.grounded) {
      const air = this.t - this.airStart;
      if (air > 0.12) {
        this.surface = applyWinter(this.surfaces.surfaceAt(x, z), this.winter);
        this.playStep(this.surface, 1, landingStrength(air) * 1.5);
      }
    }
    this.wasGrounded = p.grounded;
    // No footsteps while biking or flying (the character is riding / waiting).
    const onFoot = useModeStore.getState().mode === 'walk';
    if (advanceStepClock(this.stepClock, dt, onFoot ? p.speed : 0, p.grounded)) {
      this.surface = applyWinter(this.surfaces.surfaceAt(x, z), this.winter);
      this.playStep(this.surface, stepLoudness(p.speed), 1);
    }

    // Calendar / sun.
    this.clockTimer += dt;
    if (this.clockTimer >= CLOCK_INTERVAL) {
      this.clockTimer = 0;
      this.refreshClock();
    }

    // Ambient mix.
    this.mixTimer += dt;
    if (this.mixTimer >= MIX_INTERVAL) {
      this.mixTimer = 0;
      this.updateAmbient(x, z);
    }

    // Birds.
    if (this.mix.birds > 0.04 && this.t >= this.nextBird) {
      this.playBird();
      this.nextBird = this.t + (1.2 + Math.random() * 4.5) / this.mix.birds;
    }
  };

  private refreshClock(): void {
    const now = gameNow();
    this.daylight = daylightFromAltitude(solarPosition(now).altitude);
    const season = seasonState.season;
    this.winter = season === 'winter';
    this.insects = insectSeason(season, now.getMonth());
    this.hour = now.getHours() + now.getMinutes() / 60;
    const day = now.getDay();
    this.weekday = day !== 0 && day !== 6;
    this.seasonName = season;
  }

  private updateAmbient(x: number, z: number): void {
    let crowdDist = Infinity;
    for (const s of this.crowdSpots) crowdDist = Math.min(crowdDist, Math.hypot(x - s.x, z - s.z));
    const m = computeMix({
      daylight: this.daylight,
      season: this.seasonName,
      insects: this.insects,
      hour: this.hour,
      weekday: this.weekday,
      roadDist: this.surfaces.nearestRoadDistance(x, z, MAX_ROAD_DIST),
      crowdDist,
    });
    Object.assign(this.mix, m);
    const now = this.ctx.currentTime;
    // Gusts: slow overlapping sines move the wind's level and brightness.
    const gust = 0.65 + 0.35 * Math.sin(this.t * 0.37) * Math.sin(this.t * 0.13 + 1.3);
    this.wind.gain.setTargetAtTime(m.wind * LAYER_GAIN.wind * gust, now, 0.6);
    this.windFilter.frequency.setTargetAtTime(300 + 500 * gust, now, 0.6);
    this.traffic.gain.setTargetAtTime(m.traffic * LAYER_GAIN.traffic, now, 0.8);
    const murmur = 0.75 + 0.25 * Math.sin(this.t * 1.7) * Math.sin(this.t * 0.9);
    this.crowd.gain.setTargetAtTime(m.crowd * LAYER_GAIN.crowd * murmur, now, 0.6);
    this.crickets.gain.setTargetAtTime(m.crickets * LAYER_GAIN.crickets, now, 1.5);
  }

  // -------------------------------------------------------------------------------------------
  // One-shots
  // -------------------------------------------------------------------------------------------

  private playStep(surface: Surface, loudness: number, boost: number): void {
    const ctx = this.ctx;
    const t0 = ctx.currentTime + 0.005;
    this.flip = -this.flip; // alternate feet: a slight pitch / level difference
    const pitch = (this.flip > 0 ? 1.06 : 0.94) * (0.92 + Math.random() * 0.16);
    const level = loudness * boost * (0.85 + Math.random() * 0.3);
    for (const b of STEP_BURSTS[surface]) {
      const src = ctx.createBufferSource();
      src.buffer = this.white;
      const filter = ctx.createBiquadFilter();
      filter.type = b.filter;
      filter.frequency.value = b.freq * pitch * (boost > 1.2 ? 0.8 : 1);
      filter.Q.value = b.q;
      const g = ctx.createGain();
      const start = t0 + b.delay;
      const peak = b.gain * level;
      g.gain.setValueAtTime(0.0001, start);
      g.gain.linearRampToValueAtTime(peak, start + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, start + b.dur * (boost > 1.2 ? 1.5 : 1));
      src.connect(filter);
      filter.connect(g);
      g.connect(this.stepBus);
      src.start(start, Math.random() * 1.2);
      src.stop(start + b.dur * 1.6 + 0.02);
    }
  }

  private playBird(): void {
    const ctx = this.ctx;
    const t0 = ctx.currentTime + 0.01;
    const notes = 1 + Math.floor(Math.random() * 4);
    const base = 2400 + Math.random() * 2200;
    const pan = ctx.createStereoPanner();
    pan.pan.value = Math.random() * 1.6 - 0.8;
    const g = ctx.createGain();
    g.gain.value = 0;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.connect(g);
    g.connect(pan);
    pan.connect(this.ambientBus);
    const level = LAYER_GAIN.birds * this.mix.birds * (0.4 + Math.random() * 0.6);
    let t = t0;
    for (let i = 0; i < notes; i++) {
      const f = base * (1 + (Math.random() - 0.5) * 0.25);
      osc.frequency.setValueAtTime(f, t);
      osc.frequency.exponentialRampToValueAtTime(f * (Math.random() < 0.5 ? 1.35 : 0.75), t + 0.07);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(level, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
      t += 0.1 + Math.random() * 0.08;
    }
    osc.start(t0);
    osc.stop(t + 0.05);
  }
}
