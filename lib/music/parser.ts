import {
  MeasureData,
  MusicData,
  MusicPart,
  Note,
  PitchStep,
  RestEvent,
  TempoChange,
  TimeSignature,
} from './types';

const DEFAULT_TEMPO = 120;
const DEFAULT_TIME_SIGNATURE: TimeSignature = { beats: 4, beatType: 4 };
const EPSILON = 1e-7;

interface RelativeNote extends Omit<
  Note,
  | 'id'
  | 'startBeat'
  | 'endBeat'
  | 'time'
  | 'duration'
  | 'measureIndex'
  | 'measureNumber'
  | 'measure'
> {
  relativeBeat: number;
  durationBeats: number;
}

interface RelativeRest extends Omit<
  RestEvent,
  | 'id'
  | 'startBeat'
  | 'endBeat'
  | 'measureIndex'
  | 'measureNumber'
> {
  relativeBeat: number;
  durationBeats: number;
}

interface RelativeTempo {
  relativeBeat: number;
  bpm: number;
  source: TempoChange['source'];
  order: number;
}

interface ParsedMeasure {
  index: number;
  number: string;
  implicit: boolean;
  timeSignature: TimeSignature;
  expectedDuration: number;
  actualDuration: number;
  notes: RelativeNote[];
  rests: RelativeRest[];
  tempos: RelativeTempo[];
}

interface ParsedPart {
  info: MusicPart;
  measures: ParsedMeasure[];
}

interface PartState {
  divisions: number;
  timeSignature: TimeSignature;
  transposeSemitones: number;
}

export class MusicXMLParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MusicXMLParseError';
  }
}

/**
 * Parses uncompressed, score-partwise MusicXML into a transport-friendly
 * quarter-note beat timeline. Compressed `.mxl` files must be unzipped before
 * calling this parser.
 */
export class MusicXMLParser {
  parse(xmlString: string): MusicData {
    if (typeof DOMParser === 'undefined') {
      throw new MusicXMLParseError(
        'MusicXML parsing requires a browser DOMParser.'
      );
    }

    const xmlDoc = new DOMParser().parseFromString(xmlString, 'text/xml');
    const parseError = firstDescendant(xmlDoc, 'parsererror');
    if (parseError) {
      const detail = normalizedText(parseError).slice(0, 240);
      throw new MusicXMLParseError(
        `The MusicXML document is not valid XML${detail ? `: ${detail}` : '.'}`
      );
    }

    const root = xmlDoc.documentElement;
    if (!root || localName(root) !== 'score-partwise') {
      throw new MusicXMLParseError(
        'Practice Buddy currently supports score-partwise MusicXML.'
      );
    }

    const title =
      childText(firstChild(root, 'work'), 'work-title') ||
      childText(root, 'movement-title') ||
      undefined;
    const composer = this.readComposer(root);
    const partDefinitions = this.readPartDefinitions(root);
    const partElements = children(root, 'part');

    if (partElements.length === 0) {
      throw new MusicXMLParseError('The MusicXML score contains no parts.');
    }

    let tempoOrder = 0;
    const parsedParts = partElements.map((partElement, partIndex) => {
      const id = partElement.getAttribute('id') || `P${partIndex + 1}`;
      const definition = partDefinitions.get(id);
      const info: MusicPart = {
        id,
        name: definition?.name || `Part ${partIndex + 1}`,
        abbreviation: definition?.abbreviation,
        voices: [],
        staves: 1,
        noteCount: 0,
        midiChannel: definition?.midiChannel,
        midiProgram: definition?.midiProgram,
      };

      const state: PartState = {
        divisions: 1,
        timeSignature: { ...DEFAULT_TIME_SIGNATURE },
        transposeSemitones: 0,
      };
      const measures = children(partElement, 'measure').map(
        (measureElement, measureIndex) =>
          this.parseMeasure(
            measureElement,
            measureIndex,
            info,
            state,
            () => tempoOrder++
          )
      );

      const voices = new Set<string>();
      let staves = 1;
      let noteCount = 0;
      for (const measure of measures) {
        for (const note of measure.notes) {
          voices.add(note.voice);
          staves = Math.max(staves, note.staff);
          noteCount++;
        }
        for (const rest of measure.rests) {
          voices.add(rest.voice);
          staves = Math.max(staves, rest.staff);
        }
      }
      info.voices = [...voices].sort(compareVoiceIds);
      info.staves = staves;
      info.noteCount = noteCount;

      return { info, measures };
    });

    return this.buildScore(parsedParts, title, composer);
  }

