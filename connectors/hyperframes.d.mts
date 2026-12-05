export interface HyperframesClipInterval {
  id: string;
  start: number;
  end: number;
}

export interface HyperframesComposition {
  html: string;
  durationMs: number;
  width: number;
  height: number;
  clips: HyperframesClipInterval[];
  compositionId: string;
}

export function importHyperframesHtml(
  source: string,
  document: Pick<Document, 'createElement'>,
): HyperframesComposition;
