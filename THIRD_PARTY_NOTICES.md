# Third-party notices

Practice Buddy's original code is licensed under `AGPL-3.0-only`. The project
also uses the following independently developed FLOSS software under its own
license. This is a concise notice for the main runtime and deployment
components, not a replacement for the license files shipped with each package.
The lockfile and installed package metadata are the authoritative inventory for
exact versions and transitive dependencies.

## Web application

| Component | Purpose | License | Source |
| --- | --- | --- | --- |
| Vite | Static frontend development and build tool | MIT | [vitejs/vite](https://github.com/vitejs/vite) |
| `@vitejs/plugin-react` | React integration for Vite | MIT | [vitejs/vite-plugin-react](https://github.com/vitejs/vite-plugin-react) |
| React and React DOM | User interface runtime | MIT | [facebook/react](https://github.com/facebook/react) |
| OpenSheetMusicDisplay | MusicXML notation rendering | BSD-3-Clause | [opensheetmusicdisplay/opensheetmusicdisplay](https://github.com/opensheetmusicdisplay/opensheetmusicdisplay) |
| Tone.js | Web Audio synthesis and scheduling | MIT | [Tonejs/Tone.js](https://github.com/Tonejs/Tone.js) |
| JSZip | Compressed MusicXML (`.mxl`) extraction | MIT OR GPL-3.0-or-later | [Stuk/jszip](https://github.com/Stuk/jszip) |
| Radix UI Primitives | Accessible UI primitives | MIT | [radix-ui/primitives](https://github.com/radix-ui/primitives) |
| shadcn/ui-derived components | In-repository UI component patterns | MIT | [shadcn-ui/ui](https://github.com/shadcn-ui/ui) |
| Tailwind CSS | Styling toolchain | MIT | [tailwindlabs/tailwindcss](https://github.com/tailwindlabs/tailwindcss) |
| Lucide | Interface icons | ISC | [lucide-icons/lucide](https://github.com/lucide-icons/lucide) |
| Sonner | Toast notifications | MIT | [emilkowalski/sonner](https://github.com/emilkowalski/sonner) |
| TypeScript | Type checking and compilation | Apache-2.0 | [microsoft/TypeScript](https://github.com/microsoft/TypeScript) |
| Lightning CSS | CSS transform step inside the Vite build | MPL-2.0 | [parcel-bundler/lightningcss](https://github.com/parcel-bundler/lightningcss) |
| PostCSS and Autoprefixer | CSS processing | MIT | [postcss/postcss](https://github.com/postcss/postcss) |

Additional UI and utility packages listed in `package.json` and their
transitive dependencies retain the notices and FLOSS license terms included in
their npm distributions.

Before the music reader below was added, all 147 installed npm packages were
audited by reading each package's own metadata and license file. Every one is
FLOSS, and none is incompatible with `AGPL-3.0-only`:

| Declared license | Packages | Relationship to AGPL-3.0-only |
| --- | --- | --- |
| MIT | 124 | Permissive; one-way compatible |
| ISC | 10 | Permissive; one-way compatible |
| Apache-2.0 | 5 | Permissive; compatible with GPLv3/AGPLv3 |
| MPL-2.0 | 2 | File-level copyleft; compatible via MPL 2.0 §1.12 and §3.3 |
| BSD-3-Clause | 2 | Permissive; one-way compatible |
| CC-BY-4.0 | 1 | Attribution-only data (`caniuse-lite`), build time |
| `MIT OR GPL-3.0-or-later` | 1 | JSZip; taken under its MIT half |
| `MIT AND Zlib` | 1 | Both permissive |
| 0BSD | 1 | Public-domain-equivalent |

No package declares GPL-2.0-only, SSPL, BUSL, Elastic, a non-commercial
license, or `UNLICENSED`, so nothing blocks distributing the combined work
under the AGPL. The MPL-2.0 components are Lightning CSS, a build tool used
unmodified that is not linked into the shipped bundle.

Some packages — chiefly the Radix UI primitives — declare MIT in their
metadata without shipping a `LICENSE` file. Their copyright notices are
retained through this document and their published metadata.

The music reader brought in 22 more packages, whose declared licenses are
BSD-3-Clause (11), Apache-2.0 (4), MIT (3), ISC (2), AGPL-3.0-only (1, homr-web),
and the Unlicense (1), all compatible with `AGPL-3.0-only`. npm also installs
`@napi-rs/canvas` (MIT), an optional part of PDF.js that browsers never load.

## Piano recordings

The files in `public/piano` come from the
[Salamander Grand Piano V3](https://github.com/sfzinstruments/SalamanderGrandPiano)
by Alexander Holm, licensed under
[CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). They were changed:
19 keys of one loudness were kept, with one of the two microphones, shortened,
evened out in loudness so that held notes fade more slowly, and saved as MP3.

## Music reader in the browser

Photos and PDFs are read on the visitor's own device by the software and
recognition models below. The models are downloaded unchanged when the site is
built, checked against a fixed SHA-256, and served with the site.

| Component | Purpose | License | Source |
| --- | --- | --- | --- |
| homr-web | Optical music recognition in the browser, a TypeScript port of homr | AGPL-3.0-only | [jymen/homr-web](https://github.com/jymen/homr-web) |
| homr, by Christian Liebhardt | The recognition method that homr-web ports | AGPL-3.0 | [liebharc/homr](https://github.com/liebharc/homr) |
| oemer | Basis of homr's segmentation models | MIT | [BreezeWhite/oemer](https://github.com/BreezeWhite/oemer) |
| Polyphonic-TrOMR | Basis of homr's transformer | Apache-2.0 | [NetEase/Polyphonic-TrOMR](https://github.com/NetEase/Polyphonic-TrOMR) |
| ONNX Runtime Web | Runs the models | MIT | [microsoft/onnxruntime](https://github.com/microsoft/onnxruntime) |
| OpenCV, as `@techstark/opencv-js` | Image processing | Apache-2.0 | [opencv/opencv](https://github.com/opencv/opencv), [TechStark/opencv-js](https://github.com/TechStark/opencv-js) |
| delaunator and robust-predicates | Geometry | ISC and the Unlicense | [mapbox/delaunator](https://github.com/mapbox/delaunator) |
| Clipper, by Angus Johnson | Polygon offsets, ported inside homr-web | BSL-1.0 | [angusj.com](http://www.angusj.com/delphi/clipper.php) |
| PDF.js, as `pdfjs-dist` | Opens PDF pages | Apache-2.0 | [mozilla/pdf.js](https://github.com/mozilla/pdf.js) |

Recognition models:

- homr model weights by the homr contributors,
  <https://github.com/liebharc/homr>, licensed under
  [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
- Text models from [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR), as
  published by [RapidOCR](https://github.com/RapidAI/RapidOCR), licensed under
  Apache-2.0.
- Tab digit classifier by the homr-web project, trained on the MNIST database
  of handwritten digits by Yann LeCun, Corinna Cortes, and Christopher J.C.
  Burges, licensed under
  [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/).

## Optional OMR worker

| Component | Purpose | License | Source |
| --- | --- | --- | --- |
| Audiveris | Optical music recognition | GNU AGPL v3 (upstream designation) | [Audiveris/audiveris](https://github.com/Audiveris/audiveris) |
| FastAPI | HTTP API framework | MIT | [fastapi/fastapi](https://github.com/fastapi/fastapi) |
| Uvicorn | ASGI server | BSD-3-Clause | [encode/uvicorn](https://github.com/encode/uvicorn) |
| python-multipart | Streaming upload parser | Apache-2.0 | [Kludex/python-multipart](https://github.com/Kludex/python-multipart) |
| Tesseract OCR and its English data | Text recognition used by Audiveris | Apache-2.0 | [tesseract-ocr/tesseract](https://github.com/tesseract-ocr/tesseract) |
| libheif (`heif-convert`) | Preferred HEIC/HEIF photo conversion | GNU LGPL v3 | [strukturag/libheif](https://github.com/strukturag/libheif) |
| ImageMagick | Fallback HEIC/HEIF photo conversion | ImageMagick License (Apache-2.0-like) | [ImageMagick](https://github.com/ImageMagick/ImageMagick) |
| fontconfig and DejaVu fonts | JVM text rendering inside the container | MIT-like / Bitstream Vera and Public Domain | [fontconfig](https://gitlab.freedesktop.org/fontconfig/fontconfig) / [DejaVu](https://dejavu-fonts.github.io/) |
| Ubuntu base image and packages | Container operating-system layer | Multiple FLOSS licenses | [Ubuntu source packages](https://packages.ubuntu.com/source/) |

The worker's Python dependencies were audited from their installed metadata:
FastAPI (MIT), Uvicorn (BSD-3-Clause), python-multipart (Apache-2.0), Starlette
(BSD-3-Clause), Pydantic (MIT), anyio (MIT), click (BSD-3-Clause), h11 (MIT),
and typing-extensions (PSF-2.0). All are FLOSS and AGPL-compatible.

## FLOSS build and verification tooling

These are development tools. They are not distributed with Practice Buddy and
do not affect the license of the combined work.

| Tool | Purpose | License |
| --- | --- | --- |
| Podman | Recommended OCI runtime for the worker | Apache-2.0 |
| hadolint | Static analysis of the worker's Dockerfile | GPL-3.0 |
| Node.js and npm | Frontend toolchain | MIT and Artistic-2.0 |

The built worker image includes further Audiveris, Python, Java, font, imaging,
and Ubuntu dependencies. Their copyright and license notices remain in their
respective distributions and, for Ubuntu packages, under `/usr/share/doc` in
the image. Review the image's software bill of materials before redistribution
when a complete deployment-specific notice is required.

## No endorsement

Names and trademarks belong to their respective owners. Their inclusion here
does not imply endorsement of Practice Buddy.
