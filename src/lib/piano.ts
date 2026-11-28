import { AudioEngine } from './audio';
import { KEY_BY_MIDI, KB_Y } from './layout';
import { DEFAULT_BINDINGS, MAX_NOTE, MIN_NOTE, isReservedCode } from './music';

export interface Bar {
  midi: number;
  start: number;
  end: number | null;
  vel: number;
}

export interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  hue: number;
}

const LS_KEY = 'cyberpiano.bindings.v1';

export const nowSec = () => performance.now() / 1000;

export class Piano {
  engine = new AudioEngine();

  bindings: Record<string, number> = { ...DEFAULT_BINDINGS };
  shift = 0; // в октавах
  held = new Map<number, Set<string>>();
  private sourceNote = new Map<string, number>();

  bars: Bar[] = [];
  private openBars = new Map<number, Bar>();
  sparks: Spark[] = [];
  glow = new Map<number, number>();

  bind = { active: false, selected: null as number | null };
  rec = { active: false, startedAt: 0 };

  onChange: () => void = () => {};

  constructor() {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') this.bindings = parsed;
      }
    } catch {
      /* ignore */
    }
  }

  private save() {
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(this.bindings));
    } catch {
      /* ignore */
    }
  }

  get shiftSemis() {
    return this.shift * 12;
  }

  /** Обратная карта: отображаемая нота -> код клавиши */
  labelMap(): Map<number, string> {
    const m = new Map<number, string>();
    for (const [code, note] of Object.entries(this.bindings)) {
      m.set(note + this.shiftSemis, code);
    }
    return m;
  }

  isPressed(midi: number) {
    return (this.held.get(midi)?.size ?? 0) > 0;
  }

  // ------------------------------------------------------------ нажатия
  press(midi: number, source: string, vel = 0.8) {
    if (this.sourceNote.has(source)) return;
    this.sourceNote.set(source, midi);
    let set = this.held.get(midi);
    if (!set) {
      set = new Set();
      this.held.set(midi, set);
    }
    const first = set.size === 0;
    set.add(source);
    if (!first) return;

    this.engine.noteOn(midi, vel);
    const now = nowSec();
    const bar: Bar = { midi, start: now, end: null, vel };
    this.bars.push(bar);
    this.openBars.set(midi, bar);

    const k = KEY_BY_MIDI.get(midi);
    if (k) {
      const cx = k.x + k.w / 2;
      const hue = 180 + ((midi - MIN_NOTE) / (MAX_NOTE - MIN_NOTE)) * 150;
      for (let i = 0; i < 7; i++) {
        this.sparks.push({
          x: cx + (Math.random() - 0.5) * k.w * 0.6,
          y: KB_Y,
          vx: (Math.random() - 0.5) * 90,
          vy: -(40 + Math.random() * 150),
          life: 0,
          max: 0.5 + Math.random() * 0.5,
          hue,
        });
      }
    }
  }

  release(source: string) {
    const midi = this.sourceNote.get(source);
    if (midi === undefined) return;
    this.sourceNote.delete(source);
    const set = this.held.get(midi);
    if (!set) return;
    set.delete(source);
    if (set.size > 0) return;
    this.held.delete(midi);
    this.engine.noteOff(midi);
    const bar = this.openBars.get(midi);
    if (bar) {
      bar.end = nowSec();
      this.openBars.delete(midi);
    }
  }

  releaseAll() {
    [...this.sourceNote.keys()].forEach((s) => this.release(s));
    this.engine.releaseAll();
  }

  setSustain(on: boolean) {
    if (this.engine.sustain === on) return;
    this.engine.setSustain(on);
    this.onChange();
  }

  // ------------------------------------------------------------ клавиатура
  /** true — событие обработано (нужен preventDefault) */
  keyDown(code: string, repeat: boolean): boolean {
    this.engine.resume();
    if (code === 'Space') {
      this.setSustain(true);
      return true;
    }
    if (this.bind.active) {
      if (code === 'Escape') {
        if (this.bind.selected !== null) this.bind.selected = null;
        else this.bind.active = false;
        this.onChange();
        return true;
      }
      const sel = this.bind.selected;
      if (sel !== null) {
        if (code === 'Backspace' || code === 'Delete') {
          this.unbindNote(sel);
          return true;
        }
        if (isReservedCode(code)) return false;
        if (!repeat) this.assign(code, sel);
        return true;
      }
    }
    const base = this.bindings[code];
    if (base === undefined) return false;
    if (!repeat) this.press(base + this.shiftSemis, 'kb:' + code);
    return true;
  }

  keyUp(code: string): boolean {
    if (code === 'Space') {
      this.setSustain(false);
      return true;
    }
    if (this.sourceNote.has('kb:' + code)) {
      this.release('kb:' + code);
      return true;
    }
    return code in this.bindings;
  }

  // ------------------------------------------------------------ бинды
  setBindMode(on: boolean) {
    this.bind.active = on;
    this.bind.selected = null;
    this.releaseAll();
    this.onChange();
  }

  selectBindNote(midi: number) {
    this.bind.selected = midi;
    this.onChange();
  }

  private assign(code: string, displayed: number) {
    const stored = displayed - this.shiftSemis;
    // одна нота — одна клавиша
    for (const [c, n] of Object.entries(this.bindings)) {
      if (n === stored) delete this.bindings[c];
    }
    this.bindings[code] = stored;
    this.save();

    // подтверждающий звук
    const src = 'preview:' + displayed;
    this.press(displayed, src, 0.7);
    window.setTimeout(() => this.release(src), 180);

    this.bind.selected = displayed < MAX_NOTE ? displayed + 1 : displayed;
    this.onChange();
  }

  private unbindNote(displayed: number) {
    const stored = displayed - this.shiftSemis;
    for (const [c, n] of Object.entries(this.bindings)) {
      if (n === stored) delete this.bindings[c];
    }
    this.save();
    this.onChange();
  }

  resetBindings() {
    this.bindings = { ...DEFAULT_BINDINGS };
    this.save();
    this.onChange();
  }

  clearBindings() {
    this.bindings = {};
    this.save();
    this.onChange();
  }

  setShift(s: number) {
    this.releaseAll();
    this.shift = Math.max(-2, Math.min(2, s));
    this.onChange();
  }

  // ------------------------------------------------------------ обновление
  update(dt: number) {
    const now = nowSec();
    // свечение клавиш
    for (let m = MIN_NOTE; m <= MAX_NOTE; m++) {
      const cur = this.glow.get(m) ?? 0;
      const target = this.isPressed(m) ? 1 : 0;
      const next = target > cur ? Math.min(1, cur + dt * 14) : cur * Math.exp(-dt * 5);
      if (next < 0.01 && target === 0) this.glow.delete(m);
      else this.glow.set(m, next);
    }
    // искры
    for (const s of this.sparks) {
      s.life += dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.vy += 120 * dt;
    }
    this.sparks = this.sparks.filter((s) => s.life < s.max);
    // убрать улетевшие ноты
    this.bars = this.bars.filter((b) => b.end === null || KB_Y - (now - b.end) * 150 > 40);
  }
}