  private readComposer(root: Element): string | undefined {
    const identification = firstChild(root, 'identification');
    if (!identification) return undefined;

    const creators = children(identification, 'creator');
    const composer = creators.find(
      (creator) =>
        (creator.getAttribute('type') || '').toLowerCase() === 'composer'
    );
    return normalizedText(composer || creators[0]) || undefined;
  }

  private readPartDefinitions(root: Element): Map<
    string,
    {
      name: string;
      abbreviation?: string;
      midiChannel?: number;
      midiProgram?: number;
    }
  > {
    const definitions = new Map<
      string,
      {
        name: string;
        abbreviation?: string;
        midiChannel?: number;
        midiProgram?: number;
      }
    >();
    const partList = firstChild(root, 'part-list');
    if (!partList) return definitions;

    for (const scorePart of children(partList, 'score-part')) {
      const id = scorePart.getAttribute('id');
      if (!id) continue;

      const midiInstrument = firstChild(scorePart, 'midi-instrument');
      definitions.set(id, {
        name: childText(scorePart, 'part-name') || id,
        abbreviation: childText(scorePart, 'part-abbreviation') || undefined,
        midiChannel: positiveInteger(
          childText(midiInstrument, 'midi-channel')
        ),
        midiProgram: positiveInteger(
          childText(midiInstrument, 'midi-program')
        ),
      });
    }
    return definitions;
  }

  private parseMeasure(
    measureElement: Element,
    measureIndex: number,
    part: MusicPart,
    state: PartState,
    nextTempoOrder: () => number
  ): ParsedMeasure {
    const number =
      measureElement.getAttribute('number') || String(measureIndex + 1);
    const implicit =
      (measureElement.getAttribute('implicit') || '').toLowerCase() === 'yes';
    const notes: RelativeNote[] = [];
    const rests: RelativeRest[] = [];
    const tempos: RelativeTempo[] = [];
    const lastStartByVoice = new Map<string, number>();
    let cursor = 0;
    let furthestCursor = 0;
    let measureTimeSignature = { ...state.timeSignature };

    for (const item of elementChildren(measureElement)) {
      switch (localName(item)) {
        case 'attributes': {
          const divisions = positiveNumber(childText(item, 'divisions'));
          if (divisions !== undefined) state.divisions = divisions;

          const time = firstChild(item, 'time');
          const beats = positiveInteger(childText(time, 'beats'));
          const beatType = positiveInteger(childText(time, 'beat-type'));
          if (beats && beatType) {
            state.timeSignature = {
              beats,
              beatType,
              symbol: time?.getAttribute('symbol') || undefined,
            };
            measureTimeSignature = { ...state.timeSignature };
          }

          const transpose = firstChild(item, 'transpose');
          if (transpose) {
            const chromatic = finiteNumber(childText(transpose, 'chromatic')) || 0;
            const octaveChange =
              finiteNumber(childText(transpose, 'octave-change')) || 0;
            state.transposeSemitones = chromatic + octaveChange * 12;
          }
          break;
        }

        case 'backup': {
          cursor = Math.max(
            0,
            cursor -
              durationInBeats(childText(item, 'duration'), state.divisions)
          );
          break;
        }

        case 'forward': {
          cursor += durationInBeats(
            childText(item, 'duration'),
            state.divisions
          );
          furthestCursor = Math.max(furthestCursor, cursor);
          break;
        }

        case 'direction': {
          const offset =
            finiteNumber(childText(item, 'offset')) === undefined
              ? 0
              : Number(childText(item, 'offset')) / state.divisions;
          const relativeBeat = Math.max(0, cursor + offset);
          const sound = firstDescendant(item, 'sound');
          const soundTempo = positiveNumber(sound?.getAttribute('tempo'));
          if (soundTempo !== undefined) {
            tempos.push({
              relativeBeat,
              bpm: soundTempo,
              source: 'sound',
              order: nextTempoOrder(),
            });
          } else {
            const metronome = firstDescendant(item, 'metronome');
            const metronomeTempo = readMetronomeTempo(metronome);
            if (metronomeTempo !== undefined) {
              tempos.push({
                relativeBeat,
                bpm: metronomeTempo,
                source: 'metronome',
                order: nextTempoOrder(),
              });
            }
          }
          break;
        }

        case 'sound': {
          const bpm = positiveNumber(item.getAttribute('tempo'));
          if (bpm !== undefined) {
            tempos.push({
              relativeBeat: cursor,
              bpm,
              source: 'sound',
              order: nextTempoOrder(),
            });
          }
          break;
        }

        case 'note': {
          const durationBeats = durationInBeats(
            childText(item, 'duration'),
            state.divisions
          );
          const voice = childText(item, 'voice') || '1';
          const staff = positiveInteger(childText(item, 'staff')) || 1;
          const isChordTone = Boolean(firstChild(item, 'chord'));
          const relativeBeat = isChordTone
            ? lastStartByVoice.get(voice) ?? cursor
            : cursor;
          const endBeat = relativeBeat + durationBeats;
          const isGrace = Boolean(firstChild(item, 'grace'));
          const rest = firstChild(item, 'rest');

          if (rest) {
            rests.push({
              relativeBeat,
              durationBeats,
              partId: part.id,
              partName: part.name,
              voice,
              staff,
              isMeasureRest:
                (rest.getAttribute('measure') || '').toLowerCase() === 'yes',
            });
          } else {
            const pitch = readPitch(item, state.transposeSemitones);
            if (pitch) {
              const tieTypes = readTieTypes(item);
              notes.push({
                relativeBeat,
                durationBeats,
                partId: part.id,
                partName: part.name,
                voice,
                staff,
                isChordTone,
                isGrace,
                tieStart: tieTypes.has('start'),
                tieStop: tieTypes.has('stop'),
                ...pitch,
              });
            }
          }

          if (!isChordTone) {
            lastStartByVoice.set(voice, relativeBeat);
            cursor += durationBeats;
          }
          furthestCursor = Math.max(furthestCursor, endBeat, cursor);
          break;
        }
      }
    }

    const expectedDuration =
      (measureTimeSignature.beats * 4) / measureTimeSignature.beatType;
    return {
      index: measureIndex,
      number,
      implicit,
      timeSignature: measureTimeSignature,
      expectedDuration,
      actualDuration: furthestCursor,
      notes,
      rests,
      tempos,
    };
  }

