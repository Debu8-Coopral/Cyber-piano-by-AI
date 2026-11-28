import { midiToFreq } from './music';

export type InstrumentId = 'grand' | 'epiano' | 'synth' | 'organ' | 'bell' | 'chip';

export const INSTRUMENTS: { id: InstrumentId; name: string; hud: string }[] = [
  { id: 'grand', name: 'Рояль', hud: 'GRAND' },
  { id: 'epiano', name: 'Электропиано', hud: 'E-PIANO' },
  { id: 'synth', name: 'Кибер-синт', hud: 'CYBER SYNTH' },
  { id: 'organ', name: 'Орган', hud: 'ORGAN' },
  { id: 'bell', name: 'Колокольчики', hud: 'BELLS' },
  { id: 'chip', name: '8-бит', hud: '8-BIT' },
];

interface Voice {
  release(): void;
  kill(): void;
}

export class AudioEngine {
  ctx: AudioContext;
  instrument: InstrumentId = 'grand';
  streamDest: MediaStreamAudioDestinationNode;
  analyser: AnalyserNode;
  spectrum: Uint8Array<ArrayBuffer>;

  private bus: GainNode;
  private master: GainNode;
  private wet: GainNode;
  private dry: GainNode;
  private active = new Map<number, Voice>();
  private pedalHeld = new Set<Voice>();
  private all: Voice[] = [];
  sustain = false;

  constructor() {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.ctx = new AC({ latencyHint: 'interactive' });
    const ctx = this.ctx;

    this.bus = ctx.createGain();
    this.dry = ctx.createGain();
    this.wet = ctx.createGain();
    this.master = ctx.createGain();
    this.master.gain.value = 0.8;
    this.wet.gain.value = 0.25;

    const conv = ctx.createConvolver();
    conv.buffer = this.makeImpulse(2.4);

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 20;
    comp.ratio.value = 6;
    comp.attack.value = 0.004;
    comp.release.value = 0.2;

    this.bus.connect(this.dry).connect(this.master);
    this.bus.connect(conv).connect(this.wet).connect(this.master);
    this.master.connect(comp);
    comp.connect(ctx.destination);

    this.streamDest = ctx.createMediaStreamDestination();
    comp.connect(this.streamDest);

    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 256;
    this.analyser.smoothingTimeConstant = 0.8;
    comp.connect(this.analyser);
    this.spectrum = new Uint8Array(this.analyser.frequencyBinCount);
  }

