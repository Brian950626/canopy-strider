import { describe, expect, it, vi } from 'vitest';
import audioConfigJson from '../../src/config/audio.config.json';
import {
  chimeFrequency,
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
  const oscFreqs: number[][] = [];
  const param = (recordSet?: number[]) => {
    const p = {
      value: 0,
      setValueAtTime: (value: number, startTime: number) => {
        if (!Number.isFinite(value) || !Number.isFinite(startTime) || startTime < 0) {
          throw new RangeError(`Invalid setValueAtTime(${value}, ${startTime})`);
        }
        recordSet?.push(value);
        return p;
      },
      setTargetAtTime: (target: number, startTime: number, timeConstant: number) => {
        if (
          !Number.isFinite(target) ||
          !Number.isFinite(startTime) ||
          !Number.isFinite(timeConstant) ||
          timeConstant <= 0
        ) {
          throw new RangeError(`Invalid setTargetAtTime(${target}, ${startTime}, ${timeConstant})`);
        }
        return p;
      },
      exponentialRampToValueAtTime: (value: number, endTime: number) => {
        if (!Number.isFinite(value) || value <= 0 || !Number.isFinite(endTime) || endTime < 0) {
          throw new RangeError(`Invalid exponentialRampToValueAtTime(${value}, ${endTime})`);
        }
        return p;
      },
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
    createOscillator: () => {
      const freqs: number[] = [];
      oscFreqs.push(freqs);
      return node('osc', {
        type: 'sine',
        frequency: param(freqs),
        start: () => undefined,
        stop: () => undefined,
        onended: null,
      });
    },
    createStereoPanner: () => node('pan', { pan: param() }),
    createBufferSource: () => node('source', { buffer: null, loop: false, start: () => undefined, stop: () => undefined, onended: null }),
    createBuffer: (_channels: number, length: number, rate: number) => ({ duration: length / rate, getChannelData: () => new Float32Array(length) }),
  };
  return {
    ctx: ctx as unknown as AudioContext,
    nodes,
    oscFreqs,
    setState: (s: AudioContextState) => ((ctx as { state: AudioContextState }).state = s),
  };
}

describe('SoundSynthesizer with a Web Audio context', () => {
  it('asks the browser to go on after it held the sound, also when a phone call did (iOS: interrupted)', () => {
    for (const held of ['suspended', 'interrupted'] as const) {
      const fake = fakeContext(held);
      let asked = 0;
      fake.ctx.resume = () => Promise.resolve(void asked++);
      const synth = new SoundSynthesizer(makeConfig(), () => fake.ctx);
      synth.unlock();
      expect(asked, held).toBe(1);
      fake.setState('running');
      synth.unlock();
      expect(asked, held).toBe(1);
    }
  });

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

describe('chimeFrequency', () => {
  it('rises with count across a run and is deterministic', () => {
    const chime = makeConfig().chime;
    const total = 12;
    let prev = chimeFrequency(1, total, chime);
    expect(prev).toBeCloseTo(chime.baseFrequency, 10);
    expect(chimeFrequency(1, total, chime)).toBe(prev);

    for (let count = 2; count <= total; count++) {
      const next = chimeFrequency(count, total, chime);
      expect(next).toBeGreaterThan(prev);
      expect(next).toBeLessThanOrEqual(20000);
      prev = next;
    }
  });

  it('wraps one octave up after the scale length and clamps to [20, 20000]', () => {
    const chime = makeConfig().chime;
    const scaleLen = chime.scaleSemitones.length;
    const first = chimeFrequency(1, 12, chime);
    const wrapped = chimeFrequency(1 + scaleLen, 12, chime);
    expect(wrapped).toBeCloseTo(first * 2, 10);

    const second = chimeFrequency(2, 12, chime);
    const secondWrapped = chimeFrequency(2 + scaleLen, 12, chime);
    expect(secondWrapped).toBeCloseTo(second * 2, 10);

    const extreme = chimeFrequency(1000, 12, chime);
    expect(Number.isFinite(extreme)).toBe(true);
    expect(extreme).toBe(20000);
  });

  it('returns finite values >= 20 (matching count 1) for count 0, negative, and non-finite inputs', () => {
    const chime = makeConfig().chime;
    const first = chimeFrequency(1, 12, chime);
    const invalidCounts = [0, -1, -99, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY];

    for (const count of invalidCounts) {
      const hz = chimeFrequency(count, 12, chime);
      expect(Number.isFinite(hz)).toBe(true);
      expect(hz).toBeGreaterThanOrEqual(20);
      expect(hz).toBeLessThanOrEqual(20000);
      expect(hz).toBeCloseTo(first, 10);
    }
  });
});

describe('chime, unlock and summit sounds', () => {
  it('safely no-ops before and after unlock when createContext returns null', () => {
    const synth = new SoundSynthesizer(makeConfig(), () => null);
    expect(() => {
      synth.playSeedChime(1, 12);
      synth.playSeedChime(12, 12);
      synth.playUnlock();
      synth.playSummit();
    }).not.toThrow();

    synth.unlock();
    expect(() => {
      synth.playSeedChime(0, 12);
      synth.playSeedChime(Number.NaN, 12);
      synth.playUnlock();
      synth.playSummit();
    }).not.toThrow();
  });

  it('creates no nodes while suspended and creates nodes for each sound when running', () => {
    const suspended = fakeContext('suspended');
    const suspendedSynth = new SoundSynthesizer(makeConfig(), () => suspended.ctx);
    suspendedSynth.unlock();
    const baseSuspended = suspended.nodes.length;
    suspendedSynth.playSeedChime(3, 12);
    suspendedSynth.playUnlock();
    suspendedSynth.playSummit();
    expect(suspended.nodes.length).toBe(baseSuspended);

    const running = fakeContext('running');
    const synth = new SoundSynthesizer(makeConfig(), () => running.ctx);
    synth.unlock();

    const beforeChime = running.nodes.length;
    synth.playSeedChime(1, 12);
    const partialChimeNodes = running.nodes.length - beforeChime;
    expect(partialChimeNodes).toBeGreaterThan(0);

    (running.ctx as unknown as { currentTime: number }).currentTime += 1; // past the chime rate limit
    const beforeCompleteChime = running.nodes.length;
    synth.playSeedChime(12, 12);
    const completeChimeNodes = running.nodes.length - beforeCompleteChime;
    expect(completeChimeNodes).toBeGreaterThan(partialChimeNodes);

    const beforeUnlock = running.nodes.length;
    synth.playUnlock();
    expect(running.nodes.length).toBeGreaterThan(beforeUnlock);

    const beforeSummit = running.nodes.length;
    synth.playSummit();
    expect(running.nodes.length).toBeGreaterThan(beforeSummit);
  });
});

describe('SoundSynthesizer climb events', () => {
  it('chimes on a seed, plays a fanfare on an unlock and a chord at the summit', () => {
    const synth = new SoundSynthesizer(makeConfig(), () => null);
    const chime = vi.spyOn(synth, 'playSeedChime');
    const unlock = vi.spyOn(synth, 'playUnlock');
    const summit = vi.spyOn(synth, 'playSummit');
    const bus = new EventBus<GameEvents>();
    synth.connect(bus);
    bus.emit('seed:collect', { id: 3, x: 0, y: 0, count: 4, total: 12 });
    bus.emit('ability:unlock', { ability: 'doubleDash', name: '二段衝刺' });
    bus.emit('run:finish', { time: 80, seeds: 4, total: 12 });
    expect(chime).toHaveBeenCalledWith(4, 12);
    expect(unlock).toHaveBeenCalledTimes(1);
    expect(summit).toHaveBeenCalledTimes(1);
  });
});

describe('SoundSynthesizer chime pile-ups', () => {
  it('plays one chime when several seeds come in at the same moment', () => {
    const fake = fakeContext('running');
    const synth = new SoundSynthesizer(makeConfig(), () => fake.ctx);
    synth.unlock();
    const graph = fake.nodes.length;
    synth.playSeedChime(1, 12);
    const one = fake.nodes.length - graph;
    for (let i = 2; i <= 12; i++) synth.playSeedChime(i, 12);
    expect(fake.nodes.length - graph).toBe(one);
  });
});

describe('special anchor and combo voices', () => {
  function exerciseNewVoices(synth: SoundSynthesizer): void {
    synth.playDeadwoodCreak();
    synth.playDeadwoodSnap(false);
    synth.playDeadwoodSnap(true);
    synth.playSpringLaunch(600);
    synth.playRodCharged();
    synth.playRodZap();
    synth.playRodDischarge();
    synth.playComboLink(3);
    synth.playComboBank(2.5);
    synth.playComboDrop();
  }

  it('safely no-ops with a null context and creates no nodes while suspended', () => {
    const nullSynth = new SoundSynthesizer(makeConfig(), () => null);
    expect(() => exerciseNewVoices(nullSynth)).not.toThrow();
    nullSynth.unlock();
    expect(() => exerciseNewVoices(nullSynth)).not.toThrow();

    const suspended = fakeContext('suspended');
    const suspendedSynth = new SoundSynthesizer(makeConfig(), () => suspended.ctx);
    suspendedSynth.unlock();
    const baseNodes = suspended.nodes.length;
    exerciseNewVoices(suspendedSynth);
    expect(suspended.nodes.length).toBe(baseNodes);
  });

  it('creates nodes for every new voice when running', () => {
    const running = fakeContext('running');
    const synth = new SoundSynthesizer(makeConfig(), () => running.ctx);
    synth.unlock();

    const voices: Array<() => void> = [
      () => synth.playDeadwoodCreak(),
      () => synth.playDeadwoodSnap(false),
      () => synth.playDeadwoodSnap(true),
      () => synth.playSpringLaunch(850),
      () => synth.playRodCharged(),
      () => synth.playRodZap(),
      () => synth.playRodDischarge(),
      () => synth.playComboLink(2),
      () => synth.playComboBank(1),
      () => synth.playComboDrop(),
    ];

    for (const play of voices) {
      const before = running.nodes.length;
      play();
      expect(running.nodes.length).toBeGreaterThan(before);
    }

    const beforeLowBank = running.nodes.length;
    synth.playComboBank(1);
    const lowBankNodes = running.nodes.length - beforeLowBank;

    const beforeHighBank = running.nodes.length;
    synth.playComboBank(4);
    const highBankNodes = running.nodes.length - beforeHighBank;
    expect(highBankNodes).toBeGreaterThan(lowBankNodes);
  });

  it('routes survival events in connect(bus): hurt, slip, hazards, buffs, streams and defeat', () => {
    const synth = new SoundSynthesizer(makeConfig(), () => null);
    const bus = new EventBus<GameEvents>();
    const names = ['playHurt', 'playShieldBreak', 'playSlip', 'playLeechCling', 'playRockWarn', 'playRockImpact', 'playBuff', 'playBuffEnd', 'playStreamEnter', 'playDefeat', 'playPotion'] as const;
    const spies = names.map((name) => vi.spyOn(synth, name));
    const off = synth.connect(bus);
    const at = { x: 0, y: 0 };
    const all = () => {
      bus.emit('player:hurt', { ...at, dir: 1, amount: 20, share: 0.2, source: 'beetle' });
      bus.emit('shield:break', at);
      bus.emit('stamina:slip', at);
      bus.emit('leech:cling', { ...at, count: 1 });
      bus.emit('rock:warn', at);
      bus.emit('rock:impact', { ...at, nearness: 0.5 });
      bus.emit('rock:impact', { ...at, nearness: 0 }); // too far off to hear
      bus.emit('buff:gain', { id: 'longHook', index: 2, ...at });
      bus.emit('buff:end', { id: 'longHook' });
      bus.emit('potion:drink', { ...at, amount: 35, share: 0.35 });
      bus.emit('stream:enter', at);
      bus.emit('run:fall', { time: 1, seeds: 0, altitude: 0, cause: 'hp' });
    };
    all();
    spies.forEach((spy, i) => expect(spy, names[i]).toHaveBeenCalledTimes(1));
    expect(spies[0]).toHaveBeenCalledWith(0.2);
    expect(spies[6]).toHaveBeenCalledWith(2);
    off();
    all();
    spies.forEach((spy, i) => expect(spy, names[i]).toHaveBeenCalledTimes(1));
  });

  it('routes special anchor and combo events in connect(bus) and stops after unsubscribe', () => {
    const synth = new SoundSynthesizer(makeConfig(), () => null);
    const creakSpy = vi.spyOn(synth, 'playDeadwoodCreak');
    const snapSpy = vi.spyOn(synth, 'playDeadwoodSnap');
    const springSpy = vi.spyOn(synth, 'playSpringLaunch');
    const chargedSpy = vi.spyOn(synth, 'playRodCharged');
    const zapSpy = vi.spyOn(synth, 'playRodZap');
    const dischargeSpy = vi.spyOn(synth, 'playRodDischarge');
    const linkSpy = vi.spyOn(synth, 'playComboLink');
    const bankSpy = vi.spyOn(synth, 'playComboBank');
    const dropSpy = vi.spyOn(synth, 'playComboDrop');

    const bus = new EventBus<GameEvents>();
    const unsubscribe = synth.connect(bus);

    bus.emit('special:hook', { id: 1, kind: 'spring', x: 0, y: 0 });
    bus.emit('special:hook', { id: 2, kind: 'rod', x: 0, y: 0 });
    expect(creakSpy).not.toHaveBeenCalled();

    bus.emit('special:hook', { id: 3, kind: 'deadwood', x: 0, y: 0 });
    bus.emit('deadwood:snap', { id: 3, x: 0, y: 0, holding: true });
    bus.emit('spring:launch', { id: 1, x: 0, y: 0, speed: 920 });
    bus.emit('rod:charged', { id: 2, x: 0, y: 0 });
    bus.emit('rod:strike', { id: 2, x: 0, y: 0 });
    bus.emit('rod:discharge', { id: 2, x: 0, y: 0, energy: 50 });
    bus.emit('combo:link', { kind: 'swing', links: 4, multiplier: 1.5, points: 40 });
    bus.emit('combo:bank', { links: 4, multiplier: 2, score: 80, total: 80 });
    bus.emit('combo:drop', { links: 3, multiplier: 1.5, reason: 'snap' });

    expect(creakSpy).toHaveBeenCalledTimes(1);
    expect(snapSpy).toHaveBeenCalledTimes(1);
    expect(snapSpy).toHaveBeenCalledWith(true);
    expect(springSpy).toHaveBeenCalledTimes(1);
    expect(springSpy).toHaveBeenCalledWith(920);
    expect(chargedSpy).toHaveBeenCalledTimes(1);
    expect(zapSpy).toHaveBeenCalledTimes(1);
    expect(dischargeSpy).toHaveBeenCalledTimes(1);
    expect(linkSpy).toHaveBeenCalledTimes(1);
    expect(linkSpy).toHaveBeenCalledWith(4);
    expect(bankSpy).toHaveBeenCalledTimes(1);
    expect(bankSpy).toHaveBeenCalledWith(2);
    expect(dropSpy).toHaveBeenCalledTimes(1);

    unsubscribe();

    bus.emit('special:hook', { id: 3, kind: 'deadwood', x: 0, y: 0 });
    bus.emit('deadwood:snap', { id: 3, x: 0, y: 0, holding: false });
    bus.emit('spring:launch', { id: 1, x: 0, y: 0, speed: 700 });
    bus.emit('rod:charged', { id: 2, x: 0, y: 0 });
    bus.emit('rod:strike', { id: 2, x: 0, y: 0 });
    bus.emit('rod:discharge', { id: 2, x: 0, y: 0, energy: 50 });
    bus.emit('combo:link', { kind: 'dash', links: 5, multiplier: 2, points: 50 });
    bus.emit('combo:bank', { links: 5, multiplier: 2, score: 100, total: 180 });
    bus.emit('combo:drop', { links: 2, multiplier: 1, reason: 'stun' });

    expect(creakSpy).toHaveBeenCalledTimes(1);
    expect(snapSpy).toHaveBeenCalledTimes(1);
    expect(springSpy).toHaveBeenCalledTimes(1);
    expect(chargedSpy).toHaveBeenCalledTimes(1);
    expect(zapSpy).toHaveBeenCalledTimes(1);
    expect(dischargeSpy).toHaveBeenCalledTimes(1);
    expect(linkSpy).toHaveBeenCalledTimes(1);
    expect(bankSpy).toHaveBeenCalledTimes(1);
    expect(dropSpy).toHaveBeenCalledTimes(1);
  });

  it('throttles playComboLink by minInterval and rises in frequency with links', () => {
    const fake = fakeContext('running');
    const config = makeConfig();
    const synth = new SoundSynthesizer(config, () => fake.ctx);
    synth.unlock();

    const graph = fake.nodes.length;
    synth.playComboLink(1);
    const oneNote = fake.nodes.length - graph;
    expect(oneNote).toBeGreaterThan(0);

    // Same timestamp: throttled by minInterval.
    synth.playComboLink(2);
    synth.playComboLink(3);
    expect(fake.nodes.length - graph).toBe(oneNote);

    const carrierFreqs: number[] = [fake.oscFreqs[0][0]];
    const step = config.comboLink.minInterval + 0.05;
    for (let links = 2; links <= 7; links++) {
      (fake.ctx as unknown as { currentTime: number }).currentTime += step;
      const beforeOsc = fake.oscFreqs.length;
      synth.playComboLink(links);
      expect(fake.oscFreqs.length).toBeGreaterThan(beforeOsc);
      carrierFreqs.push(fake.oscFreqs[beforeOsc][0]);
    }

    for (let i = 1; i < carrierFreqs.length; i++) {
      expect(carrierFreqs[i]).toBeGreaterThan(carrierFreqs[i - 1]);
    }
  });

  it('does not throw with extreme config values (0, negative, NaN)', () => {
    const newSections = [
      'deadwoodCreak',
      'deadwoodSnap',
      'springLaunch',
      'rodCharged',
      'rodZap',
      'rodDischarge',
      'comboLink',
      'comboBank',
      'comboDrop',
    ] as const;

    const fillExtreme = (cfg: AudioConfig, value: number, keepGainsPositive: boolean): void => {
      for (const section of newSections) {
        const record = cfg[section] as Record<string, number | number[]>;
        for (const key of Object.keys(record)) {
          const current = record[key];
          if (Array.isArray(current)) {
            record[key] = current.map(() => value);
          } else if (keepGainsPositive && key.toLowerCase().includes('gain')) {
            record[key] = 0.2;
          } else {
            record[key] = value;
          }
        }
      }
    };

    const extremeValues = [0, -10, Number.NaN];
    for (const val of extremeValues) {
      for (const keepGainsPositive of [false, true]) {
        const fake = fakeContext('running');
        const cfg = makeConfig((c) => fillExtreme(c, val, keepGainsPositive));
        const synth = new SoundSynthesizer(cfg, () => fake.ctx);
        synth.unlock();
        expect(() => {
          synth.playDeadwoodCreak();
          synth.playDeadwoodSnap(false);
          synth.playDeadwoodSnap(true);
          synth.playSpringLaunch(val);
          synth.playRodCharged();
          synth.playRodZap();
          synth.playRodDischarge();
          synth.playComboLink(val);
          synth.playComboBank(val);
          synth.playComboDrop();
        }).not.toThrow();
      }
    }
  });
});

describe('survival, hazard, buff and defeat voices', () => {
  interface TrackedNode {
    kind: string;
    disconnected: boolean;
  }

  interface TrackedSource extends TrackedNode {
    started: boolean;
    stopped: boolean;
    end: () => void;
  }

  /** AudioContext stand-in that tracks node creation, source starts and onended cleanup. */
  function trackingContext(state: AudioContextState) {
    const nodes: TrackedNode[] = [];
    const sources: TrackedSource[] = [];
    const oscFreqs: number[][] = [];

    const param = (recordSet?: number[]) => {
      const p = {
        value: 0,
        setValueAtTime: (value: number, startTime: number) => {
          if (!Number.isFinite(value) || !Number.isFinite(startTime) || startTime < 0) {
            throw new RangeError(`Invalid setValueAtTime(${value}, ${startTime})`);
          }
          recordSet?.push(value);
          return p;
        },
        setTargetAtTime: (target: number, startTime: number, timeConstant: number) => {
          if (
            !Number.isFinite(target) ||
            !Number.isFinite(startTime) ||
            !Number.isFinite(timeConstant) ||
            timeConstant <= 0
          ) {
            throw new RangeError(`Invalid setTargetAtTime(${target}, ${startTime}, ${timeConstant})`);
          }
          return p;
        },
        exponentialRampToValueAtTime: (value: number, endTime: number) => {
          if (!Number.isFinite(value) || value <= 0 || !Number.isFinite(endTime) || endTime < 0) {
            throw new RangeError(`Invalid exponentialRampToValueAtTime(${value}, ${endTime})`);
          }
          return p;
        },
        linearRampToValueAtTime: () => p,
        cancelScheduledValues: () => p,
      };
      return p;
    };

    const makeNode = (kind: string, extra: object = {}) => {
      const record: TrackedNode = { kind, disconnected: false };
      nodes.push(record);
      return {
        connect: () => undefined,
        disconnect: () => {
          record.disconnected = true;
        },
        ...extra,
      };
    };

    const makeSource = (kind: string, extra: object = {}) => {
      let onendedHandler: (() => void) | null = null;
      const record: TrackedSource = {
        kind,
        disconnected: false,
        started: false,
        stopped: false,
        end: () => {
          onendedHandler?.();
        },
      };
      nodes.push(record);
      sources.push(record);
      return {
        connect: () => undefined,
        disconnect: () => {
          record.disconnected = true;
        },
        start: (when?: number, offset?: number) => {
          if (when !== undefined && (!Number.isFinite(when) || when < 0)) {
            throw new RangeError(`Invalid start when(${when})`);
          }
          if (offset !== undefined && (!Number.isFinite(offset) || offset < 0)) {
            throw new RangeError(`Invalid start offset(${offset})`);
          }
          record.started = true;
        },
        stop: (when?: number) => {
          if (when !== undefined && (!Number.isFinite(when) || when < 0)) {
            throw new RangeError(`Invalid stop when(${when})`);
          }
          record.stopped = true;
        },
        get onended() {
          return onendedHandler;
        },
        set onended(fn: (() => void) | null) {
          onendedHandler = fn;
        },
        ...extra,
      };
    };

    const ctx = {
      state,
      currentTime: 0,
      sampleRate: 8000,
      destination: {},
      resume: () => Promise.resolve(),
      createGain: () => makeNode('gain', { gain: param() }),
      createBiquadFilter: () =>
        makeNode('filter', { type: 'lowpass', frequency: param(), Q: param() }),
      createOscillator: () => {
        const freqs: number[] = [];
        oscFreqs.push(freqs);
        return makeSource('osc', { type: 'sine', frequency: param(freqs) });
      },
      createStereoPanner: () => makeNode('pan', { pan: param() }),
      createBufferSource: () => makeSource('source', { buffer: null, loop: false }),
      createBuffer: (_channels: number, length: number, rate: number) => ({
        duration: length / rate,
        getChannelData: () => new Float32Array(length),
      }),
    };

    return {
      ctx: ctx as unknown as AudioContext,
      nodes,
      sources,
      oscFreqs,
      advanceTime: (dt: number) => {
        ctx.currentTime += dt;
      },
    };
  }

  const allSurvivalVoices: Array<[string, (synth: SoundSynthesizer) => void]> = [
    ['playHurt', (s) => s.playHurt(0.5)],
    ['playShieldBreak', (s) => s.playShieldBreak()],
    ['playSlip', (s) => s.playSlip()],
    ['playLeechCling', (s) => s.playLeechCling()],
    ['playLeechShake', (s) => s.playLeechShake()],
    ['playRockWarn', (s) => s.playRockWarn()],
    ['playRockImpact', (s) => s.playRockImpact(0.8)],
    ['playBuff', (s) => s.playBuff(0)],
    ['playBuffEnd', (s) => s.playBuffEnd()],
    ['playStreamEnter', (s) => s.playStreamEnter()],
    ['playDefeat', (s) => s.playDefeat()],
    ['playPotion', (s) => s.playPotion()],
  ];

  it('does nothing before unlock and while suspended for every survival sound', () => {
    const createContext = vi.fn(() => null);
    const ununlocked = new SoundSynthesizer(makeConfig(), createContext);
    for (const [, play] of allSurvivalVoices) {
      expect(() => play(ununlocked)).not.toThrow();
    }
    expect(createContext).not.toHaveBeenCalled();

    const suspended = trackingContext('suspended');
    const suspendedSynth = new SoundSynthesizer(makeConfig(), () => suspended.ctx);
    suspendedSynth.unlock();
    const baseNodes = suspended.nodes.length;
    const baseSources = suspended.sources.length;
    for (const [, play] of allSurvivalVoices) {
      play(suspendedSynth);
    }
    expect(suspended.nodes.length).toBe(baseNodes);
    expect(suspended.sources.length).toBe(baseSources);
  });

  it('starts at least one source after unlock and disconnects every node on ended for each sound', () => {
    const fake = trackingContext('running');
    const synth = new SoundSynthesizer(makeConfig(), () => fake.ctx);
    synth.unlock();

    for (const [name, play] of allSurvivalVoices) {
      const beforeNodes = fake.nodes.length;
      const beforeSources = fake.sources.length;
      play(synth);

      const createdNodes = fake.nodes.slice(beforeNodes);
      const createdSources = fake.sources.slice(beforeSources);
      expect(createdSources.length, `${name} should create at least one source`).toBeGreaterThan(0);
      for (const source of createdSources) {
        expect(source.started, `${name} source should start`).toBe(true);
        expect(source.stopped, `${name} source should schedule stop`).toBe(true);
      }

      for (const source of createdSources) {
        source.end();
      }
      for (const node of createdNodes) {
        expect(node.disconnected, `${name} ${node.kind} node should disconnect on ended`).toBe(true);
      }
    }
  });

  it('scales playHurt lower in pitch for larger hit-point shares', () => {
    const fake = trackingContext('running');
    const synth = new SoundSynthesizer(makeConfig(), () => fake.ctx);
    synth.unlock();

    const smallIdx = fake.oscFreqs.length;
    synth.playHurt(0.1);
    const smallStartFreq = fake.oscFreqs[smallIdx][0];

    const largeIdx = fake.oscFreqs.length;
    synth.playHurt(0.95);
    const largeStartFreq = fake.oscFreqs[largeIdx][0];

    expect(largeStartFreq).toBeLessThan(smallStartFreq);
  });

  it('makes no sound for playRockImpact(0) or non-positive/NaN nearness, and plays when positive', () => {
    const fake = trackingContext('running');
    const synth = new SoundSynthesizer(makeConfig(), () => fake.ctx);
    synth.unlock();

    const baseNodes = fake.nodes.length;
    const baseSources = fake.sources.length;
    synth.playRockImpact(0);
    synth.playRockImpact(-0.5);
    synth.playRockImpact(Number.NaN);
    synth.playRockImpact(Number.NEGATIVE_INFINITY);
    expect(fake.nodes.length).toBe(baseNodes);
    expect(fake.sources.length).toBe(baseSources);

    synth.playRockImpact(0.6);
    expect(fake.sources.length).toBeGreaterThan(baseSources);
  });

  it('wraps playBuff index across the scale and survives negative and NaN indices', () => {
    const fake = trackingContext('running');
    const config = makeConfig();
    const synth = new SoundSynthesizer(config, () => fake.ctx);
    synth.unlock();

    const scaleLen = config.buff.scaleSemitones.length;
    const rootFreqFor = (index: number): number => {
      const before = fake.oscFreqs.length;
      synth.playBuff(index);
      expect(fake.oscFreqs.length).toBeGreaterThan(before);
      return fake.oscFreqs[before][0];
    };

    const atZero = rootFreqFor(0);
    const atOne = rootFreqFor(1);
    const atWrapped = rootFreqFor(scaleLen);
    const atLast = rootFreqFor(scaleLen - 1);
    const atMinusOne = rootFreqFor(-1);
    const atNaN = rootFreqFor(Number.NaN);

    expect(atOne).toBeGreaterThan(atZero);
    expect(atWrapped).toBeCloseTo(atZero, 10);
    expect(atMinusOne).toBeCloseTo(atLast, 10);
    expect(atNaN).toBeCloseTo(atZero, 10);
  });

  it('gulps a potion as often as set, each gulp higher than the last, and never without end', () => {
    const gulps = (count: number) => {
      const fake = trackingContext('running');
      const synth = new SoundSynthesizer(makeConfig((c) => (c.potion.gulpCount = count)), () => fake.ctx);
      synth.unlock();
      const before = fake.oscFreqs.length;
      synth.playPotion();
      return fake.oscFreqs.slice(before).map((f) => f[0]);
    };
    const [none, three] = [gulps(0), gulps(3)];
    expect(three.length).toBe(none.length + 3);
    expect(three[1]).toBeGreaterThan(three[0]);
    expect(three[2]).toBeGreaterThan(three[1]);
    expect(gulps(1e6).length).toBeLessThan(none.length + 20);
  });

  it('honours minInterval in playStreamEnter', () => {
    const fake = trackingContext('running');
    const config = makeConfig();
    const synth = new SoundSynthesizer(config, () => fake.ctx);
    synth.unlock();

    const beforeFirst = fake.sources.length;
    synth.playStreamEnter();
    const afterFirst = fake.sources.length;
    expect(afterFirst).toBeGreaterThan(beforeFirst);

    // Within minInterval: suppressed.
    fake.advanceTime(config.streamEnter.minInterval * 0.5);
    synth.playStreamEnter();
    expect(fake.sources.length).toBe(afterFirst);

    // Past minInterval: plays again.
    fake.advanceTime(config.streamEnter.minInterval);
    synth.playStreamEnter();
    expect(fake.sources.length).toBeGreaterThan(afterFirst);
  });

  it('never throws with hostile config values, hostile arguments or oversized arrays', () => {
    const survivalSections = [
      'hurt',
      'shieldBreak',
      'slip',
      'leechCling',
      'leechShake',
      'rockWarn',
      'rockImpact',
      'buff',
      'buffEnd',
      'streamEnter',
      'defeat',
    ] as const;

    const fillHostile = (cfg: AudioConfig, value: number, keepGainsPositive: boolean): void => {
      for (const section of survivalSections) {
        const record = cfg[section] as Record<string, number | number[]>;
        for (const key of Object.keys(record)) {
          const current = record[key];
          if (Array.isArray(current)) {
            record[key] = current.map(() => value);
          } else if (keepGainsPositive && key.toLowerCase().includes('gain')) {
            record[key] = 0.2;
          } else {
            record[key] = value;
          }
        }
      }
    };

    const hostileValues = [
      0,
      -10,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      1e308,
    ];

    for (const val of hostileValues) {
      for (const keepGainsPositive of [false, true]) {
        const fake = trackingContext('running');
        const cfg = makeConfig((c) => fillHostile(c, val, keepGainsPositive));
        const synth = new SoundSynthesizer(cfg, () => fake.ctx);
        synth.unlock();
        expect(() => {
          synth.playHurt(val);
          synth.playShieldBreak();
          synth.playSlip();
          synth.playLeechCling();
          synth.playLeechShake();
          synth.playRockWarn();
          synth.playRockImpact(val);
          synth.playBuff(val);
          synth.playBuffEnd();
          synth.playStreamEnter();
          synth.playDefeat();
          synth.playPotion();
        }).not.toThrow();
      }
    }

    // Empty arrays and oversized arrays are safe and capped.
    const emptyFake = trackingContext('running');
    const emptyCfg = makeConfig((c) => {
      c.rockWarn.tickDelays = [];
      c.rockWarn.tickFrequencies = [];
      c.buff.scaleSemitones = [];
      c.defeat.chordSemitones = [];
    });
    const emptySynth = new SoundSynthesizer(emptyCfg, () => emptyFake.ctx);
    emptySynth.unlock();
    expect(() => {
      emptySynth.playRockWarn();
      emptySynth.playBuff(2);
      emptySynth.playDefeat();
    }).not.toThrow();

    const hugeFake = trackingContext('running');
    const hugeCfg = makeConfig((c) => {
      c.rockWarn.tickDelays = Array.from({ length: 100 }, (_, i) => i * 0.05);
      c.rockWarn.tickFrequencies = Array.from({ length: 100 }, () => 1500);
      c.defeat.chordSemitones = Array.from({ length: 100 }, (_, i) => i);
    });
    const hugeSynth = new SoundSynthesizer(hugeCfg, () => hugeFake.ctx);
    hugeSynth.unlock();

    const beforeWarn = hugeFake.sources.length;
    hugeSynth.playRockWarn();
    expect(hugeFake.sources.length - beforeWarn).toBeLessThanOrEqual(16);

    const beforeDefeat = hugeFake.sources.length;
    hugeSynth.playDefeat();
    // At most 16 FM bells (carrier + modulator each) plus 1 noise swell.
    expect(hugeFake.sources.length - beforeDefeat).toBeLessThanOrEqual(33);
  });
});
