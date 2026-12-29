import { terrainStyle, terrainKind, objectIcon, objectShapeSvg, shipSvg, isDoorway, isWindow, doorwaySvg, wallWindowSvg, hasIcon, fitIconSvg } from './art.js';
import { labelCell } from './model.js';
import { BOAT_KINDS } from './solver.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

// The objects a person can stand on (a chair, a horse, a bed…): a person placed there covers (part of) it, so the
// piece shows it as a small badge, on every square of the object. "r,c" -> the object's icon. Not marks, doors in a
// wall, or objects on the line between squares (those stay visible next to the piece).
export function seatIcons(p) {
  const out = new Map();
  for (const o of p.objects || []) {
    if (!o.cells?.length || o.occupiable === false || o.type === 'mark' || o.between || o.corner) continue;
    if (isDoorway(o.type, o.icon)) continue;
    const icon = objectIcon(o.type, o.icon, true, o);
    for (const [r, c] of o.cells) out.set(`${r},${c}`, icon);
  }
  return out;
}
const seatHtml = (icon) => (icon ? `<span class="seat">${icon}</span>` : '');
// The special squares (task squares, Anubis and Ra squares…): a person on one covers it, so the piece keeps it in
// sight: a frame in the square's colour, and its symbol as the badge (unless an object there has the badge).
// "r,c" -> { color, icon }.
export function markSquares(p) {
  const out = new Map();
  for (const o of p.objects || []) {
    if (o.type !== 'mark' || !o.cells?.length) continue;
    const icon = o.icon && hasIcon(o.icon) ? objectIcon(o.icon, o.icon, true) : null;
    for (const [r, c] of o.cells) out.set(`${r},${c}`, { color: o.color || '#e08a2c', icon, label: o.label || '' });
  }
  return out;
}
// does the piece on this square carry a badge (top right)? (area labels make way for it)
export const hasBadge = (seat, mark) => !!(seat || mark?.icon);
// a placed person: portrait, first letter, what they stand on, and the special square under them
export function pieceHtml(avatar, letter, seat, mark) {
  const frame = mark ? `<span class="pmark" style="--mark:${esc(mark.color)}" title="${esc(mark.label)}"></span>` : '';
  const badge = seat ? seatHtml(seat) : mark?.icon ? `<span class="seat mseat" style="--mark:${esc(mark.color)}">${mark.icon}</span>` : '';
  return `${avatar}${frame}<span class="pletter">${esc(letter)}</span>${badge}`;
}

