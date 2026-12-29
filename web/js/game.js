// The play screen: mirrors the murdoku.com player (select suspect, tap = note, hold = place, X tool, undo, hint, submit).
import { buildBoard, clueHtml, esc, seatIcons, pieceHtml, markSquares, hasBadge } from './board.js';
import { checkPlacement, murdererOf, cellAt } from './solver.js';
import { analyseAsync, hintAsync } from './analysis.js';
import { labelCell } from './model.js';
import { fromPage, readLength, endSteps } from './explain.js';
import { loadProgress, saveProgress, clearProgress, isStale, layoutSig, hasStarted, loadUndo, saveUndo, clearUndo } from './storage.js';
import { playClock } from './play-clock.js';
import { t, getLang } from './i18n.js';
import { OBJECT_NL } from './art.js';
import { modal, message, toast, avatarHtml, formatTime, h, ic } from './ui.js';
import { showTutorial } from './tutorial.js';
import { pullToSync } from './pull.js';
import { chapterLabel } from './chapters.js';

const HOLD_MS = 450;
const key = (r, c) => `${r},${c}`;

function emptyProgress(n) {
  return { placed: Array(n).fill(null), notes: {}, xManual: [], xAuto: {}, names: {}, elapsed: 0, solved: false };
}

export function mountGame(root, p, { settings, onBack, onEdit, onAiCheck, onSolved, onChapter, chapters = [] }) {
  const n = p.suspects.length;
  // the book chapters whose special rules apply: shown with the intro, because the page itself doesn't repeat them
  const myChapters = chapters.filter((c) => (p.chapters || []).includes(c.id));
  // folded away under one line: the player reads them once and then scrolls past quickly
  const withRules = myChapters.filter((c) => (c.summary || []).length);
  const chapterHtml = withRules.length ? `<details class="g-rules"><summary>📖 ${t('chapterRulesTitle')}: <b>${withRules.map((c) => esc(c.ruleName || c.title)).join(' · ')}</b></summary>
    ${withRules.map((c) => `<p class="g-chapter"><b>${esc(c.ruleName || c.title)}</b>: ${(c.summary || []).map(esc).join(' ')}</p>`).join('')}</details>` : '';
  // the folder in the header stays short: several chapters are counted, their names are in the tooltip and the rules
  const chapNames = myChapters.map(chapterLabel).join(' + ');
  const chapShort = myChapters.length > 1 ? t('chaptersN', myChapters.length) : chapNames || t('noChapter');
  // a visible class (noble, villager…) is printed on the name plate in the book: show it on the card
  const classOf = (s) => (p.roles || []).filter((r) => r.members && r.members.some((m) => String(m).toLowerCase() === String(s.name).toLowerCase())).map((r) => r.name || r.id);
  let prog = loadProgress(p.id);
  // the puzzle was changed (grid, areas or suspects) since this profile played it: start over
  if (isStale(prog, p)) {
    clearProgress(p.id);
    prog = null;
    setTimeout(() => toast(t('puzzleChangedReset'), 6000), 300);
  }
  prog = prog || emptyProgress(n);
  // remember which layout this progress belongs to (right away, so a later edit of the puzzle is noticed)
  if (prog.sig !== layoutSig(p)) {
    prog.sig = layoutSig(p);
    if (prog.updatedAt) saveProgress(p.id, prog);
  }
  const undoStack = [];
  const redoStack = []; // what undo took back, until a new change is made
  const UNDO_KEEP = 100; // (steps kept after closing)
  // the board itself, without bookkeeping: what an undo history must match to belong to this progress
  const boardOf = (q) => JSON.stringify({ placed: q.placed, notes: q.notes, xManual: q.xManual, xAuto: q.xAuto, names: q.names });
  {
    // undo and redo from the last time on this device, as long as the progress was not changed since (elsewhere)
    const u = loadUndo(p.id);
    if (u && u.board === boardOf(prog) && Array.isArray(u.undo)) { undoStack.push(...u.undo); redoStack.push(...(u.redo || [])); }
  }
  let undoSaver = null;
  // the app can be closed (or killed) without leaving the puzzle: write a pending save while that is still possible
  const flushUndo = () => { if (undoSaver) keepUndo(true); };
  const onHide = () => { if (document.hidden) flushUndo(); };
  document.addEventListener('visibilitychange', onHide);
  addEventListener('pagehide', flushUndo);
  const keepUndo = (now) => {
    clearTimeout(undoSaver);
    undoSaver = null;
    const save = () => { undoSaver = null; saveUndo(p.id, { board: boardOf(prog), undo: undoStack.slice(-UNDO_KEEP), redo: redoStack.slice(-UNDO_KEEP) }); };
    if (now) save();
    else undoSaver = setTimeout(save, 400);
  };
  let selected = null;
  let xTool = false;
  let eraseTool = false; // tapping or dragging over squares clears them (a person, crosses, notes)
  let analysisPromise = null;
  let destroyed = false;
  const getAnalysis = () => (analysisPromise ??= analyseAsync(p));
  const victimIdx = p.suspects.findIndex((s) => s.victim);
  const hasUnknown = p.regions.some((r) => !r.name) && (p.unknownNames || []).length > 0;

  root.innerHTML = '';
  const el = h(`<div class="game">
    <header class="g-head">
      <button class="iconbtn back" title="${t('back')}">${ic('back')}</button>
      <div class="logo">MUR<span class="o">D</span>OKU <small>${t('appSub')}</small></div>
      <div class="g-title"><span class="g-tt"><span>${esc(p.title || '')} (${p.rows}×${p.cols})</span>
        <button class="g-chap" title="${esc(chapNames || t('moveTo'))}">📁 ${esc(chapShort)}</button></span><span class="timer"></span></div>
    </header>
    <aside class="g-suspects">
      <div class="panel-title">${t('suspects')}</div>
      <div class="panel-sub">${t('suspectsHint')}</div>
      <div class="cards"></div>
    </aside>
    <main class="g-main"><div class="g-warn" hidden></div><div class="g-hint" hidden></div><div class="board-wrap"><div class="boardbox"></div></div>
      ${p.intro || p.note || chapterHtml ? `<div class="g-note">${p.intro ? `<i>${esc(p.intro)}</i>` : ''}${p.note ? `<p>${clueHtml(p.note)}</p>` : ''}${chapterHtml}</div>` : ''}
    </main>
    <aside class="g-tools">
      <div class="panel-title small">${t('tools')}</div>
      <button class="tool xtool" title="${t('xTool')} (x)"><span class="ti bigx">${ic('close', 'thick')}</span><span class="tl">${t('xTool')}</span></button>
      <button class="tool eraser" title="${t('holdClear')}"><span class="ti">🧽</span><span class="tl">${t('erase')}<small>${t('holdShort')}</small></span><i class="fill"></i></button>
      <div class="undoredo">
        <button class="tool undo" title="${t('undo')} (Ctrl+Z)" aria-label="${t('undo')}"><span class="ti">${ic('undo')}</span><span class="tl">${t('undo')}</span></button>
        <button class="tool redo" title="${t('redo')} (Ctrl+Y)" aria-label="${t('redo')}"><span class="ti">${ic('redo')}</span><span class="tl">${t('redo')}</span></button>
      </div>
      <div class="spacer"></div>
      <button class="tool hint"><span class="ti">💡</span><span class="tl">${t('hint')}</span></button>
      <button class="tool submit"><span class="ti">✔</span><span class="tl">${t('submit')}</span></button>
      <small class="submit-why"></small>
      <div class="g-extra">
        <button class="tool howto"><span class="ti">📖</span><span class="tl">${t('howToPlay')}</span></button>
        <button class="tool edit" title="${t('edit')}"><span class="ti">✏️</span><span class="tl">${t('edit')}</span></button>
        <button class="tool reset" title="${t('resetPuzzle')}"><span class="ti">${ic('reset')}</span><span class="tl">${t('resetPuzzle')}</span></button>
      </div>
      <button class="tool more" title="${t('moreActions')}" aria-label="${t('moreActions')}"><span class="ti">⋯</span><span class="tl">${t('moreActions')}</span></button>
    </aside>
  </div>`);
  root.appendChild(el);
  // pull down to sync, but not from the board (dragging marks squares), the hint box or the eraser (they drag too)
  pullToSync(el, { skip: '.board-wrap, .g-hint, .eraser, .selbar' });

  const boardEl = el.querySelector('.boardbox');
  const cardsEl = el.querySelector('.cards');
  const timerEl = el.querySelector('.timer');
  let cellEls = [];
  const seats = seatIcons(p); // what a placed person can stand on, shown on their piece
  const markSq = markSquares(p); // and the special square they stand on

  // computer / landscape: the board fits the middle column in width AND height (a tall puzzle such as 7×9 would
  // otherwise need scrolling). Phones and upright tablets keep their own layout from the CSS.
  const wrapEl = el.querySelector('.board-wrap');
  const mainEl = el.querySelector('.g-main');
  const stacked = matchMedia('(max-width: 820px), (orientation: portrait) and (max-width: 1100px)');
  // upright tablet / tall window: everything on one screen. The board does not have to be as big as possible: when it
  // is comfortable to play (squares about as big as on a phone) with all suspects in view below it, it stays that size.
  // Only when that would make it small does it grow, up to that comfortable size, leaving at least one row of suspects
  // (the rest of them then scroll in their own box).
  const onePage = matchMedia('(orientation: portrait) and (min-width: 500px) and (max-width: 1100px), (min-width: 600px) and (max-width: 820px) and (min-height: 560px)');
  let noteH = 0;
  let safeDiff = 0;
  // (sizes change only by 2px or more: half pixels of a scaled screen (125%, 150%) rounding the other way each time
  // must not make the board and the room around it chase each other)
  const setPx = (style, prop, px) => {
    const cur = parseFloat(style[prop]) || 0;
    if (!cur || Math.abs(cur - px) >= 2) style[prop] = `${px}px`;
  };
  let lastSide = false; // (the layout keeps to side by side or stacked unless the other one is clearly better)
  function fitOnePage() {
    const H = (sel) => el.querySelector(sel)?.offsetHeight || 0;
    const warn = el.querySelector('.g-warn');
    const sus = el.querySelector('.g-suspects');
    const card = el.querySelector('.card');
    const scs = getComputedStyle(sus);
    const susPad = parseFloat(scs.paddingTop) + parseFloat(scs.paddingBottom) + 12;
    // the height the suspects need to show their first k rows of cards completely (rows can differ in height)
    const cardsEl = el.querySelector('.cards');
    const measure = () => {
      const top0 = cardsEl ? cardsEl.getBoundingClientRect().top : 0;
      const rows = [];
      for (const c of cardsEl ? cardsEl.children : []) {
        const r = c.getBoundingClientRect();
        if (!r.height) continue;
        const k = rows.findIndex((x) => Math.abs(x.top - r.top) < 4);
        if (k < 0) rows.push({ top: r.top, bottom: r.bottom });
        else rows[k].bottom = Math.max(rows[k].bottom, r.bottom);
      }
      rows.sort((a, b) => a.top - b.top);
      // (from the top of the suspects' box, so the box ends right below that row and the next one doesn't peek out)
      const above = cardsEl ? top0 - sus.getBoundingClientRect().top + sus.scrollTop : 0;
      const at = (k) => (rows.length ? rows[Math.min(k, rows.length) - 1].bottom - top0 + above + 3 : (card?.offsetHeight || 140) + susPad);
      return { n: rows.length, at };
    };
    // the full cards (photo above the clue), measured each time (photos and fonts arrive later); taking the compact
    // class off and on again happens before anything is drawn, so nothing flickers
    el.classList.remove('compact', 'side');
    el.style.removeProperty('--susw');
    // the story below the board: the room it takes in the stacked layout (a few lines; more scrolls), measured there
    // so the side-by-side layout, where it may use all the room below the board, doesn't feed back into the sizes
    noteH = el.querySelector('.g-note')?.offsetHeight || 0;
    const susH0 = sus.style.height; // (taken off to measure; kept when the new height is within 2px of it)
    sus.style.flex = '';
    sus.style.height = '';
    const fullCards = measure();
    const wcs = getComputedStyle(wrapEl);
    // the screen height for the game (in the scrolling fallback the game itself is taller: use the window then)
    if (!el.classList.contains('scrolls')) safeDiff = innerHeight - el.clientHeight;
    const screenH = el.classList.contains('scrolls') ? innerHeight - safeDiff : el.clientHeight;
    const rest = screenH - H('.g-head') - H('.g-tools') - noteH - (warn && !warn.hidden ? warn.offsetHeight : 0)
      - parseFloat(wcs.paddingTop) - parseFloat(wcs.paddingBottom) - 18; // labels stick out a bit
    const availW = el.clientWidth - 16;
    const fit = (h) => Math.min(availW, (h * p.cols) / p.rows, 860);
    const comfy = 46 * p.cols + 12; // squares of ~46px: easy to read and tap
    // All suspects (full cards) below a board that is still comfortable: that. Otherwise the cards get compact (a
    // small photo beside the clue, a fraction of the height). Then as many whole rows of suspects as fit while the
    // squares stay big enough to play (~40px), and the board takes the rest: a big puzzle doesn't push the suspects
    // down to one row, and half a row (which shows nothing useful) never happens.
    const compact = fit(rest - fullCards.at(fullCards.n || 1)) < comfy && fullCards.n > 1;
    el.classList.toggle('compact', compact);
    const { n: rowsN, at: susRows } = compact ? measure() : fullCards;
    const enough = 36 * p.cols + 12;
    let rowsK = rowsN || 1;
    while (rowsK > 1 && fit(rest - susRows(rowsK)) < enough) rowsK--;
    const w0 = fit(rest - susRows(rowsK));
    // how good a layout is: squares big enough to play (up to ~44px counts), and how many suspects are in view
    const score = (cell, seen) => Math.min(cell, 44) / 44 + 0.9 * seen;
    const total = cardsEl?.children.length || 1;
    // stacked (board above the suspects): the rows that fit below the board, as worked out below
    const boardS = Math.max(240, w0);
    let kS = rowsN || 1;
    while (kS > rowsK && susRows(kS) > rest - (boardS * p.rows) / p.cols + 18) kS--;
    const perRow = Math.max(1, Math.ceil(total / (rowsN || 1)));
    const stackScore = score(w0 / p.cols, Math.min(1, (kS * perRow) / total));
    // side by side (a window about as wide as high): the suspects in a column left of the board, compact, one under
    // the other; the board gets the full height
    const susW = Math.round(Math.min(290, Math.max(210, el.clientWidth * 0.34)));
    el.classList.add('side', 'compact');
    el.style.setProperty('--susw', `${susW}px`);
    const restSide = rest; // (nothing below the board but the story)
    const sideH = screenH - H('.g-head') - H('.g-tools');
    const sideCards = measure();
    let seenSide = 0;
    while (seenSide < sideCards.n && sideCards.at(seenSide + 1) <= sideH) seenSide++;
    const wSide = Math.min(el.clientWidth - susW - 16, (restSide * p.cols) / p.rows, 860);
    const sideScore = score(wSide / p.cols, sideCards.n ? Math.min(1, seenSide / sideCards.n) : 0);
    if (sideScore > stackScore + (lastSide ? -0.05 : 0.05) && wSide / p.cols >= 28) {
      lastSide = true;
      el.classList.remove('scrolls');
      setPx(wrapEl.style, 'width', Math.floor(wSide));
      wrapEl.style.maxWidth = 'none';
      return;
    }
    lastSide = false;
    el.classList.remove('side');
    el.style.removeProperty('--susw');
    el.classList.toggle('compact', compact);
    // A low window (a tablet lying down, a small browser window): even one row of suspects would leave squares too
    // small to play. Then the board fills the screen height and the page scrolls down to the suspects.
    const tall = fit(rest + noteH); // (the story then goes below the board too)
    const low = w0 / p.cols < 30 && tall / p.cols >= 30;
    el.classList.toggle('scrolls', low);
    if (low) {
      setPx(wrapEl.style, 'width', Math.floor(tall));
      wrapEl.style.maxWidth = 'none';
      sus.style.flex = '';
      sus.style.height = '';
      return;
    }
    const w = Math.max(240, w0);
    setPx(wrapEl.style, 'width', Math.floor(w));
    wrapEl.style.maxWidth = 'none';
    const boardH = (w * p.rows) / p.cols;
    // (a board that is as wide as it can be leaves more room: then more rows; +18: the room kept for labels below the
    // board is there too)
    let k = rowsN || 1;
    while (k > rowsK && susRows(k) > rest - boardH + 18) k--;
    sus.style.flex = 'none';
    const susH = Math.ceil(susRows(k));
    sus.style.height = susH0 && Math.abs(parseFloat(susH0) - susH) < 2 ? susH0 : `${susH}px`;
  }
  // the story under the board scrolls when it is longer than its room: then it fades out at the bottom (a touch
  // screen shows no scroll bar), until it is scrolled to the end
  const noteEl = el.querySelector('.g-note');
  const noteFade = () => noteEl?.classList.toggle('more', noteEl.scrollTop + noteEl.clientHeight < noteEl.scrollHeight - 2);
  noteEl?.addEventListener('scroll', noteFade, { passive: true });
  noteEl?.addEventListener('toggle', () => requestAnimationFrame(noteFade), true); // (chapter rules opened or closed)
  // A layout that keeps changing by itself (each fit changes a size that triggers the next fit, e.g. a scroll bar that
  // comes with a bigger board and goes with a smaller one) is stopped: in a window that stays the same size, more than
  // 8 fits within a second that only go back and forth between the same few layouts keep the layout as it is, until
  // the window changes. (Photos and fonts arriving after opening give new layouts, not the same ones again.)
  let fits = [];
  let fitSize = '';
  let fitFrozen = false;
  function fitBoard() {
    const size = `${innerWidth}x${innerHeight}`;
    if (size !== fitSize) { fitSize = size; fits = []; fitFrozen = false; }
    if (fitFrozen) return;
    fitBoardInner();
    const now = performance.now();
    fits = fits.filter((f) => now - f.t < 1000);
    fits.push({ t: now, sig: `${el.className}|${wrapEl.style.width}|${el.querySelector('.g-suspects')?.style.height || ''}` });
    if (fits.length > 8 && new Set(fits.map((f) => f.sig)).size <= 3) { fitFrozen = true; console.warn('layout kept: it kept changing by itself'); }
    requestAnimationFrame(noteFade);
  }
  function fitBoardInner() {
    if (onePage.matches) { fitOnePage(); return; }
    const sus = el.querySelector('.g-suspects');
    if (sus) { sus.style.flex = ''; sus.style.height = ''; }
    el.classList.remove('scrolls', 'compact');
    if (stacked.matches) { wrapEl.style.width = ''; wrapEl.style.maxWidth = ''; return; }
    const cs = getComputedStyle(mainEl);
    const gap = parseFloat(cs.rowGap) || 0;
    let other = 0; // the story, a warning… everything in the column besides the board
    for (const ch of mainEl.children) {
      if (ch === wrapEl || ch.hidden || getComputedStyle(ch).position === 'fixed') continue;
      other += ch.offsetHeight + gap;
    }
    const availH = mainEl.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) - other - 18; // labels stick out a bit
    const availW = mainEl.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - 12;
    const w = Math.max(240, Math.min(availW, (availH * p.cols) / p.rows, 860));
    setPx(wrapEl.style, 'width', Math.floor(w));
    wrapEl.style.maxWidth = 'none';
  }
  const fitObs = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => fitBoard()) : null;
  fitObs?.observe(mainEl);
  for (const ch of mainEl.children) if (ch !== wrapEl) fitObs?.observe(ch);
  stacked.addEventListener?.('change', fitBoard);
  onePage.addEventListener?.('change', fitBoard);
  fitObs?.observe(el);
  if (el.querySelector('.cards')) fitObs?.observe(el.querySelector('.cards')); // the suspects' cards get their height later
  fitBoard(); // right away, so the board doesn't jump after opening

  const regionLabel = (reg) => reg.name || prog.names[reg.id] || '???';
  function drawBoard() {
    ({ cellEls } = buildBoard(boardEl, p, { regionLabel, onLabelClick: hasUnknown ? chooseName : null, coords: true }));
    boardEl.querySelectorAll('.rlabel.unknown').forEach((b) => b.classList.toggle('named', !!prog.names[b.dataset.region]));
    refresh();
  }

  // ---------- cards ----------
  function drawCards() {
    cardsEl.innerHTML = '';
    p.suspects.forEach((s, i) => {
      const card = h(`<button class="card ${s.victim ? 'victim' : ''}" data-i="${i}">
        <div class="photo">${avatarHtml(s, i)}<div class="nameplate" style="--len:${Math.max(4, [...s.name].length)}">${esc(s.name)}</div><span class="letter">${esc(s.name[0])}</span></div>
        <div class="clue">${classOf(s).map((x) => `<span class="sclass">${esc(x)}</span> `).join('')}${clueHtml(s.clue)}</div></button>`);
      card.addEventListener('click', () => select(selected === i ? null : i));
      cardsEl.appendChild(card);
    });
    fitNames();
  }
  // a name always fits its plate: start from the size the CSS gives (from the photo's width) and shrink a long or
  // wide name until it fits; measured again whenever the cards change size
  function fitNames() {
    for (const n of cardsEl.querySelectorAll('.nameplate')) {
      n.style.fontSize = '';
      if (!n.clientWidth) continue;
      let size = parseFloat(getComputedStyle(n).fontSize);
      for (let k = 0; k < 4 && n.scrollWidth > n.clientWidth + 0.5; k++) {
        size = Math.max(6, size * (n.clientWidth / n.scrollWidth) * 0.97);
        n.style.fontSize = `${size}px`;
      }
    }
  }
  let namesW = 0;
  const namesObs = typeof ResizeObserver !== 'undefined'
    ? new ResizeObserver(() => { const w = cardsEl.querySelector('.photo')?.offsetWidth || 0; if (w !== namesW) { namesW = w; fitNames(); } }) : null;
  namesObs?.observe(cardsEl);
  document.fonts?.ready.then(() => fitNames());
  function refreshCards() {
    cardsEl.querySelectorAll('.card').forEach((card) => {
      const i = +card.dataset.i;
      card.classList.toggle('selected', selected === i);
      card.classList.toggle('placed', !!prog.placed[i]);
    });
    // while painting (X tool or a selected suspect) a finger drag paints instead of scrolling
    boardEl.classList.toggle('paint', xTool || eraseTool || selected !== null);
  }
  function select(i) {
    selected = i;
    if (i !== null) {
      xTool = false;
      eraseTool = false;
      if (!settings.tipShown) { toast(t('tipTap'), 5000); settings.tipShown = true; }
    }
    refresh();
  }

  // ---------- state helpers ----------
  const snapshot = () => JSON.stringify({ ...prog, elapsed: undefined, started: undefined });
  // every input of the player goes through here: the first one starts the clock (and makes the puzzle "busy")
  function pushUndo() {
    if (!prog.started) { clock.tick(); prog.started = true; } // (tick first: the time before this input doesn't count)
    undoStack.push(snapshot());
    if (undoStack.length > 200) undoStack.shift();
    redoStack.length = 0;
  }
  let superseded = false; // newer progress arrived through sync: never write this stale copy back
  function persist() {
    if (superseded) return;
    saveProgress(p.id, prog);
    keepUndo();
  }
  const hasX = (k) => prog.xManual.includes(k) || !!(prog.xAuto[k] && prog.xAuto[k].length > 0);
  function setX(k, on) {
    prog.xManual = prog.xManual.filter((x) => x !== k);
    if (on) { prog.xManual.push(k); delete prog.notes[k]; } // (a crossed square has no notes left)
    else delete prog.xAuto[k];
  }
  const whoAt = (r, c) => prog.placed.findIndex((q) => q && q[0] === r && q[1] === c);

  function removePiece(i) {
    prog.placed[i] = null;
    for (const k of Object.keys(prog.xAuto)) {
      prog.xAuto[k] = prog.xAuto[k].filter((j) => j !== i);
      if (!prog.xAuto[k].length) delete prog.xAuto[k];
    }
  }
  function place(i, r, c) {
    const other = whoAt(r, c);
    if (other >= 0) removePiece(other);
    if (prog.placed[i]) removePiece(i);
    prog.placed[i] = [r, c];
    const k0 = key(r, c);
    setX(k0, false);
    if (prog.notes[k0]) delete prog.notes[k0];
    for (const k of Object.keys(prog.notes)) {
      prog.notes[k] = prog.notes[k].filter((j) => j !== i);
      if (!prog.notes[k].length) delete prog.notes[k];
    }
    if (settings.autoX) {
      for (let j = 0; j < p.cols; j++) if (j !== c) addAuto(r, j, i);
      for (let j = 0; j < p.rows; j++) if (j !== r) addAuto(j, c, i);
    }
  }
  function addAuto(r, c, i) {
    if (whoAt(r, c) >= 0) return;
    if (settings.preventX && !cellAt(p, r, c).occ) return;
    const k = key(r, c);
    (prog.xAuto[k] ||= []).includes(i) || prog.xAuto[k].push(i);
    delete prog.notes[k];
  }

  // ---------- actions ----------
  // the eraser: whatever is on the square goes (a person with their crosses, crosses, notes); false: nothing there
  const erasable = (r, c) => { const k = key(r, c); return whoAt(r, c) >= 0 || hasX(k) || !!prog.notes[k]; };
  function eraseCell(r, c) {
    const k = key(r, c);
    const at = whoAt(r, c);
    if (at >= 0) removePiece(at);
    setX(k, false);
    delete prog.notes[k];
  }
  function tap(r, c) {
    const k = key(r, c);
    if (eraseTool) {
      if (!erasable(r, c)) return;
      pushUndo();
      eraseCell(r, c);
      commit();
      return;
    }
    const occ = cellAt(p, r, c).occ;
    if (xTool || selected === null) {
      if (whoAt(r, c) >= 0) return;
      if (!occ && settings.preventX && !hasX(k)) return;
      pushUndo();
      setX(k, !hasX(k));
    } else {
      if (whoAt(r, c) >= 0 || !occ) return;
      pushUndo();
      const list = prog.notes[k] || [];
      prog.notes[k] = list.includes(selected) ? list.filter((x) => x !== selected) : [...list, selected];
      if (!prog.notes[k].length) delete prog.notes[k];
    }
    commit();
  }
  function hold(r, c) {
    if (eraseTool) { tap(r, c); return; }
    const at = whoAt(r, c);
    if (selected === null || xTool) {
      if (at >= 0) { pushUndo(); removePiece(at); commit(); }
      return;
    }
    if (at === selected) { pushUndo(); removePiece(at); commit(); return; }
    if (!cellAt(p, r, c).occ) { toast('⛔'); return; }
    pushUndo();
    place(selected, r, c);
    const cellEl = cellEls[r][c];
    cellEl.classList.add('pop');
    setTimeout(() => cellEl.classList.remove('pop'), 400);
    if (navigator.vibrate) navigator.vibrate(15);
    selected = null;
    commit();
  }
  function commit() {
    clearMarks();
    if (!hintEl.hidden && prog.hint && prog.hint.i !== undefined && prog.placed[prog.hint.i]) closeHint();
    prog.solved = false;
    persist();
    refresh();
  }
  function undo() {
    const s = undoStack.pop();
    if (!s) return;
    redoStack.push(snapshot());
    const { elapsed, started } = prog;
    prog = { ...JSON.parse(s), elapsed, started };
    persist();
    refresh();
  }
  // forward again: what undo took back
  function redo() {
    const s = redoStack.pop();
    if (!s) return;
    undoStack.push(snapshot());
    const { elapsed, started } = prog;
    prog = { ...JSON.parse(s), elapsed, started };
    persist();
    refresh();
  }

  // ---------- rendering of dynamic state ----------
  let avoidKey = '';
  function refresh() {
    // area labels make way for the letters (and the badges, if any) of the people on the board
    const pieces = prog.placed.filter(Boolean).map(([r, c]) => [r, c, hasBadge(seats.get(key(r, c)), markSq.get(key(r, c)))]);
    const nowKey = pieces.map(String).join('|');
    if (nowKey !== avoidKey) { avoidKey = nowKey; boardEl.__avoid = pieces; boardEl.__relabel?.(); }
    for (let r = 0; r < p.rows; r++)
      for (let c = 0; c < p.cols; c++) {
        const d = cellEls[r][c];
        const k = key(r, c);
        const at = whoAt(r, c);
        const pieceEl = d.querySelector('.piece');
        if (at >= 0) {
          const s = p.suspects[at];
          pieceEl.innerHTML = pieceHtml(avatarHtml(s, at, 'onboard'), s.name[0], seats.get(k), markSq.get(k));
          d.classList.add('has-piece');
        } else {
          pieceEl.innerHTML = '';
          d.classList.remove('has-piece');
        }
        d.classList.toggle('xed', at < 0 && !!hasX(k));
        const notes = at < 0 ? prog.notes[k] || [] : [];
        d.querySelector('.notes').innerHTML = notes
          .slice()
          .sort((a, b) => a - b)
          .map((i) => `<span class="${i === selected ? 'sel' : ''}">${esc(p.suspects[i].name[0])}</span>`)
          .join('');
      }
    refreshCards();
    el.querySelector('.xtool').classList.toggle('active', xTool);
    el.querySelector('.eraser').classList.toggle('active', eraseTool);
    const allPlaced = prog.placed.every(Boolean);
    const namesDone = !hasUnknown || p.regions.filter((r) => !r.name).every((r) => prog.names[r.id]);
    const sub = el.querySelector('.submit');
    sub.disabled = !(allPlaced && namesDone);
    el.querySelector('.submit-why').textContent = !allPlaced ? t('placeAllFirst') : !namesDone ? t('nameIslandsFirst') : '';
    el.querySelector('.undo').disabled = !undoStack.length;
    el.querySelector('.redo').disabled = !redoStack.length;
    el.classList.toggle('solved', !!prog.solved);
    boardEl.classList.toggle('xmode', xTool);
    boardEl.classList.toggle('erasemode', eraseTool);
  }

  // ---------- pointer handling on the board ----------
  let press = null;
  function cellFromEvent(e) {
    const target = document.elementFromPoint(e.clientX, e.clientY);
    const cell = target && target.closest && target.closest('.cell');
    if (!cell || !boardEl.contains(cell)) return null;
    return [+cell.dataset.r, +cell.dataset.c];
  }
  boardEl.addEventListener('pointerdown', (e) => {
    if (e.button === 2) return;
    if (e.target.closest('.rlabel')) return;
    const rc = cellFromEvent(e);
    if (!rc) return;
    e.preventDefault();
    boardEl.setPointerCapture?.(e.pointerId);
    const ring = cellEls[rc[0]][rc[1]];
    press = { rc, fired: false, painted: new Set([key(...rc)]), paintOn: null, ring };
    if (!eraseTool && (selected !== null && !xTool || whoAt(...rc) >= 0)) ring.classList.add('holding');
    press.timer = setTimeout(() => {
      if (!press) return;
      press.fired = true;
      ring.classList.remove('holding');
      hold(...press.rc);
    }, HOLD_MS);
  });
  boardEl.addEventListener('pointermove', (e) => {
    if (!press) return;
    const rc = cellFromEvent(e);
    if (!rc || (rc[0] === press.rc[0] && rc[1] === press.rc[1]) || press.painted.has(key(...rc))) return;
    // dragging: cancel hold; with X tool (or nothing selected) paint X's across cells,
    // with a suspect selected paint (or erase) that suspect's note in every cell passed
    clearTimeout(press.timer);
    press.ring.classList.remove('holding');
    if (eraseTool) {
      if (press.paintOn === null) { pushUndo(); press.paintOn = true; press.fired = true; eraseCell(...press.rc); }
      press.painted.add(key(...rc));
      eraseCell(...rc);
      persist();
      refresh();
      return;
    }
    if (!(xTool || selected === null)) {
      const canNote = (r, c) => whoAt(r, c) < 0 && cellAt(p, r, c).occ;
      const setNote = (r, c, on) => {
        if (!canNote(r, c)) return;
        const k = key(r, c);
        const list = (prog.notes[k] || []).filter((x) => x !== selected);
        if (on) list.push(selected);
        if (list.length) prog.notes[k] = list;
        else delete prog.notes[k];
      };
      if (press.paintOn === null) {
        pushUndo();
        press.paintOn = !(prog.notes[key(...press.rc)] || []).includes(selected);
        setNote(...press.rc, press.paintOn);
        press.fired = true;
      }
      press.painted.add(key(...rc));
      setNote(...rc, press.paintOn);
      persist();
      refresh();
      return;
    }
    if (press.paintOn === null) {
      const k0 = key(...press.rc);
      pushUndo();
      press.paintOn = !hasX(k0);
      if (whoAt(...press.rc) < 0 && (cellAt(p, ...press.rc).occ || !settings.preventX)) setX(k0, press.paintOn);
      press.fired = true;
    }
    press.painted.add(key(...rc));
    if (whoAt(...rc) < 0 && (cellAt(p, ...rc).occ || !settings.preventX)) setX(key(...rc), press.paintOn);
    persist();
    refresh();
  });
  const endPress = (e, cancelled) => {
    if (!press) return;
    clearTimeout(press.timer);
    press.ring.classList.remove('holding');
    const pr = press;
    press = null;
    if (!pr.fired && !cancelled) tap(...pr.rc);
    void e;
  };
  boardEl.addEventListener('pointerup', (e) => endPress(e, false));
  boardEl.addEventListener('pointercancel', (e) => endPress(e, true));
  boardEl.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    const rc = cellFromEvent(e);
    if (!rc || whoAt(...rc) >= 0) return;
    pushUndo();
    setX(key(...rc), !hasX(key(...rc)));
    commit();
  });
  // highlight region on hover
  boardEl.addEventListener('pointerover', (e) => {
    const cell = e.target.closest && e.target.closest('.cell');
    const reg = cell ? cell.dataset.region : null;
    boardEl.querySelectorAll('.cell.hl').forEach((x) => x.dataset.region !== reg && x.classList.remove('hl'));
    boardEl.querySelectorAll('.rlabel.hl').forEach((x) => x.dataset.region !== reg && x.classList.remove('hl'));
    if (reg) {
      boardEl.querySelectorAll(`.cell[data-region="${CSS.escape(reg)}"]`).forEach((x) => x.classList.add('hl'));
      boardEl.querySelector(`.rlabel[data-region="${CSS.escape(reg)}"]`)?.classList.add('hl');
    }
  });
  boardEl.addEventListener('pointerleave', () => boardEl.querySelectorAll('.hl').forEach((x) => x.classList.remove('hl')));

  // ---------- naming unknown areas ----------
  function chooseName(reg, anchor) {
    const used = Object.entries(prog.names).filter(([id]) => id !== reg.id).map(([, v]) => v);
    const m = modal(`<div class="modal-head"><h3>${t('chooseName')}</h3><button class="x" data-close>${ic('close')}</button></div>
      <div class="modal-body namelist">${(p.unknownNames || []).map((nm) => `<button class="btn ${prog.names[reg.id] === nm ? 'primary' : ''} ${used.includes(nm) ? 'dim' : ''}" data-n="${esc(nm)}">${esc(nm)}</button>`).join('')}
      <button class="btn ghost" data-n="">${t('clearName')}</button></div>`);
    m.el.querySelectorAll('[data-n]').forEach((b) => b.addEventListener('click', () => {
      pushUndo();
      const nm = b.dataset.n;
      for (const [id, v] of Object.entries(prog.names)) if (v === nm) delete prog.names[id];
      if (nm) prog.names[reg.id] = nm; else delete prog.names[reg.id];
      m.close();
      persist();
      drawBoard();
    }));
    void anchor;
  }

  // ---------- hint / submit ----------
  // Highlights stay until the board changes or the next hint, so they are not lost behind the hint panel.
  let marks = [];
  function clearMarks() {
    marks.forEach(([d, cls]) => d.classList.remove(cls));
    marks = [];
    cardsEl.querySelectorAll('.card.hinted').forEach((c) => c.classList.remove('hinted'));
  }
  function mark(cells, cls = 'hint') {
    for (const [r, c] of cells) {
      const d = cellEls[r][c];
      d.classList.add(cls);
      marks.push([d, cls]);
    }
  }
  function flash(cells, cls = 'hint') {
    clearMarks();
    mark(cells, cls);
  }
  const hintEl = el.querySelector('.g-hint');
  const nameOf = (i) => esc(p.suspects[i].name);
  const joinWith = (a, word) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} ${t(word)} ${a[a.length - 1]}`);
  const names = (list) => joinWith(list.map(nameOf), 'and');
  const sq = ([r, c]) => t('hSquare', r + 1, c + 1);
  // several squares in one row or column: "row 4, column 3, 7 or 8"
  const sqs = (cells, word = 'or') => {
    const rows = [...new Set(cells.map((x) => x[0] + 1))], cols = [...new Set(cells.map((x) => x[1] + 1))];
    if (cells.length > 1 && rows.length === 1) return t('hSquare', rows[0], joinWith(cols.sort((a, b) => a - b), word));
    if (cells.length > 1 && cols.length === 1) return t('hSquare', joinWith(rows.sort((a, b) => a - b), word), cols[0]);
    return joinWith(cells.map(sq), word);
  };
  // (many squares: per row, "rij 1, kolom 4, 5 of 7; rij 2, kolom 7")
  const manySqs = (cells) => {
    if (cells.length <= 3) return sqs(cells);
    const l = [...cells].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const per = (k) => [...new Set(l.map((c) => c[k]))].map((n) => sqs(l.filter((c) => c[k] === n)));
    const [rows, cols] = [per(0), per(1)];
    return rows.length === 1 || cols.length === 1 ? sqs(l) : (cols.length < rows.length ? cols : rows).join('; ');
  };
  // a clue is quoted in full only the first time a hint names it
  const quoteOnce = (html) => { const seen = new Set(); return html.replace(/ \(<i>“[\s\S]*?”<\/i>\)/g, (q) => (seen.has(q) ? '' : (seen.add(q), q))); };
  // The hint box can be moved (drag its head) and resized (drag the corner), so it never has to cover the part of the
  // board the player is looking at; the place and size are kept on this device. A double tap on the head puts it back.
  const K_HINTBOX = 'murdoku.hintbox.v1';
  let boxAt = (() => { try { return JSON.parse(localStorage.getItem(K_HINTBOX)) || null; } catch { return null; } })();
  function placeHintBox() {
    const st = hintEl.style;
    if (!boxAt || hintEl.hidden) {
      if (!boxAt) for (const k of ['left', 'top', 'width', 'height', 'bottom', 'transform', 'maxHeight']) st[k] = '';
      return;
    }
    const vw = innerWidth, vh = innerHeight;
    const w = Math.min(Math.max(220, boxAt.w || hintEl.offsetWidth), vw - 8);
    st.width = w + 'px';
    st.transform = 'none';
    st.bottom = 'auto';
    if (boxAt.h) { st.height = Math.min(Math.max(110, boxAt.h), vh - 8) + 'px'; st.maxHeight = 'none'; } else { st.height = ''; st.maxHeight = ''; }
    const h = hintEl.offsetHeight;
    st.left = Math.min(Math.max(4, boxAt.left), vw - w - 4) + 'px';
    st.top = Math.min(Math.max(4, boxAt.top), vh - h - 4) + 'px';
  }
  function paintHint(html) {
    hintEl.innerHTML = `${html}<span class="hgrip" title="${t('hResize')}"></span>`;
    hintEl.hidden = false;
    placeHintBox();
  }
  // The whole head moves the box, also when the finger lands on one of its buttons (they fill most of the head):
  // a button only counts as pressed when the finger didn't move; once it moves, it drags and the click is dropped.
  // The strip above the head (the box's own padding, with the grab bar) drags too.
  let dropClick = false;
  hintEl.addEventListener('click', (e) => {
    if (!dropClick) return;
    dropClick = false;
    e.stopPropagation();
    e.preventDefault();
  }, true);
  hintEl.addEventListener('pointerdown', (e) => {
    if (e.button > 0) return;
    const grip = e.target.closest('.hgrip');
    const headEl = hintEl.querySelector('.g-hint-head');
    const head = !grip && (e.target.closest('.g-hint-head') || (e.target === hintEl && headEl && e.clientY <= headEl.getBoundingClientRect().bottom));
    if (!grip && !head) return;
    const onButton = !!(head && e.target.closest('button'));
    if (!onButton) e.preventDefault();
    const r = hintEl.getBoundingClientRect();
    const x0 = e.clientX, y0 = e.clientY;
    const slop = onButton ? 8 : 3; // (a finger on a button wobbles a little while tapping)
    let moved = false;
    dropClick = false;
    const move = (ev) => {
      if (ev.pointerId !== e.pointerId) return;
      const dx = ev.clientX - x0, dy = ev.clientY - y0;
      if (!moved && Math.hypot(dx, dy) < slop) return;
      moved = true;
      ev.preventDefault();
      boxAt = grip
        ? { left: r.left, top: r.top, w: r.width + dx, h: r.height + dy }
        : { ...boxAt, left: r.left + dx, top: r.top + dy, w: boxAt?.w || r.width };
      placeHintBox();
    };
    const up = (ev) => {
      if (ev.pointerId !== e.pointerId) return;
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', up);
      if (moved) {
        localStorage.setItem(K_HINTBOX, JSON.stringify(boxAt));
        dropClick = onButton; // (the click that follows the release is not a press of that button)
        if (dropClick) setTimeout(() => { dropClick = false; }, 400);
      }
    };
    addEventListener('pointermove', move, { passive: false });
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
  });
  hintEl.addEventListener('dblclick', (e) => {
    if (!e.target.closest('.g-hint-head') || e.target.closest('button')) return;
    boxAt = null;
    localStorage.removeItem(K_HINTBOX);
    placeHintBox();
  });
  addEventListener('resize', placeHintBox);
  // "X can't be on that square: then the rule '...' can no longer hold" (a rule of the puzzle, or of its chapter)
  const ruleWhy = (who, at, r) => (r.text ? t('hRuleClash', who, at, clueHtml(r.text)) : t('hChapterClash', who, at, esc(r.chapter)));
  // not there by what is said about this person themself: their own clue, or a sentence of the page about them
  const ownWhy = (who, at, i, w, cells = [w.cell]) => (w.ci != null ? t('hNotHereRef', who, at, partRef(i, w.ci)) + areaWhy(who, i, w.ci, cells) : t('hNotHereClue', who, at));
  // "in their own area": say which area that is and which area these squares are in, when the sentence doesn't name it
  function areaWhy(who, i, ci, cells) {
    const k = p.suspects[i].constraints[ci];
    const regs = k.type === 'in' ? [k.region] : k.type === 'any' && k.of?.length && k.of.every((x) => x.type === 'in') ? k.of.map((x) => x.region) : [];
    const nameOfReg = (id) => p.regions.find((r) => r.id === id)?.name;
    const here = [...new Set(cells.map(([r, c]) => cellAt(p, r, c).r))];
    if (!regs.length || ![...regs, ...here].every(nameOfReg)) return '';
    const said = (k.text || p.suspects[i].clue || '').replace(/\*/g, '').toLowerCase();
    if (regs.every((id) => said.includes(nameOfReg(id).toLowerCase()))) return '';
    return ' ' + t('hAreaWhy', who, joinWith(regs.map(regName), 'or'), joinWith(here.map(regName), 'and'), cells.length);
  }
  const mustClue = (j) => ((p.suspects[j].constraints || []).some((k) => !k._rule && fromPage(p, j, k)) ? 'hMustClueRule' : 'hMustClue');
  function closeHint() {
    clearMarks();
    hintEl.hidden = true;
    hintEl.innerHTML = '';
  }
  // hidden facts: who holds a hidden role, what an unnamed area is called
  const normKey = (x) => String(x ?? '').trim().toLowerCase();
  const factOf = (key) => (key.startsWith('@')
    ? { kind: 'role', role: (p.roles || []).find((r) => '@' + normKey(r.id) === key) || { id: key.slice(1) } }
    : { kind: 'area', region: p.regions.find((r) => r.id === key) });
  const roleName = (f) => esc(f.role.name || f.role.id);
  const areaRef = (f) => t('hAreaRef', sq(labelCell(p, f.region)));
  const valueText = (f, v) => (f.kind === 'role' ? names(Array.isArray(v) ? v : [v]) : `<b>${esc(v)}</b>`);
  const valuesText = (f, vals) => joinWith(vals.map((v) => valueText(f, v)), 'or');
  const supposeText = (key, v) => {
    const f = factOf(key);
    return f.kind === 'role' ? t('hSupposeRole', valueText(f, v), roleName(f), Array.isArray(v) && v.length > 1) : t('hSupposeArea', areaRef(f), valueText(f, v));
  };
  const factQuestion = (f, vals) => (f.kind === 'role' ? t('hWhoRole', roleName(f), valuesText(f, vals)) : t('hWhatArea', areaRef(f), valuesText(f, vals)));
  const factAnswer = (f, v) => (f.kind === 'role' ? t('hRoleIs', valueText(f, v), roleName(f), Array.isArray(v) && v.length > 1) : t('hAreaIs', areaRef(f), valueText(f, v)));
  const hintId = (h) => (h.kind === 'general' ? `general:${h.rule}:${h.i ?? h.q ?? (h.group || h.who)?.join() ?? ''}:${h.reg ?? ''}:${h.out.join(';')}` : h.fact ? `${h.kind}:${h.fact.key}` : h.kind === 'exclude' ? `exclude:${h.i}:${h.out.join(';')}` : h.kind === 'mistake' ? `mistake:${h.what}:${h.i ?? ''}:${h.cell}` : h.kind === 'chain' ? `chain:${h.i ?? ''}:${h.out.join(';')}` : `${h.kind}:${h.i}`);
  // A step between "look here" and the full reasoning: where to look, without why (the squares that are wrong, the
  // square to try, the possibility to suppose), for the hints that would otherwise jump from a nudge to everything.
  const hasMid = (h) => (h.kind === 'mistake' && h.what === 'placed') || h.kind === 'notes' || h.kind === 'exclude' || (h.kind === 'general' && h.rule !== 'plain')
    || (h.kind === 'trial' && !!(h.trials?.[0]?.dead || h.trials?.[0]?.branch))
    || ((h.kind === 'fact' || h.kind === 'narrow') && !!h.trials?.[0]);
  const maxLevel = (h) => (h.kind === 'chain' ? 1 + chainPages(h).length : (h.kind === 'mistake' && h.what === 'placed') || h.kind === 'exclude' || h.kind === 'general' || h.partial ? 2 : 3) + (hasMid(h) ? 1 : 0) + Math.max(0, pagesOf(h).length - 1);
  // what the player has learned about hidden facts: { key: [possible values] } (named areas count too)
  const knowledge = () => {
    const k = { ...(prog.known || {}) };
    for (const [id, v] of Object.entries(prog.names)) k[id] = [v];
    return k;
  };
  function learn(key, values) {
    prog.known = { ...(prog.known || {}), [key]: values };
    persist();
  }
  // take the notes off squares a hint ruled out: [[suspect, r, c], ...]
  function dropNotes(list) {
    for (const [who1, r, c] of list) {
      const k = key(r, c);
      if (!prog.notes[k]) continue;
      prog.notes[k] = prog.notes[k].filter((j) => j !== who1);
      if (!prog.notes[k].length) delete prog.notes[k];
    }
  }
  // (the squares of one person that a hint ruled out)
  function learnOut(h) {
    const have = prog.known?.['#out'] || [];
    const add = h.out.map(([r, c]) => [h.i, r, c]).filter(([j, r, c]) => !have.some(([a, b, d]) => a === j && b === r && d === c));
    if (add.length) learn('#out', [...have, ...add]);
  }
  // the squares the player noted per suspect, and their own crosses
  const playerMarks = () => {
    const notes = p.suspects.map(() => []);
    // a cross wins over the notes in its corners: a crossed square is no option for anyone any more
    for (const [k, list] of Object.entries(prog.notes)) if (!hasX(k)) for (const i of list) notes[i]?.push(k.split(',').map(Number));
    return { notes, xs: [...prog.xManual, ...Object.keys(prog.xAuto).filter((k) => prog.xAuto[k].length)].map((k) => k.split(',').map(Number)) };
  };
  // Marks that contradict the solution: a cross where someone belongs, or notes for someone that leave out their square.
  function findMistake(sol) {
    const free = p.suspects.map((s, i) => i).filter((i) => !prog.placed[i]);
    for (const i of free) {
      const k = key(...sol[i]);
      if (prog.xManual.includes(k)) return { kind: 'mistake', what: 'cross', i, cell: sol[i] };
    }
    const { notes } = playerMarks();
    for (const i of free) {
      const k = key(...sol[i]);
      if (notes[i].length >= 2 && !(prog.notes[k] || []).includes(i)) return { kind: 'mistake', what: 'note', i, cell: sol[i] };
    }
    return null;
  }

  // Bring a suspect's card into view by scrolling only the box of cards (the row of cards on a phone, the column beside
  // the board elsewhere), never the page: scrolling the page would push the top of the board under the header.
  function showCard(card) {
    for (let box = card.parentElement; box && box !== el; box = box.parentElement) {
      const cs = getComputedStyle(box);
      const sx = /auto|scroll/.test(cs.overflowX) && box.scrollWidth > box.clientWidth;
      const sy = /auto|scroll/.test(cs.overflowY) && box.scrollHeight > box.clientHeight;
      if (!sx && !sy) continue;
      const b = box.getBoundingClientRect();
      const c = card.getBoundingClientRect();
      let dx = 0, dy = 0;
      if (sx) dx = c.left < b.left ? c.left - b.left - 8 : c.right > b.right ? c.right - b.right + 8 : 0;
      if (sy) dy = c.top < b.top ? c.top - b.top - 8 : c.bottom > b.bottom ? c.bottom - b.bottom + 8 : 0;
      if (dx || dy) box.scrollBy({ left: dx, top: dy, behavior: 'smooth' });
      return;
    }
  }
  // The step between: where it is, not yet why.
  function midText(h, i, who) {
    const card = i !== undefined ? cardsEl.querySelector(`.card[data-i="${i}"]`) : null;
    if (card) { card.classList.add('hinted'); showCard(card); }
    if (h.kind === 'mistake') {
      mark([h.cell], 'bad');
      const how = h.rule || h.page ? t('hHowRule') : h.own === 'clue' ? t('hHowClue', who)
        : h.via ? t('hHowOthers') : h.steps ? t('hHowPlaced') : t('hHowTry');
      return `<p>${t('hPlacedWrong2', who, sq(h.cell), how)}</p>`;
    }
    if (h.kind === 'notes') {
      mark(h.wrong.map((w) => w.cell), 'gone');
      return `<p>${t('hNotesWrong2', who, h.wrong.length)}</p>`;
    }
    if (h.kind === 'exclude' && !h.drop.length) { // (nothing noted there: nothing "falls away")
      mark(h.out);
      return `<p>${t('hFact2Ex', who, sqs(h.out))}</p>`;
    }
    if (h.kind === 'exclude') {
      mark(h.options.filter(([r, c]) => !h.out.some(([a, b]) => a === r && b === c)));
      mark(h.out, 'gone');
      return `<p>${t('hExclude2', who, h.out.length)}</p>`;
    }
    if (h.kind === 'general') {
      mark(generalStays(h));
      mark(h.drop.length ? generalGone(h) : [], 'gone');
      if (h.rule === 'lines') return `<p>${t('hGen2Lines', names(h.group), linesName(h), h.hidden, outNames(h))}</p>`;
      if (h.rule === 'spots') return `<p>${onlyNeed(h.need)} ${t('hSpots2')}</p>`;
      if (h.rule === 'tied') return `<p>${t('hTied2', nameOf(h.m), joinWith(h.options.map((o) => String(o.line + 1)), 'or'), names(h.group.slice(1)), h.axis, h.group.length > 2)}</p>`;
      if (h.rule === 'quota') return `<p>${quotaText(h)} ${t('hQuota2')}</p>`;
      if (h.rule === 'voids') return `<p>${t('hVoid2', takenAreas(h.step.occ))}</p>`;
      if (h.rule === 'fills' && h.groups) return `<ul class="story">${crowdLines(h).map((x) => `<li>${x}</li>`).join('')}</ul><p>${t('hCrowd2')}</p>`;
      if (h.rule === 'fills') return `<p>${leastText(h)} ${t('hFill2')}</p>`;
      if (h.rule === 'only') return `<p>${onlyNeed(h.need)} ${h.proofs.length ? t('hOnly2', names(h.could)) : t('hOnly2One', names(h.who))}</p>`;
      if (!h.drop.length) return `<p>${h.note ? `${t('hNote2', who)} ` : ''}${h.whole ? t('hAll2', who) : h.rule === 'area' ? (h.left.length ? t('hFact2Some', who, generalArea(h), h.outside) : t('hFact2', who, generalArea(h), h.outside)) : h.rule === 'full' ? t('hFact2Full', regName(h.reg), names([...new Set(h.out.map((o) => o[0]))])) : t('hFact2Blocks', nameOf(h.q), sqs(h.out.map(([, r, c]) => [r, c]).filter(([r, c], q, a) => a.findIndex((b) => b[0] === r && b[1] === c) === q)))}</p>`;
      return `<p>${h.whole ? t('hAll2', who) : h.rule === 'blocks' ? t('hGen2Blocks', nameOf(h.q)) : h.rule === 'full' ? t('hGen2Full', regName(h.reg), names([...new Set(h.drop.map((o) => o[0]))])) : t('hGen2Area', who, generalArea(h), h.outside, h.left.length)}</p>`;
    }
    const tr = h.trials[0];
    if (h.kind === 'trial') {
      mark(h.options.filter(([r, c]) => r !== tr.cell[0] || c !== tr.cell[1]));
      mark([tr.cell], 'gone');
      return `<p>${t('hTry2', who, h.options.length, sq(tr.cell))}</p>`;
    }
    return `<p>${t('hTryFact2', supposeText(tr.hyp.key, tr.hyp.value).replace(/:\s*$/, ''))}</p>`;
  }
  // Show the hint panel. Level 1 says where to look, (a step between: where exactly,) then the key reason, the answer.
  function showHint(h, level) {
    clearMarks();
    const i = h.i;
    const who = i !== undefined ? nameOf(i) : '';
    const card = i !== undefined ? cardsEl.querySelector(`.card[data-i="${i}"]`) : null;
    const lookAt = () => {
      card?.classList.add('hinted');
      if (card) showCard(card);
    };
    const top = maxLevel(h);
    let body = '';
    let foot = '';
    const seen = Math.max(prog.hint?.seen || 1, level);
    const back = level > 1 ? `<button class="btn small hback" title="${t('hBack')}" aria-label="${t('hBack')}">${ic('chev')}</button>` : '';
    const toAnswer = h.kind !== 'chain' && !((h.kind === 'mistake' && h.what === 'placed') || h.kind === 'exclude' || h.kind === 'general' || h.partial); // (the last step is the answer)
    if (level < top) foot = `${back}<button class="btn small primary hmore">${toAnswer && level === top - 1 ? t('hShowAnswer') : t('hMoreHelp')}</button>`;
    else if (h.kind === 'general' || (h.kind === 'chain' && !h.cell)) {
      const { notes } = playerMarks();
      const has = h.out.filter(([j, r, c]) => notes[j].some(([a, b]) => a === r && b === c));
      const js = [...new Set(has.map((o) => o[0]))];
      foot = has.length ? `${back}<button class="btn small primary hdrop">${js.length === 1 ? t('hDropNotes', nameOf(js[0])) : t('hDropNotesAll')}</button>` : back;
    } else if (h.kind === 'exclude' || h.partial) {
      // notes the player still has on the squares that fell away: offer to take them off
      const mine = playerMarks().notes[i] || [];
      foot = h.out.some(([r, c]) => mine.some(([a, b]) => a === r && b === c)) ? `${back}<button class="btn small primary hdrop">${t('hDropNotes', who)}</button>` : back;
    } else if (i !== undefined && h.kind !== 'mistake') foot = `${back}<button class="btn small primary hplace">${t('hPlace', who)}</button>`;
    else foot = back;
    const noted = i !== undefined ? playerMarks().notes[i].length : 0;
    const answer = () => {
      body = `<p>${t('hAnswer', who, sq(h.cell))}</p>`;
      mark([h.cell]);
    };
    // (with the step in between, the steps after it are the old ones one later)
    const mid = hasMid(h);
    // (a long line of thought takes several steps, a few lines each: `page` is the one to show now, if it is one of them)
    const pages = pagesOf(h);
    const l0 = mid && level > 2 ? level - 1 : level;
    const page = pages.length && !(mid && level === 2) && l0 >= 2 && l0 < 2 + pages.length ? l0 - 2 : -1;
    const L = pages.length && l0 >= 2 + pages.length ? l0 - pages.length + 1 : l0;
    if (h.kind === 'chain') {
      const steps = chainPages(h);
      if (level === 1) {
        lookAt();
        const who1 = names([...new Set(h.parts.map((x) => x.i).filter((x) => x != null))]);
        body = `<p>${h.tidy ? t('hTidy1', who1) : h.cell ? t(h.parts.every((x) => x.kind === 'exclude' && x.i === h.i) ? 'hChain1Own' : 'hChain1', who) : t('hChain1Out', steps.length)}</p>`;
        if (h.tidy) for (const x of h.parts) cardsEl.querySelector(`.card[data-i="${x.i}"]`)?.classList.add('hinted');
      } else {
        const pg = steps[level - 2];
        if (pg.i != null) { const c = cardsEl.querySelector(`.card[data-i="${pg.i}"]`); if (c) { c.classList.add('hinted'); showCard(c); } }
        body = pg.html;
        mark(pg.stay);
        mark(pg.gone, 'gone');
        if (level === top) {
          // from now on the hints build on this
          const have = prog.known?.['#out'] || [];
          const add = h.out.filter(([j, r, c]) => !have.some(([a, b, d]) => a === j && b === r && d === c));
          if (add.length && !h.tidy) learn('#out', [...have, ...add]);
          for (const x of h.parts) if (x.fact) learn(x.fact.key, x.left);
        } else foot = `${back}<button class="btn small primary hmore">${t('hWalkNext')}</button>`;
      }
    } else if (page >= 0) {
      const pg = pages[page];
      const last = page === pages.length - 1;
      const lead = page ? '' : h.kind === 'exclude' ? `<p>${h.drop.length ? t('hExcludeIntro', who, h.out.length) : t('hFact3Ex', who)}</p>` : h.kind === 'trial' ? `<p>${t('hTryOne', who, h.options.length)}</p>` : h.kind === 'general' ? `<p>${onlyNeed(h.need)} ${onlyCould(h)}</p>` : '';
      body = `${pg.crumbs.length ? `<p class="muted">${t('hWalkWith', pg.crumbs.map((x) => x.text).join('; '))}</p>` : ''}${lead}<ul class="story">${pg.items.map((x) => `<li>${x}</li>`).join('')}</ul>${last && h.kind === 'exclude' ? remember(h) : last && h.kind === 'general' ? onlyEnd(h) : ''}${!last && toAnswer ? `<p><button class="btn small hskip">${t('hShowAnswer')}</button></p>` : ''}`;
      mark(pg.crumbs.map((x) => x.cell).filter(Boolean));
      if (h.kind === 'general' && last) { mark(generalStays(h)); mark(generalGone(h), 'gone'); } else mark(pg.cells, 'gone');
      if (last && h.kind === 'exclude') learnOut(h);
      if (!last) foot = `${back}<button class="btn small primary hmore">${t('hWalkNext')}</button>`;
    } else if (mid && level === 2) body = midText(h, i, who);
    else if (h.kind === 'mistake') {
      if (h.what === 'placed') {
        if (L === 1) body = `<p>${t('hPlacedWrong1')}</p>`;
        else {
          const at = sq(h.cell);
          if (h.why) body = `<p>${t('hintWrongWhy', who)}</p>`;
          else if (h.rule) body = `<p>${ruleWhy(who, at, h.rule)}</p>`;
          else if (h.via) body = viaText(who, at, h, i);
          else if (h.steps) body = `<p>${t('hNotHere', who, at)} ${h.steps.map((st) => stepText({ ...st, cells: [h.cell], one: true }, i)).join(' ')}</p>`;
          else if (h.trial) body = `<p>${t('hNotHereTry', who, at)}</p><ul class="story"><li>${story(h.trial)}</li></ul>`;
          else if (h.own === 'clue') body = `<p>${ownWhy(who, at, i, h)}</p>`;
          else body = `<p>${t('hintWrongDeep', who)}</p>`;
          mark([h.cell], 'bad');
        }
      } else if (h.what === 'cross') {
        if (L === 1) body = `<p>${t('hCrossWrong1')}</p>`;
        else if (L === 2) { body = `<p>${t('hCrossWrong2', h.cell[0] + 1)}</p>`; mark(Array.from({ length: p.cols }, (_, c) => [h.cell[0], c])); }
        else {
          body = `<p>${t('hCrossWrong3', who)}</p>`;
          mark([h.cell], 'bad');
          foot = `${back}<button class="btn small primary hfix">${t('hRemoveCross')}</button>`;
        }
      } else if (h.what === 'note') {
        lookAt();
        if (L === 1) body = `<p>${t('hNoteWrong1', who)}</p>`;
        else if (L === 2) {
          const reg = cellAt(p, ...h.cell).r;
          body = `<p>${t('hNoteWrong2', who)}</p>`;
          mark(cellsOf(reg));
        } else {
          body = `<p>${t('hNoteWrong3', who)}</p>`;
          mark([h.cell]);
          foot = `${back}<button class="btn small primary hfix">${t('hAddNote', who)}</button>`;
        }
      }
    } else if (h.kind === 'notes') {
      lookAt();
      if (L === 1) body = `<p>${t('hLookNotes', who)}</p>`;
      else if (L === 2) {
        body = `<ul>${notesItems(h).map((x) => `<li>${x}</li>`).join('')}</ul>`;
        mark(h.wrong.map((w) => w.cell), 'gone');
      } else answer();
    } else if (h.kind === 'general') {
      // one line of thought that clears many squares at once
      lookAt();
      if (L === 1) {
        body = `<p>${h.rule === 'tied' ? t('hTied1', names(h.group), tiedRefs(h)) : h.rule === 'quota' ? t('hQuota1', quotaText(h)) : h.rule === 'voids' ? t('hVoid1', h.step.n, h.step.rule?.text ? t('hQuote', clueHtml(h.step.rule.text)) : '') : h.rule === 'plain' ? t('hNotePlain1', who) : h.whole ? t(h.note ? 'hAll1Note' : 'hAll1', who) : h.rule === 'lines' ? t('hGen1Lines', linesName(h), names(h.group), h.hidden) : h.rule === 'only' || h.rule === 'spots' ? t(h.rule === 'spots' ? 'hSpots1' : 'hOnly1', onlyNeed(h.need)) : h.rule === 'fills' ? (h.groups ? t('hCrowd1', linesName(h)) : t('hFill1', regName(h.reg))) : h.note ? t('hNote1', who, generalArea(h), h.outside) : h.rule === 'blocks' ? t('hGen1Blocks', nameOf(h.q)) : h.rule === 'full' ? t('hGen1Full', regName(h.reg)) : t('hGen1Area', who, generalArea(h), h.outside)}</p>`;
        if (h.rule !== 'plain' && !h.whole) mark(['blocks', 'lines', 'only', 'spots', 'fills', 'voids', 'tied', 'quota'].includes(h.rule) ? (h.proofs ? [...h.at, ...h.proofs.flatMap((x) => x.cells)] : h.at) : (h.more || [h]).flatMap((x) => cellsOf(x.reg)));
      } else {
        body = generalText(h);
        mark(h.note ? h.stay : generalStays(h));
        mark(h.drop.length ? generalGone(h) : [], 'gone');
        const have = prog.known?.['#out'] || [];
        const add = h.out.filter(([j, r, c]) => !have.some(([a, b, d]) => a === j && b === r && d === c));
        if (add.length) learn('#out', [...have, ...add]);
        if (h.note && !prog.known?.['#asked']?.includes(h.i)) learn('#asked', [...(prog.known?.['#asked'] || []), h.i]);
      }
    } else if (h.kind === 'exclude') {
      // nobody can be placed yet: a smaller step that holds up, a few squares of one person ruled out
      lookAt();
      if (L === 1) {
        body = `<p>${h.drop.length ? t('hLookExclude', who, h.out.length) : t('hFact1Ex', who)}</p>`;
        if (h.drop.length) mark(h.options);
      } else {
        body = `<p>${h.drop.length ? t('hExcludeIntro', who, h.out.length) : t('hFact3Ex', who)}</p><ul>${excludeItems(h).map((x) => `<li>${x}</li>`).join('')}</ul>${h.toward != null ? `<p class="muted">${t('hToward', nameOf(h.toward))}</p>` : ''}${remember(h)}`;
        mark(h.out, h.drop.length ? 'gone' : undefined);
        // from now on the hints build on this
        learnOut(h);
      }
    } else if (h.kind === 'deduce') {
      // the reason that rules out a square the player still thinks is possible (not crossed, and noted if they made notes)
      const open = (c) => {
        const k = key(...c);
        if (prog.xManual.includes(k) || (prog.xAuto[k] && prog.xAuto[k].length)) return false;
        // (the same rule as in the hint search: a square without any notes is not ruled out by the notes)
        const all = playerMarks().notes;
        const at = (list) => list.some(([r, cc]) => r === c[0] && cc === c[1]);
        return !all[i].length || at(all[i]) || !all.some(at);
      };
      const fresh = h.steps.filter((st) => st.cells.some(open));
      const pool = fresh.length ? fresh : h.steps;
      const keyStep = [...pool].reverse().find((st) => st.tech !== 'block') || pool[0] || null;
      if (L === 1) {
        lookAt();
        body = `<p>${noted > 1 ? t('hLookNotes', who) : t('hLookAt', who)}</p>`;
      } else if (L === 2) {
        lookAt();
        body = `<p>${keyStep ? nudge(keyStep, i) : t('hAlready', who)}</p>`;
        if (keyStep?.tech === 'demand') mark(keyStep.spots);
        if (keyStep && (keyStep.tech === 'rowNeed' || keyStep.tech === 'colNeed')) {
          const line = [];
          for (let x = 0; x < (keyStep.tech === 'rowNeed' ? p.cols : p.rows); x++) line.push(keyStep.tech === 'rowNeed' ? [keyStep.line, x] : [x, keyStep.line]);
          mark(line);
        }
      } else {
        const items = h.steps.map((st) => stepText(st, i)).filter(Boolean);
        answer();
        if (items.length) body += `<p class="muted">${t('hBecause')}</p><ul>${items.map((x) => `<li>${x}</li>`).join('')}</ul>`;
      }
    } else if (h.kind === 'trial' || h.kind === 'cases') {
      if (L === 1) {
        lookAt();
        body = `<p>${noted > 1 ? t('hLookNotes', who) : t('hLookAt', who)}</p>`;
      } else if (L === 2) {
        lookAt();
        if (h.kind === 'trial' && h.trials.length && (h.trials[0].dead || h.trials[0].branch)) {
          const tr = h.trials[0];
          body = `<p>${t('hTryOne', who, h.options.length)}</p><ul class="story"><li>${story(tr)}</li></ul>${h.trials.length > 1 ? `<p>${t('hOthersToo')}</p>` : ''}`;
          mark(h.options.filter(([r, c]) => r !== tr.cell[0] || c !== tr.cell[1]));
          mark([tr.cell], 'gone');
        } else if (h.kind === 'cases') {
          const f = factOf(h.fact.key);
          body = `<p>${t('hCases1', factQuestion(f, h.live.map((c) => c.value)), who)}</p>`;
        } else { body = `<p>${t('hTrial1', who, h.options.length)}</p>`; mark(h.options); }
      } else answer();
    } else if (h.kind === 'fact' || h.kind === 'narrow') {
      const f = factOf(h.fact.key);
      if (f.kind === 'area') mark(cellsOf(h.fact.key));
      if (L === 1) {
        body = `<p>${f.kind === 'role' ? t('hThinkRole', roleName(f)) : t('hThinkArea', areaRef(f))}</p>`;
      } else if (L === 2) {
        const tr = h.trials[0];
        body = `<p>${t('hTryThis')}</p><ul class="story"><li>${story(tr)}</li></ul>${h.trials.length > 1 ? `<p>${t('hOthersToo')}</p>` : ''}`;
      } else {
        const left = h.kind === 'fact' ? factAnswer(f, h.value)
          : h.pool && h.left.length > 3 ? t('hLeftPool', roleName(f), h.left[0].length, names(h.pool), h.sure.length ? names(h.sure) : '')
          : t('hLeft', valuesText(f, h.left));
        body = `<p>${left}</p>`;
        // an area is learnt by naming it; the rest is remembered now
        if (f.kind === 'area' && h.kind === 'fact') foot = `${back}<button class="btn small primary hname">${t('hNameArea', esc(h.value))}</button>`;
        else learn(h.fact.key, h.kind === 'fact' ? [h.value] : h.left);
      }
    }
    // (who is left out of the story in silence: with the last of the reasoning, not with a bare answer)
    if (h.also?.length && h.kind !== 'chain' && !(h.kind === 'general' && page < 0) && level === (['trial', 'cases', 'fact', 'narrow'].includes(h.kind) ? top - 1 : top)) body += alsoText(h);
    // back / next / close in the head, which never scrolls away; only the text below scrolls
    paintHint(`<div class="g-hint-head"><b>💡<span class="hword"> ${t('hint')}</span></b><span class="hcount">${level}/${top}</span>
      <span class="hacts">${foot}</span><button class="iconbtn hclose" title="${t('close')}">${ic('close')}</button></div>
      <div class="g-hint-body">${quoteOnce(body)}</div>`);
    hintEl.querySelector('.hclose').addEventListener('click', closeHint);
    hintEl.querySelector('.hmore')?.addEventListener('click', () => hint(true));
    hintEl.querySelector('.hskip')?.addEventListener('click', () => goLevel(top));
    hintEl.querySelector('.hback')?.addEventListener('click', () => goLevel(level - 1));
    // swipe right: the step before; swipe left: the next step already seen
    let x0 = null;
    hintEl.onpointerdown = (e) => { x0 = e.target.closest('.g-hint-head, .hgrip') ? null : e.clientX; };
    hintEl.onpointerup = (e) => {
      if (x0 === null) return;
      const dx = e.clientX - x0;
      x0 = null;
      if (Math.abs(dx) < 50) return;
      if (dx > 0 && level > 1) goLevel(level - 1);
      else if (dx < 0 && level < seen) goLevel(level + 1);
    };
    hintEl.querySelector('.hplace')?.addEventListener('click', () => {
      pushUndo();
      if (h.kind === 'chain') dropNotes(h.out);
      place(i, ...h.cell);
      closeHint();
      commit();
    });
    hintEl.querySelector('.hdrop')?.addEventListener('click', () => {
      pushUndo();
      dropNotes(h.out.map((o) => (o.length === 3 ? o : [i, ...o])));
      closeHint();
      commit();
    });
    hintEl.querySelector('.hfix')?.addEventListener('click', () => {
      pushUndo();
      const k = key(...h.cell);
      if (h.what === 'cross') setX(k, false);
      else prog.notes[k] = [...(prog.notes[k] || []), i];
      closeHint();
      commit();
    });
    hintEl.querySelector('.hname')?.addEventListener('click', () => {
      pushUndo();
      for (const [id, v] of Object.entries(prog.names)) if (v === h.value) delete prog.names[id];
      prog.names[h.fact.key] = h.value;
      closeHint();
      persist();
      drawBoard();
    });
  }
  // --- general rules: "Albert can only be beside the piano in the saloon" ---
  // the squares the rule is about that do stay possible
  // "the hall, the treasury or the guard room": all areas the rule is about
  const generalArea = (h, word = 'or') => (h.more ? joinWith(h.more.map((x) => regName(x.reg)), word) : regName(h.reg));
  // (the squares that fall away, without those that stay possible for the one it is about)
  const generalGone = (h) => (h.drop.length ? h.drop : h.out).map(([, r, c]) => [r, c]).filter(([r, c]) => h.rule !== 'only' || !h.at.some((q) => q[0] === r && q[1] === c));
  const generalStays = (h) => (['blocks', 'lines', 'only', 'spots', 'fills', 'tied', 'quota'].includes(h.rule) ? h.at : h.rule === 'area' ? h.left : []);
  // "for Gaia's clue there has to be a bandit", "somebody has to be in row 10", "somebody has to stand beside a pot"
  const onlyNeed = (n) => (n.kind === 'clue' ? t('hOnlyClue', partRef(n.owner, n.ci), n.role ? roleOf(n.role) : '', n.min)
    : n.kind === 'line' ? `${t('hOnlyLine', t(n.axis ? 'hColN' : 'hRowN', n.line + 1))}${n.tight ? ` ${cap(tightText(n.tight))}.` : ''}` : `${cap(t('rDemand', demandWhat(n), n.min, demandQuote(n)))}.`);
  // "exactly two rows stay empty, and those can only be rows 2, 4, 9 and 12 (clues of Filip and Igor)"
  const tightText = (x) => t('hTight', x.k, t(x.axis ? 'colsWord' : 'rowsWord'), joinWith(x.may.map((l) => String(l + 1)), x.k === 1 && x.may.length > 1 ? 'or' : 'and'), x.by.length ? names(x.by) : '', x.may.length === x.k);
  // "whichever it is, row 7 is taken": which clues tie those people together
  const tiedRefs = (h) => joinWith(h.refs.map((r) => partRef(r.o, r.ci)), 'and');
  const lineNo = (axis, ...l) => t(axis ? 'hColN' : 'hRowN', joinWith(l.map((x) => String(x + 1)), 'or'));
  const linesOrOne = (h) => (h.lines.length > 1 ? linesName(h) : lineNo(h.axis, h.lines[0]));
  // "exactly 2 people are hunter", "at most 3 people may stand beside a catapult"
  const quotaText = (h) => (h.tasks ? t('hQuotaTasks', h.max, joinWith(h.tasks.map(roleOf), 'and'), h.exact)
    : h.need.role ? t('hQuotaRole', h.max, roleOf(h.need.role), h.exact)
      : t('hQuotaDo', h.max, demandWhat(h.need), demandQuote(h.need), h.exact));
  const lineOne = (l) => t(l.axis ? 'hColN' : 'hRowN', l.n + 1);
  // "No area may be empty: so somebody is in A, in B and in C" once, and one line for every other group
  const crowdLines = (h) => {
    const same = new Map();
    for (const g of h.groups) {
      const d = g.kind === 'need' && g.need.kind === 'demand' && g.need.test.type === 'in' && g.need.min === 1;
      const key = d ? `in${g.need.rule?.text || ''}` : g;
      same.set(key, [...(same.get(key) || []), g]);
    }
    return [...same.values()].map((l) => {
      const [g] = l;
      if (l.length > 1) return t('hCrowdIn', joinWith(l.map((x) => regName(x.need.test.region)), 'and'), demandQuote(g.need));
      if (g.kind === 'person') return t('hCrowdPerson', nameOf(g.i), t(g.axis ? 'hColN' : 'hRowN', joinWith(g.lines.map((x) => String(x + 1)), 'or')));
      return g.kind === 'area' ? leastText(g) : onlyNeed(g.need);
    });
  };
  const leastText = (h) => {
    const l = h.least;
    if (l.how === 'sure' && l.n === 1) return t('hFillOne', nameOf(l.who[0]), regName(h.reg));
    if (l.how === 'lines') return t('hFillLines', linesName(l), regName(h.reg), l.n);
    if (l.how === 'victim') return t('hFillVictim', nameOf(l.who[0]), regName(h.reg));
    return l.how === 'with' ? t('hFillWith', nameOf(l.who[0]), regName(h.reg), partRef(l.who[0], l.ci), l.n) : t('hFillSure', names(l.who), regName(h.reg), l.n);
  };
  const linesName = (h) => t(h.axis ? 'hColsN' : 'hRowsN', joinWith(h.lines.map((x) => String(x + 1)), 'and'));
  const outNames = (h) => names([...new Set((h.drop.length ? h.drop : h.out).map((o) => o[0]))]);
  // "Gaia is in the saloon in any case (her clue). Albert was with exactly one other person (his clue). So Albert and
  // Gaia are there together, and nobody else fits in." `me`: the person the story supposes there
  function fullLine(st, me) {
    const saysIn = (k, reg) => (k.type === 'in' && k.region === reg) || (k.type === 'all' && (k.of || []).some((x) => saysIn(x, reg)));
    const parts = [];
    for (const j of st.who) {
      if (j === me) continue;
      const ci = (p.suspects[j].constraints || []).findIndex((k) => saysIn(k, st.reg));
      parts.push(prog.placed[j] ? t('hFullPlaced', nameOf(j), regName(st.reg)) : t('hFullSure', nameOf(j), regName(st.reg), ci >= 0 ? partRef(j, ci) : ''));
    }
    const there = [...st.who.map(nameOf), ...(st.extra ? [t(st.extraRole ? 'rFullRole' : 'rFullOther', st.extra, st.extraRole ? roleOf(st.extraRole) : '')] : [])];
    if (st.extra) parts.push(t(st.extraRole ? 'hFullAsks' : 'hFullAsksOne', partRef(st.extraBy, st.extraCi), st.extraRole ? roleOf(st.extraRole) : ''));
    parts.push(cap(fullLimit(st)));
    // (it is the one who would join who allows no more people: only that one doesn't fit in)
    if (st.limJ !== null && st.limJ !== me && !st.who.includes(st.limJ)) return `${parts.join('. ')}. ${t('hFullNotHim', nameOf(st.limJ), joinWith(there, 'and'), regName(st.reg))}`;
    return `${parts.join('. ')}. ${t('hFullSo', joinWith(there, 'and'), regName(st.reg), st.who.length + st.extra)}`;
  }
  // "that clue asks for a bandit, and that can only be Albert then: so Albert is beside the piano"
  const neededLine = (st, j, left) => t('hGenNeeded', partRef(st.owner, st.ci), st.role ? roleOf(st.role) : '', nameOf(j), left.length && left.length <= 4 ? sqs(left) : '');
  // the lines of a hint about wrong notes
  function notesItems(h) {
    const i = h.i;
    const who = nameOf(i);
    // why each wrongly noted square is ruled out (from the clues and the placed people, never from the notes)
    // (squares that fall to the same part of the clue or the same rule go together)
    // (and squares with exactly the same reasons: never the same sentence for one square after the other)
    const plain = (st) => ({ ...st, cells: 0, cell: 0, round: 0, lost: 0 });
    const sameSteps = (w) => (!w.via && w.steps?.length && !w.steps.some((s) => s.need) ? `s${JSON.stringify(w.steps.map(plain))}` : null);
    const sameWhy = (w) => (w.own === 'occ' ? 'occ' : !w.rule && !w.own ? sameSteps(w) : w.rule ? `r${JSON.stringify(w.rule)}` : w.own === 'clue' ? `c${w.ci}` : null);
    // (many squares that all fail one clue about one other person: where that person can still be says it for all)
    const pairOf = (w) => (!w.via && !w.rule && !w.own && w.steps?.length === 1 && w.steps[0].tech === 'pair' && w.steps[0].need?.left ? `p${w.steps[0].owner}/${w.steps[0].other}` : null);
    const many = (k) => k && h.wrong.filter((w) => pairOf(w) === k).length >= 3;
    const groups = [];
    for (const w of h.wrong) {
      const k = many(pairOf(w)) ? pairOf(w) : sameWhy(w);
      const g = k && groups.find((x) => x.k === k);
      if (g) g.cells.push(w.cell); else groups.push({ k, w, cells: [w.cell] });
    }
    // (every square its own row or column that is too small: said once, "in a single row or column")
    const few = (w) => (!w.via && !w.rule && !w.own && w.steps?.length === 1 && w.steps[0].few && w.steps[0].few.lines.length === 1 ? `f${w.steps[0].owner}/${w.steps[0].ci}/${w.steps[0].few.need}` : null);
    const fews = new Map();
    for (const g of groups) if (few(g.w)) fews.set(few(g.w), [...(fews.get(few(g.w)) || []), g]);
    for (const l of fews.values()) if (l.length >= 3) for (const g of l) g.w = { ...g.w, steps: [{ ...g.w.steps[0], few: { ...g.w.steps[0].few, any: true } }] };
    // (what reads the same goes together, whatever the squares)
    const text = ({ w, cells }) => itemOf(w, cells, '#AT#');
    const merged = new Map();
    for (const g of groups) { const k = text(g); if (merged.has(k)) merged.get(k).cells.push(...g.cells); else merged.set(k, { ...g, cells: [...g.cells] }); }
    const inOrder = (l) => [...l].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    return [...merged.values()].map((g) => itemOf(g.w, inOrder(g.cells)));
    function itemOf(w, cells, as) {
      // (many squares: per row, "rij 1, kolom 4, 5 of 7; rij 2, kolom 7")
      let at = manySqs(cells);
      if (as) at = as;
      if (w.rule) return ruleWhy(who, at, w.rule);
      if (w.own) return w.own === 'occ' ? t('hNotHereOcc', who, at) : ownWhy(who, at, i, w, cells);
      if (w.via) return viaText(who, at, w, i);
      if (cells.length >= 3 && many(pairOf(w))) {
        const { left, j } = w.steps[0].need;
        return `${t('hNotHere', who, at)} ${stepText({ ...w.steps[0], need: null, cells: [w.cell], one: true }, i)}${left.length && left.length <= 8 ? ` ${t('hNeedLeft', nameOf(j), sqs(left))}` : ''}`;
      }
      if (w.steps) return `${t('hNotHere', who, at)} ${w.steps.map((st) => stepText({ ...st, cells: [w.cell], one: true }, i)).join(' ')}`;
      return `${t('hNotHereTry', who, at)}<ul class="story"><li>${story(w.trial)}</li></ul>`;
    }
  }
  // the lines of a hint that rules out squares of one person
  // Squares whose story is the same word for word are told together: "suppose Vlad is on row 5, 8 or 10, column 12".
  const mergedCache = new WeakMap();
  function mergedTrials(h) {
    if (mergedCache.has(h)) return mergedCache.get(h);
    const per = new Map();
    for (const tr of h.trials) {
      const k = tr.rule || tr.branch || !tr.dead || !tr.cell ? sq(tr.cell || [per.size, -9]) : JSON.stringify(storyParts(tr));
      const key = tr.cell && !tr.rule && !tr.branch && tr.dead ? k.split(sq(tr.cell)).join('#') : `own ${per.size}`;
      per.set(key, [...(per.get(key) || []), tr]);
    }
    const res = [...per.values()].map((l) => (l.length > 1 ? { ...l[0], also: l.map((tr) => tr.cell) } : l[0]));
    mergedCache.set(h, res);
    return res;
  }
  const atOf = (tr) => (tr.also ? manySqs(tr.also) : sq(tr.cell));
  function excludeItems(h) {
    const who = nameOf(h.i);
    // (several squares that go wrong for one and the same reason: that reason once, for all of them)
    const same = new Map();
    for (const tr of mergedTrials(h)) {
      const d = tr.dead;
      const rest = endSteps(tr);
      const k = rest.length ? `${d.j}|${reasons(rest, d.j)}` : `only ${sq(tr.cell)}`;
      same.set(k, [...(same.get(k) || []), { tr, rest }]);
    }
    return [...same.values()].map((l) => {
      const { tr, rest } = l[0];
      if (tr.rule) return ruleWhy(who, sq(tr.cell), tr.rule);
      if (l.length === 1) return `${t('hNotHereTry', who, atOf(tr))}<ul class="story"><li>${story(tr)}</li></ul>`;
      const taken = l.some((x) => x.tr.dead.steps.length > x.rest.length) ? ` ${t('hSameTaken', nameOf(tr.dead.j), who)}` : '';
      return `${t('hNotHereAny', who, manySqs(l.flatMap((x) => x.tr.also || [x.tr.cell])))}<ul class="story"><li>${t('hSameWhy', nameOf(tr.dead.j), reasons(rest, tr.dead.j))}${taken}</li></ul>`;
    });
  }
  // A hint in steps (see chainHint in explain.js): the small steps as pages of one hint, short ones together, and at the
  // end where they lead. Every page: { html, gone, stay: squares to mark, i: whose card }.
  const chainCache = new WeakMap();
  function chainPages(h) {
    if (chainCache.has(h)) return chainCache.get(h);
    const list = (l) => `<ul>${l.map((x) => `<li>${x}</li>`).join('')}</ul>`;
    const out = [];
    for (const x of h.parts) {
      if (x.kind === 'general') { out.push({ html: generalText(x), gone: generalGone(x), stay: generalStays(x), i: x.i, read: PAGE }); continue; }
      if (x.kind === 'notes') { out.push({ html: `<p>${t('hExcludeIntro', nameOf(x.i), x.wrong.length)}</p>${list(notesItems(x))}${alsoText(x)}`, gone: x.wrong.map((w) => w.cell), stay: [], i: x.i, read: 1 + x.wrong.length }); continue; }
      const lead = x.fact ? `<p>${t('hChainFact', factQuestion(factOf(x.fact.key), x.fact.values))}</p>` : `<p>${x.drop.length ? t('hExcludeIntro', nameOf(x.i), x.out.length) : t('hFact3Ex', nameOf(x.i))}</p>`;
      const end = alsoText(x) + (x.fact ? `<p><b>${x.kind === 'fact' ? factAnswer(factOf(x.fact.key), x.value) : t('hLeft', valuesText(factOf(x.fact.key), x.left))}</b></p>` : '');
      const pages = pagesOf(x, PAGE + 2);
      if (!pages.length) {
        const items = x.fact ? x.trials.map((tr) => story(tr)) : excludeItems(x);
        out.push({ html: `${lead}${x.fact ? `<ul class="story">${items.map((y) => `<li>${y}</li>`).join('')}</ul>` : list(items)}${end}`, gone: x.out, stay: [], i: x.i, read: x.read ?? PAGE });
        continue;
      }
      pages.forEach((pg, q) => out.push({
        html: `${pg.crumbs.length ? `<p class="muted">${t('hWalkWith', pg.crumbs.map((y) => y.text).join('; '))}</p>` : ''}${q ? '' : lead}<ul class="story">${pg.items.map((y) => `<li>${y}</li>`).join('')}</ul>${q === pages.length - 1 ? end : ''}`,
        gone: pg.cells, stay: pg.crumbs.map((y) => y.cell).filter(Boolean), i: x.i, read: PAGE,
      }));
    }
    // short ones after each other share a page
    const pages = [];
    for (const pg of out) {
      const prev = pages[pages.length - 1];
      if (prev && prev.read + pg.read <= PAGE) {
        prev.html += pg.html;
        prev.gone = [...prev.gone, ...pg.gone];
        prev.stay = [...prev.stay, ...pg.stay];
        prev.read += pg.read;
        prev.i = undefined;
      } else pages.push({ ...pg });
    }
    if (h.cell) {
      const why = h.end.map((st) => stepText(st, h.i)).filter(Boolean);
      pages.push({ html: `<p>${t('hAnswer', nameOf(h.i), sq(h.cell))}</p>${why.length ? `<p class="muted">${t('hBecause')}</p>${list(why)}` : `<p class="muted">${t('hChainLeft', nameOf(h.i))}</p>`}`, gone: [], stay: [h.cell], i: h.i, read: PAGE });
    } else if (h.drop.length && !h.tidy) pages[pages.length - 1].html += `<p><b>${t('hChainSo', h.drop.length)}</b></p>`;
    chainCache.set(h, pages);
    return pages;
  }
  // The lines of a story about a whole area: "nobody else fits in" once for everybody
  function areaLines(h) {
    const tr = h.story;
    const lines = [];
    const told = new Set();
    const full = (steps) => {
      for (const st of steps) {
        if (st.tech !== 'full' || st.over) continue;
        const k = `${st.reg}/${[...st.who].sort().join()}/${st.limJ}/${st.limRole}`;
        if (!told.has(k)) { told.add(k); lines.push(fullLine(st, h.outside ? -1 : h.i)); }
      }
      return steps.filter((st) => st.tech !== 'full' || st.over);
    };
    const end = tr.dead ? tr.dead.steps || [] : tr.steps;
    for (const c of tr.chain) {
      const rest = full(c.steps);
      if (!rest.length) continue;
      if (rest.length === 1 && rest[0].tech === 'needed') { lines.push(neededLine(rest[0], c.j, c.narrow ? c.left : [c.cell])); continue; }
      const own = c.narrow ? c.out.filter(([r, k]) => rest.some((st) => st.cells?.some((q) => q[0] === r && q[1] === k))) : null;
      lines.push(c.narrow ? narrowLine({ ...c, steps: rest, out: own.length ? own : c.out }, [c.j]) : t('hThen', nameOf(c.j), sq(c.cell), reasons(rest, c.j)));
    }
    if (tr.dead?.lacks) {
      const l = tr.dead.lacks;
      lines.push(t('hGenLacks', partRef(l.owner, l.ci), l.role ? roleOf(l.role) : '', nameOf(l.owner), joinWith(l.who.map(nameOf), 'and'), l.who.length > 1));
    } else if (tr.dead) {
      full(end);
      // (the last line as in any other story, without what was said above)
      const strip = (steps) => (steps || []).filter((st) => st.tech !== 'full' || st.over);
      const d = { ...tr.dead, steps: strip(tr.dead.steps), ...(tr.dead.per ? { per: tr.dead.per.map((x) => ({ ...x, steps: strip(x.steps) })) } : {}) };
      const last = document.createElement('div');
      last.innerHTML = story({ hyp: { i: h.i, cell: h.out[0].slice(1) }, chain: [], dead: d });
      lines.push(last.querySelector('li').innerHTML);
    } else {
      const rest = full(end);
      for (const st of rest) lines.push(st.tech === 'needed' ? neededLine(st, h.i, tr.left) : t(h.whole ? 'hAllLess' : 'hGenLess', nameOf(h.i), st.cells.length <= 4 ? sqs(st.cells) : t('hSquaresN', st.cells.length), reasons([st], h.i)));
    }
    return lines.map((x) => { const s = x.trim().replace(/[;.]\s*((?:<\/[^>]+>)*)$/, '$1'); return `${s.replace(/^((?:<[^>]+>|\s)*)(.)/, (m, tags, c) => tags + c.toUpperCase())}.`; });
  }
  // (nothing noted for them: nothing to cross off, but good to know)
  const remember = (h) => (h.drop.length ? '' : h.note ? `<p>${t('hNote3', nameOf(h.i), h.stay.length)}</p>` : `<p class="muted">${t('hRemember')}</p>`);
  // (the same squares for everybody: said once, at the start)
  const sameSpots = (h) => h.at.length <= 4 && h.proofs.every((x) => String([...x.cells].sort()) === String([...h.at].sort()));
  const onlyCould = (h) => t('hOnlyCould', names(h.could), sameSpots(h) ? sqs(h.at) : '');
  function onlyItem(h, x) {
    const l = areaLines({ ...h, ...x, outside: false });
    return `${t('hOnlyNot', nameOf(x.i), x.cells.length <= 4 && !sameSpots(h) ? sqs(x.cells) : '')}${l.length > 1 ? `<ul>${l.map((y) => `<li>${y}</li>`).join('')}</ul>` : ` ${l[0]}`}`;
  }
  const onlyEnd = (h) => `<p><b>${t('hOnlySo', names(h.who), h.at.length > 6 ? t('hYellowN', h.at.length) : sqs(h.at), h.who.length > 1)}</b> ${h.drop.length ? t('hGenGone', h.drop.length) : ''}</p>${remember(h)}`;
  // "Viggo is not in your notes, but can't be in rows 9 and 10 either: ...": people the hint leaves out, whom the player
  // has no notes for. In short why, or that an earlier hint showed it.
  function alsoText(h) {
    const where = (x) => (x.lines ? t('hAlsoIn', x.lines.lines.length > 1 ? linesName(x.lines) : lineNo(x.lines.axis, x.lines.lines[0])) : x.cells.length <= 4 ? t('hAlsoOn', sqs(x.cells)) : '');
    const item = (x) => {
      if (x.earlier) return t('hAlsoEarlier', nameOf(x.i), where(x));
      const l = areaLines({ i: x.i, reg: x.reg, story: x.story, out: x.out, drop: [], outside: false });
      const head = t('hAlso', nameOf(x.i), where(x));
      // (one line: "... can't be there either: in the saloon there would be too many people then", without "that can't be")
      if (l.length === 1) {
        const el = document.createElement('div');
        el.innerHTML = l[0];
        const b = el.firstChild;
        const plain = b?.nodeName === 'B' && el.textContent.slice(b.textContent.length).trim().length <= 1 ? `${b.innerHTML.replace(/\.$/, '')}.` : l[0];
        const lead = t('hSelfStuck', '').replace(/[\s.]+$/, '');
        if (plain.toLowerCase().startsWith(lead)) return `${head.replace(/\.$/, '')}: ${plain.slice(lead.length).trim()}`;
        return `${head} ${plain}`;
      }
      return `${head}<ul>${l.map((y) => `<li>${y}</li>`).join('')}</ul>`;
    };
    return (h.also || []).map((x) => `<div class="halso">${item(x)}</div>`).join('');
  }
  // (before the conclusion, which is the last bold line)
  function generalText(h) {
    const html = generalMain(h);
    if (!h.also?.length) return html;
    const at = html.lastIndexOf('<p><b>');
    return at > 0 ? html.slice(0, at) + alsoText(h) + html.slice(at) : html + alsoText(h);
  }
  function generalMain(h) {
    if (h.rule === 'plain') return `<p>${t('hNotePlain', nameOf(h.i), h.stay.length)}</p>`;
    if (h.rule === 'full') {
      const who = names([...new Set((h.drop.length ? h.drop : h.out).map((o) => o[0]))]);
      return `<p>${fullLine(h.step, -1)}.</p><p><b>${h.drop.length ? t('hGenFullSo', who, regName(h.reg)) : t('hFactFullSo', who, regName(h.reg))}</b></p>${remember(h)}`;
    }
    if (h.rule === 'voids') {
      const areas = joinWith(h.regs.map(regName), 'and');
      return `<p>${cap(voidWhy(h.step))}.</p><p><b>${t('hVoidSo', areas, h.regs.length > 1, outNames(h))}</b> ${h.drop.length ? t('hGenGone', h.drop.length) : ''}</p>${remember(h)}`;
    }
    if (h.rule === 'only') {
      const items = h.proofs.map((x) => `<li>${onlyItem(h, x)}</li>`);
      return `<p>${onlyNeed(h.need)} ${h.proofs.length ? onlyCould(h) : ''}</p>${items.length ? `<ul class="story">${items.join('')}</ul>` : ''}${onlyEnd(h)}`;
    }
    if (h.rule === 'spots') {
      const l = h.line ? ` ${t('hSpotsLine', lineOne(h.line))}` : '';
      const loose = h.cells.length ? ` ${t('hSpotsLoose', sqs(h.cells), !!h.line, h.cells.length > 1)}` : '';
      return `<p>${onlyNeed(h.need)} ${t('hSpotsAt', h.at.length > 6 ? t('hYellowN', h.at.length) : sqs(h.at))}${l}${loose}</p><p><b>${t('hSpotsSo', outNames(h))}</b> ${h.drop.length ? t('hGenGone', h.drop.length) : ''}</p>${remember(h)}`;
    }
    if (h.rule === 'tied') {
      const items = h.options.map((o) => t('hTiedIf', nameOf(h.m), lineNo(h.axis, o.line), joinWith([
        ...o.mates.filter((q) => q.lines.length === 1 && h.lines.includes(q.lines[0])).map((q) => t('hTiedAt', nameOf(q.j), lineNo(h.axis, q.lines[0]))),
        ...(h.lines.includes(o.line) ? [t('hTiedSelf', lineNo(h.axis, o.line))] : [])], 'and')));
      if (h.none.length) items.push(t('hTiedNone', nameOf(h.m), lineNo(h.axis, ...h.none), names(h.group.slice(1)), h.group.length > 2));
      return `<p>${t('hTiedBy', names(h.group), tiedRefs(h))}</p><ul class="story">${items.map((x) => `<li>${x}</li>`).join('')}</ul><p><b>${t('hTiedSo', linesOrOne(h), joinWith(h.group.map(nameOf), h.lines.length > 1 ? 'and' : 'or'), outNames(h), h.lines.length > 1)}</b> ${h.drop.length ? t('hGenGone', h.drop.length) : ''}</p>${remember(h)}`;
    }
    if (h.rule === 'quota') {
      const items = [...(h.sure.length ? [t('hQuotaSure', names(h.sure), h.sure.length > 1)] : []), ...crowdLines(h).map((x) => `${x} ${t('hQuotaThere', h.max - h.sure.length > crowdLines(h).length)}`)];
      return `<p>${quotaText(h)}</p><ul class="story">${items.map((x) => `<li>${x}</li>`).join('')}</ul><p><b>${t('hQuotaSo', h.max, outNames(h))}</b> ${h.drop.length ? t('hGenGone', h.drop.length) : ''}</p>${remember(h)}`;
    }
    if (h.rule === 'fills' && h.groups) return `<ul class="story">${crowdLines(h).map((x) => `<li>${x}</li>`).join('')}</ul><p>${t('hCrowdRows', h.lines.length, linesName(h))}</p><p><b>${t('hCrowdSo', linesName(h), outNames(h))}</b> ${h.drop.length ? t('hGenGone', h.drop.length) : ''}</p>${remember(h)}`;
    if (h.rule === 'fills') return `<p>${leastText(h)} ${t('hFillRows', regName(h.reg), linesName(h), h.lines.length, t(h.axis ? 'colsWord' : 'rowsWord'))}</p><p><b>${t('hFillSo', regName(h.reg), linesName(h), outNames(h))}</b> ${h.drop.length ? t('hGenGone', h.drop.length) : ''}</p>${remember(h)}`;
    if (h.rule === 'lines') return `<p>${h.tight ? `${cap(tightText(h.tight))}. ` : ''}${t('hGenLines', names(h.group), linesName(h), h.hidden, !!h.tight)}</p><p><b>${t('hGenLinesSo', outNames(h), h.hidden, new Set((h.drop.length ? h.drop : h.out).map((o) => o[0])).size > 1)}</b> ${h.drop.length ? t('hGenGone', h.drop.length) : ''}</p>${remember(h)}`;
    if (h.rule === 'blocks') {
      const items = h.cells.map((x) => {
        const per = [['row', 'hSameRow'], ['col', 'hSameCol'], ['area', 'hSameArea']]
          .map(([k, txt]) => [txt, h.at.filter((_, q) => x.how[q] === k)]).filter(([, l]) => l.length)
          .map(([txt, l]) => t(txt, joinWith(l.map(sq), 'and'), l.length > 1));
        return `<li><b>${sq(x.cell)}</b>: ${joinWith(per, 'and')}. ${t('hGenNotThere', names(x.who), x.who.length > 1)}</li>`;
      });
      const alone = h.cells.some((x) => x.how.includes('area')) ? ` ${t('hGenAlone', nameOf(h.q))}` : '';
      const l = h.line;
      const busy = h.busy.length ? `<p>${h.busy.map((b) => t('hGenBusy', nameOf(h.q), nameOf(b.j), regName(b.reg))).join(' ')}</p>` : '';
      const own = l ? `<p>${t('hGenLine', nameOf(h.q), sqs(h.at), l.axis === 'area' ? regName(l.n) : t(l.axis === 'row' ? 'hRowN' : 'hColN', l.n + 1), l.axis === 'area')} <b>${t('hGenLineSo', names(h.lineWho), h.lineWho.length > 1)}</b></p>` : '';
      if (own && !items.length) return busy + own;
      return `${busy}${own}<p>${t('hGenBlocks', nameOf(h.q), sqs(h.at), h.cells.length)}${alone}</p><ul>${items.join('')}</ul>`;
    }
    const who = nameOf(h.i);
    // (several areas that are out for the same reason: what goes for all of them once, the rest per area)
    let lines;
    if (h.more) {
      fillShort = !!h.fill;
      const per = h.more.map((x) => areaLines({ ...h, ...x }));
      fillShort = false;
      const all = per[0].filter((x) => per.every((l) => l.includes(x)));
      const end = all.filter((x) => x === per[0][per[0].length - 1]); // (where it goes wrong: after the reasons)
      lines = [...all.filter((x) => !end.includes(x)), ...per.map((l, q) => [h.more[q], l.filter((x) => !all.includes(x))]).filter(([, l]) => l.length)
        .map(([x, l]) => `<b>${regName(x.reg)}</b>: ${l.join(' ')}`), ...end];
      if (h.fill) lines.unshift(t('hFillEach', who, h.fill.least, partRef(h.fill.extraBy, h.fill.extraCi)));
    } else lines = areaLines(h);
    if (h.whole) {
      return `<ul class="story">${lines.map((x) => `<li>${x}</li>`).join('')}</ul><p><b>${t('hAllSo', who, h.left.length > 6 ? t('hYellowN', h.left.length) : sqs(h.left))}</b> ${h.drop.length ? t('hGenGone', h.drop.length) : ''}</p>${remember(h)}`;
    }
    const so = h.note && h.left.length > 6 ? t('hNoteOnly', who, generalArea(h), h.outside, h.left.length)
      : !h.left.length ? t(h.outside ? 'hGenMustIn' : 'hGenNotIn', who, generalArea(h))
      : t('hGenOnly', who, regName(h.reg), sqs(h.left), h.outside, h.left.length > 6 ? h.left.length : 0);
    return `<p>${t('hGenSuppose', who, generalArea(h), h.outside)}</p><ul class="story">${lines.map((x) => `<li>${x}</li>`).join('')}</ul><p><b>${so}</b> ${h.drop.length ? t('hGenGone', h.drop.length) : ''}</p>${remember(h)}`;
  }
  // "then Vigor can't be on row 10, column 4 any more (why)": squares with each their own reason are told apart
  function narrowLine(c, js) {
    const none = c.nobody && js.length > 2 && c.out.length <= 3 && c.left.length > 3;
    const who = none ? t('hNobody') : names(js);
    const many = js.length > 1 && !none;
    const why = reasons(c.steps, c.j);
    if (c.left.length && c.left.length <= 3) return t('hThenOnlyMore', who, joinWith(c.left.map(sq), 'or'), why, many);
    if (c.out.length > 3) return t('hThenNotN', who, c.out.length, why);
    const per = new Map();
    for (const cell of c.out) {
      const w = reasons(c.steps.filter((st) => st.cells?.some(([r, k]) => r === cell[0] && k === cell[1])), c.j);
      per.set(w, [...(per.get(w) || []), cell]);
    }
    if (per.size < 2) return t('hThenNot', who, joinWith(c.out.map(sq), 'or'), why, many);
    return t('hThenNot', who, [...per].map(([w, cells]) => joinWith(cells.map(sq), 'or') + (w ? ` (${w})` : '')).join(t('hOrNot')), '', many);
  }
  // "Suppose X stands on ... (or: suppose the bandit is ...): then Y can only go to ..., then Z has nowhere left"
  function story(tr) {
    const { first, head, lines } = storyParts(tr);
    return `${first}${head}<ul>${lines.map((x) => `<li>${x}</li>`).join('')}</ul>`;
  }
  // A LONG line of thought in steps: first what follows and where it splits, then every possibility on its own, so there
  // are never more than a few lines to read at once. Every page: { items, cells, crumbs (what is supposed by then) }.
  const PAGE = 9; // (lines, see readLength)
  const LONG_HINT = 14;
  function walk(tr, crumbs) {
    const read = readLength(tr);
    const cells = tr.also || (tr.hyp.cell ? [tr.hyp.cell] : []);
    if (read <= PAGE) return [{ items: [story(tr)], cells, crumbs, read }];
    const { first, head, lines } = storyParts(tr);
    const split = tr.branch && !(tr.branch.key && tr.branch.cases.length > 4); // (that many possibilities are folded away)
    const own = split ? lines.slice(0, -1) : lines;
    const list = (l) => `<ul>${l.map((x) => `<li>${x}</li>`).join('')}</ul>`;
    const here = [...crumbs, { cell: tr.hyp.cell, text: tr.hyp.key ? factShort(factOf(tr.hyp.key), tr.hyp.value) : t('hWhoAt', nameOf(tr.hyp.i), tr.also ? sqs(tr.also) : sq(tr.hyp.cell)) }];
    if (split) own.push(splitLine(tr.branch));
    // (what follows, a few lines per page; the steps in front of a dead end count by their reasons)
    const weight = own.map((x, q) => (split && q === own.length - 1 ? 1 : 1 + Math.max(0, x.replace(/<[^>]+>/g, '').length - 150) / 110));
    const parts = [[]];
    let sum = 0;
    own.forEach((x, q) => {
      if (sum && sum + weight[q] > PAGE - 2) { parts.push([]); sum = 0; }
      parts[parts.length - 1].push(x);
      sum += weight[q];
    });
    parts.forEach((l, q) => { if (q < parts.length - 1) l[l.length - 1] = l[l.length - 1].replace(/;\s*$/, ' …'); });
    const pages = parts.map((l, q) => ({ items: q ? l : [`${first}${head}${list(l)}`], cells, crumbs: q ? here : crumbs, solo: true }));
    if (!split) return pages;
    const sub = pack(tr.branch.cases.flatMap((c) => walk(c, here)));
    const end = sub[sub.length - 1];
    end.items = [...end.items, `<b>${tr.hyp.key ? t('hWalkSoFact') : t('hWalkSo', nameOf(tr.hyp.i), sq(tr.hyp.cell))}</b>`];
    end.solo = true;
    return [...pages, ...sub];
  }
  // short ones after each other share a page
  function pack(pages) {
    const out = [];
    for (const pg of pages) {
      const prev = out[out.length - 1];
      if (prev && !prev.solo && !pg.solo && prev.crumbs.length === pg.crumbs.length && prev.read + pg.read <= PAGE) {
        prev.items = [...prev.items, ...pg.items];
        prev.cells = [...prev.cells, ...pg.cells];
        prev.read += pg.read;
      } else out.push({ ...pg });
    }
    return out;
  }
  // where a story splits: who can still be where, without the reasons (those come one by one)
  function splitLine(b) {
    if (b.key) return t('hWalkFact', factQuestion(factOf(b.key), b.cases.map((c) => c.hyp.value)));
    const per = new Map();
    for (const c of b.cases) per.set(c.hyp.i, [...(per.get(c.hyp.i) || []), c.hyp.cell]);
    const who = joinWith([...per].map(([q, cells]) => t('hWhoAt', nameOf(q), sqs(cells))), 'or');
    return b.help ? t('hWalkHelp', partRef(b.j, b.help.ci), who, b.help.role ? roleOf(b.help.role) : '') : t('hWalkCell', nameOf(b.j), sqs(b.cases.map((c) => c.hyp.cell)), b.cases.length);
  }
  const factShort = (f, v) => (f.kind === 'role' ? t('hWalkRole', valueText(f, v), roleName(f)) : `${areaRef(f)} = ${valueText(f, v)}`);
  const pageCache = new WeakMap();
  function pagesOf(h, long = LONG_HINT) {
    // (who can still be the one a clue asks for: the people who drop out over a few steps, a few lines each)
    if (h.rule === 'only' && h.score > 6 && h.proofs.length > 1) {
      if (!pageCache.has(h)) {
        const pages = [];
        let size = 99;
        for (const x of h.proofs) {
          if ((size += Math.max(1, x.read)) > 5) { pages.push({ items: [], cells: [], crumbs: [] }); size = Math.max(1, x.read); }
          const pg = pages[pages.length - 1];
          pg.items.push(onlyItem(h, x));
          pg.cells.push(...x.cells);
        }
        pageCache.set(h, pages.length > 1 ? pages : []);
      }
      return pageCache.get(h);
    }
    const own = h.kind === 'mistake' ? (h.trial ? [h.trial] : []) : h.kind === 'notes' ? (h.wrong.length === 1 && h.wrong[0].trial ? [h.wrong[0].trial] : []) : h.kind === 'exclude' ? mergedTrials(h) : ['trial', 'fact', 'narrow'].includes(h.kind) ? (h.trials || []) : [];
    const good = own.filter((tr) => tr.rule || tr.dead || tr.branch);
    if (!good.length || good.length < own.length) return [];
    if (good.reduce((s, tr) => s + (tr.rule ? 1 : readLength(tr)), 0) <= long) return [];
    if (!pageCache.has(h)) {
      const pages = pack(good.flatMap((tr) => (tr.rule ? [{ items: [ruleWhy(nameOf(h.i), sq(tr.cell), tr.rule)], cells: [tr.cell], crumbs: [], read: 1 }] : walk(tr, []))));
      pageCache.set(h, pages.length > 1 ? pages : []);
    }
    return pageCache.get(h);
  }
  function storyParts(tr) {
    // (narrow: a person who isn't placed yet but loses squares that a later step needs)
    const lines = [];
    const same = new Map(); // (several people who lose the same squares for the same reason, right after each other: one line)
    for (const c of tr.chain) {
      if (!c.narrow) { lines.push(t('hThen', nameOf(c.j), sq(c.cell), reasons(c.steps, c.j))); same.clear(); continue; }
      const text = (js) => narrowLine(c, js);
      const k = text([]);
      const g = same.get(k);
      if (g) { g.js.push(c.j); lines[g.at] = text(g.js); } else { same.set(k, { at: lines.length, js: [c.j] }); lines.push(text([c.j])); }
    }
    if (tr.dead?.selfClash) {
      // the hidden fact contradicts someone's own clue (together with the puzzle's rules), no board needed
      const j = tr.dead.j;
      const q = p.suspects[j].clue ? t('hQuote', clueHtml(p.suspects[j].clue)) : '';
      lines.push(`<b>${tr.dead.role ? t('hSelfClashRole', nameOf(j), q, roleOf(tr.dead.role)) : t('hSelfClash', nameOf(j), q)}</b>`);
    } else if (tr.dead?.board) {
      // everyone stands fixed, but the finished board breaks a clue
      lines.push(`<b>${boardText(tr.dead)}</b>`);
    } else if (tr.dead?.other !== undefined) {
      // two people forced onto the same square, or into the same row or column
      const a = tr.dead.cell;
      const b = tr.dead.otherCell;
      const two = [nameOf(tr.dead.other), nameOf(tr.dead.j)];
      lines.push(`<b>${a[0] === b[0] && a[1] === b[1] ? t('hCollideSq', ...two, sq(a)) : t('hCollideLine', ...two, a[0] === b[0] ? t('rowWord', a[0] + 1) : t('colWord', a[1] + 1))}</b>`);
    } else if (tr.dead?.demand) {
      // something the page demands ("someone beside every type of object") that nobody can do any more
      const parts = [];
      for (const x of tr.dead.per) for (const r of reasons(x.steps, x.j).split('; ')) if (r && !parts.includes(r)) parts.push(r);
      const d = tr.dead.demand;
      lines.push(`<b>${t('hDemandDead', demandWhat(d), d.min, demandQuote(d), names(tr.dead.per.map((x) => x.j)), tr.dead.per.length > 1, parts.join('; '))}</b>`);
    } else if (tr.dead?.line) {
      // a row (column) that needs someone, while nobody can stand there any more
      const { axis, line } = tr.dead.line;
      // the same reasons hold for several people: each reason once
      const parts = [];
      for (const x of tr.dead.per) for (const r of reasons(x.steps, x.j).split('; ')) if (r && !parts.includes(r)) parts.push(r);
      lines.push(`<b>${t('hLineEmpty', t(axis ? 'colWord' : 'rowWord', line + 1), names(tr.dead.per.map((x) => x.j)), tr.dead.per.length > 1, parts.join('; '))}</b>`);
    } else if (tr.dead) {
      const each = tr.dead.had.length <= 3 ? nowhereEach(tr, tr.dead) : null;
      const had = tr.dead.had.length <= 3 ? joinWith(tr.dead.had.map(sq), 'or') : null;
      const why = reasons(tr.dead.steps, tr.dead.j);
      const fit = tr.dead.fit;
      if (tr.dead.j === tr.hyp?.i && !fit && why) lines.push(`<b>${t('hSelfStuck', why)}</b>`);
      else if (fit) {
        const ls = sortLines(fit.lines);
        lines.push(`<b>${t('hFitBlocked', nameOf(tr.dead.j), nameOf(fit.owner), nameOf(fit.about), joinWith(ls.map(lineWord), 'or'), takenText(ls))}</b>`);
      } else lines.push(`<b>${each ? t('hNowhereEach', nameOf(tr.dead.j), each) : had ? t('hNowhere', nameOf(tr.dead.j), had, why) : t('hNowhere2', nameOf(tr.dead.j), why)}</b>`);
    } else if (tr.branch) {
      const sub = `<ul>${tr.branch.cases.map((c) => `<li>${story(c)}</li>`).join('')}</ul>`;
      // one short line per case (where it ends), the full reasoning folded away behind it
      const outcome = (c) => (c.dead?.board ? t('hOutBoard') : c.dead?.selfClash ? t('hOutSelf', nameOf(c.dead.j)) : c.dead?.other !== undefined ? t('hOutCollide', nameOf(c.dead.other), nameOf(c.dead.j))
        : c.dead?.demand ? t('hOutDemand', demandWhat(c.dead.demand), c.dead.demand.min)
        : c.dead?.line ? t('hOutLine', t(c.dead.line.axis ? 'colWord' : 'rowWord', c.dead.line.line + 1))
        : c.dead ? t('hOutDead', nameOf(c.dead.j))
        : c.branch?.help ? t('hOutHelp', nameOf(c.branch.j)) : c.branch?.key ? t('hOutFact') : c.branch ? t('hOutSplit', nameOf(c.branch.j)) : t('hTooDeep'));
      if (tr.branch.help) {
        // one of the few people who can still make a clue come true, each on the squares where they can
        const { cases, help, j } = tr.branch;
        const per = new Map();
        for (const c of cases) per.set(c.hyp.i, [...(per.get(c.hyp.i) || []), c.hyp.cell]);
        const who = joinWith([...per].map(([q, cells]) => t('hWhoAt', nameOf(q), sqs(cells))), 'or');
        const list = cases.length <= 2 ? sub
          : `<ul>${cases.map((c) => `<li><details class="hcase"><summary><b>${t('hWhoAt', nameOf(c.hyp.i), sq(c.hyp.cell))}</b>: ${outcome(c)}</summary>${story(c)}</details></li>`).join('')}</ul>`;
        lines.push(`${t(help.role ? 'hHelpRole' : 'hHelp', partRef(j, help.ci), who, cases.length, help.role ? roleOf(help.role) : '')}${list}`);
      } else if (tr.branch.key && tr.branch.cases.length > 4) {
        // a hidden fact with many possibilities: those that contradict someone's own clue go together per person
        // ("every possibility with Hugo as bandit"), the others one folded line each
        const f = factOf(tr.branch.key);
        const items = [];
        const byClash = new Map();
        const restCases = [];
        for (const c of tr.branch.cases) {
          const v = c.hyp.value;
          const has = f.kind === 'role' && (Array.isArray(v) ? v : [v]).includes(c.dead?.j);
          if (c.dead?.selfClash && has) byClash.set(c.dead.j, [...(byClash.get(c.dead.j) || []), c]);
          else restCases.push(c);
        }
        for (const [j, g] of byClash) {
          const last = story(g[0]);
          items.push(`<li><details class="hcase"><summary>${t('hManyWith', nameOf(j), roleName(f), g.length)}: ${t('hOutSelf', nameOf(j))}</summary>${last}</details></li>`);
        }
        // possibilities that end the same way (same person stuck for the same reasons) go together, with one example
        const same = new Map();
        for (const c of restCases) {
          const k = `${outcome(c)}|${JSON.stringify((c.dead?.steps || []).map((s) => [s.tech, s.owner, s.j, s.js]))}|${c.chain.map((x) => x.j).join()}`;
          same.set(k, [...(same.get(k) || []), c]);
        }
        for (const g of same.values()) {
          const c = g[0];
          if (g.length < 3) for (const x of g) items.push(`<li><details class="hcase"><summary><b>${valueText(f, x.hyp.value)}</b>: ${outcome(x)}</summary>${story(x)}</details></li>`);
          else items.push(`<li><details class="hcase"><summary>${t('hManyCases', g.length)}: ${outcome(c)}</summary><p>${g.map((x) => valueText(f, x.hyp.value)).join('; ')}.</p><p>${t('hForExample')}</p>${story(c)}</details></li>`);
        }
        lines.push(`${t('hEitherFactMany', f.kind === 'role' ? t('hRoleWhat', roleName(f)) : areaRef(f), tr.branch.cases.length)}<ul>${items.join('')}</ul>`);
      } else if (tr.branch.key) {
        const f = factOf(tr.branch.key);
        lines.push(`${t('hEitherFact', factQuestion(f, tr.branch.cases.map((c) => c.hyp.value)))}${sub}`);
      } else if (tr.branch.cases.length <= 2) {
        lines.push(`${t('hEither', nameOf(tr.branch.j), joinWith(tr.branch.cases.map((c) => sq(c.cell)), 'or'), tr.branch.cases.length)}${sub}`);
      } else {
        // many squares: one short line each (where it ends), the full reasoning folded away behind it
        const folded = tr.branch.cases.map((c) => `<li><details class="hcase"><summary><b>${sq(c.cell)}</b>: ${outcome(c)}</summary>${story(c)}</details></li>`).join('');
        lines.push(`${t('hEitherMany', nameOf(tr.branch.j), tr.branch.cases.length)}<ul>${folded}</ul>`);
      }
    } else {
      lines.push(t('hTooDeep'));
    }
    const head = tr.hyp.key ? supposeText(tr.hyp.key, tr.hyp.value) : t('hSuppose', nameOf(tr.hyp.i), tr.also ? manySqs(tr.also) : sq(tr.hyp.cell));
    // people the story takes as standing fixed while the player hasn't placed them: why they stand there, first
    const pre = (tr.pre || []).map((v) => (v.steps.length ? t('hMustWhy', nameOf(v.j), sq(v.cell), reasons(v.steps, v.j))
      : t(v.from === 'earlier' ? 'hMustEarlier' : mustClue(v.j), nameOf(v.j), sq(v.cell))));
    const first = pre.length ? `${t('hKnowFirst')}<ul>${pre.map((x) => `<li>${x}</li>`).join('')}</ul>` : '';
    return { first, head, lines };
  }
  // "Giselle has nowhere left": per square its own reason ("lies in Fabian's column", "Hank has to stand there"),
  // where each reason is about one square; null when that can't be told square by square
  function nowhereEach(tr, d) {
    const at = new Map(); // where the people stand at that point of the story
    prog.placed.forEach((q, j) => { if (q) at.set(j, q); });
    for (const v of tr.pre || []) at.set(v.j, v.cell);
    if (tr.hyp?.i !== undefined) at.set(tr.hyp.i, tr.hyp.cell);
    for (const c of tr.chain || []) if (!c.narrow) at.set(c.j, c.cell);
    const parts = [];
    const same = new Map(); // reason -> its squares: a reason that holds for several squares is told once
    for (const cell of d.had) {
      const on = (st) => st.cells?.some(([r, c]) => r === cell[0] && c === cell[1]);
      const steps = d.steps.filter(on);
      if (!steps.length) return null;
      const st = steps[0];
      if (st.tech === 'block') {
        const j = (st.js || [st.j]).find((q) => at.has(q) && (at.get(q)[0] === cell[0] || at.get(q)[1] === cell[1]));
        if (j === undefined) return null;
        const q = at.get(j);
        parts.push(q[0] === cell[0] && q[1] === cell[1] ? t('rThere', sq(cell), nameOf(j)) : t(q[0] === cell[0] ? 'rRowOf' : 'rColOf', sq(cell), nameOf(j)));
      } else {
        const why = reasons([st], d.j);
        same.set(why, [...(same.get(why) || []), cell]);
      }
    }
    for (const [why, cells] of same) parts.push(same.size === 1 && !parts.length ? why : `${sqs(cells, 'and')}: ${why}`);
    return parts.join('; ');
  }
  // the clue a full board breaks: one person's clue, a rule of the page, or "nobody can be the bandit"
  function boardText(d) {
    const quote = (k) => (k?.text ? t('hQuote', clueHtml(k.text)) : '');
    if (d.role) {
      const texts = [...new Set((d.ks || []).filter((k) => k._rule && k.text).map((k) => k.text))].slice(0, 2);
      return t('hBoardRole', roleOf(d.role), texts.map((x) => t('hQuote', clueHtml(x))).join(''));
    }
    if (d.why === 'victim') return t('hBoardVictim', nameOf(d.j));
    if (d.k && fromPage(p, d.j, d.k)) return t('hBoardRule', quote(d.k));
    const q = d.k?.text ? quote(d.k) : p.suspects[d.j].clue ? t('hQuote', clueHtml(p.suspects[d.j].clue)) : '';
    return t('hBoardClue', nameOf(d.j), q);
  }
  // short reasons for one person's squares falling away, e.g. "row of Anna is taken, Bert's clue"
  const roleDefOf = (id) => (p.roles || []).find((r) => r.id === id);
  const roleOf = (id) => `<b>${esc(roleDefOf(id)?.name || id)}</b>`;
  const roleCount = (id) => roleDefOf(id)?.count ?? 1;
  // the part of a clue a reason rests on, quoted: the words the scan noted for that part, else the matching sentence
  // (when the clue has one sentence per part), else the whole clue; a rule of the page quotes the page's note
  const sentences = (txt) => txt.split(/(?<=[.!?](?:\*\*)?)\s+/).map((x) => x.trim()).filter(Boolean);
  function partRef(owner, ci) {
    const s = p.suspects[owner];
    const k = ci != null ? s.constraints?.[ci] : null;
    if (fromPage(p, owner, k)) {
      const txt = k.text || p.note || '';
      return t('hRulePart', txt ? t('hQuote', clueHtml(txt)) : '');
    }
    let txt = k?.text || '';
    if (!txt && k) {
      const own = (s.constraints || []).filter((c) => !c._rule);
      const parts = sentences(s.clue || '');
      if (parts.length > 1 && parts.length === own.length) txt = parts[own.indexOf(k)];
    }
    txt = (txt || s.clue || '').replace(/,\s*$/, ''); // (half a sentence: "Was op de kade,")
    return t('hPartOf', nameOf(owner), txt ? t('hQuote', clueHtml(txt)) : '');
  }
  // why a square is out for a clue that needs other people (or, 'needed': why someone has to be the one helping)
  const regName = (id) => {
    const r = p.regions.find((x) => x.id === id);
    const nmd = r?.name || prog.names?.[id];
    return nmd ? `<b>${esc(nmd)}</b>` : t('thatArea');
  };
  // "there is no room left in the hall for Harry: Georgia was there with a bandit (her clue), and a bandit was with
  // exactly one other person (the rule). Harry is no bandit, so that would make three": every part with where it is said
  function fullWhy(st, i) {
    const there = [...st.who.map(nameOf), ...(st.extra ? [t(st.extraRole ? 'rFullRole' : 'rFullOther', st.extra, st.extraRole ? roleOf(st.extraRole) : '')] : [])];
    const because = st.extra ? t('rFullBecause', partRef(st.extraBy, st.extraCi)) : '';
    const limit = fullLimit(st);
    const none = !st.over && st.extraRole ? t('rFullNot', nameOf(i), roleOf(st.extraRole)) : '';
    return t(st.over ? 'rFullOver' : 'rFull', regName(st.reg), nameOf(i), joinWith(there, 'and') + because, limit, st.who.length + st.extra > 1, none, st.who.length + st.extra + (st.over ? 0 : 1));
  }
  // "a bandit was with exactly one other person, according to the rule": how many fit in, and who says so
  function fullLimit(st) {
    return st.limJ === victimIdx && st.limCi == null ? t('rFullVictim', nameOf(victimIdx))
      // (the bandit is one of the people named: say first that there is one)
      : (st.limRole && st.limNeed && !(st.extra && st.extraBy === st.limNeed.j) ? t('rFullWith', nameOf(st.limNeed.j), roleOf(st.limRole), partRef(st.limNeed.j, st.limNeed.ci)) : '')
        + t('rFullLimit', st.limRole ? t('rFullRole', 1, roleOf(st.limRole)) : nameOf(st.limJ) + (st.limAs ? t('rFullAs', roleOf(st.limAs)) : ''), st.lim) + t('rFullBecause', partRef(st.limBy, st.limCi));
  }
  // why the others who could have helped can't any more: "(Francesca can't be on 4,9 any more: ...)"
  function asidesText(st) {
    if (!st.asides?.length) return '';
    // people ruled out from the same square for the same reason go together
    const groups = new Map();
    // ("nobody else fits in" goes for all of them at once)
    const out = [];
    const fulls = new Map();
    for (const a of st.asides) {
      const f = a.steps.find((s) => s.tech === 'full' && !s.over && !s.extra);
      if (f) {
        const k = `${f.reg}/${f.who.join()}/${f.limJ}/${f.limRole}`;
        if (!fulls.has(k)) fulls.set(k, { f, js: new Set() });
        fulls.get(k).js.add(a.j);
        continue;
      }
      const k = `${sq(a.cell)}|${reasons(a.steps, a.j)}`;
      if (!groups.has(k)) groups.set(k, { cell: a.cell, why: reasons(a.steps, a.j), js: [] });
      groups.get(k).js.push(a.j);
    }
    // and the same people for the same reason on several squares too
    const lines = new Map();
    for (const g of groups.values()) {
      const k = `${g.js.join()}|${g.why}`;
      if (!lines.has(k)) lines.set(k, { ...g, cells: [] });
      lines.get(k).cells.push(g.cell);
    }
    for (const { f, js } of fulls.values()) out.push(t('hAsideFull', names([...js]), regName(f.reg), names(f.who), fullLimit(f), js.size > 1));
    return ` (${[...out, ...[...lines.values()].map((g) => t('hAside', names(g.js), sqs(g.cells), g.why, g.js.length > 1))].join('; ')})`;
  }
  // "column 3 and row 8 are taken by Damien and column 4 by Irene": the lines, per person who takes them
  const lineWord = (l) => t(l.axis ? 'colWord' : 'rowWord', l.line + 1);
  const sortLines = (ls) => [...ls].sort((x, y) => y.axis - x.axis || x.line - y.line); // (columns first, then rows)
  function takenText(ls) {
    const by = [];
    for (const l of sortLines(ls)) { const g = by.find((x) => x.who === l.by); if (g) g.ls.push(l); else by.push({ who: l.by, ls: [l] }); }
    return by.map((g, k) => t(k ? 'hTakenBy2' : 'hTakenBy', joinWith(g.ls.map(lineWord), 'and'), nameOf(g.who), g.ls.length > 1)).join(` ${t('and')} `);
  }
  // a demand of the page ("next to every type of object at least one person"): what someone has to do, in words
  function demandWhat(d) {
    if (d.role) return t('dRole', roleOf(d.role));
    const k = d.test;
    if (k.type === 'in') return t('dIn', regName(k.region));
    if (k.type === 'any' && k.of?.length && k.of.every((x) => x.type === 'in')) return t('dIn', joinWith(k.of.map((x) => regName(x.region)), 'or'));
    if ((k.type === 'beside' || k.type === 'on') && k.what && !k.n) {
      return t(k.type === 'on' ? 'dOn' : 'dBeside', esc(getLang() === 'nl' ? OBJECT_NL[k.what] || k.what : k.what));
    }
    return t('dThat');
  }
  const demandQuote = (d) => (d.rule?.text ? t('hQuote', clueHtml(d.rule.text)) : '')
    + (d.left?.empty.length && d.left.n ? t('rVoidLeft', joinWith(d.left.empty.map(regName), 'and'), d.left.empty.length > 1) : '');
  // "three people are in the dining room (Adonis and two others, says his clue), and it has only three rows"
  let fillShort = false; // (in a list of areas: who they are is said above it)
  // (`both`: the rows and the columns of that area together, in one sentence)
  const fillLines = (st) => joinWith((st.both || [st]).map((s) => t(s.axis ? 'hColsN' : 'hRowsN', joinWith(s.lines.map((x) => String(x + 1)), 'and'))), 'and');
  const fillRoom = (st) => joinWith((st.both || [st]).map((s) => `${s.lines.length} ${t(s.lines.length === 1 ? (s.axis ? 'hCol' : 'hRow') : s.axis ? 'colsWord' : 'rowsWord')}`), 'and');
  const mergeFills = (steps) => {
    const out = [];
    for (const st of steps) {
      const at = st.tech === 'fillup' && !st.over ? out.findIndex((x) => x.tech === 'fillup' && !x.over && x.reg === st.reg && x.least === st.least) : -1;
      if (at < 0) { out.push(st); continue; }
      const g = out[at];
      const both = g.both || [g];
      out[at] = { ...g, both: both.some((x) => x.axis === st.axis) ? both : [...both, st].sort((a, b) => a.axis - b.axis), asides: [...(g.asides || []), ...(st.asides || [])] };
    }
    return out;
  };
  const fillWhy = (st) => {
    if (fillShort) return t('rFillShort', st.lines.length, fillLines(st), fillRoom(st), !!st.over);
    const there = [...st.who.map(nameOf), ...(st.extra ? [t(st.extraRole ? 'rFullRole' : 'rFullOther', st.extra, st.extraRole ? roleOf(st.extraRole) : '')] : [])];
    const because = st.extra ? t('rFullBecause', partRef(st.extraBy, st.extraCi)) : '';
    return t('rFillup', regName(st.reg), st.least, joinWith(there, 'and') + because, st.lines.length, fillLines(st), fillRoom(st), !!st.over) + asidesText(st);
  };
  // "the cellar (Fabienne), the living room (Daan), the study (says Daan's clue) and the guest room (row 3)"
  const takenAreas = (occ) => joinWith(occ.map((o) => `${regName(o.reg)} (${o.how === 'sure' ? names(o.who) : o.how === 'clue' ? t('rVoidClue', nameOf(o.who[0])) : o.how === 'line' ? t('rVoidLine', t(o.axis ? 'hColN' : 'hRowN', o.line + 1)) : t('rVoidRule')})`), 'and');
  const voidWhy = (st) => t('rVoids', st.n, st.rule?.text ? t('hQuote', clueHtml(st.rule.text)) : '', p.regions.length - st.n, takenAreas(st.over ? st.all : st.occ), !!st.over) + asidesText(st);
  // "someone has to stand beside a pot, and only Alden still can: column 12 is taken by ..., and Berthild can't ..."
  function demandWhy(st, j) {
    const need = t('rDemand', demandWhat(st), st.min, demandQuote(st));
    if (!st.must) {
      const how = st.own ? [t('rDemandOwn', joinWith(sortLines(st.own).map(lineWord), 'and'), st.own.length > 1), ...(st.taken?.length && st.taken.length <= 4 ? [takenText(st.taken)] : [])] : [];
      return `${need}, ${st.who.length <= 3 ? t('rDemandFew', names(st.who), st.who.length > 1) : t('rDemandThen', nameOf(j), st.min)}${how.length ? `: ${how.join(` ${t('and')} `)}` : ''}`;
    }
    const why = st.taken.length && st.taken.length <= 4 ? [takenText(st.taken)] : [];
    // the people who could have done it, together when the reason is the same
    const groups = new Map();
    for (const a of st.asides || []) {
      if (a.j === j) continue; // (their own squares are what this is about)
      // (one person's clue that rules out several others, "above every knight": said once)
      const one = a.steps.length === 1 && a.steps[0].tech === 'pair' && a.steps[0].owner !== a.j;
      const w = one ? t('rClueBy', nameOf(a.steps[0].owner)) : reasons(a.steps, a.j);
      if (!groups.has(w)) groups.set(w, { js: [], cells: [] });
      const g = groups.get(w);
      if (!g.js.includes(a.j)) g.js.push(a.j);
      if (!g.cells.some(([r, c]) => r === a.cell[0] && c === a.cell[1])) g.cells.push(a.cell);
    }
    for (const [w, g] of groups) why.push(t('hAsideNow', names(g.js), g.cells.length <= 3 ? joinWith(g.cells.map(sq), 'or') : t('dThere'), w, g.js.length > 1));
    return `${need}, ${t('rDemandOnly', names(st.who), st.who.length > 1)}${why.length ? ` (${why.join('; ')})` : ''}`;
  }
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  function supportWhy(st, j) {
    const ref = partRef(st.owner, st.ci);
    if (st.tech === 'needed') return t('rNeeded', nameOf(j), ref);
    if (st.few?.any) return t('rSupportFewAny', ref, st.few.need);
    if (st.few) return t('rSupportFew', ref, st.few.need, t(st.few.axis ? 'hColN' : 'hRowN', joinWith(st.few.lines.map((l) => String(l + 1)), 'and')), st.few.lines.length);
    if (st.company) return t('rSupportCompany', nameOf(st.owner), ref);
    if (st.role) return t('rSupportRole', roleOf(st.role), ref);
    return t('rSupport', ref);
  }
  function reasons(steps, j) {
    const out = [];
    const last = [];
    for (const tech of ['rowNeed', 'colNeed']) {
      const lines = steps.filter((st) => st.tech === tech).map((st) => st.line + 1);
      if (lines.length < 2) continue;
      last.push(t('rLinesNeed', nameOf(j), t(tech === 'rowNeed' ? 'rowsWord' : 'colsWord'), lines.join(` ${t('and')} `)));
      steps = steps.filter((st) => st.tech !== tech);
    }
    steps = mergeFills(steps);
    for (const st of steps) {
      let r = '';
      switch (st.tech) {
        case 'block': r = st.lines ? takenText(st.lines) : t('rBlock', names(st.js)); break;
        case 'pair': r = t('rClue', nameOf(st.owner === j ? st.other : j), nameOf(st.owner)); break;
        case 'names': r = t('rNames', nameOf(st.owner === j ? st.other : st.owner)); break;
        case 'clash': r = t('rClash', nameOf(st.owner)); break;
        case 'support': case 'needed': r = supportWhy(st, j) + asidesText(st); break;
        case 'demand': r = demandWhy(st, j); break;
        case 'role': r = st.holders.length ? t('rRoleTaken', names(st.holders), roleOf(st.role), roleCount(st.role), st.holders.length > 1) : t('rRoleNone', roleOf(st.role)); break;
        case 'onlyOne': r = t('rOnly', nameOf(st.owner)); break;
        case 'alone': r = st.sure === false ? t('rAloneArea', nameOf(st.owner), regName(st.reg)) + asidesText(st) : t('rAloneIn', nameOf(st.owner), regName(st.reg)); break;
        case 'taken': r = t('rTaken', nameOf(st.owner), nameOf(st.other), regName(st.reg), st.sure); break;
        case 'victim': r = t('rVictim', nameOf(victimIdx)); break;
        case 'full': r = fullWhy(st, j); break;
        case 'victimMate': r = t('rVictimMate', nameOf(victimIdx)); break;
        case 'murderer': r = t('rMurderer', nameOf(j), nameOf(victimIdx)); break;
        case 'fillup': r = fillWhy(st); break;
        case 'voids': r = voidWhy(st); break;
        case 'empties': r = st.sure ? t('rEmptyLine', t(st.axis ? 'colWord' : 'rowWord', st.line + 1), tightText(st.tight)) : t('rEmptyMany', tightText(st.tight)); break;
        case 'rowNeed': r = t('rRowNeed', nameOf(j), st.line + 1) + (st.tight ? `: ${tightText(st.tight)}` : ''); break;
        case 'colNeed': r = t('rColNeed', nameOf(j), st.line + 1) + (st.tight ? `: ${tightText(st.tight)}` : ''); break;
        case 'groupRows': r = t('rGroup', names(st.group), t('rowsWord'), st.lines.map((x) => x + 1).join(', ')); break;
        case 'groupCols': r = t('rGroup', names(st.group), t('colsWord'), st.lines.map((x) => x + 1).join(', ')); break;
        default: break;
      }
      if (r && !out.includes(r)) out.push(r);
    }
    return [...out, ...last].join('; ');
  }
  function nudge(key, i) {
    const who = nameOf(i);
    if (!key) return t('hLookClue', who);
    switch (key.tech) {
      case 'pair': return key.owner === i ? t('hLookPair', who, nameOf(key.other)) : t('hLookOther', nameOf(key.owner), who);
      case 'clash': return key.owner === i ? t('hLookClash', who, names(key.others)) : t('hLookOther', nameOf(key.owner), who);
      case 'role': return t('hLookRole', roleOf(key.role), who);
      case 'support': case 'needed': return t('hLookSupport', partRef(key.owner, key.ci));
      case 'demand': return t('hLookDemand', demandWhat(key), key.min, demandQuote(key));
      case 'names': return t('hLookNames', who, nameOf(key.owner === i ? key.other : key.owner));
      case 'onlyOne': return t('hLookOnly', nameOf(key.owner), who);
      case 'alone': return t('hLookAlone', nameOf(key.owner), who);
      case 'taken': return t('hLookTaken', who, nameOf(key.other));
      case 'full': return t('hLookFull', regName(key.reg), who);
      case 'fillup': return t('hLookFillup', regName(key.reg));
      case 'voids': return t('hLookVoids');
      case 'victim': case 'victimMate': case 'murderer': return t('hLookVictim', nameOf(victimIdx), who);
      case 'rowNeed': return t('hLookRow', key.line + 1);
      case 'colNeed': return t('hLookCol', key.line + 1);
      case 'groupRows': return t('hLookGroup', names(key.group), t('rowsWord'));
      case 'groupCols': return t('hLookGroup', names(key.group), t('colsWord'));
      default: return t('hLookClue', who);
    }
  }
  // a square ruled out by the row or column of someone the player hasn't placed yet: first why they stand there
  function viaText(who, at, h, i) {
    const others = h.via.map((v) => v.j);
    const rest = h.steps.filter((st) => st.tech !== 'block');
    const items = h.via.map((v) => {
      const head = t(v.marks ? (v.steps.length ? 'hMustMarksAnd' : 'hMustMarks') : v.steps.length ? 'hMust' : mustClue(v.j), nameOf(v.j), sq(v.cell));
      const why = v.steps.map((st) => `<li>${stepText(st, v.j)}</li>`).join('');
      return `<li>${head}${why ? `<ul>${why}</ul>` : ''}</li>`;
    });
    const more = rest.map((st) => stepText({ ...st, cells: [h.cell], one: true }, i)).join(' ');
    return `<p>${t('hViaBlock', who, at, names(others))}${more ? ' ' + more : ''}</p><ul class="story">${items.join('')}</ul>`;
  }
  // where the other person would have to stand, and why they can't: the squares grouped by reason
  function needText(need) {
    if (!need) return '';
    const o = nameOf(need.j);
    const cells = need.cells;
    const oneRow = cells.every((x) => x.cell[0] === cells[0].cell[0]);
    const oneCol = cells.every((x) => x.cell[1] === cells[0].cell[1]);
    const where = (list) => (oneRow ? t('nCols', list.map((x) => x.cell[1] + 1)) : oneCol ? t('nRows', list.map((x) => x.cell[0] + 1)) : list.map((x) => sq(x.cell)).join(', '));
    const at = cells.length === 1 ? sq(cells[0].cell) : oneRow ? t('nInRow', cells[0].cell[0] + 1) : oneCol ? t('nInCol', cells[0].cell[1] + 1) : t('nAtSquares', cells.length);
    const groups = new Map();
    for (const x of cells) {
      const k = x.kind === 'rule' ? 'rule' + JSON.stringify(x.rule) : x.kind === 'row' || x.kind === 'col' ? x.kind + x.j : x.kind === 'occ' ? 'occ' + (x.what || '') : x.kind;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(x);
    }
    const why = (x) => {
      switch (x.kind) {
        case 'occ': return x.what ? t('nOccOn', getLang() === 'nl' ? OBJECT_NL[x.what] || x.what : x.what) : t('nOcc');
        case 'rule': return x.rule.text ? t('nRule', clueHtml(x.rule.text.replace(/\.\s*$/, ''))) : t('nChapter', esc(x.rule.chapter));
        case 'clue': return t('nClue', o);
        case 'row': return t('nRowOf', nameOf(x.j));
        case 'col': return t('nColOf', nameOf(x.j));
        default: return t('nEarlier');
      }
    };
    // (too many to go through: where they can still be, or nothing more than the clue itself)
    if (cells.length > 12 || groups.size > 4) return need.left?.length && need.left.length <= 8 ? ` ${t('hNeedLeft', o, sqs(need.left))}` : '';
    const parts = [...groups.values()].map((list) => (cells.length === 1 ? why(list[0]) : `${where(list)}: ${why(list[0])}`));
    return ' ' + t('nNeed', o, at, parts.join('; '));
  }
  function stepText(st, i) {
    const who = nameOf(i);
    const m = st.cells.length;
    // about one particular square: quote the clue that rules it out
    if (st.one) {
      const q = (j) => (p.suspects[j].clue ? t('hQuote', clueHtml(p.suspects[j].clue)) : '');
      switch (st.tech) {
        case 'block': {
          // the line that takes this one square
          const l = st.lines?.find((x) => st.cells.some((c) => c[x.axis] === x.line));
          return l ? `${takenText([l])}.` : t('hBlock1', names(st.js)); // (after "can't be on 4,5:", so lower case)
        }
        case 'onlyOne': return t('hOnly1', nameOf(st.owner), q(st.owner), who);
        case 'pair': return (st.owner === i ? t('hPair1', who, q(i), nameOf(st.other)) : t('hPairOther1', nameOf(st.owner), q(st.owner))) + needText(st.need);
        case 'clash': return t('hClash1', nameOf(st.owner), q(st.owner), names(st.others));
        case 'full': return `${fullWhy(st, i)}.`;
        case 'demand': return `${demandWhy(st, i)}.`;
        case 'support': case 'needed': return `${supportWhy(st, i)}${asidesText(st)}.`;
        case 'role': return `${t(st.holders.length ? 'rRoleTaken' : 'rRoleNone', ...(st.holders.length ? [names(st.holders), roleOf(st.role), roleCount(st.role), st.holders.length > 1] : [roleOf(st.role)]))}.`;
        case 'taken': case 'fillup': case 'voids': case 'empties': return `${cap(reasons([st], i))}.`;
        default: break;
      }
    }
    switch (st.tech) {
      case 'block': return st.lines ? `${cap(takenText(st.lines))}.` : t('hBlock', names(st.js));
      case 'pair': {
        // (a clue like "the column to the right was empty" concerns everybody, without being "about" anyone)
        const about = (a, b) => (p.suspects[a].clue || '').includes(p.suspects[b].name);
        if (st.owner === i) return t(about(i, st.other) ? 'hPair' : 'hPairAny', who, nameOf(st.other), m);
        return about(st.owner, i) ? t('hPairOther', nameOf(st.owner), who, m) : t('hPairOtherAny', nameOf(st.owner), m);
      }
      case 'clash': return t('hClash', names(st.others), nameOf(st.owner), who, m);
      case 'demand': return st.must ? `${cap(demandWhy(st, i))}.` : t('hSupport', who, m, demandWhy(st, i));
      case 'support': case 'needed': return t('hSupport', who, m, supportWhy(st, i) + asidesText(st));
      case 'role': return st.holders.length ? t('hRoleTaken', names(st.holders), roleOf(st.role), roleCount(st.role), st.holders.length > 1, who, m) : t('hRoleNone', roleOf(st.role), who, m);
      case 'names': return t('hNames', who, nameOf(st.owner === i ? st.other : st.owner), m);
      case 'onlyOne': return t('hOnly', nameOf(st.owner), who, m);
      case 'alone': return st.sure === false ? `${t('rAloneArea', nameOf(st.owner), regName(st.reg))}: ${t('hAloneSo', who, m)}` : t('hAlone', nameOf(st.owner), who);
      case 'taken': return t('hTaken', who, m, t('rTaken', who, nameOf(st.other), regName(st.reg), st.sure));
      case 'victim': return t('hVictim', nameOf(victimIdx), m);
      case 'full': return t('hSupport', who, m, fullWhy(st, i));
      case 'victimMate': return t('hVictimMate', nameOf(victimIdx), m);
      case 'murderer': return t('hMurderer', who, nameOf(victimIdx));
      case 'fillup': case 'voids': case 'empties': return t('hSupport', who, m, reasons([st], i));
      case 'rowNeed': return t('hRowNeed', st.line + 1, who) + (st.tight ? ` ${cap(tightText(st.tight))}.` : '');
      case 'colNeed': return t('hColNeed', st.line + 1, who) + (st.tight ? ` ${cap(tightText(st.tight))}.` : '');
      case 'groupRows': return t('hGroup', names(st.group), t('rowsWord'), st.lines.map((x) => x + 1).join(', '), who);
      case 'groupCols': return t('hGroup', names(st.group), t('colsWord'), st.lines.map((x) => x + 1).join(', '), who);
      default: return '';
    }
  }
  function hintMessage(text, busy = false) {
    paintHint(`<div class="g-hint-head"><b>💡<span class="hword"> ${t('hint')}</span></b><button class="iconbtn hclose" title="${t('close')}">${ic('close')}</button></div><div class="g-hint-body"><p>${busy ? '<span class="hspin"></span>' : ''}${esc(text)}</p></div>`);
    hintEl.querySelector('.hclose').addEventListener('click', closeHint);
  }
  let hintBusy = false;
  // The hint on screen and the board it was made for: as long as the board is unchanged, the hint button shows the
  // same hint again (at the step the player was at) instead of moving on; once the board changes, a new hint is made.
  let shown = null;
  const boardSig = () => JSON.stringify([prog.placed, prog.notes, prog.xManual, prog.names]);
  function goLevel(level) {
    if (!shown) return;
    const top = maxLevel(shown.h);
    level = Math.max(1, Math.min(level, top));
    prog.hint = { ...prog.hint, level, seen: Math.max(prog.hint?.seen || 1, level) };
    persist();
    showHint(shown.h, level);
  }
  async function hint(more = false) {
    if (hintBusy) return;
    // (a hint that ruled squares out and has been read to the end is done: the next one builds on it)
    const used = (shown?.h.kind === 'exclude' || shown?.h.kind === 'general' || (shown?.h.kind === 'chain' && !shown.h.cell)) && prog.hint?.seen >= maxLevel(shown.h) && !more;
    if (shown && !used && shown.sig === boardSig() && prog.hint?.id === hintId(shown.h)) {
      goLevel(more ? prog.hint.level + 1 : prog.hint.level);
      return;
    }
    // feedback at once: working out the solution can take a while on a big puzzle (and a phone)
    hintBusy = true;
    hintMessage(t('hThinking'), true);
    try {
      await makeHint();
    } finally {
      hintBusy = false;
    }
  }
  async function makeHint() {
    const a = await getAnalysis();
    if (destroyed || hintEl.hidden) return; // closed while thinking: the player doesn't want it any more
    if (!a.uniquePositions) { closeHint(); message('💡', t('hintNone')); return; }
    const sol = a.solution;
    const show = (h) => {
      // the same hint as before (after a reload, or the board changed without settling it): continue where it was
      const id = hintId(h);
      const prev = prog.hint;
      const level = prev && prev.id === id ? Math.min(prev.level, maxLevel(h)) : 1;
      prog.hint = { id, i: h.i, level, seen: prev && prev.id === id ? Math.max(prev.seen || prev.level, level) : 1 };
      shown = { h, sig: boardSig() };
      persist();
      showHint(h, level);
    };
    const wrong = prog.placed.findIndex((q, i) => q && (q[0] !== sol[i][0] || q[1] !== sol[i][1]));
    if (wrong >= 0) {
      const clash = checkPlacement(p, prog.placed, { ...(a.mapping || {}), ...prog.names }).some((x) => x.why === 'clue' || x.why === 'victim' || x.why === 'row' || x.why === 'col');
      const cell = prog.placed[wrong];
      if (clash) { show({ kind: 'mistake', what: 'placed', i: wrong, cell, why: true }); return; }
      // nothing visibly wrong there: work out why that square can't be, from the people that do stand right
      const right = prog.placed.map((q, i) => (q && q[0] === sol[i][0] && q[1] === sol[i][1] ? q : null));
      const truth0 = { ...(a.mapping || {}), ...(a.roles || {}) };
      const h = await hintAsync(p, right, sol, knowledge(), truth0, { ...playerMarks(), wrongPlaced: { i: wrong, cell } });
      if (destroyed || hintEl.hidden) return;
      show({ ...(h && h.kind === 'mistake' ? h : {}), kind: 'mistake', what: 'placed', i: wrong, cell, why: false });
      return;
    }
    const slip = findMistake(sol);
    if (slip) { show(slip); return; }
    if (hasUnknown && a.mapping) {
      const badName = Object.entries(prog.names).find(([id, v]) => a.mapping[id] && a.mapping[id] !== v);
      if (badName) {
        hintMessage(t('hintNameWrong', a.mapping[badName[0]]));
        flash(cellsOf(badName[0]));
        return;
      }
    }
    // the hidden facts of the solution, as far as they are certain
    const truth = { ...(a.mapping || {}), ...(a.roles || {}) };
    const h = await hintAsync(p, prog.placed, sol, knowledge(), truth, playerMarks());
    if (destroyed || hintEl.hidden) return;
    if (!h) {
      if (hasUnknown && a.mapping) {
        const unnamed = p.regions.find((r) => !r.name && !prog.names[r.id] && a.mapping[r.id]);
        if (unnamed) { hintMessage(t('hintName', a.mapping[unnamed.id])); flash(cellsOf(unnamed.id)); return; }
      }
      hintMessage(t('hintAllGood'));
      return;
    }
    show(h);
  }
  const cellsOf = (id) => {
    const out = [];
    for (let r = 0; r < p.rows; r++) for (let c = 0; c < p.cols; c++) if (p.cells[r][c].r === id) out.push([r, c]);
    return out;
  };

  async function submit() {
    const a = await getAnalysis();
    let ok;
    if (a.uniquePositions) {
      ok = prog.placed.every((q, i) => q[0] === a.solution[i][0] && q[1] === a.solution[i][1]);
      if (ok && hasUnknown && a.mapping) ok = Object.entries(a.mapping).every(([id, v]) => prog.names[id] === v);
    } else {
      ok = checkPlacement(p, prog.placed, prog.names).length === 0;
      if (!ok) { askMarkSolved(a); return; }
    }
    if (!ok) {
      el.querySelector('.boardbox').classList.add('shake');
      setTimeout(() => el.querySelector('.boardbox').classList.remove('shake'), 600);
      message(t('wrongTitle'), t('wrongText'));
      return;
    }
    celebrate();
  }

  // The solver found no (unique) solution, so the app cannot judge the answer: the scan is probably off.
  // Let the player declare the case solved, or open the editor to fix the puzzle.
  function askMarkSolved(a) {
    const m = modal(`<div class="modal-head"><h3>🤔 ${t('cantCheckTitle')}</h3><button class="x" data-close>${ic('close')}</button></div>
      <div class="modal-body"><p>${esc(a.count === 0 ? t('cantCheckNone') : t('cantCheckMulti'))}</p><p class="muted">${esc(t('cantCheckSub'))}</p></div>
      <div class="modal-foot">${onEdit ? `<button class="btn fix">✏️ ${t('fixPuzzle')}</button>` : ''}${onAiCheck ? `<button class="btn ai">🤖 ${t('aiCheck')}</button>` : ''}<button class="btn primary mark">✔ ${t('markSolved')}</button></div>`);
    m.el.querySelector('.mark').addEventListener('click', () => { m.close(); prog.markedSolved = true; celebrate(); });
    m.el.querySelector('.fix')?.addEventListener('click', () => { m.close(); onEdit(); });
    m.el.querySelector('.ai')?.addEventListener('click', () => { m.close(); onAiCheck(); });
  }

  function celebrate() {
    prog.solved = true;
    persist();
    refresh();
    const mi = murdererOf(p, prog.placed);
    const murderer = p.suspects[mi];
    if (navigator.vibrate) navigator.vibrate([30, 60, 30]);
    modal(`<div class="modal-head"><h3>🏆 ${t('solvedTitle')}</h3><button class="x" data-close>${ic('close')}</button></div>
      <div class="modal-body center">
        ${murderer ? `<div class="culprit">${avatarHtml(murderer, mi, 'big')}<div>${t('murdererIs')}<br><b>${esc(murderer.name)}</b></div></div>` : ''}
        <p>${t('time')}: ${formatTime(prog.elapsed)}</p></div>
      <div class="modal-foot"><button class="btn primary" data-close>${t('close')}</button></div>`);
    onSolved?.();
  }

  // ---------- tools ----------
  el.querySelector('.back').addEventListener('click', onBack);
  el.querySelector('.g-chap').addEventListener('click', () => onChapter?.());
  el.querySelector('.xtool').addEventListener('click', () => { xTool = !xTool; if (xTool) { selected = null; eraseTool = false; } refresh(); });
  el.querySelector('.undo').addEventListener('click', undo);
  el.querySelector('.redo').addEventListener('click', redo);
  el.querySelector('.hint').addEventListener('click', () => hint());
  el.querySelector('.submit').addEventListener('click', submit);
  el.querySelector('.howto').addEventListener('click', () => showTutorial());
  el.querySelector('.edit').addEventListener('click', onEdit);
  // phones: rules, edit and start over sit behind one ⋯ button, so the tool bar is a single row
  el.querySelector('.more').addEventListener('click', () => {
    const m = modal(`<div class="modal-head"><h3>${esc(p.title || '')}</h3><button class="x" data-close>${ic('close')}</button></div>
      <div class="modal-body menu">
        <button class="btn mhow">📖 ${t('howToPlay')}</button>
        <button class="btn medit">✏️ ${t('edit')}</button>
        <button class="btn mreset">${ic('reset')} ${t('resetPuzzle')}</button></div>`);
    m.el.querySelector('.mhow').addEventListener('click', () => { m.close(); showTutorial(); });
    m.el.querySelector('.medit').addEventListener('click', () => { m.close(); onEdit(); });
    m.el.querySelector('.mreset').addEventListener('click', () => { m.close(); resetPuzzle(); });
  });
  el.querySelector('.reset').addEventListener('click', () => resetPuzzle());
  function resetPuzzle() {
    if (!confirm(t('confirmReset'))) return;
    clearProgress(p.id);
    clearUndo(p.id);
    prog = { ...emptyProgress(n), sig: layoutSig(p) };
    undoStack.length = 0;
    redoStack.length = 0;
    drawBoard();
  }
  // eraser: a tap picks it as a tool (tap or drag over squares to clear them), holding clears all squares
  const eraser = el.querySelector('.eraser');
  let eraseTimer = null;
  const eraseStart = (e) => {
    e.preventDefault();
    eraser.classList.add('holding');
    eraseTimer = setTimeout(() => {
      eraseTimer = null;
      eraser.classList.remove('holding');
      pushUndo();
      // erasing is input too: the puzzle stays started and the clock keeps its time
      const keep = { names: prog.names, elapsed: prog.elapsed, hint: prog.hint, known: prog.known, started: true };
      prog = { ...emptyProgress(n), ...keep, sig: layoutSig(p) };
      commit();
    }, 900);
  };
  const eraseEnd = (e) => {
    const short = eraseTimer !== null && e.type === 'pointerup';
    clearTimeout(eraseTimer);
    eraseTimer = null;
    eraser.classList.remove('holding');
    if (!short) return;
    eraseTool = !eraseTool;
    if (eraseTool) { xTool = false; selected = null; }
    refresh();
  };
  eraser.addEventListener('pointerdown', eraseStart);
  eraser.addEventListener('pointerup', eraseEnd);
  eraser.addEventListener('pointerleave', eraseEnd);
  eraser.addEventListener('pointercancel', eraseEnd);

  // keyboard: letters select suspects, x = X tool, ctrl+z = undo, escape = deselect
  const onKey = (e) => {
    if (e.target.closest && e.target.closest('input,textarea,select')) return;
    if (document.querySelector('.modal-back')) return;
    if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) { e.preventDefault(); redo(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); return; }
    if (e.key === 'Escape') { select(null); xTool = false; eraseTool = false; refresh(); return; }
    if (e.key.toLowerCase() === 'x' && !e.ctrlKey) {
      const xIsLetter = p.suspects.some((s) => s.name[0].toLowerCase() === 'x');
      if (!xIsLetter) { xTool = !xTool; if (xTool) { selected = null; eraseTool = false; } refresh(); return; }
    }
    const i = p.suspects.findIndex((s) => s.name[0].toLowerCase() === e.key.toLowerCase());
    if (i >= 0 && e.key.length === 1) select(selected === i ? null : i);
  };
  document.addEventListener('keydown', onKey);

  // ---------- timer ----------
  timerEl.hidden = !settings.showTimer;
  // the clock runs from the player's first input on (not from opening the puzzle), and only while they are at it
  const clock = playClock((ms) => { if (!prog.solved && hasStarted(prog)) prog.elapsed += ms; }, () => { if (hasStarted(prog)) persist(); });
  const tick = () => {
    const on = clock.tick();
    timerEl.textContent = formatTime(prog.elapsed);
    timerEl.classList.toggle('still', !on && !prog.solved);
    return on;
  };
  tick();
  const timer = setInterval(() => { if (tick() && hasStarted(prog) && Math.floor(prog.elapsed / 1000) % 5 === 0) persist(); }, 1000);

  drawCards();
  drawBoard();
  if (!settings.tutorialSeen) { settings.tutorialSeen = true; showTutorial(); }

  // Right away (in the background) check that the puzzle has exactly one solution; warn when it doesn't.
  getAnalysis().then((a) => {
    if (destroyed || a.uniquePositions) return;
    const warn = el.querySelector('.g-warn');
    warn.innerHTML = `<div class="g-warn-text"><b>⚠️ ${esc(a.count === 0 ? t('warnNone') : t('warnMulti', a.truncated ? `${a.positionCount}+` : a.positionCount))}</b>
      <p>${esc(t('warnAdvice'))}</p></div>
      <div class="g-warn-actions">${onEdit ? `<button class="btn small wedit">✏️ ${t('warnEdit')}</button>` : ''}
      ${onAiCheck ? `<button class="btn small primary wai">🤖 ${t('aiCheck')}</button>` : ''}
      <button class="iconbtn wclose" title="${t('close')}">${ic('close')}</button></div>`;
    warn.hidden = false;
    warn.querySelector('.wedit')?.addEventListener('click', onEdit);
    warn.querySelector('.wai')?.addEventListener('click', onAiCheck);
    warn.querySelector('.wclose').addEventListener('click', () => { warn.hidden = true; });
  });

  return {
    selected: () => selected,
    select: (i) => { if (i < n) select(i); },
    supersede() {
      superseded = true;
    },
    destroy() {
      destroyed = true;
      flushUndo();
      document.removeEventListener('visibilitychange', onHide);
      removeEventListener('pagehide', flushUndo);
      fitObs?.disconnect();
      namesObs?.disconnect();
      stacked.removeEventListener?.('change', fitBoard);
      clearInterval(timer);
      clock.stop();
      persist();
      document.removeEventListener('keydown', onKey);
      removeEventListener('resize', placeHintBox);
    },
  };
}
