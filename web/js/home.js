// The home screen: recently opened puzzles and a folder per chapter.
import { normalizePuzzle } from './model.js';
import { buildBoard, esc } from './board.js';
import { thumbQueue, pruneThumbs } from './thumbs.js';
import { chapterLabel } from './chapters.js';
import { t } from './i18n.js';
import { modal, message, h, formatTime, ic } from './ui.js';
import { pullToSync } from './pull.js';
import {
  saveSettings, saveUserPuzzle, deleteUserPuzzle, newId, currentProgress, isBusy, recentOf, removeFromRecent,
  activeProfile,
} from './storage.js';
import { syncNow, syncMeta, syncAvailable, onSyncState } from './sync.js';
import { root, settings, applySettings, allPuzzles, findPuzzle, chapterList } from './state.js';
import { navDepth, route, go, refresh } from './nav.js';
import { openScan, photoSources } from './scan-screen.js';
import { movePuzzles, pickChapters, editChapter } from './chapter-screens.js';
import { openSettings, openProfiles } from './settings-dialogs.js';

let view = null; // the home screen while it is shown: { look, selecting, back, destroy }

export function showHome() {
  const list = allPuzzles();
  const solvedCount = list.filter((x) => currentProgress(x)?.solved).length;
  root.innerHTML = '';
  const el = h(`<div class="home">
    <header class="h-head">
      <div class="logo big">MUR<span class="o">D</span>OKU <small>${t('appSub')}</small></div>
      <div class="h-right">
        <button class="btn small prof" title="${t('profiles')}">👤 ${esc(activeProfile()?.name || '?')}</button>
        <select class="lang"><option value="nl">Nederlands</option><option value="en">English</option></select>
        <button class="iconbtn dark" title="${t('darkMode')}">🌙</button>
        <button class="iconbtn syncbtn" title="${t('syncNow')}" hidden><span>⟳</span></button>
        <button class="iconbtn settings" title="${t('settings')}">⚙</button>
      </div>
    </header>
    <section class="h-hero">
      <div class="h-buttons">
        <label class="btn primary big">${t('takePhoto')}<input type="file" accept="image/*" capture="environment" hidden class="cam"></label>
        <label class="btn big">${t('uploadPhoto')}<input type="file" accept="image/*" multiple hidden class="upl"></label>
      </div>
      <div class="h-minor">
        <button class="linkbtn chap">📖 ${t('chapters')}</button>
        <details class="h-more"><summary class="linkbtn">⋯ ${t('moreOptions')}</summary>
          <div class="h-more-menu">
            <label class="linkbtn">${t('importJson')}<input type="file" accept=".json,application/json" hidden class="imp"></label>
            <button class="linkbtn newp">${t('newEmpty')}</button>
          </div></details>
      </div>
      <p class="muted">${list.length} ${t(list.length === 1 ? 'puzzle1' : 'puzzles')} · ${solvedCount} ${t('solved')}</p>
    </section>
    <section class="h-list"></section>
  </div>`);
  root.appendChild(el);
  el.querySelector('.lang').value = settings.lang;
  el.querySelector('.lang').addEventListener('change', (e) => { settings.lang = e.target.value; applySettings(); route(); });
  el.querySelector('.dark').addEventListener('click', () => { settings.dark = !settings.dark; applySettings(); });
  el.querySelector('.settings').addEventListener('click', () => openSettings(() => route()));
  // sync button: fetch changes from other devices now; turns while busy, red after a failure
  const sb = el.querySelector('.syncbtn');
  const paintSync = (s) => {
    if (!sb.isConnected) return off();
    sb.hidden = !syncAvailable();
    sb.classList.toggle('busy', s === 'busy');
    sb.classList.toggle('bad', s === 'error');
    const m = syncMeta();
    sb.title = s === 'error' ? t('syncFail', `${m.errorAt ? new Date(m.errorAt).toLocaleTimeString() + ' – ' : ''}${m.error || ''}`) : t('syncNow');
  };
  const off = onSyncState(paintSync);
  paintSync(syncMeta().error ? 'error' : 'ok');
  sb.addEventListener('click', () => syncNow().catch(() => {}));
  pullToSync(el);
  el.querySelector('.prof').addEventListener('click', openProfiles);
  el.querySelector('.chap').addEventListener('click', () => go('#/chapters'));
  // the "more" menu closes when tapping elsewhere
  const more = el.querySelector('.h-more');
  el.addEventListener('click', (e) => { if (more.open && !more.contains(e.target)) more.open = false; });
  const startScan = (files) => { if (files.length) openScan([...files]); };
  photoSources(el, startScan);
  el.querySelector('.imp').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const raw = JSON.parse(await f.text());
      raw.id = raw.id && !findPuzzle(raw.id) ? raw.id : newId(raw.title);
      saveUserPuzzle(raw);
      go(`#/edit/${encodeURIComponent(raw.id)}`);
    } catch (err) {
      message('JSON', err.message);
    }
  });
  el.querySelector('.newp').addEventListener('click', () => {
    const n = 6;
    const raw = {
      format: 1, id: newId('nieuwe puzzel'), title: 'Nieuwe puzzel', lang: settings.lang, rows: n, cols: n,
      regionMap: Array(n).fill('A'.repeat(n)), terrainMap: Array(n).fill('f'.repeat(n)),
      regions: [{ id: 'A', name: 'Kamer', kind: 'room' }], objects: [],
      suspects: Array.from({ length: n }, (_, i) => ({ name: String.fromCharCode(65 + i), gender: 'x', clue: '', constraints: [], victim: i === n - 1 })),
    };
    saveUserPuzzle(raw);
    go(`#/edit/${encodeURIComponent(raw.id)}`);
  });

  const listEl = el.querySelector('.h-list');
  // selecting several puzzles (to move them together): press and hold a card, or the Select button
  const sel = new Set();
  let selecting = false;
  // the bar while selecting: the same actions as a card's ⋯ menu, for all selected puzzles at once, and ✕ to stop
  const selBar = h(`<div class="selbar" hidden>
    <div class="selhead"><button class="btn small selx" title="${t('deselect')}" aria-label="${t('deselect')}">${ic('close')}</button><span class="selcount"></span></div>
    <div class="selacts"><button class="btn small primary selmove">📁 ${t('moveSel')}</button>
      <button class="btn small selunrecent">🕘 ${t('unrecentSel')}</button>
      <button class="btn small seldel">🗑 ${t('delete')}</button></div></div>`);
  el.appendChild(selBar);
  let recentIds = new Set(); // filled in below, once the recent list is known
  const showSel = () => {
    selBar.hidden = !selecting;
    selBar.querySelector('.selcount').textContent = t('selectedN', sel.size);
    selBar.querySelector('.selmove').disabled = !sel.size;
    selBar.querySelector('.seldel').disabled = !sel.size;
    selBar.querySelector('.selunrecent').hidden = ![...sel].some((id) => recentIds.has(id));
    el.classList.toggle('selecting', selecting);
    listEl.querySelectorAll('.pcard').forEach((c) => c.classList.toggle('sel', sel.has(c.dataset.id)));
  };
  // selecting adds a step to the history (same address), so the phone's back button / Esc first ends the selection
  let selStep = false;
  // Ending the selection goes back that step, and the browser would then scroll to where the selection began: not
  // while selecting ('manual', set before the step), only for the other pages (a moment after going back).
  const keepScroll = () => setTimeout(() => { if (!selStep) history.scrollRestoration = 'auto'; }, 300);
  const setSelecting = (on) => {
    if (on && !selecting && !selStep) { history.scrollRestoration = 'manual'; history.pushState({ murdokuSel: 1, murdokuDepth: navDepth }, '', location.href); selStep = true; }
    if (!on && selStep) { selStep = false; history.back(); keepScroll(); }
    selecting = on;
    if (!on) sel.clear();
    showSel();
  };
  // tapping a card while selecting; taking out the last one ends the selection
  const toggleSel = (id) => {
    if (sel.has(id)) sel.delete(id); else sel.add(id);
    if (sel.size) showSel(); else setSelecting(false);
  };
  const onPop = () => { if (selStep) { selStep = false; keepScroll(); if (selecting) { selecting = false; sel.clear(); showSel(); } } };
  const onEsc = (e) => { if (e.key === 'Escape' && selecting && !document.querySelector('.modal-back')) setSelecting(false); };
  addEventListener('popstate', onPop);
  addEventListener('keydown', onEsc);
  selBar.querySelector('.selx').addEventListener('click', () => setSelecting(false));
  const askMove = async (ids) => {
    const first = list.find((x) => x.id === ids[0]);
    const chosen = await pickChapters({ selected: ids.length === 1 ? first?.chapters || [] : [] });
    if (!chosen || chosen === 'auto') return;
    movePuzzles(ids, chosen);
    setSelecting(false);
    refresh();
  };
  // Delete puzzles, all of them the same way: every puzzle is the user's own, also the ones that came with the app.
  // Those stay in the app's files, so deleting one also puts it on the (synced) list of puzzles never to show again.
  const deletePuzzles = (ids) => {
    const raws = ids.map((id) => list.find((x) => x.id === id)).filter(Boolean);
    if (!raws.length) return false;
    const question = raws.length === 1 ? `${raws[0].title || raws[0].id}\n\n${t('confirmDelete')}` : t('confirmManyDelete', raws.length);
    if (!confirm(question)) return false;
    const bundled = raws.filter((r) => r.builtin || r.overridesBuiltin).map((r) => r.id);
    if (bundled.length) {
      settings.hiddenBuiltins = [...new Set([...(settings.hiddenBuiltins || []), ...bundled])];
      settings.hiddenAt = Date.now();
      saveSettings(settings);
    }
    for (const r of raws) deleteUserPuzzle(r.id); // also its progress, scan photos and own changes; tells sync
    setSelecting(false);
    refresh();
    return true;
  };
  selBar.querySelector('.selmove').addEventListener('click', () => askMove([...sel]));
  selBar.querySelector('.seldel').addEventListener('click', () => deletePuzzles([...sel]));
  selBar.querySelector('.selunrecent').addEventListener('click', () => {
    for (const id of sel) if (recentIds.has(id)) removeFromRecent(id);
    setSelecting(false);
    refresh();
  });

  // one card per puzzle; the cards of a folder are made when it opens, their little boards are pictures (thumbs.js)
  const thumbs = thumbQueue((el2, p) => buildBoard(el2, p, { small: true, regionLabel: () => '' }));
  const card = (raw, { inRecent = false } = {}) => {
    const prog = currentProgress(raw);
    const solved = !!prog?.solved;
    const busy = isBusy(prog);
    const p = normalizePuzzle(raw);
    const c = h(`<div class="pcard ${solved ? 'done' : busy ? 'busy' : ''}" data-id="${esc(raw.id)}">
      <div class="pcard-frame"><div class="pcard-board"></div>${solved ? `<span class="pcard-stamp" title="${t('solved')}">✔</span>` : busy ? `<span class="pcard-ribbon">✏️ ${t('inProgress')}</span>` : ''}<span class="pcard-check">✓</span></div>
      <div class="pcard-info"><b style="--word:${Math.max(...String(raw.title || raw.id).split(/[\s-]+/).map((w) => w.length))}">${esc(raw.title || raw.id)}</b>
        <span class="tags"><span class="tag">${p.rows}×${p.cols}</span>
        ${solved ? `<span class="tag ok">✔ ${t('solved')}${prog.elapsed ? ` · ${formatTime(prog.elapsed)}` : ''}</span>` : busy ? `<span class="tag busy">${t('inProgress')}</span>` : ''}</span>
      </div>
      <div class="pcard-actions"><button class="btn small primary play">${solved ? ic('reset') : '▶'} ${t('play')}</button>
        <button class="btn small edit" title="${t('edit')}" aria-label="${t('edit')}">✏️</button>
        <button class="btn small more" title="${t('moreActions')}" aria-label="${t('moreActions')}">⋯</button></div></div>`);
    c.draw = () => {
      if (c.drawn) return;
      c.drawn = true;
      thumbs.add(c.querySelector('.pcard-board'), raw.id, p);
    };
    // the whole card opens the puzzle (or, while selecting, toggles it); the buttons do their own thing
    c.addEventListener('click', (e) => {
      if (e.target.closest('button') || c.justHeld) return;
      if (selecting) { toggleSel(raw.id); return; }
      go(`#/play/${encodeURIComponent(raw.id)}`);
    });
    c.querySelector('.play').addEventListener('click', () => go(`#/play/${encodeURIComponent(raw.id)}`));
    c.querySelector('.edit').addEventListener('click', () => go(`#/edit/${encodeURIComponent(raw.id)}`));
    c.querySelector('.more').addEventListener('click', () => {
      const m = modal(`<div class="modal-head"><h3>${esc(raw.title || raw.id)}</h3><button class="x" data-close>${ic('close')}</button></div>
        <div class="modal-body menu">
          ${inRecent ? `<button class="btn unrecent">🕘 ${t('removeFromRecent')}</button>` : ''}
          <button class="btn mv">📁 ${t('moveTo')}…</button>
          <button class="btn selm">☑ ${t('selectMode')}</button>
          <button class="btn del">🗑 ${t('delete')}</button></div>`);
      m.el.querySelector('.unrecent')?.addEventListener('click', () => { m.close(); removeFromRecent(raw.id); refresh(); });
      m.el.querySelector('.mv').addEventListener('click', () => { m.close(); askMove([raw.id]); });
      m.el.querySelector('.selm').addEventListener('click', () => { m.close(); sel.add(raw.id); setSelecting(true); });
      m.el.querySelector('.del').addEventListener('click', () => { m.close(); deletePuzzles([raw.id]); });
    });
    enableHold(c, raw.id);
    return c;
  };
  const num = (raw) => parseInt(String(raw.title || raw.id).match(/^\s*(\d+)/)?.[1] ?? '9999', 10);
  const byNumber = (a, b) => num(a) - num(b) || String(a.title || a.id).localeCompare(String(b.title || b.id));
  const isSolved = (raw) => !!currentProgress(raw)?.solved;

  // ----- press and hold a card: start selecting with it (or, while selecting, toggle it) -----
  // then tap more cards and move them all at once with the bar's "Move" button
  let press = null; // a finger / mouse button down on a card, not yet held long enough
  const HOLD = 450;
  function enableHold(c, id) {
    c.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.target.closest('button')) return;
      cancelPress();
      press = { c, x: e.clientX, y: e.clientY, timer: setTimeout(() => {
        press = null;
        if (!selecting) { sel.add(id); setSelecting(true); } else toggleSel(id);
        navigator.vibrate?.(30);
        // the click that follows letting go must not open the puzzle or toggle it back
        // (however long the finger stays down)
        c.justHeld = true;
        const released = () => {
          removeEventListener('pointerup', released);
          removeEventListener('pointercancel', released);
          setTimeout(() => { c.justHeld = false; }, 300);
        };
        addEventListener('pointerup', released);
        addEventListener('pointercancel', released);
      }, HOLD) };
    });
    c.addEventListener('contextmenu', (e) => e.preventDefault()); // no browser menu on a long press
    c.addEventListener('dragstart', (e) => e.preventDefault());
  }
  const cancelPress = () => { if (press) clearTimeout(press.timer); press = null; };
  // moving the finger (scrolling) or letting go early is a normal tap / scroll, not a hold
  const onMove = (e) => { if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 10) cancelPress(); };
  document.addEventListener('pointermove', onMove);
  document.addEventListener('pointerup', cancelPress);
  document.addEventListener('pointercancel', cancelPress);
  view = {
    look: homeLook(list),
    selecting: () => selecting,
    back() { if (!selecting) return false; setSelecting(false); return true; },
    destroy() {
      view = null;
      thumbs.stop();
      removeEventListener('popstate', onPop);
      removeEventListener('keydown', onEsc);
      cancelPress();
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', cancelPress);
      document.removeEventListener('pointercancel', cancelPress);
    },
  };

  const recent = recentPuzzles(list);
  // (always there, so the home screen looks the same from the first day; empty at first or after taking them all out)
  listEl.appendChild(h(`<h2 class="h-sec">🕘 ${t('recentOpened')}</h2>`));
  if (recent.length) {
    const grid = h('<div class="h-grid"></div>');
    for (const raw of recent) { const c = card(raw, { inRecent: true }); grid.appendChild(c); c.draw(); }
    recentIds = new Set(recent.map((x) => x.id));
    listEl.appendChild(grid);
  } else listEl.appendChild(h(`<p class="h-empty muted">${t(list.length ? 'recentNoneYet' : 'recentNone')}</p>`));

  // the rest in one folder per chapter (in the book's order), then mixed chapters, then puzzles without a chapter;
  // every chapter that is in use for scanning gets a folder, also an empty one, so puzzles can be moved into it
  const chs = chapterList();
  const chOf = (id) => chs.find((c) => c.id === id);
  const groups = new Map(chs.filter((c) => !c.off).map((c) => [c.id, []]));
  for (const raw of list) {
    const ids = (raw.chapters || []).filter(Boolean);
    const key = ids.length === 1 ? ids[0] : ids.length > 1 ? '#mixed' : '#none';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(raw);
  }
  const order = (k) => (k === '#mixed' ? 1e6 : k === '#none' ? 2e6 : chOf(k)?.number ?? 9e5);
  const openSet = new Set(JSON.parse(localStorage.getItem('murdoku.ui.folders') || '[]'));
  // a first visit (nothing opened yet, no folder ever opened or closed): the first folder with puzzles is open, so
  // the example puzzle (or the first chapter) is in sight instead of behind a closed folder
  if (!recent.length && localStorage.getItem('murdoku.ui.folders') == null) {
    const first = list.find(Boolean);
    const ids = (first?.chapters || []).filter(Boolean);
    if (first) openSet.add(ids.length === 1 ? ids[0] : ids.length > 1 ? '#mixed' : '#none');
  }
  const saveOpen = () => localStorage.setItem('murdoku.ui.folders', JSON.stringify([...openSet]));
  const secHead = h(`<div class="h-sechead"><h2 class="h-sec">📚 ${t('chapterFolders')}</h2>
    <button class="btn small selbtn">☑ ${t('selectMode')}</button><button class="btn small newch">＋ ${t('newChapter')}</button></div>`);
  listEl.appendChild(secHead);
  secHead.querySelector('.selbtn').addEventListener('click', () => setSelecting(!selecting));
  secHead.querySelector('.newch').addEventListener('click', async () => { if (await editChapter()) refresh(); });
  listEl.appendChild(h(`<p class="muted drag-tip">${t('dragHint')}</p>`));
  for (const key of [...groups.keys()].sort((a, b) => order(a) - order(b))) {
    const items = groups.get(key).sort(byNumber);
    const done = items.filter(isSolved).length;
    const busyN = items.filter((x) => isBusy(currentProgress(x))).length;
    const ch = chOf(key);
    const name = key === '#mixed' ? t('mixedChapters') : key === '#none' ? t('noChapter') : ch ? chapterLabel(ch) : key;
    const pct = items.length ? Math.round((done / items.length) * 100) : 0;
    const complete = items.length && done === items.length;
    const folder = h(`<details class="folder ${complete ? 'all-done' : ''} ${items.length ? '' : 'empty'}">
      <summary><span class="f-icon">📁</span><span class="f-name">${esc(name)}${ch?.ruleName ? `<small>${esc(ch.ruleName)}</small>` : ''}</span>
        <span class="f-count">${busyN ? `<span class="f-busy">${t('inProgress')} ${busyN}</span> · ` : ''}${complete ? '✔ ' : ''}${done}/${items.length}</span>
        ${ch ? `<button class="iconbtn f-edit" title="${t('chapterEdit')}" aria-label="${t('chapterEdit')}">✏️</button>` : ''}
        <span class="f-bar"><i style="width:${pct}%"></i><b style="width:${items.length ? Math.round((busyN / items.length) * 100) : 0}%"></b></span></summary>
      <div class="h-grid"></div></details>`);
    folder.dataset.key = key;
    const grid = folder.querySelector('.h-grid');
    if (!items.length) grid.appendChild(h(`<p class="muted f-empty">${t('emptyFolder')}</p>`));
    let filled = false;
    const fill = () => {
      if (filled) return;
      filled = true;
      for (const raw of items) { const c = card(raw); c.classList.toggle('sel', sel.has(raw.id)); grid.appendChild(c); c.draw(); }
    };
    folder.querySelector('.f-edit')?.addEventListener('click', async (e) => {
      e.preventDefault();
      if (await editChapter(ch)) refresh();
    });
    folder.addEventListener('toggle', () => {
      folder.querySelector('.f-icon').textContent = folder.open ? '📂' : '📁';
      if (folder.open) { openSet.add(key); fill(); } else openSet.delete(key);
      saveOpen();
    });
    if (openSet.has(key)) { fill(); folder.open = true; }
    listEl.appendChild(folder);
  }
  pruneThumbs(list.map((x) => x.id));
  return view;
}


