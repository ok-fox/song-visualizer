import type { AudioEngine } from "./audio";

export type VizMode = "bars" | "wave" | "orbit";

type Dust = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  size: number;
};

const IDLE = new Uint8Array(new ArrayBuffer(128));
const BONE = "rgba(231, 226, 214, 0.88)";
const AMBER = "#e0b072";

export class Visualizer {
  mode: VizMode = "bars";
  private ctx: CanvasRenderingContext2D;
  private peaks: number[] = [];
  private dust: Dust[] = [];
  private waveScale = 3;
  private last = 0;
  private spin = 0;

  constructor(
    private canvas: HTMLCanvasElement,
    private engine: AudioEngine,
  ) {
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) throw new Error("Canvas is unavailable");
    this.ctx = ctx;
  }

  start(): void {
    const frame = (time: number) => {
      const dt = Math.min(0.05, this.last ? (time - this.last) / 1000 : 0.016);
      this.last = time;
      this.draw(dt);
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  private resize(): { w: number; h: number } {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    const pw = Math.max(1, Math.floor(w * dpr));
    const ph = Math.max(1, Math.floor(h * dpr));
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
    }
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { w, h };
  }

  private draw(dt: number): void {
    const { w, h } = this.resize();
    const ctx = this.ctx;
    const sample = this.engine.audible ? this.engine.sample() : null;
    const freq = sample?.freq ?? IDLE;
    const wave = sample?.wave ?? null;
    const bass = band(freq, 1, 10);
    const mid = band(freq, 10, 60);
    const high = band(freq, 60, 180);
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.spin += dt * (calm ? 0.05 : 0.18 + mid * 0.25);

    ctx.fillStyle = "#07080a";
    ctx.fillRect(0, 0, w, h);

    const stageH = this.stageBottom(h);
    this.drawGrid(ctx, w, stageH);
    this.drawBloom(ctx, w, stageH, bass);

    if (this.mode === "bars") this.drawBars(ctx, w, stageH, freq);
    else if (this.mode === "wave") this.drawWave(ctx, w, stageH, wave);
    else this.drawHalo(ctx, w, h, stageH, freq, bass, mid, high, dt, calm);
  }

  private stageBottom(h: number): number {
    const deck = document.querySelector(".deck");
    if (!deck) return h;
    const top = deck.getBoundingClientRect().top;
    return Math.max(160, Math.min(h, top - 12));
  }

  private drawGrid(ctx: CanvasRenderingContext2D, w: number, stageH: number): void {
    ctx.save();
    ctx.strokeStyle = "rgba(231, 226, 214, 0.045)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    const gap = 80;
    for (let x = gap; x < w; x += gap) {
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, stageH);
    }
    for (let y = gap; y < stageH; y += gap) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(w, y + 0.5);
    }
    ctx.stroke();
    ctx.restore();
  }

  private drawBloom(ctx: CanvasRenderingContext2D, w: number, stageH: number, bass: number): void {
    const glow = ctx.createRadialGradient(
      w * 0.5,
      stageH * 0.58,
      10,
      w * 0.5,
      stageH * 0.58,
      Math.max(w, stageH) * 0.42,
    );
    glow.addColorStop(0, `rgba(176, 122, 62, ${0.045 + bass * 0.14})`);
    glow.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, stageH);
  }

  private drawBars(ctx: CanvasRenderingContext2D, w: number, stageH: number, freq: Uint8Array): void {
    const count = Math.max(28, Math.min(64, Math.floor(w / 18)));
    const usable = Math.min(w * 0.72, 880);
    const slot = usable / count;
    const left = (w - usable) / 2;
    const floor = stageH - 36;
    const maxH = Math.max(48, Math.min(stageH * 0.46, floor - 72));

    ctx.strokeStyle = "rgba(231, 226, 214, 0.28)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(left, floor + 0.5);
    ctx.lineTo(left + usable, floor + 0.5);
    ctx.stroke();

    for (let i = 0; i < count; i++) {
      const value = levelAt(freq, i, count);
      const prev = this.peaks[i] ?? 0;
      const peak = Math.max(value, prev * 0.92);
      this.peaks[i] = peak;
      const bh = Math.max(1, value * maxH);
      const x = left + i * slot + slot * 0.5;
      ctx.strokeStyle = value > 0.62 ? AMBER : BONE;
      ctx.globalAlpha = 0.35 + value * 0.65;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(x, floor);
      ctx.lineTo(x, floor - bh);
      ctx.stroke();

      if (peak > 0.05) {
        ctx.globalAlpha = 0.9;
        ctx.fillStyle = AMBER;
        ctx.fillRect(x - 1.5, floor - peak * maxH - 3, 3, 1.5);
      }
    }
    ctx.globalAlpha = 1;
  }

  private drawWave(ctx: CanvasRenderingContext2D, w: number, stageH: number, wave: Uint8Array | null): void {
    const top = 96;
    const room = Math.max(80, stageH - top);
    const midY = top + room * 0.52;
    const amp = room * 0.28;
    ctx.strokeStyle = "rgba(231, 226, 214, 0.16)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(w * 0.14, midY);
    ctx.lineTo(w * 0.86, midY);
    ctx.stroke();

    if (!wave || wave.length < 2) return;

    const gain = this.trackWaveGain(wave);
    const steps = 280;
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const index = Math.min(wave.length - 1, Math.floor(t * (wave.length - 1)));
      const sample = Math.max(-1, Math.min(1, ((wave[index] - 128) / 128) * gain));
      const x = w * 0.08 + t * w * 0.84;
      const y = midY + sample * amp;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = BONE;
    ctx.lineWidth = 1.35;
    ctx.stroke();
  }

  private drawHalo(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    stageH: number,
    freq: Uint8Array,
    bass: number,
    mid: number,
    high: number,
    dt: number,
    calm: boolean,
  ): void {
    const top = 92;
    const room = Math.max(140, stageH - top);
    const cx = w * 0.5;
    const cy = top + room * 0.46;
    const energy = Math.min(1, bass * 0.5 + mid * 0.65 + high * 0.35);
    const r = Math.min(w * 0.13, room * 0.16) * (1 + bass * 0.04);

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(this.spin * 0.15);

    ctx.strokeStyle = "rgba(231, 226, 214, 0.22)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(0, 0, r * 2.15, 0, Math.PI * 2);
    ctx.stroke();

    const ticks = Math.min(72, Math.floor(Math.min(w, h) / 14));
    for (let i = 0; i < ticks; i++) {
      const value = levelAt(freq, i, ticks);
      const angle = (i / ticks) * Math.PI * 2;
      const inner = r * 1.42;
      const outer = inner + 4 + value * r * 0.7;
      ctx.strokeStyle = value > 0.55 ? AMBER : "rgba(231, 226, 214, 0.75)";
      ctx.globalAlpha = 0.3 + value * 0.7;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(Math.cos(angle) * inner, Math.sin(angle) * inner);
      ctx.lineTo(Math.cos(angle) * outer, Math.sin(angle) * outer);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    ctx.fillStyle = "#0c0d10";
    ctx.strokeStyle = "rgba(231, 226, 214, 0.55)";
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = AMBER;
    ctx.globalAlpha = 0.45 + bass * 0.55;
    ctx.beginPath();
    ctx.arc(0, 0, Math.max(2, r * (0.06 + bass * 0.12)), 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.restore();

    this.spawnDust(cx, cy, r, energy, calm);
    this.stepDust(ctx, dt);
  }

  private spawnDust(cx: number, cy: number, radius: number, energy: number, calm: boolean): void {
    if (energy < 0.04) return;
    const budget = calm ? 24 : 70;
    const births = energy > 0.35 ? 2 : 1;
    for (let i = 0; i < births && this.dust.length < budget; i++) {
      const angle = Math.random() * Math.PI * 2;
      const dist = radius * (1.7 + Math.random() * 0.8);
      const speed = 8 + energy * 28;
      this.dust.push({
        x: cx + Math.cos(angle) * dist,
        y: cy + Math.sin(angle) * dist,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 0,
        max: 1.4 + Math.random() * 1.8,
        size: 1 + Math.random() * 1.6,
      });
    }
  }

  private stepDust(ctx: CanvasRenderingContext2D, dt: number): void {
    const next: Dust[] = [];
    for (const mote of this.dust) {
      mote.life += dt;
      if (mote.life >= mote.max) continue;
      mote.x += mote.vx * dt;
      mote.y += mote.vy * dt;
      const fade = 1 - mote.life / mote.max;
      ctx.fillStyle = `rgba(224, 176, 114, ${fade * 0.85})`;
      ctx.fillRect(mote.x, mote.y, mote.size, mote.size);
      next.push(mote);
    }
    this.dust = next;
  }

  private trackWaveGain(wave: Uint8Array): number {
    let peak = 0;
    for (let i = 0; i < wave.length; i += 4) {
      const deviation = Math.abs(wave[i] - 128);
      if (deviation > peak) peak = deviation;
    }
    const desired = Math.min(8, 96 / Math.max(peak, 6));
    const follow = desired > this.waveScale ? 0.35 : 0.06;
    this.waveScale += (desired - this.waveScale) * follow;
    return this.waveScale;
  }
}

function band(freq: Uint8Array, start: number, end: number): number {
  if (freq.length < 2) return 0;
  const from = Math.max(0, Math.min(freq.length - 1, start));
  const to = Math.max(from + 1, Math.min(freq.length, end));
  let sum = 0;
  for (let i = from; i < to; i++) sum += freq[i];
  return sum / ((to - from) * 255);
}

function levelAt(freq: Uint8Array, index: number, count: number): number {
  if (freq.length < 8) return 0.08;
  const min = Math.log(2);
  const max = Math.log(freq.length);
  const start = Math.max(1, Math.floor(Math.exp(min + ((max - min) * index) / count)));
  const end = Math.max(start + 1, Math.floor(Math.exp(min + ((max - min) * (index + 1)) / count)));
  let sum = 0;
  let n = 0;
  for (let i = start; i < end && i < freq.length; i++) {
    sum += freq[i];
    n++;
  }
  const avg = n ? sum / n / 255 : 0;
  const tilt = 1 + (index / count) * 0.75;
  return Math.min(1, Math.pow(avg * tilt, 0.9));
}
