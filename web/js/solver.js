// Murdoku rule engine + solver.
//
// Puzzle cells: { r: regionId, t: terrain, o: objectType|null, oid: objectInstanceId|null, occ: bool }
// Suspect constraints are a small JSON DSL (see docs/puzzle-format.md):
//   {type:'on', what}            cell terrain / object type / object id / object label matches
//   {type:'only', what}          this suspect is on `what` and nobody else is
//   {type:'beside', what|person, dir?} (dir: only just north / west… of the thing, or a list of sides)
//                              orthogonally adjacent AND in the same region; with n|min (what only): beside
//                                exactly n / at least min different such things
//   {type:'in', region} / {type:'notIn', region}   region id or (possibly unknown) region name
//   {type:'inKind', kind}        region kind, e.g. 'island', 'room', 'water'
//   {type:'edge'} {type:'row', n} {type:'col', n}   (1-based)
//   {type:'dir', dir, person|what}  dir: north|south|east|west|northeast|... (strict, anywhere in that direction)
//   {type:'sameRow'|'sameCol', person|what, area?}  (what: an object somewhere in my row / column; with area 'same' /
//                                                   'other' only one in my own area / in another area)
//   {type:'with', person}        same region as person
//   {type:'alone'}               the only person in their region
//   {type:'only', test:{...}}    this suspect satisfies `test` and nobody else does ("the only one beside a barrel")
//   {type:'same', person, test}  both or neither satisfy `test` ("both at sea or both on land")
//   {type:'differ', person, test} exactly one of the two satisfies `test`
//   {type:'emptyAreas', n, regions?}   exactly n areas of the puzzle (or of these regions) are empty (or min / max)
//   {type:'diffAreas', regions?} no two areas (of these) hold the same number of people ("every bedroom had a
//                                different number of people")
//   {type:'sharedBeside', what, person}  beside the same thing as that person ("somebody else was beside the same tv"
//                                = count min 1 of sharedBeside person @self)
//   {type:'besideArea', region?, empty?}  against a wall with that area on the other side ("beside a wall of the kitchen");
//                                empty: with an area on the other side where nobody was
//   {type:'emptyRow', n} {type:'emptyCol', n}   nobody in that row/column (1-based; grids may be non-square)
//   {type:'offset', person, dr?, dc?}  my row/col minus theirs ("exactly six rows below" = dr:6, "three columns left" = dc:-3)
//   {type:'company', n, gender?}  exactly n other people in my region (all of that gender when given)
//   {type:'gender', is}           this suspect's gender ('m'|'f')
//   {type:'isRole', role}         this suspect has the hidden role (e.g. the bandit)
// Hidden roles: p.roles = [{id:'bandit', gender?:'m', count?:3}] — exactly `count` (default 1) suspects have it,
// unknown to the player. Any `person` field may be "@<role id>" to mean "whoever has that role" (e.g. "@bandit"),
// only for roles held by one suspect.
// A role with "members":[names] is a visible class (known from the page); a role with "test":{...} is held exactly by
// whoever satisfies the test (a task that goes with special squares), and "count" of them must hold it.
//   {type:'isVictim'}             this suspect is the victim (for chapter rules such as "the victim is never a bandit")
// Objects of type 'mark' are markings on squares (task squares, Anubis/Ra squares): 'on' matches their label; an
// object with between:true sits on the line between its squares: a door in the wall between two squares, a cat on
// the crossing of four. Those squares stay free, and 'beside' it (also "in front of the door") = on one of them.
//   {type:'corner'}              a corner of the grid; {type:'corner', of:'area'}: a corner of the area (walls or the
//                                grid edge on two perpendicular sides of the square)
//   {type:'diagonal', person}    on the same diagonal line as that person
//   {type:'wall'}                 on a square touching a wall (grid edge or a thick wall between areas)
//   {type:'count', role?, n?|min?|max?, test}  how many OTHER suspects (only holders of `role` when given) satisfy
//                                 `test`; inside test "@self" is the suspect this constraint belongs to
//                                 ("above two bandits" = count role bandit n 2 test {dir south person @self})
// p.rules: constraints that hold for every suspect (e.g. "every bandit was alone with a non-bandit").
//   {type:'any', of:[...]} {type:'all', of:[...]} {type:'not', of: c}
// A suspect with victim:true is "alone with the murderer": exactly 2 people in that region.
//
// Region kinds: {type:'inKind', kind} matches region.kind, region.tags, or a kind group:
//   'sea' = water/sea/ocean/lake/boat/ship regions (a ship lies on the sea), 'land' = every other region.

export const KNOWN_TYPES = ['on', 'only', 'beside', 'in', 'notIn', 'inKind', 'corner', 'edge', 'row', 'col', 'dir',
  'sameRow', 'sameCol', 'with', 'alone', 'same', 'differ', 'emptyRow', 'emptyCol', 'emptyAreas', 'diffAreas', 'offset', 'company', 'gender', 'isRole',
  'isVictim', 'sharedBeside', 'besideArea', 'count', 'wall', 'diagonal', 'any', 'all', 'not'];

// One vocabulary for vessels (drawn as a hull, and "at sea") and for water areas, whatever word a scan uses.
export const BOAT_KINDS = ['boat', 'ship', 'frigate', 'rowboat', 'yacht', 'galleon', 'canoe', 'schip', 'boot', 'sloep', 'fregat', 'kano', 'jacht'];
const SEA_KINDS = ['sea', 'water', 'ocean', 'lake', 'river', 'zee', 'meer', 'rivier', 'oceaan', 'raft', 'vlot', ...BOAT_KINDS];

const normCache = new Map();
const norm = (s) => {
  if (typeof s !== 'string') return String(s ?? '').trim().toLowerCase();
  let v = normCache.get(s);
  if (v === undefined) { v = s.trim().toLowerCase(); if (normCache.size < 5000) normCache.set(s, v); }
  return v;
};

export function cellAt(p, r, c) {
  return p.cells[r][c];
}

function objectOf(p, cell) {
  if (!cell.oid) return null;
  return (p.objects || []).find((o) => o.id === cell.oid) || null;
}

function regionOf(p, cell) {
  return p.regions.find((x) => x.id === cell.r) || null;
}

function regionIsKind(p, reg, kind) {
  if (!reg) return false;
  const k = norm(kind);
  const kinds = [norm(reg.kind), ...(reg.tags || []).map(norm)];
  if (kinds.includes(k)) return true;
  const sea = kinds.some((x) => SEA_KINDS.includes(x));
  if (k === 'sea' || k === 'zee' || k === 'at sea') return sea;
  if (k === 'land' || k === 'shore' || k === 'ashore') return !sea;
  return false;
}

// Memoised per puzzle object: the solver asks the same questions millions of times.
const matchCache = new WeakMap();
function cellMatches(p, r, c, what) {
  let cache = matchCache.get(p);
  if (!cache) matchCache.set(p, (cache = new Map()));
  let grid = cache.get(what);
  if (!grid) cache.set(what, (grid = new Int8Array(p.rows * p.cols)));
  const idx = r * p.cols + c;
  if (!grid[idx]) grid[idx] = cellMatchesRaw(p, r, c, what) ? 1 : 2;
  return grid[idx] === 1;
}