  private buildScore(
    parsedParts: ParsedPart[],
    title?: string,
    composer?: string
  ): MusicData {
    const measureCount = Math.max(
      0,
      ...parsedParts.map((part) => part.measures.length)
    );
    const measureMap: MeasureData[] = [];
    let scoreBeat = 0;

    for (let index = 0; index < measureCount; index++) {
      const candidates = parsedParts
        .map((part) => ({
          partId: part.info.id,
          measure: part.measures[index],
        }))
        .filter(
          (
            candidate
          ): candidate is { partId: string; measure: ParsedMeasure } =>
            Boolean(candidate.measure)
        );
      const representative = candidates[0].measure;
      const partDurations: Record<string, number> = {};
      let actualDuration = 0;
      let expectedDuration = representative.expectedDuration;
      let implicit = false;

      for (const { partId, measure } of candidates) {
        partDurations[partId] = measure.actualDuration;
        actualDuration = Math.max(actualDuration, measure.actualDuration);
        expectedDuration = Math.max(expectedDuration, measure.expectedDuration);
        implicit ||= measure.implicit;
      }

      const looksLikePickup =
        index === 0 &&
        actualDuration > EPSILON &&
        actualDuration + EPSILON < expectedDuration;
      const durationBeats =
        implicit || looksLikePickup
          ? actualDuration || expectedDuration
          : Math.max(actualDuration, expectedDuration);
      const safeDuration = Math.max(0, durationBeats);

      measureMap.push({
        index,
        number: representative.number,
        startBeat: scoreBeat,
        endBeat: scoreBeat + safeDuration,
        durationBeats: safeDuration,
        implicit,
        timeSignature: { ...representative.timeSignature },
        partDurations,
      });
      scoreBeat += safeDuration;
    }

    const notes: Note[] = [];
    const rests: RestEvent[] = [];
    const rawTempos: Array<TempoChange & { order: number }> = [];

    for (const part of parsedParts) {
      for (const measure of part.measures) {
        const globalMeasure = measureMap[measure.index];
        if (!globalMeasure) continue;
        const numericMeasure =
          finiteNumber(measure.number) ?? measure.index + 1;

        for (const note of measure.notes) {
          const startBeat = globalMeasure.startBeat + note.relativeBeat;
          notes.push({
            ...note,
            id: `${part.info.id}:m${measure.index}:n${notes.length}`,
            startBeat,
            endBeat: startBeat + note.durationBeats,
            measureIndex: measure.index,
            measureNumber: measure.number,
            time: startBeat,
            duration: note.durationBeats,
            measure: numericMeasure,
          });
        }

        for (const rest of measure.rests) {
          const startBeat = globalMeasure.startBeat + rest.relativeBeat;
          rests.push({
            ...rest,
            id: `${part.info.id}:m${measure.index}:r${rests.length}`,
            startBeat,
            endBeat: startBeat + rest.durationBeats,
            measureIndex: measure.index,
            measureNumber: measure.number,
          });
        }

        for (const tempo of measure.tempos) {
          rawTempos.push({
            beat: globalMeasure.startBeat + tempo.relativeBeat,
            bpm: tempo.bpm,
            measureIndex: measure.index,
            measureNumber: measure.number,
            source: tempo.source,
            order: tempo.order,
          });
        }
      }
    }

    notes.sort(compareTimedEvents);
    rests.sort(compareTimedEvents);
    const tempoChanges = normalizeTempos(rawTempos, scoreBeat);
    const tempo = tempoAtBeat(tempoChanges, 0);
    const durationSeconds = beatsToSeconds(scoreBeat, tempoChanges);

    return {
      title,
      composer,
      notes,
      rests,
      tempo,
      tempoChanges,
      totalBeats: scoreBeat,
      durationSeconds,
      totalDuration: durationSeconds,
      measures: measureMap.length,
      measureMap,
      parts: parsedParts.map((part) => part.info),
    };
  }
}

