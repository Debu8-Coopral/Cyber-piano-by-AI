import { INSTRUMENTS } from './audio';
import {
  BLACK_KEYS,
  FALL_SPEED,
  H,
  HUD_H,
  KB_Y,
  KEYS,
  KEY_BY_MIDI,
  W,
  WHITE_KEYS,
  hueOf,
} from './layout';
import { MAX_RECORD_SECONDS, codeLabel, fmtTime, noteName } from './music';
import { Piano, nowSec } from './piano';

const FONT_HUD = '"Orbitron", "Share Tech Mono", monospace';
const FONT_MONO = '"Share Tech Mono", "Courier New", monospace';

let bgCanvas: HTMLCanvasElement | null = null;
let fxCanvas: HTMLCanvasElement | null = null;

function makeStatic() {
  bgCanvas = document.createElement('canvas');
  bgCanvas.width = W;
  bgCanvas.height = H;
  const g = bgCanvas.getContext('2d')!;
  const bg = g.createLinearGradient(0, 0, 0, KB_Y);
  bg.addColorStop(0, '#03020a');
  bg.addColorStop(0.6, '#0a0524');
  bg.addColorStop(1, '#1a0a45');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);

  const horizon = g.createRadialGradient(W / 2, KB_Y, 10, W / 2, KB_Y, 700);
  horizon.addColorStop(0, 'rgba(255, 0, 200, 0.22)');
  horizon.addColorStop(0.5, 'rgba(60, 40, 255, 0.08)');
  horizon.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = horizon;
  g.fillRect(0, HUD_H, W, KB_Y - HUD_H);

  // вертикальные линии по границам белых клавиш
  WHITE_KEYS.forEach((k) => {
    const isC = k.midi % 12 === 0;
    g.strokeStyle = isC ? 'rgba(0, 240, 255, 0.28)' : 'rgba(110, 120, 255, 0.07)';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(Math.round(k.x) + 0.5, HUD_H);
    g.lineTo(Math.round(k.x) + 0.5, KB_Y);
    g.stroke();
  });

  fxCanvas = document.createElement('canvas');
  fxCanvas.width = W;
  fxCanvas.height = H;
  const f = fxCanvas.getContext('2d')!;
  f.fillStyle = 'rgba(0,0,0,0.16)';
  for (let y = 0; y < H; y += 3) f.fillRect(0, y, W, 1);
  const vg = f.createRadialGradient(W / 2, H / 2, H * 0.45, W / 2, H / 2, W * 0.75);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(0,0,0,0.55)');
  f.fillStyle = vg;
  f.fillRect(0, 0, W, H);
}

function rr(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  rTop: number,
  rBot: number,
) {
  c.beginPath();
  c.moveTo(x + rTop, y);
  c.lineTo(x + w - rTop, y);
  c.arcTo(x + w, y, x + w, y + rTop, rTop);
  c.lineTo(x + w, y + h - rBot);
  c.arcTo(x + w, y + h, x + w - rBot, y + h, rBot);
  c.lineTo(x + rBot, y + h);
  c.arcTo(x, y + h, x, y + h - rBot, rBot);
  c.lineTo(x, y + rTop);
  c.arcTo(x, y, x + rTop, y, rTop);
  c.closePath();
}