function cellMatchesRaw(p, r, c, what) {
  let w = norm(what);
  const syn = p.synonyms && Object.entries(p.synonyms).find(([k]) => norm(k) === w);
  if (syn) w = norm(syn[1]);
  const cell = cellAt(p, r, c);
  // A word that names objects on this board means those objects, not ground that happens to share the name: with
  // rocks on the board, "next to a rock" is next to a rock, not next to rocky ground.
  if (!boardObjectTypes(p).has(w)) {
    if (norm(cell.t) === w) return true;
    if (regionIsKind(p, regionOf(p, cell), w)) return true;
  }
  if (cell.o && norm(cell.o) === w) return true;
  const obj = objectOf(p, cell);
  if (obj && (norm(obj.id) === w || norm(obj.label) === w || norm(obj.type) === w)) return true;
  // marked squares (task squares, Anubis/Ra squares…): standing on the square is standing on the mark
  for (const id of cell.marks || []) {
    const o = p.objects.find((x) => x.id === id);
    if (o && !o.between && objectIs(p, o, w)) return true;
  }
  return false;
}

const objectTypes = new WeakMap();
function boardObjectTypes(p) {
  let set = objectTypes.get(p);
  if (!set) objectTypes.set(p, (set = new Set((p.objects || []).filter((o) => !o.between).map((o) => norm(o.type)).filter(Boolean))));
  return set;
}

function objectIs(p, o, what) {
  let w = norm(what);
  const syn = p.synonyms && Object.entries(p.synonyms).find(([k]) => norm(k) === w);
  if (syn) w = norm(syn[1]);
  return norm(o.id) === w || norm(o.label) === w || norm(o.type) === w;
}

// Resolve a region reference (id or name) to a region id given a name mapping
// { regionId: assignedName } for regions whose names are unknown in the puzzle.
// (the solver asks this very often: an index per puzzle avoids walking every region each time)
const regionIndex = new WeakMap();
export function resolveRegion(p, ref, mapping) {
  let idx = regionIndex.get(p.regions);
  if (!idx) {
    const fixed = new Map();
    const unknown = [];
    p.regions.forEach((reg, at) => {
      if (!fixed.has(norm(reg.id))) fixed.set(norm(reg.id), at);
      if (reg.name) { if (!fixed.has(norm(reg.name))) fixed.set(norm(reg.name), at); } else unknown.push(at);
    });
    idx = { fixed, unknown };
    regionIndex.set(p.regions, idx);
  }
  const w = norm(ref);
  let best = idx.fixed.has(w) ? idx.fixed.get(w) : Infinity;
  // an unnamed region earlier in the list wins when its assigned name matches
  if (mapping) for (const at of idx.unknown) {
    if (at >= best) break;
    const name = mapping[p.regions[at].id];
    if (name && norm(name) === w) { best = at; break; }
  }
  return best === Infinity ? null : p.regions[best].id;
}

const DIRS = {
  north: [-1, 0], south: [1, 0], east: [0, 1], west: [0, -1],
  northeast: [-1, 1], northwest: [-1, -1], southeast: [1, 1], southwest: [1, -1],
};

// {any:[{all:[{row},{col}]}, ...]} is a plain list of squares: remember it as a set (null if it is anything else)
const squareLists = new WeakMap();
function squareList(k) {
  let v = squareLists.get(k);
  if (v === undefined) {
    v = null;
    const of = k.of || [];
    if (of.length > 2 && of.every((x) => x && x.type === 'all' && Array.isArray(x.of) && x.of.length === 2
      && x.of.some((y) => y && y.type === 'row' && Number.isFinite(y.n)) && x.of.some((y) => y && y.type === 'col' && Number.isFinite(y.n)))) {
      v = new Set(of.map((x) => {
        const rr = x.of.find((y) => y.type === 'row').n - 1;
        const cc = x.of.find((y) => y.type === 'col').n - 1;
        return rr * 1000 + cc;
      }));
    }
    squareLists.set(k, v);
  }
  return v;
}

function dirOk(dir, from, to) {
  const d = DIRS[norm(dir).replace(/[\s_-]/g, '')];
  if (!d) return false;
  // "from is <dir> of to": e.g. north => from.row < to.row
  const okR = d[0] === 0 ? true : d[0] < 0 ? from[0] < to[0] : from[0] > to[0];
  const okC = d[1] === 0 ? true : d[1] < 0 ? from[1] < to[1] : from[1] > to[1];
  return okR && okC;
}

function neighbors(p, r, c) {
  const out = [];
  for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
    const rr = r + dr;
    const cc = c + dc;
    if (rr >= 0 && cc >= 0 && rr < p.rows && cc < p.cols) out.push([rr, cc]);
  }
  return out;
}

// Three kinds of roles: hidden (who holds it is a fact to deduce, kept in the mapping), visible ("members": known
// from the page, e.g. the colour of a name plate) and derived ("test": held exactly by whoever satisfies the test,
// e.g. a task that goes with special squares). An unplaced suspect may still hold a derived role (optimistic).
const roleDefs = new WeakMap();
function roleDef(p, role) {
  let m = roleDefs.get(p);
  if (!m) { m = new Map((p.roles || []).map((r) => [norm(r.id), r])); roleDefs.set(p, m); }
  return m.get(norm(role));
}
export const isHiddenRole = (r) => !r.members && !r.test;
function hasRole(p, mapping, role, i, pos) {
  const def = roleDef(p, role);
  if (def && def.members) {
    const s = p.suspects[i];
    return def.members.some((x) => norm(x) === norm(s.name) || norm(x) === norm(s.id));
  }
  if (def && def.test) return !pos || !pos[i] || evalConstraint(p, def.test, i, pos, mapping);
  const key = '@' + norm(role);
  // a search shortcut may leave a hidden role open for people not placed yet: they might still hold it
  if (mapping && mapping.__dec && !mapping.__dec.has(i) && mapping.__open[key] > 0) return true;
  const v = mapping && mapping[key];
  return Array.isArray(v) ? v.includes(i) : v === i;
}
// Clues that say the same for every person, whoever holds them (page rules are copied to everyone):
//   any(X, count(min 1, X))                         somebody (me included) is X
//   any(not X, count(n 0, X))                       at most one person is X
//   any(all(X, count(n k-1, X)), all(not X, count(n k, X)))   exactly k people are X
// with X not about @self. Returns a key (the same for equal clues) or null.
const existsKeys = new WeakMap();
const isCount = (b, x) => b && b.type === 'count' && !b.role && b.test && JSON.stringify(b.test) === x;
function existsKey(k) {
  let v = existsKeys.get(k);
  if (v === undefined) {
    v = null;
    const of = k.of || [];
    if (k.type === 'any' && of.length === 2) {
      for (const [a, b] of [[of[0], of[1]], [of[1], of[0]]]) {
        if (!a || !b) continue;
        // somebody is X
        let x = JSON.stringify(a);
        if (isCount(b, x) && b.min === 1 && b.n == null && b.max == null && !x.includes('@self')) { v = 'some:' + x; break; }
        // at most one is X
        if (a.type === 'not' && a.of) {
          x = JSON.stringify(a.of);
          if (isCount(b, x) && b.n === 0 && b.min == null && b.max == null && !x.includes('@self')) { v = 'one:' + x; break; }
        }
        // exactly k are X
        if (a.type === 'all' && b.type === 'all' && a.of?.length === 2 && b.of?.length === 2) {
          const [ax, ac] = a.of;
          const [bn, bc] = b.of;
          x = JSON.stringify(ax);
          if (!x.includes('@self') && bn?.type === 'not' && JSON.stringify(bn.of) === x && isCount(ac, x) && isCount(bc, x)
            && ac.n != null && bc.n === ac.n + 1 && ac.min == null && bc.min == null) { v = 'exactly' + bc.n + ':' + x; break; }
        }
      }
    }
    existsKeys.set(k, v);
  }
  return v;
}
// set while one placement is being checked (pos doesn't change meanwhile)
let checkMemo = null;
const roleTests = new WeakMap();
function testsRole(k) {
  let v = roleTests.get(k);
  if (v === undefined) { v = JSON.stringify(k).includes('"isRole"'); roleTests.set(k, v); }
  return v;
}
const roleKnown = (v) => Number.isInteger(v) || Array.isArray(v);

