import type { AudioEngine } from "./audio";

export type VizMode = "bars" | "wave" | "orbit";

type Vec = { x: number; y: number; z: number };
type Screen = { x: number; y: number; z: number };
type Rgb = [number, number, number];

const IDLE = new Uint8Array(new ArrayBuffer(128));
const PHI = (1 + Math.sqrt(5)) / 2;
const MAJOR = [1, 0, 1, 0, 1, 1, 0, 1, 0, 1, 0, 1];
const FACES: [number, number, number, number][] = [
  [0, 1, 2, 3],
  [4, 5, 6, 7],
  [0, 4, 7, 3],
  [1, 5, 6, 2],
  [3, 2, 6, 7],
];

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
    if (Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 1.15) EDGES.push([i, j]);
  }
}

export class Visualizer {
  mode: VizMode = "bars";
  private ctx: CanvasRenderingContext2D;
  private waveScale = 3;
  private last = 0;
  private spin = 0.4;
  private yaw = 0.62;
  private pitch = 0.2;
  private dist = 4.6;
  private velYaw = 0;
  private velPitch = 0;
  private dragging = false;
  private userMoved = false;
  private pointers = new Map<number, { x: number; y: number }>();
  private pinch = 0;
  private pinchDist = 4.6;
  private bass = 0;
  private lowMid = 0;
  private mid = 0;
  private high = 0;
  private air = 0;
  private tonal = 0;
  private root = 0;
  private chroma = new Array<number>(12).fill(0);
  private viewW = 1;
  private viewH = 1;

  constructor(
    private canvas: HTMLCanvasElement,
    private engine: AudioEngine,
  ) {
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) throw new Error("Canvas is unavailable");
    this.ctx = ctx;
    this.bindPointer();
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

  private bindPointer(): void {
    const canvas = this.canvas;
    canvas.addEventListener("pointerdown", (event) => {
      if (event.pointerType === "mouse" && event.button !== 0) return;
      this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      canvas.setPointerCapture(event.pointerId);
      this.userMoved = true;
      this.velYaw = 0;
      this.velPitch = 0;
      this.dragging = this.pointers.size === 1;
      if (this.pointers.size === 2) {
        this.pinch = this.pointerGap();
        this.pinchDist = this.dist;
        this.dragging = false;
      }
      canvas.classList.add("dragging");
    });
    canvas.addEventListener("pointermove", (event) => {
      const prev = this.pointers.get(event.pointerId);
      if (!prev) return;
      const next = { x: event.clientX, y: event.clientY };
      this.pointers.set(event.pointerId, next);
      if (this.pointers.size >= 2 && this.pinch > 0) {
        const gap = this.pointerGap();
        if (gap > 0) this.dist = clamp(this.pinchDist * (this.pinch / gap), 2.5, 9);
        return;
      }
      const dx = next.x - prev.x;
      const dy = next.y - prev.y;
      this.velYaw = dx * 0.0055;
      this.velPitch = dy * 0.004;
      this.yaw += this.velYaw;
      this.pitch = clamp(this.pitch + this.velPitch, -0.25, 1.15);
    });
    const end = (event: PointerEvent) => {
      this.pointers.delete(event.pointerId);
      if (this.pointers.size === 0) {
        this.dragging = false;
        this.pinch = 0;
        canvas.classList.remove("dragging");
      } else if (this.pointers.size === 1) {
        this.dragging = true;
        this.pinch = 0;
      }
    };
    canvas.addEventListener("pointerup", end);
    canvas.addEventListener("pointercancel", end);
    canvas.addEventListener(
      "wheel",
      (event) => {
        event.preventDefault();
        this.dist = clamp(this.dist + event.deltaY * 0.003, 2.5, 9);
        this.userMoved = true;
      },
      { passive: false },
    );
  }

