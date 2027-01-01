import { stayAwake } from '../stay-awake';

/**
 * Lets the music go on while the screen is dark.
 *
 * A phone stops a page soon after its screen goes dark, unless the page plays a
 * recording, the way a podcast site does. The piano is made of many short
 * sounds, which do not count. So a silent recording plays along with the music.
 * It also brings the buttons on the lock screen.
 */

/** Chrome takes anything of 5 seconds or less for a mere sound effect. */
const SECONDS = 60;
const RATE = 8000;

let silence: HTMLAudioElement | null = null;
let address = '';
/** It has played before, so this browser lets it play again. */
let allowed = false;

function silentRecording(): HTMLAudioElement {
  const recording = (silence ??= new Audio());
  if (!recording.src) {
    address ||= URL.createObjectURL(silentWav());
    recording.src = address;
    recording.loop = true;
    // An iPhone that comes to the end of a loop can stand still there for good.
    recording.ontimeupdate = () => {
      if (recording.currentTime > SECONDS / 2) recording.currentTime = 0;
    };
  }
  return recording;
}

function silentWav(): Blob {
  const size = SECONDS * RATE;
  const header = new DataView(new ArrayBuffer(44));
  const text = (at: number, word: string) =>
    [...word].forEach((letter, i) => header.setUint8(at + i, letter.charCodeAt(0)));

  text(0, 'RIFF');
  header.setUint32(4, 36 + size, true);
  text(8, 'WAVEfmt ');
  header.setUint32(16, 16, true);
  header.setUint16(20, 1, true); // Not compressed.
  header.setUint16(22, 1, true); // One channel.
  header.setUint32(24, RATE, true);
  header.setUint32(28, RATE, true); // Bytes per second: each moment takes one byte.
  header.setUint16(32, 1, true);
  header.setUint16(34, 8, true);
  text(36, 'data');
  header.setUint32(40, size, true);
  // In 8 bits, silence is the middle of the range.
  return new Blob([header, new Uint8Array(size).fill(128)], { type: 'audio/wav' });
}

/** Called on a tap. Phones only let a recording start by itself after this. */
export function allowSilence() {
  const recording = silentRecording();
  if (!allowed && recording.paused) recording.load();
}

/**
 * Call when the music starts, and the returned function when it stops. Where
 * music cannot go on in the dark, the screen is kept on instead.
 */
export function playInTheDark(): () => void {
  if (!('mediaSession' in navigator)) return stayAwake();

  // Tells iPhones that this is music, not the sound of a game.
  const { audioSession } = navigator as Navigator & { audioSession?: { type: string } };
  if (audioSession) audioSession.type = 'playback';

  let done = false;
  let letSleep: (() => void) | null = null;
  const recording = silentRecording();
  recording.play().then(
    () => {
      allowed = true;
    },
    () => {
      if (!done) letSleep = stayAwake();
    }
  );

  return () => {
    done = true;
    recording.pause();
    letSleep?.();
  };
}

interface Player {
  title: string;
  composer: string;
  play: () => void;
  pause: () => void;
  seekToSeconds: (seconds: number) => void;
}

/**
 * The buttons on the lock screen, on headphones and on keyboards. Returns a
 * function that takes them away.
 */
export function showOnLockScreen(player: Player): () => void {
  if (!('mediaSession' in navigator)) return () => {};
  const session = navigator.mediaSession;
  const recording = silentRecording();

  session.metadata = new MediaMetadata({ title: player.title, artist: player.composer });
  const answer = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
    try {
      session.setActionHandler(action, handler);
    } catch {
      // This browser does not know the button.
    }
  };
  // The recording goes first: a locked iPhone stops a page that plays none.
  answer('play', () => {
    recording.play().catch(() => {});
    player.play();
  });
  answer('pause', player.pause);
  answer('seekto', ({ seekTime }) => player.seekToSeconds(seekTime ?? 0));

  // A phone call, or unplugged headphones, pause the recording without asking.
  recording.onpause = () => recording.paused && player.pause();
  recording.onplay = () => !recording.paused && player.play();

  return () => {
    recording.onpause = recording.onplay = null;
    answer('play', null);
    answer('pause', null);
    answer('seekto', null);
  };
}

/** Takes the piece off the lock screen. */
export function leaveLockScreen() {
  if (!('mediaSession' in navigator)) return;
  navigator.mediaSession.metadata = null;
  told = NOTHING;
  silence?.removeAttribute('src');
  silence?.load();
}

const NOTHING = { at: 0, position: 0, duration: 0, playing: false };
let told = NOTHING;

/**
 * The lock screen moves its own clock along, so it is only told what it cannot
 * know: a new tempo, a jump, or the way back at the end of a loop.
 */
export function showPosition(position: number, duration: number, playing: boolean) {
  if (!navigator.mediaSession?.setPositionState || !(duration > 0)) return;
  const now = performance.now() / 1000;
  const shown = told.position + (told.playing ? now - told.at : 0);
  if (
    duration === told.duration &&
    playing === told.playing &&
    Math.abs(shown - position) < 1
  ) {
    return;
  }
  told = { at: now, position, duration, playing };
  navigator.mediaSession.setPositionState({
    duration,
    position: Math.min(Math.max(position, 0), duration),
  });
}
