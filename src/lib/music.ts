export const MIN_NOTE = 36; // C2
export const MAX_NOTE = 96; // C7

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export const noteName = (m: number) => NOTE_NAMES[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1);
export const isBlack = (m: number) => [1, 3, 6, 8, 10].includes(((m % 12) + 12) % 12);
export const midiToFreq = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

/** Раскладка по умолчанию: физические клавиши (KeyboardEvent.code) -> MIDI-нота */
export const DEFAULT_BINDINGS: Record<string, number> = {
  // нижний ряд: C3..B3
  KeyZ: 48,
  KeyS: 49,
  KeyX: 50,
  KeyD: 51,
  KeyC: 52,
  KeyV: 53,
  KeyG: 54,
  KeyB: 55,
  KeyH: 56,
  KeyN: 57,
  KeyJ: 58,
  KeyM: 59,
  // верхний ряд: C4..E5
  KeyQ: 60,
  Digit2: 61,
  KeyW: 62,
  Digit3: 63,
  KeyE: 64,
  KeyR: 65,
  Digit5: 66,
  KeyT: 67,
  Digit6: 68,
  KeyY: 69,
  Digit7: 70,
  KeyU: 71,
  KeyI: 72,
  Digit9: 73,
  KeyO: 74,
  Digit0: 75,
  KeyP: 76,
};

const SPECIAL_LABELS: Record<string, string> = {
  Comma: ',',
  Period: '.',
  Semicolon: ';',
  Slash: '/',
  Quote: "'",
  BracketLeft: '[',
  BracketRight: ']',
  Minus: '-',
  Equal: '=',
  Backquote: '`',
  Backslash: '\\',
  IntlBackslash: '<',
  Enter: '↵',
  Backspace: '⌫',
  ArrowLeft: '←',
  ArrowRight: '→',
  ArrowUp: '↑',
  ArrowDown: '↓',
  NumpadAdd: 'N+',
  NumpadSubtract: 'N-',
  NumpadMultiply: 'N*',
  NumpadDivide: 'N/',
  NumpadDecimal: 'N.',
  NumpadEnter: 'N↵',
  Insert: 'Ins',
  Home: 'Hm',
  End: 'End',
  PageUp: 'PgU',
  PageDown: 'PgD',
};

export function codeLabel(code: string): string {
  if (SPECIAL_LABELS[code]) return SPECIAL_LABELS[code];
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return 'N' + code.slice(6);
  return code;
}

export function isReservedCode(code: string): boolean {
  return (
    code === 'Escape' ||
    code === 'Space' ||
    code === 'Tab' ||
    code === 'CapsLock' ||
    code === 'ContextMenu' ||
    /^F\d+$/.test(code) ||
    /^(Shift|Control|Alt|Meta|OS)(Left|Right)?$/.test(code)
  );
}

export const MAX_RECORD_SECONDS = 600;

export function fmtTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}
