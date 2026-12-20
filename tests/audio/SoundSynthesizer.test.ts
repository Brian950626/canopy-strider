import { describe, expect, it, vi } from 'vitest';
import audioConfigJson from '../../src/config/audio.config.json';
import {
  pinkNoise,
  SoundSynthesizer,
  windParams,
  type AudioConfig,
} from '../../src/audio/SoundSynthesizer';
import { EventBus } from '../../src/core/EventBus';
import type { GameEvents } from '../../src/core/GameEvents';
import { SeededRandom } from '../../src/core/SeededRandom';

function makeConfig(tweak: (c: AudioConfig) => void = () => {}): AudioConfig {
  const copy = structuredClone(audioConfigJson);
  tweak(copy);
  return copy;
}

function lag1Autocorrelation(samples: Float32Array): number {
  let mean = 0;
  for (let i = 0; i < samples.length; i++) mean += samples[i];
  mean /= samples.length;

  let num = 0;
  let den = 0;
  for (let i = 0; i < samples.length; i++) {
    const centered = samples[i] - mean;
    den += centered * centered;
    if (i > 0) num += (samples[i - 1] - mean) * centered;
  }
  return den === 0 ? 0 : num / den;
}

describe('windParams', () => {
  it('rises monotonically in speed for both gain and frequency', () => {
    const wind = makeConfig().wind;
    const speeds = [0, 200, 500, 900, 1400, 2200];
    let prev = windParams(speeds[0], 0, false, wind);
    expect(prev.gain).toBeCloseTo(wind.minGain, 12);
    expect(prev.frequency).toBeCloseTo(wind.minFrequency, 12);

    for (let i = 1; i < speeds.length; i++) {
      const next = windParams(speeds[i], 0, false, wind);
      expect(next.gain).toBeGreaterThanOrEqual(prev.gain);
      expect(next.frequency).toBeGreaterThanOrEqual(prev.frequency);
      if (speeds[i] <= wind.speedForMax) {
        expect(next.gain).toBeGreaterThan(prev.gain);
        expect(next.frequency).toBeGreaterThan(prev.frequency);
      }
      prev = next;
    }
  });

  it('rises monotonically in altitude', () => {
    const wind = makeConfig().wind;
    const altitudes = [0, 1500, 3000, 6000, 9000];
    let prev = windParams(300, altitudes[0], false, wind);

    for (let i = 1; i < altitudes.length; i++) {
      const next = windParams(300, altitudes[i], false, wind);
      expect(next.gain).toBeGreaterThanOrEqual(prev.gain);
      expect(next.frequency).toBeCloseTo(prev.frequency, 12);
      if (altitudes[i] <= wind.altitudeForMax) {
        expect(next.gain).toBeGreaterThan(prev.gain);
      }
      prev = next;
    }
  });

  it('multiplies gain by glideBoost while gliding', () => {
    const wind = makeConfig().wind;
    const base = windParams(400, 1000, false, wind);
    const gliding = windParams(400, 1000, true, wind);
    expect(gliding.gain).toBeCloseTo(base.gain * wind.glideBoost, 12);
    expect(gliding.frequency).toBeCloseTo(base.frequency, 12);
  });

  it('clamps gain to [minGain, maxGain] and frequency to [minFrequency, maxFrequency]', () => {
    const wind = makeConfig().wind;
    const extreme = windParams(50000, 50000, true, wind);
    expect(extreme.gain).toBeCloseTo(wind.maxGain, 12);
    expect(extreme.frequency).toBeCloseTo(wind.maxFrequency, 12);

    const lowBoost = makeConfig((c) => {
      c.wind.glideBoost = 0.1;
    }).wind;
    const floored = windParams(0, 0, true, lowBoost);
    expect(floored.gain).toBeCloseTo(lowBoost.minGain, 12);
  });

  it('handles zero, negative, NaN and infinite inputs without NaN', () => {
    const wind = makeConfig().wind;
    const cases: Array<[number, number, boolean]> = [
      [0, 0, false],
      [-500, -1000, false],
      [-100, 500, true],
      [Number.NaN, Number.NaN, true],
      [Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY, false],
      [Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY, true],
    ];
    for (const [speed, altitude, gliding] of cases) {
      const result = windParams(speed, altitude, gliding, wind);
      expect(Number.isFinite(result.gain)).toBe(true);
      expect(Number.isFinite(result.frequency)).toBe(true);
      expect(result.gain).toBeGreaterThanOrEqual(wind.minGain);
      expect(result.gain).toBeLessThanOrEqual(wind.maxGain);
      expect(result.frequency).toBeGreaterThanOrEqual(wind.minFrequency);
      expect(result.frequency).toBeLessThanOrEqual(wind.maxFrequency);
    }

    const zeroScale = makeConfig((c) => {
      c.wind.speedForMax = 0;
      c.wind.altitudeForMax = -10;
    }).wind;
    const atZero = windParams(0, 0, false, zeroScale);
    expect(atZero.gain).toBeCloseTo(zeroScale.minGain, 12);
    const positive = windParams(10, 10, false, zeroScale);
    expect(positive.gain).toBeCloseTo(zeroScale.maxGain, 12);
    expect(positive.frequency).toBeCloseTo(zeroScale.maxFrequency, 12);
  });
});