function readPitch(
  note: Element,
  transposeSemitones: number
): Pick<Note, 'pitch' | 'step' | 'alter' | 'octave' | 'midi'> | undefined {
  const pitchElement = firstChild(note, 'pitch');
  const unpitched = firstChild(note, 'unpitched');
  const source = pitchElement || unpitched;
  if (!source) return undefined;

  const stepText =
    childText(source, pitchElement ? 'step' : 'display-step').toUpperCase();
  if (!isPitchStep(stepText)) return undefined;
  const octave =
    finiteNumber(
      childText(source, pitchElement ? 'octave' : 'display-octave')
    ) ?? 4;
  const alter = finiteNumber(childText(source, 'alter')) || 0;
  const midi =
    (octave + 1) * 12 +
    stepToSemitone(stepText) +
    alter +
    transposeSemitones;

  return {
    pitch: `${stepText}${accidentalText(alter)}`,
    step: stepText,
    alter,
    octave,
    midi,
  };
}

function readTieTypes(note: Element): Set<string> {
  const types = new Set<string>();
  for (const tie of children(note, 'tie')) {
    const type = tie.getAttribute('type');
    if (type) types.add(type.toLowerCase());
  }
  const notations = firstChild(note, 'notations');
  if (notations) {
    for (const tied of children(notations, 'tied')) {
      const type = tied.getAttribute('type');
      if (type) types.add(type.toLowerCase());
    }
  }
  return types;
}

function readMetronomeTempo(metronome?: Element): number | undefined {
  if (!metronome) return undefined;
  const perMinute = positiveNumber(childText(metronome, 'per-minute'));
  if (perMinute === undefined) return undefined;

  const unitName = childText(metronome, 'beat-unit').toLowerCase();
  const unitBeats: Record<string, number> = {
    maxima: 32,
    long: 16,
    breve: 8,
    whole: 4,
    half: 2,
    quarter: 1,
    eighth: 0.5,
    '16th': 0.25,
    '32nd': 0.125,
    '64th': 0.0625,
    '128th': 0.03125,
    '256th': 0.015625,
    '512th': 0.0078125,
    '1024th': 0.00390625,
  };
  let beatLength = unitBeats[unitName];
  if (!beatLength) return perMinute;

  let dotAddition = beatLength / 2;
  for (const _dot of children(metronome, 'beat-unit-dot')) {
    beatLength += dotAddition;
    dotAddition /= 2;
  }
  return perMinute * beatLength;
}

