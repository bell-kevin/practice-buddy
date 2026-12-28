/**
 * Resolution and client for the optional Audiveris recognition worker.
 *
 * `VITE_OMR_SERVICE_URL` is baked in at build time, so a static deploy that was
 * built without it can never reach a worker. Three later-binding sources are
 * checked first so an already-published build can be pointed at a worker
 * without rebuilding.
 */

const STORAGE_KEY = 'practice-buddy:omr-service-url';
const SAME_ORIGIN_PATH = '/omr';
const PROBE_TIMEOUT_MS = 8000;

export type OmrEndpointOrigin = 'user' | 'runtime' | 'build' | 'same-origin';

export interface OmrEndpoint {
  url: string;
  origin: OmrEndpointOrigin;
}

export type OmrAvailability =
  /** Still probing; the UI shows recognition as pending, not broken. */
  | { state: 'checking' }
  /** A worker answered /health and reported a usable Audiveris install. */
  | { state: 'ready'; endpoint: OmrEndpoint }
  /** No worker address is configured anywhere. */
  | { state: 'unconfigured' }
  /** An address is configured but the worker did not answer usably. */
  | { state: 'unreachable'; endpoint: OmrEndpoint; reason: string };

declare global {
  interface Window {
    __PRACTICE_BUDDY_CONFIG__?: { omrServiceUrl?: string };
  }
}

/**
 * Accepts a bare host, a full URL, or a URL with a trailing slash or a
 * trailing `/recognize`, and returns the base URL the client appends to.
 */
export function normalizeOmrUrl(raw: string | undefined | null): string | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;

  // Reject any other scheme up front. Prepending https to `ftp://host` would
  // otherwise produce `https://ftp//host`, which parses as a valid https URL.
  // The negative lookahead keeps `localhost:8000` a host and port, not a scheme.
  const explicitScheme = /^([a-z][a-z0-9+.-]*):(?!\d)/i.exec(trimmed)?.[1]?.toLowerCase();
  if (explicitScheme && explicitScheme !== 'http' && explicitScheme !== 'https') return null;

  // A bare host gets https, except for loopback names, which are never served
  // over TLS in the local `docker compose` setup this dialog describes.
  const isLoopback = /^(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/i.test(trimmed);
  const withScheme = explicitScheme
    ? trimmed
    : `${isLoopback ? 'http' : 'https'}://${trimmed}`;

  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  if (!parsed.hostname) return null;

  const path = parsed.pathname.replace(/\/+$/, '').replace(/\/(recognize|health)$/i, '');
  return `${parsed.origin}${path}`;
}