export function draw(c: CanvasRenderingContext2D, p: Piano) {
  if (!bgCanvas) makeStatic();
  const now = nowSec();
  const labels = p.labelMap();

  c.clearRect(0, 0, W, H);
  c.drawImage(bgCanvas!, 0, 0);

  // ---- бегущая сетка
  const SP = 60;
  const off = (now * FALL_SPEED) % SP;
  c.lineWidth = 1;
  for (let i = 0; i < 9; i++) {
    const y = KB_Y - off - i * SP;
    if (y < HUD_H) break;
    const a = 0.05 + 0.2 * (1 - (KB_Y - y) / (KB_Y - HUD_H));
    c.strokeStyle = `rgba(190, 80, 255, ${a})`;
    c.beginPath();
    c.moveTo(0, Math.round(y) + 0.5);
    c.lineTo(W, Math.round(y) + 0.5);
    c.stroke();
  }

  // ---- спектр
  const spec = p.engine.getSpectrum();
  c.save();
  c.globalCompositeOperation = 'lighter';
  const bars = 64;
  const bw = W / bars;
  for (let i = 0; i < bars; i++) {
    const v = spec[Math.floor(Math.pow(i / bars, 1.5) * 90)] / 255;
    const h = v * 150;
    const grad = c.createLinearGradient(0, KB_Y, 0, KB_Y - h);
    grad.addColorStop(0, 'rgba(0, 220, 255, 0.28)');
    grad.addColorStop(1, 'rgba(255, 0, 200, 0)');
    c.fillStyle = grad;
    c.fillRect(i * bw + 2, KB_Y - h, bw - 4, h);
  }
  c.restore();

  // ---- падающие ноты
  c.save();
  c.beginPath();
  c.rect(0, HUD_H, W, KB_Y - HUD_H);
  c.clip();
  for (const b of p.bars) {
    const k = KEY_BY_MIDI.get(b.midi);
    if (!k) continue;
    const yTop = KB_Y - (now - b.start) * FALL_SPEED;
    const yBot = b.end === null ? KB_Y : KB_Y - (now - b.end) * FALL_SPEED;
    const h = Math.max(6, yBot - yTop);
    const hue = hueOf(b.midi);
    const fade = Math.max(0, Math.min(1, (yBot - HUD_H) / 110));
    c.globalAlpha = fade;
    const bx = k.black ? k.x + 2 : k.x + 4;
    const bwid = k.black ? k.w - 4 : k.w - 8;
    const grad = c.createLinearGradient(0, yTop, 0, yTop + h);
    grad.addColorStop(0, `hsla(${hue}, 100%, 70%, 0.95)`);
    grad.addColorStop(1, `hsla(${hue + 25}, 100%, 55%, 0.75)`);
    c.shadowColor = `hsl(${hue}, 100%, 60%)`;
    c.shadowBlur = 14;
    c.fillStyle = grad;
    rr(c, bx, yTop, bwid, h, 4, 4);
    c.fill();
    c.shadowBlur = 0;
    c.strokeStyle = `hsla(${hue}, 100%, 90%, 0.8)`;
    c.lineWidth = 1;
    c.stroke();
  }
  c.restore();

  // ---- свечение над клавишами
  c.save();
  c.globalCompositeOperation = 'lighter';
  p.glow.forEach((v, midi) => {
    const k = KEY_BY_MIDI.get(midi);
    if (!k) return;
    const cx = k.x + k.w / 2;
    const r = 70 + v * 30;
    const g = c.createRadialGradient(cx, KB_Y, 0, cx, KB_Y, r);
    g.addColorStop(0, `hsla(${hueOf(midi)}, 100%, 60%, ${0.55 * v})`);
    g.addColorStop(1, 'hsla(0,0%,0%,0)');
    c.fillStyle = g;
    c.fillRect(cx - r, KB_Y - r, r * 2, r);
  });
  // искры
  for (const s of p.sparks) {
    const a = 1 - s.life / s.max;
    c.fillStyle = `hsla(${s.hue}, 100%, 70%, ${a})`;
    c.beginPath();
    c.arc(s.x, s.y, 1.5 + 2 * a, 0, Math.PI * 2);
    c.fill();
  }
  c.restore();

  // ---- клавиатура
  // подложка
  c.fillStyle = '#05050f';
  c.fillRect(0, KB_Y - 4, W, 6);
  const selected = p.bind.active ? p.bind.selected : null;
  const pulse = 0.5 + 0.5 * Math.sin(now * 8);

  for (const k of WHITE_KEYS) {
    const gl = p.glow.get(k.midi) ?? 0;
    const dy = gl * 3;
    const hue = hueOf(k.midi);
    const grad = c.createLinearGradient(0, k.y, 0, k.y + k.h);
    if (gl > 0.02) {
      grad.addColorStop(0, `hsl(${hue}, 100%, ${78 - 18 * gl}%)`);
      grad.addColorStop(1, `hsl(${hue}, 90%, ${96 - 36 * gl}%)`);
    } else {
      grad.addColorStop(0, '#aab6d6');
      grad.addColorStop(0.15, '#e8efff');
      grad.addColorStop(1, '#f7faff');
    }
    c.fillStyle = grad;
    rr(c, k.x + 1, k.y + dy, k.w - 2, k.h - 2 - dy, 0, 6);
    c.fill();
    if (gl > 0.05) {
      c.save();
      c.shadowColor = `hsl(${hue}, 100%, 60%)`;
      c.shadowBlur = 18 * gl;
      c.strokeStyle = `hsla(${hue}, 100%, 65%, ${gl})`;
      c.lineWidth = 2;
      rr(c, k.x + 1, k.y + dy, k.w - 2, k.h - 2 - dy, 0, 6);
      c.stroke();
      c.restore();
    }
    if (selected === k.midi) {
      c.fillStyle = `rgba(255, 220, 0, ${0.35 + 0.35 * pulse})`;
      rr(c, k.x + 1, k.y, k.w - 2, k.h - 2, 0, 6);
      c.fill();
    }
  }

  for (const k of BLACK_KEYS) {
    const gl = p.glow.get(k.midi) ?? 0;
    const dy = gl * 2;
    const hue = hueOf(k.midi);
    const grad = c.createLinearGradient(0, k.y, 0, k.y + k.h);
    if (gl > 0.02) {
      grad.addColorStop(0, `hsl(${hue}, 100%, ${25 + 20 * gl}%)`);
      grad.addColorStop(1, `hsl(${hue}, 100%, ${35 + 30 * gl}%)`);
    } else {
      grad.addColorStop(0, '#07070f');
      grad.addColorStop(1, '#23234a');
    }
    c.save();
    c.shadowColor = gl > 0.05 ? `hsl(${hue}, 100%, 60%)` : 'rgba(0,0,0,0.7)';
    c.shadowBlur = gl > 0.05 ? 20 * gl : 6;
    c.shadowOffsetY = gl > 0.05 ? 0 : 3;
    c.fillStyle = grad;
    rr(c, k.x, k.y, k.w, k.h - dy, 0, 4);
    c.fill();
    c.restore();
    c.strokeStyle = gl > 0.05 ? `hsla(${hue}, 100%, 75%, 0.9)` : 'rgba(0, 240, 255, 0.35)';
    c.lineWidth = 1;
    rr(c, k.x + 0.5, k.y, k.w - 1, k.h - dy, 0, 4);
    c.stroke();
    // блик
    c.fillStyle = 'rgba(255,255,255,0.06)';
    c.fillRect(k.x + 3, k.y, 3, k.h - 12);
    if (selected === k.midi) {
      c.fillStyle = `rgba(255, 220, 0, ${0.4 + 0.4 * pulse})`;
      rr(c, k.x, k.y, k.w, k.h, 0, 4);
      c.fill();
    }
  }

  // ---- подписи
  c.textAlign = 'center';
  for (const k of KEYS) {
    const code = labels.get(k.midi);
    const cx = k.x + k.w / 2;
    if (!k.black && k.midi % 12 === 0) {
      c.font = `12px ${FONT_MONO}`;
      c.fillStyle = '#5a6a99';
      c.fillText(noteName(k.midi), cx, H - 8);
    }
    if (code) {
      const txt = codeLabel(code);
      const by = k.black ? KB_Y + k.h - 26 : H - 34;
      c.font = `bold ${txt.length > 2 ? 10 : 15}px ${FONT_MONO}`;
      const tw = Math.max(20, c.measureText(txt).width + 8);
      c.fillStyle = k.black ? 'rgba(0, 240, 255, 0.16)' : 'rgba(12, 14, 40, 0.88)';
      rr(c, cx - tw / 2, by - 15, tw, 22, 4, 4);
      c.fill();
      c.strokeStyle = k.black ? 'rgba(0, 240, 255, 0.6)' : 'rgba(0, 240, 255, 0.7)';
      c.lineWidth = 1;
      c.stroke();
      c.fillStyle = '#7ff6ff';
      c.fillText(txt, cx, by + 1);
    } else if (p.bind.active) {
      // пометка «нет бинда» в режиме настройки
      c.fillStyle = k.black ? 'rgba(255,255,255,0.25)' : 'rgba(40,40,80,0.3)';
      c.fillRect(cx - 4, (k.black ? KB_Y + k.h - 22 : H - 28), 8, 2);
    }
  }

  // ---- HUD
  c.fillStyle = 'rgba(4, 3, 14, 0.92)';
  c.fillRect(0, 0, W, HUD_H);
  const line = c.createLinearGradient(0, 0, W, 0);
  line.addColorStop(0, '#00f0ff');
  line.addColorStop(0.5, '#a020ff');
  line.addColorStop(1, '#ff2bd6');
  c.fillStyle = line;
  c.fillRect(0, HUD_H - 2, W, 2);

  c.textAlign = 'left';
  c.textBaseline = 'middle';
  c.save();
  c.shadowColor = '#00f0ff';
  c.shadowBlur = 14;
  c.fillStyle = '#baffff';
  c.font = `900 26px ${FONT_HUD}`;
  c.fillText('CYBER//PIANO', 24, HUD_H / 2 - 2);
  c.restore();

  const inst = INSTRUMENTS.find((i) => i.id === p.engine.instrument)!;
  c.textAlign = 'center';
  c.font = `700 15px ${FONT_HUD}`;
  c.fillStyle = '#c28bff';
  const octTxt = p.shift === 0 ? 'OCT 0' : `OCT ${p.shift > 0 ? '+' : ''}${p.shift}`;
  c.fillText(`${inst.hud}  ·  ${octTxt}`, W / 2 - 40, HUD_H / 2 - 8);
  c.font = `14px ${FONT_MONO}`;
  c.fillStyle = p.engine.sustain ? '#ffe14d' : '#4b5380';
  c.fillText(p.engine.sustain ? 'SUSTAIN ON' : 'sustain off [space]', W / 2 - 40, HUD_H / 2 + 14);

  c.textAlign = 'right';
  if (p.rec.active) {
    const el = now - p.rec.startedAt;
    const blink = Math.floor(now * 2) % 2 === 0;
    c.save();
    if (blink) {
      c.shadowColor = '#ff2040';
      c.shadowBlur = 16;
      c.fillStyle = '#ff2040';
      c.beginPath();
      c.arc(W - 232, HUD_H / 2 - 2, 8, 0, Math.PI * 2);
      c.fill();
    }
    c.restore();
    c.font = `700 22px ${FONT_HUD}`;
    c.fillStyle = '#ff6a80';
    c.fillText('REC', W - 130, HUD_H / 2 - 3);
    c.font = `18px ${FONT_MONO}`;
    c.fillStyle = '#ffd0d8';
    c.fillText(`${fmtTime(el)} / ${fmtTime(MAX_RECORD_SECONDS)}`, W - 24, HUD_H / 2 - 3);
    c.fillStyle = '#ff2040';
    c.fillRect(0, HUD_H - 4, W * Math.min(1, el / MAX_RECORD_SECONDS), 3);
  } else {
    c.font = `700 16px ${FONT_HUD}`;
    c.fillStyle = p.bind.active ? '#ffe14d' : '#39e6a0';
    c.fillText(p.bind.active ? 'BIND MODE' : 'STANDBY', W - 24, HUD_H / 2 - 3);
  }

  // ---- баннер режима биндов
  if (p.bind.active) {
    c.textAlign = 'center';
    const sel = p.bind.selected;
    const msg =
      sel === null
        ? 'РЕЖИМ БИНДОВ: кликните по клавише пианино'
        : `НАЖМИТЕ КЛАВИШУ ДЛЯ НОТЫ ${noteName(sel)}   ( Del — убрать, Esc — отмена )`;
    c.font = `700 20px ${FONT_MONO}`;
    const tw = c.measureText(msg).width + 48;
    c.fillStyle = 'rgba(10, 6, 30, 0.88)';
    rr(c, W / 2 - tw / 2, 200, tw, 52, 8, 8);
    c.fill();
    c.strokeStyle = `rgba(255, 225, 77, ${0.5 + 0.5 * pulse})`;
    c.lineWidth = 2;
    c.stroke();
    c.fillStyle = '#ffe14d';
    c.fillText(msg, W / 2, 227);
  }

  c.textBaseline = 'alphabetic';
  c.drawImage(fxCanvas!, 0, 0);
}