function normalizeTempos(
  tempos: Array<TempoChange & { order: number }>,
  totalBeats: number
): TempoChange[] {
  const sorted = tempos
    .filter(
      (tempo) =>
        Number.isFinite(tempo.beat) &&
        tempo.beat >= 0 &&
        tempo.beat <= totalBeats + EPSILON &&
        Number.isFinite(tempo.bpm) &&
        tempo.bpm > 0
    )
    .sort((a, b) => a.beat - b.beat || a.order - b.order);
  const result: TempoChange[] = [];

  for (const tempo of sorted) {
    const previous = result[result.length - 1];
    const normalized: TempoChange = {
      beat: Math.max(0, tempo.beat),
      bpm: tempo.bpm,
      measureIndex: tempo.measureIndex,
      measureNumber: tempo.measureNumber,
      source: tempo.source,
    };
    if (previous && Math.abs(previous.beat - normalized.beat) < EPSILON) {
      result[result.length - 1] = normalized;
    } else if (!previous || Math.abs(previous.bpm - normalized.bpm) > EPSILON) {
      result.push(normalized);
    }
  }

  if (!result.length || result[0].beat > EPSILON) {
    result.unshift({
      beat: 0,
      bpm: DEFAULT_TEMPO,
      measureIndex: 0,
      measureNumber: '1',
      source: 'default',
    });
  } else {
    result[0].beat = 0;
  }
  return result;
}

function tempoAtBeat(tempos: TempoChange[], beat: number): number {
  let bpm = DEFAULT_TEMPO;
  for (const tempo of tempos) {
    if (tempo.beat > beat + EPSILON) break;
    bpm = tempo.bpm;
  }
  return bpm;
}

function beatsToSeconds(totalBeats: number, tempos: TempoChange[]): number {
  let seconds = 0;
  let beat = 0;
  let bpm = tempoAtBeat(tempos, 0);

  for (const tempo of tempos) {
    if (tempo.beat <= beat + EPSILON) {
      bpm = tempo.bpm;
      continue;
    }
    if (tempo.beat >= totalBeats) break;
    seconds += ((tempo.beat - beat) * 60) / bpm;
    beat = tempo.beat;
    bpm = tempo.bpm;
  }
  seconds += (Math.max(0, totalBeats - beat) * 60) / bpm;
  return seconds;
}

function compareTimedEvents(
  a: { startBeat: number; partId: string; voice: string },
  b: { startBeat: number; partId: string; voice: string }
): number {
  return (
    a.startBeat - b.startBeat ||
    a.partId.localeCompare(b.partId) ||
    compareVoiceIds(a.voice, b.voice)
  );
}

function compareVoiceIds(a: string, b: string): number {
  const aNumber = finiteNumber(a);
  const bNumber = finiteNumber(b);
  if (aNumber !== undefined && bNumber !== undefined) {
    return aNumber - bNumber;
  }
  return a.localeCompare(b);
}

function durationInBeats(value: string, divisions: number): number {
  const duration = finiteNumber(value);
  return duration === undefined || divisions <= 0
    ? 0
    : Math.max(0, duration / divisions);
}

function stepToSemitone(step: PitchStep): number {
  return { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[step];
}

function accidentalText(alter: number): string {
  if (Number.isInteger(alter)) {
    if (alter > 0) return '#'.repeat(alter);
    if (alter < 0) return 'b'.repeat(-alter);
    return '';
  }
  return alter > 0 ? `+${alter}` : String(alter);
}

function isPitchStep(value: string): value is PitchStep {
  return ['A', 'B', 'C', 'D', 'E', 'F', 'G'].includes(value);
}

function localName(node: Element): string {
  return node.localName || node.nodeName.split(':').pop() || node.nodeName;
}

function elementChildren(parent?: Element): Element[] {
  return parent ? Array.from(parent.children) : [];
}

function children(parent: Element | undefined, name: string): Element[] {
  return elementChildren(parent).filter((child) => localName(child) === name);
}

function firstChild(parent: Element | undefined, name: string): Element | undefined {
  return children(parent, name)[0];
}

function firstDescendant(
  parent: Document | Element,
  name: string
): Element | undefined {
  return Array.from(parent.getElementsByTagName('*')).find(
    (element) => localName(element) === name
  );
}

function normalizedText(element?: Element): string {
  return (element?.textContent || '').replace(/\s+/g, ' ').trim();
}

function childText(parent: Element | undefined, name: string): string {
  return normalizedText(firstChild(parent, name));
}

function finiteNumber(value: string | null | undefined): number | undefined {
  if (value === null || value === undefined || value.trim() === '') {
    return undefined;
  }
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}

function positiveNumber(
  value: string | null | undefined
): number | undefined {
  const number = finiteNumber(value);
  return number !== undefined && number > 0 ? number : undefined;
}

function positiveInteger(
  value: string | null | undefined
): number | undefined {
  const number = positiveNumber(value);
  return number === undefined ? undefined : Math.floor(number);
}

export const musicXMLParser = new MusicXMLParser();