function personIndex(p, name, mapping) {
  const w = norm(name);
  if (w.startsWith('@')) return mapping && Number.isInteger(mapping[w]) ? mapping[w] : -1;
  return p.suspects.findIndex((s) => norm(s.name) === w || norm(s.id) === w);
}

// Does constraint `k` need other people's positions?
const relCache = new WeakMap();
export function isRelational(k) {
  if (!k) return false;
  if (typeof k !== 'object') return false;
  let v = relCache.get(k);
  if (v === undefined) { v = isRelationalRaw(k); relCache.set(k, v); }
  return v;
}
function isRelationalRaw(k) {
  if (k.person || (k.type === 'besideArea' && k.empty)) return true;
  if ((k.type === 'sameRow' || k.type === 'sameCol') && k.what) return false;
  if (['only', 'alone', 'with', 'sameRow', 'sameCol', 'same', 'differ', 'emptyRow', 'emptyCol', 'emptyAreas', 'diffAreas', 'offset', 'company', 'count'].includes(k.type)) return true;
  if (k.test && isRelational(k.test)) return true;
  if (k.type === 'any' || k.type === 'all') return (k.of || []).some(isRelational);
  if (k.type === 'not') return isRelational(k.of);
  return false;
}

export function usesRegionNames(p, k) {
  if (!k) return false;
  if (k.type === 'in' || k.type === 'notIn' || (k.type === 'besideArea' && k.region != null)) {
    return !p.regions.some((reg) => norm(reg.id) === norm(k.region) || (reg.name && norm(reg.name) === norm(k.region)));
  }
  if (k.type === 'any' || k.type === 'all') return (k.of || []).some((x) => usesRegionNames(p, x));
  if (k.type === 'not') return usesRegionNames(p, k.of);
  // ("somebody on De Slang was above her", "the two of them or neither were in the store cave")
  return !!k.test && usesRegionNames(p, k.test);
}

// Can constraint k be judged exactly with the current partial placement? (Everyone it refers to is placed.)
// `others`: it will also be evaluated for other suspects (as inside 'only'), so everybody must be placed.
function decided(p, k, pos, mapping, others = false) {
  // with a hidden role left open, "has the role" is unknown for anyone placed but not yet decided
  if (mapping && mapping.__dec && testsRole(k) && pos.some((q, j) => q && !mapping.__dec.has(j))) return false;
  if (!isRelational(k)) return true;
  if (others) return pos.every(Boolean);
  const needAll = (x) => {
    if (!x) return false;
    if (['only', 'alone', 'company', 'emptyRow', 'emptyCol', 'emptyAreas', 'diffAreas', 'count', 'besideArea'].includes(x.type)) return true;
    if (x.test && needAll(x.test)) return true;
    return (Array.isArray(x.of) ? x.of : x.of ? [x.of] : []).some(needAll);
  };
  if (needAll(k)) return pos.every(Boolean);
  const refs = [];
  const walk = (x) => {
    if (!x) return;
    if (x.person) refs.push(personIndex(p, x.person, mapping));
    if (x.test) walk(x.test);
    (Array.isArray(x.of) ? x.of : x.of ? [x.of] : []).forEach(walk);
  };
  walk(k);
  return refs.every((j) => j < 0 || pos[j]);
}

// The different things of this kind beside a square, in its own area (a long table counts once).
function thingsBeside(p, r, c, what) {
  const cell = cellAt(p, r, c);
  return new Set(neighbors(p, r, c).filter(([rr, cc]) => {
    const n = cellAt(p, rr, cc);
    return n.r === cell.r && !(cell.oid && n.oid === cell.oid) && cellMatches(p, rr, cc, what);
  }).map(([rr, cc]) => cellAt(p, rr, cc).oid ?? `${rr},${cc}`));
}

