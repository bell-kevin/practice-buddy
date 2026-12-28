# Practice Buddy OMR worker.
# Copyright (C) 2025 Practice Buddy contributors.
# SPDX-License-Identifier: AGPL-3.0-only
FROM ubuntu:24.04

ARG AUDIVERIS_VERSION=5.11.0

ENV DEBIAN_FRONTEND=noninteractive \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    # Audiveris looks this up by name; without it the text step finds no OCR
    # data and recognition quality collapses.
    TESSDATA_PREFIX=/usr/share/tesseract-ocr/5/tessdata \
    # No display exists in a container, and AWT initialisation fails without this.
    JAVA_TOOL_OPTIONS=-Djava.awt.headless=true

# fontconfig and a core font are required for the JVM's text rendering;
# libheif-examples provides heif-convert for iPhone photos.
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        ca-certificates \
        curl \
        fontconfig \
        fonts-dejavu-core \
        imagemagick \
        libheif1 \
        libheif-examples \
        python3 \
        python3-pip \
        tesseract-ocr \
        tesseract-ocr-eng \
    && rm -rf /var/lib/apt/lists/*

# Audiveris publishes Linux packages for amd64 only. Checking the real dpkg
# architecture keeps this correct under both BuildKit and the classic builder,
# and fails with an instruction instead of an opaque `test` error.
RUN set -eux; \
    arch="$(dpkg --print-architecture)"; \
    if [ "$arch" != "amd64" ]; then \
        echo "Audiveris ships Linux builds for amd64 only (this stage is $arch)." >&2; \
        echo "Build with: docker build --platform=linux/amd64 ." >&2; \
        exit 1; \
    fi; \
    curl -fsSL -o /tmp/audiveris.deb \
        "https://github.com/Audiveris/audiveris/releases/download/${AUDIVERIS_VERSION}/Audiveris-${AUDIVERIS_VERSION}-ubuntu24.04-x86_64.deb"; \
    apt-get update; \
    apt-get install -y --no-install-recommends /tmp/audiveris.deb; \
    rm -f /tmp/audiveris.deb; \
    rm -rf /var/lib/apt/lists/*; \
    test -x /opt/audiveris/bin/Audiveris

WORKDIR /service
COPY requirements.txt .
RUN pip3 install --no-cache-dir --break-system-packages -r requirements.txt
COPY app.py .

# Audiveris writes its settings and logs under $HOME, so the runtime user needs
# a home directory it owns.
RUN useradd --create-home --uid 10001 practicebuddy \
    && chown -R practicebuddy:practicebuddy /service
USER practicebuddy
ENV HOME=/home/practicebuddy

EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=45s --retries=3 \
  CMD curl -fsS http://127.0.0.1:8000/health || exit 1

CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1"]