function readStoredUrl(): string | null {
  try {
    return normalizeOmrUrl(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    // Private browsing can throw on localStorage access.
    return null;
  }
}

/** Persists a worker address for this browser, or clears it when given null. */
export function setUserOmrUrl(raw: string | null): string | null {
  const normalized = raw === null ? null : normalizeOmrUrl(raw);
  try {
    if (normalized) {
      window.localStorage.setItem(STORAGE_KEY, normalized);
    } else {
      window.localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // A rejected write still leaves the value usable for this session.
  }
  return normalized;
}

export function getUserOmrUrl(): string | null {
  return readStoredUrl();
}

/**
 * Candidate workers in priority order: this browser's saved address, the
 * editable `public/omr-config.js` shipped with the build, the build-time
 * variable, then a same-origin path for hosts that reverse-proxy the worker.
 */
export function omrEndpointCandidates(): OmrEndpoint[] {
  const candidates: OmrEndpoint[] = [];
  const push = (url: string | null, origin: OmrEndpointOrigin) => {
    if (url && !candidates.some((candidate) => candidate.url === url)) {
      candidates.push({ url, origin });
    }
  };

  push(readStoredUrl(), 'user');
  push(normalizeOmrUrl(window.__PRACTICE_BUDDY_CONFIG__?.omrServiceUrl), 'runtime');
  push(normalizeOmrUrl(import.meta.env.VITE_OMR_SERVICE_URL), 'build');
  push(`${window.location.origin}${SAME_ORIGIN_PATH}`, 'same-origin');

  return candidates;
}

async function fetchWithTimeout(url: string, signal: AbortSignal | undefined, timeoutMs: number) {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort);

  try {
    return await fetch(url, {
      method: 'GET',
      signal: controller.signal,
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });
  } finally {
    window.clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

export interface OmrProbeResult {
  ok: boolean;
  reason: string;
}

/**
 * Confirms a worker is really there. A static host answers any path with the
 * SPA shell, so the JSON body is checked rather than only the status code.
 */
export async function probeOmrService(
  baseUrl: string,
  signal?: AbortSignal
): Promise<OmrProbeResult> {
  // Browsers block this before the request leaves, and report only a generic
  // network failure, so it is worth naming.
  if (window.location.protocol === 'https:' && baseUrl.startsWith('http://')) {
    return {
      ok: false,
      reason:
        'This page is served over HTTPS, so it cannot reach a recognition service on plain HTTP. Put the service behind HTTPS.',
    };
  }

  let response: Response;
  try {
    response = await fetchWithTimeout(`${baseUrl}/health`, signal, PROBE_TIMEOUT_MS);
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      return { ok: false, reason: 'The recognition service did not answer in time.' };
    }
    return {
      ok: false,
      reason:
        'The recognition service could not be reached. Check the address, that it uses HTTPS, and that it allows this site in OMR_ALLOWED_ORIGINS.',
    };
  }

  if (!response.ok) {
    return { ok: false, reason: `The recognition service answered with HTTP ${response.status}.` };
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    return { ok: false, reason: 'That address answered, but it is not a Practice Buddy worker.' };
  }

  const health = payload as { status?: string; engine?: string };
  if (health?.engine !== 'Audiveris') {
    return { ok: false, reason: 'That address answered, but it is not a Practice Buddy worker.' };
  }
  if (health.status !== 'ok') {
    return {
      ok: false,
      reason: 'The worker is running but Audiveris is not installed in it.',
    };
  }

  return { ok: true, reason: 'Recognition is connected.' };
}

/**
 * Finds the first candidate that answers. Same-origin is only accepted when it
 * really is a worker, so static hosts serving index.html are not mistaken for one.
 */
export async function resolveOmrService(signal?: AbortSignal): Promise<OmrAvailability> {
  let firstFailure: { endpoint: OmrEndpoint; reason: string } | null = null;

  for (const endpoint of omrEndpointCandidates()) {
    const result = await probeOmrService(endpoint.url, signal);
    if (result.ok) return { state: 'ready', endpoint };

    // A missing same-origin worker is the normal static-hosting case, not a
    // misconfiguration worth reporting.
    if (!firstFailure && endpoint.origin !== 'same-origin') {
      firstFailure = { endpoint, reason: result.reason };
    }
  }

  if (firstFailure) {
    return { state: 'unreachable', endpoint: firstFailure.endpoint, reason: firstFailure.reason };
  }
  return { state: 'unconfigured' };
}

export interface RecognizedScan {
  blob: Blob;
  fileName: string;
}

/** Posts one page to the worker and returns its MusicXML (usually `.mxl`). */
export async function recognizeWithWorker(
  baseUrl: string,
  file: File,
  signal: AbortSignal
): Promise<RecognizedScan> {
  const body = new FormData();
  body.append('file', file);

  let response: Response;
  try {
    response = await fetch(`${baseUrl}/recognize`, { method: 'POST', body, signal });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new Error(
      'Practice Buddy could not reach the recognition service. Check your connection and that the service is still running.'
    );
  }

  if (!response.ok) {
    throw new Error(await readWorkerError(response));
  }

  const contentDisposition = response.headers.get('content-disposition') || '';
  const fileName =
    contentDisposition.match(/filename="?([^";]+)"?/i)?.[1] || 'recognized-score.mxl';

  return { blob: await response.blob(), fileName };
}

async function readWorkerError(response: Response): Promise<string> {
  if (response.status === 413) {
    return 'That page is larger than the 25 MB the recognition service accepts. Try a single page or a smaller scan.';
  }
  if (response.status === 429 || response.status === 503) {
    return 'The recognition service is busy right now. Wait a moment and try again.';
  }
  if (response.status === 504) {
    return 'Recognition took too long. One tightly cropped page works best.';
  }

  try {
    const payload = await response.json();
    const detail = payload?.detail ?? payload?.error;
    if (typeof detail === 'string' && detail.trim()) return detail.trim();
  } catch {
    // Fall through to the generic message when the body is not JSON.
  }

  return 'This page could not be recognized. A flat, evenly lit, printed page works best.';
}
