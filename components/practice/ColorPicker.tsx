import { Moon, Sun, SunMoon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useColorChoice } from '@/lib/colors';

const CHOICES = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'auto', label: 'Auto', icon: SunMoon },
] as const;

/** Light, dark, or auto, which follows the device. */
export function ColorPicker({ onPick }: { onPick?: () => void }) {
  const choice = useColorChoice();

  return (
    <div>
      <div role="group" aria-label="Colors" className="grid grid-cols-3 gap-1 rounded-2xl bg-[hsl(var(--muted))] p-1">
        {CHOICES.map(({ value, label, icon: Icon }) => (
          <button
            key={value}
            type="button"
            aria-pressed={choice === value}
            onClick={() => {
              window.setColors(value);
              onPick?.();
            }}
            className="grid min-h-[56px] place-items-center content-center gap-1 rounded-xl text-sm font-bold text-[hsl(var(--ink-soft))] transition hover:text-[hsl(var(--ink))] aria-pressed:bg-[hsl(var(--primary))] aria-pressed:text-[hsl(var(--primary-foreground))]"
          >
            <Icon className="h-5 w-5" aria-hidden="true" />
            {label}
          </button>
        ))}
      </div>
      <p className="mt-2 px-1 text-xs leading-5 text-[hsl(var(--ink-soft))]">
        Auto follows your phone or computer.
      </p>
    </div>
  );
}

/** The same choice behind one small button, for the header. */
export function ColorMenu() {
  const choice = useColorChoice();
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const current = CHOICES.find((item) => item.value === choice) ?? CHOICES[2];

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div ref={menuRef}>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-label={`Colors: ${current.label}`}
        title="Light or dark colors"
        className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-[hsl(var(--ink)/0.18)] bg-[hsl(var(--raised)/0.45)] transition hover:bg-[hsl(var(--raised))]"
      >
        <current.icon className="h-5 w-5" aria-hidden="true" />
      </button>
      {open && (
        <div className="absolute right-5 top-full mt-2 w-[min(20rem,calc(100%-2.5rem))] rounded-3xl border border-[hsl(var(--ink)/0.12)] bg-[hsl(var(--card))] p-3 shadow-float sm:right-8">
          <ColorPicker
            onPick={() => {
              setOpen(false);
              buttonRef.current?.focus();
            }}
          />
        </div>
      )}
    </div>
  );
}
