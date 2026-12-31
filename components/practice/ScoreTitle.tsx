import { Pencil } from 'lucide-react';
import { useState } from 'react';

interface ScoreTitleProps {
  title: string;
  onRename: (title: string) => void;
}

/** The title of the open score. Tapping it lets you type another. */
export default function ScoreTitle({ title, onRename }: ScoreTitleProps) {
  const [editing, setEditing] = useState(false);

  if (editing) {
    return (
      <input
        autoFocus
        defaultValue={title}
        maxLength={120}
        enterKeyHint="done"
        aria-label="Name of this music"
        className="h-10 w-full min-w-0 rounded-lg border border-[hsl(var(--ink)/0.25)] bg-[hsl(var(--raised))] px-2 text-base font-bold"
        onFocus={(event) => event.target.select()}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Escape') event.currentTarget.value = title;
          if (event.key === 'Escape' || event.key === 'Enter') event.currentTarget.blur();
        }}
        onBlur={(event) => {
          setEditing(false);
          const name = event.target.value.trim();
          if (name && name !== title) onRename(name);
        }}
      />
    );
  }

  return (
    <h1 className="min-w-0 text-sm font-bold sm:text-base">
      <button
        type="button"
        onClick={() => setEditing(true)}
        className="flex max-w-full items-center gap-1.5 rounded-lg py-1.5 text-left"
        title="Rename"
      >
        <span className="line-clamp-2 min-w-0 break-words leading-tight sm:line-clamp-1">{title}</span>
        <Pencil className="h-3.5 w-3.5 shrink-0 text-[hsl(var(--ink-soft))]" aria-hidden="true" />
        <span className="sr-only">, rename</span>
      </button>
    </h1>
  );
}
