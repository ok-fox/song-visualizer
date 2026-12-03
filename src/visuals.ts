import type { AudioEngine } from "./audio";

export type VizMode = "bars" | "wave" | "orbit";

type Vec = { x: number; y: number; z: number };
type Screen = { x: number; y: number; z: number };

const IDLE = new Uint8Array(new ArrayBuffer(128));
const PHI = (1 + Math.sqrt(5)) / 2;

const SOLID = normalizeAll([
  [-1, PHI, 0],
  [1, PHI, 0],
  [-1, -PHI, 0],
  [1, -PHI, 0],
  [0, -1, PHI],
  [0, 1, PHI],
  [0, -1, -PHI],
  [0, 1, -PHI],
  [PHI, 0, -1],
  [PHI, 0, 1],
  [-PHI, 0, -1],
  [-PHI, 0, 1],
]);

const EDGES: [number, number][] = [];
for (let i = 0; i < SOLID.length; i++) {
  for (let j = i + 1; j < SOLID.length; j++) {
    const a = SOLID[i];
    const b = SOLID[j];
    const d = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
    if (d < 1.15) EDGES.push([i, j]);
  }
}

export class Visualizer {
  mode: VizMode = "bars";
  private ctx: CanvasRenderingContext2D;
  private waveScale = 3;
  private last = 0;
  private spin = 0.4;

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
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.spin += dt * (calm ? 0.04 : 0.16 + bass * 0.12);

    ctx.fillStyle = "#07080a";
    ctx.fillRect(0, 0, w, h);
    const stageH = this.stageBottom(h);
    this.vignette(ctx, w, stageH);