// pos: array of [r,c] or null per suspect. Unknown (null) positions make relational checks pass (optimistic).
export function evalConstraint(p, k, i, pos, mapping) {
  const me = pos[i];
  if (!me) return true;
  const [r, c] = me;
  const cell = cellAt(p, r, c);
  switch (k.type) {
    case 'on':
      return cellMatches(p, r, c, k.what);
    case 'only': {
      if (k.test) {
        if (!evalConstraint(p, k.test, i, pos, mapping)) return false;
        if (!decided(p, k.test, pos, mapping, true)) return true; // can't decide "nobody else" yet
        return pos.every((q, j) => j === i || !q || !evalConstraint(p, k.test, j, pos, mapping));
      }
      if (!cellMatches(p, r, c, k.what)) return false;
      return pos.every((q, j) => j === i || !q || !cellMatches(p, q[0], q[1], k.what));
    }
    case 'beside': {
      if (k.person) {
        const j = personIndex(p, k.person, mapping);
        if (j < 0) return false;
        const q = pos[j];
        if (!q) return true;
        return Math.abs(q[0] - r) + Math.abs(q[1] - c) === 1 && cellAt(p, q[0], q[1]).r === cell.r;
      }
      // a thing on the crossing of four squares (a cat) is beside all four of them
      if (cell.marks && cell.marks.some((id) => { const o = p.objects.find((x) => x.id === id); return o && o.between && objectIs(p, o, k.what); })) return true;
      const near = neighbors(p, r, c).filter(([rr, cc]) => {
        const n = cellAt(p, rr, cc);
        if (n.r !== cell.r) return false;
        if (cell.oid && n.oid === cell.oid) return false; // part of the object I'm standing on
        // dir: on which side of the thing I am ("just left of a bed" = west; a list = one of these sides)
        if (k.dir && ![].concat(k.dir).some((d) => dirOk(d, me, [rr, cc]))) return false;
        return cellMatches(p, rr, cc, k.what);
      });
      if (k.n == null && k.min == null) return near.length > 0;
      // "beside exactly two statues": count the different things, not the squares (a long table counts once)
      const things = new Set(near.map(([rr, cc]) => cellAt(p, rr, cc).oid ?? `${rr},${cc}`)).size;
      return (k.n == null || things === k.n) && (k.min == null || things >= k.min);
    }
    case 'in': {
      const id = resolveRegion(p, k.region, mapping);
      return id !== null && cell.r === id;
    }
    case 'notIn': {
      const id = resolveRegion(p, k.region, mapping);
      return id === null || cell.r !== id;
    }
    case 'inKind':
      return regionIsKind(p, regionOf(p, cell), k.kind);
    case 'same':
    case 'differ': {
      const j = personIndex(p, k.person, mapping);
      if (j < 0 || !k.test) return false;
      if (!pos[j]) return true;
      if (!decided(p, k.test, pos, mapping)) return true;
      const a = evalConstraint(p, k.test, i, pos, mapping);
      const b = evalConstraint(p, k.test, j, pos, mapping);
      return k.type === 'same' ? a === b : a !== b;
    }
    case 'offset': {
      const j = personIndex(p, k.person, mapping);
      if (j < 0) return false;
      if (!pos[j]) return true;
      return (k.dr == null || r - pos[j][0] === k.dr) && (k.dc == null || c - pos[j][1] === k.dc);
    }
    case 'company': {
      let placed = 0;
      let unknown = 0;
      for (let j = 0; j < pos.length; j++) {
        if (j === i) continue;
        if (!pos[j]) { unknown++; continue; }
        if (cellAt(p, pos[j][0], pos[j][1]).r !== cell.r) continue;
        if (k.gender && norm(p.suspects[j].gender) !== norm(k.gender)) return false;
        placed++;
      }
      return unknown ? placed <= k.n : placed === k.n;
    }
    case 'gender':
      return norm(p.suspects[i].gender) === norm(k.is);
    case 'isVictim':
      return !!p.suspects[i].victim;
    case 'isRole':
      return hasRole(p, mapping, k.role, i, pos);
    case 'count': {
      // With people still unplaced, count who certainly fits and who still might: the count fails as soon as even
      // the most hopeful outcome can't reach it (or too many already fit). That prunes the search early instead of
      // only judging complete placements, which on some puzzles made the solver run for minutes.
      const sub = { ...mapping, '@self': i };
      let sure = 0;
      let maybe = 0;
      for (let j = 0; j < pos.length; j++) {
        if (j === i || (k.role && !hasRole(p, mapping, k.role, j, pos))) continue;
        if (!pos[j]) {
          // during a search: only a person who still has a free square where the test holds might make it true
          if (k.test && domHint && domHint[j] && !mightFit(p, k.test, j, pos, sub)) continue;
          maybe++;
          continue;
        }
        // a placed person whose hidden role is still open (search shortcut) can only be a "maybe"
        if (k.role && mapping && mapping.__dec && !mapping.__dec.has(j)) {
          if (!k.test || evalConstraint(p, k.test, j, pos, sub)) maybe++;
          continue;
        }
        if (!k.test) { sure++; continue; }
        // relational checks are optimistic, so "false" is final; "true" only counts as sure once it is decided
        if (!evalConstraint(p, k.test, j, pos, sub)) continue;
        if (decided(p, k.test, pos, sub)) sure++;
        else maybe++;
      }
      return (k.n == null || (sure <= k.n && sure + maybe >= k.n))
        && (k.min == null || sure + maybe >= k.min)
        && (k.max == null || sure <= k.max);
    }
    case 'emptyAreas': {
      // (people not placed yet may each still fill one more area)
      // regions: only these areas count ("exactly two empty fitting rooms")
      const among = k.regions && new Set(k.regions.map((x) => resolveRegion(p, x, mapping)));
      const used = new Set(pos.filter(Boolean).map((q) => cellAt(p, ...q).r).filter((x) => !among || among.has(x))).size;
      const most = (among ? among.size : p.regions.length) - used;
      const least = Math.max(0, most - pos.filter((q) => !q).length);
      return (k.n == null || (k.n >= least && k.n <= most)) && (k.min == null || most >= k.min) && (k.max == null || least <= k.max);
    }
    case 'diffAreas': {
      // no two of these areas hold the same number of people (people not placed yet can still make up a difference)
      const count = new Map((k.regions || p.regions.map((x) => x.id)).map((x) => [resolveRegion(p, x, mapping), 0]));
      let free = 0;
      for (const q of pos) {
        const reg = q ? cellAt(p, ...q).r : null;
        if (!q) free++; else if (count.has(reg)) count.set(reg, count.get(reg) + 1);
      }
      let last = -1;
      for (const n of [...count.values()].sort((a, b) => a - b)) { last = Math.max(n, last + 1); free -= last - n; }
      return free >= 0;
    }
    case 'sharedBeside': {
      const j = personIndex(p, k.person, mapping);
      if (j < 0 || j === i) return false;
      const mine = thingsBeside(p, r, c, k.what);
      return mine.size > 0 && (!pos[j] || [...thingsBeside(p, ...pos[j], k.what)].some((x) => mine.has(x)));
    }
    case 'besideArea': {
      // on the other side of a wall of my square: this area, or (empty) an area with nobody in it
      const id = k.region != null ? resolveRegion(p, k.region, mapping) : null;
      return neighbors(p, r, c).some(([rr, cc]) => {
        const n = cellAt(p, rr, cc);
        return !n.hole && n.r !== cell.r && (id === null || n.r === id) && (!k.empty || !pos.some((q) => q && cellAt(p, ...q).r === n.r));
      });
    }
    case 'emptyRow':
      return pos.every((q) => !q || q[0] !== k.n - 1);
    case 'emptyCol':
      return pos.every((q) => !q || q[1] !== k.n - 1);
    case 'wall':
      // touches a wall: the outer edge of the grid or a thick wall between two areas
      return r === 0 || c === 0 || r === p.rows - 1 || c === p.cols - 1 || neighbors(p, r, c).some(([rr, cc]) => cellAt(p, rr, cc).r !== cell.r);
    case 'corner': {
      // a corner of the grid, or with of:'area' a corner of the person's area ("where two borders of an area meet"):
      // a wall above or below AND left or right of the square (the grid edge counts as a wall)
      if (k.of !== 'area') {
        // (in a grid that isn't a rectangle a left-out square counts as outside the grid)
        const out = (dr, dc) => { const rr = r + dr; const cc = c + dc; return rr < 0 || cc < 0 || rr >= p.rows || cc >= p.cols || !!cellAt(p, rr, cc).hole; };
        return (out(-1, 0) || out(1, 0)) && (out(0, -1) || out(0, 1));
      }
      const wallAt = (dr, dc) => { const rr = r + dr; const cc = c + dc; return rr < 0 || cc < 0 || rr >= p.rows || cc >= p.cols || cellAt(p, rr, cc).r !== cell.r; };
      return (wallAt(-1, 0) || wallAt(1, 0)) && (wallAt(0, -1) || wallAt(0, 1));
    }
    case 'diagonal': {
      const j = personIndex(p, k.person, mapping);
      if (j < 0) return false;
      if (!pos[j]) return true;
      return j !== i && Math.abs(pos[j][0] - r) === Math.abs(pos[j][1] - c);
    }
    case 'edge':
      // the outer edge of the grid; in a grid that isn't a rectangle also the squares beside a left-out square
      return r === 0 || c === 0 || r === p.rows - 1 || c === p.cols - 1 || neighbors(p, r, c).some(([rr, cc]) => cellAt(p, rr, cc).hole);
    case 'row':
      return r === k.n - 1;
    case 'col':
      return c === k.n - 1;
    case 'dir': {
      if (k.person) {
        const j = personIndex(p, k.person, mapping);
        if (j < 0) return false;
        if (!pos[j]) return true;
        return dirOk(k.dir, me, pos[j]);
      }
      // relative to any cell matching `what`
      for (let rr = 0; rr < p.rows; rr++)
        for (let cc = 0; cc < p.cols; cc++)
          if (cellMatches(p, rr, cc, k.what) && dirOk(k.dir, me, [rr, cc])) return true;
      return false;
    }
    case 'sameRow':
    case 'sameCol': {
      if (!k.person && k.what) {
        // an object somewhere in my row / column
        for (let i = 0; i < (k.type === 'sameRow' ? p.cols : p.rows); i++) {
          const [rr, cc] = k.type === 'sameRow' ? [r, i] : [i, c];
          // area: 'same' = in my own area, 'other' = in another one ("a tv in his column, but in a different room")
          if (k.area && (cellAt(p, rr, cc).r === cell.r) !== (k.area === 'same')) continue;
          if (cellMatches(p, rr, cc, k.what)) return true;
        }
        return false;
      }
      const j = personIndex(p, k.person, mapping);
      if (j < 0) return false;
      if (!pos[j]) return true;
      return k.type === 'sameRow' ? pos[j][0] === r : pos[j][1] === c;
    }
    case 'with': {
      const j = personIndex(p, k.person, mapping);
      if (j < 0) return false;
      if (!pos[j]) return true;
      return cellAt(p, pos[j][0], pos[j][1]).r === cell.r;
    }
    case 'alone':
      return pos.every((q, j) => j === i || !q || cellAt(p, q[0], q[1]).r !== cell.r);
    case 'any': {
      // a list of squares ("any of: row 3 and column 5, ...") is looked up instead of tried one by one
      const sq = squareList(k);
      if (sq) return sq.has(r * 1000 + c);
      // "I or someone else is in the kitchen" (= the kitchen is not empty) is the same for every person: during one
      // check of a placement it is worked out once, not once per person whose clue (or page rule) holds it
      const ex = checkMemo && existsKey(k);
      if (ex) {
        let v = checkMemo.get(ex);
        if (v === undefined) { v = (k.of || []).some((x) => evalConstraint(p, x, i, pos, mapping)); checkMemo.set(ex, v); }
        return v;
      }
      return (k.of || []).some((x) => evalConstraint(p, x, i, pos, mapping));
    }
    case 'all':
      return (k.of || []).every((x) => evalConstraint(p, x, i, pos, mapping));
    case 'not':
      // Unplaced people make relational checks optimistic, so a negation can only be judged once everyone is placed.
      if (!decided(p, k.of, pos, mapping)) return true;
      return !evalConstraint(p, k.of, i, pos, mapping);
    default:
      return true; // unknown constraint types never block (normalizePuzzle reports them)
  }
}

