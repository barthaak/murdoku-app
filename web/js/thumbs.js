// The little boards in the list of puzzles. A real board is many hundreds of elements, so a folder of 80 of them
// took seconds to appear on a phone. Here a board becomes one picture: drawn once as an SVG, turned into a bitmap
// and kept in IndexedDB, so the next time it is there at once. Boards near the screen go first, the others follow
// in the background before you scroll to them.
import { terrainArt, objectIcon, objectShapeSvg, shipSvg, isDoorway, isWindow, doorwaySvg, wallWindowSvg, hasIcon, fitIconSvg } from './art.js';
import { shipRegions, isBoatKind, isNoble, doorSide } from './board.js';

const SIZE = 200; // the longest side in drawing units: about the CSS pixels a card has on a phone
const PIXELS = 520; // the longest side of the bitmap (sharp on a phone's screen)
const EDGE = 3;
const WALL = 2;
const n2 = (v) => Math.round(v * 100) / 100;

// The same drawing as buildBoard(…, { small: true }) makes, as one SVG text (always the same text for the same puzzle).
export function boardSvg(p) {
  const s = (SIZE - 2 * EDGE) / Math.max(p.rows, p.cols); // side of a square
  const W = n2(p.cols * s + 2 * EDGE);
  const H = n2(p.rows * s + 2 * EDGE);
  const X = (c) => EDGE + c * s;
  const Y = (r) => EDGE + r * s;
  const defs = [];
  const known = new Map();
  const floor = (cell, same, x, y, w, h) => {
    const { bg, art } = terrainArt(cell.t, cell.tc, cell.tl, same);
    let out = `<rect x='${n2(x)}' y='${n2(y)}' width='${n2(w)}' height='${n2(h)}' fill='${bg}'/>`;
    if (art) {
      if (!known.has(art)) {
        known.set(art, `t${known.size}`);
        defs.push(`<symbol id='${known.get(art)}' viewBox='0 0 40 40' preserveAspectRatio='none'>${art}</symbol>`);
      }
      out += `<use href='#${known.get(art)}' x='${n2(x)}' y='${n2(y)}' width='${n2(w)}' height='${n2(h)}'/>`;
    }
    return out;
  };
  // a drawing from art.js in a box; ids get a number of this picture (the counter in art.js runs on)
  let ids = 0;
  const put = (markup, x, y, w, h) => {
    ids++;
    return markup
      .replace(/^\s*<svg(?: class='plate')?/, `<svg x='${n2(x)}' y='${n2(y)}' width='${n2(w)}' height='${n2(h)}'`)
      .replace(/(id='|url\(#)[\w-]+/g, `$1i${ids}`)
      // an attribute given twice is fine in a page (the first counts), but not in a picture
      .replace(/(\sstroke-width='[^']*'[^>]*?)\sstroke-width='[^']*'/g, '$1');
  };
  const under = [];
  const floors = [];
  const lines = [];
  const walls = [];
  const marks = [];
  const micons = [];
  const objs = [];
  const doors = [];
  const ships = shipRegions(p);
  const inShip = (r, c) => ships.some((q) => q.id === p.cells[r]?.[c]?.r);
  for (const q of ships) {
    under.push(floor({ t: q.around, tc: q.aroundColor, tl: q.aroundLook }, null, X(q.c0), Y(q.r0), q.w * s, q.h * s));
    under.push(put(shipSvg(q.w, q.h, q.id, q.deckColor), X(q.c0), Y(q.r0), q.w * s, q.h * s));
  }
  let holes = false;
  const regOf = new Map(p.regions.map((q) => [q.id, q]));
  for (let r = 0; r < p.rows; r++) for (let c = 0; c < p.cols; c++) {
    const cell = p.cells[r][c];
    if (cell.hole) { holes = true; continue; }
    const me = inShip(r, c);
    const [x, y] = [X(c), Y(r)];
    if (!me) floors.push(floor(cell, (dr, dc) => { const q = p.cells[r + dr]?.[c + dc]; return !!q && !q.hole && q.tk === cell.tk; }, x, y, s, s));
    if (!cell.occ) floors.push(`<rect x='${n2(x)}' y='${n2(y)}' width='${n2(s)}' height='${n2(s)}' fill='#000' fill-opacity='.06'/>`);
    lines.push(`M${n2(x)} ${n2(y)}h${n2(s)}v${n2(s)}h${n2(-s)}z`);
    const wall = (dr, dc) => p.cells[r + dr]?.[c + dc]?.r !== cell.r && !me && !(p.cells[r + dr]?.[c + dc] && inShip(r + dr, c + dc));
    const [t, ri, b, l] = [wall(-1, 0), wall(0, 1), wall(1, 0), wall(0, -1)];
    if (!t && !ri && !b && !l) continue;
    const reg = regOf.get(cell.r);
    const k = WALL / 2;
    const [x0, y0, x1, y1] = [x + k, y + k, x + s - k, y + s - k];
    const boat = !me && reg && isBoatKind(reg);
    const [rx, ry] = [s * 0.45, s * 0.6];
    let d = '';
    // (the walls of a boat that is no rectangle are round at its corners)
    const cut = { tl: boat && t && l, tr: boat && t && ri, bl: boat && b && l, br: boat && b && ri };
    if (t) d += `M${n2(cut.tl ? x0 + rx : x)} ${n2(y0)}H${n2(cut.tr ? x1 - rx : x + s)}`;
    if (b) d += `M${n2(cut.bl ? x0 + rx : x)} ${n2(y1)}H${n2(cut.br ? x1 - rx : x + s)}`;
    if (l) d += `M${n2(x0)} ${n2(cut.tl ? y0 + ry : y)}V${n2(cut.bl ? y1 - ry : y + s)}`;
    if (ri) d += `M${n2(x1)} ${n2(cut.tr ? y0 + ry : y)}V${n2(cut.br ? y1 - ry : y + s)}`;
    const arc = (ax, ay, bx, by, sweep) => { d += `M${n2(ax)} ${n2(ay)}A${n2(rx)} ${n2(ry)} 0 0 ${sweep} ${n2(bx)} ${n2(by)}`; };
    if (cut.tl) arc(x0, y0 + ry, x0 + rx, y0, 1);
    if (cut.tr) arc(x1, y0 + ry, x1 - rx, y0, 0);
    if (cut.bl) arc(x0, y1 - ry, x0 + rx, y1, 0);
    if (cut.br) arc(x1, y1 - ry, x1 - rx, y1, 1);
    walls.push(`<path d='${d}' stroke='${reg && isNoble(reg) ? '#6b3fa0' : '#1a1a1a'}'/>`);
  }
  for (const o of p.objects || []) {
    if (!o.cells?.length) continue;
    const rs = o.cells.map((q) => q[0]);
    const cs = o.cells.map((q) => q[1]);
    const [r0, r1, c0, c1] = [Math.min(...rs), Math.max(...rs), Math.min(...cs), Math.max(...cs)];
    if (o.type === 'mark') {
      for (const [r, c] of o.cells) {
        const w = Math.max(3, s * 0.09);
        const a = s * 0.11 + w / 2;
        marks.push(`<rect x='${n2(X(c) + a)}' y='${n2(Y(r) + a)}' width='${n2(s - 2 * a)}' height='${n2(s - 2 * a)}' rx='1.5' fill='none' stroke-width='${n2(w)}'/>`
          .replace('/>', ` stroke='${/^#[0-9a-f]{3,8}$/i.test(o.color || '') ? o.color : '#e08a2c'}'/>`));
        if (o.icon && hasIcon(o.icon)) micons.push(put(objectIcon(o.icon, o.icon), X(c) + WALL * 0.6, Y(r) + WALL * 0.6, s * 0.4, s * 0.4));
      }
      continue;
    }
    const one = o.cells.length === 1;
    const win = isWindow(o.type, o.icon);
    const line = o.between || o.corner; // on the line between its squares
    const inWall = line ? (win || isDoorway(o.type, o.icon)) && o.cells.length <= 2 : isDoorway(o.type, o.icon) && one;
    if (inWall) {
      const side = !one ? null : line && 'tblr'.includes(o.side || '-') ? o.side : doorSide(p, r0, c0) || (line ? 't' : null);
      if (side || !one) {
        const vertical = one ? side === 'l' || side === 'r' : r0 === r1;
        const t = 0.34;
        const x = vertical ? (side === 'r' ? c0 + 1 : c1) - t / 2 : c0 + 0.1;
        const y = vertical ? r0 + 0.1 : (side === 'b' ? r0 + 1 : r1) - t / 2;
        doors.push(put(line && win ? wallWindowSvg(vertical) : doorwaySvg(vertical), X(x), Y(y), (vertical ? t : 0.8) * s, (vertical ? 0.8 : t) * s));
        continue;
      }
    }
    if (line) {
      const q = 0.62;
      doors.push(put(objectIcon(o.type, o.icon, true, o), X((c0 + c1 + 1) / 2 - q / 2), Y((r0 + r1 + 1) / 2 - q / 2), q * s, q * s));
      continue;
    }
    const [w, h] = [c1 - c0 + 1, r1 - r0 + 1];
    const shape = objectShapeSvg(o.type, o.icon, o.cells, o);
    const icon = shape || objectIcon(o.type, o.icon, o.occupiable, o);
    const m = shape ? 0 : 0.06; // the margin around a drawing
    objs.push(put(shape || one ? icon : fitIconSvg(icon, w, h), X(c0 + m), Y(r0 + m), (w - 2 * m) * s, (h - 2 * m) * s));
  }
  return `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${W} ${H}' width='${Math.round(W * PIXELS / SIZE)}' height='${Math.round(H * PIXELS / SIZE)}'><defs>${defs.join('')}</defs>`
    + `${holes ? '' : `<rect width='${W}' height='${H}' fill='#1a1a1a'/>`}${under.join('')}${floors.join('')}`
    + `<path d='${lines.join('')}' fill='none' stroke='#000' stroke-opacity='.4' stroke-width='1'/>`
    + `${marks.join('')}${objs.join('')}<g fill='none' stroke-width='${WALL}'>${walls.join('')}</g>${micons.join('')}${doors.join('')}</svg>`;
}

// ---------------------------------------------------------------- the pictures, kept on the device
const DB = 'murdoku-thumbs';
let dbOpen = null;
function store(mode, fn) {
  dbOpen ||= new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('thumbs');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbOpen.then((db) => new Promise((res, rej) => {
    const tx = db.transaction('thumbs', mode);
    const req = fn(tx.objectStore('thumbs'));
    tx.oncomplete = () => res(req?.result);
    tx.onerror = tx.onabort = () => rej(tx.error);
  }));
}
function hashOf(text) { // 2×32 bits: tells whether the kept picture still is this board
  let a = 0x811c9dc5;
  let b = 5381;
  for (let i = 0; i < text.length; i++) { const k = text.charCodeAt(i); a = Math.imul(a ^ k, 16777619); b = Math.imul(b, 33) ^ k; }
  return `${(a >>> 0).toString(36)}-${(b >>> 0).toString(36)}`;
}

const ready = new Map(); // id -> { hash, url } made or read since the app opened
async function picture(id, svg) {
  const hash = hashOf(svg);
  const had = ready.get(id);
  if (had?.hash === hash) return had.url;
  let blob = null;
  try {
    const kept = await store('readonly', (st) => st.get(id));
    if (kept?.hash === hash) blob = kept.blob;
  } catch { /* no storage: just draw it */ }
  if (!blob) {
    const img = new Image();
    img.src = `data:image/svg+xml,${encodeURIComponent(svg)}`;
    await img.decode();
    const cv = document.createElement('canvas');
    cv.width = img.naturalWidth;
    cv.height = img.naturalHeight;
    cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
    blob = await new Promise((res) => cv.toBlob(res, 'image/webp', 0.9)); // (Safari makes it a PNG)
    if (!blob) throw new Error('no bitmap');
    store('readwrite', (st) => st.put({ hash, blob }, id)).catch(() => {});
  }
  if (had) URL.revokeObjectURL(had.url);
  const url = URL.createObjectURL(blob);
  ready.set(id, { hash, url });
  return url;
}
// forget the pictures of puzzles that are gone
export async function pruneThumbs(ids) {
  try {
    const keep = new Set(ids);
    const gone = (await store('readonly', (st) => st.getAllKeys())).filter((k) => !keep.has(k));
    if (gone.length) await store('readwrite', (st) => { for (const k of gone) st.delete(k); });
  } catch { /* nothing kept */ }
}

// ---------------------------------------------------------------- the queue
// Draws the boards of the cards given to add(): those near the screen first, then the rest in order.
// fallback(el, p) draws a board the old way, should the picture fail.
export function thumbQueue(fallback) {
  const todo = new Map(); // element -> { id, p }
  const near = new Set();
  let running = 0;
  let stopped = false;
  const eye = 'IntersectionObserver' in window ? new IntersectionObserver((list) => {
    for (const e of list) if (e.isIntersecting) near.add(e.target); else near.delete(e.target);
    run();
  }, { rootMargin: '600px 0px' }) : null;
  const done = (el) => { eye?.unobserve(el); near.delete(el); };
  async function work() {
    running++;
    while (!stopped && todo.size) {
      const urgent = [...near].find((el) => todo.has(el));
      const el = urgent || todo.keys().next().value;
      const { id, p } = todo.get(el);
      todo.delete(el);
      try {
        const url = await picture(id, boardSvg(p));
        const img = el.firstElementChild;
        img.src = url;
      } catch (e) {
        console.warn('thumb', id, e);
        el.textContent = '';
        try { fallback(el, p); } catch (e2) { console.warn(e2); }
      }
      done(el);
      if (!urgent) await new Promise((r) => (window.requestIdleCallback ? requestIdleCallback(r, { timeout: 200 }) : setTimeout(r, 16)));
    }
    running--;
  }
  const run = () => { while (!stopped && running < Math.min(3, todo.size)) work(); };
  return {
    add(el, id, p) {
      el.innerHTML = `<img class="board-pic" alt="" decoding="sync" draggable="false" style="--rows:${p.rows};--cols:${p.cols}">`;
      const had = ready.get(id);
      todo.set(el, { id, p });
      if (had) el.firstElementChild.src = had.url; // (checked again in the queue: the puzzle may have been edited)
      eye?.observe(el);
      queueMicrotask(run);
    },
    stop() { stopped = true; todo.clear(); eye?.disconnect(); },
  };
}