describe('pinkNoise', () => {
  it('is deterministic for a given seed and differs across seeds', () => {
    const a = pinkNoise(1024, 42);
    const b = pinkNoise(1024, 42);
    const c = pinkNoise(1024, 99);

    expect(a).toHaveLength(1024);
    expect(Array.from(a)).toEqual(Array.from(b));

    let diffs = 0;
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== c[i]) diffs++;
    }
    expect(diffs).toBeGreaterThan(1000);
  });

  it('is bounded by [-1, 1] and not silent', () => {
    const samples = pinkNoise(8192, 1337);
    let peak = 0;
    let sumSq = 0;
    for (let i = 0; i < samples.length; i++) {
      const v = samples[i];
      expect(Number.isFinite(v)).toBe(true);
      const abs = Math.abs(v);
      expect(abs).toBeLessThanOrEqual(1);
      if (abs > peak) peak = abs;
      sumSq += v * v;
    }
    const rms = Math.sqrt(sumSq / samples.length);
    expect(peak).toBeGreaterThan(0.99);
    expect(rms).toBeGreaterThan(0.05);
  });

  it('concentrates more energy in low frequencies than white noise (positive lag-1 autocorrelation)', () => {
    const n = 16384;
    const pink = pinkNoise(n, 7);
    const rng = new SeededRandom(7);
    const white = new Float32Array(n);
    for (let i = 0; i < n; i++) white[i] = rng.range(-1, 1);

    const pinkR1 = lag1Autocorrelation(pink);
    const whiteR1 = lag1Autocorrelation(white);
    expect(pinkR1).toBeGreaterThan(0.5);
    expect(Math.abs(whiteR1)).toBeLessThan(0.1);
    expect(pinkR1).toBeGreaterThan(whiteR1 + 0.4);
  });

  it('returns an empty buffer for zero, negative or non-finite lengths', () => {
    expect(pinkNoise(0, 1)).toHaveLength(0);
    expect(pinkNoise(-100, 1)).toHaveLength(0);
    expect(pinkNoise(Number.NaN, 1)).toHaveLength(0);
  });
});

