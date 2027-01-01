import * as Tone from 'tone';
import { Piano } from './piano';
import { MusicData, Note, PlaybackState, TempoChange } from './types';

const EPSILON = 1e-7;
const MIN_BPM = 1;
const MAX_BPM = 1000;
/** Play waits this long for the piano. After that the synth starts, and the piano takes over. */
const PIANO_WAIT_MS = 2500;
/** A note that is late by more than this, in seconds, is left out. */
const MISSED = 0.5;

interface NotePlaybackEvent {
  time: string;
  midi: number;
  duration: string;
  velocity: number;
}

interface TempoPlaybackEvent {
  time: string;
  bpm: number;
}

interface MetronomePlaybackEvent {
  time: string;
  accent: boolean;
  duration: string;
}

interface LoopRange {
  startBeat: number;
  endBeat: number;
}

export interface AudioEngineOptions {
  onEnded?: () => void;
  /** Tone.js decibels. */
  metronomeVolume?: number;
}

/**
 * Browser-side Tone.js playback for MusicXML data.
 *
 * Notes are played on a recorded piano, or on a synth while its recordings are
 * not there. `initialize()` fetches them and stays silent. AudioContext
 * activation happens only when `play()` is called, so callers should invoke
 * `play()` directly from a click, key, or touch event.
 * Score positions accepted by `seek()` and `setLoop()` are quarter-note beats.
 */
export class AudioEngine {
  private piano: Piano | null = null;
  private pianoLoading: Promise<void> | null = null;
  private synth: Tone.PolySynth | null = null;
  private notePart: Tone.Part<NotePlaybackEvent> | null = null;
  private tempoPart: Tone.Part<TempoPlaybackEvent> | null = null;
  private metronome: Tone.MembraneSynth | null = null;
  private metronomePart: Tone.Part<MetronomePlaybackEvent> | null = null;
  private endEventId: number | null = null;
  private loopTempoEventId: number | null = null;
  private musicData: MusicData | null = null;
  private tempoScale = 1;
  private requestedTempo = 120;
  private metronomeEnabled = false;
  private readonly metronomeVolume: number;
  private onEnded: (() => void) | null;
  private loopRange: LoopRange | null = null;
  private cachedBeat = 0;
  private audioReady = false;
  private playing = false;
  private hasEnded = false;
  private disposed = false;
  private playPromise: Promise<void> | null = null;

  constructor(options: AudioEngineOptions = {}) {
    this.onEnded = options.onEnded || null;
    this.metronomeVolume = options.metronomeVolume ?? -10;
  }

  /** Resolves once the piano is ready, or cannot be had. */
  initialize(): Promise<void> {
    this.assertUsable();
    this.pianoLoading ??= Piano.load().then(
      (piano) => {
        if (this.disposed) piano.dispose();
        else this.piano = piano;
      },
      () => {
        this.pianoLoading = null; // The synth plays instead. The next play tries again.
      }
    );
    return this.pianoLoading;
  }

  loadMusic(musicData: MusicData): void {
    this.assertUsable();
    validateMusicData(musicData);

    if (this.audioReady) {
      const transport = Tone.getTransport();
      transport.stop();
      transport.ticks = 0;
      this.releaseAll();
      this.disposeSchedule();
    }

    this.musicData = musicData;
    this.cachedBeat = 0;
    this.hasEnded = false;
    this.playing = false;
    this.tempoScale = 1;
    this.requestedTempo = musicData.tempo;
    this.loopRange = null;

    if (this.audioReady) {
      this.buildSchedule();
      this.applyTransportTempo(0);
      this.applyLoopRange();
    }
  }

  /**
   * Starts or resumes playback. Call this directly inside a user gesture.
   */
  play(): Promise<void> {
    this.assertUsable();
    if (!this.musicData) {
      return Promise.reject(new Error('Load music before starting playback.'));
    }
    if (this.playing) return Promise.resolve();
    if (this.playPromise) return this.playPromise;

    // Deliberately invoked before the first await to preserve user activation.
    const audioStart = Tone.start();
    const pending = this.finishPlay(audioStart);
    this.playPromise = pending;
    void pending.finally(() => {
      if (this.playPromise === pending) this.playPromise = null;
    });
    return pending;
  }

