/** Words that cameras, scanners and phones name files with. They say nothing about the music. */
const EMPTY_WORDS = new Set(
  (
    'img image images mg dsc dscn dscf pxl mvimg pano burst sam vid photo photos pic picture ' +
    'pictures scan scans scanned scanner camscanner document documents doc file download upload ' +
    'untitled unnamed capture camera whatsapp signal telegram fb received'
  ).split(' ')
);
/** Words that only come along with those, or with a number. */
const EXTRA_WORDS = new Set(
  (
    'mp cover portrait night original edited cropped copy new page at am pm ' +
    'jan feb mar apr jun jul aug sep oct nov dec january february april june july august ' +
    'september october november december mon tue wed thu fri sat sun'
  ).split(' ')
);
const UUID = /[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/gi;

function saysNothing(name: string) {
  if (/^screen[\s_-]?shot/i.test(name)) return true;
  const words = name.replace(UUID, ' 0 ').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const isEmpty = (word: string) =>
    /^\d+$/.test(word) ||
    /^p\d{7}$/.test(word) ||
    (/^[0-9a-f]{8,}$/.test(word) && /\d/.test(word)) ||
    EMPTY_WORDS.has(word.replace(/\d+$/, ''));
  return (
    words.every((word) => isEmpty(word) || EXTRA_WORDS.has(word)) &&
    (!words.length || words.some(isEmpty))
  );
}

const spaced = (name: string) => name.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();

/**
 * A title for music that does not carry one: the name of its file, or the day
 * it was opened where that name is only a number or a camera's own.
 */
export function titleFromFile(fileName: string, openedAt: number): string {
  const name = fileName.replace(
    /\.(musicxml|mxl|xml|pdf|jpe?g|png|webp|tiff?|bmp|hei[cf])$/i,
    ''
  );
  if (!saysNothing(name)) return spaced(name);
  const day = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
  return `Sheet music, ${day.format(openedAt)}`;
}

/** Whether `title` is what earlier versions made of the file's name, so nobody chose it. */
export const isOldFileTitle = (title: string, fileName: string) =>
  title === spaced(fileName.replace(/\.(musicxml|mxl|xml)$/i, ''));
