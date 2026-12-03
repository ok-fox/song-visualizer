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

Open the URL Vite prints (usually http://localhost:5173) and press **Play**. The first play is a click on purpose, so the browser will allow audio.

Production build. Output is static files in `dist/`:

```bash
npm run build
npm run preview
```

Vercel’s Vite preset detects this repo, runs `npm run build`, and publishes `dist` with no extra configuration. No environment variables and no API routes.

## Example track

**dissociate** (instrumental) by noah faux

- File: `public/example.mp3` (about 5.6 MB, 4:04)
- Play starts this track when nothing else is loaded. It loops until you turn **Loop** off.
- The credit sits behind the info button.

You can also drag any audio file you already have onto the page. That file is played locally and is not part of the site.

## Controls

- The camera flies through, out, and around each mode on its own. Drag, scroll, or pinch takes over, and the flight eases back in after you let go.
- Lows, mids, and highs each move a different layer. A clear pitch tints the color.
- **Play / Pause** starts the example, or resumes the current file. Space does the same when focus is not in a slider.
- The long slider seeks. The short slider beside the speaker mark is volume. Volume does not change the drawing.
- The upload button (circle with an up arrow) and drag-and-drop accept audio only: mp3, wav, ogg, m4a, aac, flac.
- **Mic** uses `getUserMedia` as the analyser source. The microphone is not sent anywhere. Seeking is disabled while it is live, and the mic is not played back through the speakers.
- The three icons at the top right switch Field, Trace, and Halo.
- The bottom controls are play, seek, volume, upload, the microphone, loop, and a credit.
