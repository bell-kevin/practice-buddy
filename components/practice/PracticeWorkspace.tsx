'use client';

import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronDown,
  Download,
  FileMusic,
  Gauge,
  Loader2,
  Minus,
  Music2,
  Pause,
  Play,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Upload,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import {
  leaveLockScreen,
  playInTheDark,
  showOnLockScreen,
  showPosition,
} from '@/lib/music/dark-screen';
import { AudioEngine } from '@/lib/music/engine';
import { musicXMLParser } from '@/lib/music/parser';
import { allowSound, soundIsAllowed } from '@/lib/music/sound';
import type { MusicData } from '@/lib/music/types';
import type { StoredScore } from '@/lib/scores/types';
import { BrandMark } from './BrandMark';
import { ColorPicker } from './ColorPicker';
import ScoreTitle from './ScoreTitle';
import SheetMusicDisplay from './SheetMusicDisplay';

interface PracticeWorkspaceProps {
  score: StoredScore;
  /** Play as soon as the notes are on the screen, where the browser allows it. */
  startPlaying: boolean;
  onRename: (title: string) => void;
  onClose: () => void;
  onChooseAnother: () => void;
}

function formatClock(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const minutes = Math.floor(seconds / 60);
  const remainder = Math.floor(seconds % 60);
  return `${minutes}:${remainder.toString().padStart(2, '0')}`;
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

export default function PracticeWorkspace({
  score,
  startPlaying,
  onRename,
  onClose,
  onChooseAnother,
}: PracticeWorkspaceProps) {
  const engineRef = useRef<AudioEngine | null>(null);
  const [musicData, setMusicData] = useState<MusicData | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentBeat, setCurrentBeat] = useState(0);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [tempo, setTempo] = useState(120);
  const [metronome, setMetronome] = useState(false);
  const [loopEnabled, setLoopEnabled] = useState(false);
  const [loopMeasures, setLoopMeasures] = useState<[number, number]>([1, 1]);
  const [zoom, setZoom] = useState(() =>
    typeof window !== 'undefined' && window.innerWidth < 640 ? 0.64 : 0.82
  );
  const [scoreReady, setScoreReady] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  /** The notation is drawn, or could not be. Drawing holds everything else up, sound included. */
  const [drawn, setDrawn] = useState(false);

  useEffect(() => {
    let active = true;
    setParseError(null);

    try {
      const parsed = musicXMLParser.parse(score.xml);
      if (!parsed.notes.length) {
        throw new Error('No playable pitched notes were found in this MusicXML score.');
      }
      if (!active) return;

      setMusicData(parsed);
      setTempo(parsed.tempo);
      setLoopMeasures([1, Math.min(Math.max(parsed.measures, 1), 4)]);

      const engine = new AudioEngine({
        onEnded: () => {
          setIsPlaying(false);
          setCurrentBeat(0);
          setElapsedSeconds(0);
        },
      });
      engine.initialize();
      engine.loadMusic(parsed);
      engineRef.current = engine;
    } catch (error) {
      setParseError(
        error instanceof Error ? error.message : 'This score could not be prepared for playback.'
      );
    }

    return () => {
      active = false;
      engineRef.current?.dispose();
      engineRef.current = null;
    };
  }, [score.xml]);

  // Without a tap first, the browser may refuse. Then Play is there to tap.
  useEffect(() => {
    if (!startPlaying || !drawn || !musicData) return;
    let active = true;

    const start = async () => {
      if (document.hidden) return; // Not in someone's pocket.
      document.removeEventListener('visibilitychange', start);
      if (!(await soundIsAllowed()) || !active) return;
      await engineRef.current?.play();
      if (active) setIsPlaying(true);
    };
    document.addEventListener('visibilitychange', start);
    void start();

    return () => {
      active = false;
      document.removeEventListener('visibilitychange', start);
    };
  }, [startPlaying, drawn, musicData]);

  // A piece of several pages outlasts the time a phone waits before its screen
  // goes dark.
  useEffect(() => (isPlaying ? playInTheDark() : undefined), [isPlaying]);
  useEffect(() => leaveLockScreen, []);

  useEffect(() => {
    if (!isPlaying) return;

    const update = window.setInterval(() => {
      const engine = engineRef.current;
      if (!engine) return;
      setCurrentBeat(engine.getCurrentBeat());
      setElapsedSeconds(engine.getCurrentTime());
    }, 80);

    return () => window.clearInterval(update);
  }, [isPlaying]);

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || !musicData) return;

    if (loopEnabled) {
      engine.setLoopByMeasures(loopMeasures[0] - 1, loopMeasures[1]);
    } else {
      engine.clearLoop();
    }
  }, [loopEnabled, loopMeasures, musicData]);

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.isContentEditable
      ) {
        return;
      }

      if (event.code === 'Space') {
        event.preventDefault();
        void togglePlayback();
      }

      if (event.code === 'Home') {
        event.preventDefault();
        void restart();
      }
    };

    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  });

  const play = useCallback(async () => {
    const engine = engineRef.current;
    if (!engine || !musicData || parseError) return;

    allowSound();
    try {
      await engine.play();
      setIsPlaying(true);
    } catch {
      toast.error('Audio could not start. Check this browser’s sound permissions.');
    }
  }, [musicData, parseError]);

  const pause = useCallback(() => {
    const engine = engineRef.current;
    if (!engine?.getPlaybackState().isPlaying) return;
    engine.pause();
    setIsPlaying(false);
  }, []);

  const togglePlayback = () => (isPlaying ? pause() : play());

  const restart = useCallback(async () => {
    const engine = engineRef.current;
    if (!engine) return;

    try {
      engine.stop();
      setCurrentBeat(0);
      setElapsedSeconds(0);
      setIsPlaying(false);
    } catch {
      toast.error('Playback could not restart.');
    }
  }, []);

  const handleTempo = useCallback((nextTempo: number) => {
    const value = clamp(Math.round(nextTempo), 30, 220);
    setTempo(value);
    engineRef.current?.setTempo(value);
  }, []);

  const seek = useCallback((beat: number) => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.seekToBeat(beat);
    setCurrentBeat(beat);
    setElapsedSeconds(engine.getCurrentTime());
  }, []);

  useEffect(
    () =>
      showOnLockScreen({
        title: score.title,
        composer: score.composer || '',
        play: () => void play(),
        pause,
        seekToSeconds: (seconds) => {
          engineRef.current?.seekToSeconds(seconds);
          seek(engineRef.current?.getCurrentBeat() ?? 0);
        },
      }),
    [score.title, score.composer, play, pause, seek]
  );

  const currentMeasureIndex = useMemo(() => {
    if (!musicData?.measureMap.length) return 0;
    let index = 0;
    for (let i = 0; i < musicData.measureMap.length; i += 1) {
      if (currentBeat >= musicData.measureMap[i].startBeat) index = i;
      else break;
    }
    return index;
  }, [currentBeat, musicData]);

  const adjustedDuration = useMemo(() => {
    if (!musicData) return 0;
    return musicData.durationSeconds * (musicData.tempo / tempo);
  }, [musicData, tempo]);

  useEffect(
    () => showPosition(elapsedSeconds, adjustedDuration, isPlaying),
    [elapsedSeconds, adjustedDuration, isPlaying]
  );

  const downloadMusicXml = useCallback(() => {
    const blob = new Blob([score.xml], { type: 'application/vnd.recordare.musicxml+xml' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${score.title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').trim() || 'score'}.musicxml`;
    anchor.click();
    URL.revokeObjectURL(url);
  }, [score]);

  const scoreReadyCallback = useCallback(() => {
    setScoreReady(true);
    setDrawn(true);
  }, []);
  const scoreErrorCallback = useCallback(() => {
    toast.error('The score audio may still work, but its notation did not render.');
    setDrawn(true);
  }, []);

  return (
    <div className="min-h-screen bg-[hsl(var(--paper-deep))] pb-24 lg:pb-0">
      <header className="sticky top-0 z-40 border-b border-[hsl(var(--ink)/0.11)] bg-[hsl(var(--paper)/0.92)] backdrop-blur-xl">
        <div className="mx-auto flex min-h-[72px] max-w-[1600px] items-center gap-3 px-3 sm:px-5">
          <button
            type="button"
            onClick={onClose}
            className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-[hsl(var(--ink-soft))] transition hover:bg-[hsl(var(--raised))] hover:text-[hsl(var(--ink))]"
            aria-label="Back to Practice Buddy home"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div className="hidden shrink-0 border-r border-[hsl(var(--ink)/0.12)] pr-5 md:block">
            <BrandMark />
          </div>
          <div className="min-w-0 flex-1 md:pl-2">
            <div className="flex min-w-0 items-center gap-2">
              <ScoreTitle title={score.title} onRename={onRename} />
              {score.recognitionWarning && (
                <span className="hidden shrink-0 rounded-full bg-[hsl(var(--sun)/0.35)] px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider sm:inline">
                  Recognized scan
                </span>
              )}
            </div>
            <p className="truncate text-xs text-[hsl(var(--ink-soft))]">
              {score.composer || 'Composer not listed'}
            </p>
          </div>
          <button
            type="button"
            onClick={downloadMusicXml}
            className="hidden h-10 items-center gap-2 rounded-xl px-3 text-sm font-semibold text-[hsl(var(--ink-soft))] transition hover:bg-[hsl(var(--raised))] hover:text-[hsl(var(--ink))] sm:inline-flex"
          >
            <Download className="h-4 w-4" />
            Export XML
          </button>
          <button
            type="button"
            onClick={onChooseAnother}
            className="inline-flex h-10 shrink-0 items-center gap-2 rounded-xl bg-[hsl(var(--ink))] px-3.5 text-sm font-bold text-[hsl(var(--paper))] transition hover:-translate-y-0.5 hover:bg-[hsl(var(--ink)/0.9)] sm:px-4"
          >
            <Upload className="h-4 w-4" />
            <span className="hidden sm:inline">Another score</span>
            <span className="sm:hidden">Open</span>
          </button>
        </div>
      </header>

      <main className="mx-auto grid max-w-[1600px] gap-4 p-3 sm:p-5 lg:grid-cols-[minmax(0,1fr)_348px] lg:items-start">
        <section className="overflow-hidden rounded-[1.35rem] border border-[hsl(var(--ink)/0.12)] bg-[hsl(var(--sheet))] shadow-paper">
          <div className="flex min-h-[54px] items-center justify-between border-b border-[hsl(var(--ink)/0.1)] bg-[hsl(var(--card))] px-3 sm:px-4">
            <div className="flex items-center gap-2 text-xs font-semibold text-[hsl(var(--ink-soft))]">
              <FileMusic className="h-4 w-4 text-[hsl(var(--coral))]" />
              <span>
                {musicData
                  ? `${musicData.measures} measures · ${musicData.notes.length} notes`
                  : 'Preparing score'}
              </span>
              {scoreReady && (
                <span className="inline-flex items-center gap-1 text-[hsl(var(--mint))]">
                  <Check className="h-3.5 w-3.5" />
                  Ready
                </span>
              )}
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setZoom((value) => clamp(value - 0.08, 0.5, 1.35))}
                className="grid h-9 w-9 place-items-center rounded-lg text-[hsl(var(--ink-soft))] hover:bg-[hsl(var(--muted))]"
                aria-label="Zoom out"
              >
                <ZoomOut className="h-4 w-4" />
              </button>
              <span className="w-10 text-center text-xs font-bold tabular-nums text-[hsl(var(--ink-soft))]">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoom((value) => clamp(value + 0.08, 0.5, 1.35))}
                className="grid h-9 w-9 place-items-center rounded-lg text-[hsl(var(--ink-soft))] hover:bg-[hsl(var(--muted))]"
                aria-label="Zoom in"
              >
                <ZoomIn className="h-4 w-4" />
              </button>
            </div>
          </div>

          {score.recognitionWarning && (
            <div className="flex gap-3 border-b border-[hsl(var(--sun)/0.45)] bg-[hsl(var(--sun)/0.18)] px-4 py-3 text-xs leading-5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[hsl(var(--warn))]" />
              <p>
                <strong>Check the scan.</strong> Recognition can miss notes, rhythms,
                voices, repeats, and markings. Compare this playback with your original.
              </p>
            </div>
          )}

          <div className="max-h-none overflow-auto lg:max-h-[calc(100vh-151px)]">
            <SheetMusicDisplay
              musicXml={score.xml}
              currentMeasure={currentMeasureIndex}
              zoom={zoom}
              onReady={scoreReadyCallback}
              onError={scoreErrorCallback}
            />
          </div>
        </section>

        <aside className="space-y-4 lg:sticky lg:top-[92px]">
          <section className="overflow-hidden rounded-[1.35rem] border border-[hsl(var(--ink)/0.12)] bg-[hsl(var(--card))] shadow-sm">
            <div className="border-b border-[hsl(var(--ink)/0.1)] p-5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="grid h-8 w-8 place-items-center rounded-xl bg-[hsl(var(--coral)/0.12)] text-[hsl(var(--coral-dark))]">
                    <Music2 className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="text-xs font-bold uppercase tracking-[0.12em] text-[hsl(var(--ink-soft))]">
                      Now practicing
                    </p>
                    <p className="mt-0.5 text-sm font-bold">
                      Measure {musicData ? currentMeasureIndex + 1 : '—'}
                    </p>
                  </div>
                </div>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider ${
                    isPlaying
                      ? 'bg-[hsl(var(--mint)/0.12)] text-[hsl(var(--mint))]'
                      : 'bg-[hsl(var(--muted))] text-[hsl(var(--ink-soft))]'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      isPlaying ? 'animate-pulse bg-[hsl(var(--mint))]' : 'bg-current'
                    }`}
                  />
                  {isPlaying ? 'Playing' : 'Ready'}
                </span>
              </div>
            </div>

            <div className="p-5">
              {parseError ? (
                <div role="alert" className="rounded-xl bg-[hsl(var(--alert))] p-4 text-sm leading-6 text-[hsl(var(--alert-ink))]">
                  <p className="font-bold">Playback could not be prepared</p>
                  <p className="mt-1">{parseError}</p>
                </div>
              ) : !musicData ? (
                <div className="flex items-center justify-center gap-2 py-8 text-sm text-[hsl(var(--ink-soft))]">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Reading notes…
                </div>
              ) : (
                <>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={restart}
                      className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl border border-[hsl(var(--ink)/0.12)] text-[hsl(var(--ink-soft))] transition hover:bg-[hsl(var(--muted))] hover:text-[hsl(var(--ink))]"
                      aria-label="Restart from the beginning"
                    >
                      <RotateCcw className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={togglePlayback}
                      className="inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-2xl bg-[hsl(var(--coral-fill))] font-bold text-white shadow-sm transition hover:-translate-y-0.5 hover:bg-[hsl(var(--coral-fill-deep))]"
                    >
                      {isPlaying ? (
                        <>
                          <Pause className="h-5 w-5 fill-current" />
                          Pause
                        </>
                      ) : (
                        <>
                          <Play className="h-5 w-5 fill-current" />
                          Play
                        </>
                      )}
                    </button>
                  </div>

                  <div className="mt-6">
                    <Slider
                      value={[clamp(currentBeat, 0, musicData.totalBeats)]}
                      min={0}
                      max={Math.max(musicData.totalBeats, 1)}
                      step={0.05}
                      onValueChange={(value) => seek(value[0])}
                      aria-label="Playback position"
                    />
                    <div className="mt-2 flex justify-between text-[11px] font-semibold tabular-nums text-[hsl(var(--ink-soft))]">
                      <span>{formatClock(elapsedSeconds)}</span>
                      <span>{formatClock(adjustedDuration)}</span>
                    </div>
                  </div>

                  <div className="mt-6 rounded-2xl bg-[hsl(var(--paper))] p-4">
                    <div className="flex items-center justify-between">
                      <label htmlFor="tempo-slider" className="flex items-center gap-2 text-sm font-bold">
                        <Gauge className="h-4 w-4 text-[hsl(var(--coral))]" />
                        Tempo
                      </label>
                      <span className="rounded-lg bg-[hsl(var(--card))] px-2 py-1 text-xs font-extrabold tabular-nums">
                        {tempo} BPM
                      </span>
                    </div>
                    <div className="mt-4 flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => handleTempo(tempo - 5)}
                        className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-[hsl(var(--ink)/0.12)] bg-[hsl(var(--card))]"
                        aria-label="Decrease tempo by 5 BPM"
                      >
                        <Minus className="h-4 w-4" />
                      </button>
                      <Slider
                        id="tempo-slider"
                        value={[tempo]}
                        min={30}
                        max={220}
                        step={1}
                        onValueChange={(value) => handleTempo(value[0])}
                        aria-label="Tempo in beats per minute"
                      />
                      <button
                        type="button"
                        onClick={() => handleTempo(tempo + 5)}
                        className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-[hsl(var(--ink)/0.12)] bg-[hsl(var(--card))]"
                        aria-label="Increase tempo by 5 BPM"
                      >
                        <Plus className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </section>

          {musicData && !parseError && (
            <section className="rounded-[1.35rem] border border-[hsl(var(--ink)/0.12)] bg-[hsl(var(--card))] p-5 shadow-sm">
              <div className="mb-5 flex items-center gap-2">
                <SlidersHorizontal className="h-4 w-4 text-[hsl(var(--coral))]" />
                <h2 className="text-sm font-bold">Practice tools</h2>
              </div>

              <div className="flex min-h-12 items-center justify-between gap-4 border-b border-[hsl(var(--ink)/0.09)] pb-4">
                <div>
                  <label htmlFor="metronome" className="text-sm font-bold">
                    Metronome
                  </label>
                  <p className="mt-1 text-xs text-[hsl(var(--ink-soft))]">A click on every beat</p>
                </div>
                <Switch
                  id="metronome"
                  checked={metronome}
                  onCheckedChange={(checked) => {
                    setMetronome(checked);
                    engineRef.current?.setMetronome(checked);
                  }}
                />
              </div>

              <div className="pt-4">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <label htmlFor="loop-toggle" className="text-sm font-bold">
                      Loop measures
                    </label>
                    <p className="mt-1 text-xs text-[hsl(var(--ink-soft))]">
                      Repeat a difficult phrase
                    </p>
                  </div>
                  <Switch
                    id="loop-toggle"
                    checked={loopEnabled}
                    onCheckedChange={setLoopEnabled}
                  />
                </div>
                <div
                  className={`grid transition-[grid-template-rows,opacity] duration-200 ${
                    loopEnabled ? 'mt-5 grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
                  }`}
                >
                  <div className="overflow-hidden px-1">
                    <Slider
                      value={loopMeasures}
                      min={1}
                      max={Math.max(musicData.measures, 1)}
                      step={1}
                      minStepsBetweenThumbs={0}
                      onValueChange={(value) =>
                        setLoopMeasures([
                          Math.min(value[0], value[1]),
                          Math.max(value[0], value[1]),
                        ])
                      }
                      thumbLabels={['Loop start measure', 'Loop end measure']}
                      aria-label="Loop measure range"
                    />
                    <div className="mt-3 flex items-center justify-between text-xs font-bold">
                      <span>From {loopMeasures[0]}</span>
                      <span className="text-[hsl(var(--coral-dark))]">
                        {loopMeasures[1] - loopMeasures[0] + 1} measure
                        {loopMeasures[1] === loopMeasures[0] ? '' : 's'}
                      </span>
                      <span>To {loopMeasures[1]}</span>
                    </div>
                  </div>
                </div>
              </div>
            </section>
          )}

          {musicData && (
            <section className="overflow-hidden rounded-[1.35rem] border border-[hsl(var(--ink)/0.12)] bg-[hsl(var(--card))] shadow-sm">
              <button
                type="button"
                onClick={() => setDetailsOpen((value) => !value)}
                className="flex w-full items-center justify-between p-5 text-left"
                aria-expanded={detailsOpen}
              >
                <span className="text-sm font-bold">Score details</span>
                <ChevronDown
                  className={`h-4 w-4 text-[hsl(var(--ink-soft))] transition-transform ${
                    detailsOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>
              {detailsOpen && (
                <dl className="grid grid-cols-2 gap-x-5 gap-y-4 border-t border-[hsl(var(--ink)/0.09)] px-5 py-4 text-xs">
                  <div>
                    <dt className="text-[hsl(var(--ink-soft))]">Measures</dt>
                    <dd className="mt-1 font-bold">{musicData.measures}</dd>
                  </div>
                  <div>
                    <dt className="text-[hsl(var(--ink-soft))]">Playable notes</dt>
                    <dd className="mt-1 font-bold">{musicData.notes.length}</dd>
                  </div>
                  <div>
                    <dt className="text-[hsl(var(--ink-soft))]">Parts</dt>
                    <dd className="mt-1 font-bold">{musicData.parts.length}</dd>
                  </div>
                  <div>
                    <dt className="text-[hsl(var(--ink-soft))]">Source tempo</dt>
                    <dd className="mt-1 font-bold">{musicData.tempo} BPM</dd>
                  </div>
                </dl>
              )}
            </section>
          )}

          <section className="rounded-[1.35rem] border border-[hsl(var(--ink)/0.12)] bg-[hsl(var(--card))] p-5 shadow-sm">
            <h2 className="mb-4 text-sm font-bold">Colors</h2>
            <ColorPicker />
          </section>

          <p className="px-2 text-center text-[11px] leading-5 text-[hsl(var(--ink-soft))]">
            Keyboard: <kbd className="rounded border bg-[hsl(var(--raised))] px-1.5 py-0.5 font-sans">Space</kbd>{' '}
            play/pause · <kbd className="rounded border bg-[hsl(var(--raised))] px-1.5 py-0.5 font-sans">Home</kbd>{' '}
            restart
          </p>
        </aside>
      </main>

      {musicData && !parseError && (
        <div className="fixed inset-x-0 bottom-0 z-50 border-t border-[hsl(var(--ink)/0.12)] bg-[hsl(var(--card)/0.96)] p-3 shadow-[0_-12px_40px_hsl(var(--scrim)/0.12)] backdrop-blur-xl lg:hidden">
          <div className="mx-auto flex max-w-xl items-center gap-3">
            <button
              type="button"
              onClick={restart}
              className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl border border-[hsl(var(--ink)/0.12)]"
              aria-label="Restart from the beginning"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={togglePlayback}
              className="inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-2xl bg-[hsl(var(--coral-fill))] font-bold text-white"
            >
              {isPlaying ? (
                <>
                  <Pause className="h-5 w-5 fill-current" />
                  Pause
                </>
              ) : (
                <>
                  <Play className="h-5 w-5 fill-current" />
                  Play
                </>
              )}
            </button>
            <div className="w-[72px] text-right">
              <p className="text-xs font-extrabold tabular-nums">{tempo} BPM</p>
              <p className="mt-1 text-[10px] text-[hsl(var(--ink-soft))]">
                M. {currentMeasureIndex + 1}
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
