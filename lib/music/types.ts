/**
 * All score positions and note lengths are expressed in quarter-note beats.
 * Real time is exposed separately in seconds so a tempo map can be respected.
 */
export type PitchStep = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G';

export interface TimeSignature {
  beats: number;
  beatType: number;
  symbol?: string;
}

export interface Note {
  id: string;
  pitch: string;
  step: PitchStep;
  alter: number;
  octave: number;
  midi: number;
  startBeat: number;
  durationBeats: number;
  endBeat: number;
  measureIndex: number;
  measureNumber: string;
  partId: string;
  partName: string;
  voice: string;
  staff: number;
  isChordTone: boolean;
  isGrace: boolean;
  tieStart: boolean;
  tieStop: boolean;

  /**
   * Backwards-compatible aliases. `time` and `duration` are quarter-note
   * beats, and `measure` is a best-effort numeric representation.
   */
  time: number;
  duration: number;
  measure: number;
}

export interface RestEvent {
  id: string;
  startBeat: number;
  durationBeats: number;
  endBeat: number;
  measureIndex: number;
  measureNumber: string;
  partId: string;
  partName: string;
  voice: string;
  staff: number;
  isMeasureRest: boolean;
}

export interface TempoChange {
  beat: number;
  bpm: number;
  measureIndex: number;
  measureNumber: string;
  source: 'sound' | 'metronome' | 'default';
}

export interface MeasureData {
  /** Zero-based score order. */
  index: number;
  /** MusicXML's display number, which is not required to be numeric. */
  number: string;
  startBeat: number;
  endBeat: number;
  durationBeats: number;
  implicit: boolean;
  timeSignature: TimeSignature;
  /** Actual written duration in each part before measure normalization. */
  partDurations: Record<string, number>;
}

export interface MusicPart {
  id: string;
  name: string;
  abbreviation?: string;
  voices: string[];
  staves: number;
  noteCount: number;
  midiChannel?: number;
  midiProgram?: number;
}

export interface MusicData {
  title?: string;
  composer?: string;
  notes: Note[];
  rests: RestEvent[];
  /** Initial quarter-note tempo. */
  tempo: number;
  tempoChanges: TempoChange[];
  totalBeats: number;
  durationSeconds: number;
  /** Backwards-compatible alias for `durationSeconds`. */
  totalDuration: number;
  /** Number of score measures. */
  measures: number;
  measureMap: MeasureData[];
  parts: MusicPart[];
}

export interface PlaybackState {
  isPlaying: boolean;
  hasEnded: boolean;
  currentTime: number;
  currentBeat: number;
  currentMeasure: number;
  currentMeasureNumber: string;
  totalBeats: number;
}
