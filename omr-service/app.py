"""Practice Buddy optical music recognition worker.

This thin AGPL-3.0-only service runs the FLOSS Audiveris command-line
application and returns its compressed MusicXML output.

Copyright (C) 2025 Practice Buddy contributors.
SPDX-License-Identifier: AGPL-3.0-only
"""

from __future__ import annotations

import asyncio
import logging
import os
import secrets
import shutil
import tempfile
from pathlib import Path

from fastapi import FastAPI, File, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse

logger = logging.getLogger("practice-buddy.omr")
logging.basicConfig(level=os.environ.get("OMR_LOG_LEVEL", "INFO"))

SOURCE_URL = "https://github.com/bell-kevin/practiceBuddyBolt"
MAX_UPLOAD_BYTES = 25 * 1024 * 1024
ALLOWED_SUFFIXES = {
    ".pdf", ".png", ".jpg", ".jpeg", ".webp", ".tif", ".tiff", ".bmp", ".heic", ".heif"
}
# Browsers do not always send a usable filename for a camera capture, so the
# declared content type is used as a fallback for the extension.
CONTENT_TYPE_SUFFIXES = {
    "application/pdf": ".pdf",
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/jpg": ".jpg",
    "image/webp": ".webp",
    "image/tiff": ".tif",
    "image/bmp": ".bmp",
    "image/heic": ".heic",
    "image/heif": ".heif",
}
HEIC_SUFFIXES = {".heic", ".heif"}

AUDIVERIS_BIN = os.environ.get("AUDIVERIS_BIN", "/opt/audiveris/bin/Audiveris")
WORKER_TOKEN = os.environ.get("OMR_SERVICE_TOKEN")
PROCESS_TIMEOUT_SECONDS = int(os.environ.get("OMR_TIMEOUT_SECONDS", "240"))
# Audiveris is CPU- and memory-hungry. Queuing beyond this returns 503 rather
# than letting every request time out together.
MAX_CONCURRENT_JOBS = max(1, int(os.environ.get("OMR_MAX_CONCURRENT_JOBS", "1")))

ALLOWED_ORIGINS = [
    origin.strip().rstrip("/")
    for origin in os.environ.get("OMR_ALLOWED_ORIGINS", "").split(",")
    if origin.strip()
]

app = FastAPI(
    title="Practice Buddy OMR Worker",
    version="1.1.0",
    description="AGPL optical music recognition powered by Audiveris.",
)

# An unset origin list used to disable CORS entirely, which made every browser
# request fail with an opaque network error. The worker holds no credentials
# and no secrets, so the safe default is to answer any origin and say loudly
# that the list should be narrowed.
if not ALLOWED_ORIGINS:
    logger.warning(
        "OMR_ALLOWED_ORIGINS is not set; answering every origin. "
        "Set it to your exact frontend origins before exposing this worker."
    )

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS or ["*"],
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
    expose_headers=["Content-Disposition"],
    max_age=3600,
)

_job_slots = asyncio.Semaphore(MAX_CONCURRENT_JOBS)


def authorize(authorization: str | None) -> None:
    if not WORKER_TOKEN:
        return
    # compare_digest refuses text outside ASCII with a TypeError, so compare
    # bytes. Starlette decodes headers as Latin-1, which this reverses.
    received = (authorization or "").encode("latin-1", errors="replace")
    expected = f"Bearer {WORKER_TOKEN}".encode("utf-8")
    if not secrets.compare_digest(received, expected):
        raise HTTPException(status_code=401, detail="Invalid worker token.")


def resolve_suffix(filename: str | None, content_type: str | None) -> str | None:
    suffix = Path(filename or "").suffix.lower()
    if suffix in ALLOWED_SUFFIXES:
        return suffix

    fallback = CONTENT_TYPE_SUFFIXES.get((content_type or "").split(";")[0].strip().lower())
    return fallback


@app.get("/")
async def root() -> dict[str, str]:
    """Offers the source of this network service, as AGPLv3 section 13 requires."""
    return {
        "service": "Practice Buddy OMR worker",
        "engine": "Audiveris",
        "license": "AGPL-3.0-only",
        "source": SOURCE_URL,
    }


@app.get("/health")
async def health() -> dict[str, str | int]:
    executable = Path(AUDIVERIS_BIN)
    return {
        "status": "ok" if executable.exists() else "missing-audiveris",
        "engine": "Audiveris",
        "license": "AGPL-3.0-only",
        "source": SOURCE_URL,
        "maxUploadBytes": MAX_UPLOAD_BYTES,
        "timeoutSeconds": PROCESS_TIMEOUT_SECONDS,
    }


