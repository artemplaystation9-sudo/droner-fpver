/**
 * Pre-Rendered Hardware-Looped Dark Ambient / Phonk Menu Music (Web Audio API, zero MP3s).
 * - Pre-renders ONE clean 8.0-second stereo AudioBuffer at startup/first unlock:
 *   * Smooth warm sub-bass pulse (55 Hz / 41 Hz)
 *   * Soft atmospheric dark minor synth chord pad
 *   * Clean muted beat (soft kick thump, low-passed snare, gentle hi-hat & muted dark Phonk cowbell)
 *   * Normalized to peak amplitude 0.25 so clipping is mathematically impossible
 * - Played via a single AudioBufferSourceNode (source.loop = true) into a GainNode (gain = 0.25)
 * - Zero setInterval timers, zero live scheduling overhead, zero crackling, zero dropouts.
 */

const LOOP_DURATION_SEC = 8.0;
const PLAYBACK_GAIN = 0.25;
const NORMALIZED_PEAK = 0.25;

/** Deterministic PRNG (Mulberry32) so the pre-rendered buffer is consistent every load. */
function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Add a sample safely into a circular buffer index so tails wrap seamlessly across the 8s loop seam. */
function addWrapped(arr: Float32Array, index: number, value: number): void {
  const len = arr.length;
  const wrapped = ((index % len) + len) % len;
  arr[wrapped] += value;
}

/**
 * Pre-render a seamless 8.0-second stereo Dark Ambient / Phonk AudioBuffer once.
 * Every sustained tone completes an integer number of cycles over 8.0s and all peaks are
 * normalized strictly to 0.25 amplitude.
 */
