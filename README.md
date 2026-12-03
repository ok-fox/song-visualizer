# Song Visualizer

A small, fully client-side music visualizer. Drop in an MP3, pick a file, or use the microphone, and a full-window canvas draws the sound with the Web Audio API. Playback and analysis stay in the browser: there is no server and nothing is uploaded.

Three modes:

- **Field** — frequency columns in perspective
- **Trace** — a waveform ribbon in space
- **Halo** — a wireframe solid driven by the spectrum

## Run it

```bash
npm install
npm run dev
```

Open the URL Vite prints (usually http://localhost:5173) and press **Play example**. The first play is a click on purpose, so the browser will allow audio.

Production build. Output is static files in `dist/`:

```bash
npm run build
npm run preview
```

Vercel’s Vite preset detects this repo, runs `npm run build`, and publishes `dist` with no extra configuration. No environment variables and no API routes.

## Example track

**Strut** by [Chasersgaming](https://opengameart.org/content/strut)

- File: `public/example.mp3` (about 1.2 MB, 1:15)
- Source: https://opengameart.org/content/strut
- License: [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) (public domain). The author says it is free to use.

**Play example** loads that file. It loops until you turn **Loop** off. You can also drag any audio file you already have onto the page; that file is played locally and is not part of the site.

## Controls

- **Play example** starts the included track and creates the `AudioContext` from that gesture.
- **Play / Pause** and the seek bar control the current file. Space does the same when focus is not in the seek bar.
- The upload button (circle with an up arrow) and drag-and-drop accept audio only: mp3, wav, ogg, m4a, aac, flac.
- **Mic** uses `getUserMedia` as the analyser source. The microphone is not sent anywhere. Seeking is disabled while it is live, and the mic is not played back through the speakers.
- The three icons at the top right switch Field, Trace, and Halo.
- The bottom controls are buttons: play, the housed example, upload, the microphone, loop, and a credit.
