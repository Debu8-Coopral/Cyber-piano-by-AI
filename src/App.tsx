import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { INSTRUMENTS, InstrumentId } from './lib/audio';
import { H, W, hitTest } from './lib/layout';
import { MAX_RECORD_SECONDS, fmtTime } from './lib/music';
import { Piano } from './lib/piano';
import { Recorder, RecordingResult } from './lib/recorder';
import { draw } from './lib/renderer';
import { cn } from './utils/cn';

function fmtSize(bytes: number) {
  if (bytes > 1024 * 1024) return (bytes / 1024 / 1024).toFixed(1) + ' МБ';
  return Math.max(1, Math.round(bytes / 1024)) + ' КБ';
}

function Panel({ title, children, accent = 'cyan' }: { title: string; children: React.ReactNode; accent?: 'cyan' | 'pink' | 'red' }) {
  const colors = {
    cyan: 'border-cyan-400/30 shadow-[0_0_24px_-8px_rgba(34,211,238,0.5)] text-cyan-300',
    pink: 'border-fuchsia-400/30 shadow-[0_0_24px_-8px_rgba(217,70,239,0.5)] text-fuchsia-300',
    red: 'border-rose-500/40 shadow-[0_0_24px_-8px_rgba(244,63,94,0.55)] text-rose-300',
  };
  return (
    <section className={cn('rounded-xl border bg-[#0a0820]/80 p-4 backdrop-blur', colors[accent])}>
      <h2 className="mb-3 font-[Orbitron] text-xs font-bold uppercase tracking-[0.25em]">{title}</h2>
      <div className="text-slate-200">{children}</div>
    </section>
  );
}