  private pointerGap(): number {
    const pts = [...this.pointers.values()];
    if (pts.length < 2) return 0;
    return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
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
    this.viewW = w;
    const stageH = this.stageBottom(h);
    this.viewH = stageH;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!this.dragging) {
      this.yaw += this.velYaw;
      this.pitch = clamp(this.pitch + this.velPitch, -0.25, 1.15);
      this.velYaw *= 0.9;
      this.velPitch *= 0.9;
      if (!calm && !this.userMoved) this.yaw += dt * (0.06 + this.bass * 0.1);
    }
    this.spin += dt * (calm ? 0.03 : 0.12 + this.mid * 0.2 + this.high * 0.15);

    const sample = this.engine.audible ? this.engine.sample() : null;
    const freq = sample?.freq ?? IDLE;
    const wave = sample?.wave ?? null;
    this.listen(freq, this.engine.sampleRate);

    const ctx = this.ctx;
    const sky = ctx.createLinearGradient(0, 0, 0, stageH);
    sky.addColorStop(0, "#040712");
    sky.addColorStop(0.5, "#070814");
    sky.addColorStop(1, "#140812");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#07080a";
    ctx.fillRect(0, stageH, w, h - stageH);
    this.vignette(ctx, w, stageH);

    const bob = this.pitch + this.bass * 0.06;
    const saved = this.pitch;
    this.pitch = bob;
    if (this.mode === "bars") this.drawField(ctx, w, freq);
    else if (this.mode === "wave") this.drawTrace(ctx, w, wave);
    else this.drawHalo(ctx, freq);
    this.pitch = saved;
    ctx.globalAlpha = 1;
  }

  private stageBottom(h: number): number {
    const deck = document.querySelector(".deck");
    if (!deck) return h;
    return Math.max(180, Math.min(h, deck.getBoundingClientRect().top - 8));
  }

  private listen(freq: Uint8Array, sampleRate: number): void {
    const nextBass = hzEnergy(freq, sampleRate, 28, 140);
    const nextLow = hzEnergy(freq, sampleRate, 140, 420);
    const nextMid = hzEnergy(freq, sampleRate, 420, 1800);
    const nextHigh = hzEnergy(freq, sampleRate, 1800, 6000);
    const nextAir = hzEnergy(freq, sampleRate, 6000, 14000);
    const ear = chromaOf(freq, sampleRate);
    const follow = (current: number, next: number, rate: number) => current + (next - current) * rate;
    this.bass = follow(this.bass, nextBass, 0.14);
    this.lowMid = follow(this.lowMid, nextLow, 0.2);
    this.mid = follow(this.mid, nextMid, 0.24);
    this.high = follow(this.high, nextHigh, 0.38);
    this.air = follow(this.air, nextAir, 0.45);
    this.tonal = follow(this.tonal, ear.tonal, 0.08);
    this.root = ear.root;
    for (let i = 0; i < 12; i++) this.chroma[i] = follow(this.chroma[i], ear.bins[i], 0.12);
  }

  private vignette(ctx: CanvasRenderingContext2D, w: number, stageH: number): void {
    const glow = ctx.createRadialGradient(w * 0.5, stageH * 0.62, 30, w * 0.5, stageH * 0.5, Math.max(w, stageH) * 0.7);
    const heat = 0.16 + this.bass * 0.28;
    glow.addColorStop(0, `rgba(255, 140, 40, ${heat})`);
    glow.addColorStop(0.42, "rgba(20, 90, 160, 0.16)");
    glow.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, stageH);
  }

  private project(p: Vec): Screen | null {
    const cy = Math.cos(this.yaw);
    const sy = Math.sin(this.yaw);
    const x = p.x * cy - p.z * sy;
    const z0 = p.x * sy + p.z * cy;
    const cp = Math.cos(this.pitch);
    const sp = Math.sin(this.pitch);
    const y = p.y * cp - z0 * sp;
    const z = p.y * sp + z0 * cp;
    const depth = z + this.dist;
    if (depth < 0.28) return null;
    const f = Math.min(this.viewW, this.viewH) * 1.05 / depth;
    return { x: this.viewW * 0.5 + x * f, y: this.viewH * 0.62 - y * f, z: depth };
  }

  private tone(depth: number, energy: number, role = 0.5): { rgb: Rgb; alpha: number } {
    const amber: Rgb = [255, 164, 42];
    const cyan: Rgb = [42, 226, 255];
    const magenta: Rgb = [255, 58, 196];
    const base = role < 0.5 ? mix(amber, cyan, role * 2) : mix(cyan, magenta, (role - 0.5) * 2);
    const pitch = mix([255, 92, 36], [92, 132, 255], this.root / 11);
    let rgb = mix(base, pitch, 0.14 + this.tonal * 0.28);
    const light = 0.78 + energy * 0.5;
    const t = clamp((depth - 0.4) / 7.2, 0, 1);
    rgb = [
      clamp(rgb[0] * light * (1 - t * 0.25), 0, 255),
      clamp(rgb[1] * light * (1 - t * 0.18), 0, 255),
      clamp(rgb[2] * light, 0, 255),
    ];
    const alpha = (0.55 + (1 - t) * 0.4) * (0.62 + energy * 0.4);
    return { rgb, alpha: clamp(alpha, 0.35, 1) };
  }

  private paint(rgb: Rgb, alpha: number): string {
    return `rgba(${rgb[0] | 0},${rgb[1] | 0},${rgb[2] | 0},${alpha})`;
  }

  private glowLine(
    ctx: CanvasRenderingContext2D,
    a: Screen | null,
    b: Screen | null,
    rgb: Rgb,
    alpha: number,
    width = 1.2,
  ): void {
    this.line(ctx, a, b, alpha * 0.28, this.paint(rgb, 1), width * 5);
    this.line(ctx, a, b, alpha, this.paint(rgb, 1), width);
  }

  private line(ctx: CanvasRenderingContext2D, a: Screen | null, b: Screen | null, alpha: number, color: string, width = 1): void {
    if (!a || !b) return;
    ctx.strokeStyle = color;
    ctx.globalAlpha = alpha;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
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

  private drawFloor(ctx: CanvasRenderingContext2D): void {
    for (let x = -5; x <= 5; x += 1) {
      const a = this.project({ x, y: 0, z: -2.2 });
      const b = this.project({ x, y: 0, z: 3.4 });
      const depth = ((a?.z ?? 5) + (b?.z ?? 5)) / 2;
      const tone = this.tone(depth, 0.45 + this.bass * 0.5, this.bass > this.mid ? 0.05 : 0.45);
      this.glowLine(ctx, a, b, tone.rgb, tone.alpha * 0.7, 1);
    }
    for (let z = -2.2; z <= 3.4; z += 0.7) {
      const a = this.project({ x: -5, y: 0, z });
      const b = this.project({ x: 5, y: 0, z });
      const depth = a?.z ?? b?.z ?? 5;
      const tone = this.tone(depth, 0.4 + this.lowMid * 0.4, 0.42);
      this.glowLine(ctx, a, b, tone.rgb, tone.alpha * 0.62, 1);
    }
    ctx.globalAlpha = 1;
  }

  private drawField(ctx: CanvasRenderingContext2D, w: number, freq: Uint8Array): void {
    this.drawFloor(ctx);
    const narrow = w < 720;
    const cols = narrow ? 8 : 11;
    const rows = 6;
    const span = narrow ? 4.6 : 6.8;
    const cells: { x: number; z: number; h: number; s: number; energy: number; role: number }[] = [];
    const bands = [
      { lo: 28, hi: 160, drive: this.bass, scale: 2.7, size: 0.2 },
      { lo: 160, hi: 1800, drive: this.mid, scale: 2.05, size: 0.14 },
      { lo: 1800, hi: 9000, drive: this.high, scale: 1.25, size: 0.08 },
    ];
    for (let r = 0; r < rows; r++) {
      const v = r / (rows - 1);
      const band = bands[v < 0.34 ? 0 : v < 0.67 ? 1 : 2];
      for (let c = 0; c < cols; c++) {
        const u = c / (cols - 1);
        const slice = hzSlice(freq, this.engine.sampleRate, band.lo, band.hi, c, cols);
        const pitch = this.chroma[c % 12];
        const energy = clamp(band.drive * 0.55 + slice * 0.45 + pitch * this.tonal * 0.15, 0, 1);
        cells.push({
          x: (u - 0.5) * span,
          z: -1.6 + v * 4.4,
          h: 0.06 + energy * band.scale,
          s: band.size,
          energy,
          role: v < 0.34 ? 0 : v < 0.67 ? 0.5 : 1,
        });
      }
    }
    cells.sort((a, b) => {
      const za = this.project({ x: a.x, y: 0, z: a.z })?.z ?? 0;
      const zb = this.project({ x: b.x, y: 0, z: b.z })?.z ?? 0;
      return zb - za;
    });
    for (const cell of cells) this.column(ctx, cell.x, cell.z, cell.h, cell.s, cell.energy, cell.role);
  }

  private column(
    ctx: CanvasRenderingContext2D,
    x: number,
    z: number,
    height: number,
    s: number,
    energy: number,
    role: number,
  ): void {
    const lift = this.bass * 0.12;
    const raw = [
      { x: x - s, y: lift, z: z - s },
      { x: x + s, y: lift, z: z - s },
      { x: x + s, y: lift + height, z: z - s },
      { x: x - s, y: lift + height, z: z - s },
      { x: x - s, y: lift, z: z + s },
      { x: x + s, y: lift, z: z + s },
      { x: x + s, y: lift + height, z: z + s },
      { x: x - s, y: lift + height, z: z + s },
    ].map((p) => this.project(p));
    const shadow = [
      this.project({ x: x - s * 1.3, y: 0.01, z: z - s }),
      this.project({ x: x + s * 1.3, y: 0.01, z: z - s }),
      this.project({ x: x + s * 1.3, y: 0.01, z: z + s * 1.6 }),
      this.project({ x: x - s * 1.3, y: 0.01, z: z + s * 1.6 }),
    ];
    const depth = raw[0]?.z ?? 4;
    const tone = this.tone(depth, energy, role);
    const body: Rgb = [tone.rgb[0] * 0.22, tone.rgb[1] * 0.22, tone.rgb[2] * 0.28];
    this.face(ctx, shadow, this.paint(tone.rgb, tone.alpha * 0.16));
    const order = FACES.map((face, index) => {
      const pts = face.map((corner) => raw[corner]);
      const zed = pts.reduce((sum, p) => sum + (p?.z ?? 9), 0) / 4;
      return { pts, zed, top: index === 4 };
    }).sort((a, b) => b.zed - a.zed);
    for (const face of order) {
      const fill = face.top ? mix(body, tone.rgb, 0.55) : body;
      this.face(ctx, face.pts, this.paint(fill, face.top ? 0.9 : 0.72));
      const [a, b, c, d] = face.pts;
      this.glowLine(ctx, a, b, tone.rgb, tone.alpha * (face.top ? 1 : 0.72), face.top ? 1.5 : 1);
      this.glowLine(ctx, b, c, tone.rgb, tone.alpha * 0.8, 1);
      this.glowLine(ctx, c, d, tone.rgb, tone.alpha * 0.8, 1);
      this.glowLine(ctx, d, a, tone.rgb, tone.alpha * 0.8, 1);
    }
  }

  private drawTrace(ctx: CanvasRenderingContext2D, w: number, wave: Uint8Array | null): void {
    this.drawFloor(ctx);
    const steps = w < 720 ? 64 : 96;
    const gain = wave && wave.length > 2 ? this.trackWaveGain(wave) : 1;
    const bass: (Screen | null)[] = [];
    const mid: (Screen | null)[] = [];
    const high: (Screen | null)[] = [];
    const foot: (Screen | null)[] = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = (t - 0.5) * 7.2;
      let sample = 0;
      let edge = 0;
      if (wave && wave.length > 2) {
        const index = Math.min(wave.length - 2, Math.floor(t * (wave.length - 2)));
        sample = clamp(((wave[index] - 128) / 128) * gain, -1, 1);
        edge = clamp(((wave[index + 1] - wave[index]) / 128) * gain, -1, 1);
      }
      const z = -0.2 + Math.sin(t * Math.PI) * 1.1;
      bass.push(this.project({ x, y: 0.15 + this.bass * (0.7 + Math.sin(t * 6 + this.spin) * 0.25), z: z - 0.7 }));
      mid.push(this.project({ x, y: 0.35 + sample * (1.1 + this.mid), z }));
      high.push(this.project({ x: x * 0.92, y: 1.15 + edge * this.high * 1.4 + this.air * 0.4, z: z + 0.85 }));
      foot.push(this.project({ x, y: 0, z: z + 0.2 }));
    }
    for (let i = 0; i < steps; i++) {
      const tone = this.tone(mid[i]?.z ?? 3, this.mid, 0.5);
      this.face(ctx, [mid[i], mid[i + 1], foot[i + 1], foot[i]], this.paint(tone.rgb, 0.1 + this.mid * 0.14));
    }
    this.strokePath(ctx, bass, this.tone(2.2, this.bass, 0), 2.6);
    this.strokePath(ctx, mid, this.tone(3.2, 0.6 + this.mid, 0.5), 1.6);
    this.strokePath(ctx, high, this.tone(5.2, 0.5 + this.high + this.air, 1), 1.2);
  }

  private strokePath(ctx: CanvasRenderingContext2D, pts: (Screen | null)[], tone: { rgb: Rgb; alpha: number }, width: number): void {
    const draw = (alpha: number, size: number) => {
      ctx.beginPath();
      let started = false;
      for (const p of pts) {
        if (!p) continue;
        if (!started) {
          ctx.moveTo(p.x, p.y);
          started = true;
        } else ctx.lineTo(p.x, p.y);
      }
      ctx.strokeStyle = this.paint(tone.rgb, 1);
      ctx.globalAlpha = alpha;
      ctx.lineWidth = size;
      ctx.stroke();
    };
    draw(tone.alpha * 0.28, width * 5);
    draw(Math.max(tone.alpha, 0.7), width);
    ctx.globalAlpha = 1;
  }

  private drawHalo(ctx: CanvasRenderingContext2D, freq: Uint8Array): void {
    this.drawFloor(ctx);
    this.shell(ctx, freq, 1.15 + this.bass * 0.55, 0.55 + this.mid * 0.4, this.spin * 0.65, 1.2, 0.08);
    this.shell(ctx, freq, 0.62 + this.high * 0.35, 0.25 + this.air * 0.7, -this.spin * 1.15, 1.7, 0.95);
    this.ring(ctx, 2.05 + this.bass * 0.35, 0.15 + this.lowMid * 0.2, this.tone(3.1, 0.7 + this.bass, 0));
    this.ring(ctx, 2.7 + this.high * 0.4, 0.85, this.tone(5.4, 0.65 + this.air, 1));
  }

  private shell(
    ctx: CanvasRenderingContext2D,
    freq: Uint8Array,
    scale: number,
    spread: number,
    turn: number,
    lift: number,
    role: number,
  ): void {
    const points = SOLID.map((v, i) => {
      const slice = hzSlice(freq, this.engine.sampleRate, 40, 8000, i, SOLID.length);
      const note = this.chroma[i % 12];
      const mag = scale * (1 + (slice * 0.45 + note * this.tonal * 0.55) * spread);
      const spun = spinVec(v, turn * 0.7, turn);
      return this.project({ x: spun.x * mag, y: spun.y * mag + lift, z: spun.z * mag });
    });
    const edges = EDGES.map(([a, b]) => ({
      a: points[a],
      b: points[b],
      z: ((points[a]?.z ?? 9) + (points[b]?.z ?? 9)) / 2,
    })).sort((p, q) => q.z - p.z);
    for (const edge of edges) {
      const tone = this.tone(edge.z, 0.65 + this.mid * 0.3 + this.high * 0.2, role);
      this.glowLine(ctx, edge.a, edge.b, tone.rgb, tone.alpha, 1.2);
    }
    ctx.globalAlpha = 1;
  }

  private ring(ctx: CanvasRenderingContext2D, radius: number, y: number, tone: { rgb: Rgb; alpha: number }): void {
    ctx.beginPath();
    let moved = false;
    for (let i = 0; i <= 56; i++) {
      const a = (i / 56) * Math.PI * 2 + this.spin * 0.2;
      const p = this.project({ x: Math.cos(a) * radius, y, z: Math.sin(a) * radius });
      if (!p) continue;
      if (!moved) {
        ctx.moveTo(p.x, p.y);
        moved = true;
      } else ctx.lineTo(p.x, p.y);
    }
    ctx.strokeStyle = this.paint(tone.rgb, 1);
    ctx.globalAlpha = tone.alpha * 0.3;
    ctx.lineWidth = 6;
    ctx.stroke();
    ctx.globalAlpha = tone.alpha;
    ctx.lineWidth = 1.4;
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

function hzEnergy(freq: Uint8Array, sampleRate: number, lo: number, hi: number): number {
  const n = freq.length;
  if (n < 8) return 0;
  const binHz = sampleRate / (n * 2);
  const from = Math.max(1, Math.floor(lo / binHz));
  const to = Math.max(from + 1, Math.min(n - 1, Math.ceil(hi / binHz)));
  let sum = 0;
  for (let i = from; i <= to; i++) sum += freq[i];
  return sum / ((to - from + 1) * 255);
}

function hzSlice(freq: Uint8Array, sampleRate: number, lo: number, hi: number, index: number, count: number): number {
  const n = freq.length;
  if (n < 8) return 0;
  const binHz = sampleRate / (n * 2);
  const min = Math.log(Math.max(lo, binHz));
  const max = Math.log(Math.max(hi, lo + 1));
  const startHz = Math.exp(min + ((max - min) * index) / count);
  const endHz = Math.exp(min + ((max - min) * (index + 1)) / count);
  return hzEnergy(freq, sampleRate, startHz, endHz);
}

function chromaOf(freq: Uint8Array, sampleRate: number): { bins: number[]; root: number; tonal: number } {
  const bins = new Array<number>(12).fill(0);
  const n = freq.length;
  if (n < 8) return { bins, root: 0, tonal: 0 };
  const binHz = sampleRate / (n * 2);
  for (let i = 2; i < n; i++) {
    const hz = i * binHz;
    if (hz < 45 || hz > 4200) continue;
    const mag = freq[i] / 255;
    if (mag < 0.04) continue;
    const midi = 69 + 12 * Math.log2(hz / 440);
    const pc = ((Math.round(midi) % 12) + 12) % 12;
    bins[pc] += mag * mag;
  }
  const peak = Math.max(...bins, 0.0001);
  for (let i = 0; i < 12; i++) bins[i] /= peak;
  let root = 0;
  let fit = 0;
  for (let r = 0; r < 12; r++) {
    let score = 0;
    let mag = 0;
    for (let i = 0; i < 12; i++) {
      score += bins[i] * MAJOR[(i - r + 12) % 12];
      mag += bins[i];
    }
    const next = mag > 0 ? score / mag : 0;
    if (next > fit) {
      fit = next;
      root = r;
    }
  }
  return { bins, root, tonal: clamp((fit - 0.55) / 0.32, 0, 1) };
}

function clamp(value: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, value));
}

function mix(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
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
