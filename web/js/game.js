// The play screen: mirrors the murdoku.com player (select suspect, tap = note, hold = place, X tool, undo, hint, submit).
import { buildBoard, clueHtml, esc, seatIcons, pieceHtml, markSquares, hasBadge } from './board.js';
import { checkPlacement, murdererOf, cellAt } from './solver.js';
import { analyseAsync, hintAsync } from './analysis.js';
import { regionCells } from './model.js';
import { hintTexts } from './hint-text.js';
import { loadProgress, saveProgress, clearProgress, isStale, layoutSig, hasStarted, loadUndo, saveUndo, clearUndo } from './storage.js';
import { playClock } from './play-clock.js';
import { t } from './i18n.js';
import { modal, message, toast, avatarHtml, formatTime, h, ic } from './ui.js';
import { showTutorial } from './tutorial.js';
import { pullToSync } from './pull.js';
import { chapterLabel } from './chapters.js';

const HOLD_MS = 450;
const key = (r, c) => `${r},${c}`;

const MEMO = 2; // (how hints remember what they told, see learnOut)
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
  // (what hints of an older version remembered is not on the board: hints go by the board now, see learnOut)
  if (prog.known && prog.memo !== MEMO) { delete prog.known['#out']; delete prog.known['#asked']; }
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
    else if (prog.solved) {
      // a solved puzzle whose steps are not here (solved on another device, or many puzzles ago): undo still opens it
      // again, by taking the people off one at a time
      const q = { ...JSON.parse(JSON.stringify(prog)), solved: false, elapsed: undefined, started: undefined };
      const steps = [];
      for (let i = n - 1; i >= 0; i--) {
        if (!q.placed[i]) continue;
        removePiece(i, q);
        steps.unshift(JSON.stringify(q));
      }
      undoStack.push(...steps);
    }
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
      <button class="tool eraser" title="${t('eraseHelp')}"><span class="ti">🧽</span><span class="tl">${t('erase')}</span></button>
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
  // pull down to sync, but not from the board (dragging marks squares), or the hint box (they drag too)
  pullToSync(el, { skip: '.board-wrap, .g-hint, .selbar' });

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
  // after undo or redo: a name given to an area can come or go too, and that is on the labels
  function redraw(namesBefore) {
    if (JSON.stringify(prog.names) === namesBefore) { refresh(); return; }
    closeHint(); // (made for areas with other names)
    drawBoard();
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

  function removePiece(i, q = prog) {
    q.placed[i] = null;
    for (const k of Object.keys(q.xAuto)) {
      q.xAuto[k] = q.xAuto[k].filter((j) => j !== i);
      if (!q.xAuto[k].length) delete q.xAuto[k];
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
    const names = JSON.stringify(prog.names);
    prog = { ...JSON.parse(s), elapsed, started };
    persist();
    redraw(names);
  }
  // forward again: what undo took back
  function redo() {
    const s = redoStack.pop();
    if (!s) return;
    undoStack.push(snapshot());
    const { elapsed, started } = prog;
    const names = JSON.stringify(prog.names);
    prog = { ...JSON.parse(s), elapsed, started };
    persist();
    redraw(names);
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
  const {
    chainPages, pagesOf, sq, sqs, generalStays, generalGone, names, linesName, outNames, onlyNeed, nameOf, joinWith,
    quotaText, takenAreas, crowdLines, leastText, generalArea, regName, supposeText, onlyCould, remember, onlyEnd,
    ruleWhy, viaText, stepText, listSteps, beforeText, story, ownWhy, notesItems, tiedRefs, generalText, excludeItems, nudge, factOf,
    factQuestion, roleName, areaRef, factAnswer, valuesText, alsoText, quoteOnce,
  } = hintTexts(p, () => prog);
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
  function closeHint() {
    clearMarks();
    hintEl.hidden = true;
    hintEl.innerHTML = '';
  }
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
    prog.memo = MEMO;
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
  // What later hints may build on. They go by what is on the board, so the same board gives the same hint: remembered is
  // only why a note went (it counts once the player took it away), and everything of a hint that leaves nothing to do on
  // the board.
  function learnOut(h) {
    const all = h.out.map((o) => (o.length === 3 ? o : [h.i, ...o]));
    const told = h.effect ? all.filter(([j, r, c]) => (prog.notes[key(r, c)] || []).includes(j)) : all;
    const have = prog.known?.['#out'] || [];
    const add = told.filter(([j, r, c]) => !have.some(([a, b, d]) => a === j && b === r && d === c));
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
      mark(h.drop.length || (h.cross?.length && !h.note) ? generalGone(h) : [], 'gone');
      if (h.rule === 'lines') return `<p>${t('hGen2Lines', names(h.group), linesName(h), h.hidden, outNames(h))}</p>`;
      if (h.rule === 'spots') return `<p>${onlyNeed(h.need)} ${t('hSpots2')}</p>`;
      if (h.rule === 'tied') return `<p>${t('hTied2', nameOf(h.m), joinWith(h.options.map((o) => String(o.line + 1)), 'or'), names(h.group.slice(1)), h.axis, h.group.length > 2)}</p>`;
      if (h.rule === 'quota') return `<p>${quotaText(h)} ${t('hQuota2')}</p>`;
      if (h.rule === 'voids') return `<p>${t('hVoid2', takenAreas(h.step.occ))}</p>`;
      if (h.rule === 'fills' && h.groups) return `<ul class="story">${crowdLines(h).map((x) => `<li>${x}</li>`).join('')}</ul><p>${t('hCrowd2')}</p>`;
      if (h.rule === 'fills') return `<p>${leastText(h)} ${t('hFill2')}</p>`;
      if (h.rule === 'solo') return `<p>${t('hSolo2', nameOf(h.q))}</p>`;
      if (h.rule === 'only') return `<p>${onlyNeed(h.need)} ${h.could.length > h.who.length ? t('hOnly2', names(h.could)) : t('hOnly2One', names(h.who))}</p>`;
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
    // One button for the next step, always the same; only at the end, when something changes on the board, it says what.
    const next = `${back}<button class="btn small primary hmore">${t('hNext')}</button>`;
    const act = (cls, text) => `${back}<button class="btn small primary ${cls}">${text}</button>`;
    const fx = h.effect;
    const foot0 = !fx ? act('hdone', t('hDone')) : fx.kind === 'place' ? act('hplace', t('hPlace', nameOf(fx.i)))
      : fx.kind === 'note' ? act('hnote', t('hDoNote', nameOf(fx.i))) : fx.kind === 'cross' ? act('hcross', t('hDoCross', fx.cells.length))
        : act('hdrop', new Set(fx.list.map((o) => o[0])).size === 1 ? t('hDropNotes', nameOf(fx.list[0][0])) : t('hDropNotesAll'));
    foot = level < top ? next : foot0;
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
          if (!h.tidy) learnOut(h);
          for (const x of h.parts) if (x.fact) learn(x.fact.key, x.left);
        }
      }
    } else if (page >= 0) {
      const pg = pages[page];
      const last = page === pages.length - 1;
      const lead = page ? '' : h.kind === 'exclude' ? `<p>${h.drop.length ? t('hExcludeIntro', who, h.out.length) : t('hFact3Ex', who)}</p>` : h.kind === 'trial' ? `<p>${t('hTryOne', who, h.options.length)}</p>` : h.kind === 'general' ? `<p>${onlyNeed(h.need)} ${onlyCould(h)}</p>` : '';
      body = `${pg.crumbs.length ? `<p class="muted">${t('hWalkWith', pg.crumbs.map((x) => x.text).join('; '))}</p>` : ''}${lead}<ul class="story">${pg.items.map((x) => `<li>${x}</li>`).join('')}</ul>${last && h.kind === 'exclude' ? remember(h) : last && h.kind === 'general' ? alsoText(h) + onlyEnd(h) : ''}`;
      mark(pg.crumbs.map((x) => x.cell).filter(Boolean));
      if (h.kind === 'general' && last) { mark(generalStays(h)); mark(generalGone(h), 'gone'); } else mark(pg.cells, 'gone');
      if (last && (h.kind === 'exclude' || h.kind === 'general')) learnOut(h);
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
          mark(regionCells(p, reg));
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
        body = `<p>${h.rule === 'solo' ? t('hSolo1', nameOf(h.q)) : h.rule === 'tied' ? t('hTied1', names(h.group), tiedRefs(h)) : h.rule === 'quota' ? t('hQuota1', quotaText(h)) : h.rule === 'voids' ? t('hVoid1', h.step.n, h.step.rule?.text ? t('hQuote', clueHtml(h.step.rule.text)) : '') : h.rule === 'plain' ? t('hNotePlain1', who) : h.whole ? t(h.note ? 'hAll1Note' : 'hAll1', who) : h.rule === 'lines' ? t('hGen1Lines', linesName(h), names(h.group), h.hidden) : h.rule === 'only' || h.rule === 'spots' ? t(h.rule === 'spots' ? 'hSpots1' : 'hOnly1', onlyNeed(h.need)) : h.rule === 'fills' ? (h.groups ? t('hCrowd1', linesName(h)) : t('hFill1', regName(h.reg))) : h.note ? t('hNote1', who, generalArea(h), h.outside) : h.rule === 'blocks' ? t('hGen1Blocks', nameOf(h.q)) : h.rule === 'full' ? t('hGen1Full', regName(h.reg)) : t('hGen1Area', who, generalArea(h), h.outside)}</p>`;
        if (h.rule !== 'plain' && !h.whole) mark(['blocks', 'lines', 'only', 'solo', 'spots', 'fills', 'voids', 'tied', 'quota'].includes(h.rule) ? (h.proofs ? [...h.at, ...h.proofs.flatMap((x) => x.cells)] : h.at) : (h.more || [h]).flatMap((x) => regionCells(p, x.reg)));
      } else {
        body = generalText(h);
        mark(h.note ? h.stay : generalStays(h));
        mark(h.drop.length || (h.cross?.length && !h.note) ? generalGone(h) : [], 'gone');
        learnOut(h);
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
        body = `<p>${keyStep ? nudge(keyStep, i) : t(h.marks ? 'hAlreadyMarks' : 'hAlready', who)}</p>`;
        if (keyStep?.tech === 'demand') mark(keyStep.spots);
        if (keyStep && (keyStep.tech === 'rowNeed' || keyStep.tech === 'colNeed')) {
          const line = [];
          for (let x = 0; x < (keyStep.tech === 'rowNeed' ? p.cols : p.rows); x++) line.push(keyStep.tech === 'rowNeed' ? [keyStep.line, x] : [x, keyStep.line]);
          mark(line);
        }
      } else {
        const items = [...(h.before || []).map(beforeText), ...listSteps(h.steps, i)];
        answer();
        if (h.marks && !items.length) body += `<p>${t('hMustMarks', who, sq(h.cell))}</p>`;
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
      if (f.kind === 'area') mark(regionCells(p, h.fact.key));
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
    if (h.also?.length && h.kind !== 'chain' && h.kind !== 'general' && level === (['trial', 'cases', 'fact', 'narrow'].includes(h.kind) ? top - 1 : top)) body += alsoText(h);
    // back / next / close in the head, which never scrolls away; only the text below scrolls
    paintHint(`<div class="g-hint-head"><b>💡<span class="hword"> ${t('hint')}</span></b><span class="hcount">${level}/${top}</span>
      <span class="hacts">${foot}</span><button class="iconbtn hclose" title="${t('close')}">${ic('close')}</button></div>
      <div class="g-hint-body">${quoteOnce(body)}</div>`);
    hintEl.querySelector('.hclose').addEventListener('click', closeHint);
    hintEl.querySelector('.hmore')?.addEventListener('click', () => hint(true));
    hintEl.querySelector('.hdone')?.addEventListener('click', closeHint);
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
      // (notes the hint explained away on the way there)
      for (const c of h.before || []) if (c.narrow) dropNotes(c.out.map((x) => [c.j, ...x]));
      place(fx.i, ...fx.cell);
      closeHint();
      commit();
    });
    hintEl.querySelector('.hdrop')?.addEventListener('click', () => {
      pushUndo();
      dropNotes(fx.list);
      closeHint();
      commit();
    });
    hintEl.querySelector('.hnote')?.addEventListener('click', () => {
      pushUndo();
      for (const c of fx.cells) { const k = key(...c); if (!hasX(k) && !(prog.notes[k] || []).includes(fx.i)) prog.notes[k] = [...(prog.notes[k] || []), fx.i]; }
      closeHint();
      commit();
    });
    hintEl.querySelector('.hcross')?.addEventListener('click', () => {
      pushUndo();
      for (const c of fx.cells) setX(key(...c), true);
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
  function hintMessage(text, busy = false) {
    paintHint(`<div class="g-hint-head"><b>💡<span class="hword"> ${t('hint')}</span></b><button class="iconbtn hclose" title="${t('close')}">${ic('close')}</button></div><div class="g-hint-body"><p>${busy ? '<span class="hspin"></span>' : ''}${esc(text)}</p></div>`);
    hintEl.querySelector('.hclose').addEventListener('click', closeHint);
  }
  let hintBusy = false;
  // The hint on screen and the board it was made for: as long as the board is unchanged, the hint button shows the
  // same hint again (at the step the player was at) instead of moving on; once the board changes, a new hint is made.
  let shown = null;
  const hintMemo = new Map();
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
    // (a hint that leaves nothing to do on the board and has been read to the end is done: the next one builds on it)
    const used = shown && !shown.h.effect && !['mistake'].includes(shown.h.kind) && !(shown.h.fact && !shown.h.fact.key.startsWith('@')) && prog.hint?.seen >= maxLevel(shown.h) && !more;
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
        flash(regionCells(p, badName[0]));
        return;
      }
    }
    // the hidden facts of the solution, as far as they are certain
    const truth = { ...(a.mapping || {}), ...(a.roles || {}) };
    // (the same board again, after an undo for instance: the same hint, whatever the clock would make of it)
    const memo = `${boardSig()}${JSON.stringify([prog.xAuto, prog.known])}`;
    const h = hintMemo.get(memo) ?? await hintAsync(p, prog.placed, sol, knowledge(), truth, playerMarks());
    if (h) hintMemo.set(memo, h);
    if (destroyed || hintEl.hidden) return;
    if (!h) {
      if (hasUnknown && a.mapping) {
        const unnamed = p.regions.find((r) => !r.name && !prog.names[r.id] && a.mapping[r.id]);
        if (unnamed) { hintMessage(t('hintName', a.mapping[unnamed.id])); flash(regionCells(p, unnamed.id)); return; }
      }
      hintMessage(t('hintAllGood'));
      return;
    }
    show(h);
  }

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
  // eraser: picks it as a tool (then tap or drag over squares to clear them)
  el.querySelector('.eraser').addEventListener('click', () => {
    eraseTool = !eraseTool;
    if (eraseTool) { xTool = false; selected = null; }
    refresh();
  });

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
