import React, {useEffect, useRef, useState} from 'react';

export interface BackgroundMusicProps {
  readonly url: string;
  readonly isPlaying: boolean;
  readonly isMuted?: boolean;
  readonly volume?: number;
}

export interface AudioBoundaries {
  readonly startSample: number;
  readonly endSample: number;
}

export interface SeamlessLoopResult {
  readonly buffer: AudioBuffer;
  readonly loopStartSec: number;
  readonly loopEndSec: number;
}

interface WindowWithWebkitAudio extends Window {
  webkitAudioContext?: typeof AudioContext;
}

const DEFAULT_VOLUME = 0.15;
const SILENCE_THRESHOLD_AMPLITUDE = 0.003;
const SAFETY_MARGIN_SEC = 0.002;
const DECLICK_RAMP_SEC = 0.025;
const VOLUME_TIME_CONSTANT_SEC = 0.015;
const DEFAULT_CROSSFADE_SEC = 0.6;
const MAX_END_SCAN_SEC = 8.0;
const MIN_SAMPLES = 128;
const UNLOCK_EVENTS = [
  'pointerdown',
  'keydown',
  'touchstart',
  'touchend',
  'click',
] as const;

function isResumableAudioState(state: AudioContextState): boolean {
  return state !== 'running' && state !== 'closed';
}

function isDocumentHidden(): boolean {
  return typeof document !== 'undefined' && document.hidden;
}

function kickstartSilentAudio(ctx: AudioContext): void {
  try {
    const buf = ctx.createBuffer(1, 1, 22050);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    src.start(0);
  } catch {}
}

export function scanAudioBoundaries(buffer: AudioBuffer): AudioBoundaries {
  const sampleRate = buffer.sampleRate;
  const numChannels = buffer.numberOfChannels;
  const totalSamples = buffer.length;
  if (totalSamples === 0) return {startSample: 0, endSample: 0};
  const channels: Float32Array[] = [];
  for (let c = 0; c < numChannels; c++) channels.push(buffer.getChannelData(c));
  let startIndex = 0;
  const maxStartScan = Math.min(totalSamples, sampleRate);
  for (let i = 0; i < maxStartScan; i++) {
    let peak = 0;
    for (let c = 0; c < numChannels; c++) {
      const s = Math.abs(channels[c][i]);
      if (s > peak) peak = s;
    }
    if (peak > SILENCE_THRESHOLD_AMPLITUDE) {
      startIndex = Math.max(0, i - Math.floor(sampleRate * SAFETY_MARGIN_SEC));
      break;
    }
  }
  let endIndex = totalSamples;
  const maxEndScanSamples = Math.min(
    Math.floor(totalSamples * 0.5),
    Math.floor(sampleRate * MAX_END_SCAN_SEC),
  );
  const minEndScan = Math.max(0, totalSamples - maxEndScanSamples);
  for (let i = totalSamples - 1; i >= minEndScan; i--) {
    let peak = 0;
    for (let c = 0; c < numChannels; c++) {
      const s = Math.abs(channels[c][i]);
      if (s > peak) peak = s;
    }
    if (peak > SILENCE_THRESHOLD_AMPLITUDE) {
      endIndex = Math.min(
        totalSamples,
        i + 1 + Math.floor(sampleRate * SAFETY_MARGIN_SEC),
      );
      break;
    }
  }
  return {
    startSample: startIndex,
    endSample: Math.max(startIndex + MIN_SAMPLES, endIndex),
  };
}

