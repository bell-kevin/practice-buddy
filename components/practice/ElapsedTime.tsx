import { useEffect, useState } from 'react';

function clock(milliseconds: number) {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));
  const two = (value: number) => String(value).padStart(2, '0');
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  return `${hours ? `${hours}:${two(minutes)}` : minutes}:${two(seconds % 60)}`;
}

/**
 * How long it has been since `since`. It goes by the device's clock instead of
 * counting ticks, because a phone stops those while its screen is dark.
 */
export default function ElapsedTime({ since }: { since: number }) {
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    const update = () => setNow(Date.now());
    const timer = window.setInterval(update, 1000);
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);

  return (
    <p role="timer" className="mt-4 text-base font-semibold tabular-nums">
      Time so far: {clock(now - since)}
    </p>
  );
}
