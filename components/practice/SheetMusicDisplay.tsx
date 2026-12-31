'use client';

import { AlertTriangle, Loader2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { CursorType, OpenSheetMusicDisplay } from 'opensheetmusicdisplay';

interface SheetMusicDisplayProps {
  musicXml: string;
  currentMeasure?: number;
  zoom?: number;
  onReady?: () => void;
  onError?: (message: string) => void;
}

export default function SheetMusicDisplay({
  musicXml,
  currentMeasure = 0,
  zoom = 0.82,
  onReady,
  onError,
}: SheetMusicDisplayProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const osmdRef = useRef<OpenSheetMusicDisplay | null>(null);
  const lastMeasureRef = useRef(-1);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let cancelled = false;

    const loadScore = async () => {
      setLoading(true);
      setError(null);

      try {
        osmdRef.current?.clear();
        const osmd = new OpenSheetMusicDisplay(container, {
          autoResize: true,
          backend: 'svg',
          drawTitle: false,
          drawSubtitle: false,
          drawComposer: false,
          drawingParameters: 'compacttight',
          // Scanned scores come without beams, which leaves a flag on every note.
          autoBeam: !musicXml.includes('<beam'),
          followCursor: true,
          cursorsOptions: [
            {
              // The whole measure, since that is how closely playback is followed.
              type: CursorType.CurrentArea,
              color: '#ed654f',
              alpha: 0.24,
              follow: true,
            },
          ],
        });

        osmd.Zoom = zoomRef.current;
        await osmd.load(musicXml);
        if (cancelled) return;
        osmd.render();
        osmd.cursor.reset();
        osmd.cursor.show();
        osmdRef.current = osmd;
        lastMeasureRef.current = 0;
        setLoading(false);
        onReady?.();
      } catch (caught) {
        if (cancelled) return;
        const message =
          caught instanceof Error
            ? caught.message
            : 'The notation renderer could not display this score.';
        setError(message);
        setLoading(false);
        onError?.(message);
      }
    };

    loadScore();

    return () => {
      cancelled = true;
      osmdRef.current?.clear();
      osmdRef.current = null;
    };
  }, [musicXml, onError, onReady]);

  useEffect(() => {
    const osmd = osmdRef.current;
    if (!osmd) return;
    osmd.Zoom = zoom;
    osmd.render();
  }, [zoom]);

  useEffect(() => {
    const osmd = osmdRef.current;
    if (!osmd || currentMeasure === lastMeasureRef.current) return;

    try {
      const cursor = osmd.cursor;
      const iterator = cursor.Iterator as unknown as {
        CurrentMeasureIndex: number;
        EndReached: boolean;
      };

      if (currentMeasure < lastMeasureRef.current) {
        cursor.reset();
      }

      let guard = 0;
      while (
        iterator.CurrentMeasureIndex < currentMeasure &&
        !iterator.EndReached &&
        guard < 20_000
      ) {
        cursor.next();
        guard += 1;
      }
      cursor.show();
      lastMeasureRef.current = currentMeasure;
    } catch {
      // A visible score is still useful if an unusual MusicXML cursor cannot advance.
    }
  }, [currentMeasure]);

  return (
    <div
      className="relative min-h-[420px] w-full"
      role="region"
      aria-label="Rendered sheet music"
      aria-busy={loading}
    >
      {loading && (
        <div className="absolute inset-0 z-10 grid min-h-[420px] place-items-center bg-[hsl(var(--sheet))]">
          <div className="flex items-center gap-3 text-sm text-[hsl(var(--ink-soft))]">
            <Loader2 className="h-5 w-5 animate-spin text-[hsl(var(--coral))]" />
            Engraving your score…
          </div>
        </div>
      )}
      {error ? (
        <div className="grid min-h-[420px] place-items-center bg-[hsl(var(--sheet))] px-6 text-center">
          <div className="max-w-md">
            <AlertTriangle className="mx-auto h-8 w-8 text-[hsl(var(--coral))]" />
            <h2 className="mt-4 text-lg font-bold">This notation could not be displayed</h2>
            <p className="mt-2 text-sm leading-6 text-[hsl(var(--ink-soft))]">{error}</p>
            <p className="mt-3 text-xs text-[hsl(var(--ink-soft))]">
              Try exporting the score again as standard MusicXML 3.1 or 4.0.
            </p>
          </div>
        </div>
      ) : (
        <div ref={containerRef} className="notation isolate min-h-[420px] w-full bg-[hsl(var(--sheet))] p-3 sm:p-6" />
      )}
    </div>
  );
}