function victimOk(p, pos) {
  const v = p.suspects.findIndex((s) => s.victim);
  if (v < 0 || !pos[v]) return true;
  const reg = cellAt(p, pos[v][0], pos[v][1]).r;
  const n = pos.filter((q) => q && cellAt(p, q[0], q[1]).r === reg).length;
  return n === 2;
}

export function murdererOf(p, pos) {
  const v = p.suspects.findIndex((s) => s.victim);
  if (v < 0 || !pos[v]) return -1;
  const reg = cellAt(p, pos[v][0], pos[v][1]).r;
  return pos.findIndex((q, j) => j !== v && q && cellAt(p, q[0], q[1]).r === reg);
}

// Full check of a complete (or partial) placement. Returns list of problems.
export function checkPlacement(p, pos, mapping) {
  const missing = (p.roles || []).filter((role) => isHiddenRole(role) && (!mapping || !roleKnown(mapping['@' + norm(role.id)])));
  if (missing.length) {
    let best = null;
    for (const m of nameMappings({ ...p, regions: [], unknownNames: [], roles: missing })) {
      const probs = checkPlacement(p, pos, { ...(mapping || {}), ...m });
      if (!best || probs.length < best.length) best = probs;
      if (!best.length) break;
    }
    return best;
  }
  const problems = [];
  const rows = new Map();
  const cols = new Map();
  pos.forEach((q, i) => {
    if (!q) return;
    if (!cellAt(p, q[0], q[1]).occ) problems.push({ i, why: 'occupiable' });
    if (rows.has(q[0])) problems.push({ i, why: 'row' });
    if (cols.has(q[1])) problems.push({ i, why: 'col' });
    rows.set(q[0], i);
    cols.set(q[1], i);
  });
  p.suspects.forEach((s, i) => {
    for (const k of s.constraints || []) {
      if (!evalConstraint(p, k, i, pos, mapping)) problems.push({ i, why: 'clue', k });
    }
  });
  if (!victimOk(p, pos)) problems.push({ i: p.suspects.findIndex((s) => s.victim), why: 'victim' });
  return problems;
}

export function nameMappings(p) {
  let out = regionNameMappings(p);
  for (const role of (p.roles || []).filter(isHiddenRole)) {
    const key = '@' + norm(role.id);
    const who = p.suspects.map((s, i) => i).filter((i) => (!role.gender || norm(p.suspects[i].gender) === norm(role.gender))
      && (!role.among?.length || role.among.some((x) => norm(x) === norm(p.suspects[i].name))));
    const k = Math.max(1, role.count || 1);
    if (k === 1) out = out.flatMap((m) => who.map((i) => ({ ...m, [key]: i })));
    else {
      const sets = [];
      const pick = (start, cur) => {
        if (cur.length === k) { sets.push(cur.slice()); return; }
        for (let x = start; x < who.length; x++) { cur.push(who[x]); pick(x + 1, cur); cur.pop(); }
      };
      pick(0, []);
      out = out.flatMap((m) => sets.map((set) => ({ ...m, [key]: set })));
    }
  }
  return out;
}

function regionNameMappings(p) {
  const unknownRegions = p.regions.filter((r) => !r.name).map((r) => r.id);
  const names = p.unknownNames || [];
  if (!unknownRegions.length || !names.length) return [{}];
  // assign names to unknown regions (names.length may equal or exceed region count)
  const out = [];
  const pick = (k, used, cur) => {
    if (k === unknownRegions.length) { out.push({ ...cur }); return; }
    names.forEach((nm) => {
      if (used.has(nm)) return;
      used.add(nm); cur[unknownRegions[k]] = nm;
      pick(k + 1, used, cur);
      used.delete(nm); delete cur[unknownRegions[k]];
    });
  };
  pick(0, new Set(), {});
  return out;
}