  private async finishPlay(audioStart: Promise<void>): Promise<void> {
    await audioStart;
    if (!this.piano) {
      await Promise.race([
        this.initialize(),
        new Promise((resolve) => setTimeout(resolve, PIANO_WAIT_MS)),
      ]);
    }
    if (this.disposed || !this.musicData) return;

    if (!this.audioReady) {
      this.createAudioNodes();
      this.audioReady = true;
      this.buildSchedule();
    }

    const endBeat = this.musicData.totalBeats;
    if (
      this.hasEnded ||
      (!this.loopRange && this.cachedBeat >= endBeat - EPSILON)
    ) {
      this.cachedBeat = this.loopRange?.startBeat || 0;
    }

    const transport = Tone.getTransport();
    transport.ticks = this.beatToTicks(this.cachedBeat);
    this.applyTransportTempo(this.cachedBeat);
    this.applyLoopRange();
    this.hasEnded = false;
    this.playing = true;
    transport.start();
  }

  pause(): void {
    this.assertUsable();
    if (!this.audioReady) return;

    this.cachedBeat = this.getCurrentBeat();
    Tone.getTransport().pause();
    this.releaseAll();
    this.playing = false;
  }

  stop(): void {
    this.assertUsable();
    this.stopInternal();
  }

  private stopInternal(): void {
    this.cachedBeat = 0;
    this.hasEnded = false;
    this.playing = false;
    if (!this.audioReady) return;

    const transport = Tone.getTransport();
    transport.stop();
    transport.ticks = 0;
    this.releaseAll();
    this.applyTransportTempo(0);
  }

  restart(fromBeat = 0): Promise<void> {
    this.assertUsable();
    this.seekToBeat(fromBeat);
    return this.play();
  }

  /**
   * Seeks to a quarter-note beat. This is an alias for `seekToBeat`.
   */
  seek(beat: number): void {
    this.seekToBeat(beat);
  }

  seekToBeat(beat: number): void {
    this.assertUsable();
    const musicData = this.requireMusic();
    assertFiniteNumber(beat, 'Beat');

    const clampedBeat = clamp(beat, 0, musicData.totalBeats);
    this.cachedBeat = clampedBeat;
    this.hasEnded =
      !this.loopRange && clampedBeat >= musicData.totalBeats - EPSILON;

    if (this.audioReady) {
      const transport = Tone.getTransport();
      transport.ticks = this.beatToTicks(clampedBeat);
      this.releaseAll();
      this.applyTransportTempo(clampedBeat);
    }
  }

  seekToSeconds(seconds: number): void {
    this.assertUsable();
    assertFiniteNumber(seconds, 'Time');
    const data = this.requireMusic();
    this.seekToBeat(
      secondsToBeat(
        Math.max(0, seconds),
        data.totalBeats,
        data.tempoChanges,
        this.tempoScale
      )
    );
  }

  getCurrentBeat(): number {
    if (!this.audioReady) return this.cachedBeat;
    const transport = Tone.getTransport();
    return clamp(
      transport.ticks / transport.PPQ,
      0,
      this.musicData?.totalBeats ?? Number.MAX_SAFE_INTEGER
    );
  }

  /** Returns elapsed score time in seconds at the selected practice tempo. */
  getCurrentTime(): number {
    const data = this.musicData;
    if (!data) return 0;
    return beatToSeconds(
      this.getCurrentBeat(),
      data.tempoChanges,
      this.tempoScale
    );
  }

  getPlaybackState(): PlaybackState {
    const data = this.musicData;
    const currentBeat = this.getCurrentBeat();
    const measure = measureAtBeat(data, currentBeat);
    return {
      isPlaying: this.playing,
      hasEnded: this.hasEnded,
      currentTime: this.getCurrentTime(),
      currentBeat,
      currentMeasure: measure ? measure.index + 1 : 0,
      currentMeasureNumber: measure?.number || '',
      totalBeats: data?.totalBeats || 0,
    };
  }

