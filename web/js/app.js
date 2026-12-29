import { normalizePuzzle } from './model.js';
import { buildBoard, esc } from './board.js';
import { thumbQueue, pruneThumbs } from './thumbs.js';
import { mountGame } from './game.js';
import { mountEditor } from './editor.js';
import { prepareImage, scanPuzzle, recheckPuzzle, imageFromDataUrl, testApiKey, scanChapter, maxScanCost, appScanFiles, appScanPrompt, checkAppAnswer, finishAppScan, repairText, appChapterPrompt, appChapterFiles, chapterFromText, maxChapterCost } from './scanner.js';
import { allChapters, applyChapters, generalRules, setBookChapters, chapterLabel, newChapterId } from './chapters.js';
import { t, setLang, getLang } from './i18n.js';
import { downloadFiles, modal, message, h, toast, formatTime, ic } from './ui.js';
import { pullToSync } from './pull.js';
import { noTapZoom } from './no-zoom.js';
import {
  loadSettings, saveSettings, loadUserPuzzles, saveUserPuzzle, deleteUserPuzzle, loadBuiltinPuzzles, isOutdatedCopy, loadBookChapters, newId,
  saveScanImages, loadScanImages, clearProgress, notifyChange, loadUserChapters, saveUserChapter, deleteUserChapter,
  currentProgress, isBusy, markOpened, recentOf, removeFromRecent, loadPlacements, setPlacement, clearPlacement, profileList, activeProfile, setActiveProfile, saveProfile, newProfile, deleteProfile,
  profileChosen, deviceHasProgress,
} from './storage.js';
import { startAutoSync, syncNow, syncMeta, resetSync, hostSyncs, hostCheck, syncAvailable, onSyncState } from './sync.js';
import { pickExample, GENERAL_EXAMPLE } from './scan-example.js';
import { analyseAsync } from './analysis.js';

noTapZoom(); // iPhone/iPad (Safari or the home-screen app): tapping never zooms in
const root = document.getElementById('app');
let settings = loadSettings();
let builtins = [];
let current = null; // mounted view with destroy()

function applySettings() {
  setLang(settings.lang);
  document.body.classList.toggle('dark', !!settings.dark);
  saveSettings(settings);
}

function allPuzzles() {
  const user = loadUserPuzzles();
  const map = new Map();
  const hidden = new Set(settings.hiddenBuiltins || []);
  for (const b of builtins) if (!hidden.has(b.id)) map.set(b.id, b);
  for (const u of Object.values(user)) {
    const bundled = builtins.find((b) => b.id === u.id);
    if (map.has(u.id) && isOutdatedCopy(u, bundled)) continue;
    map.set(u.id, { ...u, builtin: false, overridesBuiltin: !!bundled });
  }
  // the chapter folder the user moved a puzzle to (its rules come with it)
  const places = loadPlacements();
  for (const [id, pl] of Object.entries(places)) if (map.has(id)) map.set(id, { ...map.get(id), chapters: pl.chapters });
  return [...map.values()];
}
// a puzzle always gets the current version of its chapters' rules (a chapter may have been rescanned since)
const findPuzzle = (id) => {
  const raw = allPuzzles().find((x) => x.id === id);
  return raw && raw.chapters?.length ? applyChapters(JSON.parse(JSON.stringify(raw)), chapterList(), { keepUnknown: true }) : raw;
};

// The worked example a scan shows Claude (see scan-example.js): a checked puzzle of the chosen chapter(s), else the
// general one. A puzzle the player scanned counts once it loads and has exactly one solution.
async function scanExample(chosen, exclude = null) {
  const verified = async (raw) => {
    const q = normalizePuzzle(applyChapters(JSON.parse(JSON.stringify(raw)), chapterList(), { keepUnknown: true }));
    if (q._errors.length) return false;
    const a = await Promise.race([analyseAsync(q), new Promise((r) => setTimeout(() => r(null), 8000))]);
    return !!a?.uniquePositions;
  };
  try {
    return (await pickExample(allPuzzles(), chosen, { exclude, verified })).raw;
  } catch (e) {
    console.warn('scan example', e);
    return null; // (the scanner then uses the general example)
  }
}

function unmount() {
  current?.destroy?.();
  current = null;
  window.scrollTo(0, 0);
}

// ---------------- routing ----------------
// How many screens deep we are inside the app, kept in each history entry: the phone's back button goes back
// through them like the browser's back button does, and only leaves the app from the home screen.
let navDepth = -1;
function trackDepth() {
  const st = history.state || {};
  if (typeof st.murdokuDepth !== 'number') history.replaceState({ ...st, murdokuDepth: navDepth + 1 }, '');
  navDepth = history.state.murdokuDepth;
}
// Called by the Android app on the phone's back button. Returns 'exit' to let Android leave the app.
window.murdokuBack = () => {
  const open = [...document.querySelectorAll('.modal-back')].pop();
  if (open) { (open.querySelector('.x[data-close]') || open.querySelector('[data-close]'))?.click(); return 'handled'; }
  const [, view] = location.hash.split('/');
  if (current?.back?.()) return 'handled'; // the page handled it itself (home: end the selection)
  if (!view) return 'exit';
  current?.beforeBack?.();
  if (navDepth > 0) history.back();
  else location.replace('#/'); // opened straight on this page: back goes home
  return 'handled';
};

function route() {
  trackDepth();
  const [, view, id] = location.hash.split('/');
  unmount();
  if (view === 'play' && findPuzzle(decodeURIComponent(id))) return showGame(decodeURIComponent(id));
  if (view === 'edit' && findPuzzle(decodeURIComponent(id))) return showEditor(decodeURIComponent(id));
  if (view === 'scan') return showScan();
  if (view === 'chapters') return showChapters();
  return showHome();
}
const go = (hash) => { if (location.hash === hash) route(); else location.hash = hash; };
// redraw the current page without jumping back to the top (after moving puzzles between folders)
const refresh = () => { const y = scrollY; route(); scrollTo(0, y); };