  private makeImpulse(seconds: number) {
    const rate = this.ctx.sampleRate;
    const len = Math.floor(rate * seconds);
    const buf = this.ctx.createBuffer(2, len, rate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < len; i++) {
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
      }
    }
    return buf;
  }

  resume() {
    if (this.ctx.state !== 'running') void this.ctx.resume();
  }

  setVolume(v: number) {
    this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.02);
  }

  setReverb(v: number) {
    this.wet.gain.setTargetAtTime(v * 0.8, this.ctx.currentTime, 0.02);
  }

  getSpectrum() {
    this.analyser.getByteFrequencyData(this.spectrum);
    return this.spectrum;
  }

  noteOn(midi: number, vel = 0.8) {
    this.resume();
    const prev = this.active.get(midi);
    if (prev) {
      this.pedalHeld.delete(prev);
      prev.release();
    }
    const v = this.build(midi, Math.max(0.15, Math.min(1, vel)));
    this.active.set(midi, v);
    this.all.push(v);
    if (this.all.length > 72) {
      const old = this.all.shift();
      old?.kill();
    }
  }

  noteOff(midi: number) {
    const v = this.active.get(midi);
    if (!v) return;
    this.active.delete(midi);
    if (this.sustain) this.pedalHeld.add(v);
    else v.release();
  }

  setSustain(on: boolean) {
    this.sustain = on;
    if (!on) {
      this.pedalHeld.forEach((v) => v.release());
      this.pedalHeld.clear();
    }
  }

  releaseAll() {
    this.sustain = false;
    this.active.forEach((v) => v.release());
    this.active.clear();
    this.pedalHeld.forEach((v) => v.release());
    this.pedalHeld.clear();
  }

  // ---------------------------------------------------------------- голоса
  private build(midi: number, vel: number): Voice {
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const f = midiToFreq(midi);
    const pitch = Math.min(1, Math.max(0, (midi - 36) / 60));

    const env = ctx.createGain();
    env.gain.value = 0;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 20000;
    filter.connect(env);
    env.connect(this.bus);

    const sources: AudioScheduledSourceNode[] = [];
    const nodes: AudioNode[] = [env, filter];
    let relTau = 0.2;

    const osc = (type: OscillatorType, freq: number, detune = 0, dest: AudioNode = filter) => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = freq;
      o.detune.value = detune;
      o.connect(dest);
      o.start(t);
      sources.push(o);
      nodes.push(o);
      return o;
    };

    const peak = (p: number) => {
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(p, t + 0.004);
    };

    switch (this.instrument) {
      case 'grand': {
        const partials = [1, 2, 3, 4, 5, 6, 8];
        const gains = [1, 0.55, 0.3, 0.2, 0.1, 0.06, 0.03];
        const base = 3.2 - pitch * 2.3;
        partials.forEach((k, i) => {
          const pg = ctx.createGain();
          const g = gains[i] * (k > 3 ? 0.5 + vel * 0.5 : 1);
          pg.gain.setValueAtTime(g, t);
          pg.gain.setTargetAtTime(0, t + 0.02, base / (1 + 0.7 * (k - 1)));
          pg.connect(filter);
          nodes.push(pg);
          osc('sine', f * k * (1 + 0.0002 * k * k), 0, pg);
          if (k <= 2) osc('sine', f * k, 3, pg);
        });
        filter.frequency.setValueAtTime(Math.min(16000, f * 9 + 1500 + vel * 3000), t);
        filter.frequency.setTargetAtTime(f * 2.5 + 600, t, 1.2);
        peak(0.2 * vel + 0.04);
        relTau = 0.09 + (1 - pitch) * 0.12;
        break;
      }
      case 'epiano': {
        const car = osc('sine', f);
        const mod = ctx.createOscillator();
        mod.frequency.value = f;
        const mg = ctx.createGain();
        mg.gain.setValueAtTime(f * (1 + vel * 2.2), t);
        mg.gain.setTargetAtTime(f * 0.15, t, 0.5);
        mod.connect(mg).connect(car.frequency);
        mod.start(t);
        sources.push(mod);
        nodes.push(mod, mg);
        // «тайн» — металлический удар
        const tine = ctx.createOscillator();
        tine.frequency.value = f * 14;
        const tg = ctx.createGain();
        tg.gain.setValueAtTime(f * 0.6 * vel, t);
        tg.gain.setTargetAtTime(0, t, 0.03);
        tine.connect(tg).connect(car.frequency);
        tine.start(t);
        sources.push(tine);
        nodes.push(tine, tg);
        peak(0.28 * vel + 0.05);
        env.gain.setTargetAtTime((0.28 * vel + 0.05) * 0.3, t + 0.01, 1.6);
        relTau = 0.15;
        break;
      }
      case 'synth': {
        osc('sawtooth', f, -9);
        osc('sawtooth', f, 9);
        osc('square', f / 2, 0);
        filter.Q.value = 6;
        filter.frequency.setValueAtTime(Math.min(16000, f * 10 + 1000), t);
        filter.frequency.setTargetAtTime(f * 2.2 + 400, t + 0.02, 0.25);
        peak(0.14 * vel + 0.03);
        env.gain.setTargetAtTime((0.14 * vel + 0.03) * 0.75, t + 0.01, 0.2);
        relTau = 0.25;
        break;
      }
      case 'organ': {
        const harm = [1, 2, 3, 4, 6, 8];
        const gs = [1, 0.8, 0.5, 0.4, 0.25, 0.15];
        harm.forEach((k, i) => {
          const g = ctx.createGain();
          g.gain.value = gs[i] * 0.5;
          g.connect(filter);
          nodes.push(g);
          osc('sine', f * k, 0, g);
        });
        env.gain.setValueAtTime(0, t);
        env.gain.linearRampToValueAtTime(0.16 * (0.5 + vel * 0.5), t + 0.012);
        relTau = 0.05;
        break;
      }
      case 'bell': {
        const car = osc('sine', f);
        osc('sine', f * 2, 0);
        const mod = ctx.createOscillator();
        mod.frequency.value = f * 3.51;
        const mg = ctx.createGain();
        mg.gain.setValueAtTime(f * 2.6 * vel, t);
        mg.gain.setTargetAtTime(0, t, 0.9);
        mod.connect(mg).connect(car.frequency);
        mod.start(t);
        sources.push(mod);
        nodes.push(mod, mg);
        const p = 0.22 * vel + 0.04;
        peak(p);
        env.gain.setTargetAtTime(0, t + 0.01, 1.8);
        relTau = 0.4;
        break;
      }
      case 'chip': {
        osc('square', f);
        osc('square', f * 2, 4);
        const p = 0.1 * (0.5 + vel * 0.5);
        env.gain.setValueAtTime(0, t);
        env.gain.linearRampToValueAtTime(p, t + 0.002);
        env.gain.setTargetAtTime(p * 0.65, t + 0.01, 0.12);
        relTau = 0.04;
        break;
      }
    }

    let done = false;
    const cleanup = () => {
      if (done) return;
      done = true;
      nodes.forEach((n) => {
        try {
          n.disconnect();
        } catch {
          /* ignore */
        }
      });
      const i = this.all.indexOf(voice);
      if (i >= 0) this.all.splice(i, 1);
      this.pedalHeld.delete(voice);
    };
    sources[0].onended = cleanup;

    const stopAll = (when: number) => {
      sources.forEach((s) => {
        try {
          s.stop(when);
        } catch {
          /* ignore */
        }
      });
    };

    const voice: Voice = {
      release: () => {
        if (done) return;
        const now = ctx.currentTime;
        const g = env.gain as AudioParam & { cancelAndHoldAtTime?: (t: number) => void };
        if (g.cancelAndHoldAtTime) g.cancelAndHoldAtTime(now);
        else {
          const cur = g.value;
          g.cancelScheduledValues(now);
          g.setValueAtTime(cur, now);
        }
        g.setTargetAtTime(0, now, relTau);
        stopAll(now + relTau * 8 + 0.05);
      },
      kill: () => {
        if (done) return;
        const now = ctx.currentTime;
        env.gain.cancelScheduledValues(now);
        env.gain.setTargetAtTime(0, now, 0.01);
        stopAll(now + 0.1);
      },
    };
    return voice;
  }
}