  /**
   * Sets the displayed/base tempo while preserving relative MusicXML tempo
   * changes. For example, choosing half the initial BPM halves every mapped
   * tempo rather than flattening the score's tempo map.
   */
  setTempo(bpm: number): void {
    this.assertUsable();
    assertTempo(bpm);

    const baseTempo = this.musicData?.tempo || 120;
    this.requestedTempo = bpm;
    this.tempoScale = bpm / baseTempo;
    if (this.audioReady) this.applyTransportTempo(this.getCurrentBeat());
  }

  getTempo(): number {
    return this.requestedTempo;
  }

  setMetronome(enabled: boolean): void {
    this.assertUsable();
    this.metronomeEnabled = enabled;
  }

  /**
   * Enables looping over a half-open quarter-beat range [startBeat, endBeat).
   */
  setLoop(startBeat: number, endBeat: number): void {
    this.assertUsable();
    const data = this.requireMusic();
    assertFiniteNumber(startBeat, 'Loop start');
    assertFiniteNumber(endBeat, 'Loop end');
    if (
      startBeat < 0 ||
      endBeat <= startBeat ||
      endBeat > data.totalBeats + EPSILON
    ) {
      throw new RangeError(
        `Loop must satisfy 0 <= start < end <= ${data.totalBeats}.`
      );
    }

    this.loopRange = {
      startBeat,
      endBeat: Math.min(endBeat, data.totalBeats),
    };
    this.hasEnded = false;
    if (this.getCurrentBeat() >= endBeat - EPSILON) {
      this.seekToBeat(startBeat);
    }
    if (this.audioReady) this.applyLoopRange();
  }

  /**
   * Convenience wrapper using zero-based measure indices and an exclusive end.
   */
  setLoopByMeasures(
    startMeasureIndex: number,
    endMeasureIndexExclusive: number
  ): void {
    const data = this.requireMusic();
    if (
      !Number.isInteger(startMeasureIndex) ||
      !Number.isInteger(endMeasureIndexExclusive) ||
      startMeasureIndex < 0 ||
      endMeasureIndexExclusive <= startMeasureIndex ||
      endMeasureIndexExclusive > data.measureMap.length
    ) {
      throw new RangeError(
        `Measure loop must satisfy 0 <= start < end <= ${data.measureMap.length}.`
      );
    }

    const startBeat = data.measureMap[startMeasureIndex].startBeat;
    const endBeat =
      endMeasureIndexExclusive === data.measureMap.length
        ? data.totalBeats
        : data.measureMap[endMeasureIndexExclusive].startBeat;
    this.setLoop(startBeat, endBeat);
  }

  clearLoop(): void {
    this.assertUsable();
    this.loopRange = null;
    if (!this.audioReady) return;

    const transport = Tone.getTransport();
    transport.loop = false;
    this.clearLoopTempoEvent();
    this.applyTransportTempo(this.getCurrentBeat());
  }

  setOnEnded(callback: (() => void) | null): void {
    this.assertUsable();
    this.onEnded = callback;
  }

  dispose(): void {
    if (this.disposed) return;

    if (this.audioReady) {
      const transport = Tone.getTransport();
      this.cachedBeat = 0;
      transport.stop();
      transport.loop = false;
      this.releaseAll();
      this.disposeSchedule();
      this.synth?.dispose();
      this.metronome?.dispose();
    }
    this.piano?.dispose();

    this.piano = null;
    this.synth = null;
    this.metronome = null;
    this.musicData = null;
    this.onEnded = null;
    this.loopRange = null;
    this.playing = false;
    this.audioReady = false;
    this.disposed = true;
  }

