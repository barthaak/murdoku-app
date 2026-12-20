// The playing time of a puzzle: it runs only while the player is really at it. It stands still
// - while the app is in the background, the screen is locked or another tab is in front (the page is hidden);
// - while another window is in front (the window lost the focus), until the player does something here again;
// - after a while without any touch, mouse movement or key: thinking counts, walking away doesn't.
export const IDLE_MS = 2 * 60 * 1000;
// Time passes in small steps. A step longer than this means the page was asleep (a frozen app, a closed laptop):
// the phone doesn't always tell that beforehand, so the rest of such a gap is not playing time.
const MAX_STEP = 5000;
const ACTIVITY = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'];

// add(ms): so much playing time passed; onStop(): the clock stopped (a moment to save)
export function playClock(add, onStop = () => {}) {
  const now = () => performance.now();
  let last = now(); // up to here the time is counted
  let active = now(); // the last sign of the player
  let away = false;
  let was = false;
  const running = () => !document.hidden && !away && now() - active < IDLE_MS;
  // count the time up to now, by how things stood until now (so call it before anything changes)
  const tick = () => {
    const t = now();
    const until = Math.min(t, active + IDLE_MS);
    if (!document.hidden && !away && until > last) add(Math.min(until - last, MAX_STEP));
    last = t;
    const on = running();
    if (was && !on) onStop();
    was = on;
    return on;
  };
  const sign = (e) => {
    if (document.hidden) return;
    // (the mouse passing over this window on its way to another one is no playing)
    if (away && (e.type === 'pointermove' || e.type === 'wheel')) return;
    if (!running()) { tick(); away = false; last = now(); }
    active = now();
    was = true;
  };
  const leave = () => { tick(); away = true; tick(); };
  const onVisible = () => {
    if (document.hidden) {
      // (the page is hidden by now, but until this moment it was not)
      const until = Math.min(now(), active + IDLE_MS);
      if (!away && until > last) add(Math.min(until - last, MAX_STEP));
      last = now();
      if (was) onStop();
      was = false;
    } else { last = now(); away = false; active = last; was = true; }
  };
  for (const e of ACTIVITY) addEventListener(e, sign, { capture: true, passive: true });
  addEventListener('focus', sign);
  addEventListener('blur', leave);
  document.addEventListener('visibilitychange', onVisible);
  return {
    tick,
    stop() {
      tick();
      for (const e of ACTIVITY) removeEventListener(e, sign, { capture: true });
      removeEventListener('focus', sign);
      removeEventListener('blur', leave);
      document.removeEventListener('visibilitychange', onVisible);
    },
  };
}
