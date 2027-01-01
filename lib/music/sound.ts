import * as Tone from 'tone';
import { allowSilence } from './dark-screen';

/**
 * Browsers let a page make sound only after a tap. Called on the tap that
 * picks the music, this lets the playback start by itself a minute later.
 */
export function allowSound() {
  void Tone.start().catch(() => {});
  allowSilence();
}

/** Whether music would be heard if it started now, without another tap. */
export async function soundIsAllowed(): Promise<boolean> {
  allowSound();
  await new Promise((resolve) => setTimeout(resolve, 300));
  return Tone.getContext().state === 'running';
}