export function createSeamlessLoopBuffer(
  ctx: BaseAudioContext,
  rawBuffer: AudioBuffer,
  boundaries: AudioBoundaries,
  crossfadeDurationSec = DEFAULT_CROSSFADE_SEC,
): SeamlessLoopResult {
  const sampleRate = rawBuffer.sampleRate;
  const numChannels = rawBuffer.numberOfChannels;
  const startSample = Math.max(0, boundaries.startSample);
  const endSample = Math.min(rawBuffer.length, boundaries.endSample);
  const trimmedLength = endSample - startSample;
  if (trimmedLength <= 0) {
    return {buffer: rawBuffer, loopStartSec: 0, loopEndSec: rawBuffer.duration};
  }
  const crossfadeSamples = Math.min(
    Math.floor(crossfadeDurationSec * sampleRate),
    Math.floor(trimmedLength * 0.25),
  );
  if (crossfadeSamples < MIN_SAMPLES) {
    const sliced = ctx.createBuffer(numChannels, trimmedLength, sampleRate);
    for (let c = 0; c < numChannels; c++) {
      sliced
        .getChannelData(c)
        .set(rawBuffer.getChannelData(c).subarray(startSample, endSample));
    }
    return {buffer: sliced, loopStartSec: 0, loopEndSec: sliced.duration};
  }
  const loopedBuffer = ctx.createBuffer(numChannels, trimmedLength, sampleRate);
  const halfPi = Math.PI / 2;
  const fadeIn = new Float32Array(crossfadeSamples);
  const fadeOut = new Float32Array(crossfadeSamples);
  for (let i = 0; i < crossfadeSamples; i++) {
    const p = i / crossfadeSamples;
    fadeIn[i] = Math.sin(p * halfPi);
    fadeOut[i] = Math.cos(p * halfPi);
  }
  const bodyLength = trimmedLength - crossfadeSamples;
  const tailStart = endSample - crossfadeSamples;
  for (let c = 0; c < numChannels; c++) {
    const src = rawBuffer.getChannelData(c);
    const dst = loopedBuffer.getChannelData(c);
    dst.set(src.subarray(startSample, startSample + bodyLength), 0);
    for (let i = 0; i < crossfadeSamples; i++) {
      dst[bodyLength + i] = Math.max(
        -1,
        Math.min(
          1,
          src[startSample + i] * fadeIn[i] + src[tailStart + i] * fadeOut[i],
        ),
      );
    }
  }
  return {
    buffer: loopedBuffer,
    loopStartSec: crossfadeSamples / sampleRate,
    loopEndSec: loopedBuffer.duration,
  };
}

function clampGain(volume: number): number {
  return Number.isFinite(volume)
    ? Math.max(0, Math.min(1, volume))
    : DEFAULT_VOLUME;
}