function renderDarkPhonkBuffer(ctx: AudioContext): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const frameCount = Math.floor(sampleRate * LOOP_DURATION_SEC);
  const buffer = ctx.createBuffer(2, frameCount, sampleRate);
  const left = buffer.getChannelData(0);
  const right = buffer.getChannelData(1);
  const rng = createRng(0x50484f4e);

  // 1) Smooth, warm sub-bass pulse (55 Hz in first 4s, ~41.25 Hz in second 4s — exact integer cycles!)
  //    Sidechain-pumped cleanly on a 120 BPM quarter-note grid (0.5s per beat, 16 beats total)
  const subFirstHz = 55.0; // 55 * 4 = 220 cycles
  const subSecondHz = 41.25; // 41.25 * 4 = 165 cycles (smoothly matches 41Hz E1)
  const beatDur = 0.5;
  for (let i = 0; i < frameCount; i++) {
    const t = i / sampleRate;
    const isSecondHalf = t >= 4.0;
    const localT = isSecondHalf ? t - 4.0 : t;
    const freq = isSecondHalf ? subSecondHz : subFirstHz;

    // Crossfade smoothly across 0s, 4s, and 8s boundaries (0.18s cosine fade)
    let halfEnv = 1.0;
    const fadeEdge = 0.18;
    if (localT < fadeEdge) {
      halfEnv = 0.5 - 0.5 * Math.cos((Math.PI * localT) / fadeEdge);
    } else if (localT > 4.0 - fadeEdge) {
      halfEnv = 0.5 - 0.5 * Math.cos((Math.PI * (4.0 - localT)) / fadeEdge);
    }

    // Gentle rhythmic breathing pulse synchronized to the beat
    const beatPhase = (t % beatDur) / beatDur;
    const sidechain = 0.42 + 0.58 * Math.min(1, beatPhase / 0.28);

    // Pure warm fundamental + very subtle 2nd harmonic warmth (no harsh clipping)
    const phase = 2 * Math.PI * freq * localT;
    const sub =
      (Math.sin(phase) * 0.86 + Math.sin(phase * 2) * 0.14) *
      halfEnv *
      sidechain *
      0.46;

    left[i] += sub;
    right[i] += sub;
  }

  // 2) Soft atmospheric dark minor synth chord pad (stereo detuned, wrapped cleanly)
  const padSections: ReadonlyArray<{
    start: number;
    dur: number;
    notes: ReadonlyArray<number>;
  }> = [
    // Exact integer cycles over 4.0s for seamless looping:
    {start: 0.0, dur: 4.0, notes: [110.0, 130.75, 165.0, 220.0]}, // Am
    {start: 4.0, dur: 4.0, notes: [82.5, 110.0, 123.5, 165.0]}, // E dark sus
  ];

  // Filter state for lush dark low-pass tone (one-pole per channel)
  let lpL = 0;
  let lpR = 0;
  const padTmpL = new Float32Array(frameCount);
  const padTmpR = new Float32Array(frameCount);

  for (const sec of padSections) {
    const startIdx = Math.floor(sec.start * sampleRate);
    const lenIdx = Math.floor(sec.dur * sampleRate);
    const fadeSec = 0.55;
    for (let k = 0; k < lenIdx; k++) {
      const localT = k / sampleRate;
      let env = 1.0;
      if (localT < fadeSec) {
        env = 0.5 - 0.5 * Math.cos((Math.PI * localT) / fadeSec);
      } else if (localT > sec.dur - fadeSec) {
        env = 0.5 - 0.5 * Math.cos((Math.PI * (sec.dur - localT)) / fadeSec);
      }

      let sumL = 0;
      let sumR = 0;
      for (let n = 0; n < sec.notes.length; n++) {
        const f = sec.notes[n];
        const detune = n % 2 === 0 ? 0.997 : 1.003;
        const pL = 2 * Math.PI * f * detune * localT;
        const pR = 2 * Math.PI * (f / detune) * localT;
        // Soft band-limited stacked sine/triangle hybrid (warm & velvety)
        const vL = Math.sin(pL) * 0.72 + Math.sin(pL * 2) * 0.2 + Math.sin(pL * 3) * 0.08;
        const vR = Math.sin(pR) * 0.72 + Math.sin(pR * 2) * 0.2 + Math.sin(pR * 3) * 0.08;
        sumL += vL;
        sumR += vR;
      }
      const norm = 0.16 / sec.notes.length;
      addWrapped(padTmpL, startIdx + k, sumL * norm * env);
      addWrapped(padTmpR, startIdx + k, sumR * norm * env);
    }
  }

  // Smooth gentle low-pass pass over the chord pad for hazy atmospheric dusk character
  const padAlpha = 0.045;
  for (let i = 0; i < frameCount; i++) {
    lpL += (padTmpL[i] - lpL) * padAlpha;
    lpR += (padTmpR[i] - lpR) * padAlpha;
    left[i] += lpL;
    right[i] += lpR;
  }

  // 3) Clean muted Phonk beat (16 beats = 120 BPM across 8.0s)
  const kickBeats = [0, 0.75, 1.5, 2.0, 2.75, 3.5, 4.0, 4.75, 5.5, 6.0, 6.75, 7.5];
  for (const beatTime of kickBeats) {
    const startIdx = Math.floor(beatTime * sampleRate);
    const kickLen = Math.floor(0.28 * sampleRate);
    let phase = 0;
    for (let k = 0; k < kickLen; k++) {
      const kt = k / sampleRate;
      // Soft attack avoids click; warm pitch sweep 128Hz -> 44Hz
      const attack = Math.min(1, kt / 0.005);
      const decay = Math.exp(-kt * 11.5);
      const f = 44 + 84 * Math.exp(-kt * 28);
      phase += (2 * Math.PI * f) / sampleRate;
      const sample = Math.sin(phase) * attack * decay * 0.34;
      addWrapped(left, startIdx + k, sample);
      addWrapped(right, startIdx + k, sample);
    }
  }

  // Muted snare / soft clap backbeat on 1.0, 2.0+... (every odd half-second off-kick: 0.5, 1.5 -> let's use 1.0, 3.0, 5.0, 7.0 + subtle 0.5 ghost!)
  const snareTimes = [0.5, 1.5, 2.5, 3.5, 4.5, 5.5, 6.5, 7.5];
  for (let sIdx = 0; sIdx < snareTimes.length; sIdx++) {
    const st = snareTimes[sIdx];
    const isMain = sIdx % 2 === 1;
    const startIdx = Math.floor(st * sampleRate);
    const snLen = Math.floor(0.16 * sampleRate);
    let snLp = 0;
    for (let k = 0; k < snLen; k++) {
      const kt = k / sampleRate;
      const env = Math.min(1, kt / 0.003) * Math.exp(-kt * (isMain ? 22 : 34));
      const raw = rng() * 2 - 1;
      snLp += (raw - snLp) * (isMain ? 0.14 : 0.09);
      const body = Math.sin(2 * Math.PI * 165 * kt) * Math.exp(-kt * 28) * 0.35;
      const val = (snLp * 0.85 + body) * env * (isMain ? 0.24 : 0.1);
      addWrapped(left, startIdx + k, val * 0.96);
      addWrapped(right, startIdx + k, val * 1.04);
    }
  }

  // Soft muted hi-hat pulse (8th notes with slight stereo shift)
  for (let step = 0; step < 32; step++) {
    const ht = step * 0.25;
    const startIdx = Math.floor(ht * sampleRate);
    const hatLen = Math.floor(0.045 * sampleRate);
    let prev = 0;
    let smooth = 0;
    const accent = step % 4 === 0 ? 0.065 : step % 2 === 0 ? 0.045 : 0.028;
    for (let k = 0; k < hatLen; k++) {
      const kt = k / sampleRate;
      const raw = rng() * 2 - 1;
      const hp = raw - prev; // simple soft high-pass
      prev = raw;
      smooth += (hp - smooth) * 0.38; // tame extreme harshness
      const env = Math.min(1, kt / 0.002) * Math.exp(-kt * 85);
      const val = smooth * env * accent;
      const pan = step % 2 === 0 ? 0.85 : 1.15;
      addWrapped(left, startIdx + k, val * pan);
      addWrapped(right, startIdx + k, val * (2.0 - pan));
    }
  }

  // 4) Soft muffled dark Phonk 808-cowbell atmospheric riff (very subtle & warm, never piercing)
  const riff: ReadonlyArray<[number, number]> = [
    [0.0, 440.0], // A4
    [0.5, 392.0], // G4
    [1.0, 329.63], // E4
    [1.5, 440.0],
    [2.0, 493.88], // B4
    [2.5, 440.0],
    [3.0, 392.0],
    [3.5, 329.63],
    [4.0, 440.0],
    [4.5, 523.25], // C5
    [5.0, 493.88],
    [5.5, 440.0],
    [6.0, 392.0],
    [6.5, 329.63],
    [7.0, 392.0],
    [7.5, 329.63],
  ];
  for (let rIdx = 0; rIdx < riff.length; rIdx++) {
    const [rt, freq] = riff[rIdx];
    const startIdx = Math.floor(rt * sampleRate);
    const noteLen = Math.floor(0.28 * sampleRate);
    let cbLp = 0;
    for (let k = 0; k < noteLen; k++) {
      const kt = k / sampleRate;
      const env = Math.min(1, kt / 0.006) * Math.exp(-kt * 11.5);
      // Warm softened cowbell interval (1.0 + 1.481) with rounded harmonics
      const osc =
        Math.sin(2 * Math.PI * freq * kt) * 0.65 +
        Math.sin(2 * Math.PI * freq * 1.481 * kt) * 0.35;
      cbLp += (osc - cbLp) * 0.16;
      const sample = cbLp * env * 0.095;
      const panL = rIdx % 2 === 0 ? 1.15 : 0.78;
      const panR = rIdx % 2 === 0 ? 0.78 : 1.15;
      addWrapped(left, startIdx + k, sample * panL);
      addWrapped(right, startIdx + k, sample * panR);
      // Gentle dotted-echo tail wrapped into buffer seam
      addWrapped(left, startIdx + k + Math.floor(0.375 * sampleRate), sample * 0.28 * panR);
      addWrapped(right, startIdx + k + Math.floor(0.375 * sampleRate), sample * 0.28 * panL);
    }
  }

  // 5) Normalize STRICTLY to peak amplitude 0.25 across both channels (clipping impossible!)
  let maxPeak = 0;
  for (let i = 0; i < frameCount; i++) {
    const aL = Math.abs(left[i]);
    const aR = Math.abs(right[i]);
    if (aL > maxPeak) maxPeak = aL;
    if (aR > maxPeak) maxPeak = aR;
  }
  const scale = maxPeak > 1e-6 ? NORMALIZED_PEAK / maxPeak : 1;
  for (let i = 0; i < frameCount; i++) {
    left[i] *= scale;
    right[i] *= scale;
  }

  return buffer;
}

