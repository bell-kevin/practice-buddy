# Building and publishing Practice Buddy

Practice Buddy is a static site made with Vite, React and TypeScript. It needs no
server, no account and no environment variables.

## How it's put together

Practice Buddy runs entirely in the browser, with an optional recognition
service for people who prefer Audiveris:

```text
MusicXML / XML / MXL
  -> browser validation and optional JSZip extraction
  -> IndexedDB on this device
  -> MusicXML parser
  -> OpenSheetMusicDisplay + Tone.js

Camera / image / PDF
  -> PDF.js draws PDF pages; pictures are opened by the browser
  -> homr-web finds the staves and reads the notes on this device
  -> MusicXML, then the same storage, rendering, and playback path

Camera / image / PDF, when a worker is connected
  -> browser probes the configured worker's /health
  -> browser POST to <worker>/recognize
  -> Audiveris worker
  -> Audiveris returns MXL/MusicXML
  -> the same browser storage, rendering, and playback path
```

The static React entry point and global styles live in `src/`, with the main UI
in `components/practice/`. Score import and on-device persistence live in
`lib/scores/`; parsing and audio scheduling live in `lib/music/`. The
separately deployable FLOSS recognition worker is in `omr-service/`.

The music reader is [homr-web](https://github.com/jymen/homr-web), a browser port
of [homr](https://github.com/liebharc/homr). `lib/scores/scan.ts` runs it, on the
graphics chip when the browser offers one that reads a known line of notes
correctly, and on the processor otherwise. `npm run reader` downloads its models
into `public/reader/`, checks each against a fixed SHA-256, and leaves them out
of git; `npm run dev` and `npm run build` do this on their own. The browser loads
the reader only when someone opens a photo or PDF.

Phones pause or close pages while their screen is dark, so nothing starts over.
`stay-awake.ts` keeps the screen on while pages are read, `reader-models.ts`
downloads the models in small pieces that the browser keeps, and
`unfinished-scan.ts` keeps the file and the pages that are already read, so the
scan goes on when the page is opened again.

Music goes on while the screen is dark. Phones allow that to pages that play a
recording, so `lib/music/dark-screen.ts` plays a silent one along with the piano,
and answers the buttons on the lock screen. Browsers that show no such buttons,
like the ones built into some Android apps, keep the screen on instead.

## Run it on your computer

You need:

- Node.js 22.13 or newer; a current Node.js LTS release is recommended
- npm
- Podman (or Docker) only for the optional [Audiveris worker](recognition-service.md)

Install dependencies and start the Vite development server:

```bash
npm ci
npm run dev
```

Open the local URL printed by Vite, normally <http://localhost:5173>.
Everything works without environment variables. The first start downloads about
200 MB of recognition models.

Useful commands:

```bash
npm run dev
npm run typecheck
npm run build
npm run preview
```

- `npm run dev` starts the development server.
- `npm run typecheck` checks TypeScript without emitting files.
- `npm run build` produces the static production site in `dist/`.
- `npm run preview` serves the built site locally for final verification.

## What keeps it fast

- Direct score imports do not wait for a network round trip.
- JSZip is loaded only for compressed MusicXML.
- The music reader is loaded only for photos and PDFs, and kept by the browser.
- Audio scheduling and playback run in the browser.
- Recognition uploads and results are not cached by the included worker.
- Upload and extraction limits prevent accidentally loading extremely large
  documents.

OMR is the expensive path. For the best recognition speed, use a sharp,
high-contrast, tightly cropped image of one straight page. With a worker, a warm
one near the user is faster than a container that must cold-start. Give the worker
enough CPU and memory, but keep its concurrency low to prevent simultaneous
Audiveris jobs from exhausting the host.

## Limits

- One file can be up to 25 MB. The MusicXML inside an `.mxl` file can be up to 40 MB.
- A PDF can have up to 12 pages.
- PNG, JPEG, WebP and any other picture format the browser itself can open will work.
  TIFF and HEIC need a [recognition service](recognition-service.md) in most browsers.
- Everything a visitor opens is saved in that browser's IndexedDB. Where that isn't
  available, the open piece still plays but isn't kept.
- Playback covers pitched notes, rests, ties, time signatures, parts, transposition
  and MusicXML tempo changes. Repeats, dynamics, articulations, ornaments, lyrics and
  instrument changes may be drawn, but every note is played once, on one piano, at
  about one loudness. A simple synthesizer plays when the piano recordings (1.1 MB)
  can't be downloaded.

## Publish with GitHub Pages

[`.github/workflows/deploy.yml`](../.github/workflows/deploy.yml) builds every push
to `main` and publishes `dist/` as the site of this repository. A copy of it needs
one setting first: **Settings > Pages > Source** set to **GitHub Actions**.

The build uses relative addresses, so the same `dist/` works in a folder, which is
where GitHub Pages puts it, and at the root of a domain.

## Publish with Bolt

The Vite build is static and requires no site runtime or server functions.
Bolt/Netlify should run `npm run build` and publish `dist/`; those values are
also checked into `netlify.toml`.

1. Put this repository on public GitHub and import it as a new Bolt project.
2. Let Bolt install dependencies and run `npm run build`.
3. Preview the generated app, then publish it. Bolt publishes the contents of
   `dist/`.
4. With no environment variables, everything works, photos and PDFs included.
5. To have Audiveris read photos and PDFs instead, deploy `omr-service/` on a
   separate container-capable host and connect it using any row of the table in
   [Connect it to a site](recognition-service.md#connect-it-to-a-site).
6. Changing `VITE_OMR_SERVICE_URL` requires a rebuild, because Vite embeds it
   into the generated browser files at build time. Editing
   `omr-config.js` in the published output does not.

`VITE_OMR_SERVICE_URL` is public by design and must not contain credentials.
The browser cannot safely keep an `OMR_SERVICE_TOKEN` or any other shared
secret. Therefore, direct-browser mode must leave `OMR_SERVICE_TOKEN` unset.
CORS controls which browser origins may read responses, but it is not
authentication and does not block non-browser clients. Protect the public
worker with HTTPS, strict request-size limits, per-IP rate limits, abuse
monitoring, and a low concurrency cap at its reverse proxy.

Bolt and Netlify are deployment conveniences, not proprietary application
dependencies. The static frontend can be hosted by any static web server, and
the worker can run on any compatible OCI-container host.
