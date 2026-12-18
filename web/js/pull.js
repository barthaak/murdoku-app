// Pull down to sync now: a ⟳ follows the finger, past the line it turns until the sync is done. Touch only, and only
// when what the finger is on is scrolled to the top (the page and any scrolling box under the finger).
// skip: a selector for places where a pull must not start (e.g. the puzzle board, where dragging marks squares).
import { h } from './ui.js';
import { syncNow, syncAvailable } from './sync.js';

export function pullToSync(el, { skip = null } = {}) {
  const LINE = 70;
  const ind = h(`<div class="pullsync"><span>⟳</span></div>`);
  el.prepend(ind);
  let y0 = null;
  let dy = 0;
  let from = null;
  const atTop = (node) => {
    if ((document.scrollingElement?.scrollTop || 0) > 0) return false;
    for (let n = node; n && n !== document.body; n = n.parentElement) if (n.scrollTop > 0) return false;
    return true;
  };
  const set = (d, anim) => {
    ind.style.transition = anim ? 'transform .2s, opacity .2s' : 'none';
    ind.style.opacity = d > 8 ? Math.min(1, d / LINE) : 0;
    ind.style.transform = `translate(-50%, ${Math.min(d, LINE * 1.4) - 44}px)`;
    ind.firstChild.style.transform = `rotate(${d * 4}deg)`;
    ind.classList.toggle('ready', d >= LINE);
  };
  el.addEventListener('touchstart', (e) => {
    from = e.target;
    const ok = e.touches.length === 1 && !(skip && e.target.closest?.(skip)) && atTop(from) && syncAvailable() && !ind.classList.contains('busy');
    y0 = ok ? e.touches[0].clientY : null;
    dy = 0;
  }, { passive: true });
  el.addEventListener('touchmove', (e) => {
    if (y0 == null) return;
    if (e.touches.length !== 1) { y0 = null; set(0, true); return; }
    dy = (e.touches[0].clientY - y0) * 0.6; // (a bit slower than the finger)
    if (dy < 0 || !atTop(from)) { y0 = null; set(0, true); return; }
    set(dy, false);
  }, { passive: true });
  const end = () => {
    if (y0 == null) return;
    y0 = null;
    if (dy < LINE) { set(0, true); return; }
    set(LINE, true);
    ind.classList.add('busy');
    syncNow().catch(() => {}).finally(() => { ind.classList.remove('busy'); set(0, true); });
  };
  el.addEventListener('touchend', end);
  el.addEventListener('touchcancel', end);
}
