<a name="readme-top"></a>

# Practice Buddy

**Use it at [bell-kevin.github.io/practiceBuddy](https://bell-kevin.github.io/practiceBuddy/).**

Practice Buddy turns MusicXML or a printed sheet-music scan into an interactive
practice player. It requires no account, reads scores and scans on the device,
and uses only FLOSS application components. The frontend is a static
Vite React single-page application that GitHub Pages publishes from this
repository. Any other static web host works too.

## What works

- Open `.musicxml`, `.xml`, and compressed `.mxl` scores.
- Drag and drop a file or choose one from a phone, tablet, or computer.
- Use the rear-camera picker on supported Android and iOS browsers.
- Open a PDF or image produced by a physical scanner.
- Read photos and PDFs of printed music right in the browser, with no server.
- Render notation with OpenSheetMusicDisplay.
- Hear it on a recorded grand piano, with Tone.js and the browser Web Audio API.
- Change tempo from 30 to 220 BPM, seek, restart, enable a metronome, and loop
  a range of measures.
- Pick light or dark colors, or let them follow your device.
- Zoom the score and export the current score as MusicXML.
- Reopen or remove recent scores stored in the browser.
- Try the included public-domain sample.

No login, cookie session, hosted database, or Supabase project is required.

## Supported inputs

| Input | Where it is processed |
| --- | --- |
| `.musicxml`, `.xml` | In the browser |
| `.mxl` | Decompressed in the browser |
| PDF | In the browser, up to 12 pages |
| PNG, JPEG, WebP, and any other picture format the browser itself can open | In the browser |
| Phone camera photo | In the browser |

Photos and PDFs go to an [Audiveris worker](#using-your-own-recognition-service)
instead when one is connected. The worker also opens TIFF and HEIC pictures that
most browsers cannot.

Imports are limited to 25 MB. An extracted MusicXML document from an `.mxl`
archive is limited to 40 MB.

A web page cannot directly operate every physical scanner. Scan the page with
the scanner's own software, save it as a supported PDF or image, and choose
that file. On mobile, **Take a picture** asks the browser for its
environment-facing camera; the exact interface is controlled by Android, iOS,
and the browser.

## Use the site

1. Open Practice Buddy. There is no sign-up step.
2. Tap **Take a picture**, or choose a picture, a PDF, or a MusicXML file.
3. For a picture or PDF, wait while the page is read, about a minute or two each.
   The first one also downloads the music reader, 100 to 200 MB, which the
   browser then keeps. MusicXML/MXL imports open right away.
4. The music starts by itself. Where the browser does not allow that, press
   **Play**.
5. Adjust the tempo, seek through the score, turn on the metronome, or select a
   measure loop.

Keyboard shortcuts in the practice view are `Space` for play/pause and `Home`
to restart.

## Architecture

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
`stay-awake.ts` keeps the screen on, `reader-models.ts` downloads the models in
small pieces that the browser keeps, and `unfinished-scan.ts` keeps the file and
the pages that are already read, so the scan goes on when the page is opened
again.

## Privacy

- MusicXML, XML, and MXL imports are read locally and saved only in that
  browser's IndexedDB. They are not uploaded.
- Recent-score storage is per browser profile and per origin. Removing a recent
  score or choosing **Clear all** removes Practice Buddy's IndexedDB copy; it
  does not delete the original file from the device.
- If IndexedDB is unavailable, the current score can still open in memory but
  may not be saved for later.
- Photos, images, and PDFs are read on the device too. The only thing the
  browser downloads for that is the music reader, from the site itself.
- They leave the device only when someone connects a recognition service. The
  browser then sends them directly to that address. The included worker uses a
  unique temporary directory and removes it after the response or an error.
- A production worker host or reverse proxy may retain access logs or request
  metadata. Configure its logging and retention policy to match the privacy
  promise you publish.

Only upload or scan music that you have the right to use.

## Performance design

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

## Limitations

- Optical music recognition is probabilistic. Always compare recognized
  notation and playback with the source.
- Both recognizers target printed common Western music notation. Handwritten
  scores are not supported.
- Multi-page, dense, skewed, shadowed, low-resolution, or unusual scores can be
  slow or fail.
- Playback focuses on pitched notes, rests, ties, time signatures, parts,
  transposition, and MusicXML tempo changes. Repeat roadmaps, dynamics,
  articulations, ornaments, lyrics, instrument changes, and other advanced
  engraving details may render but are not guaranteed to affect playback.
- Playback uses one recorded piano at one loudness, for every instrument; it is a
  practice reference, not a performance-quality interpretation. A simple
  synthesizer plays when the recordings (1.1 MB) cannot be downloaded.
- Browser camera capture and Web Audio behavior vary by device. HTTPS is
  required for normal production camera behavior.

## Local development

### Requirements

- Node.js 22.13 or newer; a current Node.js LTS release is recommended
- npm
- Podman (or Docker) only for the optional Audiveris worker. On Windows
  and macOS either one needs a Linux VM — WSL2 or Hyper-V — and enabling that
  requires administrator rights.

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

### Optional Audiveris worker

Start the worker with [Podman](https://podman.io/), which is FLOSS
(Apache-2.0), daemonless, and rootless:

```bash
cd omr-service
podman compose up --build
```

Docker reads the same files; substitute `docker` for `podman` if you prefer it.

No container runtime available? On Windows and macOS both Podman and Docker
need a Linux VM, and enabling one requires administrator rights. The worker is
only Python plus a subprocess call, so it also runs natively against an
installed Audiveris — see [Run it without a
container](omr-service/README.md#run-it-without-a-container-no-administrator-rights).

Then run `npm run dev` in the repository root. No environment variable and no
CORS configuration are needed: the Vite dev and preview servers proxy `/omr` to
`http://127.0.0.1:8000`, and the app discovers the worker there on its own.
Point the proxy somewhere else with `OMR_DEV_TARGET`.

The first build downloads Audiveris and takes several minutes. The image
targets `linux/amd64` because Audiveris publishes Ubuntu x86-64 packages only;
on Apple Silicon it runs correctly under emulation, but slowly. See
[`omr-service/README.md`](omr-service/README.md) for endpoint, limits, CORS, and
production-hardening guidance.

## Using your own recognition service

Visitors have nothing to set up: photos and PDFs are read in their browser. If
you publish a copy of the site and would rather have Audiveris read them, run its
worker somewhere. The app looks for it in this order and uses the first one that
answers `GET /health` with a Practice Buddy worker response:

| Source | Set by | Rebuild needed? |
| --- | --- | --- |
| `public/omr-config.js` in the published files | Editing `omrServiceUrl` in that file | No |
| `VITE_OMR_SERVICE_URL` | A build environment variable | Yes |
| `/omr` on the site's own origin | A reverse proxy, or the Vite dev server | No |

Anything that fails the probe is skipped, so a static host answering `/omr`
with `index.html` is never mistaken for a worker. When nothing answers, the
browser reads the page itself.

The quickest route for an already-published site is to edit one line in
`dist/omr-config.js` (or `public/omr-config.js` before deploying):

```js
window.__PRACTICE_BUDDY_CONFIG__ = { omrServiceUrl: 'https://your-worker.example' };
```

A page served over HTTPS can only reach a worker that also uses HTTPS. Deploy
the worker behind TLS, and allow the exact site origin on it:

```text
OMR_ALLOWED_ORIGINS=https://your-practice-buddy.example
```

[`omr-service/fly.toml`](omr-service/fly.toml) is a ready configuration for one
such host; any OCI-container host works the same way.

## Publish with GitHub Pages

[`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) builds every push
to `main` and publishes `dist/` at
<https://bell-kevin.github.io/practiceBuddy/>. A copy of this repository needs
one setting first: **Settings > Pages > Source** set to **GitHub Actions**.

The build uses relative addresses, so the same `dist/` works in a folder like
`/practiceBuddy/` and at the root of a domain.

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
   [Using your own recognition service](#using-your-own-recognition-service).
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

## FLOSS and license

Practice Buddy's original code is free/libre and open-source software licensed
under **GNU AGPL version 3 only** (`AGPL-3.0-only`). See [LICENSE](LICENSE).
If you run a modified version as a network service, review section 13's source
availability requirement.

Photos and PDFs are read by homr-web and homr (AGPL-3.0), with homr model weights
by the homr contributors, licensed under
[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).

Third-party components remain under their own FLOSS licenses. The main
dependencies and source links are recorded in
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md); exact versions are pinned in
`package-lock.json` and `omr-service/requirements.txt`.

Contributions are welcome through the public repository. By contributing, you
agree to license your contribution under `AGPL-3.0-only`.

<p align="right"><a href="#readme-top">back to top</a></p>
