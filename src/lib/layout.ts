import { MAX_NOTE, MIN_NOTE, isBlack } from './music';

export const W = 1280;
export const H = 720;
export const HUD_H = 64;
export const KB_Y = 470;
export const KB_H = H - KB_Y;
export const FALL_SPEED = 150; // пикселей в секунду

export interface KeyRect {
  midi: number;
  x: number;
  y: number;
  w: number;
  h: number;
  black: boolean;
}

let whiteCount = 0;
for (let m = MIN_NOTE; m <= MAX_NOTE; m++) if (!isBlack(m)) whiteCount++;

export const WHITE_W = W / whiteCount;
export const BLACK_W = WHITE_W * 0.6;
export const BLACK_H = KB_H * 0.6;

export const KEYS: KeyRect[] = [];
export const KEY_BY_MIDI = new Map<number, KeyRect>();

(() => {
  let wi = 0;
  for (let m = MIN_NOTE; m <= MAX_NOTE; m++) {
    let k: KeyRect;
    if (!isBlack(m)) {
      k = { midi: m, x: wi * WHITE_W, y: KB_Y, w: WHITE_W, h: KB_H, black: false };
      wi++;
    } else {
      k = { midi: m, x: wi * WHITE_W - BLACK_W / 2, y: KB_Y, w: BLACK_W, h: BLACK_H, black: true };
    }
    KEYS.push(k);
    KEY_BY_MIDI.set(m, k);
  }
})();

export const WHITE_KEYS = KEYS.filter((k) => !k.black);
export const BLACK_KEYS = KEYS.filter((k) => k.black);

/** Какая клавиша под точкой (в координатах canvas 1280x720) */
export function hitTest(x: number, y: number): { midi: number; vel: number } | null {
  if (y < KB_Y || y > H || x < 0 || x > W) return null;
  const vel = Math.min(1, 0.45 + 0.55 * ((y - KB_Y) / KB_H));
  for (const k of BLACK_KEYS) {
    if (x >= k.x && x <= k.x + k.w && y <= KB_Y + k.h) return { midi: k.midi, vel };
  }
  const idx = Math.min(WHITE_KEYS.length - 1, Math.floor(x / WHITE_W));
  return { midi: WHITE_KEYS[idx].midi, vel };
}

export const hueOf = (m: number) => 180 + ((m - MIN_NOTE) / (MAX_NOTE - MIN_NOTE)) * 150;
