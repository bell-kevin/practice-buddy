import type { ScoreSource, StoredScore } from './types';
import { normalizeMusicXml, readScoreMetadata } from './metadata';

const MAX_DIRECT_FILE_SIZE = 25 * 1024 * 1024;
const MAX_UNCOMPRESSED_XML_SIZE = 40 * 1024 * 1024;

function makeId() {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return `score-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function safeXmlPath(path: string) {
  return !path.startsWith('/') && !path.includes('../') && !path.includes('..\\');
}

async function extractCompressedMusicXml(file: Blob): Promise<string> {
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  let scorePath: string | undefined;
  const container = zip.file('META-INF/container.xml');

  if (container) {
    const containerXml = await container.async('string');
    const containerDocument = new DOMParser().parseFromString(
      containerXml,
      'application/xml'
    );
    scorePath = containerDocument
      .querySelector('rootfile')
      ?.getAttribute('full-path') || undefined;
  }

  if (!scorePath) {
    scorePath = Object.keys(zip.files).find(
      (path) =>
        safeXmlPath(path) &&
        !zip.files[path].dir &&
        !path.startsWith('META-INF/') &&
        /\.(musicxml|xml)$/i.test(path)
    );
  }

  if (!scorePath || !safeXmlPath(scorePath)) {
    throw new Error('The .mxl archive does not contain a MusicXML score.');
  }

  const entry = zip.file(scorePath);
  if (!entry) {
    throw new Error('The MusicXML score listed in this .mxl file is missing.');
  }

  const declaredSize = (entry as unknown as { _data?: { uncompressedSize?: number } })._data
    ?.uncompressedSize;
  if (declaredSize && declaredSize > MAX_UNCOMPRESSED_XML_SIZE) {
    throw new Error('This compressed score is too large to open safely in the browser.');
  }

  const xml = await entry.async('string');
  if (xml.length > MAX_UNCOMPRESSED_XML_SIZE) {
    throw new Error('This score is too large to open safely in the browser.');
  }
  return xml;
}

export function isDirectScoreFile(file: File) {
  return /\.(musicxml|mxl|xml)$/i.test(file.name);
}

export function isScanFile(file: File) {
  return (
    file.type === 'application/pdf' ||
    file.type.startsWith('image/') ||
    /\.(pdf|png|jpe?g|webp|tiff?|bmp|heic|heif)$/i.test(file.name)
  );
}

export async function fileToMusicXml(file: File | Blob, fileName: string) {
  if (file.size > MAX_DIRECT_FILE_SIZE) {
    throw new Error('Please choose a file smaller than 25 MB.');
  }

  if (/\.mxl$/i.test(fileName) || file.type.includes('zip')) {
    return extractCompressedMusicXml(file);
  }

  return file.text();
}

export function createStoredScore(
  xml: string,
  fileName: string,
  source: ScoreSource,
  recognitionWarning = false
): StoredScore {
  const normalizedXml = normalizeMusicXml(xml);
  const now = Date.now();
  const metadata = readScoreMetadata(normalizedXml, fileName, now);

  return {
    id: makeId(),
    xml: normalizedXml,
    title: metadata.title,
    composer: metadata.composer,
    fileName,
    source,
    createdAt: now,
    openedAt: now,
    recognitionWarning,
  };
}

export async function openScoreFile(file: File): Promise<StoredScore> {
  if (!isDirectScoreFile(file)) {
    throw new Error('Choose a MusicXML (.musicxml, .xml) or compressed .mxl score.');
  }

  const xml = await fileToMusicXml(file, file.name);
  const source: ScoreSource = /\.mxl$/i.test(file.name) ? 'mxl' : 'musicxml';
  return createStoredScore(xml, file.name, source);
}
