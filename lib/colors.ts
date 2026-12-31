import { useSyncExternalStore } from 'react';

export type ColorChoice = 'light' | 'dark' | 'auto';

declare global {
  interface Window {
    /** Set in index.html, which has to pick the colors before the page is drawn. */
    setColors: (choice: ColorChoice) => void;
  }
}

const root = document.documentElement;

function subscribe(onChange: () => void) {
  window.addEventListener('colorschange', onChange);
  return () => window.removeEventListener('colorschange', onChange);
}

/** What the visitor picked. Auto follows the device. */
export const useColorChoice = () =>
  useSyncExternalStore(subscribe, () => root.dataset.colors as ColorChoice);

/** Whether the page is dark right now. */
export const useDark = () => useSyncExternalStore(subscribe, () => root.classList.contains('dark'));
