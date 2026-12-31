import * as Tone from 'tone';

/**
 * A recorded grand piano. Not every key was kept, to keep the download small:
 * the keys in between are played from the nearest one, a little faster or
 * slower. THIRD_PARTY_NOTICES.md says who recorded it and what was changed.
 */
// prettier-ignore
const RECORDED_KEYS: Record<number, string> = {
  30: 'Fs1', 36: 'C2', 42: 'Fs2', 45: 'A2',
  48: 'C3', 51: 'Ds3', 54: 'Fs3', 57: 'A3',
  60: 'C4', 63: 'Ds4', 66: 'Fs4', 69: 'A4',
  72: 'C5', 75: 'Ds5', 78: 'Fs5', 81: 'A5',
  84: 'C6', 90: 'Fs6', 96: 'C7',
};

const VOLUME = 1.2;
/** How long a string rings on after its key is let go, in seconds. */
const DAMPING = 0.35;

interface Key {
  midi: number;
  sound: AudioBuffer;
}

let recordings: Promise<Key[]> | null = null;

function loadRecordings(): Promise<Key[]> {
  recordings ??= Promise.all(
    Object.entries(RECORDED_KEYS).map(async ([midi, name]) => ({
      midi: Number(midi),
      sound: await Tone.ToneAudioBuffer.load(`${import.meta.env.BASE_URL}piano/${name}.mp3`),
    }))
  ).catch((error) => {
    recordings = null; // The next score tries again.
    throw error;
  });
  return recordings;
}

export class Piano {
  /** Keeps full chords from distorting and makes single notes carry on a phone's speaker. */
  private readonly output = new Tone.Compressor({
    threshold: -14,
    knee: 6,
    ratio: 6,
    attack: 0.003,
    release: 0.25,
  }).toDestination();
  private strings = this.newStrings();

  private constructor(private readonly keys: Key[]) {}

  /** Makes no sound, so it needs no tap. Rejects when the recordings cannot be fetched. */
  static async load(): Promise<Piano> {
    return new Piano(await loadRecordings());
  }

  /** `duration` and `time` are in seconds, `velocity` is from 0 to 1. */
  play(midi: number, duration: number, time: number, velocity: number) {
    const nearest = this.keys.reduce((best, key) =>
      Math.abs(key.midi - midi) < Math.abs(best.midi - midi) ? key : best
    );
    new Tone.ToneBufferSource({
      url: nearest.sound,
      playbackRate: 2 ** ((midi - nearest.midi) / 12),
      fadeOut: DAMPING,
      curve: 'exponential',
    })
      .connect(this.strings)
      .start(time, 0, duration, velocity);
  }

  /**
   * Stops every note, those about to start included. A note cannot be taken
   * back once its end is set, so all of them are faded out together and the
   * next ones get strings of their own.
   */
  silence(time: number) {
    const old = this.strings;
    this.strings = this.newStrings();
    old.gain.linearRampTo(0, 0.08, time);
    window.setTimeout(() => old.dispose(), 500);
  }

  dispose() {
    this.strings.dispose();
    this.output.dispose();
  }

  private newStrings() {
    return new Tone.Gain(VOLUME).connect(this.output);
  }
}
