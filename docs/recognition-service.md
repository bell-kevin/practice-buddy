# Using your own recognition service

Visitors have nothing to set up: photos and PDFs are read in their browser. If you
publish a copy of the site and would rather have [Audiveris](https://github.com/Audiveris/audiveris)
read them, run the worker in [`omr-service/`](../omr-service/) somewhere and connect it.
It also opens TIFF and HEIC pictures, which most browsers can't.

## Run the worker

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
installed Audiveris. See [Run it without a
container](../omr-service/README.md#run-it-without-a-container-no-administrator-rights).

Then run `npm run dev` in the repository root. No environment variable and no
CORS configuration are needed: the Vite dev and preview servers proxy `/omr` to
`http://127.0.0.1:8000`, and the app discovers the worker there on its own.
Point the proxy somewhere else with `OMR_DEV_TARGET`.

The first build downloads Audiveris and takes several minutes. The image
targets `linux/amd64` because Audiveris publishes Ubuntu x86-64 packages only;
on Apple Silicon it runs correctly under emulation, but slowly. See
[`omr-service/README.md`](../omr-service/README.md) for endpoint, limits, CORS, and
production-hardening guidance.

## Connect it to a site

The app looks for it in this order and uses the first one that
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

[`omr-service/fly.toml`](../omr-service/fly.toml) is a ready configuration for one
such host; any OCI-container host works the same way.

## What it means for privacy

- Without a worker, photos and PDFs never leave the visitor's device. With one, the
  browser sends them directly to its address.
- The included worker uses a unique temporary directory for each one, and removes it
  after the response or an error. It doesn't keep uploads or results.
- The worker's host or reverse proxy may keep access logs. Set that up to match what
  you promise your visitors.
