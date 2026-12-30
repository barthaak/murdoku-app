// Converts the compact, human/LLM friendly puzzle JSON into the runtime model
// (adds p.cells) and validates it. See docs/puzzle-format.md.

import { KNOWN_TYPES } from './solver.js';

const DEFAULT_TERRAIN_KEY = {
  g: 'grass', s: 'sand', w: 'water', f: 'floor', t: 'tiles', c: 'carpet', d: 'dirt', p: 'path', k: 'kitchen', o: 'other',
};

const HOLE = '.';

// A rug is ground, not a thing on a square: something (a chair, a table) can stand on it. Older scans made rugs
// objects ("carpet"), which left no room for what stands on them: those become carpet terrain (in place).
const CARPET_OBJECT_COLOR = '#e3a94f'; // how they were drawn as objects
export function carpetsToTerrain(p) {
  const rugs = (p.objects || []).filter((o) => /^(carpet|rug|tapijt)$/i.test(o.type || '') && !o.between && !o.corner);
  if (!rugs.length || !Array.isArray(p.regionMap)) return p;
  p.terrainKey ||= {};
  const map = p.terrainMap || [];
  let ch = Object.keys(p.terrainKey).find((x) => p.terrainKey[x] === 'carpet' && (p.terrainColors?.[x] || '').toLowerCase() === CARPET_OBJECT_COLOR);
  if (!ch) {
    ch = [...'cxyzhjmnqruvaeilgswbftdpko0123456789'].find((x) => !(x in p.terrainKey) && !(x in DEFAULT_TERRAIN_KEY) && !map.some((row) => row.includes(x)))
      || [...'cxyzhjmnqruvaeil0123456789'].find((x) => !(x in p.terrainKey) && !map.some((row) => row.includes(x))) || '#';
    p.terrainKey[ch] = 'carpet';
    p.terrainColors = { ...(p.terrainColors || {}), [ch]: CARPET_OBJECT_COLOR };
  }
  const rows = Array.from({ length: p.regionMap.length }, (_, r) => [...(map[r] || '.'.repeat(p.regionMap[r].length)).padEnd(p.regionMap[r].length, '.')]);
  for (const o of rugs) for (const [r, c] of o.cells || []) if (rows[r] && p.regionMap[r][c] && p.regionMap[r][c] !== HOLE) rows[r][c] = ch;
  p.terrainMap = rows.map((row) => row.join(''));
  p.objects = p.objects.filter((o) => !rugs.includes(o));
  return p;
}