// Solve. Returns { solutions: [{pos, mapping}], truncated }
// The squares each unplaced person still has at the current search node (set by solve, null elsewhere): lets a
// "count" nested inside other clues ("someone stood beside every kind of object") see that nobody left can still
// make it true, instead of hoping on every unplaced person until the very end.
let domHint = null;
// per search: tests that only look at the square itself (beside a cow, on a chair) give a fixed answer per square
let fitCache = null;
const squareOnly = new WeakMap();
const domSets = new WeakMap();
function mightFit(p, test, j, pos, sub) {
  // tries squares for j: the placement memo of the running check doesn't hold for those
  const memo = checkMemo;
  checkMemo = null;
  try { return mightFitInner(p, test, j, pos, sub); } finally { checkMemo = memo; }
}
// Does test depend only on the person's own square and the "@self" person's square?
const selfOnlyCache = new WeakMap();
function selfOnly(p, test) {
  let v = selfOnlyCache.get(test);
  if (v !== undefined) return v;
  const ok = (x) => {
    if (!x || typeof x !== 'object') return true;
    if (['only', 'alone', 'company', 'count', 'emptyRow', 'emptyCol', 'emptyAreas', 'diffAreas', 'same', 'differ'].includes(x.type)) return false;
    if (x.type === 'besideArea' && x.empty) return false;
    if (typeof x.person === 'string' && norm(x.person) !== '@self') return false;
    if (x.type === 'isRole') { const d = roleDef(p, x.role); if (!d || !d.members) return false; }
    if (['in', 'notIn', 'besideArea'].includes(x.type) && usesRegionNames(p, x)) return false;
    if (x.test && !ok(x.test)) return false;
    return (Array.isArray(x.of) ? x.of : x.of ? [x.of] : []).every(ok);
  };
  v = ok(test);
  selfOnlyCache.set(test, v);
  return v;
}
function mightFitInner(p, test, j, pos, sub) {
  const free = (y) => { for (const q of pos) if (q && (q[0] === y[0] || q[1] === y[1])) return false; return true; };
  let plain = squareOnly.get(test);
  if (plain === undefined) {
    plain = !isRelational(test) && !JSON.stringify(test).includes('"isRole"') && !usesRegionNames(p, test);
    squareOnly.set(test, plain);
  }
  const saved = domHint;
  if (plain && fitCache) {
    // the squares where this test holds for j, worked out once per search; then: is one of them still open to j?
    let perTest = fitCache.get(test);
    if (!perTest) { perTest = new Map(); fitCache.set(test, perTest); }
    let fit = perTest.get(j);
    if (!fit) {
      fit = [];
      domHint = null;
      try {
        for (let r = 0; r < p.rows; r++) for (let c = 0; c < p.cols; c++) {
          if (!p.cells[r][c].occ) continue;
          const y = [r, c];
          const keep = pos[j];
          pos[j] = y;
          if (evalConstraint(p, test, j, pos, sub)) fit.push(y);
          pos[j] = keep;
        }
      } finally { domHint = saved; }
      perTest.set(j, fit);
    }
    // the squares of j's domain (fixed for this search node) where the test holds, filtered once per node
    let byTest = domSets.get(saved[j]);
    if (!byTest) { byTest = new Map(); domSets.set(saved[j], byTest); }
    let inter = byTest.get(test);
    if (!inter) {
      const ok = new Set(fit.map((y) => y[0] * p.cols + y[1]));
      inter = saved[j].filter((y) => ok.has(y[0] * p.cols + y[1]));
      byTest.set(test, inter);
    }
    return inter.some(free);
  }
  // a test that only looks at j's square and the clue owner's ("beside @self", "in the same area as @self", visible
  // roles): per node and owner square, the squares of j's domain where it holds are worked out once
  const owner = sub && sub['@self'];
  if (fitCache && Number.isInteger(owner) && pos[owner] && selfOnly(p, test)) {
    let byTest = domSets.get(saved[j]);
    if (!byTest) { byTest = new Map(); domSets.set(saved[j], byTest); }
    let perOwner = byTest.get(test);
    if (!perOwner) { perOwner = new Map(); byTest.set(test, perOwner); }
    const ok = pos[owner][0] * p.cols + pos[owner][1];
    let inter = perOwner.get(ok);
    if (!inter) {
      domHint = null;
      const only = Array(pos.length).fill(null);
      only[owner] = pos[owner];
      try {
        inter = saved[j].filter((y) => { only[j] = y; return evalConstraint(p, test, j, only, sub); });
      } finally { domHint = saved; }
      perOwner.set(ok, inter);
    }
    return inter.some(free);
  }
  domHint = null; // judge the person's own squares optimistically: no nested look-ahead
  try {
    return saved[j].some((y) => {
      if (!free(y)) return false;
      pos[j] = y;
      const t = evalConstraint(p, test, j, pos, sub);
      pos[j] = null;
      return t;
    });
  } finally { domHint = saved; }
}

// `until` (a Date.now() time): give up then; the result says aborted: true (what was found so far is not complete)
export function solve(p, { limit = 50, until = 0 } = {}) {
  fitCache = new Map();
  try { return solveInner(p, limit, until); } finally { fitCache = null; domHint = null; }
}

