import {createSeededRandom} from './utils';

interface MotorChannel {
  oscMain: OscillatorNode;
  oscHarm: OscillatorNode;
  filter: BiquadFilterNode;
  gain: GainNode;
  panner: StereoPannerNode;
  pan: number;
  baseDetune: number;
}

/**
 * Multi-Channel 4-Motor Spatial Procedural Web Audio Engine for realistic FPV drone acoustics.
 * Zero external audio files required:
 * - 4 independent brushless motor oscillators (Motor 1 FL .. Motor 4 RR) with StereoPannerNode
 *   whose individual RPM frequencies react dynamically to pitch, roll, yaw inputs & motor damage
 * - Speed-reactive rushing wind noise + rain patter loop
 * - Distant convoy vehicle engine rumble (clearly audible when landed in silent Ambush Mode!)
 * - Continuous radio static hiss proportional to signal degradation & EW jamming
 * - Explosion sub-bass drop with forest valley echo DelayNode feedback loop
 * - Metallic wire clang on anti-drone net entanglement & supersonic tracer bullet cracks
 */
class FpvSoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private motorsBus: GainNode | null = null;
  private motors: MotorChannel[] = [];
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windSource: AudioBufferSourceNode | null = null;
  private rainGain: GainNode | null = null;
  private rainFilter: BiquadFilterNode | null = null;
  private rainSource: AudioBufferSourceNode | null = null;
  private staticGain: GainNode | null = null;
  private staticFilter: BiquadFilterNode | null = null;
  private staticSource: AudioBufferSourceNode | null = null;
  private rumbleGain: GainNode | null = null;
  private rumbleFilter: BiquadFilterNode | null = null;
  private rumbleSource: AudioBufferSourceNode | null = null;
  private echoInput: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private started = false;
  private lastMotorUpdate = 0;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (this.ctx && this.ctx.state !== 'closed') return this.ctx;
    const Ctor =
      window.AudioContext ||
      (window as unknown as {webkitAudioContext?: typeof AudioContext})
        .webkitAudioContext;
    if (!Ctor) return null;
    try {
      this.ctx = new Ctor();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.setValueAtTime(
        this.muted ? 0 : 0.72,
        this.ctx.currentTime,
      );
      this.masterGain.connect(this.ctx.destination);

      // Pre-generate 3.0s reusable pink/white noise buffer for wind, rain, rumble & static
      const sr = this.ctx.sampleRate;
      const len = Math.floor(sr * 3.0);
      this.noiseBuffer = this.ctx.createBuffer(1, len, sr);
      const data = this.noiseBuffer.getChannelData(0);
      let b0 = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.86 * b0 + 0.14 * white;
        data[i] = b0 * 0.65 + white * 0.35;
      }

      this.buildLoops();
      return this.ctx;
    } catch {
      return null;
    }
  }

  private buildLoops(): void {
    const ctx = this.ctx;
    const master = this.masterGain;
    if (!ctx || !master || this.started) return;
    this.started = true;

    const now = ctx.currentTime;

    // --- 0. Forest Valley Echo Delay Bus for Explosions ---
    this.echoInput = ctx.createGain();
    this.echoInput.gain.setValueAtTime(0.42, now);
    const delayL = ctx.createDelay(1.2);
    delayL.delayTime.setValueAtTime(0.38, now);
    const echoFilter = ctx.createBiquadFilter();
    echoFilter.type = 'lowpass';
    echoFilter.frequency.setValueAtTime(520, now);
    const feedback = ctx.createGain();
    feedback.gain.setValueAtTime(0.46, now);
    const echoOut = ctx.createGain();
    echoOut.gain.setValueAtTime(0.55, now);

    this.echoInput.connect(delayL);
    delayL.connect(echoFilter);
    echoFilter.connect(feedback);
    feedback.connect(delayL);
    echoFilter.connect(echoOut);
    echoOut.connect(master);

    // --- 1. Four Independent Brushless Motors (M1 FL, M2 FR, M3 RL, M4 RR) ---
    this.motorsBus = ctx.createGain();
    this.motorsBus.gain.setValueAtTime(0.0001, now);
    this.motorsBus.connect(master);

    const motorSpecs: Array<{pan: number; detune: number}> = [
      {pan: -0.72, detune: -4.5}, // M1: Front-Left
      {pan: 0.72, detune: 3.8},   // M2: Front-Right
      {pan: -0.58, detune: 2.2},  // M3: Rear-Left
      {pan: 0.58, detune: -3.1},  // M4: Rear-Right
    ];

    this.motors = motorSpecs.map((spec) => {
      const oscMain = ctx.createOscillator();
      oscMain.type = 'sawtooth';
      oscMain.frequency.setValueAtTime(175 + spec.detune, now);

      const oscHarm = ctx.createOscillator();
      oscHarm.type = 'triangle';
      oscHarm.frequency.setValueAtTime((175 + spec.detune) * 2.02, now);

      const gMain = ctx.createGain();
      gMain.gain.setValueAtTime(0.32, now);
      const gHarm = ctx.createGain();
      gHarm.gain.setValueAtTime(0.24, now);

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(520, now);
      filter.Q.setValueAtTime(1.7, now);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.25, now);

      const panner =
        typeof ctx.createStereoPanner === 'function'
          ? ctx.createStereoPanner()
          : (ctx.createGain() as unknown as StereoPannerNode);
      if ('pan' in panner && panner.pan) {
        panner.pan.setValueAtTime(spec.pan, now);
      }

      oscMain.connect(gMain).connect(filter);
      oscHarm.connect(gHarm).connect(filter);
      filter.connect(gain).connect(panner).connect(this.motorsBus!);

      oscMain.start();
      oscHarm.start();

      return {
        oscMain,
        oscHarm,
        filter,
        gain,
        panner,
        pan: spec.pan,
        baseDetune: spec.detune,
      };
    });

    if (this.noiseBuffer) {
      // --- 2. Speed-Reactive Wind Rush Noise ---
      this.windSource = ctx.createBufferSource();
      this.windSource.buffer = this.noiseBuffer;
      this.windSource.loop = true;

      this.windFilter = ctx.createBiquadFilter();
      this.windFilter.type = 'bandpass';
      this.windFilter.frequency.setValueAtTime(320, now);
      this.windFilter.Q.setValueAtTime(0.65, now);

      this.windGain = ctx.createGain();
      this.windGain.gain.setValueAtTime(0.0001, now);

      this.windSource
        .connect(this.windFilter)
        .connect(this.windGain)
        .connect(master);
      this.windSource.start();

      // --- 3. Rain Patter Loop ---
      this.rainSource = ctx.createBufferSource();
      this.rainSource.buffer = this.noiseBuffer;
      this.rainSource.loop = true;

      this.rainFilter = ctx.createBiquadFilter();
      this.rainFilter.type = 'highpass';
      this.rainFilter.frequency.setValueAtTime(1450, now);

      this.rainGain = ctx.createGain();
      this.rainGain.gain.setValueAtTime(0.0001, now);

      this.rainSource
        .connect(this.rainFilter)
        .connect(this.rainGain)
        .connect(master);
      this.rainSource.start();

      // --- 4. Continuous Radio Static Hiss (proportional to signal loss / EW jamming) ---
      this.staticSource = ctx.createBufferSource();
      this.staticSource.buffer = this.noiseBuffer;
      this.staticSource.loop = true;

      this.staticFilter = ctx.createBiquadFilter();
      this.staticFilter.type = 'bandpass';
      this.staticFilter.frequency.setValueAtTime(2200, now);
      this.staticFilter.Q.setValueAtTime(0.7, now);

      this.staticGain = ctx.createGain();
      this.staticGain.gain.setValueAtTime(0.0001, now);

      this.staticSource
        .connect(this.staticFilter)
        .connect(this.staticGain)
        .connect(master);
      this.staticSource.start();

      // --- 5. Distant Vehicle Engine Rumble Loop (vivid during silent Ambush Mode!) ---
      this.rumbleSource = ctx.createBufferSource();
      this.rumbleSource.buffer = this.noiseBuffer;
      this.rumbleSource.loop = true;

      this.rumbleFilter = ctx.createBiquadFilter();
      this.rumbleFilter.type = 'lowpass';
      this.rumbleFilter.frequency.setValueAtTime(92, now);
      this.rumbleFilter.Q.setValueAtTime(2.6, now);

      this.rumbleGain = ctx.createGain();
      this.rumbleGain.gain.setValueAtTime(0.0001, now);

      this.rumbleSource
        .connect(this.rumbleFilter)
        .connect(this.rumbleGain)
        .connect(master);
      this.rumbleSource.start();
    }
  }

  public unlock(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state !== 'running' && ctx.state !== 'closed' && !this.muted) {
      void ctx.resume().catch(() => {});
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx && this.ctx.state !== 'closed') {
      const now = this.ctx.currentTime;
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.72, now, 0.04);
    }
  }

  public getMuted(): boolean {
    return this.muted;
  }

  /**
   * Update live 4-motor spatial acoustics, wind rush, distant convoy engine rumble & radio static hiss.
   */
  public update(params: {
    active: boolean;
    motorsRunning: boolean;
    landedAmbush: boolean;
    throttle: number; // 0..1
    speedKmh: number;
    boosting: boolean;
    windWave: number; // -1..1
    isRaining?: boolean;
    pitchInput?: number; // -1..1
    rollInput?: number; // -1..1
    yawInput?: number; // -1..1
    damagedMotors?: [boolean, boolean, boolean, boolean];
    signal?: number; // 0..100
    ewStrength?: number; // 0..1
    nearestVehicleDist?: number; // meters
    slowMoFactor?: number; // 1.0 normal, 0.25 pre-impact slow-motion
  }): void {
    if (!this.ctx || !this.motorsBus || !this.windGain || this.muted) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if (now - this.lastMotorUpdate < 0.028) return;
    this.lastMotorUpdate = now;

    const speedNorm = Math.max(0, Math.min(1, params.speedKmh / 160));
    const thr = Math.max(0, Math.min(1, params.throttle));
    const rainBoost = params.isRaining ? 1.55 : 1.0;
    const slowScale = params.slowMoFactor ?? 1.0;
    const pIn = params.pitchInput ?? 0;
    const rIn = params.rollInput ?? 0;
    const yIn = params.yawInput ?? 0;
    const dmg = params.damagedMotors ?? [false, false, false, false];
    const sig = params.signal ?? 100;
    const ew = params.ewStrength ?? 0;
    const vehDist = params.nearestVehicleDist ?? 999;

    // Radio static hiss scales smoothly with signal loss & active EW jamming
    const staticAmt = params.active
      ? Math.min(
          0.11,
          Math.max(0, (70 - sig) / 70) * 0.065 + ew * 0.055,
        )
      : 0;
    this.staticGain?.gain.setTargetAtTime(staticAmt, now, 0.07);
    this.staticFilter?.frequency.setTargetAtTime(
      1750 + ew * 1200 + (Math.random() - 0.5) * 400,
      now,
      0.06,
    );

    // Distant convoy vehicle diesel engine rumble (vivid in quiet Ambush Mode!)
    const prox = Math.max(0, Math.min(1, 1 - vehDist / 320));
    const rumbleMod = 0.85 + Math.sin(now * 26) * 0.15;
    const targetRumble =
      params.active && prox > 0.02
        ? prox * prox * (params.landedAmbush ? 0.16 : 0.06) * rumbleMod
        : 0;
    this.rumbleGain?.gain.setTargetAtTime(targetRumble, now, 0.12);
    this.rumbleFilter?.frequency.setTargetAtTime(
      76 + prox * 58 + Math.sin(now * 14) * 8,
      now,
      0.1,
    );

    if (params.active && params.motorsRunning) {
      // Quad-X Differential Mixer (M1=FL, M2=FR, M3=RL, M4=RR)
      const mix = [
        thr + pIn * 0.14 + rIn * 0.16 - yIn * 0.12, // M1 FL
        thr + pIn * 0.14 - rIn * 0.16 + yIn * 0.12, // M2 FR
        thr - pIn * 0.14 + rIn * 0.16 + yIn * 0.12, // M3 RL
        thr - pIn * 0.14 - rIn * 0.16 - yIn * 0.12, // M4 RR
      ];
      const baseHzAll =
        (165 + thr * 240 + speedNorm * 165 + (params.boosting ? 95 : 0)) *
        (0.55 + slowScale * 0.45);

      for (let i = 0; i < 4; i++) {
        const mc = this.motors[i];
        if (!mc) continue;
        const mEff = Math.max(0.08, Math.min(1.25, mix[i]));
        const isDamaged = Boolean(dmg[i]);
        const wobble = isDamaged
          ? Math.sin(now * 34 + i * 2) * 32
          : Math.sin(now * 12 + i) * 1.4;
        const mHz = Math.max(
          75,
          (baseHzAll * (0.72 + mEff * 0.34) + mc.baseDetune + wobble) *
            (isDamaged ? 0.62 : 1.0),
        );
        mc.oscMain.frequency.setTargetAtTime(mHz, now, 0.04);
        mc.oscHarm.frequency.setTargetAtTime(
          mHz * (isDamaged ? 1.88 : 2.02),
          now,
          0.04,
        );
        mc.filter.frequency.setTargetAtTime(
          (390 + mEff * 880 + speedNorm * 720) * (isDamaged ? 0.65 : 1.0),
          now,
          0.05,
        );
        mc.gain.gain.setTargetAtTime(
          isDamaged ? 0.16 : 0.24 + mEff * 0.08,
          now,
          0.04,
        );
        if ('pan' in mc.panner && mc.panner.pan) {
          // Slightly shift stereo image dynamically with roll bank
          const shift = Math.max(-0.95, Math.min(0.95, mc.pan + rIn * 0.14));
          mc.panner.pan.setTargetAtTime(shift, now, 0.05);
        }
      }

      const busGain =
        (0.025 + thr * 0.09 + speedNorm * 0.04 + (params.boosting ? 0.025 : 0)) *
        (0.7 + slowScale * 0.3);
      this.motorsBus.gain.setTargetAtTime(busGain, now, 0.045);

      this.windFilter?.frequency.setTargetAtTime(
        310 + speedNorm * 980 + params.windWave * 85,
        now,
        0.08,
      );
      this.windGain.gain.setTargetAtTime(
        (0.028 + speedNorm * 0.088) * rainBoost,
        now,
        0.08,
      );
      this.rainGain?.gain.setTargetAtTime(params.isRaining ? 0.085 : 0.0, now, 0.2);
    } else if (params.active && params.landedAmbush) {
      // Ambush Mode (A/L/F): smoothly fade all 4 motor channels to COMPLETE silence!
      this.motorsBus.gain.setTargetAtTime(0.0, now, 0.07);
      this.windFilter?.frequency.setTargetAtTime(
        260 + params.windWave * 115,
        now,
        0.2,
      );
      this.windGain.gain.setTargetAtTime(
        (0.045 + Math.max(0, params.windWave) * 0.028) * rainBoost,
        now,
        0.2,
      );
      this.rainGain?.gain.setTargetAtTime(params.isRaining ? 0.11 : 0.0, now, 0.25);
    } else {
      this.motorsBus.gain.setTargetAtTime(0.0, now, 0.05);
      this.windGain.gain.setTargetAtTime(0.0, now, 0.08);
      this.rainGain?.gain.setTargetAtTime(0.0, now, 0.1);
    }
  }

  /** Procedural explosion: sub-bass drop + filtered white noise burst + forest valley echo delay! */
  public playExplosion(big = true): void {
    const ctx = this.ensureContext();
    const master = this.masterGain;
    if (!ctx || !master || this.muted) return;
    if (ctx.state !== 'running') {
      void ctx.resume().catch(() => {});
    }
    const now = ctx.currentTime;
    const dur = big ? 1.25 : 0.78;

    // 1. Sub-bass drop oscillator
    const subOsc = ctx.createOscillator();
    const subGain = ctx.createGain();
    subOsc.type = 'sine';
    subOsc.frequency.setValueAtTime(big ? 138 : 118, now);
    subOsc.frequency.exponentialRampToValueAtTime(22, now + (big ? 0.92 : 0.56));
    subGain.gain.setValueAtTime(big ? 0.65 : 0.44, now);
    subGain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    subOsc.connect(subGain);
    subGain.connect(master);
    if (this.echoInput) subGain.connect(this.echoInput);
    subOsc.start(now);
    subOsc.stop(now + dur + 0.05);

    // 2. Filtered white noise crack & rumble tail fed into forest valley echo
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    const rng = createSeededRandom(Math.floor(Math.random() * 99999));
    for (let i = 0; i < len; i++) {
      data[i] = rng() * 2 - 1;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(big ? 3100 : 2200, now);
    filter.frequency.exponentialRampToValueAtTime(85, now + dur * 0.94);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(big ? 0.58 : 0.4, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    src.connect(filter).connect(gain);
    gain.connect(master);
    if (this.echoInput) gain.connect(this.echoInput);
    src.start(now);
    src.stop(now + dur + 0.04);
  }

  /** Brief radio static hiss burst for "SIGNAL LOST" glitch screen. */
  public playStaticBurst(duration = 1.6): void {
    const ctx = this.ensureContext();
    const master = this.masterGain;
    if (!ctx || !master || this.muted || !this.noiseBuffer) return;
    if (ctx.state !== 'running') {
      void ctx.resume().catch(() => {});
    }
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const hp = ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.setValueAtTime(1950, now);
    hp.Q.setValueAtTime(0.55, now);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.11, now);
    g.gain.setValueAtTime(0.065, now + duration * 0.45);
    g.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    src.connect(hp).connect(g).connect(master);
    src.start(now);
    src.stop(now + duration + 0.05);
  }

  /** Metallic clang + steel wire twang when striking or tangling in anti-drone mesh nets. */
  public playNetSnap(): void {
    const ctx = this.ensureContext();
    const master = this.masterGain;
    if (!ctx || !master || this.muted) return;
    if (ctx.state !== 'running') void ctx.resume().catch(() => {});
    const now = ctx.currentTime;

    // Inharmonic metallic clang partials
    const freqs = [312, 684, 1140, 1695];
    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = idx === 0 ? 'square' : 'triangle';
      osc.frequency.setValueAtTime(f, now);
      osc.frequency.exponentialRampToValueAtTime(f * 0.72, now + 0.28 + idx * 0.05);
      g.gain.setValueAtTime(idx === 0 ? 0.14 : 0.085, now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.34 + idx * 0.06);
      osc.connect(g).connect(master);
      osc.start(now);
      osc.stop(now + 0.45 + idx * 0.06);
    });
  }

  /** Crisp branch clipping crunch + rotor stutter hit. */
  public playBranchClip(): void {
    const ctx = this.ensureContext();
    const master = this.masterGain;
    if (!ctx || !master || this.muted || !this.noiseBuffer) return;
    if (ctx.state !== 'running') void ctx.resume().catch(() => {});
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1450, now);
    bp.Q.setValueAtTime(1.4, now);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.28, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
    src.connect(bp).connect(g).connect(master);
    src.start(now);
    src.stop(now + 0.16);

    const osc = ctx.createOscillator();
    const og = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(210, now);
    osc.frequency.exponentialRampToValueAtTime(65, now + 0.12);
    og.gain.setValueAtTime(0.22, now);
    og.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);
    osc.connect(og).connect(master);
    osc.start(now);
    osc.stop(now + 0.15);
  }

  /** Sharp ballistic tracer supersonic crack + distant gunfire thump. */
  public playTracerCrack(): void {
    const ctx = this.ensureContext();
    const master = this.masterGain;
    if (!ctx || !master || this.muted || !this.noiseBuffer) return;
    if (ctx.state !== 'running') void ctx.resume().catch(() => {});
    const now = ctx.currentTime;

    // Supersonic whip crack
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(2100, now);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.26, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.065);
    src.connect(hp).connect(g).connect(master);
    src.start(now);
    src.stop(now + 0.08);

    // Distant muzzle thump
    const thump = ctx.createOscillator();
    const tg = ctx.createGain();
    thump.type = 'sawtooth';
    thump.frequency.setValueAtTime(195 + Math.random() * 45, now + 0.015);
    thump.frequency.exponentialRampToValueAtTime(48, now + 0.09);
    tg.gain.setValueAtTime(0.14, now + 0.015);
    tg.gain.exponentialRampToValueAtTime(0.0001, now + 0.095);
    thump.connect(tg).connect(master);
    thump.start(now + 0.015);
    thump.stop(now + 0.11);
  }

  /** Incoming artillery shell screaming whistle descending into impact. */
  public playArtilleryWhistle(duration = 1.25): void {
    const ctx = this.ensureContext();
    const master = this.masterGain;
    if (!ctx || !master || this.muted) return;
    if (ctx.state !== 'running') void ctx.resume().catch(() => {});
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1650 + Math.random() * 240, now);
    osc.frequency.exponentialRampToValueAtTime(280, now + duration);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.12, now + duration * 0.65);
    g.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(g).connect(master);
    osc.start(now);
    osc.stop(now + duration + 0.05);

    if (this.noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(2200, now);
      bp.frequency.exponentialRampToValueAtTime(420, now + duration);
      bp.Q.setValueAtTime(4.0, now);
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.0001, now);
      ng.gain.linearRampToValueAtTime(0.16, now + duration * 0.72);
      ng.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      src.connect(bp).connect(ng).connect(master);
      src.start(now);
      src.stop(now + duration + 0.05);
    }
  }

  /** Water droplet splash when skimming low over the stream or road puddles. */
  public playWaterSplash(): void {
    const ctx = this.ensureContext();
    const master = this.masterGain;
    if (!ctx || !master || this.muted || !this.noiseBuffer) return;
    if (ctx.state !== 'running') void ctx.resume().catch(() => {});
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(980, now);
    bp.frequency.exponentialRampToValueAtTime(3400, now + 0.16);
    bp.Q.setValueAtTime(0.9, now);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.22, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
    src.connect(bp).connect(g).connect(master);
    src.start(now);
    src.stop(now + 0.26);
  }

  /** Short crisp VHF radio dispatch squelch chirp. */
  public playRadioChirp(): void {
    const ctx = this.ensureContext();
    const master = this.masterGain;
    if (!ctx || !master || this.muted) return;
    if (ctx.state !== 'running') void ctx.resume().catch(() => {});
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1120, now);
    osc.frequency.setValueAtTime(1480, now + 0.045);
    g.gain.setValueAtTime(0.075, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
    osc.connect(g).connect(master);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  /** Subtle escalating lock tick while painting a target with the artillery laser designator. */
  public playLaserLockTick(progress: number): void {
    const ctx = this.ensureContext();
    const master = this.masterGain;
    if (!ctx || !master || this.muted) return;
    if (ctx.state !== 'running') void ctx.resume().catch(() => {});
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    const f = 680 + Math.max(0, Math.min(1, progress)) * 780;
    osc.frequency.setValueAtTime(f, now);
    g.gain.setValueAtTime(0.06, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
    osc.connect(g).connect(master);
    osc.start(now);
    osc.stop(now + 0.065);
  }

  /** Crisp suppressed 5.56mm M4A1 rifle shot with mechanical bolt clack & echo tail. */
  public playM4Shot(): void {
    const ctx = this.ensureContext();
    const master = this.masterGain;
    if (!ctx || !master || this.muted || !this.noiseBuffer) return;
    if (ctx.state !== 'running') void ctx.resume().catch(() => {});
    const now = ctx.currentTime;

    // Suppressed gas puff transient
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1180 + Math.random() * 140, now);
    bp.frequency.exponentialRampToValueAtTime(340, now + 0.08);
    bp.Q.setValueAtTime(1.1, now);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.36, now);
    ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.095);
    src.connect(bp).connect(ng).connect(master);
    if (this.echoInput) ng.connect(this.echoInput);
    src.start(now);
    src.stop(now + 0.11);

    // Low punch + bolt carrier cycle snap
    const osc = ctx.createOscillator();
    const og = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(240 + Math.random() * 25, now);
    osc.frequency.exponentialRampToValueAtTime(56, now + 0.06);
    og.gain.setValueAtTime(0.28, now);
    og.gain.exponentialRampToValueAtTime(0.0001, now + 0.07);
    osc.connect(og).connect(master);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  /** Metallic M4A1 magazine swap / charging handle reload sound. */
  public playM4Reload(): void {
    const ctx = this.ensureContext();
    const master = this.masterGain;
    if (!ctx || !master || this.muted) return;
    if (ctx.state !== 'running') void ctx.resume().catch(() => {});
    const now = ctx.currentTime;
    [0.0, 0.28, 0.62].forEach((offset, i) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'square';
      const f = i === 0 ? 420 : i === 1 ? 610 : 880;
      osc.frequency.setValueAtTime(f, now + offset);
      osc.frequency.exponentialRampToValueAtTime(f * 0.55, now + offset + 0.055);
      g.gain.setValueAtTime(0.08, now + offset);
      g.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.065);
      osc.connect(g).connect(master);
      osc.start(now + offset);
      osc.stop(now + offset + 0.075);
    });
  }

  /** Crisp footstep crunch on forest floor/mud/snow. */
  public playFootstep(sprinting = false): void {
    const ctx = this.ensureContext();
    const master = this.masterGain;
    if (!ctx || !master || this.muted || !this.noiseBuffer) return;
    if (ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(sprinting ? 780 : 520, now);
    const g = ctx.createGain();
    g.gain.setValueAtTime(sprinting ? 0.14 : 0.08, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);
    src.connect(lp).connect(g).connect(master);
    src.start(now);
    src.stop(now + 0.09);
  }

  /** Tactical backpack unzip / Velcro / warhead safety-pin pull sound for assembly sequence. */
  public playAssemblyClick(stage: number): void {
    const ctx = this.ensureContext();
    const master = this.masterGain;
    if (!ctx || !master || this.muted) return;
    if (ctx.state !== 'running') void ctx.resume().catch(() => {});
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = stage >= 3 ? 'sawtooth' : 'triangle';
    const base = 360 + stage * 150;
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 1.45, now + 0.09);
    g.gain.setValueAtTime(0.11, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);
    osc.connect(g).connect(master);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  /** Glass floodlight shatter + electric spark snap. */
  public playGlassShatter(): void {
    const ctx = this.ensureContext();
    const master = this.masterGain;
    if (!ctx || !master || this.muted || !this.noiseBuffer) return;
    if (ctx.state !== 'running') void ctx.resume().catch(() => {});
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(2800, now);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
    src.connect(hp).connect(g).connect(master);
    src.start(now);
    src.stop(now + 0.24);
  }

  /** Powerful rocket motor ignition whoosh for Patriot / Pantsir SAM missile launches. */
  public playSamLaunch(heavy = true): void {
    const ctx = this.ensureContext();
    const master = this.masterGain;
    if (!ctx || !master || this.muted || !this.noiseBuffer) return;
    if (ctx.state !== 'running') void ctx.resume().catch(() => {});
    const now = ctx.currentTime;
    const dur = heavy ? 1.1 : 0.72;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(heavy ? 640 : 920, now);
    bp.frequency.exponentialRampToValueAtTime(heavy ? 1850 : 2400, now + dur * 0.35);
    bp.frequency.exponentialRampToValueAtTime(420, now + dur);
    bp.Q.setValueAtTime(0.95, now);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(heavy ? 0.42 : 0.32, now + 0.06);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    src.connect(bp).connect(g).connect(master);
    if (this.echoInput) g.connect(this.echoInput);
    src.start(now);
    src.stop(now + dur + 0.05);

    const thump = ctx.createOscillator();
    const tg = ctx.createGain();
    thump.type = 'sawtooth';
    thump.frequency.setValueAtTime(heavy ? 128 : 165, now);
    thump.frequency.exponentialRampToValueAtTime(34, now + 0.24);
    tg.gain.setValueAtTime(heavy ? 0.34 : 0.24, now);
    tg.gain.exponentialRampToValueAtTime(0.0001, now + 0.26);
    thump.connect(tg).connect(master);
    thump.start(now);
    thump.stop(now + 0.28);
  }

  /** Authentic cockpit Radar Warning Receiver (RWR) lock / missile-launch warning tone. */
  public playRwrLockBeep(urgent = false): void {
    const ctx = this.ensureContext();
    const master = this.masterGain;
    if (!ctx || !master || this.muted) return;
    if (ctx.state !== 'running') void ctx.resume().catch(() => {});
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = urgent ? 'square' : 'triangle';
    const f = urgent ? 1880 : 1280;
    osc.frequency.setValueAtTime(f, now);
    if (urgent) {
      osc.frequency.setValueAtTime(2260, now + 0.045);
    }
    g.gain.setValueAtTime(urgent ? 0.095 : 0.065, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + (urgent ? 0.095 : 0.07));
    osc.connect(g).connect(master);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  /** Sharp magnesium decoy flare pop & sizzle (F key countermeasure in Mode 3). */
  public playFlarePop(): void {
    const ctx = this.ensureContext();
    const master = this.masterGain;
    if (!ctx || !master || this.muted || !this.noiseBuffer) return;
    if (ctx.state !== 'running') void ctx.resume().catch(() => {});
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(2400, now);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.28, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
    src.connect(hp).connect(g).connect(master);
    src.start(now);
    src.stop(now + 0.26);

    const pop = ctx.createOscillator();
    const pg = ctx.createGain();
    pop.type = 'sine';
    pop.frequency.setValueAtTime(320, now);
    pop.frequency.exponentialRampToValueAtTime(90, now + 0.07);
    pg.gain.setValueAtTime(0.22, now);
    pg.gain.exponentialRampToValueAtTime(0.0001, now + 0.08);
    pop.connect(pg).connect(master);
    pop.start(now);
    pop.stop(now + 0.09);
  }

  /** Pneumatic catapult rail launch thump + buzzing propeller/jet spool. */
  public playCatapultLaunch(): void {
    const ctx = this.ensureContext();
    const master = this.masterGain;
    if (!ctx || !master || this.muted || !this.noiseBuffer) return;
    if (ctx.state !== 'running') void ctx.resume().catch(() => {});
    const now = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(420, now);
    bp.frequency.exponentialRampToValueAtTime(1650, now + 0.38);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.32, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.48);
    src.connect(bp).connect(g).connect(master);
    src.start(now);
    src.stop(now + 0.5);

    const spool = ctx.createOscillator();
    const sg = ctx.createGain();
    spool.type = 'sawtooth';
    spool.frequency.setValueAtTime(140, now);
    spool.frequency.exponentialRampToValueAtTime(480, now + 0.55);
    sg.gain.setValueAtTime(0.14, now);
    sg.gain.exponentialRampToValueAtTime(0.0001, now + 0.62);
    spool.connect(sg).connect(master);
    spool.start(now);
    spool.stop(now + 0.65);
  }

  /** Sharp 30mm / 35mm proximity flak airburst crack. */
  public playFlakBurst(): void {
    const ctx = this.ensureContext();
    const master = this.masterGain;
    if (!ctx || !master || this.muted || !this.noiseBuffer) return;
    if (ctx.state !== 'running') void ctx.resume().catch(() => {});
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1150, now);
    bp.frequency.exponentialRampToValueAtTime(210, now + 0.16);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.28, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
    src.connect(bp).connect(g).connect(master);
    src.start(now);
    src.stop(now + 0.2);
  }

  /** Distinct low buzzing drone tone for Shahed-136 piston pusher engine. */
  public playShahedBuzzTick(): void {
    const ctx = this.ensureContext();
    const master = this.masterGain;
    if (!ctx || !master || this.muted) return;
    if (ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(92 + Math.random() * 8, now);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(340, now);
    g.gain.setValueAtTime(0.045, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
    osc.connect(lp).connect(g).connect(master);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  public dispose(): void {
    if (this.ctx && this.ctx.state !== 'closed') {
      void this.ctx.close().catch(() => {});
    }
    this.ctx = null;
    this.masterGain = null;
    this.motorsBus = null;
    this.motors = [];
    this.started = false;
  }
}

export const fpvAudio = new FpvSoundEngine();