const btn =
  'rounded-md border px-3 py-2 text-sm font-medium transition select-none disabled:cursor-not-allowed disabled:opacity-40';

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pianoRef = useRef<Piano | null>(null);
  const recorderRef = useRef<Recorder | null>(null);
  const [, force] = useReducer((x: number) => x + 1, 0);

  if (!pianoRef.current) pianoRef.current = new Piano();
  if (!recorderRef.current) recorderRef.current = new Recorder();
  const piano = pianoRef.current;
  const recorder = recorderRef.current;
  piano.onChange = force;

  const [instrument, setInstrument] = useState<InstrumentId>('grand');
  const [volume, setVolume] = useState(0.8);
  const [reverb, setReverb] = useState(0.3);
  const [result, setResult] = useState<RecordingResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [recTime, setRecTime] = useState(0);

  // --- настройки звука
  useEffect(() => {
    piano.engine.instrument = instrument;
  }, [instrument, piano]);
  useEffect(() => piano.engine.setVolume(volume), [volume, piano]);
  useEffect(() => piano.engine.setReverb(reverb), [reverb, piano]);

  // --- цикл отрисовки
  useEffect(() => {
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext('2d', { alpha: false })!;
    let raf = 0;
    let last = performance.now();
    const loop = (t: number) => {
      const dt = Math.min(0.1, (t - last) / 1000);
      last = t;
      piano.update(dt);
      draw(ctx, piano);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    document.fonts?.load('900 26px Orbitron').catch(() => {});
    document.fonts?.load('700 15px Orbitron').catch(() => {});
    document.fonts?.load('15px "Share Tech Mono"').catch(() => {});
    return () => cancelAnimationFrame(raf);
  }, [piano]);

  // --- таймер записи (для UI)
  useEffect(() => {
    if (!piano.rec.active) return;
    const id = window.setInterval(() => setRecTime(recorder.elapsed), 250);
    return () => clearInterval(id);
  }, [piano.rec.active, piano, recorder]);

  // --- клавиатура
  useEffect(() => {
    const isForm = (t: EventTarget | null) => t instanceof HTMLSelectElement || (t instanceof HTMLInputElement && t.type === 'text');
    const down = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || isForm(e.target)) return;
      if (piano.keyDown(e.code, e.repeat)) e.preventDefault();
    };
    const up = (e: KeyboardEvent) => {
      if (isForm(e.target)) return;
      if (piano.keyUp(e.code)) e.preventDefault();
    };
    const blur = () => piano.releaseAll();
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
    };
  }, [piano]);

  // --- предупреждение при закрытии вкладки во время записи
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => {
      if (piano.rec.active) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [piano]);

  // --- мышь / тач
  const toCanvas = (e: React.PointerEvent) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
  };
  const ptrNote = useRef(new Map<number, number>());

  const onPointerDown = (e: React.PointerEvent) => {
    piano.engine.resume();
    const { x, y } = toCanvas(e);
    const hit = hitTest(x, y);
    if (!hit) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    if (piano.bind.active) {
      piano.selectBindNote(hit.midi);
      piano.press(hit.midi, 'ptr:' + e.pointerId, hit.vel);
      ptrNote.current.set(e.pointerId, hit.midi);
      return;
    }
    piano.press(hit.midi, 'ptr:' + e.pointerId, hit.vel);
    ptrNote.current.set(e.pointerId, hit.midi);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const cur = ptrNote.current.get(e.pointerId);
    if (cur === undefined) return;
    const { x, y } = toCanvas(e);
    const hit = hitTest(x, y);
    if (hit && hit.midi !== cur) {
      piano.release('ptr:' + e.pointerId);
      piano.press(hit.midi, 'ptr:' + e.pointerId, hit.vel);
      ptrNote.current.set(e.pointerId, hit.midi);
      if (piano.bind.active) piano.selectBindNote(hit.midi);
    }
  };
  const onPointerUp = (e: React.PointerEvent) => {
    if (!ptrNote.current.has(e.pointerId)) return;
    ptrNote.current.delete(e.pointerId);
    piano.release('ptr:' + e.pointerId);
  };

  // --- запись
  const stopRecording = useCallback(async () => {
    if (!recorder.active) return;
    const res = await recorder.stop();
    piano.rec.active = false;
    piano.onChange();
    setRecTime(0);
    if (res) setResult(res);
  }, [recorder, piano]);

  const startRecording = () => {
    setError(null);
    if (!recorder.supported) {
      setError('Ваш браузер не поддерживает запись видео (MediaRecorder). Используйте Chrome, Edge или Safari.');
      return;
    }
    piano.engine.resume();
    if (piano.bind.active) piano.setBindMode(false);
    try {
      recorder.start(canvasRef.current!, piano.engine.streamDest.stream, () => {
        void stopRecording();
      });
      piano.rec = { active: true, startedAt: performance.now() / 1000 };
      setRecTime(0);
      piano.onChange();
    } catch (err) {
      setError('Не удалось начать запись: ' + (err as Error).message);
    }
  };

  const closeResult = () => {
    if (result) URL.revokeObjectURL(result.url);
    setResult(null);
  };

  const download = () => {
    if (!result) return;
    const d = new Date();
    const p2 = (n: number) => String(n).padStart(2, '0');
    const name = `cyber-piano-${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}.${result.ext}`;
    const a = document.createElement('a');
    a.href = result.url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const recording = piano.rec.active;
  const bindOn = piano.bind.active;

  return (
    <div className="min-h-screen bg-[#04030c] bg-[radial-gradient(ellipse_at_top,rgba(120,40,255,0.18),transparent_60%)] px-3 py-5 text-slate-200 sm:px-6">
      <div className="mx-auto max-w-6xl">
        <header className="mb-4 flex flex-wrap items-end justify-between gap-2">
          <div>
            <h1 className="font-[Orbitron] text-2xl font-black tracking-widest text-cyan-200 drop-shadow-[0_0_12px_rgba(34,211,238,0.9)] sm:text-3xl">
              CYBER<span className="text-fuchsia-400">//</span>PIANO
            </h1>
            <p className="mt-1 text-sm text-slate-400">Играйте с клавиатуры или мышью, настраивайте бинды и записывайте шедевры в MP4 (до 10 минут).</p>
          </div>
          <div className="font-[Share_Tech_Mono] text-xs text-slate-500">61 клавиша · C2 — C7</div>
        </header>

        <div
          className={cn(
            'overflow-hidden rounded-xl border-2 bg-black transition-shadow',
            recording
              ? 'border-rose-500/70 shadow-[0_0_40px_-6px_rgba(244,63,94,0.7)]'
              : bindOn
                ? 'border-yellow-300/60 shadow-[0_0_40px_-8px_rgba(253,224,71,0.6)]'
                : 'border-cyan-400/40 shadow-[0_0_40px_-8px_rgba(34,211,238,0.6)]',
          )}
        >
          <canvas
            ref={canvasRef}
            width={W}
            height={H}
            className="block aspect-[16/9] w-full touch-none select-none"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onContextMenu={(e) => e.preventDefault()}
          />
        </div>

        <div className="mt-4 grid gap-4 md:grid-cols-3">
          <Panel title="Звук">
            <div className="grid grid-cols-2 gap-2">
              {INSTRUMENTS.map((i) => (
                <button
                  key={i.id}
                  onClick={() => setInstrument(i.id)}
                  className={cn(
                    btn,
                    instrument === i.id
                      ? 'border-cyan-300 bg-cyan-400/20 text-cyan-100 shadow-[0_0_14px_rgba(34,211,238,0.5)]'
                      : 'border-slate-700 bg-slate-900/60 text-slate-300 hover:border-cyan-400/60',
                  )}
                >
                  {i.name}
                </button>
              ))}
            </div>
            <label className="mt-4 block text-xs uppercase tracking-wider text-slate-400">
              Громкость · {Math.round(volume * 100)}%
              <input type="range" min={0} max={1} step={0.01} value={volume} onChange={(e) => setVolume(+e.target.value)} className="mt-1 w-full accent-cyan-400" />
            </label>
            <label className="mt-3 block text-xs uppercase tracking-wider text-slate-400">
              Реверберация · {Math.round(reverb * 100)}%
              <input type="range" min={0} max={1} step={0.01} value={reverb} onChange={(e) => setReverb(+e.target.value)} className="mt-1 w-full accent-fuchsia-400" />
            </label>
          </Panel>

          <Panel title="Клавиатура и бинды" accent="pink">
            <div className="flex items-center gap-2">
              <span className="text-xs uppercase tracking-wider text-slate-400">Октава</span>
              <button className={cn(btn, 'border-slate-700 bg-slate-900/60 hover:border-fuchsia-400/60')} disabled={piano.shift <= -2} onClick={() => piano.setShift(piano.shift - 1)}>
                −
              </button>
              <span className="w-8 text-center font-[Share_Tech_Mono] text-lg text-fuchsia-200">{piano.shift > 0 ? '+' : ''}{piano.shift}</span>
              <button className={cn(btn, 'border-slate-700 bg-slate-900/60 hover:border-fuchsia-400/60')} disabled={piano.shift >= 2} onClick={() => piano.setShift(piano.shift + 1)}>
                +
              </button>
              <button
                className={cn(btn, 'ml-auto border-slate-700 bg-slate-900/60 select-none hover:border-yellow-300/60')}
                onPointerDown={() => piano.setSustain(true)}
                onPointerUp={() => piano.setSustain(false)}
                onPointerLeave={() => piano.setSustain(false)}
              >
                Педаль
              </button>
            </div>

            <button
              disabled={recording}
              onClick={() => piano.setBindMode(!bindOn)}
              className={cn(
                btn,
                'mt-3 w-full',
                bindOn
                  ? 'border-yellow-300 bg-yellow-300/20 text-yellow-100 shadow-[0_0_14px_rgba(253,224,71,0.45)]'
                  : 'border-fuchsia-400/60 bg-fuchsia-500/10 text-fuchsia-100 hover:bg-fuchsia-500/20',
              )}
            >
              {bindOn ? '✔ Завершить настройку биндов' : '⌨ Настроить бинды'}
            </button>

            {bindOn ? (
              <div className="mt-3 space-y-1 text-xs leading-relaxed text-yellow-100/80">
                <p>1. Кликните по нужной клавише пианино.</p>
                <p>2. Нажмите кнопку на клавиатуре — она станет её биндом.</p>
                <p>3. Выбор сам перейдёт на следующую ноту — можно биндить подряд.</p>
                <p>
                  <b>Del</b> — убрать бинд ноты, <b>Esc</b> — снять выбор/выйти.
                </p>
                <div className="flex gap-2 pt-1">
                  <button className={cn(btn, 'flex-1 border-slate-700 bg-slate-900/60 py-1 text-xs hover:border-rose-400/60')} onClick={() => piano.clearBindings()}>
                    Очистить все
                  </button>
                  <button className={cn(btn, 'flex-1 border-slate-700 bg-slate-900/60 py-1 text-xs hover:border-cyan-400/60')} onClick={() => piano.resetBindings()}>
                    По умолчанию
                  </button>
                </div>
              </div>
            ) : (
              <p className="mt-3 text-xs leading-relaxed text-slate-400">
                По умолчанию: нижний ряд <span className="text-cyan-300">Z S X D C V G B H N J M</span> и верхний <span className="text-cyan-300">Q 2 W 3 E R 5 T 6 Y 7 U I 9 O 0 P</span>. <b>Пробел</b> — педаль сустейна. Бинды привязаны к физическим клавишам и работают в любой раскладке.
              </p>
            )}
          </Panel>

          <Panel title="Запись в MP4" accent="red">
            <button
              onClick={recording ? () => void stopRecording() : startRecording}
              className={cn(
                'flex w-full items-center justify-center gap-3 rounded-lg border-2 px-4 py-3 font-[Orbitron] text-sm font-bold uppercase tracking-widest transition',
                recording
                  ? 'border-rose-400 bg-rose-500/25 text-rose-100 shadow-[0_0_24px_rgba(244,63,94,0.6)]'
                  : 'border-rose-500/70 bg-rose-500/10 text-rose-200 hover:bg-rose-500/20',
              )}
            >
              <span className={cn('inline-block h-3.5 w-3.5 rounded-full bg-rose-500', recording ? 'animate-pulse rounded-[3px]' : '')} />
              {recording ? 'Стоп и сохранить' : 'Начать запись'}
            </button>

            <div className="mt-3">
              <div className="flex justify-between font-[Share_Tech_Mono] text-sm text-rose-200">
                <span>{fmtTime(recording ? recTime : 0)}</span>
                <span className="text-slate-500">макс. {fmtTime(MAX_RECORD_SECONDS)}</span>
              </div>
              <div className="mt-1 h-1.5 overflow-hidden rounded bg-slate-800">
                <div className="h-full bg-gradient-to-r from-rose-500 to-fuchsia-500 transition-all" style={{ width: `${Math.min(100, ((recording ? recTime : 0) / MAX_RECORD_SECONDS) * 100)}%` }} />
              </div>
            </div>

            <p className="mt-3 text-xs leading-relaxed text-slate-400">
              В видео попадает всё, что видно на экране пианино: нажатия клавиш, падающие ноты и звук. Запись остановится сама через 10 минут. Не сворачивайте вкладку во время записи.
            </p>
            {!recorder.supported && <p className="mt-2 text-xs text-amber-300">Ваш браузер не поддерживает запись видео.</p>}
            {recorder.supported && !recorder.isMp4 && (
              <p className="mt-2 text-xs text-amber-300">Этот браузер не умеет писать MP4 напрямую — файл сохранится в WebM. Для MP4 используйте Chrome/Edge 126+ или Safari.</p>
            )}
            {error && <p className="mt-2 text-xs text-rose-300">{error}</p>}
          </Panel>
        </div>
      </div>

      {result && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-3xl rounded-xl border border-cyan-400/50 bg-[#0a0820] p-5 shadow-[0_0_60px_-10px_rgba(34,211,238,0.6)]">
            <h3 className="font-[Orbitron] text-lg font-bold tracking-widest text-cyan-200">ЗАПИСЬ ГОТОВА</h3>
            <video src={result.url} controls className="mt-3 aspect-video w-full rounded-lg bg-black" />
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
              <p className="font-[Share_Tech_Mono] text-sm text-slate-400">
                Длительность: {fmtTime(result.duration)} · Размер: {fmtSize(result.size)} · Формат: .{result.ext}
              </p>
              <div className="flex gap-2">
                <button onClick={closeResult} className={cn(btn, 'border-slate-600 bg-slate-900 hover:border-slate-400')}>
                  Закрыть
                </button>
                <button onClick={download} className={cn(btn, 'border-cyan-300 bg-cyan-400/20 font-bold text-cyan-100 shadow-[0_0_14px_rgba(34,211,238,0.5)] hover:bg-cyan-400/30')}>
                  ⬇ Скачать .{result.ext}
                </button>
              </div>
            </div>
            {result.ext !== 'mp4' && <p className="mt-2 text-xs text-amber-300">Браузер записал WebM. Откройте сайт в Chrome/Edge 126+ или Safari, чтобы получить настоящий .mp4.</p>}
          </div>
        </div>
      )}
    </div>
  );
}