function solveInner(p, limit, until = 0) {
  let aborted = false;
  const n = p.suspects.length;
  const solutions = [];
  const mappings = nameMappings(p);
  const M = mappings.length;
  const occCells = [];
  for (let r = 0; r < p.rows; r++)
    for (let c = 0; c < p.cols; c++) if (p.cells[r][c].occ) occCells.push([r, c]);
  const C = p.cols;
  const keyOf = (cell) => cell[0] * C + cell[1];

  // One search for all hidden facts at once (who holds a role, what an unnamed area is called): every node keeps the
  // list of mappings that still fit the people placed so far, and a square stays possible while any of them allows
  // it. Searching once per mapping repeated almost the same search dozens of times (2 bandits among 12 = 66 times).
  // Every clue is checked with only this person placed: relational checks are optimistic about people not yet
  // placed, so this is safe, and it already applies the person's own part of them ("the only one beside a horse"
  // must stand beside a horse) before the search starts.
  const unaryOk = mappings.map((mapping) => p.suspects.map((s, i) => {
    const unary = s.constraints || [];
    const set = new Set();
    for (const cell of occCells) {
      const pos = Array(n).fill(null);
      pos[i] = cell;
      if (unary.every((k) => evalConstraint(p, k, i, pos, mapping))) set.add(keyOf(cell));
    }
    return set;
  }));
  const cand = p.suspects.map((s, i) => occCells.filter((cell) => unaryOk.some((u) => u[i].has(keyOf(cell)))));
  const rel = p.suspects.map((s) => (s.constraints || []).filter(isRelational));
  const pos = Array(n).fill(null);
  const usedR = new Set();
  const usedC = new Set();
  const placed = [];
  // A clue that points at a hidden person ("six rows below the bandit") is a strong, concrete clue once that person
  // is known, but nearly useless while it could be anyone: search separately per value of such facts. Facts that
  // clues only test ("one of the bandits stood right of Kate", unknown area names) are kept open in one search.
  const pointed = new Set();
  const walk = (x) => {
    if (!x || typeof x !== 'object') return;
    if (typeof x.person === 'string' && x.person.startsWith('@') && norm(x.person) !== '@self') pointed.add(norm(x.person));
    for (const v of Object.values(x)) if (typeof v === 'object') walk(v);
  };
  p.suspects.forEach((sp) => (sp.constraints || []).forEach(walk));
  // does placing i on cell fit mapping m (with everyone placed so far)?
  // Clues that don't depend on any hidden fact are checked once per square; only the rest per mapping.
  // (visible and derived roles are no hidden fact: only clues about hidden roles depend on the mapping)
  const hiddenRoles = (p.roles || []).filter(isHiddenRole).map((r) => norm(r.id));
  const hidden = (k) => {
    const s = JSON.stringify(k).toLowerCase();
    return /"@(?!self")/.test(s) || hiddenRoles.some((id) => s.includes(`"role":${JSON.stringify(id)}`)) || usesRegionNames(p, k);
  };
  const relFixed = rel.map((list) => list.filter((k) => !hidden(k)));
  const relHidden = rel.map((list) => list.filter(hidden));
  const anyHidden = relHidden.some((l) => l.length);
  const check = (i, cell, lists, mapping) => {
    pos[i] = cell;
    checkMemo = new Map();
    let ok = true;
    for (const k of lists[i]) if (ok && !evalConstraint(p, k, i, pos, mapping)) ok = false;
    for (let e = 0; ok && e < placed.length; e++) {
      const j = placed[e];
      for (const k of lists[j]) if (!evalConstraint(p, k, j, pos, mapping)) { ok = false; break; }
    }
    checkMemo = null;
    pos[i] = null;
    return ok;
  };
  const fitsFixed = (i, cell, live) => {
    pos[i] = cell;
    const ok = victimOkPartial(p, pos);
    pos[i] = null;
    return ok && check(i, cell, relFixed, mappings[live[0]]);
  };
  // Hidden roles held by several people (3 bandits among 12 = 220 ways) made every square be tried once per way.
  // For the people already placed (and the one being placed) the role is known; for everyone else it is left open
  // (optimistic). Ways that agree on the placed people then give the same answer, so it is worked out once per node.
  const projRoles = (p.roles || []).filter(isHiddenRole).map((r) => '@' + norm(r.id)).filter((key) => !pointed.has(key));
  const roleCount = Object.fromEntries((p.roles || []).filter(isHiddenRole).map((r) => ['@' + norm(r.id), Math.max(1, r.count || 1)]));
  let fitMemo = null;
  // One mapping for the whole node: roles that all live mappings agree on are known, the rest left open
  // (optimistic). Null when the live mappings differ in something else (area names) or nothing is open to share.
  const openMapping = (live) => {
    if (!projRoles.length || !anyHidden || live.length < 2) return null;
    const base = mappings[live[0]];
    const other = (mp) => JSON.stringify(Object.entries(mp).filter(([k]) => !projRoles.includes(k)));
    const ob = other(base);
    if (live.some((m) => other(mappings[m]) !== ob)) return null;
    const dec = new Set();
    const om = { ...base, __dec: dec, __open: {} };
    for (const j of placed) {
      const has = (m, rk) => { const v = mappings[m][rk]; return Array.isArray(v) ? v.includes(j) : v === j; };
      if (projRoles.every((rk) => { const h = has(live[0], rk); return live.every((m) => has(m, rk) === h); })) dec.add(j);
    }
    for (const rk of projRoles) {
      const v = base[rk];
      const holders = (Array.isArray(v) ? v : Number.isInteger(v) ? [v] : []).filter((x) => dec.has(x));
      om[rk] = holders;
      om.__open[rk] = roleCount[rk] - holders.length;
    }
    return om;
  };
  // can i stand on cell under at least one live mapping? (with a shared open mapping: one optimistic check)
  const fitsSome = (i, cell, live, open) => {
    if (!open) return live.some((m) => fits(i, cell, m));
    if (!live.some((m) => unaryOk[m][i].has(keyOf(cell)))) return false;
    return check(i, cell, relHidden, open);
  };
  const fits = (i, cell, m) => {
    if (!unaryOk[m][i].has(keyOf(cell))) return false;
    if (!anyHidden) return true;
    if (!projRoles.length) return check(i, cell, relHidden, mappings[m]);
    const mp = mappings[m];
    const dec = new Set(placed); dec.add(i);
    const proj = { ...mp, __dec: dec, __open: {} };
    let key = '';
    for (const rk of projRoles) {
      const v = mp[rk];
      const holders = (Array.isArray(v) ? v : Number.isInteger(v) ? [v] : []).filter((x) => dec.has(x)).sort((a, b) => a - b);
      proj[rk] = holders;
      proj.__open[rk] = roleCount[rk] - holders.length;
      key += rk + holders.join(',') + ';';
    }
    for (const [mk, mv] of Object.entries(mp)) if (!projRoles.includes(mk)) key += mk + '=' + JSON.stringify(mv) + ';';
    key = i + '|' + keyOf(cell) + '|' + key;
    let r = fitMemo.get(key);
    if (r === undefined) { r = check(i, cell, relHidden, proj); fitMemo.set(key, r); }
    return r;
  };
  // every "count" clue with its owner
  const counts = [];
  p.suspects.forEach((sp, o) => (sp.constraints || []).forEach((k) => {
    // a test that only refers to the owner ("@self") gives the same answer under every mapping: remember it
    if (k.type === 'count') counts.push({ o, k, ci: counts.length, plain: !k.test || !hidden(k.test) });
  }));
  // with i on cell (and everyone placed), can each count clue of a placed owner still come out right, given the
  // squares the others have left?
  const countsHold = (i, cell, mapping, dom, memo) => {
    pos[i] = cell;
    let ok = true;
    for (const { o, k, ci, plain } of counts) {
      if (!pos[o]) continue;
      const sub = { ...mapping, '@self': o };
      let sure = 0;
      let maybe = 0;
      for (let j = 0; j < n; j++) {
        if (j === o || (k.role && !hasRole(p, mapping, k.role, j, pos))) continue;
        if (pos[j]) {
          if (!k.test) { sure++; continue; }
          if (!evalConstraint(p, k.test, j, pos, sub)) continue;
          if (decided(p, k.test, pos, sub)) sure++; else maybe++;
        } else if (!k.test) maybe++;
        else {
          const mk = plain ? `${ci}|${j}|${keyOf(cell)}|${keyOf(pos[o])}` : null;
          let has = mk !== null ? memo.get(mk) : undefined;
          if (has === undefined) {
            has = dom[j].some((y) => {
              if (y[0] === cell[0] || y[1] === cell[1]) return false;
              pos[j] = y;
              const t = (!k.role || hasRole(p, mapping, k.role, j, pos)) && evalConstraint(p, k.test, j, pos, sub);
              pos[j] = null;
              return t;
            });
            if (mk !== null) memo.set(mk, has);
          }
          if (has) maybe++;
        }
      }
      if (!((k.n == null || (sure <= k.n && sure + maybe >= k.n)) && (k.min == null || sure + maybe >= k.min) && (k.max == null || sure <= k.max))) { ok = false; break; }
    }
    pos[i] = null;
    return ok;
  };
  // who needs company: "alone with two women" needs two women who can still get to that area, the victim one other
  const needs = [];
  p.suspects.forEach((sp, o) => {
    if (sp.victim) needs.push({ o, n: 1 });
    const add = (k) => {
      if (k.type === 'company' && k.n > 0) needs.push({ o, n: k.n, gender: k.gender && norm(k.gender) });
      if (k.type === 'all') (k.of || []).forEach(add);
    };
    (sp.constraints || []).forEach(add);
  });
  // with o on cell: can enough others (still) be in that area?
  const companyComes = ({ o, n: want, gender }, cell, dom) => {
    const reg = p.cells[cell[0]][cell[1]].r;
    let have = 0;
    for (let j = 0; j < n && have < want; j++) {
      if (j === o || (gender && norm(p.suspects[j].gender) !== gender)) continue;
      if (pos[j] ? p.cells[pos[j][0]][pos[j][1]].r === reg : dom[j].some((y) => p.cells[y[0]][y[1]].r === reg && y[0] !== cell[0] && y[1] !== cell[1])) have++;
    }
    return have >= want;
  };
  // clues that tie two people together ("four columns left of Henk"): for every square of the one, the squares of the
  // other that go with it, worked out once (as bits), so a square that nothing goes with any more drops out early
  const PAIR = ['with', 'offset', 'dir', 'sameRow', 'sameCol', 'beside', 'diagonal', 'same', 'differ'];
  const W = (p.rows * C + 31) >> 5;
  const maskOf = (cells) => { const m = new Int32Array(W); for (const y of cells) { const b = keyOf(y); m[b >> 5] |= 1 << (b & 31); } return m; };
  const meets = (a, b) => { for (let w = 0; w < W; w++) if (a[w] & b[w]) return true; return false; };
  const pairs = [];
  p.suspects.forEach((sp, i) => {
    for (const k of sp.constraints || []) {
      if (!PAIR.includes(k.type) || typeof k.person !== 'string' || k.person.startsWith('@') || hidden(k)) continue;
      if (k.test && (isRelational(k.test) || hidden(k.test))) continue;
      const j = personIndex(p, k.person, null);
      if (j < 0 || j === i) continue;
      const two = Array(n).fill(null);
      const ij = new Map();
      const ji = new Map(cand[j].map((y) => [keyOf(y), new Int32Array(W)]));
      for (const x of cand[i]) {
        two[i] = x;
        const fit = cand[j].filter((y) => { two[j] = y; return x[0] !== y[0] && x[1] !== y[1] && evalConstraint(p, k, i, two, mappings[0]); });
        two[j] = null;
        const b = keyOf(x);
        ij.set(b, maskOf(fit));
        for (const y of fit) ji.get(keyOf(y))[b >> 5] |= 1 << (b & 31);
      }
      pairs.push([i, j, ij], [j, i, ji]);
    }
  });
  let ticks = 0;
  const rec = (live) => {
    if (solutions.length >= limit || aborted) return;
    if (until && ++ticks % 64 === 0 && Date.now() > until) { aborted = true; return; }
    if (placed.length === n) {
      for (const m of live) {
        if (checkPlacement(p, pos, mappings[m]).length) continue;
        solutions.push({ pos: pos.map((q) => q.slice()), mapping: { ...mappings[m] } });
        if (solutions.length >= limit) return;
      }
      return;
    }
    // Branch where the choice is smallest: on the person with the fewest squares left, or, when every row (column)
    // must hold exactly one person, on the free row (column) with the fewest ways to fill it.
    const memoHere = new Map(); // keys leave out who is placed: one memo per search node
    fitMemo = memoHere;
    const open = openMapping(live);
    let options = null;
    const byRow = p.rows === n ? new Map() : null;
    const byCol = p.cols === n ? new Map() : null;
    const dom = [];
    for (let i = 0; i < n; i++) {
      if (pos[i]) continue;
      dom[i] = cand[i].filter((cell) => !usedR.has(cell[0]) && !usedC.has(cell[1]) && fitsFixed(i, cell, live) && fitsSome(i, cell, live, open));
      if (!dom[i].length) return;
    }
    for (let round = 0, changed = pairs.length > 0; changed && round < 3; round++) {
      changed = false;
      for (const [i, j, fit] of pairs) {
        if (pos[i] || pos[j]) continue; // (with one of them placed the clue itself has been checked)
        const m = maskOf(dom[j]);
        const keep = dom[i].filter((x) => meets(fit.get(keyOf(x)), m));
        if (!keep.length) return;
        if (keep.length < dom[i].length) { dom[i] = keep; changed = true; }
      }
    }
    for (const need of needs) {
      if (pos[need.o]) { if (!companyComes(need, pos[need.o], dom)) return; continue; }
      dom[need.o] = dom[need.o].filter((cell) => companyComes(need, cell, dom));
      if (!dom[need.o].length) return;
    }
    // "count" clues ("a bandit stood right of Kate") only fail late when judged one placement at a time: check that
    // the people who could still make them true have a square left where they would
    if (counts.length) {
      const memo = new Map();
      for (let round = 0; round < 1; round++) {
        let changed = false;
        for (let i = 0; i < n; i++) {
          if (pos[i]) continue;
          const keep = dom[i].filter((cell) => live.some((m) => countsHold(i, cell, mappings[m], dom, memo)));
          if (!keep.length) return;
          if (keep.length < dom[i].length) { dom[i] = keep; changed = true; }
        }
        if (!changed) break;
      }
    }
    for (let i = 0; i < n; i++) {
      if (pos[i]) continue;
      const v = dom[i];
      for (const cell of v) {
        if (byRow) { if (!byRow.has(cell[0])) byRow.set(cell[0], []); byRow.get(cell[0]).push([i, cell]); }
        if (byCol) { if (!byCol.has(cell[1])) byCol.set(cell[1], []); byCol.get(cell[1]).push([i, cell]); }
      }
      if (!options || v.length < options.length) options = v.map((cell) => [i, cell]);
    }
    for (const lines of [byRow, byCol]) {
      if (!lines) continue;
      // each free line must still be reachable
      if (lines.size < n - placed.length) return;
      for (const opts of lines.values()) if (opts.length < options.length) options = opts;
    }
    const parentHint = domHint;
    domHint = dom;
    try {
    for (const [i, cell] of options) {
      const next = live.filter((m) => fits(i, cell, m));  // (the fixed clues were checked when the options were made)
      if (!next.length) continue;
      pos[i] = cell;
      placed.push(i);
      usedR.add(cell[0]); usedC.add(cell[1]);
      rec(next);
      fitMemo = memoHere;
      usedR.delete(cell[0]); usedC.delete(cell[1]);
      placed.pop();
      pos[i] = null;
      if (solutions.length >= limit) return;
    }
    } finally { domHint = parentHint; }
  };
  const groups = new Map();
  mappings.forEach((mp, m) => {
    const g = JSON.stringify([...pointed].map((key) => mp[key]));
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(m);
  });
  for (const live of groups.values()) {
    if (solutions.length >= limit || aborted) break;
    rec(live);
  }
  return { solutions, truncated: solutions.length >= limit, aborted };
}