class PhonkMenuSynth {
  private audioCtx: AudioContext | null = null;
  private loopBuffer: AudioBuffer | null = null;
  private source: AudioBufferSourceNode | null = null;
  private stoppingSource: AudioBufferSourceNode | null = null;
  private gainNode: GainNode | null = null;

  private isMusicEnabled = true;
  private inMainMenu = true;
  private hasUnlocked = false;

  private ensureContextAndBuffer(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.audioCtx || this.audioCtx.state === 'closed') {
      const Ctor =
        window.AudioContext ||
        (window as unknown as {webkitAudioContext?: typeof AudioContext})
          .webkitAudioContext;
      if (!Ctor) return null;
      try {
        this.audioCtx = new Ctor();
        const gain = this.audioCtx.createGain();
        gain.gain.setValueAtTime(PLAYBACK_GAIN, this.audioCtx.currentTime);
        gain.connect(this.audioCtx.destination);
        this.gainNode = gain;
        this.loopBuffer = null;
      } catch {
        return null;
      }
    }
    if (!this.loopBuffer && this.audioCtx) {
      try {
        this.loopBuffer = renderDarkPhonkBuffer(this.audioCtx);
      } catch {
        return null;
      }
    }
    return this.audioCtx;
  }

  /**
   * Resume AudioContext on user interaction and start the single hardware-looped
   * AudioBufferSourceNode (source.loop = true) connected to GainNode (gain = 0.25).
   */
  public async unlockAndStart(): Promise<void> {
    this.hasUnlocked = true;
    const ctx = this.ensureContextAndBuffer();
    if (!ctx) return;

    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        return;
      }
    }

    if (this.inMainMenu && this.isMusicEnabled) {
      this.startLoop();
    }
  }

  private startLoop(): void {
    const ctx = this.audioCtx;
    const buf = this.loopBuffer;
    const gain = this.gainNode;
    if (!ctx || !buf || !gain || ctx.state !== 'running') return;
    if (this.source) return; // single looped source already active!

    if (this.stoppingSource) {
      try {
        this.stoppingSource.stop();
        this.stoppingSource.disconnect();
      } catch {}
      this.stoppingSource = null;
    }

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.connect(gain);

    const now = ctx.currentTime;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(PLAYBACK_GAIN, now + 0.14);

    src.start(now);
    src.onended = () => {
      if (this.source === src) this.source = null;
      if (this.stoppingSource === src) this.stoppingSource = null;
      try {
        src.disconnect();
      } catch {}
    };
    this.source = src;
  }

  /** Cleanly fade down and stop the single looped AudioBufferSourceNode. */
  public stop(): void {
    const src = this.source;
    const ctx = this.audioCtx;
    const gain = this.gainNode;
    this.source = null;

    if (!src) return;
    if (ctx && gain && ctx.state === 'running') {
      const now = ctx.currentTime;
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(gain.gain.value, now);
      gain.gain.linearRampToValueAtTime(0.0001, now + 0.08);
      this.stoppingSource = src;
      try {
        src.stop(now + 0.09);
      } catch {
        this.stoppingSource = null;
        try {
          src.stop();
        } catch {}
      }
    } else {
      try {
        src.stop();
      } catch {}
      try {
        src.disconnect();
      } catch {}
    }
  }

  public setMuted(muted: boolean): void {
    this.isMusicEnabled = !muted;
    if (!this.isMusicEnabled) {
      this.stop();
    } else if (this.inMainMenu && this.hasUnlocked) {
      void this.unlockAndStart();
    }
  }

  public setEnabled(enabled: boolean): void {
    this.setMuted(!enabled);
  }

  public getEnabled(): boolean {
    return this.isMusicEnabled;
  }

  public setActive(active: boolean): void {
    this.inMainMenu = active;
    if (active && this.isMusicEnabled) {
      if (this.hasUnlocked) {
        void this.unlockAndStart();
      }
    } else {
      this.stop();
    }
  }

  public dispose(): void {
    this.stop();
    if (this.stoppingSource) {
      try {
        this.stoppingSource.stop();
        this.stoppingSource.disconnect();
      } catch {}
      this.stoppingSource = null;
    }
    if (this.audioCtx && this.audioCtx.state !== 'closed') {
      void this.audioCtx.close().catch(() => {});
    }
    this.audioCtx = null;
    this.loopBuffer = null;
    this.gainNode = null;
  }
}

export const phonkMenuMusic = new PhonkMenuSynth();