    if (this.mode === "bars") this.drawField(ctx, w, stageH, freq);
    else if (this.mode === "wave") this.drawTrace(ctx, w, stageH, wave);
    else this.drawHalo(ctx, w, stageH, freq, bass, mid);
  }

  private stageBottom(h: number): number {
    const deck = document.querySelector(".deck");
    if (!deck) return h;
    return Math.max(180, Math.min(h, deck.getBoundingClientRect().top - 8));
  }

  private vignette(ctx: CanvasRenderingContext2D, w: number, stageH: number): void {
    const glow = ctx.createRadialGradient(w * 0.5, stageH * 0.58, 20, w * 0.5, stageH * 0.5, Math.max(w, stageH) * 0.62);
    glow.addColorStop(0, "rgba(90, 62, 32, 0.16)");
    glow.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, stageH);
  }

  private project(p: Vec, w: number, stageH: number, yaw: number): Screen | null {
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    const x = p.x * cy - p.z * sy;
    const z0 = p.x * sy + p.z * cy;
    const pitch = 0.42;
    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);
    const y = p.y * cp - z0 * sp;
    const z = p.y * sp + z0 * cp;
    const depth = z + 4.4;
    if (depth < 0.35) return null;
    const f = Math.min(w, stageH) * 0.92 / depth;
    return { x: w * 0.5 + x * f, y: stageH * 0.66 - y * f, z: depth };
  }

  private line(ctx: CanvasRenderingContext2D, a: Screen | null, b: Screen | null, alpha: number, color: string): void {
    if (!a || !b) return;
    ctx.strokeStyle = color;
    ctx.globalAlpha = alpha;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }

  private drawFloor(ctx: CanvasRenderingContext2D, w: number, stageH: number, yaw: number): void {
    for (let x = -6; x <= 6; x += 1) {
      const a = this.project({ x, y: 0, z: 0.4 }, w, stageH, yaw);
      const b = this.project({ x, y: 0, z: 6.2 }, w, stageH, yaw);
      this.line(ctx, a, b, 0.09, "rgba(231, 226, 214, 1)");
    }
    for (let z = 0.6; z <= 6.2; z += 0.7) {
      const a = this.project({ x: -6, y: 0, z }, w, stageH, yaw);
      const b = this.project({ x: 6, y: 0, z }, w, stageH, yaw);
      this.line(ctx, a, b, 0.07, "rgba(231, 226, 214, 1)");
    }
    ctx.globalAlpha = 1;
  }

  private drawField(ctx: CanvasRenderingContext2D, w: number, stageH: number, freq: Uint8Array): void {
    const narrow = w < 720;
    const yaw = (narrow ? 0.22 : 0.48) + Math.sin(this.spin * 0.35) * 0.05;
    const span = narrow ? 4.2 : 7.2;
    this.drawFloor(ctx, w, stageH, yaw);
    const cols = narrow ? 12 : 16;
    const rows = narrow ? 6 : 8;
    const cells: { x: number; z: number; h: number; level: number }[] = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const u = c / (cols - 1);
        const v = r / (rows - 1);
        const level = levelAt(freq, c + r * 0.35, cols);
        cells.push({
          x: (u - 0.5) * span,
          z: 1.1 + v * (narrow ? 3.6 : 4.8),
          h: 0.05 + level * (2.4 - v * 0.6),
          level,
        });
      }
    }
    cells.sort((a, b) => b.z - a.z);
    for (const cell of cells) this.column(ctx, w, stageH, yaw, cell.x, cell.z, cell.h, cell.level);
    ctx.globalAlpha = 1;
  }

  private column(
    ctx: CanvasRenderingContext2D,
    w: number,
    stageH: number,
    yaw: number,
    x: number,
    z: number,
    height: number,
    level: number,
  ): void {
    const s = 0.16;
    const pts = [
      { x: x - s, y: 0, z: z - s },
      { x: x + s, y: 0, z: z - s },
      { x: x + s, y: height, z: z - s },
      { x: x - s, y: height, z: z - s },
      { x: x - s, y: 0, z: z + s },
      { x: x + s, y: 0, z: z + s },
      { x: x + s, y: height, z: z + s },
      { x: x - s, y: height, z: z + s },
    ].map((p) => this.project(p, w, stageH, yaw));
    const depth = pts[0]?.z ?? 4;
    const fog = Math.max(0.12, Math.min(0.95, 1.45 - depth * 0.16));
    const shade = 0.28 + level * 0.72;
    this.face(ctx, [pts[4], pts[5], pts[6], pts[7]], `rgba(168, 158, 142, ${fog * shade * 0.35})`);
    this.face(ctx, [pts[0], pts[1], pts[2], pts[3]], `rgba(231, 226, 214, ${fog * shade * 0.55})`);
    this.face(ctx, [pts[3], pts[2], pts[6], pts[7]], level > 0.45 ? `rgba(224, 176, 114, ${fog})` : `rgba(231, 226, 214, ${fog * 0.8})`);
  }

  private face(ctx: CanvasRenderingContext2D, pts: (Screen | null)[], color: string): void {
    if (pts.some((p) => !p)) return;
    const [a, b, c, d] = pts as Screen[];
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.lineTo(c.x, c.y);
    ctx.lineTo(d.x, d.y);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  }

  private drawTrace(ctx: CanvasRenderingContext2D, w: number, stageH: number, wave: Uint8Array | null): void {
    const yaw = 0.35;
    this.drawFloor(ctx, w, stageH, yaw);
    const steps = 90;
    const gain = wave && wave.length > 2 ? this.trackWaveGain(wave) : 1;
    const crest: (Screen | null)[] = [];
    const foot: (Screen | null)[] = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      let sample = 0;
      if (wave && wave.length > 2) {
        const index = Math.min(wave.length - 1, Math.floor(t * (wave.length - 1)));
        sample = Math.max(-1, Math.min(1, ((wave[index] - 128) / 128) * gain));
      }
      const x = (t - 0.5) * 8;
      const y = sample * 1.35;
      const z = 2.1 + Math.sin(t * Math.PI) * 0.8;
      crest.push(this.project({ x, y, z }, w, stageH, yaw));
      foot.push(this.project({ x, y: 0, z: z + 0.45 }, w, stageH, yaw));
    }
    for (let i = 0; i < steps; i++) {
      this.face(ctx, [crest[i], crest[i + 1], foot[i + 1], foot[i]], "rgba(224, 176, 114, 0.08)");
    }
    ctx.beginPath();
    let started = false;
    for (const p of crest) {
      if (!p) continue;
      if (!started) {
        ctx.moveTo(p.x, p.y);
        started = true;
      } else ctx.lineTo(p.x, p.y);
    }
    ctx.strokeStyle = "rgba(231, 226, 214, 0.92)";
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  private drawHalo(
    ctx: CanvasRenderingContext2D,
    w: number,
    stageH: number,
    freq: Uint8Array,
    bass: number,
    mid: number,
  ): void {
    const yaw = this.spin;
    this.drawFloor(ctx, w, stageH, yaw * 0.15);
    const scale = 1.35 + bass * 0.18;
    const points = SOLID.map((v, i) => {
      const level = levelAt(freq, i, SOLID.length);
      const mag = scale * (1 + level * 0.55);
      const spun = spinVec(v, this.spin * 0.7, this.spin * 1.1);
      return this.project(
        { x: spun.x * mag, y: spun.y * mag + 1.15, z: spun.z * mag + 2.6 },
        w,
        stageH,
        0.2,
      );
    });
    const edges = EDGES.map(([a, b]) => ({
      a: points[a],
      b: points[b],
      z: ((points[a]?.z ?? 9) + (points[b]?.z ?? 9)) / 2,
    }));
    edges.sort((p, q) => q.z - p.z);
    for (const edge of edges) {
      const fog = Math.max(0.15, Math.min(0.95, 1.5 - edge.z * 0.12));
      this.line(ctx, edge.a, edge.b, fog, mid > 0.35 ? "rgba(224, 176, 114, 1)" : "rgba(231, 226, 214, 1)");
    }

    ctx.beginPath();
    const ring = 48;
    let moved = false;
    for (let i = 0; i <= ring; i++) {
      const a = (i / ring) * Math.PI * 2 + this.spin;
      const p = this.project(
        {
          x: Math.cos(a) * (1.9 + bass * 0.15),
          y: 1.15,
          z: Math.sin(a) * (1.9 + bass * 0.15) + 2.6,
        },
        w,
        stageH,
        0.2,
      );
      if (!p) continue;
      if (!moved) {
        ctx.moveTo(p.x, p.y);
        moved = true;
      } else ctx.lineTo(p.x, p.y);
    }
    ctx.strokeStyle = "rgba(224, 176, 114, 0.45)";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  private trackWaveGain(wave: Uint8Array): number {
    let peak = 0;
    for (let i = 0; i < wave.length; i += 4) {
      const deviation = Math.abs(wave[i] - 128);
      if (deviation > peak) peak = deviation;
    }
    const desired = Math.min(6, 90 / Math.max(peak, 6));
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
  if (freq.length < 8) return 0.04;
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
  return Math.min(1, Math.pow(avg * (1 + (index / Math.max(count, 1)) * 0.65), 0.85));
}

function normalizeAll(raw: number[][]): Vec[] {
  return raw.map(([x, y, z]) => {
    const m = Math.hypot(x, y, z) || 1;
    return { x: x / m, y: y / m, z: z / m };
  });
}

function spinVec(v: Vec, ax: number, ay: number): Vec {
  const cx = Math.cos(ax);
  const sx = Math.sin(ax);
  const y = v.y * cx - v.z * sx;
  const z1 = v.y * sx + v.z * cx;
  const cy = Math.cos(ay);
  const sy = Math.sin(ay);
  return { x: v.x * cy + z1 * sy, y, z: -v.x * sy + z1 * cy };
}
