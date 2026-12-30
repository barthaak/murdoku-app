// Puzzle editor: correct a scanned puzzle (areas, terrain, objects, suspects, rules) and verify it has one solution.
import { normalizePuzzle, carpetsToTerrain } from './model.js';
import { buildBoard, esc, seatIcons, pieceHtml, markSquares, doorSide } from './board.js';
import { checkAsync, cancelCheck } from './analysis.js';
import { TERRAIN_LIST, OBJECT_TYPES, OBJECT_NL, objectIcon, terrainStyle, terrainLabel, terrainKind, terrainDefaultColor, spansSquares, isWindow, isDoorway } from './art.js';
import { t, getLang } from './i18n.js';
import { h, toast, downloadText, avatarHtml, ic, missingText, missingItemsText } from './ui.js';
import { loadScanImages } from './storage.js';
import { cropPortrait, rotatePortrait } from './portrait-crop.js';
import { applyChapters, chapterLabel } from './chapters.js';

const REGION_COLORS = ['#e63946', '#2a9d8f', '#e9c46a', '#8338ec', '#fb8500', '#3a86ff', '#06d6a0', '#ff006e', '#8d99ae', '#6a994e', '#bc6c25', '#4361ee'];
const ID_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

export function mountEditor(root, raw, { onBack, onSave, onPlay, onAiCheck, initialMessage, chapters = [], pickChapters }) {
  let cp = carpetsToTerrain(JSON.parse(JSON.stringify(raw))); // compact puzzle being edited (rugs as ground)
  let p = normalizePuzzle(cp);
  let brush = { mode: 'region', value: p.regions[0]?.id || 'A', objType: cp.objects?.[0]?.type || 'table', objOcc: false, wallType: 'window' };
  let tab = 'grid';
  let showSolution = false;
  let lastAnalysis = null;
  let dirty = false;
  let selObj = null; // object selected in object mode (a reference into cp.objects)
  const objName = (type) => (document.documentElement.lang === 'en' ? type : OBJECT_NL[type] || type);

  root.innerHTML = '';
  const el = h(`<div class="editor">
    <header class="g-head e-head">
      <button class="iconbtn back" title="${t('back')}">${ic('back')}</button>
      <div class="e-headtitle"><small>${t('editPuzzle')}</small><b class="e-name"></b>
        <button class="e-chap" title="${t('moveTo')}"></button></div>
      <div class="e-actions">
        <button class="iconbtn undo" title="${t('undo')} (Ctrl+Z)" disabled>${ic('undo')}</button>
        <button class="iconbtn redo" title="${t('redo')} (Ctrl+Y)" disabled>${ic('redo')}</button>
        <button class="btn save primary">${t('save')}</button>
        <button class="btn play">▶ ${t('play')}</button>
      </div>
    </header>
    <aside class="e-side">
      <nav class="tabs">
        <button data-tab="grid">${t('regions')}</button>
        <button data-tab="suspects">${t('suspects')}</button>
        <button data-tab="info">Info</button>
        <button data-tab="json">JSON</button>
      </nav>
      <div class="tab-body"></div>
    </aside>
    <main class="e-main">
      <div class="e-statusbar"><div class="e-status"></div>
        <div class="e-sbtns"><button class="btn small check">↻ ${t('analyse')}</button>
        ${onAiCheck ? `<button class="btn small aicheck">🤖 ${t('aiCheck')}</button>` : ''}</div></div>
      <div class="e-brushbar"></div>
      <div class="board-wrap"><div class="boardbox"></div></div>
      <label class="chk"><input type="checkbox" class="showsol"> ${t('showSolution')}</label>
    </main>
  </div>`);
  root.appendChild(el);
  const boardEl = el.querySelector('.boardbox');
  const body = el.querySelector('.tab-body');
  const status = el.querySelector('.e-status');
  const brushbar = el.querySelector('.e-brushbar');
  const nameEl = el.querySelector('.e-name');
  // the chapter folder the puzzle is in: always in sight, and a tap changes it
  const chapEl = el.querySelector('.e-chap');
  const showChap = () => {
    const names = (cp.chapters || []).map((id) => chapterLabel(chapters.find((c) => c.id === id)) || id);
    chapEl.textContent = `📁 ${names.length > 1 ? t('chaptersN', names.length) : names[0] || t('noChapter')} ▾`;
    chapEl.title = names.join(' + ');
  };
  const showName = () => { nameEl.textContent = cp.title || t('title'); showChap(); };
  showName();
  chapEl.addEventListener('click', async () => {
    const res = await pickChapters?.(cp.chapters || []);
    if (!res) return;
    chapters = res.chapters;
    cp.chapters = res.ids;
    applyChapters(cp, chapters);
    changed();
    showChap();
    if (tab === 'info') renderTab();
  });

  // the header always shows a short verdict, also when the status bar is scrolled away
  const verdictEl = el.querySelector('.e-headtitle small');
  status.addEventListener('click', () => status.classList.toggle('open'));
  function setStatus(text, kind = 'info', short = null) {
    status.className = `e-status ${kind}${status.classList.contains('open') ? ' open' : ''}`;
    status.textContent = text;
    verdictEl.className = `e-verdict ${kind}`;
    verdictEl.textContent = short || t('editPuzzle');
  }
  // ---------- undo: a snapshot of the puzzle before every change ----------
  const undoStack = [];
  const redoStack = []; // what undo took back, until a new change is made
  let lastState = JSON.stringify(cp);
  const undoBtn = el.querySelector('.undo');
  const redoBtn = el.querySelector('.redo');
  function track() {
    const now = JSON.stringify(cp);
    if (now === lastState) return;
    undoStack.push(lastState);
    if (undoStack.length > 100) undoStack.shift();
    lastState = now;
    redoStack.length = 0;
    undoBtn.disabled = false;
    redoBtn.disabled = true;
  }
  function touch() { dirty = true; track(); }
  function undo() {
    if (!undoStack.length) return;
    redoStack.push(JSON.stringify(cp));
    restore(undoStack.pop());
  }
  function redo() {
    if (!redoStack.length) return;
    undoStack.push(JSON.stringify(cp));
    restore(redoStack.pop());
  }
  function restore(state) {
    cp = JSON.parse(state);
    lastState = JSON.stringify(cp);
    undoBtn.disabled = !undoStack.length;
    redoBtn.disabled = !redoStack.length;
    selObj = null;
    dirty = true;
    lastAnalysis = null;
    p = normalizePuzzle(cp);
    showName();
    drawBoard();
    renderTab();
    scheduleCheck();
  }
  undoBtn.addEventListener('click', undo);
  redoBtn.addEventListener('click', redo);
  const onKey = (e) => {
    if (!el.isConnected) { document.removeEventListener('keydown', onKey); return; }
    if (e.key === 'Escape' && selObj && !e.target.closest?.('input, textarea, select')) { selObj = null; renderBrushbar(); redraw(); return; }
    if (!(e.ctrlKey || e.metaKey) || e.target.closest?.('input, textarea')) return;
    const k = e.key.toLowerCase();
    if (k === 'y' || (e.shiftKey && k === 'z')) { e.preventDefault(); redo(); } else if (k === 'z') { e.preventDefault(); undo(); }
  };
  document.addEventListener('keydown', onKey);
  function changed() {
    dirty = true;
    track();
    lastAnalysis = null;
    p = normalizePuzzle(cp);
    drawBoard();
    scheduleCheck();
  }
  // every change is checked automatically (in a worker), so the status always tells whether the puzzle works
  let checkTimer = null;
  const scheduleCheck = () => { clearTimeout(checkTimer); checkTimer = setTimeout(() => check(false), 700); };
  const regionColor = (id) => REGION_COLORS[cp.regions.findIndex((r) => r.id === id) % REGION_COLORS.length] || '#999';
  // dark letters on light area colours (yellow, mint…), white on dark ones
  const regionInk = (id) => {
    const [r, g, b] = regionColor(id).match(/\w\w/g).map((x) => { const v = parseInt(x, 16) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
    const L = 0.2126 * r + 0.7152 * g + 0.0722 * b; // pick whichever gives the higher contrast
    return 1.05 / (L + 0.05) >= (L + 0.05) / 0.0623 ? '#fff' : '#1d1d1f';
  };

  // ---------- board ----------
  function drawBoard() {
    queueMicrotask(() => fitBoard()); // the grid size may have changed
    const { cellEls } = buildBoard(boardEl, p, { regionLabel: (reg) => reg.name || '???' });
    for (let r = 0; r < p.rows; r++)
      for (let c = 0; c < p.cols; c++) {
        const d = cellEls[r][c];
        const tag = document.createElement('span');
        tag.className = 'rtag';
        tag.textContent = p.cells[r][c].r;
        tag.style.background = regionColor(p.cells[r][c].r);
        tag.style.color = regionInk(p.cells[r][c].r);
        d.appendChild(tag);
      }
    if (brush.mode === 'object' && selObj) for (const [r, c] of selObj.cells) cellEls[r]?.[c]?.classList.add('osel');
    if (showSolution && lastAnalysis && lastAnalysis.solution) {
      lastAnalysis.solution.forEach(([r, c], i) => {
        const s = p.suspects[i];
        cellEls[r][c].querySelector('.piece').innerHTML = pieceHtml(avatarHtml(s, i, 'onboard'), s.name[0], seatIcons(p).get(`${r},${c}`), markSquares(p).get(`${r},${c}`));
        cellEls[r][c].classList.add('has-piece');
      });
    }
  }
  let painting = null;
  const cellFrom = (e) => {
    const target = document.elementFromPoint(e.clientX, e.clientY);
    const cell = target && target.closest && target.closest('.cell');
    return cell && boardEl.contains(cell) ? [+cell.dataset.r, +cell.dataset.c] : null;
  };
  boardEl.classList.add('editing'); // touch-action: none, a finger paints instead of scrolling
  boardEl.addEventListener('pointerdown', (e) => {
    if (e.button === 2) return;
    const rc = cellFrom(e);
    if (!rc) return;
    e.preventDefault();
    boardEl.setPointerCapture?.(e.pointerId);
    painting = { done: new Set(), obj: null, terr: {}, edits: 0 };
    if (brush.mode === 'object') {
      // tapping an object selects it; dragging from it makes it bigger. Tapping an empty square places a new object.
      const [r, c] = rc;
      const hit = objectAt(r, c, false);
      if (hit) {
        painting.toggle = hit === selObj; // tapping the selected object again lets go of it (unless dragging from it)
        painting.obj = selObj = hit;
        painting.done.add(`${r},${c}`);
        brush.objType = hit.type;
        brush.objOcc = hit.occupiable !== false;
        renderBrushbar();
        redraw();
        return;
      }
    }
    if (brush.mode === 'wall') {
      if (tapWall(rc, spotIn(e, rc))) painting.edits++;
      painting.once = true; // (a tap, not a stroke)
      return;
    }
    // erasing at a window or door takes that away, and leaves what stands in the squares
    if (brush.mode === 'erase' && eraseWall(rc, spotIn(e, rc))) { painting.edits++; painting.once = true; return; }
    if (brush.mode === 'mark') {
      // the first square decides: on (it didn't have this kind yet) or off for the whole stroke
      const [r, c] = rc;
      painting.markOn = !markAt(r, c, brush.markLabel);
    }
    paint(rc);
  });
  boardEl.addEventListener('pointermove', (e) => { if (painting && !painting.once) { const rc = cellFrom(e); if (rc) paint(rc); } });
  const stop = () => {
    if (!painting) return;
    const edited = painting.edits > 0;
    if (painting.toggle && !edited) { selObj = null; renderBrushbar(); }
    painting = null;
    if (edited) { changed(); renderTab(); } else redraw();
  };
  // redraw at most once per frame while a finger moves over the board
  let frame = 0;
  function redraw() {
    if (frame) return;
    frame = requestAnimationFrame(() => { frame = 0; p = normalizePuzzle(cp); drawBoard(); });
  }
  const isMark = (o) => o.type === 'mark';
  // ---------- windows and doors: in a wall, not in a square ----------
  const inWall = (o) => (o.between || o.corner) && (o.cells || []).length <= 2 && (isWindow(o.type, o.icon) || isDoorway(o.type, o.icon));
  // a wall is named by the grid line it is on: "v2,3" = left of row 2, column 3; "h2,3" = above it
  const lineOf = (r, c, side) => (side === 't' ? `h${r},${c}` : side === 'b' ? `h${r + 1},${c}` : side === 'l' ? `v${r},${c}` : `v${r},${c + 1}`);
  function wallOf(o) {
    const [a, b] = o.cells || [];
    if (!a) return null;
    if (b) return a[0] === b[0] ? `v${a[0]},${Math.max(a[1], b[1])}` : `h${Math.max(a[0], b[0])},${a[1]}`;
    // (a door that is listed as a thing in one square is drawn in the wall of that square too)
    const side = inWall(o) && 'tblr'.includes(o.side || '-') ? o.side : isDoorway(o.type, o.icon) || inWall(o) ? doorSide(p, ...a) : null;
    return side && lineOf(...a, side);
  }
  const wallThing = (line) => (cp.objects || []).find((o) => !isMark(o) && wallOf(o) === line);
  const areaAt = (r, c) => { const x = cp.regionMap[r]?.[c]; return x && x !== '.' ? x : null; };
  // the four sides of a square, the one nearest to the finger first: { side, line, next (the square behind it), wall }
  function sidesOf([r, c], [x, y]) {
    return [['l', x, 0, -1], ['r', 1 - x, 0, 1], ['t', y, -1, 0], ['b', 1 - y, 1, 0]].sort((a, b) => a[1] - b[1])
      .map(([side, far, dr, dc]) => ({ side, far, line: lineOf(r, c, side), next: areaAt(r + dr, c + dc) ? [r + dr, c + dc] : null, wall: areaAt(r + dr, c + dc) !== areaAt(r, c) }));
  }
  // where in its square the finger is (0..1 from the left and from the top)
  const spotIn = (e, [r, c]) => {
    const b = boardEl.querySelector(`.cell[data-r="${r}"][data-c="${c}"]`).getBoundingClientRect();
    return [(e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height];
  };
  // put the chosen kind in the wall nearest to the finger; the same kind there already: take it away
  function tapWall(rc, spot) {
    if (!areaAt(...rc)) return false;
    const at = sidesOf(rc, spot).find((q) => q.wall || wallThing(q.line));
    if (!at) { toast(t('noWall')); return false; }
    const old = wallThing(at.line);
    if (old) cp.objects = cp.objects.filter((o) => o !== old);
    const same = old && (brush.wallType === 'window' ? isWindow(old.type, old.icon) : isDoorway(old.type, old.icon));
    if (!same) {
      const cells = at.next ? [rc, at.next].sort((a, b) => a[0] - b[0] || a[1] - b[1]) : [rc];
      (cp.objects ||= []).push({ type: brush.wallType, between: true, cells, occupiable: true, ...(at.next ? {} : { side: at.side }) });
    }
    redraw();
    return true;
  }
  function eraseWall(rc, spot) {
    const near = sidesOf(rc, spot).filter((q) => wallThing(q.line));
    const full = (cp.objects || []).some((o) => !inWall(o) && o.cells.some(([r, c]) => r === rc[0] && c === rc[1]));
    if (!near.length || (full && near[0].far > 0.25)) return false;
    const old = wallThing(near[0].line);
    cp.objects = cp.objects.filter((o) => o !== old);
    redraw();
    return true;
  }
  // squares that are gone (left out, or cut off by a smaller grid): a window or door stays in the wall of the square
  // that is left; what lies on a crossing goes when one of its squares goes
  function dropSquares(gone) {
    const out = [];
    for (const o of cp.objects || []) {
      const cells = (o.cells || []).filter(([r, c]) => !gone(r, c));
      if (!cells.length) continue;
      if (cells.length === o.cells.length || !(o.between || o.corner)) { out.push(Object.assign(o, { cells })); continue; }
      if (!inWall(o)) continue;
      const [[r, c]] = cells;
      const [r2, c2] = o.cells.find((x) => gone(...x));
      out.push(Object.assign(o, { cells, side: r2 < r ? 't' : r2 > r ? 'b' : c2 < c ? 'l' : 'r' }));
    }
    cp.objects = out;
  }
  const objectAt = (r, c, marks = true) => (cp.objects || []).find((o) => (marks || !isMark(o)) && !inWall(o) && (o.cells || []).some(([rr, cc]) => rr === r && cc === c));
  const markAt = (r, c, label) => (cp.objects || []).some((o) => isMark(o) && o.label === label && o.cells.some(([rr, cc]) => rr === r && cc === c));
  // the kinds of special squares: those of the puzzle's chapters, and those already in the puzzle
  function markKinds() {
    const out = new Map();
    for (const ch of chapters) if ((cp.chapters || []).includes(ch.id)) for (const m of ch.marks || []) out.set(m.label, m);
    for (const o of cp.objects || []) if (isMark(o) && o.label && !out.has(o.label)) out.set(o.label, { label: o.label, color: o.color, icon: o.icon });
    return [...out.values()];
  }
  // the terrain most of an area's cells have: a cell joining the area takes it over (book areas = one colour)
  function areaTerrain(id, r0, c0) {
    const count = {};
    for (let r = 0; r < cp.rows; r++)
      for (let c = 0; c < cp.cols; c++)
        if (cp.regionMap[r][c] === id && (r !== r0 || c !== c0)) count[cp.terrainMap[r][c]] = (count[cp.terrainMap[r][c]] || 0) + 1;
    return Object.entries(count).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
  }
  boardEl.addEventListener('pointerup', stop);
  boardEl.addEventListener('pointercancel', stop);

  const setChar = (arr, r, c, ch) => { const s = arr[r]; arr[r] = s.slice(0, c) + ch + s.slice(c + 1); };
  function removeObjectAt(r, c, marks = true) {
    // (what is in a wall or on a crossing leaves its squares free: a new object there leaves it alone, erasing takes it
    // away whole)
    const on = (o) => o.cells?.some(([rr, cc]) => rr === r && cc === c);
    if (marks) cp.objects = (cp.objects || []).filter((o) => inWall(o) || !(o.between || o.corner) || !on(o));
    for (const o of cp.objects || []) if ((marks || !isMark(o)) && !(o.between || o.corner)) o.cells = (o.cells || []).filter(([rr, cc]) => rr !== r || cc !== c);
    cp.objects = (cp.objects || []).filter((o) => o.cells.length);
  }
  function paint([r, c]) {
    const k = `${r},${c}`;
    if (painting.done.has(k)) return;
    painting.done.add(k);
    // a spot that is no square (outside the board) only changes by the area brush, which makes it a square: no
    // terrain, object, special square or label lands there by a finger sliding past the edge
    if (cp.regionMap[r]?.[c] === '.' && brush.mode !== 'region') return;
    painting.edits++;
    if (brush.mode === 'region') {
      if (!(brush.value in painting.terr)) painting.terr[brush.value] = areaTerrain(brush.value, r, c);
      setChar(cp.regionMap, r, c, brush.value);
      if (brush.value === '.') { if (cp.terrainMap?.[r]) setChar(cp.terrainMap, r, c, '.'); dropSquares((rr, cc) => rr === r && cc === c); } // no square: nothing on it
      else if (painting.terr[brush.value] && cp.terrainMap?.[r]) setChar(cp.terrainMap, r, c, painting.terr[brush.value]);
    }
    else if (brush.mode === 'terrain') {
      // the brush is a terrain letter of this puzzle (kind + colour); a name (older brush) gets a letter first
      const ch = p.terrainKey[brush.value] ? brush.value : terrainLetter(brush.value);
      setChar(cp.terrainMap, r, c, ch);
    } else if (brush.mode === 'object') {
      cp.objects ||= [];
      const spans = spansSquares(brush.objType);
      // one stroke = one bed or table; a chair, shrub or tree is one per square, also when painted side by side
      let o = spans && painting.obj && cp.objects.includes(painting.obj) && spansSquares(painting.obj.type) ? painting.obj : null;
      // tapping a square right next to the selected bed or table (same kind) makes it bigger
      if (!o && spans && painting.edits === 1 && selObj && cp.objects.includes(selObj) && selObj.type === brush.objType
        && selObj.cells.some(([rr, cc]) => Math.abs(rr - r) + Math.abs(cc - c) === 1)) o = painting.obj = selObj;
      removeObjectAt(r, c, false); // a special square (task) stays under the object
      if (!o) {
        o = { type: brush.objType, cells: [], occupiable: brush.objOcc };
        cp.objects.push(o);
        painting.obj = o;
      }
      if (!cp.objects.includes(o)) cp.objects.push(o); // its last square was just taken over by itself
      o.cells.push([r, c]);
      // what covers several squares stays selected while it is being made; a one-square thing is done at once
      selObj = spans ? o : null;
      if (!spans) painting.obj = null;
    } else if (brush.mode === 'mark') {
      const label = brush.markLabel;
      if (!label) return;
      cp.objects ||= [];
      // a square has at most one kind
      for (const o of cp.objects) if (isMark(o) && (o.label !== label || !painting.markOn)) o.cells = o.cells.filter(([rr, cc]) => rr !== r || cc !== c);
      if (painting.markOn) {
        let o = cp.objects.find((x) => isMark(x) && x.label === label);
        if (!o) {
          const kind = markKinds().find((m) => m.label === label) || {};
          o = { type: 'mark', label, color: kind.color || '#ffffff', icon: kind.icon || 'star', cells: [], occupiable: true };
          cp.objects.push(o);
        }
        if (!o.cells.some(([rr, cc]) => rr === r && cc === c)) o.cells.push([r, c]);
      }
      cp.objects = cp.objects.filter((o) => o.cells.length);
    } else if (brush.mode === 'erase') {
      removeObjectAt(r, c);
      if (selObj && !cp.objects.includes(selObj)) selObj = null;
    } else if (brush.mode === 'label') {
      const reg = cp.regions.find((x) => x.id === cp.regionMap[r][c]);
      if (reg) reg.labelCell = [r, c];
    }
    redraw();
  }

  // ---------- side tabs ----------
  // terrain letters: one per kind+colour used on the board (e.g. "f" cream bricks, "t" purple bricks)
  const usedTerrains = () => [...new Set(cp.terrainMap.join('').replace(/\./g, ''))].filter((ch) => p.terrainKey[ch] || ch);
  function terrainLetter(kind) {
    cp.terrainKey ||= {};
    const ch = [...'gswbftcdpkoxyzhjmnqruvaeil0123456789'].find((x) => !p.terrainKey[x] && !cp.terrainMap.some((row) => row.includes(x))) || '#';
    cp.terrainKey[ch] = kind;
    p = normalizePuzzle(cp);
    return ch;
  }
  // a letter to paint a kind with, in a colour (none = the kind's default): one already like that, else a new one.
  // Picking a kind never changes squares already painted (only the colour picker changes every square of a letter).
  function letterFor(kind, color) {
    const want = color && color.toLowerCase() !== (terrainDefaultColor(kind) || '').toLowerCase() ? color.toLowerCase() : null;
    const same = Object.keys(p.terrainKey).find((x) => p.terrainKey[x] === kind && !cp.terrainLooks?.[x] && (cp.terrainColors?.[x]?.toLowerCase() || null) === want);
    if (same) return same;
    const x = terrainLetter(kind);
    if (want) cp.terrainColors = { ...(cp.terrainColors || {}), [x]: want };
    return x;
  }
  // colours that fit this puzzle: those of its terrains, each also a bit lighter and darker (the colour picker's
  // suggestions, instead of the browser's bright standard ones)
  const HEX = /^#[0-9a-f]{6}$/i;
  const mix = (c, to, k) => `#${c.slice(1).match(/../g).map((x) => Math.round(parseInt(x, 16) * (1 - k) + to * k).toString(16).padStart(2, '0')).join('')}`;
  function puzzlePalette() {
    const base = [...new Set(usedTerrains().map((x) => tColor(x).toLowerCase()).filter((c) => HEX.test(c)))];
    return { base, all: [...new Set([...base, ...base.flatMap((c) => [mix(c, 255, 0.35), mix(c, 0, 0.25)])])].slice(0, 30) };
  }
  const tName = (name) => terrainLabel(name, getLang());
  // Which areas use terrain char ch: shown on a chip when two chips would otherwise read the same.
  function terrainWhere(ch) {
    const ids = new Set();
    cp.terrainMap.forEach((row, r) => [...row].forEach((x, c) => { if (x === ch) ids.add(cp.regionMap[r]?.[c]); }));
    const names = [...ids].map((id) => cp.regions.find((g) => g.id === id)?.name).filter(Boolean);
    return names.length > 2 ? `${names.slice(0, 2).join(', ')} +${names.length - 2}` : names.join(', ');
  }
  const tColor = (ch) => cp.terrainColors?.[ch] || terrainDefaultColor(p.terrainKey[ch]) || '#cccccc';
  const tSwatch = (name, color, look) => `<span class="tsw" style="${esc(terrainStyle(name, color, look))}"></span>`;
  function setBrush(b) {
    brush = { ...brush, ...b };
    renderTab();
  }
  function renderBrushbar() {
    const modes = [['region', '▦', t('brushRegion')], ['terrain', '🎨', t('terrain')], ['object', '📦', t('object')], ['wall', '🪟', t('brushWall')], ['mark', '◰', t('brushMark')], ['erase', '⌫', t('brushErase')], ['label', '🏷', t('brushLabel')]];
    const terrains = usedTerrains();
    if (brush.mode === 'terrain' && p.terrainKey[brush.value] && !terrains.includes(brush.value)) terrains.push(brush.value); // picked, not painted yet
    let opts = '';
    if (brush.mode === 'region') {
      opts = `<div class="chips">${cp.regions.map((r) => `<button class="chip rchip ${brush.value === r.id ? 'on' : ''}" data-id="${esc(r.id)}" style="--c:${regionColor(r.id)};--ci:${regionInk(r.id)}"><i>${esc(r.id)}</i>${esc(r.name || '???')}</button>`).join('')}
        <button class="chip rchip hole ${brush.value === '.' ? 'on' : ''}" data-id="."><i>·</i>${t('noSquare')}</button>
        <button class="chip addreg2">${t('addRegion')}</button></div>`;
    } else if (brush.mode === 'terrain') {
      if (!p.terrainKey[brush.value]) brush.value = terrains[0];
      const ch = brush.value;
      const name = ch && p.terrainKey[ch];
      const known = name && terrainKind(name);
      const pal = puzzlePalette();
      opts = `<small class="tsub">${t('terrainInPuzzle')}</small>
        <div class="chips">${terrains.map((x) => `<button class="chip tchip ${ch === x ? 'on' : ''}" data-v="${esc(x)}">${tSwatch(p.terrainKey[x], cp.terrainColors?.[x], cp.terrainLooks?.[x])}${esc(tName(p.terrainKey[x]))}${terrains.filter((y) => tName(p.terrainKey[y]) === tName(p.terrainKey[x])).length > 1 && terrainWhere(x) ? `<small class="twhere">${esc(terrainWhere(x))}</small>` : ''}</button>`).join('')}</div>
        ${name ? `<div class="tedit">
          <label>${t('terrainKind')} <select class="tkind">${known ? '' : `<option value="${esc(name)}" selected>${esc(name)}</option>`}${TERRAIN_LIST.map((k) => `<option value="${k}" ${known === k && name === k ? 'selected' : known === k ? 'selected' : ''}>${esc(tName(k))}</option>`).join('')}</select></label>
          <label>${t('terrainColor')} <input type="color" class="tcolor" list="tpal" value="${esc(tColor(ch))}"></label>
          <input class="thex" value="${esc(tColor(ch).toLowerCase())}" size="8" maxlength="7" spellcheck="false" autocomplete="off" title="${t('terrainHex')}">
          <datalist id="tpal">${pal.all.map((c) => `<option value="${c}">`).join('')}</datalist>
          ${cp.terrainColors?.[ch] ? `<button class="btn small tcreset">${t('terrainColorDefault')}</button>` : ''}
          <div class="tpal"><small>${t('terrainPalette')}</small>${pal.base.map((c) => `<button class="tpc ${c === tColor(ch).toLowerCase() ? 'on' : ''}" data-c="${c}"><span class="tsw" style="background:${c}"></span>${c}</button>`).join('')}</div>
          <small class="muted">${t('terrainEditHint')}</small></div>` : ''}
        <details class="tcat"><summary>＋ ${t('terrainAll', TERRAIN_LIST.length)}</summary>
          <div class="tgrid">${TERRAIN_LIST.map((k) => `<button class="tcell" data-k="${k}">${tSwatch(k)}<span>${esc(tName(k))}</span></button>`).join('')}</div>
          <input class="newterr" placeholder="${t('terrainOwnName')}" size="14"></details>`;
    } else if (brush.mode === 'object') {
      if (selObj && !(cp.objects || []).includes(selObj)) selObj = null;
      const used = [...new Set((cp.objects || []).filter((o) => !isMark(o) && !inWall(o)).map((o) => o.type))];
      const types = [...new Set([...used, brush.objType])];
      const icon = (ty) => `<span class="oic">${objectIcon(ty, null, true)}</span>`;
      opts = `<div class="osel ${selObj ? 'on' : ''}">${selObj
        ? `<b><span class="oic">${objectIcon(selObj.type, selObj.icon, true, selObj)}</span>${esc(objName(selObj.type))}</b><small>${t('objSelected', selObj.cells.length)}</small>
           <button class="btn small odel">🗑 ${t('remove')}</button><button class="btn small ounsel">✕ ${t('objDeselect')}</button>`
        : `<small>${t('objNone')}</small>`}</div>
        <div class="chips">${types.map((ty) => `<button class="chip ochip ${brush.objType === ty ? 'on' : ''}" data-ty="${esc(ty)}">${icon(ty)}${esc(objName(ty))}</button>`).join('')}
          <select class="omore"><option value="">+ ${t('otherType')}</option>${OBJECT_TYPES.filter((ty) => !types.includes(ty)).map((ty) => [ty, objName(ty)]).sort((a, b) => a[1].localeCompare(b[1])).map(([ty, n]) => `<option value="${ty}">${esc(n)}</option>`).join('')}</select></div>
        <div class="seg">
          <button class="occ1 ${brush.objOcc ? 'on' : ''}">🧍 ${t('occYes')}</button><button class="occ0 ${brush.objOcc ? '' : 'on'}">⛔ ${t('occNo')}</button>
        </div>`;
    }
    if (brush.mode === 'wall') {
      opts = `<div class="chips">${['window', 'door'].map((ty) => `<button class="chip ochip wchip ${brush.wallType === ty ? 'on' : ''}" data-ty="${ty}"><span class="oic">${objectIcon(ty, null, true)}</span>${esc(objName(ty))}</button>`).join('')}</div>`;
    }
    if (brush.mode === 'mark') {
      const kinds = markKinds();
      if (brush.markLabel && !kinds.some((m) => m.label === brush.markLabel)) kinds.push({ label: brush.markLabel, color: '#ffffff', icon: 'star' }); // just typed in
      if (!brush.markLabel) brush.markLabel = kinds[0]?.label;
      opts = `<div class="chips">${kinds.map((m) => `<button class="chip mchip ${brush.markLabel === m.label ? 'on' : ''}" data-l="${esc(m.label)}"><span class="mswatch" style="--mc:${esc(m.color || '#fff')}">${objectIcon(m.icon || 'star', null, true)}</span>${esc(m.label)}</button>`).join('')}
        <input class="newmark" placeholder="+ ${t('newMark')}" size="10"></div>`;
    }
    const help = { region: 'helpRegion', terrain: 'helpTerrain', object: 'helpObject', wall: 'helpWall', mark: 'helpMark', erase: 'helpErase', label: 'helpLabel' }[brush.mode];
    brushbar.innerHTML = `<div class="modes">${modes.map(([m, ic, label]) => `<button class="mode ${brush.mode === m ? 'on' : ''}" data-m="${m}"><span>${ic}</span>${label}</button>`).join('')}</div>
      ${opts}<small class="muted">${t(help)}</small>`;
    brushbar.querySelectorAll('.mode').forEach((b) => b.addEventListener('click', () => {
      const m = b.dataset.m;
      const value = m === 'region' ? (cp.regions.some((r) => r.id === brush.value) ? brush.value : cp.regions[0]?.id)
        : m === 'terrain' ? (p.terrainKey[brush.value] ? brush.value : terrains[0]) : brush.value;
      setBrush({ mode: m, value });
      redraw();
    }));
    brushbar.querySelectorAll('.rchip').forEach((b) => b.addEventListener('click', () => setBrush({ mode: 'region', value: b.dataset.id })));
    brushbar.querySelector('.addreg2')?.addEventListener('click', addRegion);
    brushbar.querySelectorAll('.mchip').forEach((b) => b.addEventListener('click', () => setBrush({ mode: 'mark', markLabel: b.dataset.l })));
    brushbar.querySelector('.newmark')?.addEventListener('change', (e) => { const v = e.target.value.trim().toLowerCase(); if (v) setBrush({ mode: 'mark', markLabel: v }); });
    brushbar.querySelectorAll('.tchip').forEach((b) => b.addEventListener('click', () => setBrush({ mode: 'terrain', value: b.dataset.v })));
    // a new terrain from the catalogue (or an own name a clue uses): a new letter to paint with
    const newTerrain = (kind) => setBrush({ mode: 'terrain', value: letterFor(kind) });
    brushbar.querySelectorAll('.tcell').forEach((b) => b.addEventListener('click', () => newTerrain(b.dataset.k)));
    brushbar.querySelector('.newterr')?.addEventListener('change', (e) => { const v = e.target.value.trim().toLowerCase(); if (v) newTerrain(v); });
    // kind and colour of the selected letter: every square with it changes at once
    brushbar.querySelector('.tkind')?.addEventListener('change', (e) => setBrush({ mode: 'terrain', value: letterFor(e.target.value, tColor(brush.value)) }));
    const setColor = (c) => { cp.terrainColors = { ...(cp.terrainColors || {}), [brush.value]: c.toLowerCase() }; changed(); renderTab(); };
    brushbar.querySelector('.thex')?.addEventListener('change', (e) => { const v = e.target.value.trim().replace(/^#?/, '#'); if (HEX.test(v)) setColor(v); else e.target.value = tColor(brush.value).toLowerCase(); });
    brushbar.querySelectorAll('.tpc').forEach((b) => b.addEventListener('click', () => setColor(b.dataset.c)));
    const tc = brushbar.querySelector('.tcolor');
    tc?.addEventListener('input', () => { cp.terrainColors = { ...(cp.terrainColors || {}), [brush.value]: tc.value }; const h = brushbar.querySelector('.thex'); if (h) h.value = tc.value; redraw(); });
    tc?.addEventListener('change', () => { changed(); renderTab(); });
    brushbar.querySelector('.tcreset')?.addEventListener('click', () => { delete cp.terrainColors[brush.value]; if (!Object.keys(cp.terrainColors).length) delete cp.terrainColors; changed(); renderTab(); });
    // object type / occupiable: apply to the selected object, and are used for new objects
    const objEdit = (fn) => { fn(); if (selObj) { changed(); renderTab(); } else { renderBrushbar(); redraw(); } };
    const setType = (ty) => objEdit(() => { brush.objType = ty; if (selObj) selObj.type = ty; });
    brushbar.querySelectorAll('.wchip').forEach((b) => b.addEventListener('click', () => setBrush({ mode: 'wall', wallType: b.dataset.ty })));
    brushbar.querySelectorAll('.ochip:not(.wchip)').forEach((b) => b.addEventListener('click', () => setType(b.dataset.ty)));
    brushbar.querySelector('.omore')?.addEventListener('change', (e) => {
      const ty = e.target.value;
      // (a new window or door goes in a wall)
      if (!selObj && (ty === 'window' || ty === 'door')) setBrush({ mode: 'wall', wallType: ty });
      else if (ty) setType(ty);
    });
    brushbar.querySelector('.occ1')?.addEventListener('click', () => objEdit(() => { brush.objOcc = true; if (selObj) selObj.occupiable = true; }));
    brushbar.querySelector('.occ0')?.addEventListener('click', () => objEdit(() => { brush.objOcc = false; if (selObj) selObj.occupiable = false; }));
    brushbar.querySelector('.odel')?.addEventListener('click', () => { cp.objects = cp.objects.filter((o) => o !== selObj); selObj = null; changed(); renderTab(); });
    brushbar.querySelector('.ounsel')?.addEventListener('click', () => { selObj = null; renderBrushbar(); redraw(); });
  }
  function addRegion() {
    const id = [...ID_CHARS].find((ch) => !cp.regions.some((r) => r.id === ch));
    cp.regions.push({ id, name: null, kind: 'room' });
    brush = { ...brush, mode: 'region', value: id };
    changed(); renderTab();
  }

  function renderTab() {
    renderBrushbar();
    el.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
    if (tab === 'grid') renderGridTab();
    if (tab === 'suspects') renderSuspectsTab();
    if (tab === 'info') renderInfoTab();
    if (tab === 'json') renderJsonTab();
  }
  el.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => { tab = b.dataset.tab; renderTab(); }));

  function renderGridTab() {
    body.innerHTML = `
      <div class="row"><label>${t('size')}</label><input type="number" class="size" min="3" max="12" value="${cp.rows}"></div>
      <h4>${t('regions')}</h4>
      <div class="list regions">${cp.regions.map((r) => `
        <div class="rrow ${brush.mode === 'region' && brush.value === r.id ? 'on' : ''}" data-id="${esc(r.id)}">
          <span class="sw" style="background:${regionColor(r.id)};color:${regionInk(r.id)}">${esc(r.id)}</span>
          <input class="rname" placeholder="??? (onbekend)" value="${esc(r.name || '')}">
          <select class="rkind">${[...new Set(['room', 'island', 'coast', 'plain', 'water', 'boat', 'garden', 'outside', 'other', r.kind].filter(Boolean))].map((k) => `<option ${r.kind === k ? 'selected' : ''}>${esc(k)}</option>`).join('')}</select>
          <button class="iconbtn del" title="${t('remove')}">🗑</button>
        </div>`).join('')}</div>
      <button class="btn small addreg">${t('addRegion')}</button>
      <h4>${t('objects')}</h4>
      ${missingText(cp) ? `<p class="warnbox">${esc(missingText(cp))}</p>` : ''}
      ${missingItemsText(cp) ? `<p class="muted no-items">${esc(missingItemsText(cp))}</p>` : ''}
      <div class="list objs">${(cp.objects || []).map((o, i) => `<div class="orow ${o === selObj ? 'on' : ''}" data-i="${i}"><button class="oname">${esc(o.label || objName(o.type))}</button><small>${o.cells.map((x) => `(${x[0] + 1},${x[1] + 1})`).join(' ')}</small>
        ${inWall(o) ? '' : `<label class="chk"><input type="checkbox" class="occ" ${o.occupiable !== false ? 'checked' : ''}>${t('occupiable')}</label>`}</div>`).join('')}</div>`;
    body.querySelector('.size').addEventListener('change', (e) => resize(+e.target.value));
    body.querySelectorAll('.rrow').forEach((row) => {
      const id = row.dataset.id;
      const reg = cp.regions.find((r) => r.id === id);
      row.querySelector('.sw').addEventListener('click', () => setBrush({ mode: 'region', value: id }));
      row.addEventListener('click', (e) => { if (e.target === row) setBrush({ mode: 'region', value: id }); });
      row.querySelector('.rname').addEventListener('change', (e) => { reg.name = e.target.value.trim() || null; changed(); renderBrushbar(); });
      row.querySelector('.rkind').addEventListener('change', (e) => { reg.kind = e.target.value; changed(); });
      row.querySelector('.del').addEventListener('click', () => {
        if (cp.regionMap.some((line) => line.includes(id))) { toast('Gebied is nog in gebruik op het raster'); return; }
        cp.regions = cp.regions.filter((r) => r.id !== id);
        changed(); renderTab();
      });
    });
    body.querySelector('.addreg').addEventListener('click', addRegion);
    body.querySelectorAll('.orow .oname').forEach((b) => b.addEventListener('click', () => {
      const o = cp.objects[+b.closest('.orow').dataset.i];
      selObj = inWall(o) ? null : o;
      if (!selObj) { setBrush({ mode: 'wall', wallType: isWindow(o.type, o.icon) ? 'window' : 'door' }); redraw(); return; }
      brush = { ...brush, mode: 'object', objType: selObj.type, objOcc: selObj.occupiable !== false };
      renderTab(); redraw();
      boardEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }));
    body.querySelectorAll('.orow .occ').forEach((cb) => cb.addEventListener('change', (e) => {
      cp.objects[+cb.closest('.orow').dataset.i].occupiable = e.target.checked;
      changed();
    }));
  }

  function resize(nSize) {
    if (!(nSize >= 3 && nSize <= 12)) return;
    const fit = (arr, fill) => {
      const out = [];
      for (let r = 0; r < nSize; r++) {
        const line = (arr[r] || '').slice(0, nSize);
        out.push(line + fill.repeat(nSize - line.length));
      }
      return out;
    };
    cp.regionMap = fit(cp.regionMap || [], cp.regions[0]?.id || 'A');
    cp.terrainMap = fit(cp.terrainMap || [], 'f');
    cp.rows = cp.cols = nSize;
    dropSquares((r, c) => r >= nSize || c >= nSize);
    changed(); renderTab();
  }

  function renderSuspectsTab() {
    body.innerHTML = `<div class="list suspects">${cp.suspects.map((s, i) => `
      <div class="srow" data-i="${i}">
        <div class="row"><button class="spic" title="${t('cropTitle', esc(s.name))}">${avatarHtml(s, i)}<i>✂</i></button>${s.portrait ? `<button class="iconbtn srot" title="${t('rotatePortrait')}">⟳</button>` : ''}<input class="sname" value="${esc(s.name)}" placeholder="${t('name')}">
          <select class="sgender">${['m', 'f', 'x'].map((g) => `<option ${s.gender === g ? 'selected' : ''}>${g}</option>`).join('')}</select>
          <label class="chk"><input type="radio" name="victim" class="svictim" ${s.victim ? 'checked' : ''}> ${t('victim')}</label>
          <button class="iconbtn del">🗑</button></div>
        <label>${t('clue')}</label><textarea class="sclue" rows="2">${esc(s.clue || '')}</textarea>
        <label>${t('constraints')}</label><textarea class="scons mono" rows="3">${esc(JSON.stringify(s.constraints || []))}</textarea>
      </div>`).join('')}</div>
      <button class="btn small addsus">${t('addSuspect')}</button>
      <details class="help"><summary>Regels / rules</summary><pre>${esc(RULES_HELP)}</pre></details>`;
    body.querySelectorAll('.srow').forEach((row) => {
      const s = cp.suspects[+row.dataset.i];
      row.querySelector('.spic').addEventListener('click', async () => {
        const urls = cp.id ? await loadScanImages(cp.id) : [];
        if (!urls.length) { toast(t('cropNoPhotos'), 5000); return; }
        const pic = await cropPortrait(urls, s.name);
        if (pic === null) return;
        if (pic) s.portrait = pic; else delete s.portrait;
        touch();
        renderTab();
      });
      row.querySelector('.srot')?.addEventListener('click', async () => {
        s.portrait = await rotatePortrait(s.portrait, 90);
        touch();
        renderTab();
      });
      row.querySelector('.sname').addEventListener('change', (e) => { s.name = e.target.value.trim(); changed(); });
      row.querySelector('.sgender').addEventListener('change', (e) => { s.gender = e.target.value; });
      row.querySelector('.svictim').addEventListener('change', () => { cp.suspects.forEach((x) => { x.victim = x === s; }); changed(); });
      row.querySelector('.sclue').addEventListener('change', (e) => { s.clue = e.target.value; touch(); });
      row.querySelector('.scons').addEventListener('change', (e) => {
        try {
          const v = JSON.parse(e.target.value || '[]');
          if (!Array.isArray(v)) throw new Error('array');
          s.constraints = v;
          e.target.classList.remove('bad');
          changed();
        } catch {
          e.target.classList.add('bad');
        }
      });
      row.querySelector('.del').addEventListener('click', () => { cp.suspects.splice(+row.dataset.i, 1); changed(); renderTab(); });
    });
    body.querySelector('.addsus').addEventListener('click', () => { cp.suspects.push({ name: '?', gender: 'x', clue: '', constraints: [] }); changed(); renderTab(); });
  }

  function renderInfoTab() {
    body.innerHTML = `<label>${t('title')}</label><input class="ititle" value="${esc(cp.title || '')}" placeholder="${t('title')}">
      <label>Intro</label><textarea class="intro" rows="2">${esc(cp.intro || '')}</textarea>
      <label>Notitie / note</label><textarea class="note" rows="3">${esc(cp.note || '')}</textarea>
      <label>${t('unknownNames')}</label><textarea class="unk" rows="4">${esc((cp.unknownNames || []).join('\n'))}</textarea>
      <label>📖 ${t('puzzleChapters')}</label>
      ${cp.unknownTheme ? `<p class="warnbox">${esc(t('themeUnknown', cp.unknownTheme))} <button class="btn small clrtheme">✓</button></p>` : ''}
      <div class="chpick">${chapters.map((c) => `<label class="chk"><input type="checkbox" value="${esc(c.id)}" ${(cp.chapters || []).includes(c.id) ? 'checked' : ''}> ${c.number != null ? `${c.number}. ` : ''}${esc(c.title)}${c.ruleName ? ` <small class="muted">(${esc(c.ruleName)})</small>` : ''}</label>`).join('')}</div>`;
    body.querySelectorAll('.chpick input').forEach((box) => box.addEventListener('change', () => {
      cp.chapters = [...body.querySelectorAll('.chpick input:checked')].map((x) => x.value);
      applyChapters(cp, chapters);
      changed();
      showChap();
    }));
    body.querySelector('.clrtheme')?.addEventListener('click', () => { delete cp.unknownTheme; touch(); renderInfoTab(); });
    body.querySelector('.ititle').addEventListener('input', (e) => { cp.title = e.target.value; touch(); showName(); });
    body.querySelector('.intro').addEventListener('change', (e) => { cp.intro = e.target.value; touch(); });
    body.querySelector('.note').addEventListener('change', (e) => { cp.note = e.target.value; touch(); });
    body.querySelector('.unk').addEventListener('change', (e) => { cp.unknownNames = e.target.value.split('\n').map((x) => x.trim()).filter(Boolean); changed(); });
  }

  function renderJsonTab() {
    body.innerHTML = `<textarea class="json mono" rows="28" spellcheck="false">${esc(JSON.stringify(stripPortraits(cp), null, 2))}</textarea><div class="row"><button class="btn small apply">${t('applyJson')}</button><button class="btn small export">⤓ ${t('downloadJson')}</button></div>
      <p class="muted">Portretafbeeldingen zijn hier weggelaten en blijven behouden.</p>`;
    body.querySelector('.apply').addEventListener('click', () => {
      try {
        const v = JSON.parse(body.querySelector('.json').value);
        v.suspects?.forEach((s, i) => { if (!s.portrait && cp.suspects[i]?.portrait) s.portrait = cp.suspects[i].portrait; });
        cp = { ...v, id: cp.id };
        showName();
        changed(); renderTab(); toast('✔');
      } catch (err) {
        toast(`JSON: ${err.message}`);
      }
    });
    body.querySelector('.export').addEventListener('click', () => downloadText(`${cp.id || 'murdoku'}.json`, JSON.stringify(cp, null, 2)));
  }
  const stripPortraits = (x) => ({ ...x, suspects: (x.suspects || []).map((s) => { const { portrait, ...rest } = s; return { ...rest, ...(portrait && !portrait.startsWith('data:') ? { portrait } : {}) }; }) });

  // ---------- actions ----------
  let checkSeq = 0;
  async function check(loud) {
    clearTimeout(checkTimer);
    const seq = ++checkSeq;
    p = normalizePuzzle(cp);
    if (p._errors.length) { setStatus(p._errors.join(' · '), 'warn', `⚠ ${t('vErrors')}`); if (loud) reveal(); return null; }
    // keep the previous verdict visible (dimmed) instead of flashing "checking" on every edit
    if (loud || !status.textContent) setStatus(t('checking'), 'info');
    else { status.classList.add('stale'); verdictEl.textContent = `⟳ ${t('checking')}`; }
    const snapshot = p;
    let verdict = '';
    const a = await checkAsync(snapshot, (lines) => {
      if (seq !== checkSeq || destroyed || !lines?.length) return;
      status.textContent = `${verdict} · ${lines.join(' · ')}`;
    });
    if (!a) return null; // cancelled by a newer check
    if (seq !== checkSeq || destroyed) return null; // a newer change is being checked
    if (a.timedOut) { setStatus(t('checkTooLong'), 'warn', `⚠ ${t('vTooLong')}`); if (loud) reveal(); return null; }
    lastAnalysis = a;
    const n = a.truncated ? `${a.positionCount}+` : a.positionCount;
    if (a.count === 0) setStatus((verdict = t('noSolution')) + ` · ${t('findingWhy')}`, 'bad', `✖ ${t('vNone')}`);
    else if (!a.uniquePositions) setStatus((verdict = t('multiSolution', n)) + ` · ${t('findingWhy')}`, 'warn', `⚠ ${t('vMany', n)}`);
    else if ((cp.unknownNames || []).length && !a.mappingUnique) setStatus(`${t('uniqueOk')} ${t('namesOpen')}`, 'warn', `⚠ ${t('vNames')}`);
    else setStatus(t('uniqueOk'), 'ok', `✔ ${t('vOne')}`);
    if (showSolution) drawBoard();
    if (loud) reveal();
    return a;
  }
  // make an explicit check visibly do something, also when the status is scrolled away
  function reveal() {
    status.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    status.classList.remove('flash');
    void status.offsetWidth;
    status.classList.add('flash');
  }
  let destroyed = false;
  el.querySelector('.check').addEventListener('click', () => check(true));
  el.querySelector('.aicheck')?.addEventListener('click', () => onAiCheck(JSON.parse(JSON.stringify(cp))));
  el.querySelector('.showsol').addEventListener('change', (e) => { showSolution = e.target.checked; if (showSolution && !lastAnalysis) check(false); else drawBoard(); });
  el.querySelector('.save').addEventListener('click', () => { onSave(cp); dirty = false; toast('✔ ' + t('save')); });
  el.querySelector('.play').addEventListener('click', () => { onSave(cp); dirty = false; onPlay(cp); });
  el.querySelector('.back').addEventListener('click', () => { if (dirty && confirm(`${t('save')}?`)) onSave(cp); onBack(); });

  // computer: the board fits without scrolling. With room enough the brush bar moves next to the board, so the
  // board gets the full height; otherwise it stays above it and the board takes what is left.
  const mainEl = el.querySelector('.e-main');
  const wrapEl = mainEl.querySelector('.board-wrap');
  const stacked = matchMedia('(max-width: 820px), (orientation: portrait) and (max-width: 1100px)');
  const SIDE = 300; // width of the brush column
  let stackedBrushH = 190;
  function fitBoard() {
    if (stacked.matches) { mainEl.classList.remove('side'); wrapEl.style.width = ''; wrapEl.style.maxWidth = ''; return; }
    const cs = getComputedStyle(mainEl);
    const W = mainEl.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const H = mainEl.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    const gap = 10;
    const ar = p.cols / p.rows;
    const statusH = el.querySelector('.e-statusbar').offsetHeight;
    // the brush bar's height above the board (measured when it was there last; it depends on the width)
    if (!mainEl.classList.contains('side')) stackedBrushH = brushbar.offsetHeight;
    const solH = mainEl.querySelector(':scope > .chk').offsetHeight;
    const wStack = Math.min(W - 12, (H - statusH - stackedBrushH - solH - 3 * gap - 18) * ar);
    const wSide = Math.min(W - SIDE - 16 - 12, (H - statusH - gap - 18) * ar);
    // whichever layout gives the bigger board; a small difference doesn't flip it (no jumping while editing)
    const was = mainEl.classList.contains('side');
    const side = was ? wSide * 1.08 > wStack : wSide > wStack * 1.08;
    mainEl.classList.toggle('side', side);
    const w = side ? wSide : wStack;
    wrapEl.style.width = `${Math.floor(Math.max(220, Math.min(w, 860)))}px`;
    wrapEl.style.maxWidth = 'none';
  }
  const fitObs = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => fitBoard()) : null;
  fitObs?.observe(mainEl);
  fitObs?.observe(brushbar);
  fitObs?.observe(el.querySelector('.e-statusbar'));
  stacked.addEventListener?.('change', fitBoard);

  renderTab();
  drawBoard();
  if (initialMessage) setStatus(initialMessage.text, initialMessage.kind);
  else check(false);
  fitBoard();
  // the phone's back button: offer to save unsaved changes first (like the ← button), then let the app go back
  return { beforeBack() { if (dirty && confirm(`${t('save')}?`)) { onSave(cp); dirty = false; } }, destroy() { destroyed = true; clearTimeout(checkTimer); cancelCheck(); fitObs?.disconnect(); stacked.removeEventListener?.('change', fitBoard); } };
}

const RULES_HELP = `{"type":"on","what":"chair"}          staat op/in (ondergrond, object)
{"type":"only","what":"sand"}        enige op ...
{"type":"beside","what":"tree"}      naast object (zelfde gebied)
{"type":"beside","what":"bed","dir":"west"}  direct links naast een bed (dir mag een lijst zijn)
{"type":"beside","what":"window"}    voor een raam
{"type":"sharedBeside","what":"tv","person":"Anna"}  naast dezelfde tv als Anna
{"type":"besideArea","region":"Keuken"}  naast een muur met de keuken erachter ("empty":true = een leeg gebied)
{"type":"beside","person":"Anna"}    naast persoon
{"type":"in","region":"Keuken"}      in gebied (id of naam)
{"type":"notIn","region":"B"}
{"type":"inKind","kind":"island"}    op een eiland / in een kamer… ("sea" = water + schepen, "land" = de rest)
{"type":"corner","of":"area"} hoek van het gebied  {"type":"corner"} hoek van het raster
{"type":"edge"} {"type":"diagonal","person":"Bob"}
{"type":"row","n":3} {"type":"col","n":1}   (1 = eerste)
{"type":"dir","dir":"north","person":"Bob"}  ten noorden van
{"type":"sameRow","person":"Bob"} {"type":"sameCol","person":"Bob"} {"type":"sameRow","what":"cactus"}  ("area":"same" / "other": in hetzelfde / een ander gebied)
{"type":"with","person":"Bob"}       zelfde gebied
{"type":"alone"}                     alleen in gebied
{"type":"only","test":{…}}           de enige die … (bv. test = naast een ton)
{"type":"same","person":"Bob","test":{…}}    allebei wel of allebei niet …
{"type":"differ","person":"Bob","test":{…}}  precies één van beiden …
{"type":"emptyRow","n":2} {"type":"emptyCol","n":6}  rij/kolom leeg
{"type":"emptyAreas","n":4}  precies 4 gebieden leeg (bij de regels; "regions":["A","B"] = alleen deze gebieden tellen)
{"type":"diffAreas","regions":["A","B"]}  in elk van deze gebieden een ander aantal personen
{"type":"offset","person":"@bandit","dr":6}  precies 6 rijen onder (dc = kolommen)
{"type":"company","n":3,"gender":"m"}  alleen met precies 3 mannen
{"type":"isRole","role":"bandit"}    is de bandiet (person "@bandit" = wie het is)
{"type":"any","of":[…]} {"type":"all","of":[…]} {"type":"not","of":{…}}`;
