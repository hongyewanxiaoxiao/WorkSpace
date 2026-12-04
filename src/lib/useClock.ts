import { useEffect, useState } from 'react';

/** Tick on clock boundaries while the desktop window is visible. A zero interval rests. */
export function useClock(interval: number) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!interval) return;
    let timer: number;
    const tick = () => {
      clearTimeout(timer);
      if (document.hidden || document.documentElement.dataset.hostHidden === 'true') return;
      const time = Date.now();
      setNow(time);
      timer = window.setTimeout(tick, interval - (time % interval) + 15);
    };
    tick();
    document.addEventListener('visibilitychange', tick);
    window.addEventListener('workbench-visibility', tick);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', tick);
      window.removeEventListener('workbench-visibility', tick);
    };
  }, [interval]);
  return now;
}