  private createAudioNodes(): void {
    this.synth = new Tone.PolySynth(Tone.Synth, {
      envelope: {
        attack: 0.01,
        decay: 0.1,
        sustain: 0.35,
        release: 0.25,
      },
    }).toDestination();

    this.metronome = new Tone.MembraneSynth({
      pitchDecay: 0.025,
      octaves: 4,
      oscillator: { type: 'sine' },
      envelope: {
        attack: 0.001,
        decay: 0.08,
        sustain: 0,
        release: 0.03,
      },
    }).toDestination();
    this.metronome.volume.value = this.metronomeVolume;
  }

  private buildSchedule(): void {
    const data = this.requireMusic();
    const transport = Tone.getTransport();
    this.disposeSchedule();

    const playbackNotes = mergeTiedNotes(data.notes);
    const noteEvents: NotePlaybackEvent[] = playbackNotes.map((note) => {
      const startTick = this.beatToTicks(note.startBeat);
      const endTick = Math.max(
        startTick + 1,
        this.beatToTicks(note.startBeat + note.durationBeats)
      );
      return {
        time: ticks(startTick),
        midi: note.midi,
        duration: ticks(endTick - startTick),
        velocity: note.isGrace ? 0.55 : 0.72,
      };
    });
    this.notePart = new Tone.Part<NotePlaybackEvent>((time, event) => {
      // After a pause forced by the phone, what was missed would sound all at once.
      if (time < Tone.immediate() - MISSED) return;
      const duration = Tone.Time(event.duration).toSeconds();
      if (this.piano) {
        this.piano.play(event.midi, duration, time, event.velocity);
      } else {
        this.synth?.triggerAttackRelease(
          midiToFrequency(event.midi),
          duration,
          time,
          event.velocity
        );
      }
    }, noteEvents).start(0);

    const tempoEvents: TempoPlaybackEvent[] = data.tempoChanges.map(
      (change) => ({
        time: ticks(this.beatToTicks(change.beat)),
        bpm: change.bpm,
      })
    );
    this.tempoPart = new Tone.Part<TempoPlaybackEvent>((time, event) => {
      if (this.disposed) return;
      transport.bpm.setValueAtTime(
        clamp(event.bpm * this.tempoScale, MIN_BPM, MAX_BPM),
        time
      );
    }, tempoEvents).start(0);

    const metronomeEvents = buildMetronomeEvents(data).map((event) => ({
      time: ticks(this.beatToTicks(event.beat)),
      accent: event.accent,
      duration: ticks(Math.max(1, Math.round(transport.PPQ / 8))),
    }));
    this.metronomePart = new Tone.Part<MetronomePlaybackEvent>(
      (time, event) => {
        if (!this.metronomeEnabled) return;
        this.metronome?.triggerAttackRelease(
          event.accent ? 'C6' : 'C5',
          event.duration,
          time,
          event.accent ? 0.9 : 0.55
        );
      },
      metronomeEvents
    ).start(0);

    if (data.totalBeats > 0) {
      this.endEventId = transport.schedule((time) => {
        if (this.disposed || this.loopRange) return;
        transport.pause(time);
        this.synth?.releaseAll(time);
        this.metronome?.triggerRelease(time);

        // Not through Tone.getDraw(): nothing is drawn while the page is hidden,
        // so music that ends on a dark screen would seem to play forever.
        Tone.getContext().setTimeout(() => {
          if (this.disposed || this.loopRange) return;
          this.cachedBeat = data.totalBeats;
          this.playing = false;
          this.hasEnded = true;
          this.onEnded?.();
        }, time - Tone.immediate());
      }, ticks(this.beatToTicks(data.totalBeats)));
    }
  }

  private disposeSchedule(): void {
    this.notePart?.dispose();
    this.tempoPart?.dispose();
    this.metronomePart?.dispose();
    this.notePart = null;
    this.tempoPart = null;
    this.metronomePart = null;

    const transport = Tone.getTransport();
    if (this.endEventId !== null) {
      transport.clear(this.endEventId);
      this.endEventId = null;
    }
    this.clearLoopTempoEvent();
  }