// Builds the static part of a board (terrain, walls, objects, labels) into `el`.
// Returns { cellEls[r][c], layerEl } so callers can add dynamic overlays.
export function buildBoard(el, p, { regionLabel, onLabelClick, small = false, coords = false } = {}) {
  el.innerHTML = '';
  el.classList.add('board');
  el.classList.toggle('small', small);
  el.style.setProperty('--rows', p.rows);
  el.style.setProperty('--cols', p.cols);
  const ships = shipRegions(p);
  const inShip = (r, c) => ships.some((s) => s.id === p.cells[r][c].r);
  const grid = document.createElement('div');
  grid.className = 'grid';
  const cellEls = [];
  for (let r = 0; r < p.rows; r++) {
    const row = [];
    for (let c = 0; c < p.cols; c++) {
      const cell = p.cells[r][c];
      const d = document.createElement('div');
      d.className = 'cell';
      d.dataset.r = r;
      d.dataset.c = c;
      d.dataset.region = cell.r;
      if (cell.hole) {
        // no square here (the grid isn't a rectangle): the walls of the squares around it draw the outline
        d.classList.add('hole');
        el.classList.add('holes');
        d.innerHTML = '<div class="wall"></div><div class="notes"></div><div class="xmark"></div><div class="piece"></div><div class="ring"></div>';
        grid.appendChild(d);
        row.push(d);
        continue;
      }
      d.setAttribute('style', terrainStyle(cell.t, cell.tc, cell.tl, (dr, dc) => {
        const q = p.cells[r + dr]?.[c + dc];
        return !!q && !q.hole && q.tk === cell.tk;
      }));
      const reg = (dr, dc) => {
        const rr = r + dr;
        const cc = c + dc;
        if (rr < 0 || cc < 0 || rr >= p.rows || cc >= p.cols) return null;
        return p.cells[rr][cc].r;
      };
      const walls = [reg(-1, 0) !== cell.r, reg(0, 1) !== cell.r, reg(1, 0) !== cell.r, reg(0, -1) !== cell.r];
      // a ship's hull outline replaces the straight walls around it
      const me = inShip(r, c);
      [[-1, 0], [0, 1], [1, 0], [0, -1]].forEach(([dr, dc], i) => {
        const rr = r + dr;
        const cc = c + dc;
        const other = rr >= 0 && cc >= 0 && rr < p.rows && cc < p.cols && inShip(rr, cc);
        if (me || other) walls[i] = walls[i] && !(me || other);
      });
      if (me) d.classList.add('shipcell');
      ['wt', 'wr', 'wb', 'wl'].forEach((k, i) => walls[i] && d.classList.add(k));
      if (!cell.occ) d.classList.add('noocc');
      const regObj = p.regions.find((x) => x.id === cell.r);
      if (!me && regObj && isBoatKind(regObj)) d.classList.add('boatcell');
      if (regObj && isNoble(regObj)) d.classList.add('noblecell');
      d.innerHTML = '<div class="wall"></div><div class="notes"></div><div class="xmark"></div><div class="piece"></div><div class="ring"></div>';
      grid.appendChild(d);
      row.push(d);
    }
    cellEls.push(row);
  }
  // ships are drawn underneath the (transparent) ship cells
  if (ships.length) {
    const under = document.createElement('div');
    under.className = 'ships';
    for (const s of ships) {
      const d = document.createElement('div');
      d.className = 'ship';
      d.style.left = `${(s.c0 / p.cols) * 100}%`;
      d.style.top = `${(s.r0 / p.rows) * 100}%`;
      d.style.width = `${(s.w / p.cols) * 100}%`;
      d.style.height = `${(s.h / p.rows) * 100}%`;
      d.setAttribute('style', d.getAttribute('style') + ';' + terrainStyle(s.around, s.aroundColor, s.aroundLook));
      d.innerHTML = shipSvg(s.w, s.h, s.id, s.deckColor);
      under.appendChild(d);
    }
    el.appendChild(under);
  }
  el.appendChild(grid);
  // row and column numbers along the top and left edge (the hints speak of "row 8, column 3")
  el.classList.toggle('coords', coords);
  if (coords) {
    const line = (cls, n) => {
      const d = document.createElement('div');
      d.className = cls;
      d.setAttribute('aria-hidden', 'true');
      d.innerHTML = Array.from({ length: n }, (_, k) => `<span>${k + 1}</span>`).join('');
      el.appendChild(d);
    };
    line('coord-cols', p.cols);
    line('coord-rows', p.rows);
  }

  const layer = document.createElement('div');
  layer.className = 'layer';
  // doors sit in the walls, so above them (walls are drawn by the squares)
  const doors = document.createElement('div');
  doors.className = 'layer doors';
  // markings on squares (task squares…) lie on the floor, under the objects and pieces
  const marks = document.createElement('div');
  marks.className = 'layer marks';
  // the marks' symbols go in their own layer above the walls, so a thick wall never hides them
  const micons = document.createElement('div');
  micons.className = 'layer micons';
  // objects (drawn over their bounding box)
  for (const o of p.objects || []) {
    if (!o.cells || !o.cells.length) continue;
    const rs = o.cells.map((x) => x[0]);
    const cs = o.cells.map((x) => x[1]);
    const r0 = Math.min(...rs);
    const r1 = Math.max(...rs);
    const c0 = Math.min(...cs);
    const c1 = Math.max(...cs);
    if (o.type === 'mark') {
      // a marked square: a coloured frame inside each square, its symbol small in the corner
      for (const [r, c] of o.cells) {
        const m = document.createElement('div');
        m.className = 'mark';
        m.style.left = `${(c / p.cols) * 100}%`;
        m.style.top = `${(r / p.rows) * 100}%`;
        m.style.width = `${100 / p.cols}%`;
        m.style.height = `${100 / p.rows}%`;
        m.style.setProperty('--mark', o.color || '#e08a2c');
        m.innerHTML = '<span class="frame"></span>';
        m.title = o.label || 'mark';
        marks.appendChild(m);
        if (o.icon && hasIcon(o.icon)) {
          const ic = m.cloneNode(false);
          ic.removeAttribute('title');
          ic.innerHTML = `<span class="micon">${objectIcon(o.icon, o.icon)}</span>`;
          micons.appendChild(ic);
        }
      }
      continue;
    }
    if (o.between || o.corner) {
      // on the line between its squares: a door in the wall between two squares, a cat on the crossing of four
      const d = document.createElement('div');
      const win = isWindow(o.type, o.icon);
      const one = o.cells.length === 1; // in the wall on one side of its square (the outer edge)
      if ((win || isDoorway(o.type, o.icon)) && o.cells.length <= 2) {
        const side = one ? ('tblr'.includes(o.side || '-') ? o.side : doorSide(p, r0, c0) || 't') : null;
        const vertical = one ? side === 'l' || side === 'r' : r0 === r1; // side by side: the wall between them runs up and down
        const t = 0.34;
        const x = vertical ? (side === 'r' ? c0 + 1 : c1) - t / 2 : c0 + 0.1;
        const y = vertical ? r0 + 0.1 : (side === 'b' ? r0 + 1 : r1) - t / 2;
        d.className = 'obj doorway';
        d.style.left = `${(x / p.cols) * 100}%`;
        d.style.top = `${(y / p.rows) * 100}%`;
        d.style.width = `${((vertical ? t : 0.8) / p.cols) * 100}%`;
        d.style.height = `${((vertical ? 0.8 : t) / p.rows) * 100}%`;
        d.innerHTML = win ? wallWindowSvg(vertical) : doorwaySvg(vertical);
        d.title = o.label || o.type;
        doors.appendChild(d);
        continue;
      }
      d.className = 'obj corner';
      const s = 0.62;
      d.style.left = `${((c0 + c1 + 1) / 2 - s / 2) / p.cols * 100}%`;
      d.style.top = `${((r0 + r1 + 1) / 2 - s / 2) / p.rows * 100}%`;
      d.style.width = `${(s / p.cols) * 100}%`;
      d.style.height = `${(s / p.rows) * 100}%`;
      d.innerHTML = objectIcon(o.type, o.icon, true, o);
      d.title = o.label || o.type;
      doors.appendChild(d);
      continue;
    }
    const d = document.createElement('div');
    d.className = 'obj' + (o.occupiable === false ? ' solid' : ' occ');
    const side = isDoorway(o.type, o.icon) && o.cells.length === 1 ? doorSide(p, r0, c0) : null;
    if (side) {
      // in the wall: straddle the edge between this square and the next area
      const vertical = side === 'l' || side === 'r';
      const t = 0.34;
      const x = side === 'r' ? c0 + 1 - t / 2 : side === 'l' ? c0 - t / 2 : c0 + 0.1;
      const y = side === 'b' ? r0 + 1 - t / 2 : side === 't' ? r0 - t / 2 : r0 + 0.1;
      d.classList.add('doorway');
      d.style.left = `${(x / p.cols) * 100}%`;
      d.style.top = `${(y / p.rows) * 100}%`;
      d.style.width = `${((vertical ? t : 0.8) / p.cols) * 100}%`;
      d.style.height = `${((vertical ? 0.8 : t) / p.rows) * 100}%`;
      d.innerHTML = doorwaySvg(vertical);
      d.title = o.label || o.type;
      doors.appendChild(d);
      continue;
    }
    d.style.left = `${(c0 / p.cols) * 100}%`;
    d.style.top = `${(r0 / p.rows) * 100}%`;
    d.style.width = `${((c1 - c0 + 1) / p.cols) * 100}%`;
    d.style.height = `${((r1 - r0 + 1) / p.rows) * 100}%`;
    const shape = objectShapeSvg(o.type, o.icon, o.cells, o);
    const icon = objectIcon(o.type, o.icon, o.occupiable, o);
    d.innerHTML = shape || (o.cells.length > 1 ? fitIconSvg(icon, c1 - c0 + 1, r1 - r0 + 1) : icon);
    if (shape) d.classList.add('shaped');
    else if (o.cells.length > 1) {
      // a drawing over several squares keeps the margin of one square, not a margin of the whole object
      d.classList.add('fit');
      d.style.setProperty('--mx', `${12 / (c1 - c0 + 1)}%`);
      d.style.setProperty('--my', `${12 / (r1 - r0 + 1)}%`);
    }
    // words on the board only when the puzzle explicitly asks for it
    if (o.label && o.showLabel) d.innerHTML += `<span class="objlabel">${esc(o.label)}</span>`;
    d.title = o.label || o.type;
    layer.appendChild(d);
  }
  el.appendChild(marks);
  el.appendChild(micons);
  el.appendChild(layer);
  el.appendChild(doors);
  // area labels (own layer above pieces and X marks)
  const labels = document.createElement('div');
  labels.className = 'layer labels';
  for (const reg of p.regions) {
    if (reg.unlabeled) continue; // area without a printed label
    const lc = labelCell(p, reg);
    if (!lc) continue;
    const name = regionLabel ? regionLabel(reg) : reg.name || '???';
    if (name === '') continue;
    const b = document.createElement(onLabelClick && !reg.name ? 'button' : 'div');
    b.className = 'rlabel' + (!reg.name ? ' unknown' : '') + (reg.kind === 'boat' ? ' boat' : '');
    b.dataset.region = reg.id;
    b.style.left = `${((lc[1] + 0.5) / p.cols) * 100}%`;
    if (lc[1] === 0) b.classList.add('at-l');
    if (lc[1] === p.cols - 1) b.classList.add('at-r');
    b.style.top = `${((lc[0] + 1) / p.rows) * 100}%`;
    b.textContent = name;
    // an area for nobles (chapter "De middeleeuwen") has a crown and a purple border, as in the book
    if (isNoble(reg)) { b.classList.add('noble'); b.textContent = `♛\u2009${name}`; }
    b.dataset.full = b.textContent;
    if (onLabelClick && !reg.name) b.addEventListener('click', (e) => { e.stopPropagation(); onLabelClick(reg, b); });
    // a shortened name ("Kamer van de…"): hover or tap shows the whole name for a moment, without marking the square
    b.addEventListener('pointerdown', (e) => { if (b.classList.contains('short')) e.stopPropagation(); });
    b.addEventListener('click', (e) => {
      if (!b.classList.contains('short')) return;
      e.stopPropagation();
      b.classList.toggle('open');
      clearTimeout(b._shut);
      if (b.classList.contains('open')) b._shut = setTimeout(() => b.classList.remove('open'), 3000);
    });
    labels.appendChild(b);
  }
  el.appendChild(labels);
  watchLabelCover(el, labels, cellEls, p);
  return { cellEls, layer };
}