describe('SoundSynthesizer without Web Audio', () => {
  function exerciseAll(synth: SoundSynthesizer): void {
    synth.updateWind(600, 1500, true);
    synth.updateWind(-10, -50, false);
    synth.playGrappleFire();
    synth.playGrappleHit();
    synth.playDash(-1);
    synth.playDash(1);
    synth.playLand(0);
    synth.playLand(900);
  }

  it('safely no-ops before and after unlock when createContext returns null', () => {
    const createContext = vi.fn(() => null);
    const synth = new SoundSynthesizer(makeConfig(), createContext);
    expect(createContext).not.toHaveBeenCalled();

    expect(() => exerciseAll(synth)).not.toThrow();
    expect(() => synth.unlock()).not.toThrow();
    expect(createContext).toHaveBeenCalledTimes(1);
    expect(() => exerciseAll(synth)).not.toThrow();
  });

  it('works with the default AudioContext factory in Node', () => {
    const synth = new SoundSynthesizer(makeConfig());
    expect(() => {
      synth.unlock();
      exerciseAll(synth);
    }).not.toThrow();
  });

  it('toggles and persists mute state across unlock', () => {
    const synth = new SoundSynthesizer(makeConfig(), () => null);
    expect(synth.muted).toBe(false);

    expect(synth.toggleMute()).toBe(true);
    expect(synth.muted).toBe(true);
    synth.unlock();
    expect(synth.muted).toBe(true);

    expect(synth.toggleMute()).toBe(false);
    expect(synth.muted).toBe(false);

    synth.setMuted(true);
    expect(synth.muted).toBe(true);

    const initiallyMuted = new SoundSynthesizer(
      makeConfig((c) => {
        c.master.muted = true;
      }),
      () => null,
    );
    expect(initiallyMuted.muted).toBe(true);
    initiallyMuted.unlock();
    expect(initiallyMuted.muted).toBe(true);
  });

  it('subscribes to gameplay events via connect() and stops after unsubscribe', () => {
    const synth = new SoundSynthesizer(makeConfig(), () => null);
    const hitSpy = vi.spyOn(synth, 'playGrappleHit');
    const dashSpy = vi.spyOn(synth, 'playDash');
    const landSpy = vi.spyOn(synth, 'playLand');

    const bus = new EventBus<GameEvents>();
    const unsubscribe = synth.connect(bus);

    bus.emit('grapple:hit', { x: 10, y: 20, speed: 500 });
    bus.emit('dash:start', { x: 0, y: 0, dirX: -0.8, dirY: -0.6 });
    bus.emit('player:land', { speed: 720 });

    expect(hitSpy).toHaveBeenCalledTimes(1);
    expect(dashSpy).toHaveBeenCalledTimes(1);
    expect(dashSpy).toHaveBeenCalledWith(-0.8);
    expect(landSpy).toHaveBeenCalledTimes(1);
    expect(landSpy).toHaveBeenCalledWith(720);

    unsubscribe();

    bus.emit('grapple:hit', { x: 10, y: 20, speed: 500 });
    bus.emit('dash:start', { x: 0, y: 0, dirX: 1, dirY: 0 });
    bus.emit('player:land', { speed: 900 });

    expect(hitSpy).toHaveBeenCalledTimes(1);
    expect(dashSpy).toHaveBeenCalledTimes(1);
    expect(landSpy).toHaveBeenCalledTimes(1);
  });
});

/** Minimal stand-in for AudioContext: records every node it creates. */
function fakeContext(state: AudioContextState) {
  const nodes: string[] = [];
  const param = () => {
    const p = {
      value: 0,
      setValueAtTime: () => p,
      setTargetAtTime: () => p,
      exponentialRampToValueAtTime: () => p,
      linearRampToValueAtTime: () => p,
      cancelScheduledValues: () => p,
    };
    return p;
  };
  const node = (kind: string, extra: object = {}) => {
    nodes.push(kind);
    return { connect: () => undefined, disconnect: () => undefined, ...extra };
  };
  const ctx = {
    state,
    currentTime: 0,
    sampleRate: 8000,
    destination: {},
    resume: () => Promise.resolve(),
    createGain: () => node('gain', { gain: param() }),
    createBiquadFilter: () => node('filter', { type: 'lowpass', frequency: param(), Q: param() }),
    createOscillator: () => node('osc', { type: 'sine', frequency: param(), start: () => undefined, stop: () => undefined, onended: null }),
    createStereoPanner: () => node('pan', { pan: param() }),
    createBufferSource: () => node('source', { buffer: null, loop: false, start: () => undefined, stop: () => undefined, onended: null }),
    createBuffer: (_channels: number, length: number, rate: number) => ({ duration: length / rate, getChannelData: () => new Float32Array(length) }),
  };
  return { ctx: ctx as unknown as AudioContext, nodes, setState: (s: AudioContextState) => ((ctx as { state: AudioContextState }).state = s) };
}

describe('SoundSynthesizer with a Web Audio context', () => {
  it('plays nothing while the context is still suspended, then plays once it runs', () => {
    const fake = fakeContext('suspended');
    const synth = new SoundSynthesizer(makeConfig(), () => fake.ctx);
    synth.unlock();
    const graph = fake.nodes.length;
    synth.playDash(1);
    synth.playGrappleHit();
    synth.playLand(900);
    expect(fake.nodes.length).toBe(graph); // queued sounds would all burst out on resume

    fake.setState('running');
    synth.playDash(1);
    expect(fake.nodes.length).toBeGreaterThan(graph);
  });

  it('thumps on a dash ground impact', () => {
    const fake = fakeContext('running');
    const synth = new SoundSynthesizer(makeConfig(), () => fake.ctx);
    synth.unlock();
    const bus = new EventBus<GameEvents>();
    synth.connect(bus);
    const graph = fake.nodes.length;
    bus.emit('dash:impact', { speed: 1150 });
    expect(fake.nodes.length).toBeGreaterThan(graph);
  });
});
