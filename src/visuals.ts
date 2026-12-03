import type { AudioEngine } from "./audio";

export type VizMode = "bars" | "wave" | "orbit";

type Particle = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  size: number;
  hue: number;
};

const IDLE = new Uint8Array(new ArrayBuffer(128));

export class Visualizer {
  mode: VizMode = "bars";
  private ctx: CanvasRenderingContext2D;
  private peaks: number[] = [];
  private particles: Particle[] = [];
  private hue = 280;
  private waveScale = 4;
  private last = 0;
  private stars: { x: number; y: number; r: number; a: number }[] = [];

  constructor(
    private canvas: HTMLCanvasElement,
    private engine: AudioEngine,
  ) {
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) throw new Error("Canvas is unavailable");
    this.ctx = ctx;
    this.seedStars();
  }

  start(): void {
    const frame = (time: number) => {
      const dt = Math.min(0.05, this.last ? (time - this.last) / 1000 : 0.016);
      this.last = time;
      this.draw(dt, time);
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  private seedStars(): void {
    let seed = 42;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (let i = 0; i < 70; i++) {
      this.stars.push({
        x: rand(),
        y: rand(),
        r: rand() * 1.4 + 0.3,
        a: rand() * 0.45 + 0.08,
      });
    }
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

  private draw(dt: number, time: number): void {
    const { w, h } = this.resize();
    const ctx = this.ctx;
    const sample = this.engine.audible ? this.engine.sample() : null;
    const freq = sample?.freq ?? IDLE;
    const wave = sample?.wave ?? null;
    const bass = band(freq, 1, 10);
    const mid = band(freq, 10, 60);
    const high = band(freq, 60, 180);
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.hue = (this.hue + (calm ? 2 : 12) * dt) % 360;

    ctx.fillStyle = "#07060f";
    ctx.fillRect(0, 0, w, h);
    this.drawStars(ctx, w, h, time);
    this.drawWash(ctx, w, h, bass);

    const stageH = this.stageBottom(h);
    if (this.mode === "bars") this.drawBars(ctx, w, h, stageH, freq);
    else if (this.mode === "wave") this.drawWave(ctx, w, stageH, wave, bass, mid);
    else this.drawOrbit(ctx, w, h, stageH, freq, bass, mid, high, dt, calm);
  }

  private stageBottom(h: number): number {
    const deck = document.querySelector(".deck");
    if (!deck) return h;
    const top = deck.getBoundingClientRect().top;
    return Math.max(160, Math.min(h, top - 16));
  }

  private drawStars(ctx: CanvasRenderingContext2D, w: number, h: number, time: number): void {
    for (const star of this.stars) {
      const twinkle = 0.65 + Math.sin(time / 500 + star.x * 20) * 0.35;
      ctx.fillStyle = `rgba(255, 255, 255, ${star.a * twinkle})`;
      ctx.beginPath();
      ctx.arc(star.x * w, star.y * h * 0.78, star.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawWash(ctx: CanvasRenderingContext2D, w: number, h: number, bass: number): void {
    const glow = ctx.createRadialGradient(w * 0.5, h * 0.62, 20, w * 0.5, h * 0.62, Math.max(w, h) * 0.62);
    glow.addColorStop(0, `hsla(${this.hue}, 95%, 58%, ${0.16 + bass * 0.38})`);
    glow.addColorStop(0.45, `hsla(${(this.hue + 40) % 360}, 90%, 48%, ${0.06 + bass * 0.12})`);
    glow.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);
  }

  private drawBars(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    stageH: number,
    freq: Uint8Array,
  ): void {
    const count = Math.max(24, Math.min(72, Math.floor(w / 16)));
    const gap = 4;
    const usable = w * 0.88;
    const bw = usable / count - gap;
    const left = (w - usable) / 2;
    const floor = stageH - 52;
    const maxH = Math.max(40, Math.min(h * 0.42, floor - 28));

    for (let i = 0; i < count; i++) {
      const value = levelAt(freq, i, count);
      const prev = this.peaks[i] ?? 0;
      const peak = Math.max(value, prev * 0.94);
      this.peaks[i] = peak;
      const bh = Math.max(4, value * maxH);
      const x = left + i * (bw + gap);
      const hue = (this.hue + i * 4) % 360;
      const grad = ctx.createLinearGradient(0, floor - bh, 0, floor);
      grad.addColorStop(0, `hsl(${hue}, 100%, 74%)`);
      grad.addColorStop(1, `hsl(${(hue + 36) % 360}, 95%, 52%)`);
      ctx.fillStyle = grad;
      roundRect(ctx, x, floor - bh, bw, bh, Math.min(8, bw / 2));
      ctx.fill();

      ctx.globalAlpha = 0.28;
      const reflectH = Math.min(bh * 0.38, Math.max(0, stageH - floor - 8));
      roundRect(ctx, x, floor + 6, bw, reflectH, Math.min(8, bw / 2));
      ctx.fill();
      ctx.globalAlpha = 1;

      ctx.fillStyle = `hsla(${hue}, 100%, 86%, 0.95)`;
      const capY = floor - peak * maxH - 6;
      roundRect(ctx, x, capY, bw, 3, 2);
      ctx.fill();
    }
  }

  private drawWave(
    ctx: CanvasRenderingContext2D,
    w: number,
    stageH: number,
    wave: Uint8Array | null,
    bass: number,
    mid: number,
  ): void {
    const top = 84;
    const room = Math.max(80, stageH - top);
    const midY = top + room * 0.5;
    const amp = room * (0.34 + bass * 0.06);
    if (!wave || wave.length < 2) {
      ctx.strokeStyle = "rgba(122, 240, 255, 0.35)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, midY);
      ctx.lineTo(w, midY);
      ctx.stroke();
      return;
    }
    const gain = this.trackWaveGain(wave);
    ctx.beginPath();
    const steps = 240;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const index = Math.min(wave.length - 1, Math.floor(t * (wave.length - 1)));
      const sample = Math.max(-1, Math.min(1, ((wave[index] - 128) / 128) * gain));
      const x = t * w;
      const y = midY + sample * amp;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = `hsl(${(this.hue + 150) % 360}, 100%, 70%)`;
    ctx.lineWidth = 3 + mid * 3;
    ctx.shadowColor = `hsla(${this.hue}, 100%, 60%, 0.9)`;
    ctx.shadowBlur = 18;
    ctx.stroke();
    ctx.lineTo(w, midY + amp);
    ctx.lineTo(0, midY + amp);
    ctx.closePath();
    const fill = ctx.createLinearGradient(0, midY - amp, 0, midY + amp);
    fill.addColorStop(0, `hsla(${this.hue}, 100%, 62%, 0.05)`);
    fill.addColorStop(0.55, `hsla(${this.hue}, 100%, 60%, 0.28)`);
    fill.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = fill;
    ctx.shadowBlur = 0;
    ctx.fill();

    ctx.globalAlpha = 0.45;
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      let sample = 0;
      if (wave && wave.length > 1) {
        const index = Math.min(wave.length - 1, Math.floor((1 - t) * (wave.length - 1)));
        sample = Math.max(-1, Math.min(1, ((wave[index] - 128) / 128) * gain));
      }
      const x = t * w;
      const y = midY - sample * amp * 0.65;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = `hsl(${(this.hue + 40) % 360}, 100%, 76%)`;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
  }

  private drawOrbit(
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
    const top = 88;
    const room = Math.max(120, stageH - top);
    const cx = w * 0.5;
    const cy = top + room * 0.48;
    const energy = Math.min(1, bass * 0.55 + mid * 0.7 + high * 0.45);
    const r = Math.min(w * 0.16, (room * 0.42) / 2.55) * (1 + bass * 0.05);
    ctx.save();
    ctx.translate(cx, cy);

    ctx.strokeStyle = `hsla(${this.hue}, 100%, 70%, 0.35)`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.85, 0, Math.PI * 2);
    ctx.stroke();

    const ring = Math.min(48, Math.floor(Math.min(w, h) / 18));
    for (let i = 0; i < ring; i++) {
      const value = levelAt(freq, i, ring);
      const angle = (i / ring) * Math.PI * 2 - Math.PI / 2;
      const inner = r * 1.45;
      const outer = inner + 8 + value * r * 0.85;
      ctx.strokeStyle = `hsl(${(this.hue + i * 6) % 360}, 100%, 66%)`;
      ctx.lineWidth = Math.max(2, (Math.PI * 2 * inner) / ring - 3);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(Math.cos(angle) * inner, Math.sin(angle) * inner);
      ctx.lineTo(Math.cos(angle) * outer, Math.sin(angle) * outer);
      ctx.stroke();
    }

    const head = ctx.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.1, 0, 0, r);
    head.addColorStop(0, "#ffe7f6");
    head.addColorStop(0.42, `hsl(${(this.hue + 320) % 360}, 95%, 64%)`);
    head.addColorStop(1, `hsl(${this.hue}, 80%, 42%)`);
    ctx.fillStyle = head;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = `hsla(${(this.hue + 180) % 360}, 90%, 70%, 0.9)`;
    ctx.lineWidth = Math.max(4, r * 0.07);
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.08, Math.PI * 1.15, Math.PI * 1.85);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.08, Math.PI * 1.15, Math.PI * -0.15, true);
    ctx.stroke();

    const eyeY = -r * 0.16;
    const eyeDx = r * 0.33;
    const eyeRx = r * 0.13;
    const squint = Math.max(r * 0.045, r * (0.16 - high * 0.08));
    const look = Math.sin(this.hue / 40) * eyeRx * 0.25;
    for (const side of [-1, 1]) {
      ctx.fillStyle = "#1a0c24";
      ctx.beginPath();
      ctx.ellipse(side * eyeDx, eyeY, eyeRx, squint, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.beginPath();
      ctx.arc(side * eyeDx - eyeRx * 0.25 + look, eyeY - squint * 0.25, eyeRx * 0.28, 0, Math.PI * 2);
      ctx.fill();
    }

    const smile = r * (0.1 + mid * 0.34);
    ctx.fillStyle = "#3a1238";
    ctx.strokeStyle = "#1a0c24";
    ctx.lineWidth = Math.max(2, r * 0.035);
    ctx.beginPath();
    ctx.ellipse(0, r * 0.28, r * 0.38, smile, 0, 0, Math.PI);
    ctx.fill();
    ctx.stroke();

    ctx.restore();
    this.spawnParticles(cx, cy, r, energy, calm);
    this.stepParticles(ctx, dt);
  }

  private spawnParticles(cx: number, cy: number, radius: number, energy: number, calm: boolean): void {
    if (energy < 0.03) return;
    const budget = calm ? 36 : 160;
    const births = Math.min(calm ? 1 : 5, Math.ceil(energy * (calm ? 2 : 6)));
    for (let i = 0; i < births && this.particles.length < budget; i++) {
      const angle = Math.random() * Math.PI * 2;
      const dist = radius * (1.55 + Math.random() * 0.35);
      const speed = 40 + energy * 260;
      this.particles.push({
        x: cx + Math.cos(angle) * dist,
        y: cy + Math.sin(angle) * dist,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed * 0.75,
        life: 0,
        max: 0.8 + Math.random() * 1.3,
        size: 3.5 + Math.random() * 6,
        hue: (this.hue + Math.random() * 80) % 360,
      });
    }
  }

  private stepParticles(ctx: CanvasRenderingContext2D, dt: number): void {
    const next: Particle[] = [];
    for (const particle of this.particles) {
      particle.life += dt;
      if (particle.life >= particle.max) continue;
      particle.vy += 18 * dt;
      const spin = 1.4 * dt;
      const vx = particle.vx * Math.cos(spin) - particle.vy * Math.sin(spin);
      const vy = particle.vx * Math.sin(spin) + particle.vy * Math.cos(spin);
      particle.vx = vx;
      particle.vy = vy;
      particle.x += particle.vx * dt;
      particle.y += particle.vy * dt;
      const fade = 1 - particle.life / particle.max;
      ctx.fillStyle = `hsla(${particle.hue}, 100%, 68%, ${fade})`;
      ctx.beginPath();
      ctx.arc(particle.x, particle.y, particle.size * fade, 0, Math.PI * 2);
      ctx.fill();
      next.push(particle);
    }
    this.particles = next;
  }

  private trackWaveGain(wave: Uint8Array): number {
    let peak = 0;
    for (let i = 0; i < wave.length; i += 4) {
      const deviation = Math.abs(wave[i] - 128);
      if (deviation > peak) peak = deviation;
    }
    const desired = Math.min(12, 108 / Math.max(peak, 4));
    const follow = desired > this.waveScale ? 0.45 : 0.08;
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
  if (freq.length < 8) {
    return 0.18 + Math.sin(index * 0.7 + performance.now() / 400) * 0.08;
  }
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
  const tilt = 1 + (index / count) * 0.9;
  return Math.min(1, Math.pow(avg * tilt, 0.9));
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}