export function clueHtml(text) {
  return esc(text).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
}

export const isNoble = (reg) => (reg.tags || []).some((x) => /^(noble|nobles|edel|edelen|adel)$/i.test(x));
export function isBoatKind(reg) {
  return [reg.kind, ...(reg.tags || [])].some((k) => BOAT_KINDS.includes(String(k || '').toLowerCase()));
}

// Boat regions that exactly fill a rectangle get a drawn hull. Returns [{id, r0, c0, w, h, around}].
export function shipRegions(p) {
  const out = [];
  for (const reg of p.regions) {
    if (!isBoatKind(reg)) continue;
    const cells = [];
    for (let r = 0; r < p.rows; r++) for (let c = 0; c < p.cols; c++) if (p.cells[r][c].r === reg.id) cells.push([r, c]);
    if (!cells.length) continue;
    const r0 = Math.min(...cells.map((x) => x[0]));
    const r1 = Math.max(...cells.map((x) => x[0]));
    const c0 = Math.min(...cells.map((x) => x[1]));
    const c1 = Math.max(...cells.map((x) => x[1]));
    const w = c1 - c0 + 1;
    const h = r1 - r0 + 1;
    if (cells.length !== w * h) continue;
    // what shows outside the curved hull: the water it lies in, so the most common water right around it, else (a ship
    // moored between land) the nearest water. Only a ship in a puzzle without any water lies on the land around it.
    const near = []; // [distance in squares, terrain]
    for (let r = 0; r < p.rows; r++)
      for (let c = 0; c < p.cols; c++) {
        const cell = p.cells[r][c];
        if (cell.hole || cell.r === reg.id) continue;
        near.push([Math.max(r0 - r, r - r1, c0 - c, c - c1), JSON.stringify([cell.t, cell.tc || null, cell.tl || null]), terrainKind(cell.t) === 'water']);
      }
    const water = near.filter((x) => x[2]);
    const from = water.length ? water : near;
    const dist = from.reduce((m, x) => Math.min(m, x[0]), Infinity);
    const count = {};
    for (const [d, k] of from) if (d === dist) count[k] = (count[k] || 0) + 1;
    const top = Object.entries(count).sort((a, b) => b[1] - a[1])[0]?.[0];
    const [around, aroundColor, aroundLook] = top ? JSON.parse(top) : ['water', null, null];
    // the deck takes the colour the puzzle gives the boat's own squares
    const deckColor = p.cells[r0][c0].tc || null;
    out.push({ id: reg.id, r0, c0, w, h, around, aroundColor, aroundLook, deckColor });
  }
  return out;
}


