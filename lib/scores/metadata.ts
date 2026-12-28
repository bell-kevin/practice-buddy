export interface ScoreMetadata {
  title: string;
  composer: string | null;
}

const fileTitle = (fileName: string) =>
  fileName
    .replace(/\.(musicxml|mxl|xml)$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export function validateMusicXml(xml: string): Document {
  const document = new DOMParser().parseFromString(xml, 'application/xml');
  const parserError = document.querySelector('parsererror');

  if (parserError) {
    throw new Error('This file is not valid XML. Please export it as MusicXML and try again.');
  }

  const rootName = document.documentElement.localName;
  if (rootName !== 'score-partwise' && rootName !== 'score-timewise') {
    throw new Error(
      'This XML file is not a MusicXML score. Look for a .musicxml, .mxl, or MusicXML .xml export.'
    );
  }

  return document;
}

/**
 * Converts the uncommon measure-first MusicXML layout to the equivalent
 * part-first layout used by the renderer and playback parser.
 */
export function normalizeMusicXml(xml: string): string {
  const document = validateMusicXml(xml);
  if (document.documentElement.localName === 'score-partwise') return xml;

  const sourceRoot = document.documentElement;
  const normalized = document.implementation.createDocument(
    sourceRoot.namespaceURI,
    'score-partwise',
    null
  );
  const targetRoot = normalized.documentElement;

  for (const attribute of Array.from(sourceRoot.attributes)) {
    targetRoot.setAttribute(attribute.name, attribute.value);
  }

  const sourceChildren = Array.from(sourceRoot.children);
  for (const child of sourceChildren) {
    if (child.localName !== 'measure') {
      targetRoot.appendChild(normalized.importNode(child, true));
    }
  }

  const partList = sourceChildren.find((child) => child.localName === 'part-list');
  const partIds = Array.from(partList?.children || [])
    .filter((part) => part.localName === 'score-part')
    .map((part) => part.getAttribute('id'))
    .filter((id): id is string => Boolean(id));
  if (!partIds.length) {
    const firstMeasure = sourceChildren.find((child) => child.localName === 'measure');
    for (const part of Array.from(firstMeasure?.children || [])) {
      const id = part.getAttribute('id');
      if (part.localName === 'part' && id && !partIds.includes(id)) partIds.push(id);
    }
  }

  for (const partId of partIds) {
    const targetPart = normalized.createElementNS(sourceRoot.namespaceURI, 'part');
    targetPart.setAttribute('id', partId);

    for (const sourceMeasure of sourceChildren.filter(
      (child) => child.localName === 'measure'
    )) {
      const sourcePart = Array.from(sourceMeasure.children).find(
        (child) => child.localName === 'part' && child.getAttribute('id') === partId
      );
      if (!sourcePart) continue;

      const targetMeasure = normalized.createElementNS(sourceRoot.namespaceURI, 'measure');
      for (const attribute of Array.from(sourceMeasure.attributes)) {
        targetMeasure.setAttribute(attribute.name, attribute.value);
      }
      for (const musicalElement of Array.from(sourcePart.childNodes)) {
        targetMeasure.appendChild(normalized.importNode(musicalElement, true));
      }
      targetPart.appendChild(targetMeasure);
    }

    targetRoot.appendChild(targetPart);
  }

  if (!partIds.length) {
    throw new Error('This score-timewise MusicXML file contains no instrument parts.');
  }

  return `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(
    normalized
  )}`;
}

export function readScoreMetadata(xml: string, fileName: string): ScoreMetadata {
  const document = validateMusicXml(xml);
  const elements = Array.from(document.getElementsByTagName('*'));
  const firstText = (
    name: string,
    predicate?: (element: Element) => boolean
  ) =>
    elements
      .find(
        (element) =>
          element.localName === name && (!predicate || predicate(element))
      )
      ?.textContent?.trim();
  const title =
    firstText('work-title') ||
    firstText('movement-title') ||
    firstText('credit-words') ||
    fileTitle(fileName) ||
    'Untitled score';
  const composer =
    firstText(
      'creator',
      (element) => element.getAttribute('type')?.toLowerCase() === 'composer'
    ) ||
    null;

  return { title, composer };
}
