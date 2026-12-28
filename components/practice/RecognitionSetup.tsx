'use client';

import { Check, Copy, Loader2, Plug, ShieldCheck, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  getUserOmrUrl,
  normalizeOmrUrl,
  probeOmrService,
  setUserOmrUrl,
  type OmrAvailability,
} from '@/lib/scores/omr';

const SOURCE_URL = 'https://github.com/bell-kevin/practiceBuddyBolt';
const WORKER_DOC_URL = `${SOURCE_URL}/blob/main/omr-service/README.md`;

// Podman is the default here because it is FLOSS end to end, daemonless, and
// rootless. Docker reads the same files if that is what a reader already has.
const RUN_COMMAND = [
  'git clone https://github.com/bell-kevin/practiceBuddyBolt',
  'cd practiceBuddyBolt/omr-service',
  'podman compose up --build',
].join('\n');

// Already inside a clone, which is the common case for anyone running the app
// from source.
const RUN_COMMAND_IN_REPO = 'cd omr-service && podman compose up --build';

interface RecognitionSetupProps {
  availability: OmrAvailability;
  onConnected: (url: string) => void;
  onDisconnected: () => void;
  onClose: () => void;
}

export function RecognitionSetup({
  availability,
  onConnected,
  onDisconnected,
  onClose,
}: RecognitionSetupProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState(() => getUserOmrUrl() ?? '');
  const [testing, setTesting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const savedUrl = getUserOmrUrl();
  const connected = availability.state === 'ready';
  // On an HTTPS page the browser blocks plain-HTTP requests, so a worker on the
  // reader's own machine can never be reached from here.
  const isSecurePage = typeof window !== 'undefined' && window.location.protocol === 'https:';

  useEffect(() => {
    inputRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const connect = async () => {
    const normalized = normalizeOmrUrl(url);
    if (!normalized) {
      setProblem('Enter the web address of your recognition service, for example https://omr.example.org.');
      return;
    }

    setTesting(true);
    setProblem(null);
    const result = await probeOmrService(normalized);
    setTesting(false);

    if (!result.ok) {
      setProblem(result.reason);
      return;
    }

    setUserOmrUrl(normalized);
    setUrl(normalized);
    onConnected(normalized);
  };

  const disconnect = () => {
    setUserOmrUrl(null);
    setUrl('');
    setProblem(null);
    onDisconnected();
  };

  const copyCommand = async () => {
    try {
      await navigator.clipboard.writeText(RUN_COMMAND);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setProblem('This browser blocked clipboard access. Select the command and copy it manually.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-[110] grid place-items-center overflow-y-auto bg-[hsl(var(--ink)/0.58)] p-4 backdrop-blur-sm sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="recognition-setup-title"
      onMouseDown={(event) => {
        if (!dialogRef.current?.contains(event.target as Node)) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className="my-auto w-full max-w-lg rounded-[2rem] bg-[hsl(var(--card))] p-6 shadow-float sm:p-8"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="grid h-12 w-12 place-items-center rounded-2xl bg-[hsl(var(--mint)/0.12)] text-[hsl(var(--mint))]">
            <Plug className="h-5 w-5" />
          </div>
          <button
            type="button"
            onClick={onClose}
            className="grid h-10 w-10 place-items-center rounded-full text-[hsl(var(--ink-soft))] transition hover:bg-[hsl(var(--muted))]"
            aria-label="Close recognition setup"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <h2 id="recognition-setup-title" className="font-display mt-5 text-3xl font-semibold">
          Reading photos and PDFs
        </h2>
        <p className="mt-3 text-sm leading-6 text-[hsl(var(--ink-soft))]">
          MusicXML opens instantly in your browser. A photo or PDF is a picture of
          music, so turning it into notes needs Audiveris — a free software
          recognition engine that is too heavy to run in a browser tab. Practice
          Buddy ships it as a container you run yourself, so your pages never pass
          through anyone else&rsquo;s server.
        </p>

        {connected && (
          <p className="mt-4 flex items-center gap-2 rounded-2xl bg-[hsl(var(--mint)/0.1)] px-4 py-3 text-sm font-semibold text-[hsl(var(--mint))]">
            <ShieldCheck className="h-4 w-4 shrink-0" />
            Connected. Photos and PDFs are ready to recognize.
          </p>
        )}

        <ol className="mt-6 space-y-5">
          <li>
            <p className="text-sm font-bold">1. Start the recognition service</p>
            <p className="mt-1 text-sm leading-6 text-[hsl(var(--ink-soft))]">
              Needs Podman or Docker. Run every line — the second one only works
              after the first creates the folder.
            </p>
            <div className="mt-2 rounded-2xl border border-[hsl(var(--ink)/0.12)] bg-[hsl(var(--paper))]">
              <pre className="overflow-x-auto px-4 py-3 text-xs leading-6">
                <code>{RUN_COMMAND}</code>
              </pre>
              <div className="flex justify-end border-t border-[hsl(var(--ink)/0.08)] px-2 py-1.5">
                <button
                  type="button"
                  onClick={copyCommand}
                  className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold text-[hsl(var(--ink-soft))] transition hover:bg-[hsl(var(--muted))] hover:text-[hsl(var(--ink))]"
                >
                  {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>
            <p className="mt-2 text-xs leading-5 text-[hsl(var(--ink-soft))]">
              Already have the repository? Just{' '}
              <code className="rounded bg-[hsl(var(--muted))] px-1 py-0.5">
                {RUN_COMMAND_IN_REPO}
              </code>
            </p>
            <p className="mt-2 text-xs leading-5 text-[hsl(var(--ink-soft))]">
              No Podman or Docker? On Windows and macOS both need a Linux virtual
              machine and administrator rights.{' '}
              <a
                className="font-semibold underline decoration-1 underline-offset-2 hover:text-[hsl(var(--ink))]"
                href={`${WORKER_DOC_URL}#run-it-without-a-container-no-administrator-rights`}
                target="_blank"
                rel="noreferrer noopener"
              >
                The worker also runs natively without one
              </a>
              .
            </p>
            {isSecurePage && (
              <p className="mt-2 rounded-xl bg-[hsl(var(--sun)/0.18)] px-3 py-2 text-xs leading-5">
                This page is served over HTTPS, so it cannot reach a service on your
                own computer. Put the worker on a container host with HTTPS —{' '}
                <a
                  className="font-semibold underline decoration-1 underline-offset-2"
                  href={WORKER_DOC_URL}
                  target="_blank"
                  rel="noreferrer noopener"
                >
                  the setup guide covers a one-command deploy
                </a>
                .
              </p>
            )}
          </li>

          <li>
            <label className="text-sm font-bold" htmlFor="omr-service-url">
              2. Point Practice Buddy at it
            </label>
            <p className="mt-1 text-sm leading-6 text-[hsl(var(--ink-soft))]">
              Saved in this browser only. A site served over HTTPS can only reach a
              service that also uses HTTPS.
            </p>
            <div className="mt-2 flex flex-col gap-2 sm:flex-row">
              <input
                ref={inputRef}
                id="omr-service-url"
                type="url"
                inputMode="url"
                autoComplete="off"
                spellCheck={false}
                placeholder={isSecurePage ? 'https://your-worker.example' : 'http://localhost:8000'}
                value={url}
                onChange={(event) => setUrl(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    connect();
                  }
                }}
                className="h-12 min-w-0 flex-1 rounded-2xl border border-[hsl(var(--ink)/0.16)] bg-[hsl(var(--paper))] px-4 text-sm outline-none transition focus:border-[hsl(var(--mint))] focus:ring-2 focus:ring-[hsl(var(--mint)/0.25)]"
              />
              <button
                type="button"
                onClick={connect}
                disabled={testing}
                className="inline-flex h-12 shrink-0 items-center justify-center gap-2 rounded-2xl bg-[hsl(var(--ink))] px-5 text-sm font-bold text-[hsl(var(--paper))] transition hover:opacity-90 disabled:opacity-60"
              >
                {testing && <Loader2 className="h-4 w-4 animate-spin" />}
                {testing ? 'Checking…' : 'Connect'}
              </button>
            </div>
            {problem && (
              <p role="alert" className="mt-2 text-sm leading-6 text-[hsl(var(--coral-dark))]">
                {problem}
              </p>
            )}
            {savedUrl && (
              <button
                type="button"
                onClick={disconnect}
                className="mt-2 text-sm font-semibold text-[hsl(var(--ink-soft))] underline decoration-1 underline-offset-4 hover:text-[hsl(var(--ink))]"
              >
                Forget this service
              </button>
            )}
          </li>
        </ol>

        <p className="mt-6 border-t border-[hsl(var(--ink)/0.1)] pt-4 text-xs leading-5 text-[hsl(var(--ink-soft))]">
          Practice Buddy and its recognition worker are AGPLv3 free software.{' '}
          <a
            className="font-semibold underline decoration-1 underline-offset-2 hover:text-[hsl(var(--ink))]"
            href={WORKER_DOC_URL}
            target="_blank"
            rel="noreferrer noopener"
          >
            Read the worker setup guide
          </a>
          , or keep using MusicXML, XML, and MXL files — those never leave your device.
        </p>
      </div>
    </div>
  );
}
