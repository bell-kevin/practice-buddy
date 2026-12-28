export type ScoreSource = 'musicxml' | 'mxl' | 'scan' | 'sample';

export interface StoredScore {
  id: string;
  xml: string;
  title: string;
  composer: string | null;
  fileName: string;
  source: ScoreSource;
  createdAt: number;
  openedAt: number;
  recognitionWarning?: boolean;
}

export type RecentScore = Omit<StoredScore, 'xml'>;

export function scoreSummary(score: StoredScore): RecentScore {
  const { xml: _xml, ...summary } = score;
  return summary;
}