async def run_heic_conversion(source: Path, target: Path) -> None:
    """Converts an Apple HEIC/HEIF photo, preferring libheif's own converter."""
    candidates = [
        ["heif-convert", str(source), str(target)],
        ["magick", str(source), str(target)],
        ["convert", str(source), str(target)],
    ]

    last_log = ""
    for command in candidates:
        if shutil.which(command[0]) is None:
            continue
        process = await asyncio.create_subprocess_exec(
            *command,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.STDOUT,
        )
        output, _ = await process.communicate()
        if process.returncode == 0 and target.exists():
            return
        last_log = output.decode("utf-8", errors="replace")[-600:]

    logger.warning("HEIC conversion failed: %s", last_log)
    raise HTTPException(
        status_code=422,
        detail="That Apple HEIC/HEIF photo could not be read. Share it as JPEG and try again.",
    )


async def run_audiveris(recognition_input: Path, output_path: Path) -> None:
    process = await asyncio.create_subprocess_exec(
        AUDIVERIS_BIN,
        "-batch",
        "-transcribe",
        "-export",
        "-output",
        str(output_path),
        "--",
        str(recognition_input),
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.STDOUT,
    )

    try:
        stdout, _ = await asyncio.wait_for(
            process.communicate(), timeout=PROCESS_TIMEOUT_SECONDS
        )
    except asyncio.TimeoutError:
        process.kill()
        await process.communicate()
        raise HTTPException(
            status_code=504,
            detail=(
                "Recognition took longer than this worker allows. "
                "One tightly cropped page at a time works best."
            ),
        )

    if process.returncode != 0:
        # The Audiveris log carries server paths and stack traces, so it is kept
        # in the worker's own log instead of being returned to the browser.
        logger.warning(
            "Audiveris exited with %s: %s",
            process.returncode,
            stdout.decode("utf-8", errors="replace")[-2000:],
        )
        raise HTTPException(
            status_code=422,
            detail=(
                "Audiveris could not read this page. Printed notation on a flat, "
                "evenly lit page scans best; handwriting is not supported."
            ),
        )


@app.post("/recognize")
async def recognize(
    file: UploadFile = File(...),
    authorization: str | None = Header(default=None),
) -> FileResponse:
    authorize(authorization)

    suffix = resolve_suffix(file.filename, file.content_type)
    if suffix not in ALLOWED_SUFFIXES:
        raise HTTPException(
            status_code=415,
            detail="Use a PDF, PNG, JPG, WebP, TIFF, BMP, HEIC, or HEIF page.",
        )

    if _job_slots.locked():
        raise HTTPException(
            status_code=503,
            detail="This recognition worker is busy. Wait a moment and try again.",
        )

    async with _job_slots:
        workspace = Path(tempfile.mkdtemp(prefix="practice-buddy-"))
        input_path = workspace / f"input{suffix}"
        output_path = workspace / "output"
        output_path.mkdir()

        try:
            size = 0
            with input_path.open("wb") as destination:
                while chunk := await file.read(1024 * 1024):
                    size += len(chunk)
                    if size > MAX_UPLOAD_BYTES:
                        raise HTTPException(
                            status_code=413,
                            detail="That page is larger than the 25 MB limit.",
                        )
                    destination.write(chunk)

            if size == 0:
                raise HTTPException(status_code=400, detail="That upload was empty.")

            recognition_input = input_path
            if suffix in HEIC_SUFFIXES:
                recognition_input = workspace / "input.png"
                await run_heic_conversion(input_path, recognition_input)

            await run_audiveris(recognition_input, output_path)

            # Audiveris writes beside the -output folder, but a book with its own
            # target path can nest one level deeper, so search recursively.
            outputs = sorted(output_path.rglob("*.mxl")) or sorted(
                output_path.rglob("*.musicxml")
            )
            if not outputs:
                logger.warning("Audiveris produced no MusicXML in %s", output_path)
                raise HTTPException(
                    status_code=422,
                    detail=(
                        "Audiveris found no readable staves on this page. "
                        "Try a straighter, tighter crop of a single printed page."
                    ),
                )

            result = outputs[0]
            media_type = (
                "application/vnd.recordare.musicxml"
                if result.suffix == ".mxl"
                else "application/vnd.recordare.musicxml+xml"
            )

            # Starlette removes this temporary tree after the response body has been sent.
            return FileResponse(
                result,
                media_type=media_type,
                filename=f"recognized-score{result.suffix}",
                headers={
                    "Cache-Control": "no-store",
                    "X-Content-Type-Options": "nosniff",
                },
                background=_CleanupTask(workspace),
            )
        except HTTPException:
            shutil.rmtree(workspace, ignore_errors=True)
            raise
        except Exception as error:
            shutil.rmtree(workspace, ignore_errors=True)
            logger.exception("Recognition worker failed")
            raise HTTPException(
                status_code=500, detail="The recognition worker failed on this page."
            ) from error
        finally:
            await file.close()


class _CleanupTask:
    def __init__(self, path: Path) -> None:
        self.path = path

    async def __call__(self) -> None:
        shutil.rmtree(self.path, ignore_errors=True)
