/**
 * Keeps the screen from going dark by itself until the returned function is
 * called. A dark screen pauses the page on most phones. The browser drops its
 * promise whenever the page is hidden, so it is asked again on every return.
 */
export function stayAwake(): () => void {
  let done = false;
  let lock: WakeLockSentinel | null = null;
  let stopVideo: (() => void) | null = null;

  const hold = async () => {
    if (done || document.hidden) return;
    try {
      lock = await navigator.wakeLock.request('screen');
      if (done) void lock.release();
    } catch {
      // Not offered or not allowed here. A playing video has the same effect.
      if (!done) stopVideo ??= playSilentVideo();
    }
  };

  document.addEventListener('visibilitychange', hold);
  void hold();

  return () => {
    done = true;
    document.removeEventListener('visibilitychange', hold);
    void lock?.release();
    stopVideo?.();
  };
}

function playSilentVideo(): () => void {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 16;
  const context = canvas.getContext('2d');
  if (!context || !canvas.captureStream) return () => {};

  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.srcObject = canvas.captureStream(1);
  const frames = window.setInterval(() => context.fillRect(0, 0, 16, 16), 1000);
  void video.play().catch(() => {});

  return () => {
    window.clearInterval(frames);
    video.pause();
    video.srcObject = null;
  };
}
