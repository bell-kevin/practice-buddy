import { Music2 } from 'lucide-react';

export function BrandMark({ compact = false }: { compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <span className="relative grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-[13px] bg-[hsl(var(--ink))] text-[hsl(var(--paper))] shadow-sm">
        <span className="staff-lines absolute inset-x-0 top-1 h-9 opacity-40" />
        <Music2 className="relative h-5 w-5 text-[hsl(var(--coral))]" strokeWidth={2.6} />
      </span>
      {!compact && (
        <span className="font-display text-[1.42rem] font-semibold leading-none tracking-[-0.04em]">
          Practice Buddy
        </span>
      )}
    </span>
  );
}
