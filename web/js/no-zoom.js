// iPhone/iPad: no zooming in by tapping. Safari zooms in on a second quick tap (double-tap zoom) wherever an element's
// touch-action is not exactly "manipulation" (the board has its own), and sometimes even then. A quick second tap
// at the same spot has its touchend cancelled, which stops the zoom, and gets its click (and double click) back
// from here. Pinching to zoom stays possible; text fields keep Safari's own handling (selecting a word).
const QUICK = 400; // ms between the two taps
const NEAR = 40; // px between the two taps
const STILL = 10; // px a finger may move and still tap

export function noTapZoom(win = window) {
  const doc = win.document;
  const ios = /iPhone|iPad|iPod/.test(win.navigator.userAgent)
    || (/Macintosh/.test(win.navigator.userAgent) && win.navigator.maxTouchPoints > 1); // iPadOS says it is a Mac
  if (!ios) return false;
  let start = null;
  let last = { at: -1e9, x: 0, y: 0 };
  doc.addEventListener('touchstart', (e) => {
    const t = e.touches[0];
    start = e.touches.length === 1 ? { x: t.clientX, y: t.clientY } : null;
  }, { passive: true, capture: true });
  doc.addEventListener('touchend', (e) => {
    const t = e.changedTouches[0];
    if (!t || e.touches.length || !start || Math.hypot(t.clientX - start.x, t.clientY - start.y) > STILL) { start = null; return; }
    const quick = e.timeStamp - last.at < QUICK && Math.hypot(t.clientX - last.x, t.clientY - last.y) < NEAR;
    last = { at: e.timeStamp, x: t.clientX, y: t.clientY };
    start = null;
    const el = e.target instanceof win.Element ? e.target : e.target?.parentElement;
    if (!quick || !el || el.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]')) return;
    e.preventDefault();
    const at = { bubbles: true, cancelable: true, view: doc.defaultView, clientX: t.clientX, clientY: t.clientY, screenX: t.screenX, screenY: t.screenY };
    el.dispatchEvent(new win.MouseEvent('click', { ...at, detail: 2 }));
    el.dispatchEvent(new win.MouseEvent('dblclick', { ...at, detail: 2 }));
  }, { passive: false, capture: true });
  return true;
}
