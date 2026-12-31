# Practice Buddy OMR worker

This optional container turns printed score images and PDFs into compressed
MusicXML using [Audiveris](https://github.com/Audiveris/audiveris). It is kept
separate because the Vite frontend is a static site and the JVM-based
recognition engine needs a container host with dedicated CPU and memory.

## Run it locally

[Podman](https://podman.io/) is the recommended runtime: it is FLOSS
(Apache-2.0) end to end, daemonless, and runs rootless, unlike Docker Desktop.

```bash
podman compose up --build
```

Then start the frontend with `npm run dev` from the repository root. The Vite
dev and preview servers proxy `/omr` to `http://127.0.0.1:8000`, and Practice
Buddy finds the worker there by itself — no environment variable, no CORS
setup. Point the proxy elsewhere with `OMR_DEV_TARGET`.

Without compose:

```bash
podman build --platform=linux/amd64 -t practice-buddy-omr .
podman run --rm -p 8000:8000 \
  -e OMR_ALLOWED_ORIGINS=http://localhost:5173 \
  practice-buddy-omr
```

Docker accepts the same files and the same arguments; substitute `docker` for
`podman` in any command here. The image definition is plain OCI, so it also
builds with Buildah or Kaniko.

The first build downloads Audiveris and takes several minutes. Audiveris
publishes Linux packages for `amd64` only, so the build stops with that
instruction on other architectures; on Apple Silicon it runs correctly under
emulation, but slowly.

## Run it without a container (no administrator rights)

On Windows and macOS, Podman and Docker both need a Linux VM (WSL2 or Hyper-V),
and enabling one requires administrator rights. The worker itself is only
Python and a subprocess call, so it runs natively without either.

Audiveris publishes native builds for Windows, macOS, and Linux. Point
`AUDIVERIS_BIN` at the installed launcher and run the worker directly.

### Windows

```powershell
# 1. Unpack Audiveris without installing it (no elevation required).
$msi = "$env:TEMP\audiveris.msi"
Invoke-WebRequest -UseBasicParsing -OutFile $msi `
  "https://github.com/Audiveris/audiveris/releases/download/5.11.0/Audiveris-5.11.0-windows-x86_64.msi"
msiexec /a $msi /qn TARGETDIR="$env:LOCALAPPDATA\Programs\audiveris"

# 2. Give Audiveris its OCR language data, or text recognition degrades badly.
$tess = "$env:APPDATA\AudiverisLtd\audiveris\config\tessdata"
New-Item -ItemType Directory -Force $tess | Out-Null
Invoke-WebRequest -UseBasicParsing -OutFile "$tess\eng.traineddata" `
  "https://github.com/tesseract-ocr/tessdata/raw/main/eng.traineddata"

# 3. Run the worker.
python -m venv .venv
.venv\Scripts\pip install -r requirements.txt
$env:AUDIVERIS_BIN = "$env:LOCALAPPDATA\Programs\audiveris\Audiveris\Audiveris.exe"
.venv\Scripts\python -m uvicorn app:app --host 127.0.0.1 --port 8000
```

`msiexec /a` performs an administrative extraction: it unpacks the package
without writing to the registry or to Program Files, so it needs no elevation.

### macOS and Linux

Install Audiveris from its [release
page](https://github.com/Audiveris/audiveris/releases) or your distribution,
then:

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
AUDIVERIS_BIN=/opt/audiveris/bin/Audiveris .venv/bin/python -m uvicorn app:app --port 8000
```

Then run `npm run dev` in the repository root; the `/omr` proxy finds the
worker on port 8000 with no further configuration. `GET /health` reports
`missing-audiveris` when `AUDIVERIS_BIN` does not point at a real launcher.

This native route serves a local browser over plain HTTP. A site published over
HTTPS cannot reach it — browsers block mixed content — so a public deployment
still needs the worker on a host with HTTPS.

### Checking the image definition without building

[`hadolint`](https://github.com/hadolint/hadolint) (GPL-3.0) validates the
Dockerfile with no runtime installed, which is useful on a machine that cannot
run containers:

```bash
hadolint --config .hadolint.yaml Dockerfile
```

## Deploy it

Deploy the image on any OCI-container host, then connect it to the site using
any row of the table in [Connect it to a site](../docs/recognition-service.md#connect-it-to-a-site).
[`fly.toml`](fly.toml) is a ready configuration for one such host:

```bash
fly launch --no-deploy --copy-config --name your-practice-buddy-omr
fly secrets set OMR_ALLOWED_ORIGINS=https://your-practice-buddy.example
fly deploy
```

A page served over HTTPS can only reach a worker that also uses HTTPS, so the
host must terminate TLS.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `OMR_ALLOWED_ORIGINS` | *(unset)* | Comma-separated exact frontend origins, no trailing slash. Unset means every origin is answered, with a warning logged at start-up. |
| `OMR_TIMEOUT_SECONDS` | `240` | Wall-clock limit for one Audiveris run. |
| `OMR_MAX_CONCURRENT_JOBS` | `1` | Simultaneous recognitions. Requests beyond this get `503` rather than all timing out together. |
| `OMR_LOG_LEVEL` | `INFO` | Python logging level. |
| `AUDIVERIS_BIN` | `/opt/audiveris/bin/Audiveris` | Path to the Audiveris launcher. |
| `OMR_SERVICE_TOKEN` | *(unset)* | Bearer token. Leave unset for direct browser access; a browser cannot keep a secret. |

CORS is not authentication and does not stop non-browser traffic. A public
worker still needs TLS, strict request-size limits, per-IP rate limits, abuse
monitoring, and a low concurrency limit at its reverse proxy.

The worker keeps each upload only in a temporary directory and removes it after
the response is sent. Audiveris is CPU- and memory-intensive; one worker process
per container is intentional, and less than roughly 2 GB of memory makes full
pages fail.

## API

- `GET /` — service, license, and source information
- `GET /health` — health check; reports whether Audiveris is installed
- `POST /recognize` — one multipart form file, returns `.mxl` or `.musicxml`

Recognition failures return a JSON `detail` string written for a reader of the
app. Audiveris logs stay in the worker's own output, because they contain server
paths and stack traces.

## Supported input

- Printed common Western music notation
- PDF, PNG, JPG, WebP, TIFF, BMP, HEIC, and HEIF
- Up to 25 MB per request

Handwritten music is not supported by Audiveris. OMR is inherently imperfect,
so users should compare recognized playback against the original score.

## License

Practice Buddy's worker code is licensed under `AGPL-3.0-only`; see
[LICENSE](../LICENSE). Audiveris is independently licensed under the GNU AGPL
v3 by its own authors. Component licenses are listed in
[THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md).
