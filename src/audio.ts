export class AudioEngine {
  readonly audio = new Audio();
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private mediaSource: MediaElementAudioSourceNode | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private micStream: MediaStream | null = null;
  private freq: Uint8Array<ArrayBuffer> | null = null;
  private wave: Uint8Array<ArrayBuffer> | null = null;
  private blobUrl: string | null = null;
  private gain: GainNode | null = null;
  private routing: "none" | "file" | "mic" = "none";
  private trackLabel = "Drop a file, or press play.";
  private level = 0.8;
  label = "Drop a file, or press play.";

  constructor() {
    this.audio.loop = true;
    this.audio.preload = "auto";
  }

  get isMic(): boolean {
    return this.routing === "mic";
  }

  get audible(): boolean {
    return this.routing === "mic" || (!this.audio.paused && !this.audio.ended);
  }

  private ensureGraph(): void {
    if (this.ctx) return;
    const ctx = new AudioContext();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0.78;
    analyser.minDecibels = -92;
    analyser.maxDecibels = -18;
    const gain = ctx.createGain();
    gain.gain.value = this.level;
    gain.connect(ctx.destination);
    this.ctx = ctx;
    this.analyser = analyser;
    this.gain = gain;
    this.freq = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
    this.wave = new Uint8Array(new ArrayBuffer(analyser.fftSize));
    this.mediaSource = ctx.createMediaElementSource(this.audio);
  }

  async unlock(): Promise<void> {
    this.ensureGraph();
    if (this.ctx!.state !== "running") await this.ctx!.resume();
  }

  get sampleRate(): number {
    return this.ctx?.sampleRate ?? 48000;
  }

  sample(): { freq: Uint8Array<ArrayBuffer>; wave: Uint8Array<ArrayBuffer> } | null {
    if (!this.analyser || !this.freq || !this.wave) return null;
    this.analyser.getByteFrequencyData(this.freq);
    this.analyser.getByteTimeDomainData(this.wave);
    return { freq: this.freq, wave: this.wave };
  }

  setVolume(level: number): void {
    this.level = Math.min(1, Math.max(0, level));
    if (this.gain) this.gain.gain.value = this.level;
  }

  async playExample(): Promise<void> {
    await this.playUrl(`${import.meta.env.BASE_URL}example.mp3`, "dissociate (instrumental) — noah faux");
  }

  async playFile(file: File): Promise<void> {
    this.ensureGraph();
    this.stopMic();
    this.useFileGraph();
    if (this.blobUrl) URL.revokeObjectURL(this.blobUrl);
    this.blobUrl = URL.createObjectURL(file);
    this.trackLabel = file.name.replace(/\.[^.]+$/, "");
    this.label = this.trackLabel;
    this.audio.src = this.blobUrl;
    const started = this.audio.play();
    await this.unlock();
    await started;
  }

  async togglePlayback(): Promise<void> {
    if (this.routing === "mic") this.stopMic();
    this.ensureGraph();
    this.useFileGraph();
    this.label = this.trackLabel;
    if (!this.audio.src) {
      await this.playExample();
      return;
    }
    if (this.audio.paused) {
      const started = this.audio.play();
      await this.unlock();
      await started;
    } else {
      this.audio.pause();
    }
  }

  async toggleMic(): Promise<boolean> {
    if (this.routing === "mic") {
      this.stopMic();
      this.label = this.trackLabel;
      return false;
    }
    this.ensureGraph();
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
      video: false,
    });
    this.audio.pause();
    this.micStream = stream;
    this.micSource = this.ctx!.createMediaStreamSource(stream);
    this.useMicGraph();
    this.label = "Microphone";
    await this.unlock();
    return true;
  }

  private async playUrl(url: string, label: string): Promise<void> {
    this.ensureGraph();
    this.stopMic();
    this.useFileGraph();
    const absolute = new URL(url, location.href).href;
    this.trackLabel = label;
    this.label = label;
    if (this.audio.src !== absolute) this.audio.src = absolute;
    const started = this.audio.play();
    await this.unlock();
    await started;
  }

  private useFileGraph(): void {
    if (this.routing === "file") return;
    if (!this.ctx || !this.analyser || !this.mediaSource) return;
    if (this.routing === "mic") {
      this.micSource?.disconnect();
      this.analyser.disconnect();
    }
    this.mediaSource.connect(this.analyser);
    this.analyser.connect(this.gain!);
    this.routing = "file";
  }

  private useMicGraph(): void {
    if (!this.ctx || !this.analyser || !this.micSource) return;
    if (this.routing === "file") {
      this.mediaSource?.disconnect();
      this.analyser.disconnect();
    }
    this.micSource.connect(this.analyser);
    this.routing = "mic";
  }

  stopMic(): void {
    this.micStream?.getTracks().forEach((track) => track.stop());
    this.micStream = null;
    if (this.micSource) {
      this.micSource.disconnect();
      this.micSource = null;
    }
    if (this.routing === "mic") this.routing = "none";
  }
}