// With partial placements, the victim's region may not already hold more than 2 people.
function victimOkPartial(p, pos) {
  const v = p.suspects.findIndex((s) => s.victim);
  if (v < 0 || !pos[v]) return true;
  const reg = cellAt(p, pos[v][0], pos[v][1]).r;
  return pos.filter((q) => q && cellAt(p, q[0], q[1]).r === reg).length <= 2;
}

// Summarise solve() output: is the position solution unique, and are the region names determined?
export function analyse(p) {
  const { solutions, truncated } = solve(p, { limit: 200 });
  const posKeys = new Set(solutions.map((s) => JSON.stringify(s.pos)));
  const result = {
    count: solutions.length,
    truncated,
    uniquePositions: posKeys.size === 1,
    positionCount: posKeys.size,
    solution: null,
    mapping: null,
    mappingUnique: false,
  };
  if (posKeys.size === 1) {
    result.solution = solutions[0].pos;
    const regionOnly = (m) => Object.fromEntries(Object.entries(m).filter(([k]) => !k.startsWith('@')));
    result.mappingUnique = new Set(solutions.map((s) => JSON.stringify(regionOnly(s.mapping)))).size === 1;
    result.roles = new Set(solutions.map((s) => JSON.stringify(Object.entries(s.mapping).filter(([k]) => k.startsWith('@'))))).size === 1
      ? Object.fromEntries(Object.entries(solutions[0].mapping).filter(([k]) => k.startsWith('@'))) : null;
    if (result.mappingUnique) result.mapping = regionOnly(solutions[0].mapping);
    else {
      // regions whose name is the same in every solution
      const m = {};
      for (const reg of p.regions.filter((r) => !r.name)) {
        const vals = new Set(solutions.map((s) => s.mapping[reg.id]));
        if (vals.size === 1) m[reg.id] = [...vals][0];
      }
      result.mapping = m;
    }
  }
  return result;
}

// Explain why a puzzle has no (unique) solution, as short English lines (used to let the scanner fix its own
// transcription, and shown in the editor).
export function diagnose(p) {
  const lines = [];
  const mapping = nameMappings(p)[0];
  const occCells = [];
  for (let r = 0; r < p.rows; r++)
    for (let c = 0; c < p.cols; c++) if (p.cells[r][c].occ) occCells.push([r, c]);
  p.suspects.forEach((s, i) => {
    const unary = (s.constraints || []).filter((k) => !isRelational(k));
    const n = occCells.filter((cell) => {
      const pos = Array(p.suspects.length).fill(null);
      pos[i] = cell;
      return unary.every((k) => evalConstraint(p, k, i, pos, mapping));
    }).length;
    if (n === 0) lines.push(`${s.name}: no occupiable square satisfies the clue's own constraints.`);
  });
  const base = solve(p, { limit: 20 }).solutions.length;
  if (base === 0) {
    p.suspects.forEach((s, i) => {
      if (!(s.constraints || []).length) return;
      const q = { ...p, suspects: p.suspects.map((x, j) => (j === i ? { ...x, constraints: [] } : x)) };
      const n = solve(q, { limit: 20 }).solutions.length;
      if (n) lines.push(`Without ${s.name}'s constraints the puzzle has ${n >= 20 ? '20+' : n} solution(s): check that clue's encoding (and the squares/areas it refers to).`);
    });
    if (!lines.length) lines.push('No single clue is to blame: check the grid size, area walls, terrain and which squares are occupiable.');
  } else if (base > 1) {
    lines.push(`The puzzle has ${base >= 20 ? '20+' : base} solutions; some clue is encoded too loosely or a wall/object is missing.`);
  }
  return lines;
}