  private applyLoopRange(): void {
    if (!this.audioReady) return;
    const transport = Tone.getTransport();
    this.clearLoopTempoEvent();

    if (!this.loopRange) {
      transport.loop = false;
      return;
    }

    const { startBeat, endBeat } = this.loopRange;
    transport.loopStart = ticks(this.beatToTicks(startBeat));
    transport.loopEnd = ticks(this.beatToTicks(endBeat));
    transport.loop = true;

    // A loop can jump backwards across tempo changes. Reset the mapped tempo
    // exactly at its start on every pass.
    this.loopTempoEventId = transport.schedule((time) => {
      if (!this.loopRange || this.disposed) return;
      transport.bpm.setValueAtTime(
        this.effectiveTempoAtBeat(this.loopRange.startBeat),
        time
      );
    }, ticks(this.beatToTicks(startBeat)));
  }

  private clearLoopTempoEvent(): void {
    if (this.loopTempoEventId === null) return;
    Tone.getTransport().clear(this.loopTempoEventId);
    this.loopTempoEventId = null;
  }

  private applyTransportTempo(beat: number): void {
    if (!this.audioReady) return;
    const transport = Tone.getTransport();
    const now = Tone.immediate();
    transport.bpm.cancelScheduledValues(now);
    transport.bpm.setValueAtTime(this.effectiveTempoAtBeat(beat), now);
  }

  private effectiveTempoAtBeat(beat: number): number {
    const data = this.musicData;
    const scoreTempo = data
      ? tempoAtBeat(data.tempoChanges, beat, data.tempo)
      : this.requestedTempo;
    return clamp(scoreTempo * this.tempoScale, MIN_BPM, MAX_BPM);
  }

  private beatToTicks(beat: number): number {
    return Math.round(beat * Tone.getTransport().PPQ);
  }

  private releaseAll(): void {
    if (!this.audioReady) return;
    const now = Tone.immediate();
    this.piano?.silence(now);
    this.synth?.releaseAll(now);
    this.metronome?.triggerRelease(now);
  }

  private requireMusic(): MusicData {
    if (!this.musicData) throw new Error('Load music before using the engine.');
    return this.musicData;
  }

  private assertUsable(): void {
    if (this.disposed) throw new Error('This AudioEngine has been disposed.');
  }
}

interface MergedPlaybackNote {
  startBeat: number;
  durationBeats: number;
  midi: number;
  isGrace: boolean;
}

function mergeTiedNotes(notes: Note[]): MergedPlaybackNote[] {
  const merged: MergedPlaybackNote[] = [];
  const openTies = new Map<string, MergedPlaybackNote>();
  const sorted = [...notes].sort(
    (a, b) =>
      a.startBeat - b.startBeat ||
      a.partId.localeCompare(b.partId) ||
      a.voice.localeCompare(b.voice) ||
      a.midi - b.midi
  );

  for (const note of sorted) {
    const key = [
      note.partId,
      note.voice,
      note.staff,
      note.midi.toFixed(5),
    ].join(':');
    const open = openTies.get(key);

    if (note.tieStop && open) {
      open.durationBeats = Math.max(
        open.durationBeats,
        note.endBeat - open.startBeat
      );
      if (!note.tieStart) openTies.delete(key);
      continue;
    }

    const playbackNote: MergedPlaybackNote = {
      startBeat: note.startBeat,
      durationBeats: Math.max(0, note.durationBeats),
      midi: note.midi,
      isGrace: note.isGrace,
    };
    merged.push(playbackNote);
    if (note.tieStart) openTies.set(key, playbackNote);
  }
  return merged;
}