// Labels sit on a line, as in the books: on the bottom edge of their square. Overlapping a line partly is fine, but
// a label must not hide an area's shape: when it would sit squarely between two black lines (a narrow passage, both
// its side walls covered) or float on the open floor of its area with no line under it, it moves to the nearest edge
// of its own area with a line under it, centred or in a corner, where that does not happen (and no other label is
// in the way). Works on the measured sizes, so it holds for every puzzle and screen size.
//
// Nor may it hide where lines meet (a corner or a T where an area's edge turns): that is where you read how an area
// runs. When every place of the full name does one of those, the name is shortened with "…" (the full name shows on
// hover or a tap), as little as needed.
function placeLabels(el, labels, p) {
  const box = el.getBoundingClientRect();
  if (!box.width || !p) return;
  const cw = box.width / p.cols, ch = box.height / p.rows;
  el.style.setProperty('--cellpx', `${cw}px`);
  const id = (r, c) => p.cells[r]?.[c]?.r;
  const vWalls = [];
  for (let r = 0; r < p.rows; r++) for (let c = 0; c + 1 < p.cols; c++) if (id(r, c) !== id(r, c + 1)) vWalls.push([c + 1, r]);
  // points where lines meet: [x, y, weight] (inside the board 1; where a line meets the outer frame less)
  const joints = [];
  const vSeg = (x, y) => x > 0 && x < p.cols && y >= 0 && y < p.rows && id(y, x - 1) !== id(y, x); // line x, rows y..y+1
  const hSeg = (x, y) => y > 0 && y < p.rows && x >= 0 && x < p.cols && id(y - 1, x) !== id(y, x); // line y, cols x..x+1
  for (let y = 0; y <= p.rows; y++)
    for (let x = 0; x <= p.cols; x++) {
      const v = vSeg(x, y - 1) || vSeg(x, y);
      const hz = hSeg(x - 1, y) || hSeg(x, y);
      const edge = x === 0 || y === 0 || x === p.cols || y === p.rows;
      if (edge ? v || hz : v && hz) joints.push([x, y, edge ? 0.25 : 1.5, !edge]);
    }
  const ov = (a0, a1, b0, b1) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
  // squares with a person on them (set by the game): their letter in the top-left corner stays visible,
  // and so does the badge in the top-right corner, if there is one ([row, column, badge])
  const avoid = el.__avoid || [];
  // The line between this area and the one below, as far as it runs along the same two areas: a label must leave a
  // bit of it visible, or the player cannot see that the area ends there (a narrow room above another).
  const runUnder = (reg, r, c) => {
    const below = id(r + 1, c);
    if (r + 1 >= p.rows || id(r, c) !== reg.id || below === reg.id) return null;
    const same = (x) => id(r, x) === reg.id && id(r + 1, x) === below;
    let a = c, b = c;
    while (same(a - 1)) a--;
    while (same(b + 1)) b++;
    return [a, b + 1];
  };
  const placed = [];
  for (const b of labels.children) {
    const reg = p.regions.find((x) => x.id === b.dataset.region);
    const home = reg && labelCell(p, reg);
    if (!home) continue;
    const full = b.dataset.full || b.textContent;
    if (b.textContent !== full) b.textContent = full;
    fitLabel(b, reg, home);
    let pick = bestPlace(b, reg, home, 0);
    if (!pick) continue;
    // shorten only when the full name hides a meeting of lines inside the board or a passage wherever it goes, and
    // only as much as needed (not for a name still to be given: that button is tapped to name it)
    // (a short name stays whole: "Slo…" says nothing; a long one keeps a recognisable start)
    if (pick.hide && b.tagName !== 'BUTTON' && full.length >= 11) {
      for (let k = full.length - 2; k >= 7; k--) {
        b.textContent = full.slice(0, k).trimEnd() + '…';
        const alt = bestPlace(b, reg, home, 0);
        if (alt && (alt.hide < pick.hide || (alt.hide === pick.hide && alt.cost < pick.cost - 1e-9))) pick = { ...alt, text: b.textContent };
        if (alt && !alt.hide) break;
      }
      b.textContent = pick.text || full;
    }
    const short = b.textContent !== full;
    b.classList.toggle('short', short);
    b.title = short ? full : '';
    b.dataset.hide = pick.hide; // (for checks: how many line meetings / passages it still hides)
    placed.push(pick.rc);
    b.style.left = `${(pick.ax / p.cols) * 100}%`;
    b.style.top = `${((pick.r + 1) / p.rows) * 100}%`;
    b.classList.remove('at-l', 'at-r'); // the position above already keeps it on the board
  }

  // a name wider than its area (in the row of its square) gets smaller letters, down to
  // what is still readable: better a small whole name than one that hangs over the neighbours or ends in "…"
  function fitLabel(b, reg, home) {
    b.style.fontSize = '';
    if (b.tagName === 'BUTTON' || !b.offsetWidth) return;
    let run = 1;
    for (let c = home[1]; c >= 0 && id(home[0], c) === reg.id; c--) run = home[1] - c + 1;
    for (let c = home[1] + 1; c < p.cols && id(home[0], c) === reg.id; c++) run++;
    const room = run * cw - 4; // (the walls)
    if (b.offsetWidth <= room) return;
    const size = parseFloat(getComputedStyle(b).fontSize);
    const fit = Math.max(size * 0.78, Math.min(size, 6), size * room / b.offsetWidth);
    b.style.fontSize = `${Math.floor(fit * 10) / 10}px`;
  }

  function bestPlace(b, reg, home, extraCost) {
    const w = b.offsetWidth / cw, h = b.offsetHeight / ch;
    if (!w) return null;
    let best = null;
    for (let r = 0; r < p.rows; r++)
      for (let c = 0; c < p.cols; c++) {
        if (id(r, c) !== reg.id) continue;
        const isHome = r === home[0] && c === home[1];
        const lineUnder = r + 1 === p.rows || id(r + 1, c) !== reg.id;
        // (also a little to either side: that can leave a letter visible, or a piece of the line it stands on at
        // either end, so it can stay on that line instead of moving into the middle of the area)
        const own = lineUnder ? runUnder(reg, r, c) : null;
        const tries = [[c + 0.5, 0], [c + w / 2, 0.05], [c + 1 - w / 2, 0.05], [c + w / 2 - 0.45, 0.12], [c + 1 - w / 2 + 0.45, 0.12]];
        if (own) tries.push([own[1] - 0.5 - w / 2, 0.1], [own[0] + 0.5 + w / 2, 0.1]);
        for (const [ax, extra] of tries) {
          const x0 = Math.max(0, Math.min(p.cols - w, ax - w / 2)), x1 = x0 + w;
          const y0 = r + 1 - 0.6 * h, y1 = r + 1 + 0.4 * h;
          let left = 0, right = 0;
          for (const [x, wr] of vWalls) {
            if (x <= x0 + 0.04 || x >= x1 - 0.04) continue;
            const len = ov(wr, wr + 1, y0, y1);
            if (x < (x0 + x1) / 2) left += len; else right += len;
          }
          let cost = (isHome ? 0 : 0.3 + 0.12 * (Math.abs(r - home[0]) + Math.abs(c - home[1]))) + extra + extraCost
            + (lineUnder ? 0 : 1) + (left > 0.05 && right > 0.05 ? 1.5 : 0) + 0.3 * (left + right);
          const m = 0.06; // (a label just touching a meeting point leaves it readable)
          const passage = left > 0.05 && right > 0.05;
          let hide = passage ? 1 : 0;
          // the line along the bottom of this area, to another area: a piece of it must stay in sight (a sliver
          // against the edge of the board is not seen on a phone)
          const runs = new Map();
          for (let x = Math.max(0, Math.floor(x0)); x < Math.min(p.cols, Math.ceil(x1)); x++) {
            const run = runUnder(reg, r, x);
            if (run) runs.set(run.join(), run);
          }
          const shown = [];
          for (const [a, z] of runs.values()) {
            const seen = z - a - ov(x0, x1, a, z), need = Math.min(z - a, 0.45);
            if (seen < need) cost += 3 * (need - seen) / need;
            else shown.push([a, z]);
          }
          // A meeting of lines at an end of that line, while a piece of the line shows: the line and the wall going
          // up from it still show where the area ends (the label simply hangs a little over the wall beside it).
          const told = (x, y) => Math.abs(y - (r + 1)) < 1e-9 && shown.some(([a, z]) => x >= a - 0.01 && x <= z + 0.01);
          for (const [x, y, wt, inner] of joints) {
            if (!(x > x0 + m && x < x1 - m && y > y0 + m && y < y1 - m)) continue;
            if (told(x, y)) { cost += 0.3; continue; }
            cost += wt;
            if (inner) hide++;
          }
          for (const o of placed) cost += ov(x0, x1, o[0], o[2]) * ov(y0, y1, o[1], o[3]) * 6;
          // hanging a little over the area beside it is fine; much further and it looks like that area's name
          let outside = 0;
          for (let x = Math.max(0, Math.floor(x0)); x < Math.min(p.cols, Math.ceil(x1)); x++) if (id(r, x) !== reg.id) outside += ov(x0, x1, x, x + 1);
          cost += 0.4 * outside + 1.2 * Math.max(0, outside - 0.7);
          for (const [pr, pc, badge] of avoid) {
            if (ov(y0, y1, pr - 0.05, pr + 0.4) <= 0.02) continue;
            if (ov(x0, x1, pc - 0.05, pc + 0.5) > 0.02) cost += 2;
            if (badge && ov(x0, x1, pc + 0.58, pc + 1.02) > 0.02) cost += 1;
          }
          if (!best || cost < best.cost - 1e-9) best = { ax: (x0 + x1) / 2, r, c, cost, hide, rc: [x0, y0, x1, y1] };
        }
      }
    return best;
  }
}

