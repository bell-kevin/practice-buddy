'use client';

import {
  ArrowRight,
  BadgeCheck,
  Camera,
  ChevronRight,
  CircleHelp,
  FileMusic,
  Github,
  Heart,
  Import,
  Laptop,
  Loader2,
  LockKeyhole,
  Music2,
  Play,
  Plug,
  ScanLine,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { toast } from 'sonner';
import { BrandMark } from './BrandMark';
import { RecognitionSetup } from './RecognitionSetup';
import {
  createStoredScore,
  fileToMusicXml,
  isDirectScoreFile,
  isScanFile,
  openScoreFile,
} from '@/lib/scores/import';
import {
  clearScores,
  listRecentScores,
  loadScore,
  removeScore,
  saveScore,
} from '@/lib/scores/library';
import {
  recognizeWithWorker,
  resolveOmrService,
  type OmrAvailability,
} from '@/lib/scores/omr';
import type { RecentScore, StoredScore } from '@/lib/scores/types';

const PracticeWorkspace = lazy(() => import('./PracticeWorkspace'));

function WorkspaceFallback() {
  return (
    <div className="grid min-h-screen place-items-center bg-[hsl(var(--paper))]">
      <div className="flex items-center gap-3 text-sm text-[hsl(var(--ink-soft))]">
        <Loader2 className="h-5 w-5 animate-spin" />
        Preparing your practice desk…
      </div>
    </div>
  );
}

type ProcessingState = {
  title: string;
  detail: string;
  stage: 1 | 2 | 3;
} | null;

const SCORE_ONLY_FILES = '.musicxml,.mxl,.xml';
const ALL_SUPPORTED_FILES =
  '.musicxml,.mxl,.xml,.pdf,.png,.jpg,.jpeg,.webp,.tif,.tiff,.bmp,.heic,.heif,application/pdf,image/*';

const SOURCE_URL = 'https://github.com/bell-kevin/practiceBuddy';

const RECOGNITION_OFFLINE_MESSAGE =
  'Photos and PDFs need the Audiveris recognition service, which is not connected to this browser yet. MusicXML, XML, and MXL files open right away.';

function sourceLabel(source: RecentScore['source']) {
  if (source === 'scan') return 'Recognized scan';
  if (source === 'sample') return 'Practice Buddy sample';
  if (source === 'mxl') return 'Compressed MusicXML';
  return 'MusicXML';
}

function friendlyDate(timestamp: number) {
  const elapsed = Date.now() - timestamp;
  if (elapsed < 60_000) return 'Just now';
  if (elapsed < 3_600_000) return `${Math.floor(elapsed / 60_000)}m ago`;
  if (elapsed < 86_400_000) return `${Math.floor(elapsed / 3_600_000)}h ago`;
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
  }).format(timestamp);
}

