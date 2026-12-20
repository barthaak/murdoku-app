// The playing time of a puzzle: it runs as long as the puzzle is in front of the player. Thinking without touching
// anything is playing too, so there is no limit on that. It stands still
// - while the app is in the background, the screen is locked or another tab is in front (the page is hidden);
// - while another window is in front (the window lost the focus), until the player does something here again.

// Time passes in small steps. A step longer than this means the page was asleep (a frozen app, a closed laptop):
// the phone doesn't always tell that beforehand, so the rest of such a gap is not playing time.
const MAX_STEP = 5000;
const BACK = ['focus', 'pointerdown', 'touchstart', 'keydown']; // (not the mouse just passing over this window)

// add(ms): so much playing time passed; onStop(): the clock stopped (a moment to save)
export function playClock(add, onStop = () => {}) {
  let last = performance.now(); // up to here the time is counted
  let away = false;
  let on = !document.hidden;
  // count the time up to now when the clock was running, then look whether it still is
  const tick = () => {
    const now = performance.now();
    if (on) add(Math.min(now - last, MAX_STEP));
    last = now;
    const was = on;
    on = !document.hidden && !away;
    if (was && !on) onStop();
    return on;
  };
  const back = () => { if (away) { away = false; tick(); } };
  const leave = () => { away = true; tick(); };
  const onVisible = () => { if (!document.hidden) away = false; tick(); };
  for (const e of BACK) addEventListener(e, back, { capture: true, passive: true });
  addEventListener('blur', leave);
  document.addEventListener('visibilitychange', onVisible);
  return {
    tick,
    stop() {
      tick();
      for (const e of BACK) removeEventListener(e, back, { capture: true });
      removeEventListener('blur', leave);
      document.removeEventListener('visibilitychange', onVisible);
    },
  };
}
