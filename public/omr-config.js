/*
 * Practice Buddy runtime configuration.
 * Copyright (C) 2025 Practice Buddy contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 *
 * This file is copied verbatim into `dist/` and is read at page load, so a
 * site that is already published can be pointed at an Audiveris recognition
 * worker by editing this one line — no rebuild and no redeploy of the app
 * bundle required. Leave it empty to have the visitor's own browser read
 * photos and PDFs.
 *
 *   window.__PRACTICE_BUDDY_CONFIG__ = { omrServiceUrl: 'https://omr.example.org' };
 *
 * The value is public. Never put a token or any other secret here.
 */
window.__PRACTICE_BUDDY_CONFIG__ = {
  omrServiceUrl: '',
};