// The home screen after a sync. Another device that is playing sends something every few seconds, so: only redraw when
// something on it looks different now, not under a finger, a rolling page, a selection or an open window (it waits for
// those), and keep in place what the player is looking at, also when the rows above it grew.
let homeStale = null; // { force, timer }: a redraw that is waiting
let touching = 0; // since when a finger is down (0: none; one that was never seen lifting stops counting)
let scrolledAt = 0;
addEventListener('touchstart', () => { touching = Date.now(); }, { passive: true, capture: true });
for (const ev of ['touchend', 'touchcancel']) addEventListener(ev, (e) => { if (!e.touches.length) touching = 0; }, { passive: true, capture: true });
addEventListener('scroll', () => { scrolledAt = Date.now(); }, { passive: true });
export function syncHome(force) {
  clearTimeout(homeStale?.timer);
  homeStale = { force: force || !!homeStale?.force };
  if (!view?.look) { homeStale = null; return; } // (another page by now: home is drawn anew when it opens)
  if (Date.now() - touching < 10000 || Date.now() - scrolledAt < 400 || view.selecting() || document.querySelector('.modal-back')) {
    homeStale.timer = setTimeout(() => syncHome(false), 400);
    return;
  }
  const redraw = homeStale.force || view.look !== homeLook(allPuzzles());
  homeStale = null;
  if (!redraw) return;
  // the first folder or puzzle in a folder that is (partly) in view: that one stays where it is
  const at = [...root.querySelectorAll('.folder > summary, .folder[open] .pcard')].find((x) => x.getBoundingClientRect().bottom > 0);
  const inView = at && at.getBoundingClientRect().top < innerHeight / 2 && scrollY > 0;
  const was = inView && { folder: at.closest('.folder').dataset.key, id: at.dataset.id, top: at.getBoundingClientRect().top };
  refresh();
  if (!was) return;
  const folder = [...root.querySelectorAll('.folder')].find((x) => x.dataset.key === was.folder);
  const now = was.id ? [...(folder?.querySelectorAll('.pcard') || [])].find((x) => x.dataset.id === was.id) : folder?.querySelector('summary');
  if (now) scrollBy(0, now.getBoundingClientRect().top - was.top);
}
// everything on the home screen that a sync can change, except how the puzzles themselves look
const homeLook = (list) => JSON.stringify([activeProfile()?.name, chapterList().map((c) => [c.id, c.title, c.number, c.ruleName, c.off]), recentPuzzles(list).map((x) => x.id),
  list.map((x) => { const g = currentProgress(x); return [x.id, x.chapters, g?.solved ? g.elapsed || 1 : isBusy(g)]; })]);
// recently opened (8), the same on every device (synced): newest first by the last open or the last move,
// whichever is later; one taken out by hand stays out until it is opened or played again
const RECENT = 8;
function recentPuzzles(list) {
  const rec = recentOf();
  const lastUse = (x) => Math.max(rec[x.id]?.opened || 0, currentProgress(x)?.updatedAt || 0);
  return list
    .filter((x) => lastUse(x) > (rec[x.id]?.hidden || 0))
    .sort((a, b) => lastUse(b) - lastUse(a))
    .slice(0, RECENT);
}