// Notes (small letters) normally sit along the top of a square. Where an area label hangs over the top they go to the
// bottom; where it covers part of both, to the widest stretch beside it (e.g. the top-left corner when the label hangs
// at the bottom right), so they stay readable. Re-measured when the board resizes.
function watchLabelCover(el, labels, cellEls, p) {
  el.__labelObs?.disconnect();
  const measure = () => {
    placeLabels(el, labels, p);
    // a long name near the left or right edge would stick out of the board (and be cut off on a phone):
    // slide it sideways until it fits, keeping a small margin
    const box = el.getBoundingClientRect();
    if (box.width) {
      for (const b of labels.children) {
        b.style.marginLeft = '';
        const r = b.getBoundingClientRect();
        if (!r.width) continue;
        const pad = 2;
        let dx = 0;
        if (r.width > box.width - 2 * pad) dx = box.left + box.width / 2 - (r.left + r.width / 2); // wider than the board: centre it
        else if (r.left < box.left + pad) dx = box.left + pad - r.left;
        else if (r.right > box.right - pad) dx = box.right - pad - r.right;
        if (Math.abs(dx) > 0.5) b.style.marginLeft = `${dx}px`;
      }
    }
    const boxes = [...labels.children].map((b) => b.getBoundingClientRect()).filter((r) => r.width);
    for (const row of cellEls)
      for (const d of row) {
        const c = d.getBoundingClientRect();
        // per band (top, bottom) of the square: the widest stretch that no label covers
        const band = (y0, y1) => {
          const cut = boxes.filter((r) => r.bottom > c.top + y0 * c.height + 2 && r.top < c.top + y1 * c.height - 2
            && r.right > c.left + 2 && r.left < c.right - 2).map((r) => [r.left - c.left, r.right - c.left]).sort((p, q) => p[0] - q[0]);
          let x = 0, best = { from: 0, to: 0 };
          for (const [l, r] of [...cut, [c.width, c.width]]) {
            if (l - x > best.to - best.from) best = { from: x, to: l };
            x = Math.max(x, r);
          }
          return { ...best, free: !cut.length };
        };
        const top = band(0, 0.45), low = band(0.55, 1);
        const useLow = !top.free && (low.free || low.to - low.from > top.to - top.from);
        const pick = useLow ? low : top;
        d.classList.toggle('notes-low', useLow);
        const n = d.querySelector('.notes');
        if (n) {
          const part = !pick.free && c.width;
          n.style.left = part ? `${Math.max(3, (pick.from / c.width) * 100 + 1)}%` : '';
          n.style.right = part ? `${Math.max(3, 100 - (pick.to / c.width) * 100 + 1)}%` : '';
          n.style.justifyContent = part && pick.from > 0 && pick.to >= c.width - 1 ? 'flex-end' : '';
        }
      }
  };
  el.__relabel = () => requestAnimationFrame(measure); // (the game: people were placed or moved)
  if (typeof ResizeObserver === 'undefined') { requestAnimationFrame(measure); return; }
  el.__labelObs = new ResizeObserver(() => requestAnimationFrame(measure));
  el.__labelObs.observe(el);
  // the labels themselves too: they only get their real width once the font has loaded
  for (const b of labels.children) el.__labelObs.observe(b);
  document.fonts?.ready.then(() => requestAnimationFrame(measure));
}

// The side of a door's square where it meets another area (a wall between rooms), else the outer edge; null when
// the square has no wall at all (then the door is drawn as an ordinary object).
export function doorSide(p, r, c) {
  const me = p.cells[r][c].r;
  const sides = [['t', -1, 0], ['r', 0, 1], ['b', 1, 0], ['l', 0, -1]];
  let edge = null;
  for (const [k, dr, dc] of sides) {
    const rr = r + dr;
    const cc = c + dc;
    if (rr < 0 || cc < 0 || rr >= p.rows || cc >= p.cols) { edge ??= k; continue; }
    if (p.cells[rr][cc].r !== me) return k;
  }
  return edge;
}