// The home screen after a sync. Another device that is playing sends something every few seconds, so: only redraw when
// something on it looks different now, not under a finger, a rolling page, a selection or an open window (it waits for
// those), and keep in place what the player is looking at, also when the rows above it grew.
let homeStale = null; // { force, timer }: a redraw that is waiting
let touching = 0; // since when a finger is down (0: none; one that was never seen lifting stops counting)
let scrolledAt = 0;
addEventListener('touchstart', () => { touching = Date.now(); }, { passive: true, capture: true });
for (const ev of ['touchend', 'touchcancel']) addEventListener(ev, (e) => { if (!e.touches.length) touching = 0; }, { passive: true, capture: true });
addEventListener('scroll', () => { scrolledAt = Date.now(); }, { passive: true });
function syncHome(force) {
  clearTimeout(homeStale?.timer);
  homeStale = { force: force || !!homeStale?.force };
  if (!current?.look) { homeStale = null; return; } // (another page by now: home is drawn anew when it opens)
  if (Date.now() - touching < 10000 || Date.now() - scrolledAt < 400 || current.selecting() || document.querySelector('.modal-back')) {
    homeStale.timer = setTimeout(() => syncHome(false), 400);
    return;
  }
  const redraw = homeStale.force || current.look !== homeLook(allPuzzles());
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

// ---------------- home ----------------
function showHome() {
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
  const startScan = (files) => { if (files.length) { pendingFiles = [...files]; go('#/scan'); } };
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
      <div class="pcard-info"><b>${esc(raw.title || raw.id)}</b>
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
  current = { look: homeLook(list), selecting: () => selecting, back() { if (!selecting) return false; setSelecting(false); return true; }, destroy() {
    thumbs.stop();
    removeEventListener('popstate', onPop);
    removeEventListener('keydown', onEsc);
    cancelPress();
    document.removeEventListener('pointermove', onMove);
    document.removeEventListener('pointerup', cancelPress);
    document.removeEventListener('pointercancel', cancelPress);
  } };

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
}

// ---------------- game / editor ----------------
function showGame(id) {
  markOpened(id);
  const p = normalizePuzzle(findPuzzle(id));
  current = mountGame(root, p, {
    settings,
    onBack: () => { saveSettings(settings); go('#/'); },
    onEdit: () => go(`#/edit/${encodeURIComponent(id)}`),
    onAiCheck: () => aiCheck(id, findPuzzle(id), () => showGame(id)),
    onSolved: () => saveSettings(settings),
    chapters: chapterList(),
    // the chapter folder, shown in the header: tap to move the puzzle
    onChapter: async () => {
      const chosen = await pickChapters({ selected: p.chapters || [] });
      if (!chosen || chosen === 'auto') return;
      movePuzzles([id], chosen);
      unmount();
      showGame(id);
    },
  });
  saveSettings(settings);
}

// right after a scan the editor first says what the scanner could not place (an unknown theme)
let scanMessage = null;
function takeScanMessage(id) {
  const m = scanMessage && scanMessage.id === id ? scanMessage.msg : null;
  scanMessage = null;
  return m;
}

function showEditor(id, initialMessage) {
  markOpened(id);
  const raw = findPuzzle(id);
  current = mountEditor(root, raw, {
    initialMessage: initialMessage || takeScanMessage(id),
    chapters: chapterList(),
    pickChapters: async (selected) => {
      const ids = await pickChapters({ selected, okLabel: t('ok') });
      return ids && ids !== 'auto' ? { ids, chapters: chapterList() } : null;
    },
    onBack: () => go('#/'),
    // the saved puzzle itself now says which chapters it belongs to
    onSave: (cp) => { const { builtin, overridesBuiltin, ...rest } = cp; void builtin; void overridesBuiltin; saveUserPuzzle({ ...rest, id }); clearPlacement(id); },
    onPlay: () => go(`#/play/${encodeURIComponent(id)}`),
    onAiCheck: (cp) => aiCheck(id, cp, () => showEditor(id)),
  });
}

// Progress dialog for a Claude call: phase, characters, elapsed time, a stop button; keeps the screen on.
function progressModal(title) {
  const ctrl = new AbortController();
  const m = modal(`<div class="modal-body center"><div class="spinner"></div><h3>${title}</h3><p class="muted">${t('scanningSub')}</p>
    <p class="prog"><b class="phase">${t('phaseWait')}</b><br><span class="muted detail"></span></p>
    <p class="muted elapsed">0:00</p></div>
    <div class="modal-foot"><button class="btn stop">■ ${t('stop')}</button></div>`, { sticky: true });
  const phaseEl = m.el.querySelector('.phase');
  const detailEl = m.el.querySelector('.detail');
  const elapsedEl = m.el.querySelector('.elapsed');
  const t0 = Date.now();
  const timer = setInterval(() => { elapsedEl.textContent = formatTime(Date.now() - t0); }, 1000);
  let wake = null;
  navigator.wakeLock?.request('screen').then((l) => { wake = l; }).catch(() => {});
  const res = {
    cancelled: false,
    cost: null,
    // what the scan cost, for a toast afterwards
    costText() { return res.cost ? t('scanCost', `$${res.cost.usd.toFixed(2)}`, Math.round(res.cost.output / 1000)) : ''; },
    opts: {
      onCost: (c) => { res.cost = c; },
      apiKey: settings.apiKey,
      model: settings.model,
      effort: settings.scanEffort || 'medium',
      // the chapters the scanner may recognise (their rules are added to the puzzle)
      chapters: chapterList().filter((c) => !c.off),
      signal: ctrl.signal,
      onProgress: ({ round, phase, thinking, text }) => {
        phaseEl.textContent = (round ? `${t('checkRound', round)} · ` : '') + t(phase === 'thinking' ? 'phaseThinking' : phase === 'writing' ? 'phaseWriting' : 'phaseWait');
        detailEl.textContent = phase === 'writing' ? t('charsWritten', text) : phase === 'thinking' ? t('charsThought', thinking) : '';
      },
    },
    close() {
      clearInterval(timer);
      wake?.release().catch(() => {});
      m.close();
    },
  };
  m.el.querySelector('.stop').addEventListener('click', () => { res.cancelled = true; ctrl.abort(); });
  return res;
}

const scanError = (e) => (e.name === 'AbortError' || /abort/i.test(e.message || '') ? t('stopped')
  : !e.status && /fetch|network|connection/i.test(e.message || '') ? t('netError')
  : e.status === 401 ? 'API-sleutel ongeldig (401). Controleer de sleutel bij Instellingen.'
  : e.status === 429 ? 'Te veel verzoeken (429). Probeer het zo opnieuw.'
  : e.message || String(e));

// Let Claude re-check a (hand-corrected) puzzle against its photo(s).
async function aiCheck(id, cp, after) {
  const images = [];
  for (const url of await loadScanImages(id)) {
    try { images.push(await imageFromDataUrl(url)); } catch { /* skip broken image */ }
  }
  const m = modal(`<div class="modal-head"><h3>🤖 ${t('aiCheck')}</h3><button class="x" data-close>${ic('close')}</button></div>
    <div class="modal-body"><p>${t('aiCheckText')}</p><div class="thumbs"></div>
      <label class="btn">🖼️ ${t('aiAddPhoto')}<input type="file" accept="image/*" multiple hidden class="upl"></label>
      <p class="muted nophoto">${t('aiCheckNoPhoto')}</p></div>
    <div class="modal-foot"><button class="btn" data-close>${t('cancel')}</button><button class="btn primary go">🤖 ${t('aiCheckGo')}</button></div>`);
  const thumbs = m.el.querySelector('.thumbs');
  const goBtn = m.el.querySelector('.go');
  const draw = () => {
    thumbs.innerHTML = '';
    images.forEach((img) => {
      const tEl = h(`<div class="thumb"><img src="${img.dataUrl}"><button class="iconbtn rm">${ic('close')}</button></div>`);
      tEl.querySelector('.rm').addEventListener('click', () => { images.splice(images.indexOf(img), 1); draw(); });
      thumbs.appendChild(tEl);
    });
    goBtn.disabled = !images.length;
    m.el.querySelector('.nophoto').hidden = !!images.length;
  };
  photoSources(m.el, async (files) => {
    for (const f of files) {
      try { images.push(await prepareImage(f)); } catch (err) { toast(err.message); }
    }
    draw();
  });
  draw();
  goBtn.addEventListener('click', async () => {
    if (!settings.apiKey) { m.close(); requireKey(); return; }
    m.close();
    const w = progressModal(t('aiChecking'));
    try {
      // the puzzle's chapters count as known: Claude only checks that they fit
      const chosen = cp.chapters?.length ? cp.chapters : null;
      const fixed = await recheckPuzzle(images, cp, { ...w.opts, chosenChapters: chosen, example: await scanExample(chosen, id) });
      const { builtin, overridesBuiltin, ...rest } = fixed;
      void builtin; void overridesBuiltin;
      const sameGrid = JSON.stringify([cp.rows, cp.cols, cp.regionMap, (cp.suspects || []).map((s) => s.name)])
        === JSON.stringify([rest.rows, rest.cols, rest.regionMap, (rest.suspects || []).map((s) => s.name)]);
      saveUserPuzzle({ ...rest, id, format: 1 });
      if (!sameGrid) clearProgress(id);
      await saveScanImages(id, images.map((i) => i.dataUrl)).catch(() => {});
      w.close();
      unmount();
      after();
      toast(`🤖 ${t('aiCheckDone')} ${w.costText()}`, 7000);
    } catch (e) {
      w.close();
      console.error(e);
      if (!w.cancelled) message(t('scanFailed'), scanError(e));
    }
  });
}

// ---------------- scan ----------------
let pendingFiles = [];
function showScan() {
  const images = [];
  root.innerHTML = '';
  const el = h(`<div class="scan">
    <header class="g-head"><button class="iconbtn back">${ic('back')}</button><div class="logo">MUR<span class="o">D</span>OKU <small>${t('appSub')}</small></div></header>
    <section class="scan-body">
      <h2>${t('scanTitle')}</h2>
      <p class="muted">${t('scanHint')}</p>
      <div class="thumbs"></div>
      <div class="h-buttons">
        <label class="btn">${t('takePhoto')}<input type="file" accept="image/*" capture="environment" hidden class="cam"></label>
        <label class="btn">${t('scanAnother')}<input type="file" accept="image/*" multiple hidden class="upl"></label>
        <button class="btn primary big go" disabled>🔍 ${t('analyseBtn')}</button>
      </div>
    </section></div>`);
  root.appendChild(el);
  el.querySelector('.back').addEventListener('click', () => go('#/'));
  const thumbs = el.querySelector('.thumbs');
  const goBtn = el.querySelector('.go');
  const add = async (files) => {
    for (const f of files) {
      try {
        const img = await prepareImage(f);
        images.push(img);
        const tEl = h(`<div class="thumb"><img src="${img.dataUrl}"><button class="iconbtn rm">${ic('close')}</button></div>`);
        tEl.querySelector('.rm').addEventListener('click', () => { images.splice(images.indexOf(img), 1); tEl.remove(); goBtn.disabled = !images.length; });
        thumbs.appendChild(tEl);
      } catch (e) {
        toast(e.message);
      }
    }
    goBtn.disabled = !images.length;
  };
  photoSources(el, add);
  scanAdd = (files) => { if (el.isConnected) add(files); else { scanAdd = null; pendingFiles = files; go('#/scan'); } };
  if (pendingFiles.length) { add(pendingFiles); pendingFiles = []; }

  // first ask which chapter it is: a known chapter makes the scan more focused (and the AI checks it quickly).
  // Resolves to the chosen ids, null (let the AI decide) or undefined (cancelled).
  const askChapter = async (okLabel) => {
    const valid = (ids) => (ids || []).filter((id) => chapterList().some((c) => c.id === id));
    // no chapters at all (no puzzle repo, none made yet): nothing to choose from, Claude reads the page as it is
    if (!chapterList().some((c) => !c.off)) return null;
    const answer = await pickChapters({
      title: t('scanChapterQ'), sub: t('scanChapterSub'), selected: valid(settings.lastScanChapters),
      okLabel, autoLabel: t('scanAuto'),
    });
    if (!answer) return undefined;
    const chosen = answer === 'auto' ? null : answer;
    settings.lastScanChapters = chosen || [];
    saveSettings(settings);
    return chosen;
  };
  // the free route; its dialog can go back to the chapter choice
  const startFree = async () => {
    const chosen = await askChapter(`${t('freeNext')} ${ic('next')}`);
    if (chosen !== undefined) appScan(images, chosen, startFree);
  };
  goBtn.addEventListener('click', async () => {
    // via the Claude app (free, the default) or the API (paid, automatic): asked until the choice is remembered
    const via = settings.scanMethod === 'app' || settings.scanMethod === 'api' ? settings.scanMethod : await askScanMethod(images);
    if (!via) return;
    if (via === 'app') { startFree(); return; }
    if (!requireKey(startFree)) return;
    const chosen = await askChapter(`🔍 ${t('scanGo')}`);
    if (chosen === undefined) return;
    const m = progressModal(t('scanning'));
    try {
      const all = chapterList();
      const opts = { ...m.opts, chapters: all.filter((c) => !c.off || chosen?.includes(c.id)), chosenChapters: chosen, example: await scanExample(chosen) };
      const raw = await scanPuzzle(images, opts);
      m.close();
      await storeScan(raw, chosen, images);
      if (m.cost) toast(m.costText(), 7000);
    } catch (e) {
      m.close();
      console.error(e);
      if (!m.cancelled) message(t('scanFailed'), scanError(e));
    }
  });
}

// A scanned puzzle saved as the user's own (under a name the user confirms), its photos kept for the AI check,
// and opened in the editor.
async function storeScan(raw, chosen, images) {
  const all = chapterList();
  raw.title = await askTitle(raw.title);
  raw.id = newId(raw.title);
  const msgs = [];
  if (chosen) {
    if (raw.chapterCheck) {
      msgs.push(t('chapterMismatch', chosen.map((id) => chapterLabel(all.find((c) => c.id === id))).join(' + '), raw.chapterCheck));
    } else if (JSON.stringify([...(raw.chapters || [])].sort()) !== JSON.stringify([...chosen].sort())) {
      // no objection from the AI: the user's choice wins
      raw.chapters = chosen;
      applyChapters(raw, all);
    }
  }
  delete raw.chapterCheck;
  if (raw.unknownTheme) msgs.push(t('themeUnknown', raw.unknownTheme));
  if (msgs.length) scanMessage = { id: raw.id, msg: { text: msgs.join(' '), kind: 'warn' } };
  raw.format = 1;
  saveUserPuzzle(raw);
  await saveScanImages(raw.id, images.map((i) => i.dataUrl)).catch(() => {});
  location.hash = `#/edit/${encodeURIComponent(raw.id)}`;
}

// How to analyse: through the Claude app (free with a Claude subscription; the default) or the API (paid per scan,
// automatic), with what an API scan can cost at most. "Remember" (on by default) stores the choice, which can be
// changed in the settings. Resolves to 'app', 'api' or null (cancelled).
function apiCostText(images) {
  const imageCount = images ? images.length + images.filter((i) => i.board).length : 2;
  return `$${maxScanCost({ model: settings.model, effort: settings.scanEffort, imageCount }).toFixed(2)}`;
}
function askScanMethod(images, cost = apiCostText(images)) {
  return new Promise((resolve) => {
    let result = null;
    const pick = settings.scanMethod === 'api' ? 'api' : 'app';
    const m = modal(`<div class="modal-head"><h3>🔍 ${t('viaTitle')}</h3><button class="x" data-close>${ic('close')}</button></div>
      <div class="modal-body via-pick">
        <label class="chk opt"><input type="radio" name="via" value="app" ${pick === 'app' ? 'checked' : ''}> <span><b>🆓 ${t('viaApp')}</b><small>${t('viaAppSub')}</small></span></label>
        <label class="chk opt"><input type="radio" name="via" value="api" ${pick === 'api' ? 'checked' : ''}> <span><b>⚡ ${t('viaApi')}</b><small>${t('viaApiSub', cost)}</small></span></label>
        <label class="chk remember"><input type="checkbox" name="remember" checked> <span>${t('viaRemember')}</span></label>
      </div>
      <div class="modal-foot"><button class="btn" data-close>${t('cancel')}</button><button class="btn primary ok">${t('freeNext')} ${ic('next')}</button></div>`, { onClose: () => resolve(result) });
    m.el.querySelector('.ok').addEventListener('click', () => {
      result = m.el.querySelector('input[name=via]:checked').value;
      if (m.el.querySelector('[name=remember]').checked) { settings.scanMethod = result; saveSettings(settings); }
      m.close();
    });
  });
}

// ---------------- free scan through the Claude app ----------------
// No API key: the user's own Claude app (claude.ai or the mobile app, on their subscription) reads the photos. One
// tap shares everything at once (the photos, the straightened close-ups and the instruction as a text file); the
// user sends it, copies the JSON from Claude's answer and pastes it here. The solver checks it; on problems the app
// gives the repair text to take back, as an API scan does itself.
const b64File = (base64, name, type) => {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new File([bytes], name, { type });
};
const copyText = async (text) => {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
};
const utf8Base64 = (text) => {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
};
const CLAUDE_ANDROID = 'com.anthropic.claude';
const INSTRUCTION_FILE = 'murdoku-instructie.txt';

// The dialog of the free route: share the photos and the instruction (a text file) with the Claude app, paste
// Claude's answer back. files: [{ name, base64, type, dataUrl (images) }]. check(text, resultEl, close) handles a
// pasted answer. top: optional HTML above the steps. Returns the modal.
function freeDialog({ title, top = '', help = null, files, prompt, message, check, onClose }) {
  const fileObjs = files.map((f) => b64File(f.base64, f.name, f.type));
  // the Android app shares through its own bridge (its WebView has no navigator.share), straight to the Claude app
  const native = window.MurdokuNative?.share ? window.MurdokuNative : null;
  const canShare = !!native || !!navigator.canShare?.({ files: fileObjs });
  const pics = files.filter((f) => f.dataUrl);
  const m = modal(`<div class="modal-head"><h3>🆓 ${title}</h3><button class="x" data-close>${ic('close')}</button></div>
    <div class="modal-body free-scan">
      ${top}
      <ol class="steps">
        <li><b>${t('freeStep1')}</b>
          <div class="thumbs free-imgs">${pics.map((f) => `<img src="${f.dataUrl}" alt="${esc(f.name)}" title="${esc(f.name)}">`).join('')}<span class="free-doc" title="${INSTRUCTION_FILE}">📄</span></div>
          ${canShare ? `<p class="muted"><small>${t('freeNewChat')}</small></p>
          <div class="h-buttons"><button class="btn primary big share">📤 ${t('freeShare')}</button></div>` : ''}
          <p class="muted"><small>${canShare ? help || t('freeStep1Help') : t('freeStep1HelpSave')}</small></p>
          <details class="free-alt" ${canShare ? '' : 'open'}><summary>${t('freeAlt')}</summary>
            <div class="h-buttons"><button class="btn dl">⬇️ ${t('freeDownload', pics.length)}</button>
              <button class="btn copy">📋 ${t('freeCopy')}</button>
              <a class="btn" href="https://claude.ai/new" target="_blank" rel="noopener">↗ claude.ai</a></div>
            <p class="muted"><small>${t('freeAltHelp')}</small></p></details></li>
        <li><b>${t('freeStep2')}</b>
          <textarea class="answer" rows="4" placeholder="${t('freePastePh')}"></textarea>
          <div class="h-buttons"><button class="btn paste">📥 ${t('freePaste')}</button><button class="btn primary check">${t('freeNext')} ${ic('next')}</button></div>
          <div class="free-result" aria-live="polite"></div></li>
      </ol>
    </div>
    <div class="modal-foot spread"><button class="btn" data-close>${ic('back')} ${t('back')}</button></div>`, { wide: true, sticky: true, onClose });
  const q = (sel) => m.el.querySelector(sel);
  q('.copy').addEventListener('click', async () => toast(await copyText(prompt) ? `📋 ${t('freeCopied')}` : t('freeCopyFailed')));
  q('.dl').addEventListener('click', () => downloadFiles(pics.map((f) => ({ name: f.name, blob: b64File(f.base64, f.name, f.type) }))));
  q('.share')?.addEventListener('click', async () => {
    if (native) {
      if (!native.share(JSON.stringify(files.map(({ name, base64 }) => ({ name, base64 }))), message, t('freeShare'), CLAUDE_ANDROID)) toast(t('freeShareFailed'));
      return;
    }
    try { await navigator.share({ files: fileObjs, text: message }); } catch (e) { if (e.name !== 'AbortError') toast(t('freeShareFailed')); }
  });
  const ta = q('.answer');
  q('.paste').addEventListener('click', async () => {
    try { ta.value = await navigator.clipboard.readText(); } catch { toast(t('freePasteSelf')); ta.focus(); }
  });
  q('.check').addEventListener('click', () => {
    const text = ta.value.trim();
    if (!text) { ta.focus(); return; }
    check(text, q('.free-result'), ta);
  });
  return m;
}
const imageFiles = (list) => list.map((f) => ({ name: f.name, base64: f.dataUrl.split(',')[1], type: 'image/jpeg', dataUrl: f.dataUrl }));
const instructionFile = (prompt) => ({ name: INSTRUCTION_FILE, base64: utf8Base64(prompt), type: 'text/plain' });

// rechoose: back to the chapter choice (which starts this again)
async function appScan(images, chosen, rechoose) {
  const all = chapterList();
  const opts = { chapters: all.filter((c) => !c.off || chosen?.includes(c.id)), chosenChapters: chosen, example: await scanExample(chosen) };
  const prompt = appScanPrompt(images, opts);
  let previous = null;
  const keep = async (puzzle) => {
    m.close();
    await storeScan(finishAppScan(puzzle, images), chosen, images);
  };
  const m = freeDialog({
    title: t('freeScanTitle'),
    top: all.some((c) => !c.off) ? `<p class="free-chapter">📁 ${t('freeChapter')}: <b>${esc(chosen ? chosen.map((id) => chapterLabel(all.find((c) => c.id === id))).join(' + ') : t('freeChapterAuto'))}</b>
        <button type="button" class="linkbtn rechoose">${t('freeChapterChange')}</button></p>` : '', /* (no chapters: nothing to choose) */
    // what goes into Claude's message box: the instruction itself is the attached text file
    files: [...imageFiles(appScanFiles(images)), instructionFile(prompt)],
    prompt,
    message: t('freeMessage', INSTRUCTION_FILE),
    check: async (text, result, ta) => {
      result.innerHTML = `<p class="muted">${t('freeChecking')}</p>`;
      let res;
      try {
        res = await checkAppAnswer(text, { chapters: opts.chapters, previous });
      } catch {
        result.innerHTML = `<p class="warn">${t('freeNoJson')}</p>`;
        return;
      }
      previous = res.puzzle;
      if (!res.feedback) { toast(`✔ ${t('freeOk')}`); await keep(res.puzzle); return; }
      result.innerHTML = `<p class="warn">${t('freeProblems')}</p><ul class="muted">${res.feedback.slice(0, 4).map((f) => `<li><small>${esc(f)}</small></li>`).join('')}</ul>
        <div class="h-buttons"><button class="btn primary copyfix">📋 ${t('freeCopyFix')}</button><button class="btn keepit">💾 ${t('freeKeep')}</button></div>
        <p class="muted"><small>${t('freeFixHelp')}</small></p>`;
      result.querySelector('.copyfix').addEventListener('click', async () => {
        toast(await copyText(repairText(res.feedback)) ? `📋 ${t('freeCopied')}` : t('freeCopyFailed'));
        ta.value = '';
      });
      result.querySelector('.keepit').addEventListener('click', () => keep(previous));
    },
  });
  m.el.querySelector('.rechoose')?.addEventListener('click', () => { m.close(); rechoose(); });
}

// A chapter introduction read through the Claude app. Resolves to the chapter definition, or null (closed).
function appChapterScan(images) {
  return new Promise((resolve) => {
    let done = null;
    const prompt = appChapterPrompt(images);
    const m = freeDialog({
      title: t('freeChapterTitle'),
      help: t('freeChapterHelp'),
      files: [...imageFiles(appChapterFiles(images)), instructionFile(prompt)],
      prompt,
      message: t('freeChapterMessage', INSTRUCTION_FILE),
      check: (text, result) => {
        try {
          done = chapterFromText(text);
        } catch {
          result.innerHTML = `<p class="warn">${t('freeNoChapterJson')}</p>`;
          return;
        }
        m.close();
      },
      onClose: () => resolve(done),
    });
  });
}

// A chapter scan: via the Claude app or the API, as the user chooses (the same choice as for puzzles).
// Resolves to the chapter (with what an API scan cost as `cost`, text, not saved), or null (cancelled or failed;
// the user has been told).
async function scanChapterVia(images) {
  const cost = `$${maxChapterCost({ model: settings.model, imageCount: images.length }).toFixed(2)}`;
  const via = settings.scanMethod === 'app' || settings.scanMethod === 'api' ? settings.scanMethod : await askScanMethod(images, cost);
  if (!via) return null;
  if (via === 'app') return appChapterScan(images);
  // no key: the key dialog can still switch to the free route
  if (!settings.apiKey) return new Promise((resolve) => requireKey(() => resolve(appChapterScan(images)), () => resolve(null)));
  const w = progressModal(t('chapterScanning'));
  try {
    const ch = await scanChapter(images, w.opts);
    w.close();
    return Object.defineProperty(ch, 'cost', { value: w.cost ? w.costText() : '', enumerable: false });
  } catch (e) {
    w.close();
    console.error(e);
    if (!w.cancelled) message(t('scanFailed'), scanError(e));
    return null;
  }
}

// The name of a scanned puzzle, before it is saved: read from the photo, changeable, and unique among all puzzles
// (a puzzle scanned a second time is kept next to the first under a name of its own).
const titleKey = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
function askTitle(suggested) {
  return new Promise((resolve) => {
    const taken = new Set(allPuzzles().map((p) => titleKey(p.title)));
    const m = modal(`<div class="modal-head"><h3>📝 ${t('nameTitle')}</h3></div>
      <div class="modal-body"><p class="muted">${t('nameHelp')}</p>
        <input class="tname" maxlength="60" value="${esc(suggested || '')}" aria-label="${t('nameTitle')}">
        <p class="name-taken" hidden>⚠ ${t('nameTaken')}</p></div>
      <div class="modal-foot"><button class="btn primary ok">💾 ${t('save')}</button></div>`, { sticky: true });
    const inp = m.el.querySelector('.tname');
    const ok = m.el.querySelector('.ok');
    const warn = m.el.querySelector('.name-taken');
    const check = () => {
      const key = titleKey(inp.value);
      warn.hidden = !taken.has(key);
      ok.disabled = !key || taken.has(key);
    };
    inp.addEventListener('input', check);
    const done = () => {
      if (ok.disabled) return;
      m.close();
      resolve(inp.value.trim().replace(/\s+/g, ' '));
    };
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') done(); });
    ok.addEventListener('click', done);
    check();
    inp.focus();
    inp.select();
  });
}

// ---------------- chapter dialogs ----------------
// Move puzzles to chapter folders: the folder is the chapter, so its rules apply to them from now on.
function movePuzzles(ids, chapterIds) {
  for (const id of ids) setPlacement(id, chapterIds);
  const chs = chapterList();
  const name = chapterIds.length ? chapterIds.map((id) => chapterLabel(chs.find((c) => c.id === id))).join(' + ') : t('noChapter');
  toast(`📁 ${t('movedTo', ids.length, name)}`);
}

// Choose the chapter(s) of a puzzle. Resolves to the chosen ids, 'auto' (scan: let the AI decide) or null (cancelled).
function pickChapters({ title = t('moveTo'), sub = t('pickChapterSub'), selected = [], okLabel = t('save'), autoLabel = null } = {}) {
  return new Promise((resolve) => {
    let result = null;
    const chosen = new Set(selected);
    const m = modal(`<div class="modal-head"><h3>📁 ${esc(title)}</h3><button class="x" data-close>${ic('close')}</button></div>
      <div class="modal-body"><p class="muted">${esc(sub)}</p><div class="chpick big"></div>
        <button class="btn small addch">＋ ${t('newChapter')}</button></div>
      <div class="modal-foot">${autoLabel ? `<button class="btn auto">${esc(autoLabel)}</button>` : `<button class="btn" data-close>${t('cancel')}</button>`}
        <button class="btn primary ok">${okLabel /* (the app's own text, may hold an icon) */}</button></div>`, { onClose: () => resolve(result) });
    const list = m.el.querySelector('.chpick');
    const okBtn = m.el.querySelector('.ok');
    const draw = () => {
      const chs = chapterList();
      list.innerHTML = chs.map((c) => `<label class="chk chrow ${c.off ? 'off' : ''}"><input type="checkbox" value="${esc(c.id)}" ${chosen.has(c.id) ? 'checked' : ''}>
        <span><b>${esc(chapterLabel(c))}</b>${c.ruleName ? `<small>${esc(c.ruleName)}</small>` : (c.summary || []).length ? '' : `<small>${t('rulesStandard')}</small>`}</span></label>`).join('');
      list.querySelectorAll('input').forEach((box) => box.addEventListener('change', () => {
        if (box.checked) chosen.add(box.value); else chosen.delete(box.value);
        list.querySelectorAll('.chrow').forEach((r) => r.classList.toggle('on', r.querySelector('input').checked));
        if (autoLabel) okBtn.disabled = !chosen.size;
      }));
      list.querySelectorAll('.chrow').forEach((r) => r.classList.toggle('on', r.querySelector('input').checked));
      if (autoLabel) okBtn.disabled = !chosen.size;
    };
    draw();
    m.el.querySelector('.addch').addEventListener('click', async () => {
      const ch = await editChapter();
      if (ch) { chosen.add(ch.id); draw(); }
    });
    m.el.querySelector('.auto')?.addEventListener('click', () => { result = 'auto'; m.close(); });
    okBtn.addEventListener('click', () => { result = [...chosen]; m.close(); });
  });
}

// Make a chapter or change any chapter (also a book chapter): name, number and which rules apply. The dialog opens
// with the chapter's current choice selected and shows what those rules are. Resolves to the chapter or null.
const hasOwnRules = (c) => !!(c && (c.ruleName || c.summary?.length || c.rules?.length || c.roles?.length || c.marks?.length));
const CH_LISTS = ['summary', 'occupiable', 'notOccupiable', 'rules', 'roles', 'marks'];
function mergeChapterRules(a, b) {
  const uniq = (arr) => { const seen = new Set(); return arr.filter((x) => { const k = JSON.stringify(x); return !seen.has(k) && seen.add(k); }); };
  const out = { ...a, ...b };
  for (const k of CH_LISTS) out[k] = uniq([...(a[k] || []), ...(b[k] || [])]);
  out.ruleName = [a.ruleName, b.ruleName].filter(Boolean).filter((x, i, arr) => arr.indexOf(x) === i).join(' + ');
  out.cues = [a.cues, b.cues].filter(Boolean).join(' ');
  out.guide = [a.guide, b.guide].filter(Boolean).join(' ');
  return out;
}
function editChapter(existing = null) {
  return new Promise((resolve) => {
    let result = null;
    const others = chapterList().filter((c) => c.id !== existing?.id && !(c.inherits || []).includes(existing?.id) && hasOwnRules(c));
    const images = [];
    // the chapter's own record (before inherited rules are mixed in) tells where its rules come from now
    const ownRec = existing ? loadUserChapters()[existing.id] : null;
    const base = existing?.builtin && !ownRec?.title ? existing : (ownRec || existing);
    const inherits = existing?.inherits || [];
    const current = !existing ? 'standard' : inherits.length && !hasOwnRules(base) ? 'copy' : hasOwnRules(base) ? 'photo' : 'standard';
    const ruleList = (c) => (c.summary?.length ? `<ul class="currules">${c.summary.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : `<p class="muted currules">${t('chapterRulesCount', (c.rules || []).length + (c.roles || []).length)}</p>`);
    const ownRules = existing && current === 'photo';
    const cur = (v) => (existing && current === v ? ` <span class="tag curtag">${t('rulesCurrent')}</span>` : '');
    const m = modal(`<div class="modal-head"><h3>📁 ${existing ? t('chapterEdit') : t('newChapter')}</h3><button class="x" data-close>${ic('close')}</button></div>
      <div class="modal-body chform">
        <div class="row"><label class="grow">${t('chapterName')}<input class="cname" maxlength="60" value="${esc(existing?.title || '')}"></label>
          <label class="cnumw">${t('chapterNumber')} <small class="muted">(${t('optional')})</small><input class="cnum" type="number" min="0" max="99" value="${existing?.number ?? ''}"></label></div>
        <h4>${t('rulesSource')}</h4>
        <label class="chk opt"><input type="radio" name="src" value="standard"> <span><b>${t('rulesStandard')}${cur('standard')}</b><small>${t('rulesStandardSub')}</small></span></label>
        <label class="chk opt"><input type="radio" name="src" value="copy"> <span><b>${t('rulesCopy')}${cur('copy')}</b><small>${t('rulesCopySub')}</small></span></label>
        <div class="sub copy-list chpick">${others.map((c) => `<label class="chk"><input type="checkbox" value="${esc(c.id)}" ${inherits.includes(c.id) ? 'checked' : ''}> ${esc(chapterLabel(c))}${c.ruleName ? ` <small class="muted">(${esc(c.ruleName)})</small>` : ''}</label>`).join('')}</div>
        <label class="chk opt"><input type="radio" name="src" value="photo"> <span><b>${ownRules ? t('rulesOwn') : t('rulesPhoto')}${cur('photo')}</b><small>${ownRules ? t('rulesOwnSub') : t('rulesPhotoSub')}</small></span></label>
        <div class="sub photo-box">${ownRules ? `${base.ruleName ? `<p><b>${esc(base.ruleName)}</b></p>` : ''}${ruleList(base)}` : ''}
          <div class="thumbs"></div><div class="h-buttons">
          <label class="btn small">${t('takePhoto')}<input type="file" accept="image/*" capture="environment" hidden class="cam"></label>
          <label class="btn small">${t('scanAnother')}<input type="file" accept="image/*" multiple hidden class="upl"></label></div>
          ${ownRules ? `<div class="newphoto" hidden><label class="chk"><input type="radio" name="how" value="replace" checked> ${t('rulesReplace')}</label>
            <label class="chk"><input type="radio" name="how" value="add"> ${t('rulesAdd')}</label></div>` : ''}</div>
      </div>
      <div class="modal-foot"><button class="btn" data-close>${t('cancel')}</button><button class="btn primary ok">${existing ? t('save') : t('create')}</button></div>`, { onClose: () => resolve(result) });
    const f = m.el;
    const radios = [...f.querySelectorAll('input[name=src]')];
    const src = () => radios.find((r) => r.checked)?.value;
    const showSub = () => {
      f.querySelector('.copy-list').hidden = src() !== 'copy';
      f.querySelector('.photo-box').hidden = src() !== 'photo';
      radios.forEach((r) => r.closest('.opt').classList.toggle('on', r.checked));
    };
    radios.find((r) => r.value === current).checked = true;
    radios.forEach((r) => r.addEventListener('change', showSub));
    showSub();
    const thumbs = f.querySelector('.thumbs');
    const newPhoto = f.querySelector('.newphoto');
    const add = async (files) => {
      for (const file of files) {
        try {
          const img = await prepareImage(file);
          images.push(img);
          const tEl = h(`<div class="thumb"><img src="${img.dataUrl}"><button class="iconbtn rm">${ic('close')}</button></div>`);
          tEl.querySelector('.rm').addEventListener('click', () => { images.splice(images.indexOf(img), 1); tEl.remove(); if (newPhoto) newPhoto.hidden = !images.length; });
          thumbs.appendChild(tEl);
        } catch (e) { toast(e.message); }
      }
      if (newPhoto) newPhoto.hidden = !images.length;
      radios.find((r) => r.value === 'photo').checked = true;
      showSub();
    };
    photoSources(f, add);
    f.querySelector('.ok').addEventListener('click', async () => {
      const title = f.querySelector('.cname').value.trim();
      const numText = f.querySelector('.cnum').value.trim();
      const number = numText === '' ? null : Number(numText);
      const mode = src();
      if (!title && mode !== 'photo') { toast(t('chapterNameNeeded')); f.querySelector('.cname').focus(); return; }
      const id = existing?.id || newChapterId(title || 'hoofdstuk', chapterList());
      const empty = { ruleName: '', summary: [], occupiable: [], notOccupiable: [], cues: '', guide: '', rules: [], roles: [], marks: [] };
      let ch;
      if (mode === 'photo' && !images.length) {
        if (!ownRules) { toast(t('needRulesPhoto')); return; }
        // the rules stay as they are; a book chapter keeps following the book (only its name and number are stored)
        ch = { ...(ownRec?.title ? ownRec : { id }), title, number, inherits: [] };
        if (!ownRec?.title && !existing.builtin) ch = { ...base, title, number, inherits: [] };
      } else if (mode === 'photo') {
        const read = await scanChapterVia(images);
        if (!read) return;
        if (read.cost) toast(read.cost, 7000);
        const fresh = { ...read, id, title: title || read.title, number: number ?? read.number ?? null, inherits: [] };
        const how = f.querySelector('input[name=how]:checked')?.value;
        ch = how === 'add' ? mergeChapterRules(base, fresh) : fresh;
      } else {
        const inh = mode === 'copy' ? [...f.querySelectorAll('.copy-list input:checked')].map((x) => x.value) : [];
        if (mode === 'copy' && !inh.length) { toast(t('rulesCopy')); return; }
        if (existing && hasOwnRules(base) && !confirm(t(mode === 'standard' ? 'rulesStandardWarn' : 'rulesCopyWarn', base.ruleName || chapterLabel(existing)))) return;
        ch = { id, number, title, lang: existing?.lang || getLang(), ...empty, inherits: inh };
      }
      ch.id = id;
      // a book chapter left exactly as it is needs no record of its own
      if (existing?.builtin && !ownRec?.title && mode === 'photo' && !images.length && title === existing.title && number === (existing.number ?? null)) { result = existing; m.close(); return; }
      delete ch.off;
      if (ownRec?.off) ch.off = true;
      saveUserChapter(ch);
      result = ch;
      m.close();
    });
  });
}

// ---------------- chapters ----------------
function chapterList() {
  return allChapters(Object.values(loadUserChapters()));
}

function showChapters() {
  root.innerHTML = '';
  const el = h(`<div class="scan chapters">
    <header class="g-head"><button class="iconbtn back">${ic('back')}</button><div class="logo">MUR<span class="o">D</span>OKU <small>${t('appSub')}</small></div></header>
    <section class="scan-body">
      <h2>📖 ${t('chapters')}</h2>
      <div class="chlist general"></div>
      <h3>${t('chapterListTitle')}</h3>
      <p class="muted">${t('chaptersIntro')}</p>
      <div class="chlist"></div>
      <button class="btn newch">＋ ${t('newChapter')}</button>
      <h3>${t('chapterScan')}</h3>
      <p class="muted">${t('chapterScanHint')}</p>
      <div class="thumbs"></div>
      <div class="h-buttons">
        <label class="btn">${t('takePhoto')}<input type="file" accept="image/*" capture="environment" hidden class="cam"></label>
        <label class="btn">${t('scanAnother')}<input type="file" accept="image/*" multiple hidden class="upl"></label>
        <button class="btn primary go" disabled>🔍 ${t('analyseBtn')}</button>
      </div>
    </section></div>`);
  root.appendChild(el);
  el.querySelector('.back').addEventListener('click', () => go('#/'));
  const listEl = el.querySelector('.chlist:not(.general)');
  // the general rules from the start of the book: always shown first (when the book's data is there)
  const g = generalRules(getLang());
  const tags = (arr) => (arr || []).map((x) => `<span class="tag">${esc(x)}</span>`).join(' ');
  if (g) el.querySelector('.chlist.general').appendChild(h(`<details class="chcard">
    <summary><span class="chnum">★</span><span class="chtitle"><b>${t('generalRules')}</b><small>${t('generalSub')}</small></span></summary>
    <h4>${t('goalTitle')}</h4><p>${esc(g.goal || '')}</p>
    <h4>${t('basicsTitle')}</h4><ul>${(g.rules || []).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
    <h4>${t('glossaryTitle')}</h4><dl class="gloss">${(g.glossary || []).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
    <p><b>${t('occTitle')}:</b> ${tags(g.occupiable)}</p>
    <p><b>${t('noOccTitle')}:</b> ${tags(g.notOccupiable)}</p>
  </details>`));
  const draw = () => {
    listEl.innerHTML = '';
    const own = loadUserChapters();
    for (const c of chapterList()) {
      const items = (arr) => (arr || []).map((x) => `<span class="tag">${esc(x)}</span>`).join(' ');
      const card = h(`<details class="chcard ${c.off ? 'off' : ''}">
        <summary><span class="chnum">${c.number ?? '·'}</span><span class="chtitle"><b>${esc(c.title || c.id)}</b>
          <small>${c.ruleName ? `${t('chapterRule')}: ${esc(c.ruleName)}` : ''}</small></span>
          <span class="tag">${c.builtin ? (c.edited ? t('chapterEdited') : t('chapterBuiltin')) : t('chapterOwn')}</span></summary>
        <label class="chk"><input type="checkbox" class="on" ${c.off ? '' : 'checked'}> ${t('chapterOn')}</label>
        <ul>${(c.summary || []).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
        ${c.occupiable?.length ? `<p><b>${t('occTitle')}:</b> ${items(c.occupiable)}</p>` : ''}
        ${c.notOccupiable?.length ? `<p><b>${t('noOccTitle')}:</b> ${items(c.notOccupiable)}</p>` : ''}
        <p class="muted">${t('chapterRulesCount', (c.rules || []).length + (c.roles || []).length)}</p>
        <div class="row">${c.builtin && c.edited ? `<button class="btn small revert">↩ ${t('chapterRevert')}</button>` : ''}
          <button class="btn small edit">✏️ ${t('chapterEdit')}</button>${!c.builtin ? `<button class="btn small del">🗑 ${t('chapterDelete')}</button>` : ''}</div>
      </details>`);
      card.querySelector('.on').addEventListener('change', (e) => {
        const rec = own[c.id] || { id: c.id };
        saveUserChapter({ ...rec, off: !e.target.checked });
        card.classList.toggle('off', !e.target.checked);
      });
      card.querySelector('.revert')?.addEventListener('click', () => { deleteUserChapter(c.id); if (c.off) saveUserChapter({ id: c.id, off: true }); draw(); });
      card.querySelector('.del')?.addEventListener('click', () => { if (confirm(t('confirmChapterDelete'))) { deleteUserChapter(c.id); draw(); } });
      card.querySelector('.edit')?.addEventListener('click', async () => { if (await editChapter(c)) draw(); });
      listEl.appendChild(card);
    }
  };
  draw();
  el.querySelector('.newch').addEventListener('click', async () => { if (await editChapter()) draw(); });
  const images = [];
  const thumbs = el.querySelector('.thumbs');
  const goBtn = el.querySelector('.go');
  const add = async (files) => {
    for (const f of files) {
      try {
        const img = await prepareImage(f);
        images.push(img);
        const tEl = h(`<div class="thumb"><img src="${img.dataUrl}"><button class="iconbtn rm">${ic('close')}</button></div>`);
        tEl.querySelector('.rm').addEventListener('click', () => { images.splice(images.indexOf(img), 1); tEl.remove(); goBtn.disabled = !images.length; });
        thumbs.appendChild(tEl);
      } catch (e) { toast(e.message); }
    }
    goBtn.disabled = !images.length;
  };
  photoSources(el, add);
  goBtn.addEventListener('click', async () => {
    const ch = await scanChapterVia(images);
    if (!ch) return;
    // the same chapter scanned again (same number and title) replaces the earlier one, whatever id Claude chose
    const same = chapterList().find((c) => c.id === ch.id || (c.number != null && c.number === ch.number && String(c.title).toLowerCase() === String(ch.title).toLowerCase()));
    if (same) ch.id = same.id;
    delete ch.off;
    saveUserChapter(ch);
    images.length = 0;
    thumbs.innerHTML = '';
    goBtn.disabled = true;
    draw();
    toast(`${t('chapterSaved', ch.title || ch.id)} ${ch.cost || ''}`, 7000);
  });
}

// ---------------- settings ----------------
function openSettings(after, { focusKey = false, focusSync = false } = {}) {
  const m = modal(`<div class="modal-head"><h3>${t('settings')}</h3><button class="x" data-close>${ic('close')}</button></div>
    <div class="modal-body settings-form">
      <label class="row"><span>${t('language')}</span><select name="lang"><option value="nl">Nederlands</option><option value="en">English</option></select></label>
      <label class="chk"><input type="checkbox" name="dark"> ${t('darkMode')}</label>
      <label class="chk"><input type="checkbox" name="autoX"> <span>${t('autoX')}<small>${t('autoXSub')}</small></span></label>
      <label class="chk"><input type="checkbox" name="preventX"> ${t('preventX')}</label>
      <label class="chk"><input type="checkbox" name="showTimer"> ${t('showTimer')}</label>
      <hr>
      <label class="row"><span>${t('scanVia')}</span><select name="scanMethod"><option value="app">🆓 ${t('viaApp')}</option><option value="api">⚡ ${t('viaApi')}</option><option value="ask">${t('viaAsk')}</option></select></label>
      <small class="muted viacost"></small>
      <label>${t('apiKey')}<span class="row"><input type="password" name="apiKey" autocomplete="off" placeholder="sk-ant-..." style="flex:1"><button type="button" class="btn small showkey">👁</button><button type="button" class="btn small testkey">${t('testKey')}</button></span></label>
      <small class="keyres"></small>
      <small class="muted">${t('apiKeySub')}</small>
      <label class="row"><span>${t('model')}</span><select name="model">
        <option value="claude-opus-5-5">Claude Opus 5.5</option><option value="claude-fable-5-2">Claude Fable 5.2</option><option value="claude-sonnet-5-5">Claude Sonnet 5.5</option></select></label>
      <label class="row"><span>${t('scanEffort')}</span><select name="scanEffort"><option value="low">${t('effortLow')}</option><option value="medium">${t('effortMedium')}</option><option value="high">${t('effortHigh')}</option></select></label>
      <hr>
      <label><span class="synctitle">${t('syncToken')}</span><span class="row"><input type="password" name="gistToken" autocomplete="off" placeholder="ghp_... / github_pat_..." style="flex:1"><button type="button" class="btn small syncnow">⟳ ${t('syncNow')}</button></span></label>
      <small class="syncres"></small>
      <small class="muted syncsub">${t('syncSub')}</small>
    </div>
    <div class="modal-foot"><button class="btn" data-close>${t('cancel')}</button><button class="btn primary save">${t('save')}</button></div>`);
  const f = m.el;
  for (const k of ['lang', 'model', 'apiKey', 'gistToken']) f.querySelector(`[name=${k}]`).value = settings[k] || '';
  const syncRes = f.querySelector('.syncres');
  const showSync = () => {
    const meta = syncMeta();
    syncRes.className = `syncres ${meta.error ? 'bad' : 'good'}`;
    // (the website syncs through the site, which keeps the token: no token field there)
    const viaSite = hostSyncs();
    syncRes.textContent = !settings.gistToken && !viaSite ? '' : meta.error ? t('syncFail', `${meta.errorAt ? new Date(meta.errorAt).toLocaleTimeString() + ' – ' : ''}${meta.error}`)
      : meta.lastSync ? t(viaSite ? 'syncOkSite' : 'syncOk', new Date(meta.lastSync).toLocaleString()) : viaSite ? t('syncViaSite') : '';
  };
  // on the website with sync through the site there is no token to enter: only the button and how the sync is doing
  const tokIn = f.querySelector('[name=gistToken]');
  const siteMode = () => {
    const site = hostSyncs();
    tokIn.hidden = site;
    f.querySelector('.synctitle').textContent = t(site ? 'syncTitle' : 'syncToken');
    f.querySelector('.syncsub').textContent = t(site ? 'syncSubSite' : 'syncSub');
    showSync();
  };
  siteMode();
  if (!window.Capacitor?.isNativePlatform?.()) hostCheck().then(siteMode);
  const useToken = (token) => {
    if (token !== settings.gistToken) resetSync(); // other token, maybe other account: look the gist up again
    settings.gistToken = token;
    saveSettings(settings);
  };
  f.querySelector('.syncnow').addEventListener('click', async (e) => {
    const token = hostSyncs() ? settings.gistToken : f.querySelector('[name=gistToken]').value.trim();
    // (no token: ask the site again, the token may just have been removed here or set at the site)
    if (!token && !(await hostCheck())) { syncRes.className = 'syncres bad'; syncRes.textContent = t('syncNeedToken'); return; }
    useToken(token);
    e.target.disabled = true;
    syncRes.className = 'syncres';
    syncRes.textContent = t('syncBusy');
    await syncNow().catch(() => {});
    e.target.disabled = false;
    showSync();
  });
  f.querySelector('[name=scanEffort]').value = settings.scanEffort || 'medium';
  f.querySelector('[name=scanMethod]').value = settings.scanMethod === 'app' || settings.scanMethod === 'api' ? settings.scanMethod : 'ask';
  // what an API scan can cost at most, with the model and scanning level chosen here
  const viaCost = () => {
    f.querySelector('.viacost').textContent = t('viaCostNote', `$${maxScanCost({ model: f.querySelector('[name=model]').value, effort: f.querySelector('[name=scanEffort]').value, imageCount: 2 }).toFixed(2)}`);
  };
  for (const k of ['model', 'scanEffort']) f.querySelector(`[name=${k}]`).addEventListener('change', viaCost);
  viaCost();
  for (const k of ['dark', 'autoX', 'preventX', 'showTimer']) f.querySelector(`[name=${k}]`).checked = !!settings[k];
  if (focusSync) {
    const gi = f.querySelector('[name=gistToken]');
    gi.closest('label').classList.add('focus-key');
    setTimeout(() => { gi.scrollIntoView({ block: 'center' }); gi.focus(); }, 50);
  }
  if (focusKey) {
    const ki = f.querySelector('[name=apiKey]');
    ki.closest('label').classList.add('focus-key');
    setTimeout(() => { ki.scrollIntoView({ block: 'center' }); ki.focus(); }, 50);
  }
  f.querySelector('.showkey').addEventListener('click', () => { const i = f.querySelector('[name=apiKey]'); i.type = i.type === 'password' ? 'text' : 'password'; });
  f.querySelector('.testkey').addEventListener('click', () => runKeyTest(f.querySelector('[name=apiKey]').value.trim(), f.querySelector('[name=model]').value, f.querySelector('.keyres')));
  f.querySelector('.save').addEventListener('click', () => {
    const langChanged = f.querySelector('[name=lang]').value !== settings.lang;
    for (const k of ['lang', 'model', 'scanEffort', 'scanMethod']) settings[k] = f.querySelector(`[name=${k}]`).value;
    settings.apiKey = f.querySelector('[name=apiKey]').value.trim();
    const token = hostSyncs() ? settings.gistToken : f.querySelector('[name=gistToken]').value.trim();
    const newToken = token !== settings.gistToken;
    useToken(token);
    if (newToken && token) syncNow().catch(() => {});
    else if (newToken) hostCheck().then((ok) => ok && syncNow()).catch(() => {});
    for (const k of ['dark', 'autoX', 'preventX', 'showTimer']) settings[k] = f.querySelector(`[name=${k}]`).checked;
    applySettings();
    m.close();
    if (langChanged) route();
    else after?.();
    document.querySelector('.timer')?.toggleAttribute('hidden', !settings.showTimer);
  });
}

// ---------------- API key ----------------
async function runKeyTest(key, model, out) {
  if (!key) { out.textContent = t('needKey'); out.className = 'keyres bad'; return false; }
  out.textContent = t('keyTesting');
  out.className = 'keyres';
  try {
    await testApiKey(key, model);
    out.textContent = t('keyOk');
    out.className = 'keyres ok';
    return true;
  } catch (e) {
    out.textContent = e.status === 401 ? t('keyBad') : `${t('keyErr')}: ${e.message || e}`;
    out.className = 'keyres bad';
    return false;
  }
}

// Scanning needs an Anthropic API key, but only on the device that scans (someone who only scans on the phone
// doesn't need one on the laptop). So it isn't asked for up front: only when a scan starts, with a pointer to
// the settings, where it is entered.
// onFree: offers the free route instead; onCancel: called when the dialog closes without it.
function requireKey(onFree = null, onCancel = null) {
  if (settings.apiKey) return true;
  const m = modal(`<div class="modal-head"><h3>🔑 ${t('keyNeededTitle')}</h3><button class="x" data-close>${ic('close')}</button></div>
    <div class="modal-body"><p>${t('keyNeededBody')}</p><p class="muted"><small>${t('keyWhy')}</small></p>
      ${onFree ? `<p>${t('keyOrFree')}</p>` : ''}</div>
    <div class="modal-foot"><button class="btn" data-close>${t('cancel')}</button>${onFree ? `<button class="btn free">🆓 ${t('freeScanBtn')}</button>` : ''}<button class="btn primary toset">⚙ ${t('keyGoSettings')}</button></div>`, { onClose: () => { if (!freed) onCancel?.(); } });
  let freed = false;
  m.el.querySelector('.free')?.addEventListener('click', () => { freed = true; m.close(); onFree(); });
  m.el.querySelector('.toset').addEventListener('click', () => {
    m.close();
    openSettings(() => { if (settings.apiKey) toast(`🔑 ${t('keySet')}`); }, { focusKey: true });
  });
  return false;
}
// The camera and upload buttons (labels around a file input) give their photos to `add`.
function photoSources(scope, add) {
  const pick = (e) => { if (e.target.files?.length) add([...e.target.files]); e.target.value = ''; };
  scope.querySelector('input.cam')?.addEventListener('change', pick);
  scope.querySelector('input.upl')?.addEventListener('change', pick);
}

// Photos shared into the Android app from another app (Google Photos: Share → Murdoku): to the scan screen, or
// added to it when it is already open.
let scanAdd = null;
function takeSharedPhotos() {
  let list = [];
  try { list = JSON.parse(window.MurdokuNative?.takeShared?.() || '[]'); } catch { list = []; }
  if (!list.length) return;
  const files = list.map((f, i) => b64File(f.base64, `gedeeld-${i + 1}.jpg`, f.type || 'image/jpeg'));
  if (scanAdd) scanAdd(files);
  else { pendingFiles = files; go('#/scan'); }
}
window.murdokuShared = takeSharedPhotos;

// ---------------- profiles ----------------
// Everyone shares the puzzles; each profile has its own progress. The choice is per device, the list is synced.
// first: a new device (browser or app) where no profile was chosen yet: "who is playing?", and a choice is needed
// (no closing without one). The list follows the profiles that arrive through the sync meanwhile.
let profilesRedraw = null;
function openProfiles({ first = false } = {}) {
  let offSync = null;
  const m = modal(`<div class="modal-head"><h3>👤 ${t(first ? 'whoPlays' : 'profiles')}</h3>${first ? '' : `<button class="x" data-close>${ic('close')}</button>`}</div>
    <div class="modal-body"><p class="muted">${t(first ? 'whoPlaysHelp' : 'profilesHelp')}</p>${first ? '<div class="syncnote"></div>' : ''}<div class="plist"></div>
      <div class="row padd"><input class="pname" maxlength="30" placeholder="${t('profileName')}">
        <button class="btn primary add">+ ${t('profileAdd')}</button></div></div>
    ${first ? '' : `<div class="modal-foot"><button class="btn" data-close>${t('close')}</button></div>`}`, {
    sticky: first,
    onClose: () => { profilesRedraw = null; offSync?.(); if (first || !location.hash.split('/')[1]) route(); },
  });
  const listEl = m.el.querySelector('.plist');
  const draw = () => {
    const me = first ? null : activeProfile()?.id; // (a first choice marks none as current)
    const all = profileList();
    listEl.innerHTML = '';
    for (const pr of all) {
      const row = h(`<div class="prow ${pr.id === me ? 'on' : ''}">
        <button class="pick">${pr.id === me ? '✔' : '👤'} <b>${esc(pr.name)}</b></button>
        ${first ? '' : `<button class="iconbtn ren" title="${t('rename')}" aria-label="${t('rename')}">✏️</button>
        <button class="iconbtn del" title="${t('delete')}" aria-label="${t('delete')}" ${all.length < 2 ? 'disabled' : ''}>🗑</button>`}</div>`);
      row.querySelector('.pick').addEventListener('click', () => {
        setActiveProfile(pr.id);
        m.close();
        toast(t('profileNow', pr.name));
      });
      if (first) { listEl.appendChild(row); continue; } // (a first choice: only choosing)
      row.querySelector('.ren').addEventListener('click', () => {
        const name = prompt(t('profileName'), pr.name)?.trim();
        if (name && name !== pr.name) { saveProfile({ ...pr, name }); draw(); }
      });
      row.querySelector('.del').addEventListener('click', () => {
        if (all.length < 2 || !confirm(t('profileDelConfirm', pr.name))) return;
        deleteProfile(pr.id);
        draw();
      });
      listEl.appendChild(row);
    }
  };
  const inp = m.el.querySelector('.pname');
  const add = () => {
    const name = inp.value.trim();
    if (!name) { inp.focus(); return; }
    setActiveProfile(newProfile(name).id);
    m.close();
    toast(t('profileNow', name));
  };
  m.el.querySelector('.add').addEventListener('click', add);
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); });
  draw();
  profilesRedraw = draw;
  // A new device: is the sync on here? If not, the player's profiles from other devices can't show up, and a profile
  // made now is a separate one until the sync is on (then one with the same name is joined, see sync.js). So say so,
  // with a way to set it up first. While the first sync runs, the profiles are on their way: say that too.
  if (first) {
    const note = m.el.querySelector('.syncnote');
    const show = (state) => {
      if (!syncAvailable()) {
        note.innerHTML = `<p class="warn">${t('firstNoSync')}</p><button class="btn small syncset">⚙ ${t('firstSyncSet')}</button>`;
        note.querySelector('.syncset').addEventListener('click', () => openSettings(() => {
          hostCheck().finally(() => { if (syncAvailable()) syncNow().catch(() => {}); show(); });
        }, { focusSync: true }));
      } else note.innerHTML = state === 'busy' && !profileList().length ? `<p class="muted">${t('firstSyncing')}</p>` : '';
    };
    offSync = onSyncState(show);
    hostCheck().finally(() => show());
  }
}

// ---------------- sync ----------------
// Newer data arrived from another device: refresh what is on screen (never the editor, to keep unsaved edits).
function onPulled(d) {
  if (d.profiles) profilesRedraw?.();
  settings.hiddenBuiltins = d.state.hidden.ids;
  settings.hiddenAt = d.state.hidden.at;
  const [, view, id] = location.hash.split('/');
  const pid = id && decodeURIComponent(id);
  if (!view) return syncHome(d.puzzles.size > 0 || d.chapters);
  if (view === 'play' && (d.puzzles.has(pid) || d.progress.has(pid))) {
    // (the page, the cards and the selected person stay as the player has them)
    const boxes = ['.cards', '.g-suspects', '.g-main', '.g-note'];
    const was = boxes.map((s) => { const x = root.querySelector(s); return x && [x.scrollLeft, x.scrollTop]; });
    const chosen = current?.selected?.();
    current?.supersede?.();
    refresh();
    if (chosen != null) current?.select?.(chosen);
    boxes.forEach((s, i) => { const x = root.querySelector(s); if (x && was[i]) [x.scrollLeft, x.scrollTop] = was[i]; });
    toast('⟳ ' + t('syncUpdated'));
  }
}

// ---------------- boot ----------------
async function boot() {
  applySettings();
  // the puzzles and chapters of the book live apart from the app's code (puzzles/: index.json, the puzzles,
  // chapters.json). Without them the app still works: it shows a made-up example puzzle to try, and scanning or
  // entering puzzles works as always.
  const [book, chapters] = await Promise.all([loadBuiltinPuzzles(), loadBookChapters()]);
  setBookChapters(chapters);
  builtins = book.length ? book : [{ ...JSON.parse(JSON.stringify(GENERAL_EXAMPLE)), id: 'voorbeeld-buitenhuis', builtin: true }];
  window.addEventListener('hashchange', route);
  route();
  takeSharedPhotos(); // the app opened by sharing photos to it
  startAutoSync(onPulled);
  // a new device: first ask who is playing (a device that was played on already keeps its profile, unasked)
  if (!profileChosen()) {
    if (deviceHasProgress()) setActiveProfile(activeProfile()?.id || 'bart');
    else openProfiles({ first: true });
  }
  if ('serviceWorker' in navigator && location.protocol.startsWith('http') && !/^(localhost|127\.)/.test(location.hostname)) {
    navigator.serviceWorker.register('sw.js').catch((e) => console.warn('sw', e));
  }
}
boot();
