import { AudioEngine } from "./audio";
import { Visualizer, type VizMode } from "./visuals";

const engine = new AudioEngine();
const canvas = document.querySelector<HTMLCanvasElement>("#stage");
if (!canvas) throw new Error("Missing canvas");

const visualizer = new Visualizer(canvas, engine);
visualizer.start();

function required<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Missing ${selector}`);
  return element;
}

const exampleButton = required<HTMLButtonElement>("#example");
const toggleButton = required<HTMLButtonElement>("#toggle");
const seek = required<HTMLInputElement>("#seek");
const time = required<HTMLElement>("#time");
const fileInput = required<HTMLInputElement>("#file");
const micButton = required<HTMLButtonElement>("#mic");
const loopButton = required<HTMLButtonElement>("#loop");
const now = required<HTMLElement>("#now");
const status = required<HTMLElement>("#status");
const drop = required<HTMLElement>("#drop");
const modeButtons = [...document.querySelectorAll<HTMLButtonElement>("[data-mode]")];
const infoButton = required<HTMLButtonElement>("#info");
const credit = required<HTMLElement>("#credit");

let seeking = false;

function setStatus(message: string, kind: "info" | "error" = "info"): void {
  status.textContent = message;
  if (kind === "error") status.dataset.kind = "error";
  else delete status.dataset.kind;
}

function syncLabels(): void {
  now.textContent = engine.label;
  const playing = engine.audible && !engine.isMic;
  toggleButton.dataset.state = playing ? "pause" : "play";
  toggleButton.setAttribute("aria-label", playing ? "Pause" : "Play");
  micButton.setAttribute("aria-pressed", engine.isMic ? "true" : "false");
  seek.disabled = engine.isMic;
  if (engine.isMic) time.textContent = "Live";
}

function format(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const whole = Math.floor(seconds);
  const minutes = Math.floor(whole / 60);
  const remain = whole % 60;
  return `${minutes}:${remain.toString().padStart(2, "0")}`;
}

function syncSeek(): void {
  if (engine.isMic) return;
  const duration = engine.audio.duration;
  const current = engine.audio.currentTime;
  if (!seeking && Number.isFinite(duration) && duration > 0) {
    seek.value = String(Math.round((current / duration) * 1000));
  }
  time.textContent = format(current);
}

async function guarded(action: () => Promise<void>): Promise<void> {
  try {
    await action();
    syncLabels();
  } catch (error) {
    const message = error instanceof Error ? error.message : "Something went wrong";
    const denied = /notallowed|permission|denied/i.test(message);
    setStatus(
      denied
        ? "The browser blocked audio. Tap the control again, or allow the microphone."
        : message,
      "error",
    );
    syncLabels();
  }
}

exampleButton.addEventListener("click", () => {
  void guarded(async () => {
    await engine.playExample();
    setStatus("");
  });
});

toggleButton.addEventListener("click", () => {
  void guarded(() => engine.togglePlayback());
});

micButton.addEventListener("click", () => {
  void guarded(async () => {
    await engine.toggleMic();
    setStatus("");
  });
});

loopButton.addEventListener("click", () => {
  engine.audio.loop = !engine.audio.loop;
  loopButton.setAttribute("aria-pressed", engine.audio.loop ? "true" : "false");
});

infoButton.addEventListener("click", () => {
  const show = credit.hidden;
  credit.hidden = !show;
  infoButton.setAttribute("aria-expanded", show ? "true" : "false");
});

for (const button of modeButtons) {
  button.addEventListener("click", () => {
    const mode = button.dataset.mode;
    if (mode !== "bars" && mode !== "wave" && mode !== "orbit") return;
    visualizer.mode = mode satisfies VizMode;
    for (const other of modeButtons) {
      other.setAttribute("aria-pressed", other === button ? "true" : "false");
    }
  });
}

fileInput.addEventListener("change", () => {
  const file = fileInput.files?.[0];
  fileInput.value = "";
  if (!file) return;
  if (!isAudioFile(file)) {
    setStatus("Audio only.", "error");
    return;
  }
  void guarded(async () => {
    await engine.playFile(file);
    setStatus("");
  });
});

seek.addEventListener("pointerdown", () => {
  seeking = true;
});
seek.addEventListener("pointerup", () => {
  seeking = false;
});
seek.addEventListener("input", () => {
  const duration = engine.audio.duration;
  if (!Number.isFinite(duration) || duration <= 0) return;
  engine.audio.currentTime = (Number(seek.value) / 1000) * duration;
  syncSeek();
});

engine.audio.addEventListener("timeupdate", syncSeek);
engine.audio.addEventListener("loadedmetadata", () => {
  syncSeek();
  syncLabels();
});
engine.audio.addEventListener("play", syncLabels);
engine.audio.addEventListener("pause", syncLabels);
engine.audio.addEventListener("ended", syncLabels);

window.addEventListener("keydown", (event) => {
  if (event.code !== "Space" || event.repeat) return;
  const target = event.target;
  if (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLButtonElement
  ) {
    return;
  }
  event.preventDefault();
  void guarded(() => engine.togglePlayback());
});

let dragDepth = 0;
window.addEventListener("dragenter", (event) => {
  if (!hasFiles(event)) return;
  event.preventDefault();
  dragDepth += 1;
  drop.hidden = false;
});
window.addEventListener("dragover", (event) => {
  if (!hasFiles(event)) return;
  event.preventDefault();
});
window.addEventListener("dragleave", () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) drop.hidden = true;
});
window.addEventListener("drop", (event) => {
  if (!hasFiles(event)) return;
  event.preventDefault();
  dragDepth = 0;
  drop.hidden = true;
  const file = [...(event.dataTransfer?.files ?? [])].find(isAudioFile);
  if (!file) {
    setStatus("Audio only.", "error");
    return;
  }
  void guarded(async () => {
    await engine.playFile(file);
    setStatus("");
  });
});

function hasFiles(event: DragEvent): boolean {
  return [...(event.dataTransfer?.types ?? [])].includes("Files");
}

const AUDIO_NAME = /\.(mp3|wav|ogg|m4a|aac|flac|mpeg)$/i;

function isAudioFile(file: File): boolean {
  if (/^image\/|^video\/|^text\//.test(file.type)) return false;
  if (AUDIO_NAME.test(file.name)) return true;
  return file.type.startsWith("audio/");
}

syncLabels();