function buildMetronomeEvents(
  data: MusicData
): Array<{ beat: number; accent: boolean }> {
  const byTick = new Map<number, { beat: number; accent: boolean }>();

  for (const measure of data.measureMap) {
    const beatLength = 4 / measure.timeSignature.beatType;
    if (!Number.isFinite(beatLength) || beatLength <= 0) continue;
    const pulseCount = Math.max(
      1,
      Math.ceil((measure.durationBeats - EPSILON) / beatLength)
    );

    for (let pulse = 0; pulse < pulseCount; pulse++) {
      const beat = measure.startBeat + pulse * beatLength;
      if (beat >= measure.endBeat - EPSILON) break;
      const key = Math.round(beat * 1_000_000);
      const prior = byTick.get(key);
      byTick.set(key, {
        beat,
        accent: pulse === 0 || prior?.accent === true,
      });
    }
  }

  if (byTick.size === 0) {
    for (let beat = 0; beat < data.totalBeats - EPSILON; beat++) {
      byTick.set(Math.round(beat * 1_000_000), {
        beat,
        accent: beat === 0,
      });
    }
  }
  return [...byTick.values()].sort((a, b) => a.beat - b.beat);
}

function measureAtBeat(data: MusicData | null, beat: number) {
  if (!data?.measureMap.length) return undefined;
  return (
    data.measureMap.find(
      (measure) =>
        beat >= measure.startBeat - EPSILON &&
        beat < measure.endBeat - EPSILON
    ) || data.measureMap[data.measureMap.length - 1]
  );
}

function tempoAtBeat(
  changes: TempoChange[],
  beat: number,
  fallback: number
): number {
  let bpm = fallback;
  for (const change of changes) {
    if (change.beat > beat + EPSILON) break;
    bpm = change.bpm;
  }
  return bpm;
}

function beatToSeconds(
  targetBeat: number,
  tempos: TempoChange[],
  tempoScale: number
): number {
  if (targetBeat <= 0) return 0;
  let seconds = 0;
  let cursor = 0;
  let bpm = tempoAtBeat(tempos, 0, 120) * tempoScale;

  for (const change of tempos) {
    if (change.beat <= cursor + EPSILON) {
      bpm = change.bpm * tempoScale;
      continue;
    }
    if (change.beat >= targetBeat) break;
    seconds += ((change.beat - cursor) * 60) / bpm;
    cursor = change.beat;
    bpm = change.bpm * tempoScale;
  }
  return seconds + ((targetBeat - cursor) * 60) / bpm;
}

function secondsToBeat(
  targetSeconds: number,
  totalBeats: number,
  tempos: TempoChange[],
  tempoScale: number
): number {
  let remaining = targetSeconds;
  let beat = 0;
  let bpm = tempoAtBeat(tempos, 0, 120) * tempoScale;

  for (const change of tempos) {
    if (change.beat <= beat + EPSILON) {
      bpm = change.bpm * tempoScale;
      continue;
    }
    const segmentBeats = Math.min(change.beat, totalBeats) - beat;
    const segmentSeconds = (segmentBeats * 60) / bpm;
    if (remaining <= segmentSeconds) {
      return beat + (remaining * bpm) / 60;
    }
    remaining -= segmentSeconds;
    beat += segmentBeats;
    bpm = change.bpm * tempoScale;
    if (beat >= totalBeats) return totalBeats;
  }
  return clamp(beat + (remaining * bpm) / 60, 0, totalBeats);
}

function validateMusicData(data: MusicData): void {
  if (
    !Number.isFinite(data.totalBeats) ||
    data.totalBeats < 0 ||
    !Number.isFinite(data.tempo) ||
    data.tempo <= 0
  ) {
    throw new TypeError('MusicData has invalid duration or tempo values.');
  }
}

function assertTempo(bpm: number): void {
  assertFiniteNumber(bpm, 'Tempo');
  if (bpm < MIN_BPM || bpm > MAX_BPM) {
    throw new RangeError(`Tempo must be between ${MIN_BPM} and ${MAX_BPM} BPM.`);
  }
}

function assertFiniteNumber(value: number, label: string): void {
  if (!Number.isFinite(value)) {
    throw new TypeError(`${label} must be a finite number.`);
  }
}

function midiToFrequency(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12);
}

function ticks(value: number): string {
  return `${Math.max(0, Math.round(value))}i`;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}