export function normalizePuzzle(raw) {
  const p = JSON.parse(JSON.stringify(raw));
  const errors = [];
  p.rows = p.rows || (p.regionMap ? p.regionMap.length : 0);
  p.cols = p.cols || (p.regionMap && p.regionMap[0] ? p.regionMap[0].length : 0);
  p.regions = p.regions || [];
  // "corner" is the older name of "between" (a thing on the line or crossing between its squares)
  p.objects = (p.objects || []).map((o, i) => ({ id: o.id || `obj${i + 1}`, occupiable: true, ...o, between: !!(o.between || o.corner) }));
  carpetsToTerrain(p);
  p.suspects = (p.suspects || []).map((s, i) => ({ id: s.id || `s${i + 1}`, constraints: [], ...s }));
  // puzzle-wide rules hold for every suspect: the puzzle's own, those of its book chapters, and for every role
  // that is defined by a test (a task) "exactly <count> people satisfy it"
  const rules = [...(Array.isArray(p.rules) ? p.rules : []), ...(Array.isArray(p.chapterRules) ? p.chapterRules : [])];
  for (const role of p.roles || []) {
    if (!role.test) continue;
    const n = role.count == null ? 1 : role.count;
    const others = (m) => ({ type: 'count', n: m, test: role.test });
    // _role: lets the hints say "Cama already is the toolmaker" instead of "Emek's clue no longer holds"
    rules.push({ type: 'any', _role: role.id, of: [{ type: 'all', of: [role.test, others(n - 1)] }, { type: 'all', of: [{ type: 'not', of: role.test }, others(n)] }] });
  }
  // (_rule: from the page's rules, not from the person's own clue, so the hints quote the rule instead)
  const tagged = rules.map((r) => ({ ...r, _rule: true }));
  if (rules.length) p.suspects = p.suspects.map((s) => ({ ...s, constraints: [...(s.constraints || []).filter((k) => !k._rule), ...tagged] }));
  p.terrainKey = { ...DEFAULT_TERRAIN_KEY, ...(p.terrainKey || {}) };
  // lava can never be stood on (the books say so on every page that has it)
  p.terrainOccupiable = { lava: false, ...(p.terrainOccupiable || {}) };

  if (!p.regionMap || p.regionMap.length !== p.rows) errors.push(`regionMap moet ${p.rows} rijen hebben`);
  const regionIds = new Set(p.regions.map((r) => r.id));
  p.cells = [];
  for (let r = 0; r < p.rows; r++) {
    const row = [];
    const rline = (p.regionMap && p.regionMap[r]) || '';
    const tline = (p.terrainMap && p.terrainMap[r]) || '';
    for (let c = 0; c < p.cols; c++) {
      const rid = rline[c] ?? '?';
      // "." = no square here: the grid is not a rectangle (a cut-out corner, a cross-shaped building)
      if (rid === HOLE) { row.push({ r: HOLE, t: 'none', o: null, oid: null, occ: false, hole: true }); continue; }
      if (!regionIds.has(rid)) {
        regionIds.add(rid);
        p.regions.push({ id: rid, name: null, kind: 'room' });
      }
      const tch = tline[c];
      const terrain = tch ? p.terrainKey[tch] || tch : 'floor';
      // tc: this terrain letter's own colour (the book draws e.g. cream and purple bricks), else the kind's default;
      // tl: its own floor pattern; tk: the letter itself (squares of one rug share it)
      row.push({ r: rid, t: terrain, tc: (tch && p.terrainColors?.[tch]) || null, tl: (tch && p.terrainLooks?.[tch]) || null, tk: tch || '', o: null, oid: null, occ: p.terrainOccupiable[terrain] !== false });
    }
    p.cells.push(row);
  }
  for (const o of p.objects) if (o.between && isDoor(o)) o.cells = doorPair(p, o.cells || []);
  for (const o of p.objects) {
    for (const [r, c] of o.cells || []) {
      if (r < 0 || c < 0 || r >= p.rows || c >= p.cols) { errors.push(`object ${o.id} buiten raster`); continue; }
      const cell = p.cells[r][c];
      if (cell.hole) continue;
      // a marking on the square (task square, Anubis/Ra square) or a thing on the crossing of four squares (a cat)
      // leaves the square as it is
      if (o.type === 'mark' || o.between) { (cell.marks ||= []).push(o.id); continue; }
      cell.o = o.type;
      cell.oid = o.id;
      cell.occ = o.occupiable !== false;
    }
  }
  // Square grids hold one person per row and column; in a non-square grid the longer side has empty lines.
  const need = Math.min(p.rows, p.cols);
  if (p.suspects.length !== need) errors.push(`aantal verdachten (${p.suspects.length}) ≠ ${need} (raster ${p.rows}×${p.cols})`);
  const unknown = new Set();
  const walk = (k) => {
    if (!k || typeof k !== 'object') return;
    if (!KNOWN_TYPES.includes(k.type)) unknown.add(k.type);
    (Array.isArray(k.of) ? k.of : k.of ? [k.of] : []).forEach(walk);
    if (k.test) walk(k.test);
  };
  p.suspects.forEach((s) => (s.constraints || []).forEach(walk));
  if (unknown.size) errors.push(`onbekende regeltypes: ${[...unknown].join(', ')}`);
  if (p.suspects.filter((s) => s.victim).length !== 1) errors.push('er moet precies één slachtoffer zijn');
  p._errors = errors;
  return p;
}

const isDoor = (o) => [o.type, o.icon].some((s) => /^(door|deur|doorway|gate|poort)$/i.test(String(s || '')));

// A door in a wall always joins exactly two neighbouring squares, one on each side of the wall: one square wide.
// A scan sometimes lists the four squares around a crossing instead (a wide swing door read as a thing on the
// crossing, like a cat). Keep the pair that the wall runs between: two side-by-side squares in different areas,
// preferring the top/left one; without such a pair keep the first two neighbouring squares.
function doorPair(p, cells) {
  if (cells.length === 2) return cells;
  const area = ([r, c]) => p.cells[r]?.[c]?.r;
  const pairs = [];
  for (let i = 0; i < cells.length; i++) {
    for (let j = i + 1; j < cells.length; j++) {
      const [a, b] = [cells[i], cells[j]];
      if (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) === 1) pairs.push([a, b].sort((x, y) => x[0] - y[0] || x[1] - y[1]));
    }
  }
  pairs.sort((x, y) => x[0][0] - y[0][0] || x[0][1] - y[0][1]);
  return pairs.find(([a, b]) => area(a) && area(b) && area(a) !== area(b)) || pairs[0] || cells.slice(0, 2);
}

// Inverse: produce the compact JSON (for saving / exporting) from a runtime model.
export function compactPuzzle(p) {
  const out = { ...p };
  delete out.cells;
  delete out._errors;
  return JSON.parse(JSON.stringify(out));
}

export function regionCells(p, id) {
  const out = [];
  for (let r = 0; r < p.rows; r++) for (let c = 0; c < p.cols; c++) if (p.cells[r][c].r === id) out.push([r, c]);
  return out;
}

// Cell used to draw a region's label: explicit labelCell, else bottom-most then left-most cell.
export function labelCell(p, reg) {
  if (reg.labelCell) return reg.labelCell;
  const cells = regionCells(p, reg.id);
  cells.sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  return cells[0];
}