export default function PracticeBuddyApp() {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const [currentScore, setCurrentScore] = useState<StoredScore | null>(null);
  const [recentScores, setRecentScores] = useState<RecentScore[]>([]);
  const [processing, setProcessing] = useState<ProcessingState>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [recentsReady, setRecentsReady] = useState(false);
  const [omr, setOmr] = useState<OmrAvailability>({ state: 'checking' });
  const [setupOpen, setSetupOpen] = useState(false);
  const [canCancel, setCanCancel] = useState(false);

  const recognitionReady = omr.state === 'ready';
  const recognitionChecking = omr.state === 'checking';

  const refreshRecents = useCallback(async () => {
    try {
      setRecentScores(await listRecentScores());
    } catch {
      // Private browsing can disable IndexedDB. The open score still works in memory.
    } finally {
      setRecentsReady(true);
    }
  }, []);

  useEffect(() => {
    refreshRecents();
  }, [refreshRecents]);

  // Probing on load lets the page offer photo and PDF import honestly instead
  // of accepting a scan and failing after the upload.
  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    resolveOmrService(controller.signal)
      .then((availability) => {
        if (active) setOmr(availability);
      })
      .catch(() => {
        if (active) setOmr({ state: 'unconfigured' });
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  const finishImport = useCallback(
    async (score: StoredScore) => {
      setProcessing({
        title: 'Building your practice view',
        detail: 'Preparing notation and playback controls…',
        stage: 3,
      });

      try {
        await saveScore(score);
        await refreshRecents();
      } catch {
        toast.info('The score is open, but this browser did not allow on-device saving.');
      }

      setCurrentScore(score);
      setProcessing(null);
      setScanError(null);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [refreshRecents]
  );

  const recognizeScan = useCallback(
    async (file: File) => {
      setScanError(null);
      setProcessing({
        title: 'Preparing your scan',
        detail: 'Making sure Audiveris is reachable before your page is uploaded…',
        stage: 1,
      });

      // The page-load probe can be stale, so re-check only when it did not
      // find a worker; a worker may have started since then.
      let availability = omr;
      if (availability.state !== 'ready') {
        availability = await resolveOmrService();
        setOmr(availability);
      }

      if (availability.state !== 'ready') {
        setProcessing(null);
        setScanError(
          availability.state === 'unreachable'
            ? `${availability.reason} Photos and PDFs need that service; MusicXML, XML, and MXL still open right away.`
            : RECOGNITION_OFFLINE_MESSAGE
        );
        return;
      }

      const controller = new AbortController();
      abortRef.current = controller;
      setCanCancel(true);

      try {
        setProcessing({
          title: 'Reading the notation',
          detail:
            'Audiveris is finding staves, notes, rhythms, and voices. A clear single page works best.',
          stage: 2,
        });

        const recognized = await recognizeWithWorker(
          availability.endpoint.url,
          file,
          controller.signal
        );
        const xml = await fileToMusicXml(recognized.blob, recognized.fileName);
        const score = createStoredScore(xml, file.name, 'scan', true);
        await finishImport(score);
        toast.success('Scan recognized. Compare the playback with your original page.');
      } catch (error) {
        // `fetch` rejects with a DOMException on abort, so match on the name
        // rather than on the constructor.
        if ((error as { name?: string })?.name === 'AbortError') {
          toast.info('Recognition cancelled.');
        } else {
          setScanError(
            error instanceof Error ? error.message : 'This page could not be recognized.'
          );
        }
        setProcessing(null);
      } finally {
        abortRef.current = null;
        setCanCancel(false);
      }
    },
    [finishImport, omr]
  );

  const handleFile = useCallback(
    async (file?: File) => {
      if (!file) return;

      try {
        if (isDirectScoreFile(file)) {
          setScanError(null);
          setProcessing({
            title: 'Opening your score',
            detail: 'Checking the MusicXML and reading score details…',
            stage: 1,
          });
          const score = await openScoreFile(file);
          await finishImport(score);
          toast.success('Score ready to practice.');
          return;
        }

        if (isScanFile(file)) {
          await recognizeScan(file);
          return;
        }

        throw new Error(
          'Choose MusicXML, MXL, PDF, PNG, JPG, WebP, TIFF, BMP, HEIC, or HEIF.'
        );
      } catch (error) {
        // One surface per failure: the inline notice sits beside the buttons the
        // reader needs next, so the same text is not also raised as a toast.
        setProcessing(null);
        setScanError(
          error instanceof Error ? error.message : 'Practice Buddy could not open this file.'
        );
      }
    },
    [finishImport, recognizeScan]
  );

  const loadSample = useCallback(async () => {
    setScanError(null);
    setProcessing({
      title: 'Loading the sample',
      detail: 'Opening a short public-domain melody…',
      stage: 1,
    });

    try {
      const response = await fetch(`${import.meta.env.BASE_URL}sample.musicxml`);
      if (!response.ok) throw new Error('The sample score is unavailable.');
      const xml = await response.text();
      const score = createStoredScore(
        xml,
        'Twinkle Twinkle Little Star.musicxml',
        'sample'
      );
      await finishImport(score);
    } catch (error) {
      setProcessing(null);
      toast.error(error instanceof Error ? error.message : 'Could not load the sample.');
    }
  }, [finishImport]);

  const openRecent = useCallback(async (summary: RecentScore) => {
    try {
      setProcessing({
        title: 'Opening your score',
        detail: summary.title,
        stage: 1,
      });
      const score = await loadScore(summary.id);
      if (!score) throw new Error('This score is no longer stored on this device.');
      score.openedAt = Date.now();
      await saveScore(score);
      setCurrentScore(score);
      setProcessing(null);
    } catch (error) {
      setProcessing(null);
      toast.error(error instanceof Error ? error.message : 'Could not open this score.');
      refreshRecents();
    }
  }, [refreshRecents]);

  const deleteRecent = useCallback(
    async (id: string) => {
      try {
        await removeScore(id);
        setRecentScores((scores) => scores.filter((score) => score.id !== id));
        toast.success('Removed from this device.');
      } catch {
        toast.error('Could not remove that score.');
      }
    },
    []
  );

  if (currentScore) {
    return (
      <Suspense fallback={<WorkspaceFallback />}>
        <PracticeWorkspace
          score={currentScore}
          onClose={() => {
            setCurrentScore(null);
            refreshRecents();
          }}
          onChooseAnother={() => {
            setCurrentScore(null);
            window.setTimeout(() => fileInputRef.current?.click(), 50);
          }}
        />
      </Suspense>
    );
  }

  return (
    <div className="paper-grain min-h-screen overflow-hidden">
      <input
        ref={fileInputRef}
        type="file"
        accept={recognitionReady ? ALL_SUPPORTED_FILES : SCORE_ONLY_FILES}
        className="sr-only"
        onChange={(event) => {
          handleFile(event.target.files?.[0]);
          event.currentTarget.value = '';
        }}
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        onChange={(event) => {
          handleFile(event.target.files?.[0]);
          event.currentTarget.value = '';
        }}
      />

      <header className="relative z-20 border-b border-[hsl(var(--ink)/0.09)]">
        <div className="mx-auto flex h-[74px] max-w-7xl items-center justify-between px-5 sm:px-8">
          <a href="#top" aria-label="Practice Buddy home">
            <BrandMark />
          </a>
          <nav className="hidden items-center gap-8 text-sm font-medium text-[hsl(var(--ink-soft))] md:flex">
            <a className="transition-colors hover:text-[hsl(var(--ink))]" href="#how-it-works">
              How it works
            </a>
            <a className="transition-colors hover:text-[hsl(var(--ink))]" href="#privacy">
              Privacy
            </a>
            <a className="transition-colors hover:text-[hsl(var(--ink))]" href="#open-source">
              Free software
            </a>
          </nav>
          <button
            type="button"
            onClick={loadSample}
            className="inline-flex h-10 items-center gap-2 rounded-full border border-[hsl(var(--ink)/0.18)] bg-white/45 px-4 text-sm font-semibold transition hover:-translate-y-0.5 hover:bg-white"
          >
            <Play className="h-3.5 w-3.5 fill-current" />
            <span className="hidden sm:inline">Try a sample</span>
            <span className="sm:hidden">Demo</span>
          </button>
        </div>
      </header>

      <main id="top">
        <section className="relative mx-auto grid max-w-7xl gap-12 px-5 pb-20 pt-14 sm:px-8 sm:pt-20 lg:grid-cols-[0.9fr_1.1fr] lg:items-center lg:gap-16 lg:pb-28">
          <div className="relative z-10 max-w-2xl">
            <div className="mb-7 inline-flex items-center gap-2 rounded-full border border-[hsl(var(--mint)/0.3)] bg-[hsl(var(--mint)/0.1)] px-3 py-1.5 text-xs font-bold uppercase tracking-[0.13em] text-[hsl(var(--mint))]">
              <Sparkles className="h-3.5 w-3.5" />
              No account. No lock-in.
            </div>
            <h1 className="font-display text-balance text-[clamp(3.7rem,8.5vw,7.6rem)] font-medium leading-[0.82] text-[hsl(var(--ink))]">
              Turn sheet music
              <span className="mt-3 block italic text-[hsl(var(--coral))]">into sound.</span>
            </h1>
            <p className="mt-8 max-w-xl text-balance text-lg leading-8 text-[hsl(var(--ink-soft))] sm:text-xl">
              Take a photo or add a PDF or MusicXML score. Practice Buddy reads the
              notation and gives you a patient player with tempo, looping, and a
              metronome.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-3 text-sm text-[hsl(var(--ink-soft))]">
              <span className="inline-flex items-center gap-2">
                <BadgeCheck className="h-4 w-4 text-[hsl(var(--mint))]" />
                Works on iPhone & Android
              </span>
              <span className="inline-flex items-center gap-2">
                <Zap className="h-4 w-4 text-[hsl(var(--coral))]" />
                MusicXML opens instantly
              </span>
            </div>
          </div>

          <div className="relative">
            <div
              className={`relative overflow-hidden rounded-[2rem] border-2 bg-[hsl(var(--card))] p-4 shadow-paper transition sm:p-6 ${
                dragActive
                  ? 'scale-[1.01] border-[hsl(var(--coral))]'
                  : 'border-[hsl(var(--ink)/0.13)]'
              }`}
              onDragEnter={(event) => {
                event.preventDefault();
                setDragActive(true);
              }}
              onDragOver={(event) => event.preventDefault()}
              onDragLeave={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget as Node)) {
                  setDragActive(false);
                }
              }}
              onDrop={(event) => {
                event.preventDefault();
                setDragActive(false);
                handleFile(event.dataTransfer.files?.[0]);
              }}
            >
              <div className="mb-4 flex items-center justify-between px-1">
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.16em] text-[hsl(var(--ink-soft))]">
                    Add your score
                  </p>
                  <p className="mt-1 text-sm text-[hsl(var(--ink-soft))]">
                    Choose the easiest route in.
                  </p>
                </div>
                <span className="rounded-full bg-[hsl(var(--mint)/0.1)] px-3 py-1 text-xs font-bold text-[hsl(var(--mint))]">
                  Private-first
                </span>
              </div>

              <div className="grid gap-3">
                <button
                  type="button"
                  onClick={() =>
                    recognitionReady ? cameraInputRef.current?.click() : setSetupOpen(true)
                  }
                  aria-describedby={
                    !recognitionChecking && !recognitionReady ? 'recognition-state' : undefined
                  }
                  className="group flex min-h-[94px] items-center gap-4 rounded-2xl border border-[hsl(var(--ink)/0.12)] bg-[hsl(var(--paper)/0.68)] p-4 text-left transition hover:-translate-y-0.5 hover:border-[hsl(var(--coral)/0.55)] hover:bg-white hover:shadow-md sm:p-5"
                >
                  <span
                    className={`grid h-12 w-12 shrink-0 place-items-center rounded-2xl text-white shadow-sm ${
                      recognitionReady
                        ? 'bg-[hsl(var(--coral))]'
                        : 'bg-[hsl(var(--coral)/0.45)]'
                    }`}
                  >
                    <Camera className="h-5 w-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-bold">Take a photo</span>
                    <span className="mt-1 block text-sm leading-5 text-[hsl(var(--ink-soft))]">
                      {recognitionChecking
                        ? 'Checking whether recognition is available…'
                        : recognitionReady
                          ? 'Use your phone’s rear camera'
                          : 'Needs the recognition service — set it up'}
                    </span>
                  </span>
                  <ChevronRight className="h-5 w-5 text-[hsl(var(--ink-soft))] transition-transform group-hover:translate-x-1" />
                </button>

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="group flex min-h-[94px] items-center gap-4 rounded-2xl border border-[hsl(var(--ink)/0.12)] bg-[hsl(var(--paper)/0.68)] p-4 text-left transition hover:-translate-y-0.5 hover:border-[hsl(var(--mint)/0.65)] hover:bg-white hover:shadow-md sm:p-5"
                >
                  <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-[hsl(var(--ink))] text-[hsl(var(--paper))] shadow-sm">
                    <Upload className="h-5 w-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2 font-bold">
                      Choose a file
                      <span className="rounded-full bg-[hsl(var(--sun)/0.35)] px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider">
                        XML is fastest
                      </span>
                    </span>
                    <span className="mt-1 block text-sm leading-5 text-[hsl(var(--ink-soft))]">
                      {recognitionReady
                        ? 'PDF, image, MusicXML, XML, or MXL'
                        : 'MusicXML, XML, or MXL'}
                    </span>
                  </span>
                  <ChevronRight className="h-5 w-5 text-[hsl(var(--ink-soft))] transition-transform group-hover:translate-x-1" />
                </button>

                <button
                  type="button"
                  onClick={loadSample}
                  className="group flex items-center justify-between rounded-2xl border border-dashed border-[hsl(var(--ink)/0.2)] px-5 py-3.5 text-sm font-semibold text-[hsl(var(--ink-soft))] transition hover:border-[hsl(var(--ink)/0.4)] hover:bg-[hsl(var(--paper))] hover:text-[hsl(var(--ink))]"
                >
                  <span className="inline-flex items-center gap-2">
                    <Play className="h-4 w-4 fill-current" />
                    Not ready to upload? Hear the sample
                  </span>
                  <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
                </button>
              </div>

              <p className="mt-4 text-center text-xs leading-5 text-[hsl(var(--ink-soft))]">
                {recognitionReady
                  ? 'Drop a file here, or use a physical scanner first and upload its PDF or image.'
                  : 'Drop a MusicXML, XML, or MXL file here.'}
              </p>

              {!recognitionChecking && !recognitionReady && (
                <div
                  id="recognition-state"
                  className="mt-4 rounded-2xl border border-[hsl(var(--ink)/0.12)] bg-[hsl(var(--paper)/0.72)] p-4 text-sm leading-6"
                >
                  <div className="flex gap-3">
                    <Plug className="mt-0.5 h-5 w-5 shrink-0 text-[hsl(var(--ink-soft))]" />
                    <div className="min-w-0">
                      <p className="font-bold text-[hsl(var(--ink))]">
                        Photo and PDF reading is off
                      </p>
                      <p className="mt-1 text-[hsl(var(--ink-soft))]">
                        {omr.state === 'unreachable'
                          ? omr.reason
                          : 'Turning a picture of music into notes needs the Audiveris service, which you run yourself. Scores in MusicXML, XML, or MXL open here instantly.'}
                      </p>
                      <button
                        type="button"
                        onClick={() => setSetupOpen(true)}
                        className="mt-2 font-bold text-[hsl(var(--mint))] underline decoration-2 underline-offset-4"
                      >
                        Set up recognition
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {scanError && (
                <div
                  role="alert"
                  className="mt-4 rounded-2xl border border-[hsl(var(--coral)/0.3)] bg-[hsl(var(--coral)/0.07)] p-4 text-sm leading-6"
                >
                  <div className="flex gap-3">
                    <CircleHelp className="mt-0.5 h-5 w-5 shrink-0 text-[hsl(var(--coral-dark))]" />
                    <div className="min-w-0">
                      <p className="font-bold text-[hsl(var(--ink))]">That route needs attention</p>
                      <p className="mt-1 text-[hsl(var(--ink-soft))]">{scanError}</p>
                      <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1">
                        <button
                          type="button"
                          onClick={() => {
                            setScanError(null);
                            fileInputRef.current?.click();
                          }}
                          className="font-bold text-[hsl(var(--coral-dark))] underline decoration-2 underline-offset-4"
                        >
                          Choose another file
                        </button>
                        {!recognitionReady && (
                          <button
                            type="button"
                            onClick={() => setSetupOpen(true)}
                            className="font-bold text-[hsl(var(--coral-dark))] underline decoration-2 underline-offset-4"
                          >
                            Set up recognition
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="pointer-events-none absolute -right-20 -top-20 -z-10 h-64 w-64 rounded-full bg-[hsl(var(--sun)/0.28)] blur-3xl" />
            <div className="pointer-events-none absolute -bottom-20 -left-12 -z-10 h-52 w-52 rounded-full bg-[hsl(var(--mint)/0.18)] blur-3xl" />
          </div>
        </section>

        {recentsReady && recentScores.length > 0 && (
          <section className="border-y border-[hsl(var(--ink)/0.08)] bg-white/35">
            <div className="mx-auto max-w-7xl px-5 py-12 sm:px-8">
              <div className="mb-6 flex items-end justify-between gap-4">
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.16em] text-[hsl(var(--ink-soft))]">
                    Stored only in this browser
                  </p>
                  <h2 className="font-display mt-1 text-3xl font-semibold">Recent on this device</h2>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await clearScores();
                    setRecentScores([]);
                    toast.success('On-device score history cleared.');
                  }}
                  className="text-sm font-semibold text-[hsl(var(--ink-soft))] underline decoration-1 underline-offset-4 hover:text-[hsl(var(--ink))]"
                >
                  Clear all
                </button>
              </div>
              <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                {recentScores.map((score) => (
                  <div
                    key={score.id}
                    className="group flex items-center gap-3 rounded-2xl border border-[hsl(var(--ink)/0.1)] bg-[hsl(var(--card)/0.88)] p-3 transition hover:-translate-y-0.5 hover:shadow-md"
                  >
                    <button
                      type="button"
                      onClick={() => openRecent(score)}
                      className="flex min-w-0 flex-1 items-center gap-3 rounded-xl text-left"
                    >
                      <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-[hsl(var(--paper-deep))]">
                        <FileMusic className="h-5 w-5 text-[hsl(var(--coral))]" />
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate font-bold">{score.title}</span>
                        <span className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-[hsl(var(--ink-soft))]">
                          {sourceLabel(score.source)}
                          <span aria-hidden="true">·</span>
                          {friendlyDate(score.openedAt)}
                        </span>
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteRecent(score.id)}
                      className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-[hsl(var(--ink-soft))] opacity-70 transition hover:bg-[hsl(var(--coral)/0.1)] hover:text-[hsl(var(--coral-dark))] focus:opacity-100 group-hover:opacity-100"
                      aria-label={`Remove ${score.title} from this device`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}

        <section id="how-it-works" className="mx-auto max-w-7xl px-5 py-24 sm:px-8 lg:py-32">
          <div className="grid gap-14 lg:grid-cols-[0.72fr_1.28fr] lg:gap-20">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.16em] text-[hsl(var(--coral-dark))]">
                One friendly workflow
              </p>
              <h2 className="font-display mt-4 text-balance text-5xl font-medium leading-[0.95] sm:text-6xl">
                From page to practice in three beats.
              </h2>
              <p className="mt-6 max-w-md leading-7 text-[hsl(var(--ink-soft))]">
                The fast route stays in your browser. Recognition is there when the
                score only exists on paper.
              </p>
            </div>

            <div className="grid gap-px overflow-hidden rounded-[2rem] border border-[hsl(var(--ink)/0.12)] bg-[hsl(var(--ink)/0.12)] sm:grid-cols-3">
              {[
                {
                  number: '01',
                  icon: Import,
                  title: 'Bring the page',
                  text: 'Take a photo, upload your scanner’s PDF, or open MusicXML.',
                },
                {
                  number: '02',
                  icon: ScanLine,
                  title: 'Read the notes',
                  text: 'MusicXML opens locally. Printed pages use the optional FLOSS recognizer.',
                },
                {
                  number: '03',
                  icon: Play,
                  title: 'Make it yours',
                  text: 'Listen slowly, loop a phrase, add the click, then build up.',
                },
              ].map((item) => (
                <article key={item.number} className="bg-[hsl(var(--card))] p-7 sm:min-h-[310px]">
                  <div className="flex items-center justify-between">
                    <span className="font-display text-4xl italic text-[hsl(var(--coral))]">
                      {item.number}
                    </span>
                    <item.icon className="h-5 w-5 text-[hsl(var(--ink-soft))]" />
                  </div>
                  <h3 className="mt-20 text-lg font-bold">{item.title}</h3>
                  <p className="mt-3 text-sm leading-6 text-[hsl(var(--ink-soft))]">
                    {item.text}
                  </p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="overflow-hidden bg-[hsl(var(--ink))] text-[hsl(var(--paper))]">
          <div className="mx-auto grid max-w-7xl gap-14 px-5 py-20 sm:px-8 lg:grid-cols-2 lg:items-center lg:py-28">
            <div className="relative min-h-[410px]">
              <div className="animate-score-in absolute left-[5%] top-[3%] w-[88%] rotate-[-3deg] rounded-sm bg-[#fffdf7] p-7 text-[hsl(var(--ink))] shadow-float sm:p-10">
                <div className="flex items-start justify-between border-b border-[hsl(var(--ink)/0.12)] pb-5">
                  <div>
                    <p className="font-display text-2xl font-semibold">Your score</p>
                    <p className="mt-1 text-xs text-[hsl(var(--ink-soft))]">Ready to practice</p>
                  </div>
                  <Music2 className="h-7 w-7 text-[hsl(var(--coral))]" />
                </div>
                <div className="staff-lines relative mt-7 h-44 overflow-hidden">
                  <span className="absolute left-[14%] top-[29px] h-5 w-7 -rotate-12 rounded-full bg-[hsl(var(--ink))]" />
                  <span className="absolute left-[19%] top-[4px] h-12 w-0.5 bg-[hsl(var(--ink))]" />
                  <span className="absolute left-[37%] top-[74px] h-5 w-7 -rotate-12 rounded-full bg-[hsl(var(--ink))]" />
                  <span className="absolute left-[42%] top-[49px] h-12 w-0.5 bg-[hsl(var(--ink))]" />
                  <span className="absolute left-[62%] top-[119px] h-5 w-7 -rotate-12 rounded-full bg-[hsl(var(--coral))]" />
                  <span className="absolute left-[67%] top-[94px] h-12 w-0.5 bg-[hsl(var(--coral))]" />
                  <span className="absolute left-[80%] top-[74px] h-5 w-7 -rotate-12 rounded-full bg-[hsl(var(--ink))]" />
                  <span className="absolute left-[85%] top-[49px] h-12 w-0.5 bg-[hsl(var(--ink))]" />
                </div>
              </div>
              <div className="absolute bottom-0 right-0 flex items-center gap-3 rounded-2xl bg-[hsl(var(--coral))] px-5 py-4 shadow-float">
                <span className="grid h-10 w-10 place-items-center rounded-full bg-white text-[hsl(var(--coral))]">
                  <Play className="ml-0.5 h-4 w-4 fill-current" />
                </span>
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-white/75">Tempo</p>
                  <p className="font-display text-xl font-bold text-white">72 BPM</p>
                </div>
              </div>
            </div>

            <div>
              <p className="text-xs font-bold uppercase tracking-[0.16em] text-[hsl(var(--sun))]">
                Built for the messy middle
              </p>
              <h2 className="font-display mt-4 text-balance text-5xl font-medium leading-[0.96] sm:text-6xl">
                Slow it down. Loop the hard bit. Try again.
              </h2>
              <div className="mt-9 grid gap-5 sm:grid-cols-2">
                {[
                  ['Tempo without pitch shift', 'Start at 30 BPM and climb only when it feels easy.'],
                  ['Measure-based loops', 'Repeat the phrase that needs attention, not the whole piece.'],
                  ['A clean metronome', 'Add a steady click without leaving the score.'],
                  ['Visible progress', 'Follow where playback is in the music at a glance.'],
                ].map(([title, text]) => (
                  <div key={title} className="border-l border-white/20 pl-4">
                    <h3 className="font-bold text-white">{title}</h3>
                    <p className="mt-2 text-sm leading-6 text-white/62">{text}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section id="privacy" className="mx-auto max-w-7xl px-5 py-24 sm:px-8 lg:py-32">
          <div className="grid gap-6 lg:grid-cols-3">
            <article className="rounded-[2rem] bg-[hsl(var(--mint))] p-8 text-white lg:col-span-2 sm:p-10">
              <LockKeyhole className="h-8 w-8" />
              <h2 className="font-display mt-12 max-w-xl text-4xl font-medium leading-tight sm:text-5xl">
                Your MusicXML stays on your device.
              </h2>
              <p className="mt-5 max-w-2xl leading-7 text-white/78">
                Direct score files are parsed, rendered, played, and saved in your
                browser. No account and no database. Photos and PDFs are sent only when
                recognition is enabled, processed in temporary storage, then deleted by
                the included worker.
              </p>
            </article>
            <article className="rounded-[2rem] border border-[hsl(var(--ink)/0.12)] bg-[hsl(var(--card))] p-8 sm:p-10">
              <ShieldCheck className="h-8 w-8 text-[hsl(var(--coral))]" />
              <h3 className="mt-12 text-xl font-bold">A useful boundary</h3>
              <p className="mt-4 text-sm leading-6 text-[hsl(var(--ink-soft))]">
                Optical recognition is an estimate. It can miss notes, voices, rhythms,
                repeats, and markings—especially in handwriting or shadowed photos.
                Always compare playback with the original.
              </p>
            </article>
          </div>
        </section>

        <section id="open-source" className="border-t border-[hsl(var(--ink)/0.08)] bg-white/35">
          <div className="mx-auto grid max-w-7xl gap-10 px-5 py-20 sm:px-8 lg:grid-cols-[1fr_auto] lg:items-end">
            <div>
              <div className="inline-flex items-center gap-2 text-sm font-bold text-[hsl(var(--coral-dark))]">
                <Heart className="h-4 w-4 fill-current" />
                Free/libre and open source
              </div>
              <h2 className="font-display mt-4 max-w-3xl text-balance text-4xl font-medium leading-tight sm:text-5xl">
                Keep it, study it, improve it, share it.
              </h2>
              <p className="mt-5 max-w-2xl leading-7 text-[hsl(var(--ink-soft))]">
                Practice Buddy is licensed AGPLv3. The browser app, playback stack, and
                optional Audiveris recognition worker use FLOSS components with source
                available for public collaboration.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <span className="inline-flex h-11 items-center gap-2 rounded-full border border-[hsl(var(--ink)/0.14)] bg-[hsl(var(--card))] px-4 text-sm font-bold">
                <Github className="h-4 w-4" />
                AGPLv3
              </span>
              <span className="inline-flex h-11 items-center gap-2 rounded-full border border-[hsl(var(--ink)/0.14)] bg-[hsl(var(--card))] px-4 text-sm font-bold">
                <Laptop className="h-4 w-4" />
                No proprietary API
              </span>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-[hsl(var(--ink)/0.1)]">
        <div className="mx-auto flex max-w-7xl flex-col gap-5 px-5 py-8 text-sm text-[hsl(var(--ink-soft))] sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <BrandMark />
          <div className="sm:text-right">
            <p>Only scan music you have the right to use. Made for patient practice.</p>
            {/* AGPLv3 section 13: users interacting over a network are offered the source. */}
            <p className="mt-1">
              Practice Buddy is{' '}
              <a
                className="font-semibold underline decoration-1 underline-offset-2 hover:text-[hsl(var(--ink))]"
                href={SOURCE_URL}
                target="_blank"
                rel="noreferrer noopener"
              >
                AGPLv3 free software
              </a>
              . Get the source of this version, including the recognition worker.
            </p>
          </div>
        </div>
      </footer>

      {setupOpen && (
        <RecognitionSetup
          availability={omr}
          onConnected={(url) => {
            setOmr({ state: 'ready', endpoint: { url, origin: 'user' } });
            setScanError(null);
            setSetupOpen(false);
            toast.success('Recognition connected. Photos and PDFs are ready.');
          }}
          onDisconnected={() => setOmr({ state: 'unconfigured' })}
          onClose={() => setSetupOpen(false)}
        />
      )}

      {processing && (
        <div
          className="fixed inset-0 z-[100] grid place-items-center bg-[hsl(var(--ink)/0.58)] p-5 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label={processing.title}
        >
          <div className="w-full max-w-md rounded-[2rem] bg-[hsl(var(--card))] p-6 shadow-float sm:p-8">
            <div className="flex items-start justify-between gap-4">
              <div className="grid h-12 w-12 place-items-center rounded-2xl bg-[hsl(var(--coral)/0.12)] text-[hsl(var(--coral-dark))]">
                <Loader2 className="h-5 w-5 animate-spin" />
              </div>
              {canCancel && (
                <button
                  type="button"
                  onClick={() => abortRef.current?.abort()}
                  className="grid h-10 w-10 place-items-center rounded-full text-[hsl(var(--ink-soft))] hover:bg-[hsl(var(--muted))]"
                  aria-label="Cancel recognition"
                >
                  <X className="h-5 w-5" />
                </button>
              )}
            </div>
            <div aria-live="polite">
              <h2 className="font-display mt-6 text-3xl font-semibold">{processing.title}</h2>
              <p className="mt-3 text-sm leading-6 text-[hsl(var(--ink-soft))]">
                {processing.detail}
              </p>
            </div>
            <div className="mt-8 grid grid-cols-3 gap-2" aria-label={`Step ${processing.stage} of 3`}>
              {['Prepare', 'Recognize', 'Build'].map((label, index) => {
                const step = index + 1;
                return (
                  <div key={label}>
                    <div
                      className={`h-1.5 rounded-full ${
                        step <= processing.stage
                          ? 'bg-[hsl(var(--coral))]'
                          : 'bg-[hsl(var(--muted))]'
                      }`}
                    />
                    <p
                      className={`mt-2 text-[10px] font-bold uppercase tracking-wider ${
                        step === processing.stage
                          ? 'text-[hsl(var(--ink))]'
                          : 'text-[hsl(var(--ink-soft))]'
                      }`}
                    >
                      {label}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
