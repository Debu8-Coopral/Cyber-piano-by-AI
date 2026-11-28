import { MAX_RECORD_SECONDS } from './music';

export interface RecordingResult {
  blob: Blob;
  url: string;
  ext: 'mp4' | 'webm';
  mime: string;
  duration: number;
  size: number;
}

const CANDIDATES: { mime: string; ext: 'mp4' | 'webm'; type: string }[] = [
  { mime: 'video/mp4;codecs=avc1.640028,mp4a.40.2', ext: 'mp4', type: 'video/mp4' },
  { mime: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', ext: 'mp4', type: 'video/mp4' },
  { mime: 'video/mp4;codecs=avc1,mp4a.40.2', ext: 'mp4', type: 'video/mp4' },
  { mime: 'video/mp4;codecs=avc1,opus', ext: 'mp4', type: 'video/mp4' },
  { mime: 'video/mp4;codecs=h264,aac', ext: 'mp4', type: 'video/mp4' },
  { mime: 'video/mp4', ext: 'mp4', type: 'video/mp4' },
  { mime: 'video/webm;codecs=vp9,opus', ext: 'webm', type: 'video/webm' },
  { mime: 'video/webm;codecs=vp8,opus', ext: 'webm', type: 'video/webm' },
  { mime: 'video/webm', ext: 'webm', type: 'video/webm' },
];

export function pickFormat() {
  if (typeof MediaRecorder === 'undefined') return null;
  for (const c of CANDIDATES) {
    if (MediaRecorder.isTypeSupported(c.mime)) return c;
  }
  return null;
}

export class Recorder {
  private mr: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private t0 = 0;
  private timer: number | null = null;
  private videoStream: MediaStream | null = null;
  private fmt = pickFormat();

  get supported() {
    return !!this.fmt;
  }
  get isMp4() {
    return this.fmt?.ext === 'mp4';
  }
  get active() {
    return !!this.mr && this.mr.state !== 'inactive';
  }
  get elapsed() {
    return this.active ? (performance.now() - this.t0) / 1000 : 0;
  }

  start(canvas: HTMLCanvasElement, audio: MediaStream, onLimit: () => void) {
    if (!this.fmt) throw new Error('MediaRecorder не поддерживается');
    this.chunks = [];
    this.videoStream = canvas.captureStream(60);
    const stream = new MediaStream([...this.videoStream.getVideoTracks(), ...audio.getAudioTracks()]);
    const mr = new MediaRecorder(stream, {
      mimeType: this.fmt.mime,
      videoBitsPerSecond: 3_500_000,
      audioBitsPerSecond: 192_000,
    });
    mr.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) this.chunks.push(e.data);
    };
    this.mr = mr;
    this.t0 = performance.now();
    mr.start(1000);
    this.timer = window.setTimeout(onLimit, MAX_RECORD_SECONDS * 1000);
  }

  stop(): Promise<RecordingResult | null> {
    return new Promise((resolve) => {
      const mr = this.mr;
      const fmt = this.fmt;
      if (!mr || !fmt || mr.state === 'inactive') return resolve(null);
      if (this.timer) clearTimeout(this.timer);
      this.timer = null;
      const duration = Math.min(MAX_RECORD_SECONDS, (performance.now() - this.t0) / 1000);
      mr.onstop = () => {
        this.videoStream?.getTracks().forEach((t) => t.stop());
        const blob = new Blob(this.chunks, { type: fmt.type });
        this.chunks = [];
        this.mr = null;
        resolve({
          blob,
          url: URL.createObjectURL(blob),
          ext: fmt.ext,
          mime: fmt.type,
          duration,
          size: blob.size,
        });
      };
      mr.stop();
    });
  }
}