export function BackgroundMusic({
  url,
  isPlaying,
  isMuted = false,
  volume = DEFAULT_VOLUME,
}: BackgroundMusicProps): React.ReactElement | null {
  const audioCtxRef = useRef<AudioContext | null>(null);
  const masterGainRef = useRef<GainNode | null>(null);
  const sourceNodeRef = useRef<AudioBufferSourceNode | null>(null);
  const trackGainRef = useRef<GainNode | null>(null);
  const loopResultRef = useRef<SeamlessLoopResult | null>(null);
  const unlockCleanupRef = useRef<(() => void) | null>(null);
  const fallbackAudioRef = useRef<HTMLAudioElement | null>(null);
  const muteSuspendTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );

  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const [useFallback, setUseFallback] = useState(false);
  const useFallbackRef = useRef(false);
  const [platformMuted, setPlatformMuted] = useState(false);

  const effectiveMuted = isMuted || platformMuted;
  const effectiveMutedRef = useRef(effectiveMuted);
  effectiveMutedRef.current = effectiveMuted;
  const sanitizedVolume = clampGain(volume);

  const clearMuteSuspendTimer = (): void => {
    if (muteSuspendTimerRef.current !== null) {
      clearTimeout(muteSuspendTimerRef.current);
      muteSuspendTimerRef.current = null;
    }
  };

  useEffect(() => {
    const handlePlatformMute = (e: Event) => {
      const customEvent = e as CustomEvent<{muted: boolean}>;
      if (typeof customEvent.detail?.muted === 'boolean') {
        setPlatformMuted(customEvent.detail.muted);
      }
    };
    window.addEventListener('playground-mute', handlePlatformMute);
    return () =>
      window.removeEventListener('playground-mute', handlePlatformMute);
  }, []);

  const attachUnlock = (ctx: AudioContext): void => {
    if (
      typeof window === 'undefined' ||
      ctx.state === 'closed' ||
      audioCtxRef.current !== ctx
    )
      return;
    unlockCleanupRef.current?.();
    const cleanupUnlock = () => {
      for (const ev of UNLOCK_EVENTS) window.removeEventListener(ev, unlock);
      if (unlockCleanupRef.current === cleanupUnlock)
        unlockCleanupRef.current = null;
    };
    const unlock = () => {
      if (
        audioCtxRef.current !== ctx ||
        ctx.state === 'running' ||
        ctx.state === 'closed'
      ) {
        cleanupUnlock();
        return;
      }
      if (effectiveMutedRef.current || isDocumentHidden()) return;
      kickstartSilentAudio(ctx);
      void ctx
        .resume()
        .then(() => {
          if (ctx.state === 'running') cleanupUnlock();
        })
        .catch(() => {});
    };
    unlockCleanupRef.current = cleanupUnlock;
    for (const ev of UNLOCK_EVENTS)
      window.addEventListener(ev, unlock, {passive: true});
  };

  const stopWebAudioSource = (): void => {
    if (sourceNodeRef.current) {
      try {
        sourceNodeRef.current.stop();
        sourceNodeRef.current.disconnect();
      } catch {}
      sourceNodeRef.current = null;
    }
    if (trackGainRef.current) {
      try {
        trackGainRef.current.disconnect();
      } catch {}
      trackGainRef.current = null;
    }
  };

  const getOrCreateContext = (): AudioContext | null => {
    if (typeof window === 'undefined') return null;
    if (audioCtxRef.current && audioCtxRef.current.state !== 'closed')
      return audioCtxRef.current;
    const AudioContextClass =
      window.AudioContext || (window as WindowWithWebkitAudio).webkitAudioContext;
    if (!AudioContextClass) {
      setUseFallback(true);
      useFallbackRef.current = true;
      return null;
    }
    try {
      const ctx = new AudioContextClass();
      const masterGain = ctx.createGain();
      masterGain.gain.setValueAtTime(
        effectiveMutedRef.current ? 0 : sanitizedVolume,
        Math.max(0, ctx.currentTime),
      );
      masterGain.connect(ctx.destination);
      audioCtxRef.current = ctx;
      masterGainRef.current = masterGain;
      if (
        !effectiveMutedRef.current &&
        !isDocumentHidden() &&
        isResumableAudioState(ctx.state)
      ) {
        attachUnlock(ctx);
      }
      return ctx;
    } catch {
      setUseFallback(true);
      useFallbackRef.current = true;
      return null;
    }
  };

  const startWebAudioLoop = (): void => {
    if (useFallbackRef.current) return;
    const ctx = getOrCreateContext();
    const loopResult = loopResultRef.current;
    const masterGain = masterGainRef.current;
    if (!ctx || !loopResult || !masterGain) return;
    stopWebAudioSource();
    if (!isPlayingRef.current || effectiveMutedRef.current || isDocumentHidden()) {
      if (ctx.state === 'running') void ctx.suspend().catch(() => {});
      return;
    }
    if (isResumableAudioState(ctx.state)) attachUnlock(ctx);
    const source = ctx.createBufferSource();
    source.buffer = loopResult.buffer;
    source.loop = true;
    source.loopStart = loopResult.loopStartSec;
    source.loopEnd = loopResult.loopEndSec;
    const trackGain = ctx.createGain();
    const now = Number.isFinite(ctx.currentTime)
      ? Math.max(0, ctx.currentTime)
      : 0;
    trackGain.gain.setValueAtTime(0, now);
    trackGain.gain.linearRampToValueAtTime(1, now + DECLICK_RAMP_SEC);
    source.connect(trackGain);
    trackGain.connect(masterGain);
    source.start(0);
    sourceNodeRef.current = source;
    trackGainRef.current = trackGain;
  };

  useEffect(() => {
    setUseFallback(false);
    useFallbackRef.current = false;
    stopWebAudioSource();
    loopResultRef.current = null;
    if (!url) return;
    let isCancelled = false;
    const ac = new AbortController();
    fetch(url, {mode: 'cors', credentials: 'omit', signal: ac.signal})
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.arrayBuffer();
      })
      .then((buf) => {
        const ctx = getOrCreateContext();
        if (!ctx) throw new Error('no ctx');
        return ctx.decodeAudioData(buf);
      })
      .then((decoded) => {
        if (isCancelled) return;
        const ctx = getOrCreateContext();
        if (!ctx) return;
        loopResultRef.current = createSeamlessLoopBuffer(
          ctx,
          decoded,
          scanAudioBoundaries(decoded),
        );
        if (
          isPlayingRef.current &&
          !effectiveMutedRef.current &&
          !isDocumentHidden()
        ) {
          startWebAudioLoop();
        }
      })
      .catch(() => {
        if (isCancelled) return;
        setUseFallback(true);
        useFallbackRef.current = true;
      });
    return () => {
      isCancelled = true;
      ac.abort();
      stopWebAudioSource();
      unlockCleanupRef.current?.();
      loopResultRef.current = null;
    };
  }, [url]);

  useEffect(() => {
    if (useFallback) {
      const a = fallbackAudioRef.current;
      if (!a) return;
      if (isPlaying && !effectiveMuted && !isDocumentHidden())
        void a.play().catch(() => {});
      else a.pause();
      return;
    }
    const ctx = audioCtxRef.current;
    if (!ctx || ctx.state === 'closed') return;
    clearMuteSuspendTimer();
    if (isPlaying && !effectiveMuted && !isDocumentHidden()) {
      if (!sourceNodeRef.current && loopResultRef.current) startWebAudioLoop();
      else if (isResumableAudioState(ctx.state)) {
        attachUnlock(ctx);
        void ctx.resume().catch(() => {});
      }
      return;
    }
    if (ctx.state === 'running') {
      if (isDocumentHidden() || !isPlaying) void ctx.suspend().catch(() => {});
      else {
        muteSuspendTimerRef.current = setTimeout(() => {
          if (audioCtxRef.current === ctx && ctx.state === 'running')
            void ctx.suspend().catch(() => {});
        }, Math.ceil(VOLUME_TIME_CONSTANT_SEC * 6 * 1000));
      }
    }
  }, [isPlaying, effectiveMuted, useFallback]);

  useEffect(() => {
    const targetGain = effectiveMuted ? 0 : sanitizedVolume;
    if (useFallback && fallbackAudioRef.current) {
      fallbackAudioRef.current.muted = effectiveMuted;
      fallbackAudioRef.current.volume = targetGain;
      return;
    }
    const ctx = audioCtxRef.current;
    const masterGain = masterGainRef.current;
    if (
      ctx &&
      masterGain &&
      ctx.state !== 'closed' &&
      Number.isFinite(ctx.currentTime)
    ) {
      masterGain.gain.setTargetAtTime(
        targetGain,
        Math.max(0, ctx.currentTime),
        VOLUME_TIME_CONSTANT_SEC,
      );
    }
  }, [effectiveMuted, sanitizedVolume, useFallback]);

  useEffect(() => {
    return () => {
      clearMuteSuspendTimer();
      stopWebAudioSource();
      unlockCleanupRef.current?.();
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        void audioCtxRef.current.close().catch(() => {});
      }
    };
  }, []);

  if (useFallback && url) {
    return (
      <audio
        ref={fallbackAudioRef}
        src={url}
        loop
        muted={effectiveMuted}
        autoPlay={isPlaying && !effectiveMuted && !isDocumentHidden()}
        style={{display: 'none'}}
      />
    );
  }
  return null;
}

export default BackgroundMusic;
