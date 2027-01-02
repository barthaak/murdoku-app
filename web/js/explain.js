// Explaining hints: works out the next step a person could reason out from the current board, and why.
// Candidates per suspect are narrowed with simple, explainable techniques (the clue itself, taken rows and columns,
// clues that tie two people together, a row/column that only one person can still fill, ...). The suspect that
// becomes certain first (with the fewest rounds of reasoning) is the next hint.
//
// Hidden information (who holds a hidden role, what an unnamed area is called) is "knowledge" M, in the same shape
// the solver uses as mapping: { <regionId>: <name>, '@<role>': <suspect index or array> }. Clues that need unknown
// knowledge are left out or weakened (never made wrong); a hint can also be about the hidden information itself
// ("who is the bandit?"), shown by trying each possibility until it runs into a dead end.
import {
  evalConstraint, isRelational, usesRegionNames, resolveRegion, nameMappings, cellAt, isHiddenRole, checkPlacement, solve, victimOkPartial,
} from './solver.js';

const NEED_ALL = ['only', 'alone', 'company', 'emptyRow', 'emptyCol', 'emptyAreas', 'diffAreas', 'count'];
const norm = (s) => String(s ?? '').trim().toLowerCase();
const kids = (k) => (Array.isArray(k.of) ? k.of : k.of ? [k.of] : []);

// Can constraint k be judged with knowledge M?
function usable(p, k, M) {
  if (!k) return true;
  const role = k.role;
  // only a hidden role is a fact to deduce; a visible class or a task (role by test) is always known
  const def = role && (p.roles || []).find((r) => norm(r.id) === norm(role));
  if (role && (!def || isHiddenRole(def)) && M['@' + norm(role)] === undefined) return false;
  if (typeof k.person === 'string' && k.person.startsWith('@') && k.person !== '@self' && !Number.isInteger(M[norm(k.person)])) return false;
  if ((k.type === 'in' || k.type === 'notIn') && resolveRegion(p, k.region, M) === null && usesRegionNames(p, k)) {
    // a name no area carries yet: only judgeable when every unnamed area has been named
    return false;
  }
  if (k.test && !usable(p, k.test, M)) return false;
  return kids(k).every((x) => usable(p, x, M));
}

// Per suspect the rules the reasoning may use under knowledge M. A clue naming an area whose place is not known
// ("on Coconut Island") becomes "on one of the areas that may still have that name", and two people on differently
// named areas must be in different areas (same name: same area).
// "Her act is not known: the acrobat, the knife thrower or the lion tamer": whichever it is, she has to be on a square
// where one of those roles fits. Returns that as a rule of its own ("on a carpet, or in row 3 or 6, or beside a lion"),
// or null when the clue is about something else.
function anyRole(p, k, M, i) {
  const list = k.type === 'any' ? kids(k) : [];
  if (list.length < 2 || !list.every((x) => x.type === 'isRole' && isHiddenRole((p.roles || []).find((r) => norm(r.id) === norm(x.role)) || {}))) return null;
  const was = roleSure;
  roleSure = {}; // (only what the page says: this is kept for later hints too)
  const ways = [];
  for (const x of list) {
    const key = '@' + norm(x.role);
    if (M[key] !== undefined && ![M[key]].flat().includes(i)) continue;
    const role = p.roles.find((r) => norm(r.id) === norm(x.role));
    const MM = M[key] !== undefined ? M : { ...M, [key]: (role.count || 1) > 1 ? [i] : i };
    const parts = (p.suspects[i].constraints || []).filter((q) => q !== k && usable(p, q, MM)).map((q) => residual(p, MM, q, i));
    if (parts.includes(null)) continue;
    ways.push({ type: 'all', of: parts.flat().filter((q) => !isRelational(q) && usable(p, q, M)) });
  }
  roleSure = was;
  return ways.length && ways.every((w) => w.of.length) ? { type: 'any', of: ways } : null;
}
const rulesCache = new WeakMap();
function rulesFor(p, M) {
  let byM = rulesCache.get(p);
  if (!byM) rulesCache.set(p, (byM = new Map()));
  const key = JSON.stringify(M);
  if (byM.has(key)) return byM.get(key);
  const free = p.regions.filter((r) => !r.name && M[r.id] === undefined).map((r) => r.id);
  const areaName = (k) => (k && k.type === 'in' && usesRegionNames(p, k) ? norm(k.region) : null);
  const rewrite = (k, i) => {
    if (areaName(k) && resolveRegion(p, k.region, M) === null) {
      return free.length ? [{ type: 'any', of: free.map((id) => ({ type: 'in', region: id })) }] : [];
    }
    if (k.type === 'all') return [{ ...k, of: (k.of || []).flatMap((x) => rewrite(x, i)) }];
    if (usable(p, k, M)) return [k];
    const roles = anyRole(p, k, M, i);
    return roles ? [roles] : [];
  };
  // (srcOf: which part of the person's clue a rule comes from, so a hint can quote just that part)
  const rules = p.suspects.map((s, i) => (s.constraints || []).flatMap((k, ci) => rewrite(k, i).map((r) => { srcOf.set(r, ci); return r; })));
  const named = p.suspects.map((s) => (s.constraints || []).map(areaName).find(Boolean) || null);
  named.forEach((a, i) => {
    if (!a) return;
    named.forEach((b, j) => {
      if (!b || j === i) return;
      const with_ = { type: 'with', person: p.suspects[j].name };
      rules[i].push(a === b ? { ...with_, _names: true } : { type: 'not', of: with_, _names: true });
    });
  });
  byM.set(key, rules);
  return rules;
}
const needsAllCache = new WeakMap();
function needsAll(k) {
  if (!k || typeof k !== 'object') return false;
  let v = needsAllCache.get(k);
  if (v === undefined) needsAllCache.set(k, (v = needsAllRaw(k)));
  return v;
}
function needsAllRaw(k) {
  if (NEED_ALL.includes(k.type)) return true;
  if (k.test && needsAll(k.test)) return true;
  return kids(k).some(needsAll);
}
// The parts of someone's clues that link them to one other person. "Alone with Amenia" as a whole is about everybody
// (nobody else there), but the part "with Amenia" can be judged for the two of them already.
function pairParts(k) {
  if (!isRelational(k)) return [];
  if (!needsAll(k)) return [k];
  if (k.type !== 'all') return [];
  return (k.of || []).flatMap((c) => {
    if (srcOf.has(k) && !srcOf.has(c)) srcOf.set(c, srcOf.get(k));
    return pairParts(c);
  });
}
function refsOf(p, k, M) {
  const out = new Set();
  const walk = (x) => {
    if (!x) return;
    if (x.person) {
      const w = norm(x.person);
      const j = w.startsWith('@') ? (Number.isInteger(M[w]) ? M[w] : -1) : p.suspects.findIndex((s) => norm(s.name) === w || norm(s.id) === w);
      if (j >= 0) out.add(j);
    }
    if (x.test) walk(x.test);
    kids(x).forEach(walk);
  };
  walk(k);
  return [...out];
}

// The part of a clue that only concerns the suspect themself ("the only one beside a barrel" → beside a barrel).
function selfParts(k) {
  if (!isRelational(k)) return [k];
  if (k.type === 'only') return k.test ? (isRelational(k.test) ? [] : [k.test]) : [{ type: 'on', what: k.what }];
  if (k.type === 'all') return (k.of || []).flatMap(selfParts);
  if (k.type === 'any') {
    // "in the first or the last column (and the other one empty)": at least one branch's own part holds
    const branches = (k.of || []).map(selfParts);
    if (!branches.length || branches.some((b) => !b.length)) return [];
    return [{ type: 'any', of: branches.map((b) => ({ type: 'all', of: b })) }];
  }
  return [];
}
// A sentence printed for the whole puzzle ("Anna, Betsy and Gideon were each in their own area") is stored with the
// people it is about, but it is not their own clue: a hint must name the sentence, not "Anna's clue".
const plainText = (s) => String(s || '').replace(/\*/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
export function fromPage(p, i, k) {
  if (!k) return false;
  if (k._rule) return true;
  const txt = plainText(k.text);
  return !!txt && plainText(p.note).includes(txt) && !plainText(p.suspects[i].clue).includes(txt);
}
// which part makes square x impossible for person i by itself: { own: 'clue', ci (its index), page }
function ownClash(p, i, x, M) {
  const ks = p.suspects[i].constraints || [];
  const bad = rulesFor(p, M)[i].filter((r) => selfParts(r).some((k) => !evalSelf(p, k, i, x, M, p.suspects.length)))
    .map((r) => srcOf.get(r)).filter((ci) => ci != null);
  const ci = bad.find((c) => !fromPage(p, i, ks[c])) ?? bad[0]; // (their own clue says it plainest)
  return { own: 'clue', ...(ci != null ? { ci, page: fromPage(p, i, ks[ci]) } : {}) };
}
// "the only one ..." clues: what nobody else may do
function exclusive(k) {
  if (k.type !== 'only') return null;
  if (k.test) return isRelational(k.test) ? null : k.test;
  return { type: 'on', what: k.what };
}

// clues about one person alone are asked again and again too
const unaryCache = new WeakMap();
// (mk: a short name for what M says; whoever asks in a loop passes it, writing M out every time costs more than the answer)
const mkNames = new Map();
function mkOf(M) {
  const key = JSON.stringify(M);
  let v = mkNames.get(key);
  if (v === undefined) mkNames.set(key, (v = mkNames.size));
  return v;
}
function selfMemo(p, k, i, mk) {
  let m = unaryCache.get(k);
  if (!m) unaryCache.set(k, (m = new Map()));
  const key = `${i}/${mk}`;
  let a = m.get(key);
  if (!a) m.set(key, (a = new Uint8Array(p.rows * p.cols)));
  return a;
}
function evalSelf(p, k, i, x, M, n, mk = mkOf(M), a = selfMemo(p, k, i, mk)) {
  if (!a[x]) {
    const pos = Array(n).fill(null);
    pos[i] = [Math.floor(x / p.cols), x % p.cols];
    a[x] = evalConstraint(p, k, i, pos, M) ? 1 : 2;
  }
  return a[x] === 1;
}

// pair checks are asked again and again (every round, every try): remember them per clue, pair and knowledge
const pairCache = new WeakMap();
const supportCache = new WeakMap();
// "was with exactly one other person" is a count too: of the people in the same area (kept per clue, for the memo)
const companyCount = new WeakMap();
const srcOf = new WeakMap();
function asCount(k) {
  if (k.type === 'count') return k;
  if (k.type !== 'company') return null;
  if (!companyCount.has(k)) {
    const test = { type: 'with', person: '@self' };
    companyCount.set(k, { type: 'count', _company: true, min: k.n != null ? k.n : k.min, test: k.gender ? { type: 'all', of: [test, { type: 'gender', is: k.gender }] } : test });
  }
  return companyCount.get(k);
}
// What the rules of the page demand of everybody together: "next to every type of object at least one person", "no
// area is empty", "exactly three people beside a catapult", "one person has this task". Such a rule is written per
// person ("I do it, or at least one other does"); here it is turned back into "at least <min> people do it", so a
// hint can say "someone has to stand beside a pot, and only Alden still can".
// A part of a rule counts when it only talks about one thing T a person can do by themself and how many others do
// it; which totals it allows is then simply tried out. Returns [{ k, test, min }].
const demandCache = new WeakMap();
function demandsOf(p) {
  if (demandCache.has(p)) return demandCache.get(p);
  const out = [];
  out.caps = []; // (and the other side of it: no more than so many people do it)
  demandCache.set(p, out);
  const n = p.suspects.length;
  const own = (k) => !isRelational(k) && !usesRegionNames(p, k);
  const sigs = new Map();
  const sig = (k) => {
    const key = JSON.stringify(k);
    if (!sigs.has(key)) {
      let bits = '';
      for (let i = 0; i < n; i++)
        for (let x = 0; x < p.rows * p.cols; x++) if (cellAt(p, Math.floor(x / p.cols), x % p.cols).occ) bits += evalSelf(p, k, i, x, {}, n) ? '1' : '0';
      sigs.set(key, bits);
    }
    return sigs.get(key);
  };
  const findCount = (k) => (k.type === 'count' ? k : kids(k).map(findCount).find(Boolean));
  const parts = (k) => (k.type === 'all' ? kids(k).flatMap(parts) : [k]);
  for (const rule of (p.suspects[0]?.constraints || []).filter((k) => k._rule)) {
    for (const part of parts(rule)) {
      const test = findCount(part)?.test;
      if (!test || !own(test)) continue;
      const T = sig(test);
      // does the part hold for someone who does T (or not), with so many others doing it? null: it is about more
      const holds = (k, me, others) => {
        if (k.type === 'count') {
          if (k.role || !k.test || !own(k.test) || sig(k.test) !== T) return null;
          return (k.n == null || others === k.n) && (k.min == null || others >= k.min) && (k.max == null || others <= k.max);
        }
        if (own(k) && sig(k) === T) return me; // (T can be several parts itself: "in one of these five areas")
        if (['all', 'any', 'not'].includes(k.type)) {
          const rs = kids(k).map((c) => holds(c, me, others));
          if (rs.includes(null)) return null;
          return k.type === 'all' ? rs.every(Boolean) : k.type === 'any' ? rs.some(Boolean) : !rs[0];
        }
        if (!own(k)) return null;
        const b = sig(k);
        if (b === T) return me;
        return [...b].every((c, q) => c !== T[q]) ? !me : null;
      };
      const allowed = [];
      for (let total = 0; total <= n; total++) {
        const rs = [total > 0 ? holds(part, true, total - 1) : true, total < n ? holds(part, false, total) : true];
        if (rs.includes(null)) { allowed.length = 0; break; }
        if (rs.every(Boolean)) allowed.push(total);
      }
      if (allowed.length && allowed[0] > 0) out.push({ k: rule, test, min: allowed[0] });
      const max = allowed[allowed.length - 1];
      if (allowed.length && max > 0 && max < n) out.caps.push({ k: rule, test, max, exact: allowed[0] === max });
    }
  }
  // (every task has its own person: so all tasks together have just as many)
  const tasks = out.caps.filter((d) => d.k._role);
  if (tasks.length > 1) out.caps.push({ tasks: tasks.map((d) => d.k._role), test: { type: 'any', of: tasks.map((d) => d.test) }, max: tasks.reduce((a, d) => a + d.max, 0), exact: tasks.every((d) => d.exact) });
  return out;
}

// "Above every knight": nobody of a group may do something relative to this person, so the clue ties them to each of
// those people one by one, like a clue about one person does. Returns the people it is about, or null.
function forbidsEach(p, k, i, M) {
  if (k.type !== 'count' || !(k.n === 0 || k.max === 0) || !k.test || !isRelational(k.test) || needsAll(k.test)) return null;
  if (refsOf(p, k.test, { ...M, '@self': i }).some((j) => j !== i)) return null;
  const role = k.role ? (p.roles || []).find((r) => norm(r.id) === norm(k.role)) : null;
  if (k.role && (!role || role.test || (isHiddenRole(role) && M['@' + norm(role.id)] === undefined))) return null;
  return p.suspects.map((s, j) => j).filter((j) => {
    if (j === i) return false;
    if (!role) return true;
    const pos = Array(p.suspects.length).fill(null);
    pos[j] = [0, 0];
    return evalConstraint(p, { type: 'isRole', role: role.id }, j, pos, M);
  });
}
function pairMemo(k, i, j, M, cells, cache = pairCache, mk = mkOf(M)) {
  let m = cache.get(k);
  if (!m) cache.set(k, (m = new Map()));
  const key = `${i}/${j}/${mk}`;
  let a = m.get(key);
  if (!a) m.set(key, (a = new Uint8Array(cells * cells)));
  return a;
}

function subsets(list, k, start = 0, cur = [], out = []) {
  if (cur.length === k) { out.push(cur.slice()); return out; }
  for (let x = start; x < list.length; x++) { cur.push(list[x]); subsets(list, k, x + 1, cur, out); cur.pop(); }
  return out;
}

// (the same open people come back all the time)
const groupCache = new Map();
function groupsOf(list, k) {
  const key = `${k}/${list.join()}`;
  let v = groupCache.get(key);
  if (!v) { if (groupCache.size > 2000) groupCache.clear(); groupCache.set(key, (v = subsets(list, k))); }
  return v;
}

// More rows (columns) than people: which of them stay empty? "Exactly two rows are empty; Filip's clue and Igor's clue
// each name one of theirs, so somebody has to be in every other row." `cands`: a list of squares per person.
// { k: how many stay empty, may: lines that can, must: lines that need somebody, none: lines that are empty in any case,
//   by: whose clues speak of an empty line, ok(i, x) }, or null when there is nothing to say.
const emptyCache = new WeakMap();
const speaksCache = new WeakMap();
// (does this clue say something about an empty row or column?)
const saysEmpty = (rule) => {
  if (!speaksCache.has(rule)) speaksCache.set(rule, !rule._rule && /"empty(Row|Col)"/.test(JSON.stringify(rule)));
  return speaksCache.get(rule);
};
const pickCache = new Map(); // (all ways to pick k of so many lines, as bit masks)
const picks = (size, k) => {
  const key = `${size}/${k}`;
  if (!pickCache.has(key)) pickCache.set(key, subsets(Array.from({ length: size }, (_, l) => l), k).map((z) => z.reduce((a, l) => a | (1 << l), 0)));
  return pickCache.get(key);
};
function emptiesFor(p, rule, i, x, axis) {
  let per = emptyCache.get(rule);
  if (!per) emptyCache.set(rule, (per = new Map()));
  const key = `${i}/${x}/${axis}`;
  if (per.has(key)) return per.get(key);
  const pos = Array(p.suspects.length).fill(null);
  pos[i] = [Math.floor(x / p.cols), x % p.cols];
  // (the lines that have to be empty with this person on that square; -1: the rule fails there)
  const walk = (k) => {
    if (k.type === (axis ? 'emptyCol' : 'emptyRow')) return 1 << (k.n - 1);
    if (k.type === 'all') return kids(k).map(walk).reduce((a, b) => (a < 0 || b < 0 ? -1 : a | b), 0);
    if (k.type === 'any') {
      const open = kids(k).map(walk).filter((m) => m >= 0);
      return open.length ? open.reduce((a, b) => a & b) : -1;
    }
    return isRelational(k) || usesRegionNames(p, k) ? 0 : evalConstraint(p, k, i, pos, {}) ? 0 : -1;
  };
  const m = walk(rule);
  per.set(key, m);
  return m;
}
function emptyLines(p, rules, cands, reach, axis) {
  const size = axis ? p.cols : p.rows;
  const n = p.suspects.length;
  const k = size - n;
  if (k <= 0 || k > 3) return null;
  const lineOf = (x) => (axis ? x % p.cols : Math.floor(x / p.cols));
  const full = (1 << size) - 1;
  let some = 0; // (lines somebody can still use at all)
  for (const set of reach) for (const x of set) some |= 1 << lineOf(x);
  // (every line can be used and no clue speaks of an empty one: nothing to tell)
  if (some === full && !rules.some((l) => l.some(saysEmpty))) return null;
  const by = [];
  const options = cands.map((set, i) => {
    const about = rules[i].filter(saysEmpty);
    const list = new Map();
    let speaks = false;
    for (const x of set) {
      const ms = about.map((r) => emptiesFor(p, r, i, x, axis));
      if (ms.some((m) => m < 0)) continue;
      const m = ms.reduce((a, b) => a | b, 0);
      if (m) speaks = true;
      list.set(`${lineOf(x)}/${m}`, [1 << lineOf(x), m]);
    }
    if (speaks) by.push(i);
    return [...list.values()];
  });
  const fits = [];
  const tight = options.filter((o) => o.length < 20).sort((a, b) => a.length - b.length);
  for (const m of picks(size, k)) {
    if ((full & ~m & ~some) || !tight.every((o) => o.some(([line, e]) => !(line & m) && (e & m) === e))) continue;
    fits.push(m);
  }
  if (!fits.length) return null;
  const may = fits.reduce((a, b) => a | b, 0);
  const none = fits.reduce((a, b) => a & b, full);
  const list = (m) => Array.from({ length: size }, (_, l) => l).filter((l) => m & (1 << l));
  const tell = { k, axis, may: list(may), by };
  return {
    tell, must: new Set(list(full & ~may)), none: new Set(list(none)),
    ok: (i, x) => {
      const e = rules[i].reduce((a, r) => { const m = saysEmpty(r) ? emptiesFor(p, r, i, x, axis) : 0; return a < 0 || m < 0 ? -1 : a | m; }, 0);
      return e < 0 || fits.some((m) => !(m & (1 << lineOf(x))) && (e & m) === e);
    },
  };
}

// "Exactly four areas were empty": which areas have somebody in any case, and which can still be used? When as many are
// taken as there can be, the others are the empty ones; when only just enough are left, each of them has somebody.
// `sets`: the squares per person. Returns { k, n, need, occ: [{ reg, how, ... }], open: areas that can still be used }.
const voidCache = new WeakMap();
function voidRule(p) {
  if (!voidCache.has(p)) {
    const find = (k) => (k.type === 'emptyAreas' && k.n != null && !k.regions ? k : k.type === 'all' ? kids(k).map(find).find(Boolean) : null);
    let hit = null;
    for (const s of p.suspects) for (const rule of s.constraints || []) { const k = hit ? null : find(rule); if (k) hit = { rule, n: k.n }; }
    voidCache.set(p, hit);
  }
  return voidCache.get(p);
}
function areaCount(p, rules, sets) {
  const hit = voidRule(p);
  if (!hit) return null;
  const at = (x) => cellAt(p, Math.floor(x / p.cols), x % p.cols).r;
  const regOf = (name) => p.regions.find((g) => norm(g.id) === norm(name) || (g.name && norm(g.name) === norm(name)))?.id;
  const areas = sets.map((s) => new Set([...s].map(at)));
  const open = new Set(areas.flatMap((s) => [...s]));
  const occ = new Map();
  const put = (o) => { if (o.reg !== undefined && !occ.has(o.reg)) occ.set(o.reg, o); };
  for (const reg of open) {
    const who = areas.map((s, j) => (s.size === 1 && s.has(reg) ? j : -1)).filter((j) => j >= 0);
    if (who.length) put({ reg, how: 'sure', who });
  }
  for (const { k, test } of demandsOf(p)) if (test.type === 'in' && k !== hit.rule) put({ reg: regOf(test.region), how: 'rule' });
  // ("the area right below his was taken": whichever of his own areas it is)
  const asks = (k, i) => {
    if (k.type === 'all') return new Set(kids(k).flatMap((c) => [...asks(c, i)]));
    if (k.type === 'count') return new Set(k.test?.type === 'in' && (k.min ?? k.n) >= 1 ? [regOf(k.test.region)] : []);
    if (k.type !== 'any') return new Set();
    const fits = kids(k).filter((c) => (c.type === 'all' ? kids(c) : [c]).every((q) => q.type !== 'in' || areas[i].has(regOf(q.region)))).map((c) => asks(c, i));
    return new Set(fits.length ? [...fits[0]].filter((g) => fits.every((f) => f.has(g))) : []);
  };
  rules.forEach((l, i) => l.forEach((r) => { if (!r._rule) for (const reg of asks(r, i)) put({ reg, how: 'clue', who: [i] }); }));
  // (a row that needs somebody, with squares left in one area only)
  for (const [axis, size] of [[0, p.rows], [1, p.cols]]) {
    if (size !== p.suspects.length) continue;
    const per = new Map();
    for (const s of sets) for (const x of s) { const l = axis ? x % p.cols : Math.floor(x / p.cols); per.set(l, (per.get(l) || new Set()).add(at(x))); }
    for (const [line, regs] of per) if (regs.size === 1) put({ reg: [...regs][0], how: 'line', axis, line });
  }
  return { ...hit, need: p.regions.length - hit.n, occ: [...occ.values()], open };
}

// Narrow the candidates until nothing changes. `start`: optional starting candidates (array of Sets of cell index).
// Returns { cand, why, singleRound, singleCell, unary, dead, deadRound } where why[i] lists the eliminations of i.
const atLeastOne = (k) => k && (k.min != null ? k.min : k.n) >= 1;
const needsOf = (p, M, rules) => p.suspects.map((s, i) => [
  ...rules[i].flatMap((r) => (residual(p, M, r, i) || []).map(asCount).filter(atLeastOne).map((k) => ({ k, ci: srcOf.get(r) }))),
  ...openRoleNeeds(p, M, i),
]);
// How many others may be in the same area with someone: the victim one (the murderer), "alone with someone" one,
// "with at most two others" two. For everybody ({ own: [...] }) and for whoever holds a role ({ role: { id: n } }:
// "every bandit was alone with someone" goes for the bandit in the hall, whoever that is). Infinity: no limit.
const crowdCache = new WeakMap();
function crowdLimits(p, M) {
  let byM = crowdCache.get(roleSure);
  if (!byM) crowdCache.set(roleSure, (byM = new Map()));
  const mk = JSON.stringify(M);
  if (byM.has(mk) && byM.get(mk).p === p) return byM.get(mk).lim;
  const isWith = (k) => k.type === 'with' && k.person === '@self';
  // (a rule for bandits applies to someone who, by now, has to be one: the hint says that too)
  const sureRoleIn = (k, i, MM) => {
    if (k.type === 'isRole') { const key = '@' + norm(k.role); return MM[key] === undefined && roleSure[key]?.yes.has(i) ? k.role : null; }
    return kids(k).map((c) => sureRoleIn(c, i, MM)).find(Boolean) || null;
  };
  const limitOf = (i, MM) => {
    // (n: how many others; ci: which of their clues or rules says so, for the hint to quote)
    let lim = { n: p.suspects[i].victim ? 1 : Infinity, ci: null };
    for (const [ci, k] of (p.suspects[i].constraints || []).entries()) {
      const rs = residual(p, MM, k, i);
      if (rs === null) return null; // (this person can't be it at all)
      for (const r of rs) {
        const m = r.type === 'company' ? r.n ?? Infinity
          : r.type === 'count' && !r.role && r.test && isWith(r.test) ? Math.min(r.n ?? Infinity, r.max ?? Infinity) : Infinity;
        if (m < lim.n) lim = { n: m, ci, as: sureRoleIn(k, i, MM) };
      }
    }
    return lim;
  };
  const own = p.suspects.map((s, i) => limitOf(i, M) ?? { n: Infinity, ci: null });
  const role = {};
  const holders = {};
  for (const r of p.roles || []) {
    const id = norm(r.id);
    const key = '@' + id;
    const open = isHiddenRole(r) && M[key] === undefined;
    const pos = Array(p.suspects.length).fill([0, 0]);
    // (a role that is known: who has it; a role that depends on the square: nothing to say here)
    if (!open && r.test) continue;
    const can = p.suspects.map((s, j) => j).filter((j) => (open ? !roleSure[key]?.no.has(j) : evalConstraint(p, { type: 'isRole', role: r.id }, j, pos, M)));
    const lims = can.map((j) => [j, open ? limitOf(j, { ...M, [key]: (r.count || 1) > 1 ? [j] : j }) : own[j]]).filter(([, l]) => l !== null);
    holders[id] = new Set(lims.map(([j]) => j));
    // (the loosest of them: it has to hold whoever it is)
    role[id] = lims.reduce((best, [j, l]) => (!best || l.n > best.n ? { ...l, by: j } : best), null) || { n: Infinity, ci: null };
  }
  const lim = { own, role, holders };
  byM.set(mk, { p, lim });
  return lim;
}
// "with a bandit who is beside the piano" while it is still open who the bandits are: rulesFor leaves such a clue out,
// but whoever it is, someone who may be a bandit has to be able to get there.
const openNeedCache = new WeakMap();
function openRoleNeeds(p, M, i) {
  let byM = openNeedCache.get(p);
  if (!byM) openNeedCache.set(p, (byM = new Map()));
  const mk = `${i}/${JSON.stringify(M)}`;
  if (byM.has(mk)) return byM.get(mk);
  const out = [];
  const walk = (k, ci) => {
    if (k?.type === 'all') { for (const c of k.of || []) walk(c, ci); return; }
    if (k?.type !== 'count' || !k.role || !atLeastOne(k) || M['@' + norm(k.role)] !== undefined) return;
    const def = (p.roles || []).find((r) => norm(r.id) === norm(k.role));
    if (def && isHiddenRole(def) && usable(p, k.test, M)) out.push({ k, ci });
  };
  (p.suspects[i].constraints || []).forEach(walk);
  byM.set(mk, out);
  return out;
}

// (row and column of every square, made once: this is asked millions of times)
const squareTables = new WeakMap();
function squaresOf(p) {
  let t = squareTables.get(p);
  if (!t) squareTables.set(p, (t = Array.from({ length: p.rows * p.cols }, (_, x) => Object.freeze([Math.floor(x / p.cols), x % p.cols]))));
  return t;
}
function propagate(p, placed, start, M, live = []) {
  const n = p.suspects.length;
  const mk = mkOf(M);
  const C = p.cols;
  const at2 = squaresOf(p);
  const rc = (x) => at2[x];
  const why = p.suspects.map(() => []);
  const rules = rulesFor(p, M);
  const unary = [];
  let cand;
  if (start) cand = start.map((s) => new Set(s));
  else {
    cand = p.suspects.map((s, i) => {
      const set = new Set();
      if (placed[i]) { set.add(placed[i][0] * C + placed[i][1]); unary.push(1); return set; }
      for (const x of unaryList(p, i, M, mk)) if (!excluded[i]?.has(x)) set.add(x);
      unary.push(set.size);
      return set;
    });
  }
  // per person: the counts their rules demand of other people ("at least one bandit with me"), as far as the
  // hidden facts in M tell which parts of their rules apply
  const needs = needsOf(p, M, rules);
  // per person: "above every knight" and the like, with the people it is about
  const each = p.suspects.map((s, i) => rules[i].filter((r) => !r._rule && needsAll(r)).flatMap((r) => residual(p, M, r, i) || [])
    .map((k) => ({ k, js: forbidsEach(p, k, i, M) })).filter((e) => e.js?.length));
  const crowd = crowdLimits(p, M);
  const demands = [...demandsOf(p)];
  let demandDead = null; // a demand of the page that not enough people can meet any more
  const initial = cand.map((s) => new Set(s)); // (to tell which helpers fell away on the way, see 'lost')
  const singleRound = cand.map((s, i) => (placed[i] ? -1 : s.size === 1 ? 0 : Infinity));
  const singleCell = cand.map((s) => (s.size === 1 ? [...s][0] : null));
  const playerFixed = (i) => !!placed[i];
  let dead = -1;
  let deadRound = Infinity;
  let collide = -1;
  const mayBeEmpty = [p.rows > n, p.cols > n];
  const speaksEmpty = rules.map((l) => l.some(saysEmpty));
  const mustLines = [new Set(), new Set()];
  let emptyLine = null; // a row (column) that needs someone while nobody can stand there any more
  const v = p.suspects.findIndex((x) => x.victim);

  for (let round = 1; round < 60 && round <= roundCap; round++) {
    const prev = cand.map((s) => new Set(s));
    const fixed = prev.map((s) => (s.size === 1 ? rc([...s][0]) : null));
    let changed = false;
    const drop = (i, x, reason) => {
      if (!cand[i].has(x) || playerFixed(i)) return;
      cand[i].delete(x);
      why[i].push({ ...reason, cell: x, round });
      changed = true;
    };

    // 1. someone who is certain takes their row and column
    fixed.forEach((f, j) => {
      if (!f) return;
      for (let i = 0; i < n; i++) {
        if (i === j) continue;
        for (const x of prev[i]) {
          const [r, c] = rc(x);
          // (which line: "column 3 is taken by Damien" says more than "the row or column of Damien")
          if (r === f[0] || c === f[1]) drop(i, x, { tech: 'block', j, axis: c === f[1] ? 1 : 0, line: c === f[1] ? f[1] : f[0] });
        }
      }
    });

    // 1b. "the only one who ...": nobody else can do that; "alone": nobody else in that area
    for (let i = 0; i < n; i++) {
      for (const k of rules[i]) {
        const ex = exclusive(k);
        if (ex)
          for (let j = 0; j < n; j++) {
            if (j === i) continue;
            for (const x of prev[j]) if (evalSelf(p, ex, j, x, M, n, mk)) drop(j, x, { tech: 'onlyOne', owner: i });
          }
        if (k.type === 'alone' || (k.type === 'company' && k.n === 0)) {
          const areaOf = (x) => cellAt(p, ...rc(x)).r;
          const regs = new Set([...prev[i]].map(areaOf));
          if (regs.size === 1) {
            // (sure: i stands somewhere certain; otherwise the hint says i can only be in that area any more)
            const reg = [...regs][0];
            for (let j = 0; j < n; j++) {
              if (j === i) continue;
              for (const x of prev[j]) if (areaOf(x) === reg) drop(j, x, { tech: 'alone', owner: i, reg, sure: prev[i].size === 1 });
            }
          }
          // the other way round: an area where someone else is in any case is no place for i
          for (let j = 0; j < n; j++) {
            if (j === i || !prev[j].size) continue;
            const rj = new Set([...prev[j]].map(areaOf));
            if (rj.size !== 1) continue;
            const reg = [...rj][0];
            for (const x of prev[i]) if (areaOf(x) === reg) drop(i, x, { tech: 'taken', owner: i, other: j, reg, sure: prev[j].size === 1 });
          }
        }
      }
    }

    // 2. a clue linking two people: every square must leave the other person somewhere to stand
    for (let i = 0; i < n; i++) {
      for (const k of rules[i].flatMap(pairParts)) {
        const refs = refsOf(p, k, M).filter((j) => j !== i);
        if (refs.length !== 1) continue;
        const j = refs[0];
        const memo = pairMemo(k, i, j, M, p.rows * C, pairCache, mk);
        const ok = (ci, cj) => {
          const slot = ci * p.rows * C + cj;
          if (memo[slot]) return memo[slot] === 1;
          const a = rc(ci);
          const b = rc(cj);
          let res = false;
          if (a[0] !== b[0] && a[1] !== b[1]) { // never two people in one row or column
            const pos = Array(n).fill(null);
            pos[i] = a;
            pos[j] = b;
            res = evalConstraint(p, k, i, pos, M);
          }
          memo[slot] = res ? 1 : 2;
          return res;
        };
        const tech = k._names ? 'names' : 'pair';
        const [atI, atJ] = [[...prev[i]], [...prev[j]]];
        if (!fixed[i]) for (const ci of prev[i]) if (!atJ.some((cj) => ok(ci, cj))) drop(i, ci, { tech, owner: i, other: j });
        if (!fixed[j]) for (const cj of prev[j]) if (!atI.some((ci) => ok(ci, cj))) drop(j, cj, { tech, owner: i, other: i });
      }
    }

    // 2a. "above every knight and every other noble": the same, for each of those people
    for (let i = 0; i < n; i++) {
      for (const { k, js } of each[i]) {
        const sub = { ...M, '@self': i };
        for (const j of js) {
          if (fixed[i] && fixed[j]) continue; // (judged in step 3)
          const memo = pairMemo(k, i, j, M, p.rows * C, pairCache, mk);
          const ok = (ci, cj) => {
            const slot = ci * p.rows * C + cj;
            if (!memo[slot]) {
              const a = rc(ci);
              const b = rc(cj);
              let res = false;
              if (a[0] !== b[0] && a[1] !== b[1]) {
                const pos = Array(n).fill(null);
                pos[i] = a;
                pos[j] = b;
                res = !evalConstraint(p, k.test, j, pos, sub);
              }
              memo[slot] = res ? 1 : 2;
            }
            return memo[slot] === 1;
          };
          const [atI, atJ] = [[...prev[i]], [...prev[j]]];
          if (!fixed[i]) for (const ci of prev[i]) if (!atJ.some((cj) => ok(ci, cj))) drop(i, ci, { tech: 'pair', owner: i, other: j });
          if (!fixed[j]) for (const cj of prev[j]) if (!atI.some((ci) => ok(ci, cj))) drop(j, cj, { tech: 'pair', owner: i, other: i });
        }
      }
    }

    // 2b. a clue that needs other people ("with a bandit", "someone was in the cell", "beside the fisher"): a
    // square where not enough of the people who could make it true can still get to is out
    for (let i = 0; i < n; i++) {
      for (const { k, ci } of needs[i]) {
        const need = k.min != null ? k.min : k.n;
        const role = k.role ? (p.roles || []).find((r) => norm(r.id) === norm(k.role)) : null;
        const roleOpen = role && isHiddenRole(role) && M['@' + norm(role.id)] === undefined;
        const sub = { ...M, '@self': i };
        // can j, on square y, make i's clue true with i on square x?
        const memos = [];
        const helps = (x, j, y) => {
          if (roleOpen && roleSure['@' + norm(role.id)]?.no.has(j)) return false; // (not in the memo: it changes)
          const memo = memos[j] || (memos[j] = pairMemo(k, i, j, M, p.rows * C, supportCache, mk));
          const slot = x * p.rows * C + y;
          if (!memo[slot]) {
            const a = rc(x);
            const b = rc(y);
            let res = false;
            if (b[0] !== a[0] && b[1] !== a[1]) {
              const pos = Array(n).fill(null);
              pos[i] = a;
              pos[j] = b;
              res = (!role || roleOpen || evalConstraint(p, { type: 'isRole', role: role.id }, j, pos, M))
                && (!k.test || evalConstraint(p, k.test, j, pos, sub));
            }
            memo[slot] = res ? 1 : 2;
          }
          return memo[slot] === 1;
        };
        // (every square of j that helps i on x, worked out once; and the last one that did, which nearly always still does)
        const spotsFor = (x, j) => {
          if (roleOpen && roleSure['@' + norm(role.id)]?.no.has(j)) return [];
          const memo = memos[j] || (memos[j] = pairMemo(k, i, j, M, p.rows * C, supportCache, mk));
          const all = (memo.spots ??= []);
          if (!all[x]) {
            all[x] = [];
            for (let y = 0; y < p.rows * C; y++) if (cellAt(p, Math.floor(y / C), y % C).occ && helps(x, j, y)) all[x].push(y);
          }
          return all[x];
        };
        const canHelp = (x, j) => {
          const list = spotsFor(x, j);
          if (!list.length) return false;
          const last = (memos[j].last ??= []);
          if (prev[j].has(last[x])) return true;
          for (const y of list) if (prev[j].has(y)) { last[x] = y; return true; }
          return false;
        };
        for (const x of prev[i]) {
          let sup = 0;
          const who = []; // the people who can make it true here (counted up to one more than needed)
          for (let j = 0; j < n && sup <= need; j++) {
            if (j === i) continue;
            if (canHelp(x, j)) { sup++; who.push(j); }
          }
          // lost: people who could have made it true here at the start, but whose squares for it fell away since:
          // the hint says why, or "only Elliot can still do it" would come out of the blue
          const lost = () => {
            const out = [];
            for (let j = 0; j < n && out.length < 6; j++) {
              if (j === i) continue;
              if (!placed[j]) for (const y of spotsFor(x, j)) if (initial[j].has(y) && !prev[j].has(y)) { out.push([j, y]); if (out.length >= 6) break; }
            }
            return out;
          };
          const reason = { tech: 'support', owner: i, role: k.role || null, company: !!k._company, ci: ci ?? null };
          // (two are needed, but whoever they are, they would all have to stand in one and the same row)
          if (sup >= need && need > 1) {
            const lines = [new Set(), new Set()];
            for (let j = 0; j < n && (lines[0].size < need || lines[1].size < need); j++) {
              if (j !== i) for (const y of prev[j]) if (helps(x, j, y)) { lines[0].add(Math.floor(y / C)); lines[1].add(y % C); }
            }
            const axis = lines.findIndex((l) => l.size < need);
            if (axis >= 0) { sup = 0; reason.few = { axis, need, lines: [...lines[axis]].sort((a, b) => a - b) }; }
          }
          if (sup < need) {
            // someone who is already in place and whose clue can't be met any more: a dead end
            if (playerFixed(i) && cand[i].has(x)) { why[i].push({ ...reason, lost: lost(), cell: x, round }); cand[i].delete(x); changed = true; }
            else if (cand[i].has(x) && !playerFixed(i)) drop(i, x, { ...reason, lost: lost() });
          } else if (sup === need && prev[i].size === 1) {
            // i is certain, and exactly as many people as needed can make it true: each of them has to
            if (who.some((j) => [...prev[j]].some((y) => !helps(x, j, y) && cand[j].has(y)))) {
              const gone = lost();
              for (const j of who) for (const y of prev[j]) if (!helps(x, j, y)) drop(j, y, { ...reason, tech: 'needed', owner: i, lost: gone });
            }
          }
        }
      }
    }

    // the same while i can still be on several squares: when only just enough people are left who can make the clue
    // true from any of them, those people have to be somewhere where they do ("Gaia needs a bandit beside the piano,
    // and only Albert can still be with her: then Albert is beside the piano")
    for (let i = 0; i < n; i++) {
      if (fixed[i] || prev[i].size > 40) continue;
      for (const { k, ci } of needs[i]) {
        const need = k.min != null ? k.min : k.n;
        const role = k.role ? (p.roles || []).find((r) => norm(r.id) === norm(k.role)) : null;
        const open = role && isHiddenRole(role) && M['@' + norm(role.id)] === undefined;
        const sub = { ...M, '@self': i };
        const memos = [];
        const can = (j) => !open || !roleSure['@' + norm(role.id)]?.no.has(j);
        const helps = (x, j, y) => {
          const memo = memos[j] || (memos[j] = pairMemo(k, i, j, M, p.rows * C, supportCache, mk));
          const slot = x * p.rows * C + y;
          if (!memo[slot]) {
            const a = rc(x), b = rc(y);
            let res = false;
            if (b[0] !== a[0] && b[1] !== a[1]) {
              const pos = Array(n).fill(null);
              pos[i] = a;
              pos[j] = b;
              res = (!role || open || evalConstraint(p, { type: 'isRole', role: role.id }, j, pos, M)) && (!k.test || evalConstraint(p, k.test, j, pos, sub));
            }
            memo[slot] = res ? 1 : 2;
          }
          return memo[slot] === 1;
        };
        const some = (j, y) => { for (const x of prev[i]) if (helps(x, j, y)) return true; return false; };
        const who = [];
        for (let j = 0; j < n && who.length <= need; j++) if (j !== i && can(j)) for (const y of prev[j]) if (some(j, y)) { who.push(j); break; }
        if (who.length !== need) continue;
        let gone = null;
        const lost = () => {
          if (gone) return gone;
          gone = [];
          for (let j = 0; j < n; j++) if (j !== i && can(j) && !who.includes(j) && !placed[j]) for (const y of initial[j]) if (!prev[j].has(y) && some(j, y)) { gone.push([j, y]); if (gone.length > 40) return gone; }
          return gone;
        };
        for (const j of who) for (const y of prev[j]) if (!some(j, y)) drop(j, y, { tech: 'needed', owner: i, role: k.role || null, company: !!k._company, ci: ci ?? null, lost: lost() });
      }
    }

    // 2b'. a full area. "Georgia was in the hall with a bandit" and "every bandit was alone with someone": then the
    // hall holds Georgia and that bandit, and nobody else can be there. Counted per area: who is there in any case,
    // whom they need with them, and how many there may be at most.
    const areaAt = (x) => cellAt(p, ...rc(x)).r;
    const inAreas = prev.map((s) => new Set([...s].map(areaAt)));
    const leastIn = new Map(); // (per area: who is there in any case, and how many they need with them)
    for (const reg of new Set(inAreas.flatMap((s) => [...s]))) {
      const sure = p.suspects.map((s, i) => i).filter((i) => inAreas[i].size === 1 && inAreas[i].has(reg));
      if (!sure.length) continue;
      leastIn.set(reg, { sure, ex: { n: 0, w: null } });
      // what the people there need: { s, id: role or null, m: how many, who: those who can still be it, ci }
      const wants = sure.flatMap((s) => needs[s].filter(({ k }) => k.test?.type === 'with' && k.test.person === '@self' && !(k.role && !crowd.holders[norm(k.role)]))
        .map(({ k, ci }) => {
          const id = k.role ? norm(k.role) : null;
          return { s, id, role: k.role || null, company: !!k._company, ci: ci ?? null, m: k.min != null ? k.min : k.n, who: p.suspects.map((q, j) => j).filter((j) => j !== s && inAreas[j].has(reg) && (!id || crowd.holders[id].has(j))) };
        }));
      // only just enough people left who can come: they have to be there
      for (const w of wants)
        if (w.who.length === w.m && !fixed[w.s])
          for (const j of w.who) for (const y of prev[j]) if (areaAt(y) !== reg) drop(j, y, { tech: 'needed', owner: w.s, role: w.role, company: w.company, ci: w.ci, lost: [] });
      // the lowest limit that holds here, and whose it is
      let limit = { n: Infinity };
      for (const w of wants) if (w.id && crowd.role[w.id].n < limit.n) limit = { ...crowd.role[w.id], role: w.role, w };
      for (const s of sure) if (crowd.own[s].n < limit.n) limit = { ...crowd.own[s], j: s, by: s };
      const extra = (i) => wants.reduce((best, w) => {
        const more = w.m - sure.filter((j) => j !== w.s && w.who.includes(j)).length - (i >= 0 && !sure.includes(i) && w.who.includes(i) ? 1 : 0);
        return more > best.n ? { n: more, w } : best;
      }, { n: 0, w: null });
      const why1 = (i, lim, ex) => ({ tech: 'full', reg, lim: lim.n, limJ: lim.j ?? null, limRole: lim.role || null, limBy: lim.by, limCi: lim.ci, limAs: lim.as || null, limNeed: lim.w ? { j: lim.w.s, ci: lim.w.ci } : null, over: i < 0, who: sure.filter((j) => j !== i), extra: ex.n, extraRole: ex.w?.role || null, extraBy: ex.w?.s ?? null, extraCi: ex.w?.ci ?? null });
      const now0 = extra(-1);
      leastIn.set(reg, { sure, ex: now0 });
      if (sure.length + now0.n > limit.n + 1) {
        // more people than fit already: someone there has nowhere to go
        const i = [now0.w?.s, limit.j, ...sure].find((j) => j != null && !playerFixed(j)) ?? sure[0];
        const reason = why1(-1, limit, now0);
        for (const x of prev[i]) {
          if (!playerFixed(i)) drop(i, x, reason);
          else if (cand[i].has(x)) { why[i].push({ ...reason, cell: x, round }); cand[i].delete(x); changed = true; }
        }
        continue;
      }
      for (let i = 0; i < n; i++) {
        if (sure.includes(i) || !inAreas[i].has(reg)) continue;
        const lim = crowd.own[i].n < limit.n ? { ...crowd.own[i], j: i, by: i } : limit;
        const ex = extra(i);
        if (sure.length + 1 + ex.n <= lim.n + 1) continue;
        for (const x of prev[i]) if (areaAt(x) === reg) drop(i, x, why1(i, lim, ex));
      }
    }

    // 2b''. an area that fills its rows: "Adonis was with two others, so three people are in the dining room; it has three
    // rows and three columns, so nobody else can be in those, wherever they are". And with fewer rows than people it
    // can't be. (who they need with them can be a role: "Georgia was there with a bandit")
    const lostFrom = (test) => {
      const out = [];
      for (let j = 0; j < n && out.length < 6; j++) if (!placed[j]) for (const y of initial[j]) if (!prev[j].has(y) && test(j, y)) { out.push([j, y]); if (out.length >= 6) break; }
      return out;
    };
    for (const [reg, { sure, ex }] of leastIn) {
      const least = sure.length + ex.n;
      if (least < 2) continue;
      const linesOf = [new Set(), new Set()];
      for (const s of prev) for (const x of s) if (areaAt(x) === reg) { linesOf[0].add(rc(x)[0]); linesOf[1].add(rc(x)[1]); }
      for (const axis of [0, 1]) {
        const lines = [...linesOf[axis]].sort((a, b) => a - b);
        if (lines.length > least) continue;
        const reason = { tech: 'fillup', reg, axis, lines, least, who: sure, extra: ex.n, extraRole: ex.w?.role || null, extraBy: ex.w?.s ?? null, extraCi: ex.w?.ci ?? null,
          over: lines.length < least, lost: lostFrom((j, y) => areaAt(y) === reg && !lines.includes(rc(y)[axis])) };
        if (reason.over) {
          const i = sure.find((j) => !playerFixed(j));
          if (i !== undefined) for (const x of prev[i]) drop(i, x, reason);
          continue;
        }
        for (let i = 0; i < n; i++) for (const x of prev[i]) if (areaAt(x) !== reg && lines.includes(rc(x)[axis])) drop(i, x, reason);
      }
    }

    // 2b'''. how many areas are empty: see areaCount
    const count = areaCount(p, rules, prev);
    if (count) {
      const { occ, need, open: usable } = count;
      if (occ.length >= need && usable.size > need) {
        const told = occ.slice(0, need);
        const at = new Set(told.map((o) => o.reg));
        const lost = lostFrom((j, y) => told.some((o) => o.how === 'line' && rc(y)[o.axis] === o.line && areaAt(y) !== o.reg));
        const reason = { tech: 'voids', n: count.n, occ: told, all: occ, rule: ruleRef(count.rule), lost };
        const over = occ.length > need;
        if (over) {
          const i = occ.flatMap((o) => (o.how === 'sure' ? o.who : [])).find((j) => !playerFixed(j));
          if (i !== undefined) for (const x of prev[i]) drop(i, x, { ...reason, over });
        } else for (let i = 0; i < n; i++) for (const x of prev[i]) if (!at.has(areaAt(x))) drop(i, x, reason);
      } else if (usable.size <= need) {
        const empty = p.regions.map((g) => g.id).filter((g) => !usable.has(g));
        const left = { n: count.n, empty, lost: lostFrom((j, y) => empty.includes(areaAt(y))) };
        for (const reg of usable.size === need ? usable : empty)
          if (!demands.some((d) => d.test.type === 'in' && d.test.region === reg)) demands.push({ k: count.rule, test: { type: 'in', region: reg }, min: 1, left });
      }
    }

    // 2c. what the page demands of everybody together ("next to every type of object at least one person"): a square
    // that leaves too few people who can still do it is out; often only one person is left for it
    for (let d = 0; d < demands.length && !demandDead; d++) {
      const { test, min } = demands[d];
      const memos = p.suspects.map((s, j) => selfMemo(p, test, j, mk));
      const does = (j, x) => (memos[j][x] ? memos[j][x] === 1 : evalSelf(p, test, j, x, M, n, mk, memos[j]));
      const can = prev.map((set, j) => [...set].filter((x) => does(j, x)));
      if (prev.filter((set, j) => set.size && can[j].length === set.size).length >= min) continue; // (met already)
      const who = can.map((l, j) => (l.length ? j : -1)).filter((j) => j >= 0);
      // what the hint tells: the squares for it that are taken by someone who is certain, and why others can't use the rest
      let told = null;
      const tell = () => {
        if (told) return told;
        const taken = [];
        const lost = [];
        const spots = [];
        const could = []; // (who could have used the taken squares)
        for (let x = 0; x < p.rows * C; x++) {
          const b = rc(x);
          if (!cellAt(p, ...b).occ || !p.suspects.some((s, j) => does(j, x))) continue;
          spots.push(b);
          const by = fixed.findIndex((q, j) => q && !can[j].includes(x) && (q[0] === b[0] || q[1] === b[1]));
          if (by >= 0) {
            const axis = fixed[by][1] === b[1] ? 1 : 0;
            if (!taken.some((l) => l.axis === axis && l.line === b[axis])) taken.push({ axis, line: b[axis], by });
            for (let j = 0; j < n; j++) if (j !== by && !placed[j] && !could.includes(j) && initial[j].has(x) && does(j, x)) could.push(j);
            continue;
          }
          for (let j = 0; j < n; j++) if (!placed[j] && initial[j].has(x) && !prev[j].has(x)) lost.push([j, x]);
        }
        told = { taken, lost, spots, could };
        return told;
      };
      if (who.length < min) { demandDead = { ...demands[d], d, ...tell() }; break; }
      // (can j still do it while someone else stands on x? the same for whoever that is, so asked once)
      const besides = can.map(() => new Uint8Array(p.rows * C));
      const stillCan = (j, x, r, c) => {
        if (!besides[j][x]) besides[j][x] = can[j].some((y) => Math.floor(y / C) !== r && y % C !== c) ? 1 : 2;
        return besides[j][x] === 1;
      };
      for (let i = 0; i < n; i++) {
        const others = who.filter((j) => j !== i);
        const must = others.length < min;
        for (const x of prev[i]) {
          if (does(i, x)) continue;
          const [r, c] = rc(x);
          let sup = 0;
          if (!must) for (const j of others) if (stillCan(j, x, r, c) && ++sup >= min) break;
          if (!must && sup >= min) continue;
          const reason = { tech: 'demand', d, ...(demands[d].left ? { left: demands[d].left } : {}), rule: ruleRef(demands[d].k), role: demands[d].k._role || null, test, min, must, who, ...(must ? tell() : { spots: tell().spots }) };
          if (!must && min === 1) {
            // how standing here takes the last squares for it: they all lie in this column and / or row, and the
            // others are taken already ("column 4 is taken then, and column 6 by Katrijn")
            const left = others.flatMap((j) => can[j]).map(rc);
            reason.own = left.every((q) => q[1] === c) ? [{ axis: 1, line: c }] : left.every((q) => q[0] === r) ? [{ axis: 0, line: r }] : [{ axis: 1, line: c }, { axis: 0, line: r }];
            reason.taken = tell().taken.filter((l) => l.by !== i && tell().spots.some((q) => q[l.axis] === l.line && !reason.own.some((o) => q[o.axis] === o.line)));
          }
          if (!playerFixed(i)) drop(i, x, reason);
          else if (cand[i].has(x)) { why[i].push({ ...reason, cell: x, round }); cand[i].delete(x); changed = true; }
        }
      }
    }
    if (demandDead) { dead = n; deadRound = round; break; }

    const fixedKey = fixed.map((q) => (q ? q[0] * C + q[1] : '')).join();
    // 3. with everybody who is certain in place, a square must not break anyone's clue (or the victim rule)
    for (let i = 0; i < n; i++) {
      if (fixed[i]) continue;
      // (the same people certain on the same squares: a square that was fine then is fine now)
      const fine = fineMemo(p, `${i}/${fixedKey}/${mk}`);
      for (const x of prev[i]) {
        if (fine[x]) continue;
        const pos = fixed.map((f, j) => (j === i ? null : f));
        const me = rc(x);
        if (pos.some((q) => q && (q[0] === me[0] || q[1] === me[1]))) continue; // handled by 'block'
        pos[i] = me;
        if (!victimOkPartial(p, pos)) { drop(i, x, { tech: 'victim' }); continue; }
        let bad = rules[i].find((k) => (isRelational(k) ? !evalConstraint(p, k, i, pos, M) : !evalSelf(p, k, i, x, M, n, mk)));
        let owner = i;
        if (!bad)
          for (let j = 0; j < n && !bad; j++) {
            if (j === i || !pos[j]) continue;
            bad = rules[j].find((k) => isRelational(k) && !evalConstraint(p, k, j, pos, M));
            owner = j;
          }
        if (!bad) fine[x] = 1;
        if (bad && bad._role) {
          // a role held by a fixed number of people (a task): name the role, and who already has it
          const role = (p.roles || []).find((r) => r.id === bad._role);
          const holders = pos.map((q, j) => (q && j !== i && role?.test && evalConstraint(p, role.test, j, pos, M) ? j : -1)).filter((j) => j >= 0);
          const mine = role?.test && evalConstraint(p, role.test, i, pos, M);
          drop(i, x, { tech: 'role', role: bad._role, holders: mine ? holders : [] });
        } else if (bad) drop(i, x, { tech: 'clash', owner, others: pos.map((q, j) => (q && j !== i ? j : -1)).filter((j) => j >= 0) });
      }
    }

    // 3b. the victim was alone with exactly one other person: somebody must be able to join them
    if (v >= 0) {
      const canJoin = (j, reg, vx) => [...prev[j]].some((y) => {
        const [r, c] = rc(y);
        return cellAt(p, r, c).r === reg && (vx === null || (r !== vx[0] && c !== vx[1]));
      });
      for (const x of prev[v]) {
        const vx = rc(x);
        const reg = cellAt(p, ...vx).r;
        if (!p.suspects.some((s, j) => j !== v && canJoin(j, reg, vx))) drop(v, x, { tech: 'victimMate' });
      }
      const regs = new Set([...prev[v]].map((x) => cellAt(p, ...rc(x)).r));
      if (regs.size === 1) {
        const reg = [...regs][0];
        const mates = p.suspects.map((s, j) => j).filter((j) => j !== v && canJoin(j, reg, null));
        if (mates.length === 1) for (const y of prev[mates[0]]) if (cellAt(p, ...rc(y)).r !== reg) drop(mates[0], y, { tech: 'murderer', reg });
      }
    }

    // which rows / columns each person can still use, as bit masks
    const masks = [0, 1].map((axis) => prev.map((set) => { let m = 0; for (const x of set) m |= 1 << (axis ? x % C : Math.floor(x / C)); return m; }));
    const bits = (m) => { let c = 0; while (m) { m &= m - 1; c++; } return c; };

    // 4. a row (column) that must hold someone, while only one person can still stand there
    // (with more rows than people: only those that can't be one of the empty ones, and the empty ones are out)
    const spare = [0, 1].map((axis) => (!mayBeEmpty[axis] ? null
      : emptyLines(p, rules, prev.map((s, i) => (fixed[i] || speaksEmpty[i] ? s : initial[i])), initial, axis)));
    for (const [axis, size] of [[0, p.rows], [1, p.cols]]) {
      if (size !== n && !spare[axis]) continue;
      if (spare[axis]) {
        for (const l of spare[axis].must) mustLines[axis].add(l);
        for (let i = 0; i < n; i++) for (const x of prev[i]) if (!spare[axis].ok(i, x)) drop(i, x, { tech: 'empties', tight: spare[axis].tell, axis, sure: spare[axis].none.has(rc(x)[axis]), line: rc(x)[axis] });
      }
      for (let line = 0; line < size; line++) {
        if (spare[axis] && !spare[axis].must.has(line)) continue;
        const who = [];
        for (let i = 0; i < n; i++) if (masks[axis][i] & (1 << line)) who.push(i);
        if (who.length === 1) for (const x of prev[who[0]]) if (rc(x)[axis] !== line) drop(who[0], x, { tech: axis ? 'colNeed' : 'rowNeed', line, ...(spare[axis] ? { tight: spare[axis].tell } : {}) });
      }
    }

    // 5. k people who together fit in only k rows (columns): nobody else can use those rows
    const open = p.suspects.map((s, i) => i).filter((i) => !fixed[i]);
    const openGroups = { 2: open.length > 2 ? groupsOf(open, 2) : [], 3: open.length > 3 ? groupsOf(open, 3) : [] };
    for (const axis of [0, 1]) {
      for (const k of [2, 3]) {
        if (open.length <= k) continue;
        for (const group of openGroups[k]) {
          let m = 0;
          for (const g of group) m |= masks[axis][g];
          if (bits(m) !== k) continue;
          const sorted = [];
          for (let l = 0; l < 31; l++) if (m & (1 << l)) sorted.push(l);
          for (let i = 0; i < n; i++) {
            if (group.includes(i) || !(masks[axis][i] & m)) continue;
            for (const x of prev[i]) if (m & (1 << rc(x)[axis])) drop(i, x, { tech: axis ? 'groupCols' : 'groupRows', group, lines: sorted });
          }
        }
      }
    }

    // 6. a hidden fact down to a few possibilities: what falls away in every one of them, falls away
    if (!changed && live.length) {
      for (const f of live) {
        const runs = f.values.map((val) => propagate(p, placed, cand, { ...M, [f.key]: val }));
        if (runs.some((r) => r.dead >= 0)) continue;
        for (let i = 0; i < n; i++)
          for (const x of [...cand[i]]) if (runs.every((r) => !r.cand[i].has(x))) drop(i, x, { tech: 'cases', key: f.key, values: f.values });
        if (changed) break;
      }
    }

    cand.forEach((s, i) => {
      if (s.size === 1 && singleRound[i] === Infinity) { singleRound[i] = round; singleCell[i] = [...s][0]; }
      if (s.size === 0 && dead < 0) { dead = i; deadRound = round; }
    });
    // two people who are both down to one square in the same row or column: a dead end right away (it is the
    // real reason, and clearer than whatever clue happens to break a round later because of it)
    if (dead < 0) {
      const single = cand.map((s, i) => (s.size === 1 ? rc([...s][0]) : null));
      for (let a = 0; a < n && dead < 0; a++)
        for (let b = a + 1; b < n && dead < 0; b++)
          if (single[a] && single[b] && (single[a][0] === single[b][0] || single[a][1] === single[b][1])) {
            dead = playerFixed(b) ? a : b;
            collide = dead === a ? b : a;
            deadRound = round;
          }
    }
    // every row (column) needs one person when there are as many people as rows: one that nobody can use any more
    // is a dead end as well ("then nobody can be in row 6 any more")
    if (dead < 0) {
      for (const [axis, size] of [[0, p.rows], [1, p.cols]]) {
        if (emptyLine) continue;
        for (let line = 0; line < size && !emptyLine; line++)
          if ((size === n || mustLines[axis].has(line)) && !cand.some((s) => [...s].some((x) => rc(x)[axis] === line))) emptyLine = { axis, line };
      }
      if (emptyLine) { dead = n; deadRound = round; }
    }
    if (dead >= 0 || !changed) break;
  }
  return { cand, why, singleRound, singleCell, unary, dead, deadRound, collide, emptyLine, demandDead, rc };
}

// A value of the hidden facts can contradict a person's own clues without looking at the board at all: "Hugo was with
// a bandit" and "a bandit is never with another bandit" can't both hold if Hugo is a bandit. Simplify each person's
// rules under M (roles, gender and victim are known there) and look for two counts of the same thing that can't
// both be met. Returns { i, role } of the first such person, or null.
// What person i's rule k comes down to once the hidden facts M are known (roles, gender, victim): null when it fails
// outright, otherwise the parts that must all hold ([] = nothing to go on, e.g. an "or" that is still open).
function residual(p, M, k, i) {
  const n = p.suspects.length;
  // the facts checked here don't depend on the square, but the person has to stand somewhere to be judged at all
  const at = () => { const q = Array(n).fill(null); q[i] = [0, 0]; return q; };
  const hiddenRoleKey = (x) => (x.type === 'isRole' && isHiddenRole((p.roles || []).find((r) => norm(r.id) === norm(x.role)) || {}) ? '@' + norm(x.role) : null);
  const sureOf = (x) => { const key = hiddenRoleKey(x); const s = key && M[key] === undefined ? roleSure[key] : null; return s && (s.yes.has(i) || s.no.has(i)) ? s.yes.has(i) : undefined; };
  const factual = (x) => x && (x.type === 'gender' || x.type === 'isVictim'
    || (hiddenRoleKey(x) && (M[hiddenRoleKey(x)] !== undefined || sureOf(x) !== undefined)));
  const truth = (x) => (hiddenRoleKey(x) && M[hiddenRoleKey(x)] === undefined ? sureOf(x) : evalConstraint(p, x, i, at(), M));
  if (!k) return [];
  if (k.type === 'all') {
    const out = [];
    for (const c of k.of || []) { const r = residual(p, M, c, i); if (r === null) return null; out.push(...r); }
    return out;
  }
  if (k.type === 'any') {
    const rs = (k.of || []).map((c) => residual(p, M, c, i)).filter((r) => r !== null);
    if (!rs.length) return null;
    if (rs.length === 1) return rs[0];
    // ("in row 3 or in row 6": more ways left, one of them has to hold; a way that asks nothing more settles it)
    return rs.some((r) => !r.length) ? [] : [{ type: 'any', of: rs.map((r) => (r.length === 1 ? r[0] : { type: 'all', of: r })), ...(k.text ? { text: k.text } : {}) }];
  }
  if (k.type === 'not') return factual(k.of) ? (truth(k.of) ? null : []) : [];
  if (factual(k)) return truth(k) ? [] : null;
  return [k];
}

function factClash(p, M) {
  const n = p.suspects.length;
  const residualOf = (k, i) => residual(p, M, k, i);
  const rules = rulesFor(p, M);
  for (let i = 0; i < n; i++) {
    const atoms = [];
    for (const k of rules[i]) {
      const r = residualOf(k, i);
      if (r === null) return { i, role: null };
      atoms.push(...r);
    }
    const bounds = new Map();
    for (const k of atoms) {
      if (k.type !== 'count') continue;
      const key = JSON.stringify([k.role || null, k.test || null]);
      const b = bounds.get(key) || { lo: 0, hi: Infinity, role: k.role };
      if (k.n != null) { b.lo = Math.max(b.lo, k.n); b.hi = Math.min(b.hi, k.n); }
      if (k.min != null) b.lo = Math.max(b.lo, k.min);
      if (k.max != null) b.hi = Math.min(b.hi, k.max);
      bounds.set(key, b);
      if (b.lo > b.hi) return { i, role: k.role || null };
    }
  }
  return null;
}

// The hidden facts still open under knowledge M: [{ key, kind: 'role'|'area', values: [...] }]
function openFacts(p, M, K) {
  const out = [];
  const allowed = (key, vals) => (K[key] ? vals.filter((v) => K[key].some((w) => sameValue(v, w))) : vals);
  for (const role of (p.roles || []).filter(isHiddenRole)) {
    const key = '@' + norm(role.id);
    if (M[key] !== undefined) continue;
    const values = allowed(key, nameMappings({ ...p, regions: [], unknownNames: [], roles: [role] }).map((m) => m[key]));
    out.push({ key, kind: 'role', role, values });
  }
  const used = new Set(Object.entries(M).filter(([k]) => !k.startsWith('@')).map(([, v]) => v));
  for (const reg of p.regions) {
    if (reg.name || M[reg.id] !== undefined) continue;
    const values = allowed(reg.id, (p.unknownNames || []).filter((nm) => !used.has(nm)));
    if (values.length) out.push({ key: reg.id, kind: 'area', region: reg, values });
  }
  return out;
}
const sameValue = (a, b) => JSON.stringify(Array.isArray(a) ? [...a].sort() : a) === JSON.stringify(Array.isArray(b) ? [...b].sort() : b);

// How long a hint may think (ms). The searches use it instead of fixed size limits.
const BUDGET = 2500;
// when the current hint has to stop thinking (the deep case splits in tryCase check it too)
let stopAt = Infinity;
// how a hint names a rule: its own words, or the chapter it comes from
const ruleRef = (r) => (r.text ? { text: r.text } : { chapter: r._chapter });

// A rule of the puzzle or its chapter that makes "person i on square x" impossible at a glance: with the people
// already placed, that rule alone (plus one person per row and column) can no longer be met, whatever the others'
// clues say. That is the simplest reason there is, so hints give it before any longer story. Returns the rule or null.
const glanceCache = new WeakMap();
// A rule with every count's lower bound dropped ("at least 1" goes, "at most 1" and the upper side of "exactly 2"
// stay); the rest of the rule as it was.
function atMostOnly(k) {
  if (Array.isArray(k)) return k.map(atMostOnly);
  if (!k || typeof k !== 'object') return k;
  const out = {};
  for (const [key, v] of Object.entries(k)) out[key] = atMostOnly(v);
  if (k.type === 'count') {
    delete out.min;
    if (k.n != null) { out.max = k.max != null ? Math.min(k.max, k.n) : k.n; delete out.n; }
  }
  // (exactly four empty areas: too many people in different areas breaks it, too few so far doesn't)
  if (k.type === 'emptyAreas') {
    delete out.max;
    if (k.n != null) { out.min = k.n; delete out.n; }
  }
  return out;
}
// nothing left to break once the "at least"s are out: no need to search for a clash at all
const alwaysTrue = (k) => (k.type === 'emptyAreas' ? !k.min && k.n == null && k.max == null : k.type === 'count' ? k.n == null && k.min == null && k.max == null
  : k.type === 'all' ? kids(k).every(alwaysTrue) : k.type === 'any' ? kids(k).some(alwaysTrue) : false);
function ruleClash(p, placed, i, x) {
  const rules = [...new Set((p.suspects[0]?.constraints || []).filter((k) => k._rule && !k._role && (k.text || k._chapter) && !alwaysTrue(atMostOnly(k))))];
  if (!rules.length) return null;
  const C = p.cols;
  const fixed = placed.map((q) => q);
  fixed[i] = [Math.floor(x / C), x % C];
  const at = (j) => (fixed[j] ? [{ type: 'row', n: fixed[j][0] + 1 }, { type: 'col', n: fixed[j][1] + 1 }] : []);
  // (at a glance means quick: a search that needs long to prove it was no glance, so it counts as "can still hold")
  // (the rule only for the people standing fixed: "a noble always stands in a noble area" broken by this square and
  // the people placed, not by someone else who would have no room left further on; that takes a story to show)
  const ok = (extra) => {
    const q = { ...p, rules: [], chapterRules: [], suspects: p.suspects.map((s, j) => ({ ...s, constraints: [...at(j), ...(fixed[j] ? extra : [])] })) };
    const res = solve(q, { limit: 1, until: Date.now() + 120 });
    return res.aborted || res.solutions.length > 0;
  };
  let memo = glanceCache.get(p);
  if (!memo) glanceCache.set(p, (memo = new Map()));
  const key = JSON.stringify(fixed);
  if (memo.has(key)) return memo.get(key);
  // (if the square is impossible even without any rule, e.g. a taken row, that is not the rule's doing)
  // A rule that only asks for "at least" some people ("next to every type of object at least one person", "no empty
  // area") is never broken by the people standing fixed: it fails only because the others would have no room left,
  // which takes a whole line of reasoning. So the rule counts here only if it also fails with every "at least" taken
  // out ("exactly one on a chair" keeps its "at most one": a second person on a chair breaks it at once).
  let hit = null;
  // (one board that meets all of them at once, as nearly always, settles it: no rule clashes. And when that search
  // runs out of time, the ones below, with less to go on, do too)
  if (!ok(rules.map(atMostOnly)) && ok([])) for (const r of rules) if (!ok([r]) && !ok([atMostOnly(r)])) { hit = r; break; }
  memo.set(key, hit);
  return hit;
}

// squares an earlier hint already ruled out for someone (per suspect a Set of cell index): they start out gone
let excluded = [];
// what is already sure about hidden roles while the fact itself is still open ("Bobby is a bandit in every
// possibility that is left", "Hugo in none"): { '@role': { yes: Set, no: Set } }
let roleSure = {};
// the most squares a person may have to be used for a case split in tryCase (the quick sweep uses fewer)
let splitMax = 8;
// hidden facts with many possibilities ("who are the two bandits": dozens of pairs). Too costly to split over for
// every square tried, so only in the last search, when nothing else turned up: "suppose ... then whoever the
// bandits are, it goes wrong", each possibility checked directly.
let bigFacts = [];
// a story about a whole area tells why the others can't help any more in lines of its own ("nobody else fits in"),
// once for everybody, and not behind every square
let lostAsLines = false;
// how far a line of thought is followed: a general rule may stop halfway, at the step that clears the most
let roundCap = Infinity;
// how long a hint may get (in lines to read, see readLength) before a smaller step is given instead
const LONG_READ = 14;
// a story about one square that is longer than this only when there is no shorter step of any kind (see shorterStep)
const LONG_SQUARE = 5;
// and how long when it settles somebody at once: that is worth some more reading
const LONG_SETTLE = 24;
// how many lines may be told about others before the reason why somebody stands somewhere
const BEFORE_MOST = 3;
// only stories that go through the few ways a clue can still be met (see helperSplits): short, and quick to find
let helpOnly = false;

// The next hint for the current board.
// `placed`: the player's (correct) placements; `sol`: the solution; `K`: what the player knows about hidden facts,
// { key: [still possible values] }; `truth`: the hidden facts of the solution ({ key: value }, where certain).
// Returns { kind: 'deduce'|'trial'|'fact'|'narrow'|'cases', ... } or null when everybody is placed.
// `marks`: what the player marked themself, { notes: [per suspect [[r,c],...]], xs: [[r,c],...] }. Correct marks are
// what the player already worked out, so the reasoning starts from there (wrong marks are pointed out before this).
export function nextHint(p, placed, sol, K = {}, truth = {}, marks = {}) {
  hintBase = null;
  const h = oneHint(p, placed, sol, K, truth, marks);
  // Notes that are only wrong because somebody else has to stand in that row or column: then that somebody is the hint
  // (once they stand there those notes go by themselves), not the same story again for everybody noted in that line.
  if (h?.kind === 'notes' && hintBase) {
    const viaOf = (w) => (w.via || []).find((v) => !placed[v.j] && (v.marks || v.steps.length) && v.cell[0] === sol[v.j][0] && v.cell[1] === sol[v.j][1]);
    const v = h.wrong.every(viaOf) && viaOf(h.wrong[0]);
    if (v) {
      const own = unaryCells(p, v.j, hintBase.M);
      return { kind: 'deduce', i: v.j, cell: sol[v.j], unary: own.length, unaryCells: own, steps: v.steps, marks: v.marks, all: p.rows * p.cols, effect: { kind: 'place', i: v.j, cell: sol[v.j] } };
    }
    const keep = (x) => { x.wrong = x.wrong.filter((w) => !viaOf(w)); return x.wrong.length; };
    keep(h);
    hintBase.plain = (hintBase.plain || []).filter(keep);
  }
  // (notes that are wrong while more than one stays possible: then the hint ends there, without giving the square away)
  if (h?.kind === 'notes') {
    const mine = marks.notes?.[h.i]?.length || 0;
    h.partial = mine - h.wrong.length > 1;
    h.out = h.wrong.map((w) => w.cell);
  }
  if (!h) return h;
  if (!hintBase) return retellHint({ ...h, effect: effectOf(h, marks) });
  // (a hint about people not noted yet: first a fact about them that follows from the page itself, see early)
  const first = (x) => { const who = unseenIn(x, hintBase.unseen); return who.size ? hintBase.early(who) : null; };
  let res = first(h);
  if (!res) {
    res = (isSmall(h) && chainHint(h, hintBase)) || (h.kind === 'notes' && tidyHint(h, hintBase)) || h;
    if (res !== h) res = first(res) || res;
  }
  // (a hint in steps that places somebody halfway: that is the hint; the rest follows once they stand there)
  res = (res.parts || []).find((x) => x.kind === 'general' && effectOf(x, marks)?.kind === 'place') || res;
  // (nothing to do on the board after it, only something to remember: rather a hint that does change the board)
  if (!effectOf(res, marks) && ['general', 'exclude', 'chain'].includes(res.kind)) {
    const other = hintBase.early();
    if (other && effectOf(other, marks)) res = other;
  }
  // (people the player has no notes for, whom the hint leaves out without a word; in a hint in steps said once)
  if (hintBase.leftOut) {
    const said = new Set();
    for (const x of res.parts || [res]) {
      const also = hintBase.leftOut(x).filter((q) => !q.cells.every((c) => said.has(`${q.i}/${c}`)));
      for (const q of also) for (const c of q.cells) said.add(`${q.i}/${c}`);
      if (also.length) x.also = also;
      // (somebody who is told about in both ways: once is enough)
      if (also.length && x.before?.length) {
        const same = (c, q) => c.narrow && c.j === q.i;
        const covers = (c, q) => c.out.every((o) => q.cells.some((y) => String(y) === String(o)));
        x.before = x.before.filter((c) => !also.some((q) => same(c, q) && covers(c, q)));
        x.also = also.filter((q) => !x.before.some((c) => same(c, q)));
      }
    }
  }
  // ("Amenku can only be on these 8 squares", while they are not noted yet: then that is what to note)
  if (res.rule === 'area' && res.whole && !res.note && hintBase.unseen(res.i) && res.left.length > 1 && res.left.length <= 20) { res.note = true; res.stay = res.left; }
  res.effect = effectOf(res, marks);
  return retellHint(res);
}

// What the player can do on the board with a hint: put somebody down, take notes away, note somebody, put crosses.
// null: nothing, it is only something to know (the game remembers it then).
function effectOf(h, marks) {
  const noted = ([j, r, c]) => (marks.notes?.[j] || []).some(([a, b]) => a === r && b === c);
  if (h.cell && !h.partial && h.kind !== 'mistake') return { kind: 'place', i: h.i, cell: h.cell };
  const one = h.kind === 'general' && h.rule === 'only' && h.who.length === 1 ? h.who[0] : null;
  if (one !== null && h.at.length === 1) return { kind: 'place', i: one, cell: h.at[0] };
  const drop = (h.out || []).map((o) => (o.length === 3 ? o : [h.i, ...o])).filter(noted);
  if (drop.length) return { kind: 'drop', list: drop };
  if (h.note) return { kind: 'note', i: h.i, cells: h.stay };
  if (one !== null && h.at.length <= 6 && !marks.notes?.[one]?.length) return { kind: 'note', i: one, cells: h.at };
  if (h.kind === 'general' && h.cross?.length) return { kind: 'cross', cells: h.cross };
  return null;
}

// The people without a single note whom a story of this hint is about, as if the player knew where they can be.
function unseenIn(h, unseen, who = new Set()) {
  const add = (j) => { if (j != null && unseen(j)) who.add(j); };
  const inStory = (tr) => {
    for (const c of tr?.chain || []) add(c.j);
    add(tr?.dead?.j);
    for (const x of tr?.dead?.per || []) add(x.j);
    add(tr?.branch?.j);
    (tr?.branch?.cases || []).forEach(inStory);
  };
  if (h.kind === 'chain') h.parts.forEach((x) => unseenIn(x, unseen, who));
  else if (h.kind === 'notes') h.wrong.forEach((w) => inStory(w.trial));
  else [...(h.trials || []), ...(h.refuted || [])].forEach(inStory);
  return who;
}

// "These notes can't be right any more": one or two for this person, one for that one, each for a plain reason. Told
// together, the easiest first, instead of a hint for every person. Returns { kind: 'chain', tidy: true, ... } or null.
function tidyHint(first, base) {
  if (first.wrong.length >= CHAIN_FEW || first.wrong.some((w) => w.trial)) return null;
  const parts = [first];
  let n = first.wrong.length;
  let read = plainReasons(first);
  for (const h of base.plain || []) {
    if (parts.some((q) => q.i === h.i) || read + plainReasons(h) > LONG_READ / 2) continue;
    parts.push(h);
    n += h.wrong.length;
    read += plainReasons(h);
  }
  if (parts.length < 2) return null;
  const out = parts.flatMap((h) => h.wrong.map((w) => [h.i, ...w.cell]));
  return { kind: 'chain', tidy: true, parts, out, drop: out, count: n, score: read };
}
// (how many different reasons a hint about wrong notes gives)
const plainReason = (w) => (w.steps ? sameReason(w.steps.map((s) => ({ ...s, cells: null, lines: null }))) : JSON.stringify([w.own, w.rule, w.ci]));
const plainReasons = (h) => new Set(h.wrong.map(plainReason)).size;

// A HINT IN STEPS. A step that crosses off a square or two and leaves the player where they were is no hint worth asking
// for. So such small steps are put together until they lead somewhere: somebody who can be placed, with only the steps
// that are really needed for it; or else a good number of squares at once. (Notes that are wrong for a plain reason stay
// a hint of their own, however few.) Returns { kind: 'chain', i, cell, parts: [hints], end: reasons, out, drop } or null.
const CHAIN_FEW = 5; // (fewer squares than this is a small step)
const CHAIN_READ = 26; // (how much there may be to read when it places somebody, see readLength)
const PIVOT_READ = 40; // (the most there may be to read to place somebody when all that is left is one small step after the other)
const ALSO_READ = 5; // (why somebody without notes can't be there either: that short, or only "an earlier hint showed that")
const LONG_FACT = 9; // (one possibility of a hidden fact: a page at most)
let hintBase = null; // what oneHint worked out about the board: the chain goes on from there
const isSmall = (h) => (h.kind === 'exclude' ? (h.drop.length || h.out.length) < CHAIN_FEW
  : h.kind === 'general' ? !h.note && h.count < CHAIN_FEW
    : h.kind === 'notes' && h.wrong.length < CHAIN_FEW && h.wrong.some((w) => w.trial));
// what a story comes down to when it goes wrong at once, so squares with the same end can be told together (or null)
export const endSteps = (tr) => (!tr.rule && !tr.branch && !tr.chain?.length && tr.dead?.had && tr.dead.other === undefined && !tr.dead.fit ? (tr.dead.steps || []).filter((st) => st.tech !== 'block') : []);
const sameEnd = (tr) => { const l = endSteps(tr); return l.length ? `${tr.dead.j}|${sameReason(l)}` : null; };
function chainHint(first, base) {
  const { p, placed, sol, truth, known, todo, noted1, withPre, rc } = base;
  const C = p.cols;
  const until = Date.now() + BUDGET;
  stopAt = until;
  splitMax = 3;
  const solIdx = (i) => sol[i][0] * C + sol[i][1];
  // the board after a number of units: the squares left per person, and what is known about the hidden facts by then
  const factMemo = new Map();
  const factsAfter = (list) => {
    const gone = list.filter((u) => u.fact);
    const key = gone.map((u) => `${u.fact.key}=${JSON.stringify(u.val)}`).sort().join();
    if (factMemo.has(key)) return factMemo.get(key);
    let K = base.K;
    let M = base.M;
    if (gone.length) {
      for (const f of openFacts(p, M, K)) {
        const off = gone.filter((u) => u.fact.key === f.key);
        if (off.length) K = { ...K, [f.key]: f.values.filter((v) => !off.some((u) => sameValue(u.val, v))) };
      }
      // (what then goes wrong at a glance is known too, as at the start of every hint)
      for (let pass = 0, more = true; more && pass < 4; pass++) {
        more = false;
        for (const f of openFacts(p, M, K)) {
          if (truth[f.key] === undefined) continue;
          const keep = f.values.filter((v) => sameValue(v, truth[f.key]) || !factClash(p, { ...M, [f.key]: v }));
          if (K[f.key]?.length !== keep.length) K = { ...K, [f.key]: keep };
          if (keep.length === 1) { M = { ...M, [f.key]: keep[0] }; more = true; }
        }
      }
    }
    const res = { K, M, live: gone.length ? openFacts(p, M, K).filter((f) => f.values.length >= 2 && f.values.length <= 4) : base.live };
    factMemo.set(key, res);
    return res;
  };
  const after = (list) => {
    const now = known.map((q) => new Set(q));
    for (const u of list) for (const [j, x] of u.out) if (!placed[j]) now[j].delete(x);
    return { now, ...factsAfter(list) };
  };
  // the units: one square of somebody with its story, or the small step we start from. `at`: the round it was found in,
  // so it may lean on every unit of the rounds before
  const units = [];
  const unitOf = (i, tr, at) => ({ i, tr, at, out: [[i, tr.cell[0] * C + tr.cell[1]]], read: (tr.read ??= readLength(tr)) });
  if (first.kind === 'general') units.push({ general: first, at: 0, out: first.out.map(([j, r, c]) => [j, r * C + c]), read: first.score });
  else for (const tr of first.kind === 'exclude' ? first.trials : first.wrong.filter((w) => w.trial).map((w) => w.trial)) if (tr.cell) units.push(unitOf(first.i, tr, 0));
  if (units.some((u) => u.out.some(([j, x]) => x === solIdx(j)))) return null;
  // (short general rules too, also those that clear little: "the rink is full" once, instead of in every story)
  const rules = (base.generals?.() || []).filter((g) => g !== first && g.rule !== 'plain' && !g.note && g.out?.length && g.score <= 5
    && !g.out.some(([j, r, c]) => r * C + c === solIdx(j))).sort((a, b) => b.count / (1 + b.score) - a.count / (1 + a.score)).slice(0, 4);
  const told = new Set(units.filter((u) => u.general).flatMap((u) => u.out.map(String)));
  for (const g of rules) {
    if (g.out.every(([j, r, c]) => told.has(String([j, r * C + c])))) continue; // (says nothing new)
    for (const [j, r, c] of g.out) told.add(String([j, r * C + c]));
    units.push({ general: g, at: 0, out: g.out.map(([j, r, c]) => [j, r * C + c]), read: g.score });
  }
  // (the shortest list of units that will do: leave out whatever can be missed, large pieces first)
  const shrink = (list, ok) => {
    if (ok([])) return [];
    let keep = list;
    for (let size = Math.ceil(keep.length / 2); size >= 1; size = size === 1 ? 0 : Math.ceil(size / 2)) {
      for (let q = keep.length - size; q > -size; q -= size) {
        if (Date.now() > until + BUDGET * 0.4) return keep;
        const rest = keep.filter((_, w) => w < q || w >= q + size);
        if (rest.length < keep.length && ok(rest)) keep = rest;
      }
    }
    return keep;
  };
  const settledBy = (list, i) => {
    const { now, M, live } = after(list);
    const t = propagate(p, placed, now, M, live);
    return t.dead < 0 && t.cand[i].size === 1 && t.cand[i].has(solIdx(i)) && t.singleRound[i] < Infinity ? t : null;
  };
  // (what the last step rests on for others, as far as the notes don't show it, see backing)
  const lead = (t, i, list) => backingOf(placed, { ...t, seen: (j, x) => base.noNote(j, x) }, i, after(list).now, rc);
  const story = (u, list) => {
    const { now, M, live } = after(list);
    const tr = u.fact ? tryCase(p, placed, now, { ...M, [u.fact.key]: u.val }, { key: u.fact.key, value: u.val }, u.deep, live.filter((f) => f.key !== u.fact.key))
      : tryCase(p, placed, now, M, { i: u.i, x: u.out[0][1] }, 0, live);
    if (tr.cost < 1000) tr.read = readLength(tr);
    return tr;
  };
  // everything a goal needs: its own units, and the units their stories lean on
  const withNeeds = (goal) => {
    const all = new Map();
    const queue = [...goal];
    while (queue.length) {
      const u = queue.pop();
      if (all.has(u)) continue;
      if (u.at === 0 || !u.tr) { all.set(u, u); continue; }
      const before = units.filter((v) => v.at < u.at);
      const lean = shrink(before, (l) => { const tr = story(u, l); return tr.cost < 1000 && tr.read <= u.read + 1; });
      const tr = story(u, lean);
      if (tr.cost >= 1000) return null;
      all.set(u, { ...u, tr, read: tr.read });
      queue.push(...lean);
    }
    return units.filter((u) => all.has(u)).map((u) => all.get(u));
  };
  let best = null;
  for (let round = 1; round < 9 && Date.now() < until && !best; round++) {
    const { now, M, live, K } = after(units);
    const t = propagate(p, placed, now, M, live);
    if (t.dead >= 0) return null;
    const ready = todo.filter((i) => t.cand[i].size === 1 && t.cand[i].has(solIdx(i)) && t.singleRound[i] < Infinity).sort((a, b) => t.singleRound[a] - t.singleRound[b]);
    for (const i of ready.slice(0, 3)) {
      const need = shrink(units, (l) => !!settledBy(l, i));
      const list = withNeeds(need);
      const end = list && settledBy(list, i);
      if (!end) continue;
      const steps = summarize(end.why[i], rc, end.why);
      const before = lead(end, i, list);
      if (before.length > BEFORE_MOST) continue; // (a list of its own: rather a smaller step first)
      const read = list.reduce((s, u) => s + u.read, 0) + 0.5 * steps.length + before.length;
      if (!best || read < best.read) best = { i, list, steps, before, read, t: end };
    }
    if (best) break;
    // the next round: everything that goes wrong now with a short story
    const more = [];
    for (const f of openFacts(p, M, K)) {
      if (truth[f.key] === undefined || f.values.length < 2 || f.values.length > 8) continue;
      for (const val of f.values) {
        if (sameValue(val, truth[f.key]) || Date.now() > until) continue;
        for (const deep of [0, 1]) {
          const u = { fact: f, val, deep, at: round, out: [] };
          const tr = story(u, units);
          if (tr.cost >= 1000 || tr.read > LONG_FACT) continue;
          more.push({ ...u, tr, read: tr.read });
          break;
        }
      }
    }
    for (const i of [...todo].filter((j) => t.cand[j].size > 1).sort((a, b) => t.cand[a].size - t.cand[b].size)) {
      for (const x of t.cand[i]) {
        if (Date.now() > until) break;
        if (x === solIdx(i) || !now[i].has(x)) continue;
        const tr = tryCase(p, placed, now, M, { i, x }, 0, live);
        if (tr.cost < 1000 && readLength(tr) <= LONG_SQUARE + 5) more.push(unitOf(i, tr, round));
      }
    }
    if (!more.length) break;
    units.push(...more);
  }
  // Only single squares left, each with a story of its own, that lead nowhere for a long time: then rather look at one
  // person with few squares left, and follow each of the wrong ones to its end. That is more to read at once, but somebody
  // stands on the board after it, and a good deal falls with them.
  const pivot = () => {
    const end = Date.now() + BUDGET * 0.6;
    stopAt = end;
    const { now, M, live } = after([]);
    const t0 = propagate(p, placed, now, M, live);
    if (t0.dead >= 0) return null;
    const few = todo.filter((i) => t0.cand[i].size > 1 && t0.cand[i].size <= 7).sort((a, b) => t0.cand[a].size - t0.cand[b].size);
    let top = null;
    for (const most of [3, 6]) {
      splitMax = most;
      for (const i of few) {
        const mine = [];
        let read = 0;
        for (const x of [...t0.cand[i]].filter((y) => y !== solIdx(i))) {
          let tr = null;
          for (const depth of [0, 1, 2]) {
            if (Date.now() > end) break;
            const q = tryCase(p, placed, now, M, { i, x }, depth, live);
            if (q.cost >= 1000) continue;
            q.read = readLength(q);
            if (!tr || q.read < tr.read) tr = q;
            if (depth && tr) break; // (one level deeper is only longer)
          }
          read += tr ? tr.read : 1000;
          if (read > PIVOT_READ) break;
          mine.push(unitOf(i, tr, 0));
        }
        if (read > PIVOT_READ || !mine.length) continue;
        const t = settledBy(mine, i);
        if (!t) continue;
        // (what falls for the others once this person stands there)
        const then = propagate(p, placed.map((q, j) => (j === i ? sol[i] : q)), t.cand, M, live);
        const gain = todo.reduce((q, j) => q + (j === i ? 0 : [...now[j]].filter((x) => noted1(j, x) && !then.cand[j].has(x)).length), 0);
        const steps = summarize(t.why[i], rc, t.why);
        const value = (3 + gain) / (6 + read);
        if (!top || value > top.value) top = { i, list: mine, steps, read, t, value };
      }
      if (top || Date.now() > end) break;
    }
    splitMax = 3;
    return top;
  };
  let list = null;
  // (somebody who can be placed right away: that is the hint, not the small step before it)
  if (best && !best.list.length) return { kind: 'deduce', i: best.i, cell: sol[best.i], unary: unaryCells(p, best.i, base.M).length, unaryCells: unaryCells(p, best.i, base.M), steps: best.steps, before: best.before, all: p.rows * C };
  if (best && best.read <= CHAIN_READ) list = best.list;
  else {
    // nobody to place within a hint: the squares with the shortest stories, as long as together they clear a good number
    const clears = (u) => (u.fact ? CHAIN_FEW : u.out.filter(([j, x]) => noted1(j, x)).length); // (a hidden fact says a lot)
    const start = units.filter((u) => u.at <= 1);
    const any = start.some(clears);
    const worth = (u) => (any || u.fact ? clears(u) : u.out.length);
    // (squares of one person that fall for one and the same reason are told in one line, see sameEnd: they go together)
    const bundles = new Map();
    for (const u of start) {
      if (!worth(u)) continue;
      const end = u.tr && !u.fact && sameEnd(u.tr);
      const key = end ? `${u.i}/${end}` : `one ${units.indexOf(u)}`;
      bundles.set(key, [...(bundles.get(key) || []), u]);
    }
    const cost = (l) => l[0].read + 0.2 * (l.length - 1);
    const value = (l) => l.reduce((q, u) => q + worth(u), 0) / (1 + cost(l));
    list = [];
    let sum = 0;
    let room = 0; // (more to read allowed, when nothing better is to be had)
    const heads = units.filter((u) => u.general);
    const add = (u) => { if (!list.includes(u)) { list.push(u); sum += u.read; } };
    // (the step the search came with first, if it is a short one; then what clears most for the reading)
    const fill = () => {
      for (const l of [...bundles.values()].sort((a, b) => value(b) - value(a))) {
        // (still only a few squares: then rather some more to read than one small hint after the other)
        if (l.some((u) => list.some((v) => v === u || (v.tr && v.i === u.i && String(v.out) === String(u.out) && !u.fact)))) continue;
        const got = list.reduce((q, u) => q + worth(u), 0);
        if (list.length && sum + cost(l) > (got < CHAIN_FEW && room ? room : got < 3 ? CHAIN_READ + 2 : got < CHAIN_FEW ? LONG_READ + 6 : LONG_READ)) continue;
        sum += cost(l);
        for (const u of l) {
          // (told on its own, without the step before it)
          if (u.general) { if (list.includes(u)) sum -= cost(l); else list.push(u); continue; }
          let tr = u.at === 0 ? u.tr : story(u, []);
          // (shorter with a general rule told first: then that rule goes in front, once for all stories that use it)
          for (const g of heads) {
            const lean = story(u, [...list.filter((v) => v.general), ...(list.includes(g) ? [] : [g])]);
            if (lean.cost < 1000 && lean.read < (tr.cost < 1000 ? tr.read ?? readLength(tr) : 1000) - 0.4) { tr = lean; add(g); }
          }
          if (tr.cost >= 1000) continue;
          list.push(tr ? { ...u, tr, at: 0, read: tr.read ?? u.read } : u);
        }
      }
    };
    fill();
    let n = list.reduce((q, u) => q + worth(u), 0);
    // (only a few squares again: then rather somewhat more to read, with somebody on the board at the end)
    if (n < CHAIN_FEW && !(best && best.read <= CHAIN_READ + 10)) {
      const top = pivot();
      if (top) top.before = lead(top.t, top.i, top.list);
      if (top && top.before.length <= BEFORE_MOST) best = top;
    }
    if (n < CHAIN_FEW && best && best.read <= PIVOT_READ) list = best.list;
    else {
      if (n < CHAIN_FEW) {
        // (squares with a longer story may join then, also those that take a split)
        const end = Date.now() + BUDGET * 0.5;
        stopAt = end;
        const { now, M, live } = after([]);
        const t0 = propagate(p, placed, now, M, live);
        for (const i of [...todo].sort((a, b) => t0.cand[a].size - t0.cand[b].size)) for (const x of t0.cand[i]) {
          if (Date.now() > end) break;
          if (x === solIdx(i) || !noted1(i, x) || start.some((u) => !u.general && !u.fact && u.i === i && u.out[0][1] === x)) continue;
          for (const depth of [0, 1]) {
            const tr = tryCase(p, placed, now, M, { i, x }, depth, live);
            if (tr.cost >= 1000) continue;
            const u = unitOf(i, tr, 0);
            if (u.read <= LONG_SETTLE) bundles.set(`more ${i}/${x}`, [u]);
            break;
          }
        }
        room = PIVOT_READ;
        fill();
        n = list.reduce((q, u) => q + worth(u), 0);
      }
      if (n < CHAIN_FEW && n <= (first.kind === 'notes' ? first.wrong : first.drop.length ? first.drop : first.out).length) return null;
      best = null;
    }
  }
  // the units as hints of the kinds there are: squares of one person that need nothing in between go together
  const parts = [];
  const full = (i, trials) => {
    const out = trials.map((tr) => tr.cell);
    return { kind: 'exclude', i, read: trials.reduce((q, tr) => q + tr.read, 0), options: [...known[i]].map(rc), out, drop: out.filter(([r, c]) => noted1(i, r * C + c)), trials };
  };
  for (const at of [...new Set(list.map((u) => u.at))].sort((a, b) => a - b)) {
    const here = list.filter((u) => u.at === at);
    for (const u of here) if (u.general) parts.push(u.general);
    for (const key of new Set(here.filter((u) => u.fact).map((u) => u.fact.key))) {
      const mine = here.filter((u) => u.fact?.key === key);
      const f = mine[0].fact;
      const left = f.values.filter((v) => !mine.some((u) => sameValue(u.val, v)));
      parts.push({ read: mine.reduce((q, u) => q + u.read, 0), kind: left.length === 1 ? 'fact' : 'narrow', fact: f, left, value: left[0], trials: mine.map((u) => withPre(u.tr)), out: [], drop: [] });
    }
    for (const i of new Set(here.filter((u) => u.tr && !u.fact).map((u) => u.i))) parts.push(full(i, here.filter((u) => u.tr && !u.fact && u.i === i).sort((a, b) => a.read - b.read).map((u) => withPre(u.tr))));
  }
  const out = parts.flatMap((h) => (h.kind === 'general' ? h.out : h.out.map((c) => [h.i, ...c])));
  const drop = out.filter(([j, r, c]) => noted1(j, r * C + c));
  const read = list.reduce((s, u) => s + u.read, 0);
  return { kind: 'chain', ...(best ? { i: best.i, cell: sol[best.i], end: best.steps, before: best.before } : {}), parts, out, drop, count: drop.length || out.length, score: read };
}

function oneHint(p, placed, sol, K = {}, truth = {}, marks = {}) {
  const todo = p.suspects.map((s, i) => i).filter((i) => !placed[i]);
  const C0 = p.cols;
  // K['#out']: [[suspect, r, c], ...] squares that earlier hints ruled out (and explained): known from then on
  excluded = p.suspects.map(() => new Set());
  roleSure = {};
  bigFacts = [];
  helpOnly = false;
  lostAsLines = false;
  roundCap = Infinity;
  splitMax = 8;
  for (const [j, r, c] of K['#out'] || []) if (excluded[j] && !placed[j]) excluded[j].add(r * C0 + c);
  const K0out = K['#out'] || [];
  K = Object.fromEntries(Object.entries(K).filter(([k]) => !k.startsWith('#')));
  const notes = (marks.notes || []).map((list) => new Set((list || []).map(([r, c]) => r * C0 + c)));
  const xs = new Set((marks.xs || []).map(([r, c]) => r * C0 + c));
  const noted = notes.map((set) => set.size);
  // A square an earlier hint ruled out, that the player still notes or puts the person on, is evidently not known
  // (forgotten, or the hint not read): it is explained again from scratch, never with "an earlier hint showed that".
  notes.forEach((set, j) => { for (const x of set) excluded[j]?.delete(x); });
  // The notes of somebody that hold their right square are the player's own list for them: what is left out of it they
  // crossed off themself, so no story goes over those squares again ("suppose Albert stands there", where he isn't
  // noted). Not with a single note: then the list itself would be the whole reason to place that person.
  notes.forEach((set, j) => {
    if (placed[j] || set.size < 2 || !set.has(sol[j][0] * C0 + sol[j][1])) return;
    for (let x = 0; x < p.rows * C0; x++) if (!set.has(x)) excluded[j].add(x);
  });
  if (marks.wrongPlaced) excluded[marks.wrongPlaced.i]?.delete(marks.wrongPlaced.cell[0] * C0 + marks.wrongPlaced.cell[1]);
  // The reasoning starts from the verified placements and the squares ruled out so far (above). A square the player
  // still notes always needs a reason of its own.
  const startFrom = (M) => propagate(p, placed, null, M).cand;
  let M = Object.fromEntries(Object.entries(K).filter(([, v]) => v.length === 1).map(([k, v]) => [k, v[0]]));
  // Possibilities of a hidden fact that break down at a glance (e.g. a clue saying "not the bandit", or a clue that
  // fails with the people already placed) are taken as known: a hint never spells those out.
  // Hints have a time budget (they run in a worker, but the player is waiting): the searches below check it
  // instead of using fixed limits, so big puzzles get as much reasoning as fits rather than a cut-off.
  let T0 = Date.now();
  const over = (share = 1) => Date.now() - T0 > BUDGET * share;
  stopAt = T0 + BUDGET * 1.6;
  // (the same possibility is checked again and again below; with the same knowledge the answer is the same)
  const deadMemo = new Map();
  const quickDead = (cand, MM) => {
    const key = JSON.stringify(MM);
    if (deadMemo.has(key)) return deadMemo.get(key);
    let res = !!factClash(p, MM);
    if (!res) {
      const t = propagate(p, placed, cand, MM);
      res = t.dead >= 0 && t.deadRound <= 2;
    }
    deadMemo.set(key, res);
    return res;
  };
  for (let pass = 0; pass < 6 && !over(0.4); pass++) {
    const base = { cand: startFrom(M) };
    let changed = false;
    for (const f of openFacts(p, M, K)) {
      if (truth[f.key] === undefined) continue;
      let values = f.values;
      // a role held by several people: first rule out the people who can't have it in any combination, so the
      // combinations never have to be gone through one by one
      if (values.length && Array.isArray(values[0])) {
        const people = [...new Set(values.flat())];
        const out = new Set();
        for (const x of people) {
          if (over(0.4)) break;
          const withX = values.filter((v) => v.includes(x));
          if (withX.every((v) => quickDead(base.cand, { ...M, [f.key]: v }))) out.add(x);
          // (every() stops at the first combination with x that holds up)
        }
        if (out.size) values = values.filter((v) => !v.some((x) => out.has(x)));
      }
      const keep = [];
      for (const val of values) if (over(0.4) || !quickDead(base.cand, { ...M, [f.key]: val })) keep.push(val);
      if (!keep.length || keep.length === f.values.length) continue;
      K = { ...K, [f.key]: keep };
      if (keep.length === 1) M = { ...M, [f.key]: keep[0] };
      changed = true;
    }
    if (!changed) break;
  }
  // what is sure about the hidden roles in every possibility left (used by the reasoning, see roleSure)
  roleSure = {};
  for (const f of openFacts(p, M, K)) {
    if (f.kind !== 'role' || !f.values.length) continue;
    const holders = f.values.map((v) => (Array.isArray(v) ? v : [v]));
    const yes = new Set(holders[0].filter((j) => holders.every((h) => h.includes(j))));
    const no = new Set(p.suspects.map((s, j) => j).filter((j) => !holders.some((h) => h.includes(j))));
    roleSure[f.key] = { yes, no };
  }
  // with everybody placed, only unnamed areas can still be asked about
  if (!todo.length && !openFacts(p, M, K).some((f) => f.kind === 'area' && truth[f.key] !== undefined && f.values.length > 1)) return null;
  const C = p.cols;
  const live = openFacts(p, M, K).filter((f) => f.values.length >= 2 && f.values.length <= 4);
  const { unary } = propagate(p, placed, null, M);
  const res = propagate(p, placed, null, M, live);
  const { cand, why, singleRound, rc } = res;
  const solIdx = (i) => sol[i][0] * C + sol[i][1];
  // What a "suppose ..." story may take as known: never more than the player knows. A square the player still has
  // noted for someone counts as open for them, even when the reasoning above already ruled it out; the story then
  // has to rule it out again itself, or find a way that doesn't need it. (The notes only widen what is open; they
  // are never used to rule anything out.)
  const blockedByPlaced = (x) => placed.some((q) => q && (q[0] === rc(x)[0] || q[1] === rc(x)[1]));
  // Reasons a square falls away that the player can see straight from the board: the first round, and someone
  // blocking a row or column only when the player put them there. ("Giselle takes that row" while Giselle is only
  // worked out further on, not placed, would be a reason the player can't follow; then the "suppose" story tells it.)
  const direct = (ws) => ws.length && ws.every((w) => w.round === 1 && (w.tech !== 'block' || placed[w.j]));
  // "then the clue of Cassia no longer holds": where Cassia would have to stand then, and why she can't stand there
  // (the player does not know where Cassia stands, so the clue alone says nothing). Per square the plainest reason:
  // nobody can stand there, a rule, Cassia's own clue, the row or column of someone placed, or ruled out earlier.
  const needWhy = (i, x, st) => {
    if (st.tech !== 'pair') return null;
    const o = st.owner === i ? st.other : st.owner;
    if (o === i || o === undefined) return null;
    const ks = rulesFor(p, M)[st.owner].flatMap(pairParts).filter((k) => refsOf(p, k, M).includes(st.owner === i ? o : i));
    if (!ks.length) return null;
    const a = rc(x), own = new Set(unaryCells(p, o, M).map(([r, c]) => r * C + c));
    const rules = (p.suspects[o].constraints || []).filter((k) => k._rule && !k._role);
    const out = [], n = p.suspects.length;
    for (let y = 0; y < p.rows * C; y++) {
      const b = rc(y);
      if (b[0] === a[0] || b[1] === a[1]) continue;
      const pos = Array(n).fill(null);
      pos[i] = a;
      pos[o] = b;
      if (!ks.every((k) => evalConstraint(p, k, st.owner, pos, M))) continue;
      let why;
      const j = placed.findIndex((q, jj) => q && jj !== o && (q[0] === b[0] || q[1] === b[1]));
      if (!cellAt(p, ...b).occ) {
        // (what stands there: "on a statue nobody can stand" is clearer than just "nobody can stand there")
        const oid = cellAt(p, ...b).oid, obj = oid && (p.objects || []).find((q) => q.id === oid);
        why = { kind: 'occ', what: obj?.type || null };
      }
      else if (j >= 0) why = { kind: placed[j][0] === b[0] ? 'row' : 'col', j };
      else if (!own.has(y)) {
        const solo = Array(n).fill(null);
        solo[o] = b;
        const r = rules.find((k) => !evalConstraint(p, k, o, solo, M));
        const own1 = r ? null : ownClash(p, o, y, M);
        why = r ? { kind: 'rule', rule: ruleRef(r) } : own1.page && p.suspects[o].constraints[own1.ci].text ? { kind: 'rule', rule: { text: p.suspects[o].constraints[own1.ci].text } } : { kind: 'clue' };
      } else why = { kind: 'earlier' };
      out.push({ cell: b, ...why });
    }
    // (left: where the other can still stand at all, by their own clue, the people placed and what hints explained: for
    // many squares at once that says it better than going through the squares of each of them)
    const left = placed[o] ? [placed[o]] : [...own].filter((y) => !excluded[o].has(y) && !placed.some((q) => q && (q[0] === rc(y)[0] || q[1] === rc(y)[1]))).map(rc);
    return out.length ? { j: o, cells: out, left } : null;
  };
  // steps about one square x of person i, with the "where would the other have to stand" added
  const stepsFor = (i, x, steps) => summarize(steps, rc, why).map((st) => {
    const w = steps.find((q) => q.tech === st.tech && q.owner === st.owner);
    const need = w && needWhy(i, x, w);
    return need ? { ...st, need } : st;
  });
  // A "suppose" story starts from what is worked out already: someone the player hasn't placed may stand fixed in it
  // ("the row of Hank is taken"). Those people, and why they stand there, are told before the story (people they
  // depend on first).
  const withPre = (tr) => {
    if (!tr) return tr;
    const inStory = new Set(tr.hyp?.i !== undefined ? [tr.hyp.i] : []);
    const used = new Set();
    const blk = (steps) => { for (const st of steps || []) if (st.tech === 'block') for (const j of st.js || [st.j]) used.add(j); };
    const walk = (x) => {
      if (!x) return;
      for (const c of x.chain || []) { inStory.add(c.j); blk(c.steps); }
      if (x.dead) { blk(x.dead.steps); for (const q of x.dead.per || []) blk(q.steps); }
      for (const c of x.branch?.cases || []) walk(c);
    };
    walk(tr);
    const pre = [];
    const seen = new Set();
    const add = (j, depth) => {
      if (seen.has(j) || placed[j] || inStory.has(j) || known[j]?.size !== 1 || depth > 4) return;
      seen.add(j);
      const steps = summarize(why[j].filter((w) => w.round <= Math.max(0, singleRound[j])), rc, why);
      for (const st of steps) if (st.tech === 'block') for (const q of st.js || [st.j]) add(q, depth + 1);
      // (no reasons in this reasoning: their own clue leaves one square, or earlier hints ruled the others out)
      const from = steps.length ? null : unaryCells(p, j, M).length > 1 ? 'earlier' : 'clue';
      pre.push({ j, cell: rc([...known[j]][0]), steps, from });
    };
    for (const j of used) add(j, 0);
    return pre.length ? { ...tr, pre } : tr;
  };
  // When someone not placed yet takes that row or column: reason from what the player has on the board (the people
  // placed, the crosses and notes that are right) and first tell why that person has to stand there.
  const solCells = new Set(sol.map((q) => q[0] * C0 + q[1]));
  const viaSeen = new Map(); // (the same reasoning for every square of one person: done once)
  const viaOthers = (i, x) => {
    const start = (narrowed) => p.suspects.map((s, j) => {
      if (placed[j]) return new Set([placed[j][0] * C0 + placed[j][1]]);
      const own = unaryList(p, j, M).filter((y) => !excluded[j].has(y));
      if (j === i) return new Set(own.includes(x) ? own : [...own, x]);
      let set = own.filter((y) => !(xs.has(y) && !solCells.has(y))); // (a cross that is right: nobody there)
      const nt = notes[j];
      if (nt?.size && nt.has(sol[j][0] * C0 + sol[j][1])) set = set.filter((y) => nt.has(y)); // (notes that hold the right square)
      if (set.length < own.length) narrowed.add(j);
      return new Set(set);
    });
    const vk = `${i}/${unaryList(p, i, M).includes(x) && !excluded[i].has(x) ? '' : x}`;
    if (!viaSeen.has(vk)) {
      const cap = roundCap;
      roundCap = 2; // (only what follows in one round counts below, and then who stands in whose row or column)
      const narrowed = new Set();
      viaSeen.set(vk, { r2: propagate(p, placed, start(narrowed), M), narrowed });
      roundCap = cap;
    }
    const { r2, narrowed } = viaSeen.get(vk);
    const mine = r2.why[i].filter((w) => w.cell === x);
    if (!mine.length) return null;
    // someone counts as known when placed, or when their square follows from the start in one round
    const knownBy = new Map();
    const explainJ = (j) => {
      if (knownBy.has(j)) return knownBy.get(j);
      let res = null;
      const cell = r2.singleCell[j];
      if (cell != null && !placed[j]) {
        const ws = r2.why[j].filter((w) => w.round <= Math.max(1, r2.singleRound[j]));
        if (ws.every((w) => w.round === 1 && (w.tech !== 'block' || placed[w.j])))
          res = { j, cell: rc(cell), marks: narrowed.has(j), steps: ws.length ? summarize(ws, rc, r2.why) : [] };
      }
      knownBy.set(j, res);
      return res;
    };
    const via = [];
    for (const w of mine) {
      if (w.tech === 'block' && !placed[w.j]) {
        const e = explainJ(w.j);
        if (!e) return null;
        if (!via.includes(e)) via.push(e);
      } else if (!(w.round === 1 && (w.tech !== 'block' || placed[w.j]))) return null;
    }
    return via.length ? { steps: summarize(mine, rc, r2.why), via } : null;
  };
  // (what a "suppose" story starts from: a right cross on the board is plain to see, so the story never spends a
  // line on why someone can't stand there)
  const known = cand.map((all, j) => {
    const set = placed[j] ? all : new Set([...all].filter((y) => !xs.has(y) || solCells.has(y)));
    if (placed[j] || !notes[j]?.size) return set;
    const own = new Set(unaryCells(p, j, M).map(([r, c]) => r * C + c));
    const wide = new Set(set);
    for (const x of notes[j]) if (own.has(x) && !blockedByPlaced(x) && !excluded[j].has(x)) wide.add(x);
    return wide;
  });

  // the squares a player can see to be open for everybody: by their own clue, the people on the board, and what was
  // crossed or ruled out before (see retell)
  const inSight = cand.map((all, j) => (placed[j] ? all : new Set(unaryCells(p, j, M).map(([r, c]) => r * C0 + c).filter((x) => !blockedByPlaced(x) && !excluded[j].has(x) && (!xs.has(x) || solCells.has(x))))));

  // A person the player put on a wrong square (without breaking a clue there and then): why that square can't be,
  // reasoned from the people that do stand right. marks.wrongPlaced = { i, cell }; `placed` leaves that person out.
  if (marks.wrongPlaced) {
    const { i, cell } = marks.wrongPlaced;
    const x = cell[0] * C0 + cell[1];
    const base = { kind: 'mistake', what: 'placed', i, cell };
    // First a reason about the person themself (a rule, their own clue, their clue with the people placed), as if the
    // people in that row or column weren't there: "Fabian is a noble" says less about the others than "Dulcie stands
    // in that row" (which gives away where Dulcie is not, and is the plainest reason only when nothing else is).
    const inLine = placed.map((q) => !!q && (q[0] === cell[0] || q[1] === cell[1]));
    const others = placed.map((q, j) => (inLine[j] ? null : q));
    const rule = ruleClash(p, others, i, x) || ruleClash(p, placed, i, x);
    if (rule) return { ...base, rule: ruleRef(rule) };
    if (!unaryCells(p, i, M).some(([r, c]) => r * C0 + c === x)) return { ...base, ...ownClash(p, i, x, M) };
    if (inLine.some(Boolean)) {
      const own = (propagate(p, others, null, M).why[i] || []).filter((w) => w.cell === x);
      if (own.length && own.every((w) => w.round === 1 && w.tech !== 'block')) return { ...base, steps: stepsFor(i, x, own) };
    }
    const steps = (why[i] || []).filter((w) => w.cell === x);
    if (direct(steps)) return { ...base, steps: stepsFor(i, x, steps) };
    const via = viaOthers(i, x);
    if (via) return { ...base, ...via };
    if (!unaryCells(p, i, M).some(([r, c]) => r * C0 + c === x)) return { ...base, ...ownClash(p, i, x, M) };
    for (const depth of [1, 2]) {
      const tr = tryCase(p, placed, known, M, { i, x }, depth, live);
      if (tr.cost < 1000 && (tr.dead || tr.branch)) return { ...base, trial: withPre(tr) };
      if (over(0.8)) break;
    }
    return base;
  }

  // Still an option for the player? A cross rules a square out. Notes count only where the player made them: a square
  // with notes but without this person is ruled out for them; a square without any notes (not looked at yet) and a
  // person without any notes fall back to the reasoning (cand).
  const notedAt = new Set(notes.flatMap((set) => [...set]));
  // Someone whose notes hold their right square: those notes are the player's list for them,
  // so a square left out of it is ruled out already ("Goruk: one of these") and a story about it tells them nothing.
  const fullList = (i) => notes[i]?.size >= 1 && notes[i].has(solIdx(i));
  const isOpen = (i, x) => !xs.has(x) && (fullList(i) ? notes[i].has(x) : !notes[i]?.size || notes[i].has(x) || !notedAt.has(x));
  // What a hint may call "ruled out": only squares the player really noted for that person. Somebody without notes is
  // somebody they have not looked at yet: who knows where they think that person can be, so there is nothing to cross
  // off ("25 squares fall away for Viggo" says nothing to a player who noted none of them). Only when nothing else is
  // left (strict = false), or without a single note on the board, such a step is told, as a fact to remember.
  let strict = notedAt.size > 0;
  const canDrop = (i, x) => (strict ? !xs.has(x) && !!notes[i]?.has(x) : isOpen(i, x));
  const noted1 = (i, x) => !xs.has(x) && !!notes[i]?.has(x);
  // (the player can see that this square is off for that person: crossed, or left out of the notes for them)
  const noNote = (i, x) => xs.has(x) || (notes[i]?.size > 0 && !notes[i].has(x));
  hintBase = { p, placed, sol, M, live, known, open: inSight, todo, noted1, noNote, withPre, rc, K, truth };
  // a quick sweep over everybody's squares (people with the fewest first) for squares that go wrong at once: the
  // fallback when nobody can be settled, done before the deep searches can use up the time
  let swept = null;
  const sweptAll = []; // (everything the search without splits found, per person)
  const sweep = (until, depths = [0, 1], split = 3) => {
    for (const depth of depths) {
      let best = null; // (without a split: the shortest story of all, not the first one found)
      splitMax = split; // quick: only splits over people with very few squares left
      for (const i of [...todo].filter((j) => cand[j].size > 1).sort((a, b) => cand[a].size - cand[b].size)) {
        if (Date.now() > until) break;
        const got = [];
        for (const x of cand[i]) {
          if (x === solIdx(i) || !canDrop(i, x)) continue;
          if (Date.now() > until) break;
          const tr = tryCase(p, placed, known, M, { i, x }, depth, live);
          if (tr.cost < 1000) got.push(tr);
        }
        if (!got.length) continue;
        for (const tr of got) tr.read = readLength(tr);
        got.sort((a, b) => a.read - b.read);
        // (equally short: rather about squares the player noted, so there is something to cross off)
        const hasNote = (tr) => (notes[i]?.has(tr.cell[0] * C + tr.cell[1]) ? 0 : 0.5);
        const rank = Math.min(...got.map((tr) => tr.read + hasNote(tr)));
        if (depth === 0) sweptAll.push({ i, trials: got });
        if (!best || rank < best.rank) best = { i, trials: got, score: 0, rank };
        if (depth > 0 && !helpOnly && best.rank <= LONG_SQUARE + 3) break; // (a long one: rather look on for a shorter one)
      }
      if (best) { swept = best; return; }
      if (Date.now() > until) return;
    }
  };
  // 0. squares the player noted for someone that can't be: explain why each of them is ruled out
  // (the stories take long to find and only count when nobody has become certain, see below: skipped otherwise)
  const someoneReady = todo.some((i) => cand[i].size === 1 && [...cand[i]][0] === solIdx(i));
  // GENERAL RULES: one line of thought that clears many squares at once, the way a player thinks about it. These go
  // before any story about single squares. They start from what the player can see: everybody's own clue, the people
  // placed, the crosses that are right and what earlier hints ruled out; so nothing worked out in silence is used.
  // (and a square that falls for a plain reason, while the player's notes for that person leave it out: that is worked
  // out already, by themself or with a hint)
  const plainOff = p.suspects.map((s, j) => new Set(placed[j] || !notes[j]?.has(solIdx(j)) ? [] : why[j].filter((w) => w.round === 1 && w.tech !== 'block' && !notes[j].has(w.cell)).map((w) => w.cell)));
  const evident = p.suspects.map((s, j) => (placed[j] ? new Set([placed[j][0] * C + placed[j][1]])
    : new Set(unaryCells(p, j, M).map(([r, c]) => r * C + c).filter((x) => !blockedByPlaced(x) && !excluded[j].has(x) && !plainOff[j].has(x) && (!xs.has(x) || solCells.has(x))))));
  // (toNote: only about people the player has no notes for, see noteFact)
  // (low: any rule that clears two squares or more, for when the alternative is a long story about a single one)
  // (asked for at several points below, with the same answer each time)
  const generalsSeen = new Map();
  const generals = (toNote = false, low = false) => {
    const key = `${toNote}/${low}/${strict}`;
    if (!generalsSeen.has(key)) generalsSeen.set(key, findGenerals(toNote, low));
    return generalsSeen.get(key);
  };
  // "Suppose Albert is somewhere on these squares of the saloon": what follows, told as briefly as can be. `ev`: the
  // squares everybody has left. Gives { tr, read } or null when it says nothing.
  const areaOf = (x) => cellAt(p, ...rc(x)).r;
  const areaStory = (i, { area, cells, outside }, cap, ev) => {
    roundCap = cap;
    const tr = tryCase(p, placed, ev, M, { i, xs: cells, area, outside, part: cap < Infinity }, 0);
    roundCap = Infinity;
    if (tr.cost >= 1000 || (!tr.dead && !tr.steps)) return null;
    // (outside an area: only worth telling when nothing is left there, so they have to be in it)
    if (outside && !tr.dead) return null;
    // (what a clue asks of this person says it all: squares that fail it for another reason as well need no other)
    const must = tr.steps?.find((s) => s.tech === 'needed');
    if (must) {
      const k = needsOf(p, M, rulesFor(p, M))[must.owner].find((q) => q.ci === must.ci && (q.k.role || null) === must.role && !!q.k._company === must.company)?.k;
      const sub = { ...M, '@self': must.owner };
      const works = (cell) => [...ev[must.owner]].some((y) => {
        const b = rc(y);
        if (b[0] === cell[0] || b[1] === cell[1]) return false;
        const pos = Array(p.suspects.length).fill(null);
        pos[i] = cell;
        pos[must.owner] = b;
        return !k.test || evalConstraint(p, k.test, i, pos, sub);
      });
      if (k) tr.steps = tr.steps.filter((s) => s === must || s.cells.some(works));
    }
    // (nobody else fits in: one line for all of them. That goes for everybody who isn't there in any case, so whatever
    // else keeps them out of that area need not be told)
    const all = [...tr.chain, { steps: tr.dead?.steps || tr.steps || [] }, ...(tr.dead?.per || [])].flatMap((c) => c.steps.filter((s) => s.tech === 'full' && !s.over));
    // (only when it is someone there who allows no more people, not the one who would join)
    for (const f of all.filter((s) => !s.extra && (s.limRole || s.limJ === i || s.who.includes(s.limJ)))) {
      const absent = (j) => j !== i && !f.who.includes(j) && !placed[j];
      tr.chain = tr.chain.map((c) => (c.narrow && absent(c.j) && c.out.every(([r, k]) => cellAt(p, r, k).r === f.reg) ? { ...c, steps: [{ ...f, cells: c.out }] } : c));
      for (const x of tr.dead?.per || []) if (absent(x.j) && x.cells.every(([r, k]) => cellAt(p, r, k).r === f.reg)) x.steps = [{ ...f, cells: x.cells }];
      // (said once, it need not be said again between brackets)
      const drop1 = (steps) => (steps || []).map((s) => (s.asides ? { ...s, asides: s.asides.filter((a) => !(absent(a.j) && cellAt(p, ...a.cell).r === f.reg)) } : s));
      tr.chain = tr.chain.map((c) => ({ ...c, steps: drop1(c.steps) }));
      if (tr.dead) tr.dead.steps = drop1(tr.dead.steps);
      if (tr.steps) tr.steps = drop1(tr.steps);
    }
    // (full, and whoever is there can't be the one a clue asks for: that is the whole reason. "Gaia needs a bandit
    // there, but apart from her only Viggo is, and he can't be that")
    const j0 = tr.dead?.j;
    if (j0 != null && tr.dead.had) for (const f of all.filter((s) => !s.extra && s.reg === area)) {
      const there = [...new Set([...f.who, ...(outside ? [] : [i])])];
      if (!there.includes(j0)) continue;
      const fails = needsOf(p, M, rulesFor(p, M))[j0].find(({ k }) => {
        const role = k.role ? (p.roles || []).find((r) => norm(r.id) === norm(k.role)) : null;
        const open = role && isHiddenRole(role) && M['@' + norm(role.id)] === undefined;
        const sub = { ...M, '@self': j0 };
        const need = k.min != null ? k.min : k.n;
        const from = [...ev[j0]].filter((y) => j0 !== i || cells.includes(y));
        return need > 0 && p.suspects.every((s, j) => {
          if (j === j0 || (open && roleSure['@' + norm(role.id)]?.no.has(j))) return true;
          const spots = j === i ? cells : [...ev[j]].filter((z) => there.includes(j) || areaOf(z) !== area);
          return !spots.some((z) => from.some((y) => {
            const a = rc(y);
            const b = rc(z);
            if (a[0] === b[0] || a[1] === b[1]) return false;
            const pos = Array(p.suspects.length).fill(null);
            pos[j0] = a;
            pos[j] = b;
            return (!role || open || evalConstraint(p, { type: 'isRole', role: role.id }, j, pos, M)) && (!k.test || evalConstraint(p, k.test, j, pos, sub));
          }));
        });
      });
      if (!fails) continue;
      tr.chain = tr.chain.filter((c) => c.steps.some((s) => s.tech === 'full')).map((c) => ({ ...c, steps: c.steps.filter((s) => s.tech === 'full') }));
      if (!tr.chain.length) tr.chain = [{ j: j0, narrow: true, out: [], left: [], steps: [f] }];
      tr.dead = { ...tr.dead, steps: [], lacks: { owner: j0, ci: fails.ci ?? null, role: fails.k.role || null, who: there.filter((j) => j !== j0) } };
      break;
    }
    const others = [...tr.chain, ...(tr.dead?.lacks ? [{ steps: [{ tech: 'support' }] }] : []), ...(tr.dead?.steps || tr.steps || []).map((s) => ({ steps: [s] }))];
    const rest = others.filter((c) => c.steps.some((s) => s.tech !== 'full'));
    const read = rest.reduce((s, c) => s + 1 + 0.5 * (c.steps.filter((q) => q.tech !== 'full').length - 1), 0)
      + 2 * new Set(others.flatMap((c) => c.steps.filter((s) => s.tech === 'full').map((s) => `${s.reg}/${s.who}`))).size + (tr.dead?.per?.length || 0)
      // (what is told between brackets has to be read too)
      + others.reduce((s, c) => s + c.steps.reduce((q, x) => q + (x.tech === 'full' ? 0 : 0.5 * (x.asides?.length || 0)), 0), 0);
    return { tr, read };
  };
  // Who a hint silently leaves out: "only Flora and Gaia can still be in rows 9 and 10" says nothing about Viggo, whom
  // the player has no notes for. An earlier hint ruled him out there (or the reasoning did in silence), but on the
  // board nothing shows it: so why he can't be there is told along with it, in short.
  const own0 = (j) => unaryCells(p, j, M).map(([r, c]) => r * C + c).filter((x) => !blockedByPlaced(x) && (!xs.has(x) || solCells.has(x)));
  const leftOut = (h) => {
    const base = h.kind === 'general' ? evident : known;
    const gone = todo.map((j) => ({ j, cells: notes[j]?.size ? [] : own0(j).filter((x) => !base[j].has(x)) })).filter((q) => q.cells.length);
    if (!gone.length) return [];
    // what the hint claims: which squares nobody else can be on
    const claims = [];
    const line = (axis, l) => (j, x) => rc(x)[axis] === l;
    const least = (g) => { if (g.least?.how === 'lines') for (const l of g.least.lines) claims.push({ skip: [], fits: (j, x) => rc(x)[g.least.axis] === l && areaOf(x) !== g.reg }); };
    const need = (n, skip) => {
      if (n.kind === 'line') claims.push({ skip, at: [n.axis, n.line], fits: line(n.axis, n.line) });
      else if (n.kind === 'demand') claims.push({ skip, fits: (j, x) => evalSelf(p, n.test, j, x, M, p.suspects.length) });
      else if (n.kind === 'clue') {
        const k = needsOf(p, M, rulesFor(p, M))[n.owner].find((q) => (q.ci ?? null) === n.ci && (q.k.role || null) === n.role)?.k;
        if (!k?.test) return;
        const role = k.role ? (p.roles || []).find((q) => norm(q.id) === norm(k.role)) : null;
        const open = role && isHiddenRole(role) && M['@' + norm(role.id)] === undefined;
        const sub = { ...M, '@self': n.owner };
        claims.push({ skip: [...skip, n.owner], fits: (j, x) => !(open && roleSure['@' + norm(role.id)]?.no.has(j)) && [...evident[n.owner]].some((y) => {
          const a = rc(y);
          const b = rc(x);
          if (a[0] === b[0] || a[1] === b[1]) return false;
          const pos = Array(p.suspects.length).fill(null);
          pos[n.owner] = a;
          pos[j] = b;
          return (!role || open || evalConstraint(p, { type: 'isRole', role: role.id }, j, pos, M)) && evalConstraint(p, k.test, j, pos, sub);
        }) });
      }
    };
    if (h.kind === 'general') {
      if (h.rule === 'lines' && h.hidden) for (const l of h.lines) claims.push({ skip: h.group, at: [h.axis, l], fits: line(h.axis, l) });
      if (h.rule === 'lines' && !h.hidden) claims.push({ only: h.group, fits: (j, x) => !h.lines.includes(rc(x)[h.axis]) });
      if (h.rule === 'blocks') claims.push({ only: [h.q], fits: () => true });
      if (h.rule === 'only' || h.rule === 'spots') need(h.need, h.could || []);
      if (h.rule === 'fills') { least(h); for (const g of h.groups || []) { least(g); if (g.kind === 'need') need(g.need, []); } }
    }
    // (and in the stories: "then nobody can be in row 9 any more", "row 9 needs Gaia")
    const seen = new Set();
    const look = (o) => {
      if (!o || typeof o !== 'object') return;
      if (Array.isArray(o)) { o.forEach(look); return; }
      const at = o.tech === 'rowNeed' || o.tech === 'colNeed' ? [o.tech === 'colNeed' ? 1 : 0, o.line] : o.per && o.line ? [o.line.axis, o.line.line] : null;
      if (at && !seen.has(at.join())) { seen.add(at.join()); claims.push({ skip: [], at, fits: line(...at) }); }
      // ("somebody must be in the freezer aisle, and only Val still can")
      if (o.head && o.tech === 'demand' && !seen.has(`d${o.d}`)) { seen.add(`d${o.d}`); claims.push({ skip: [...o.who, ...(o.could || [])], fits: (j, x) => evalSelf(p, o.test, j, x, M, p.suspects.length) }); }
      for (const [k, v] of Object.entries(o)) if (k !== 'parts') look(v);
    };
    look(h);
    const before = (j, cells) => { // (what was ruled out before that: so the reason never leans on itself)
      const list = K0out;
      const at = list.findIndex(([a, r, c]) => a === j && cells.includes(r * C + c));
      const off = p.suspects.map((s, q) => new Set(excluded[q]));
      if (at >= 0) {
        const early = new Set(list.slice(0, at).map(String));
        for (const [a, r, c] of list.slice(at)) if (!notes[a]?.size && !early.has(String([a, r, c]))) off[a].delete(r * C + c);
      }
      return p.suspects.map((s, q) => (placed[q] ? evident[q] : new Set(notes[q]?.size ? evident[q] : own0(q).filter((x) => !off[q].has(x)))));
    };
    const res = [];
    for (const { j, cells: all } of gone) {
      const mine = claims.filter((q) => !q.skip?.includes(j) && (!q.only || q.only.includes(j)) && all.some((x) => q.fits(j, x)));
      const cells = all.filter((x) => mine.some((q) => q.fits(j, x)));
      if (!cells.length) continue;
      // (about whole rows: then those are named, not the squares)
      const lines = mine.every((q) => q.at && q.at[0] === mine[0].at[0]) ? { axis: mine[0].at[0], lines: [...new Set(mine.map((q) => q.at[1]))].sort((a, b) => a - b) } : null;
      const area = cells.every((x) => areaOf(x) === areaOf(cells[0])) ? areaOf(cells[0]) : null;
      const ev = before(j, cells);
      const was = lostAsLines;
      lostAsLines = true;
      const said = areaStory(j, { area, cells, outside: false }, Infinity, ev.map((set, q) => (q === j ? new Set([...set, ...cells]) : set)));
      lostAsLines = was;
      const item = { i: j, reg: area, cells: cells.map(rc), out: cells.map((x) => [j, ...rc(x)]), lines };
      const earlier = cells.every((x) => excluded[j].has(x));
      // (a row that nobody else could use in the first place: that says nothing about why this person can't)
      const empty = said?.tr.dead?.line && !said.tr.dead.per?.length;
      if (said?.tr.dead && !empty && said.read <= (earlier ? ALSO_READ - 2 : ALSO_READ)) res.push({ ...item, story: said.tr, read: said.read });
      else if (earlier) res.push({ ...item, earlier: true, read: 0.5 });
    }
    return res;
  };
  hintBase.leftOut = leftOut;
  const findGenerals = (toNote, low) => {
    const until = Date.now() + BUDGET * 0.5;
    const list = [];
    const sound = (out) => out.every(([j, r, c]) => r !== sol[j][0] || c !== sol[j][1]);
    const counts = (j, x) => canDrop(j, x);
    const add = (g, read, longest = 8) => {
      const off = g.out.filter(([j, r, c]) => counts(j, r * C + c));
      const n = off.length;
      // (a rule about several people at once is worth it sooner: it saves a hint for each of them)
      if (n < (low ? 2 : toNote || new Set(off.map(([j]) => j)).size > 1 ? 3 : 5) || read > longest || !sound(g.out)) return;
      // (many squares count, but a line of thought that is easy to follow counts more)
      const gain = n / Math.max(2, read) ** 1.5;
      // (squares that are left for nobody: those can get a cross, also when there are no notes to take away)
      const less = evident.map((set) => new Set(set));
      for (const [j, r, c] of g.out) less[j].delete(r * C + c);
      const cross = [...new Set(g.out.map(([, r, c]) => r * C + c))].filter((x) => !xs.has(x) && !solCells.has(x) && !less.some((set) => set.has(x))).map(rc);
      if (gain >= 0.3 || low) list.push({ kind: 'general', ...g, cross, drop: g.out.filter(([j, r, c]) => noted1(j, r * C + c)), count: n, score: read, gain });
    };
    // a. an area that is full: everybody who does not fit in any more, together
    const now = propagate(p, placed, evident, M);
    const byArea = new Map();
    now.why.forEach((ws, j) => ws.forEach((w) => {
      if (w.tech !== 'full' || w.round !== 1 || w.over || placed[j]) return;
      const key = `${w.reg}`;
      const g = byArea.get(key) || { step: w, out: [] };
      if (g.step.who.join() === w.who.join() && g.step.limJ === w.limJ && g.step.limRole === w.limRole) g.out.push([j, ...rc(w.cell)]);
      byArea.set(key, g);
    }));
    for (const g of byArea.values()) add({ rule: 'full', reg: g.step.reg, step: g.step, out: g.out }, 2);
    // "these four areas are taken, so the others are the empty ones": everything there at once
    const gone = now.why.flatMap((ws, j) => (placed[j] ? [] : ws.filter((w) => w.tech === 'voids' && w.round === 1 && !w.over).map((w) => ({ j, w }))));
    if (gone.length) add({ rule: 'voids', step: gone[0].w, regs: p.regions.map((g) => g.id).filter((g) => !gone[0].w.occ.some((o) => o.reg === g)), at: [], out: gone.map(({ j, w }) => [j, ...rc(w.cell)]) }, 1.5 + 0.5 * gone[0].w.occ.length);
    // "Ayla was the only one on a carpet": so nobody else is on any carpet
    if (!toNote) for (const i of p.suspects.keys()) {
      const off = now.why.flatMap((ws, j) => (placed[j] ? [] : ws.filter((w) => w.tech === 'onlyOne' && w.owner === i && w.round === 1).map((w) => [j, ...rc(w.cell)])));
      if (!off.length) continue;
      const ci = (p.suspects[i].constraints || []).findIndex((k) => exclusive(k) || kids(k).some(exclusive));
      add({ rule: 'solo', q: i, ci: ci < 0 ? null : ci, at: [...evident[i]].map(rc), out: off }, 1);
    }
    // everything one person's own clues and those of the others rule out for them at once, over the whole board: one rule
    // ("Cayla can only be on the yellow squares: nowhere else is there anybody who can make her clue come true"),
    // not the same reason area by area
    for (const i of todo) {
      if (toNote && (notes[i]?.size || evident[i].size > 50)) continue;
      const by = new Map();
      for (const w of now.why[i]) {
        if (w.round !== 1 || w.tech === 'full' || w.tech === 'block' || !evident[i].has(w.cell)) continue;
        const k = `${w.tech}/${w.owner ?? ''}/${w.other ?? ''}/${w.ci ?? ''}/${w.role ?? ''}/${w.line ?? ''}/${w.group ?? ''}/${w.d ?? ''}/${w.tech === 'fillup' ? `${w.reg}/${w.axis}` : ''}`;
        by.set(k, [...(by.get(k) || []), w]);
      }
      // (the reasons that clear most, three at most)
      const top = [...by.values()].sort((a, b) => b.length - a.length).slice(0, 3);
      if (!top.length) continue;
      const steps = summarize(top.flat(), rc, now.why);
      const off = new Set(top.flat().map((w) => w.cell));
      const left = [...evident[i]].filter((x) => !off.has(x)).map(rc);
      if (left.length) add({ rule: 'area', whole: true, i, reg: null, outside: false, story: { chain: [], steps, left }, left, out: [...off].map((x) => [i, ...rc(x)]) }, steps.length);
    }
    // a'. rows (columns) that belong to a few people together: "Clara and Hudson can only be in rows 1 and 2: nobody else
    // can use those", and the other way round: "only Flora and Gaia can still be in rows 9 and 10, so they are there"
    const lineNeeds = [0, 1].map((axis) => emptyLines(p, rulesFor(p, M), evident, evident, axis));
    if (!toNote) for (const [axis, size] of [[0, p.rows], [1, C]]) {
      const lineOf = (x) => rc(x)[axis];
      const on = new Map(todo.map((j) => [j, new Set([...evident[j]].map(lineOf))]));
      const put = (group, lines, hidden) => {
        const who = hidden ? group : todo.filter((j) => !group.includes(j));
        const out = who.flatMap((j) => [...evident[j]].filter((x) => lines.has(lineOf(x)) !== hidden).map((x) => [j, ...rc(x)]));
        const at = group.flatMap((j) => [...evident[j]].filter((x) => lines.has(lineOf(x)))).map(rc);
        if (out.length) add({ rule: 'lines', axis, lines: [...lines].sort((a, b) => a - b), group, hidden, at, out, ...(hidden && lineNeeds[axis] ? { tight: lineNeeds[axis].tell } : {}) }, 1 + 0.5 * group.length + (hidden && lineNeeds[axis] ? 1 : 0));
      };
      const few = todo.filter((j) => on.get(j).size <= 4);
      for (const k of [2, 3, 4]) {
        if (todo.length <= k) break;
        for (const group of subsets(few, k)) {
          const lines = new Set(group.flatMap((j) => [...on.get(j)]));
          if (lines.size === k) put(group, lines, false);
        }
      }
      const need = size === p.suspects.length ? null : lineNeeds[axis];
      if (size !== p.suspects.length && !need) continue; // (only rows that have somebody)
      const free = Array.from({ length: size }, (_, l) => l).filter((l) => !need || need.must.has(l)).filter((l) => !placed.some((q) => q && q[axis] === l));
      for (const k of [2, 3]) {
        if (todo.length <= k) break;
        for (const lines of subsets(free, k)) {
          const group = todo.filter((j) => lines.some((l) => on.get(j).has(l)));
          if (group.length === k) put(group, new Set(lines), true);
        }
      }
    }
    // b. squares that would take every place someone has left, whoever stands there
    for (const q of todo) {
      // (not where someone else is in any case, for a person who was alone)
      const taken = now.why[q].filter((w) => w.tech === 'taken' && w.round === 1);
      const at = [...evident[q]].filter((y) => !taken.some((w) => w.cell[0] * C + w.cell[1] === y || w.cell === y));
      const busy = [...new Map(taken.map((w) => [w.reg, { reg: w.reg, j: w.other }])).values()];
      if (at.length < 2 || at.length > 6) continue;
      const alone = rulesFor(p, M)[q].some((k) => k.type === 'alone' || (k.type === 'company' && k.n === 0));
      const out = [];
      const cells = [];
      for (let x = 0; x < p.rows * C; x++) {
        if (!cellAt(p, ...rc(x)).occ) continue;
        const [r, c] = rc(x);
        const how = at.map((y) => { const b = rc(y); return b[0] === r ? 'row' : b[1] === c ? 'col' : alone && areaOf(y) === areaOf(x) ? 'area' : null; });
        if (how.includes(null)) continue;
        const who = todo.filter((j) => j !== q && evident[j].has(x) && canDrop(j, x));
        if (!who.length) continue;
        cells.push({ cell: rc(x), how, who });
        for (const j of who) out.push([j, r, c]);
      }
      // (all of them in one row, column or area: then that line is theirs, which says it for all its squares at once)
      const line = ['col', 'row'].map((axis, a) => ({ axis, n: rc(at[0])[1 - a] })).find(({ n }, a) => at.every((y) => rc(y)[1 - a] === n))
        || (alone && at.every((y) => areaOf(y) === areaOf(at[0])) ? { axis: 'area', n: areaOf(at[0]) } : null);
      const on = (cell) => !!line && (line.axis === 'col' ? cell[1] === line.n : line.axis === 'row' ? cell[0] === line.n : cellAt(p, ...cell).r === line.n);
      const loose = cells.filter((x) => !on(x.cell));
      if (out.length) add({ rule: 'blocks', q, at: at.map(rc), busy, line, cells: loose, lineWho: [...new Set(cells.filter((x) => on(x.cell)).flatMap((x) => x.who))], out }, line ? 1.5 + loose.length : 1 + 0.25 * at.length + 0.5 * cells.length + 0.25 * busy.length);
    }
    // c. "suppose Albert is somewhere in the saloon": what that means for the whole area in one go
    lostAsLines = true;
    // (the most promising first, and no further once nothing left can clear more than what was found: on a slow phone
    // the time would otherwise be gone before the best rule is reached)
    const worth = (i, cells) => cells.filter((x) => counts(i, x)).length;
    const beaten = (n) => !toNote && list.some((g) => g.gain >= n / 2 ** 1.5);
    const later = []; // (long lines of thought: perhaps shorter when cut short, tried after all the others)
    const study = (i, { area, cells, outside, use }, caps, whole) => {
        // (the whole line of thought, and also cut short after a few steps: "he has to be beside the piano then" may
        // clear nearly as much as the long proof that he can't be there at all)
        for (const cap of caps) {
        if (Date.now() > until) return;
        const said = areaStory(i, { area, cells, outside }, cap, evident);
        if (!said) { if (cap === Infinity) return; continue; }
        const { tr, read } = said;
        if (use) { if (tr.dead) use(tr, read); return; }
        const keep = new Set((tr.left || []).map(([r, c]) => r * C + c));
        if (cap === Infinity && tr.dead && !outside) {
          const sig = (steps) => (steps || []).map((s) => `${s.tech}/${s.owner ?? ''}/${s.other ?? ''}/${s.ci ?? ''}`).sort().join();
          const k = `${tr.dead.j}|${sig(tr.dead.steps)}|${tr.chain.map((c) => `${c.j}:${sig(c.steps)}`).sort().join()}`;
          whole.set(k, [...(whole.get(k) || []), { reg: area, story: tr, read, out: cells.map((x) => [i, ...rc(x)]) }]);
          // ("wherever Adonis and his two companions were, they take three rows and three columns": a line of thought of
          // its own that goes for all areas, each with its own end)
          const fill = [...tr.chain, tr.dead, ...(tr.dead.per || [])].flatMap((c) => c.steps || []).filter((s) => s.tech === 'fillup');
          if (fill.length && read <= 3 && fill.every((s) => s.reg === area && s.who.length === 1 && s.who[0] === i))
            whole.set('fill', [...(whole.get('fill') || []), { reg: area, story: tr, read, fill: fill[0], out: cells.map((x) => [i, ...rc(x)]) }]);
        }
        add({ rule: 'area', i, reg: area, outside, story: tr, left: tr.left || [], out: cells.filter((x) => !keep.has(x)).map((x) => [i, ...rc(x)]) }, read);
        // (cut short only when the whole line of thought is a long one)
        if (cap === Infinity && read > 4 && !outside) later.push({ i, g: { area, cells, outside } });
        if (cap < Infinity && tr.dead) break;
        }
    };
    // d. "Somebody has to be the bandit beside the piano that Gaia's clue asks for. Albert, Brianna and Dudley still could:
    // Dudley can't because ..., Albert can't because ..., so it is Brianna": all her other squares fall away, wherever
    // they are. The same for a row or column that needs somebody, and for what the page demands of everybody together.
    // e. "Somebody has to sit on a chair, and the chairs left are both in column 3": whoever it is, nobody else can be in
    // column 3. The same for any square from where one person would take all those places at once.
    const reserve = (need, can) => {
      const spots = [...new Set(can.flatMap(({ at }) => at))];
      if (can.length < 2 || spots.length > 10) return;
      const out = [];
      for (const i of todo) {
        if (i === need.owner) continue;
        const own = can.find(({ j }) => j === i)?.at || [];
        for (const x of evident[i]) {
          if (own.includes(x)) continue;
          const [r, c] = rc(x);
          if (can.every(({ j, at }) => j === i || at.every((y) => y === x || rc(y)[0] === r || rc(y)[1] === c))) out.push([i, r, c]);
        }
      }
      if (!out.length) return;
      const line = [1, 0].map((axis) => ({ axis, n: rc(spots[0])[axis] })).find(({ axis, n }) => (need.kind !== 'line' || axis !== need.axis) && spots.every((y) => rc(y)[axis] === n)) || null;
      const loose = [...new Set(out.filter((o) => !line || o[1 + line.axis] !== line.n).map((o) => o[1] * C + o[2]))].map(rc);
      add({ rule: 'spots', need, at: spots.map(rc), line, cells: loose, who: [...new Set(out.map((o) => o[0]))], out }, 2 + 0.5 * loose.length + (need.tight ? 1 : 0));
    };
    // f. "Fabrice was in the living room with somebody, and only two rows are left there: those rows are theirs", so
    // nobody outside the living room can be in them. The same for several groups together: "no area is empty, so the
    // four areas at the bottom take the four bottom rows", "somebody in the dining room and somebody on a chair: that
    // takes columns 5 and 6". Groups that share no square are different people. `crowds`: { n, at: squares per person }
    const crowds = [];
    const fills = () => {
      const areas = p.suspects.map((q, j) => new Set([...evident[j]].map(areaOf)));
      for (const reg of new Set(areas.flatMap((q) => [...q]))) {
        const sure = p.suspects.map((q, j) => j).filter((j) => areas[j].size === 1 && areas[j].has(reg));
        const all = evident.flatMap((set) => [...set].filter((x) => areaOf(x) === reg));
        // how many people are there at least: those who can be nowhere else, somebody and whom their clue puts with them,
        // or one for every row (column) that lies in this area altogether
        const least = [{ n: sure.length, how: 'sure', who: sure }];
        for (const s of sure) {
          for (const { k, ci } of needsOf(p, M, rulesFor(p, M))[s]) if (k.test?.type === 'with' && k.test.person === '@self') least.push({ n: 1 + (k.min != null ? k.min : k.n), how: 'with', who: [s], ci: ci ?? null });
          if (p.suspects[s].victim) least.push({ n: 2, how: 'victim', who: [s] });
        }
        for (const [axis, size] of [[0, p.rows], [1, C]]) {
          if (size !== p.suspects.length && !lineNeeds[axis]) continue;
          const lines = Array.from({ length: size }, (_, l) => l).filter((l) => (size === p.suspects.length || lineNeeds[axis].must.has(l))
            && evident.some((set) => [...set].some((x) => rc(x)[axis] === l)) && evident.every((set) => [...set].every((x) => rc(x)[axis] !== l || areaOf(x) === reg)));
          if (!lineNeeds[axis]) least.push({ n: lines.length, how: 'lines', axis, lines });
        }
        const best = least.reduce((a, b) => (b.n > a.n ? b : a));
        if (best.n >= 1) crowds.push({ kind: 'area', reg, n: best.n, least: best, at: evident.map((set) => [...set].filter((x) => areaOf(x) === reg)) });
        if (best.n < 2) continue;
        for (const axis of [0, 1]) {
          const lines = [...new Set(all.map((x) => rc(x)[axis]))].sort((a, b) => a - b);
          if (lines.length !== best.n) continue;
          const out = todo.flatMap((j) => [...evident[j]].filter((x) => areaOf(x) !== reg && lines.includes(rc(x)[axis])).map((x) => [j, ...rc(x)]));
          if (out.length) add({ rule: 'fills', reg, axis, lines, least: best, at: [...new Set(all)].map(rc), out }, 3);
        }
      }
    };
    const fillsTogether = () => {
      todo.forEach((i) => { if (evident[i].size <= 12) crowds.push({ kind: 'person', i, n: 1, at: evident.map((set, j) => (j === i ? [...set] : [])) }); });
      const all = [];
      const seen = new Set();
      // (what the page demands first: told in one sentence for several areas)
      const first = (g) => (g.kind === 'need' ? (g.need.kind === 'demand' ? 0 : 1) : g.kind === 'area' ? 2 : 3);
      for (const g of [...crowds].sort((a, b) => b.n - a.n || first(a) - first(b))) {
        const cells = new Set(g.at.flat());
        const key = [...cells].sort((a, b) => a - b).join();
        if (!cells.size || seen.has(key)) continue;
        seen.add(key);
        const lines = [0, 1].map((axis) => [...cells].reduce((m, x) => m | (1 << rc(x)[axis]), 0));
        all.push({ ...g, cells, lines, own: g.at.map((l) => new Set(l)) });
      }
      const bits = (m) => { let q = 0; for (let v = m; v; v &= v - 1) q++; return q; };
      for (const axis of [0, 1]) {
        const few = all.filter((g) => bits(g.lines[axis]) <= 5);
        const go = (from, set, mask, n) => {
          if (Date.now() > until) return;
          // (one group is enough when the page or a clue counts them: "four people were on a carpet, and there are only
          // carpets in four columns")
          if ((set.length > 1 || (n > 1 && set[0]?.kind === 'need')) && bits(mask) === n) {
            if (set.every((g) => g.kind === 'person')) return; // (that is the rule about people in rows)
            const lines = Array.from({ length: axis ? C : p.rows }, (_, l) => l).filter((l) => mask & (1 << l));
            const out = todo.flatMap((j) => [...evident[j]].filter((x) => lines.includes(rc(x)[axis]) && !set.some((g) => g.own[j].has(x))).map((x) => [j, ...rc(x)]));
            const texts = new Set(set.map((g) => (g.kind === 'need' && g.need.kind === 'demand' && g.need.test.type === 'in' ? 'in' : g))).size;
            if (out.length) add({ rule: 'fills', axis, lines, groups: set.map(({ cells, lines: l, own, at, ...g }) => (g.kind === 'person' ? { ...g, axis, lines: lines.filter((y) => l[axis] & (1 << y)) } : g)), at: [...new Set(set.flatMap((g) => [...g.cells]))].map(rc), out }, 2 + texts + 0.3 * set.length);
            return;
          }
          if (set.length === 4) return;
          for (let q = from; q < few.length; q++) {
            const g = few[q];
            const m = mask | g.lines[axis];
            if (bits(m) > 6 || (set.length && bits(g.lines[axis]) === g.n) || set.some((h) => [...h.cells].some((x) => g.cells.has(x)))) continue;
            if (!set.length && g.kind !== 'need' && bits(m) === g.n) continue; // (that one fills its rows by itself)
            go(q + 1, [...set, g], m, n + g.n);
          }
        };
        go(0, [], 0, 0);
      }
    };
    // g. "Whichever it is, row 7 is taken": two or three people tied together by their clues, who can only be in a few
    // rows (columns). When one of those rows holds one of them every time, nobody else can be there.
    const tied = () => {
      const n = p.suspects.length;
      const rules = rulesFor(p, M);
      const links = new Map(); // ("a/b", a < b: every clue that ties those two)
      rules.forEach((list, o) => list.forEach((r) => pairParts(r).forEach((k) => {
        const refs = k._names ? [] : refsOf(p, k, M).filter((j) => j !== o);
        if (refs.length !== 1) return;
        const key = [o, refs[0]].sort((a, b) => a - b).join('/');
        links.set(key, [...(links.get(key) || []), { o, j: refs[0], k, ci: srcOf.get(r) ?? null }]);
      })));
      const fits = (l, co, cj) => {
        const memo = pairMemo(l.k, l.o, l.j, M, p.rows * C);
        const slot = co * p.rows * C + cj;
        if (!memo[slot]) {
          const a = rc(co);
          const b = rc(cj);
          const pos = Array(n).fill(null);
          pos[l.o] = a;
          pos[l.j] = b;
          memo[slot] = a[0] !== b[0] && a[1] !== b[1] && evalConstraint(p, l.k, l.o, pos, M) ? 1 : 2;
        }
        return memo[slot] === 1;
      };
      for (const m of todo) {
        if (evident[m].size > 40) continue;
        const near = todo.filter((j) => j !== m && links.has([m, j].sort((a, b) => a - b).join('/')));
        if (!near.length) continue;
        const lineSets = [0, 1].map((axis) => new Set([...evident[m]].map((x) => rc(x)[axis])));
        if (Math.min(lineSets[0].size, lineSets[1].size) > 5) continue;
        const withM = new Map(near.map((j) => {
          const ls = links.get([m, j].sort((a, b) => a - b).join('/'));
          return [j, new Map([...evident[m]].map((x) => [x, [...evident[j]].filter((y) => ls.every((l) => (l.o === m ? fits(l, x, y) : fits(l, y, x))))]))];
        }));
        const groups = [...near.map((j) => [j]), ...subsets(near, 2)];
        for (const axis of [0, 1]) {
          if (lineSets[axis].size > 5) continue;
          const done = new Set(); // (lines a smaller group takes already)
          for (const mates of groups) {
            if (Date.now() > until) return;
            // per row of m: the rows of the others then; a row of m where one of them has no place left is no option
            const options = [...lineSets[axis]].sort((a, b) => a - b).map((l) => {
              const at = [...evident[m]].filter((x) => rc(x)[axis] === l && mates.every((j) => withM.get(j).get(x).length));
              return { line: l, at, mates: mates.map((j) => ({ j, lines: [...new Set(at.flatMap((x) => withM.get(j).get(x)).map((y) => rc(y)[axis]))].sort((a, b) => a - b) })) };
            });
            const real = options.filter((o) => o.at.length);
            if (real.length < 2 || real.length > 4) continue;
            const lines = [...new Set(real.flatMap((o) => [o.line, ...o.mates.flatMap((q) => q.lines)]))]
              .filter((l) => !done.has(l) && real.every((o) => o.line === l || o.mates.some((q) => q.lines.length === 1 && q.lines[0] === l)))
              .sort((a, b) => a - b);
            if (!lines.length) continue;
            const used = mates.filter((j) => lines.some((l) => real.some((o) => o.line !== l && o.mates.some((q) => q.j === j && q.lines.length === 1 && q.lines[0] === l))));
            if (used.length < mates.length) continue;
            lines.forEach((l) => done.add(l));
            const all = [m, ...mates];
            const out = todo.filter((j) => !all.includes(j)).flatMap((j) => [...evident[j]].filter((x) => lines.includes(rc(x)[axis])).map((x) => [j, ...rc(x)]));
            const at = [...new Set([...real.flatMap((o) => o.at), ...real.flatMap((o) => o.at.flatMap((x) => mates.flatMap((j) => withM.get(j).get(x))))])].map(rc);
            const refs = [...new Map(mates.flatMap((j) => links.get([m, j].sort((a, b) => a - b).join('/')).map((l) => [`${l.o}/${l.ci}`, { o: l.o, ci: l.ci }]))).values()];
            if (out.length) add({ rule: 'tied', axis, lines, m, group: all, refs, options: real.map(({ line, mates: q }) => ({ line, mates: q })), none: options.filter((o) => !o.at.length).map((o) => o.line), at, out }, 1.5 + 0.5 * real.length * mates.length + 0.5 * (options.length - real.length));
          }
        }
      }
    };
    // h. "Only three people have a task, and Ana, Bo and Edda each have one": then nobody else can be on such a square.
    // Also when it isn't known yet who somebody is: "the four corners are out, so the four edges hold four people at sea"
    const quota = () => {
      for (const { k, test, max, tasks, exact } of demandsOf(p).caps) {
        const does = evident.map((set, j) => new Set([...set].filter((x) => evalSelf(p, test, j, x, M, p.suspects.length))));
        const sure = p.suspects.map((s, j) => j).filter((j) => evident[j].size && does[j].size === evident[j].size);
        if (sure.length > max) continue;
        const more = crowds.filter((g) => g.kind !== 'person' && g.at.some((l) => l.length) && g.at.every((l, j) => l.every((x) => does[j].has(x)))).map((g) => ({ ...g }));
        for (const [axis, size] of [[0, p.rows], [1, C]]) for (let line = 0; line < size; line++) {
          if (!(size === p.suspects.length || lineNeeds[axis]?.must.has(line)) || placed.some((q) => q && q[axis] === line)) continue;
          const at = evident.map((set) => [...set].filter((x) => rc(x)[axis] === line));
          if (at.every((l, j) => l.every((x) => does[j].has(x)))) more.push({ kind: 'need', need: { kind: 'line', axis, line, ...(lineNeeds[axis] ? { tight: lineNeeds[axis].tell } : {}) }, n: 1, at });
        }
        const cells = more.map((g) => new Set(g.at.flat()));
        const base = new Set(sure.flatMap((j) => [...evident[j]]));
        let best = sure.length === max ? [] : null;
        const go = (from, set, n) => {
          if (best || Date.now() > until) return;
          if (n === max) { best = set; return; }
          if (set.length === 4) return;
          for (let q = from; q < more.length; q++) {
            if (n + more[q].n > max || [...cells[q]].some((x) => base.has(x) || set.some((g) => cells[g].has(x)))) continue;
            go(q + 1, [...set, q], n + more[q].n);
          }
        };
        go(0, [], sure.length);
        if (!best) continue;
        const out = todo.filter((j) => !sure.includes(j)).flatMap((j) => [...does[j]].filter((x) => !best.some((g) => more[g].at[j].includes(x))).map((x) => [j, ...rc(x)]));
        const groups = best.map((g) => { const { at, ...rest } = more[g]; return rest; });
        const at = [...new Set([...sure.flatMap((j) => [...evident[j]]), ...best.flatMap((g) => [...cells[g]])])].map(rc);
        if (out.length) add({ rule: 'quota', need: { kind: 'demand', rule: k ? ruleRef(k) : null, role: k?._role || null, test, min: max }, tasks: tasks || null, max, exact, sure, groups, at, out }, 1.5 + (sure.length > 3 ? 0.5 : 0) + 0.75 * groups.length);
      }
    };
    // These people can't be the only ones in that area: one of them needs company there that the others don't give (the
    // victim was with exactly one other, "another man and woman in his room").
    const cannotFill = (l, reg) => l.some(({ j, at }) => {
      if (p.suspects[j].victim && l.length !== 2) return true;
      return needsOf(p, M, rulesFor(p, M))[j].some(({ k }) => {
        if (k.role && (p.roles || []).some((r) => norm(r.id) === norm(k.role) && isHiddenRole(r)) && M['@' + norm(k.role)] === undefined) return false;
        const sub = { ...M, '@self': j };
        return at.every((x) => p.suspects.filter((q, o) => o !== j && [...evident[o]].some((y) => {
          if ((areaOf(y) === reg) !== l.some((w) => w.j === o)) return false;
          const a = rc(x);
          const b = rc(y);
          if (a[0] === b[0] || a[1] === b[1]) return false;
          const pos = Array(p.suspects.length).fill(null);
          pos[j] = a;
          pos[o] = b;
          return (!k.role || evalConstraint(p, { type: 'isRole', role: k.role }, o, pos, M)) && (!k.test || evalConstraint(p, k.test, o, pos, sub));
        })).length < (k.min != null ? k.min : k.n));
      });
    });
    const settle = (need, min, can) => {
      if (need.kind !== 'line' && can.length) crowds.push({ kind: 'need', need, n: min, at: p.suspects.map((q, j) => can.find((c) => c.j === j)?.at || []) });
      if (min === 1) reserve(need, can);
      const room = need.kind === 'demand' && min === 1 && need.test.type === 'in' && can.length && can.every(({ at }) => at.every((x) => areaOf(x) === areaOf(can[0].at[0]))) ? areaOf(can[0].at[0]) : null;
      if (can.length > (room === null ? 5 : 7) || can.length < min || Date.now() > until) return;
      const proofs = [];
      for (const { j, at } of can) {
        if (placed[j] || at.length > 40 || (room === null && can.length - proofs.length <= min)) continue;
        const area = at.every((x) => areaOf(x) === areaOf(at[0])) ? areaOf(at[0]) : null;
        // (all of it where somebody else was "the only one": that says it, not what would become of that other person)
        const solo = at.map((x) => now.why[j].find((w) => w.cell === x && w.tech === 'onlyOne' && w.round === 1));
        if (solo.every((w) => w && w.owner === solo[0].owner)) {
          proofs.push({ i: j, reg: area, cells: at.map(rc), story: { chain: [], dead: { j, had: [], other: undefined, steps: summarize(solo, rc, now.why) } }, read: 1, out: at.map((x) => [j, ...rc(x)]) });
          continue;
        }
        study(j, { area, cells: at, outside: false, use: (story, read) => proofs.push({ i: j, reg: area, cells: at.map(rc), story, read, out: at.map((x) => [j, ...rc(x)]) }) }, [Infinity], null);
      }
      let left = can.filter(({ j }) => !proofs.some((q) => q.i === j));
      // ("Val may be there, but never alone: then somebody else is there too, and that can only be Ayla"; also instead
      // of a longer proof that he can't be there at all)
      let joins = [];
      if (room !== null && left.length <= 3) {
        const readOf = (q) => proofs.find((x) => x.i === q.j)?.read ?? Infinity;
        const pool = can.filter((q) => !placed[q.j] && readOf(q) > 1 && cannotFill([q], room)).sort((x, y) => readOf(y) - readOf(x));
        let best = null;
        for (const set of [[], ...pool.map((q) => [q]), ...pool.flatMap((q, k) => pool.slice(k + 1).map((w) => [q, w]))]) {
          const rest = left.filter((q) => !set.includes(q));
          if (rest.length !== min || (set.length > 1 && !cannotFill(set, room))) continue;
          const read = 1.5 * set.length + proofs.reduce((n, x) => n + (set.some((q) => q.j === x.i) ? 0 : Math.max(1, x.read)), 0);
          if (!best || read < best.read) best = { read, set, rest };
        }
        if (best) {
          joins = best.set.map(({ j }) => j);
          left = best.rest;
          for (let q = proofs.length - 1; q >= 0; q--) if (joins.includes(proofs[q].i)) proofs.splice(q, 1);
        }
      }
      if (left.length !== min) return;
      const out = [...proofs.flatMap((q) => q.out), ...left.flatMap(({ j, at }) => (placed[j] ? [] : [...evident[j]].filter((x) => !at.includes(x)).map((x) => [j, ...rc(x)])))];
      if (!left.some(({ j }) => out.some((o) => o[0] === j && counts(j, o[1] * C + o[2])))) return;
      proofs.sort((x, y) => x.read - y.read);
      add({ rule: 'only', need, who: left.map(({ j }) => j), could: can.map(({ j }) => j), joins, at: left.flatMap(({ at }) => at.map(rc)), proofs, out }, 1 + 1.5 * joins.length + proofs.reduce((q, x) => q + Math.max(1, x.read), 0), 12);
    };
    if (!toNote) {
      fills();
      needsOf(p, M, rulesFor(p, M)).forEach((list, o) => list.forEach(({ k, ci }) => {
        const min = k.min != null ? k.min : k.n;
        if (!(min >= 1) || !k.test) return;
        const role = k.role ? (p.roles || []).find((r) => norm(r.id) === norm(k.role)) : null;
        const open = role && isHiddenRole(role) && M['@' + norm(role.id)] === undefined;
        const sub = { ...M, '@self': o };
        const helps = (x, j, y) => {
          const a = rc(x);
          const b = rc(y);
          if (a[0] === b[0] || a[1] === b[1]) return false;
          const memo = pairMemo(k, o, j, M, p.rows * C, supportCache);
          const slot = x * p.rows * C + y;
          if (!memo[slot]) {
            const pos = Array(p.suspects.length).fill(null);
            pos[o] = a;
            pos[j] = b;
            memo[slot] = (!role || open || evalConstraint(p, { type: 'isRole', role: role.id }, j, pos, M)) && evalConstraint(p, k.test, j, pos, sub) ? 1 : 2;
          }
          return memo[slot] === 1;
        };
        const can = [];
        p.suspects.forEach((q, j) => {
          if (j === o || (open && roleSure['@' + norm(role.id)]?.no.has(j))) return;
          const at = [...evident[j]].filter((y) => [...evident[o]].some((x) => helps(x, j, y)));
          if (at.length) can.push({ j, at });
        });
        settle({ kind: 'clue', owner: o, ci: ci ?? null, role: k.role || null, min }, min, can);
      }));
      const among = (fits) => p.suspects.map((q, j) => ({ j, at: [...evident[j]].filter((x) => fits(j, x)) })).filter((q) => q.at.length);
      // (and the other way round: with only just enough areas left, each of them has somebody)
      const count = areaCount(p, rulesFor(p, M), evident);
      const taken = count && count.open.size === count.need ? [...count.open].map((reg) => ({ k: count.rule, test: { type: 'in', region: reg }, min: 1 })) : [];
      for (const { k, test, min } of [...demandsOf(p), ...taken]) settle({ kind: 'demand', rule: ruleRef(k), role: k._role || null, test, min }, min, among((j, x) => evalSelf(p, test, j, x, M, p.suspects.length)));
      for (const [axis, size] of [[0, p.rows], [1, C]]) if (size === p.suspects.length || lineNeeds[axis])
        for (let line = 0; line < size; line++) if ((size === p.suspects.length || lineNeeds[axis].must.has(line)) && !placed.some((q) => q && q[axis] === line)) settle({ kind: 'line', axis, line, ...(lineNeeds[axis] ? { tight: lineNeeds[axis].tell } : {}) }, 1, among((j, x) => rc(x)[axis] === line));
      quota();
      tied();
      fillsTogether();
    }
    const people = todo.filter((i) => !toNote || (!notes[i]?.size && evident[i].size <= 50))
      .map((i) => ({ i, n: worth(i, [...evident[i]]) })).sort((a, b) => (toNote ? a.n - b.n : b.n - a.n));
    for (const { i, n } of people) {
      if (beaten(n)) break;
      const per = new Map();
      for (const x of evident[i]) per.set(areaOf(x), [...(per.get(areaOf(x)) || []), x]);
      // (and the other way round: "suppose Brianna is not in the saloon")
      const groups = [...per].map(([area, cells]) => ({ area, cells, outside: false }));
      if (per.size > 2) for (const [area] of per) groups.push({ area, outside: true, cells: [...evident[i]].filter((x) => areaOf(x) !== area) });
      const whole = new Map(); // (areas that are out for the same reason: told as one rule)
      for (const g of groups) if (g.cells.length > 1 && worth(i, g.cells)) study(i, g, [Infinity], whole);
      const filled = whole.get('fill') || [];
      whole.delete('fill');
      if (filled.length > 1) add({ rule: 'area', i, reg: filled[0].reg, more: filled, fill: filled[0].fill, outside: false, story: filled[0].story, left: [], out: filled.flatMap((x) => x.out) }, 1.5 + 0.5 * filled.length);
      for (const l of whole.values())
        if (l.length > 1) add({ rule: 'area', i, reg: l[0].reg, more: l, outside: false, story: l[0].story, left: [], out: l.flatMap((x) => x.out) }, Math.max(...l.map((x) => x.read)) + 0.5 * (l.length - 1));
    }
    later.sort((a, b) => worth(b.i, b.g.cells) - worth(a.i, a.g.cells));
    for (const { i, g } of later) if (!beaten(worth(i, g.cells))) study(i, g, [1, 2, 3, 4], null);
    lostAsLines = false;
    return list.sort((a, b) => b.gain - a.gain);
  };
  // "Note where Albert can be, but not in the bar, because ...": about someone the player has no notes for yet. Nothing
  // falls away, but it is a next step: once noted, the hints can build on it. Only with an easy rule, and when few
  // enough squares are left to be worth noting.
  const NOTE_MAX = 20;
  const noteFact = () => {
    const was = strict;
    strict = false;
    const list = generals(true).filter((g) => g.rule === 'area' && g.score <= 5).map((g) => {
      const off = new Set(g.out.map(([, r, c]) => r * C + c));
      return { ...g, note: true, stay: [...evident[g.i]].filter((x) => !off.has(x)).map(rc) };
    }).filter((g) => g.stay.length > 1 && g.stay.length <= NOTE_MAX);
    strict = was;
    return list.sort((a, b) => a.stay.length + 2 * a.score - (b.stay.length + 2 * b.score))[0] || null;
  };
  // "Emilia has only three squares left: note her there." Nothing new, but a better next step than a long story about
  // somebody else while such a person isn't noted at all.
  // (about: the people the story is about; one of them may have some more squares, for with them noted it can be followed)
  const noteFew = (about = null) => {
    const [i] = todo.filter((j) => !notes[j]?.size && evident[j].size > 1 && evident[j].size <= (about?.has(j) ? 16 : 8) && (!about || about.has(j)))
      .sort((a, b) => evident[a].size - evident[b].size);
    if (i === undefined) return null;
    const stay = [...evident[i]].map(rc);
    return { kind: 'general', rule: 'plain', note: true, i, out: [], drop: [], left: stay, stay, count: 0, score: 1 };
  };
  // For a hint that leans on people the player has not noted anywhere yet ("then nobody can be in the freezer aisle any
  // more", while five of them could be there as far as the player knows). Better first a fact about those people that
  // follows from the page itself: who has to be in a room that can't be empty, a row that is somebody's, where somebody
  // can still be.
  const early = (about) => {
    const was = strict;
    strict = false;
    const list = generals(false, true);
    strict = was;
    const value = (g) => g.count / (2 + g.score);
    const place = list.filter((g) => g.rule === 'only' && g.who.length === 1 && g.at.length <= 6 && g.score <= 9).sort((a, b) => a.at.length + a.score - b.at.length - b.score)[0];
    if (place) return place;
    const wide = list.filter((g) => g.score <= 4 && ((g.rule === 'solo' && g.cross.length + g.drop.length) || (['lines', 'blocks', 'spots', 'fills', 'voids', 'full', 'tied'].includes(g.rule) && Math.max(g.cross.length, g.drop.length) >= 3 && !(g.rule === 'spots' && g.at.length < 2))));
    return wide.sort((a, b) => value(b) - value(a))[0] || noteFact() || noteFew(about);
  };
  hintBase.early = early;
  hintBase.unseen = (j) => !placed[j] && !notes[j]?.size;
  // The shortest story without any split ("suppose Katrijn is there: then nobody can be in the chapel any more"), looked
  // for first: it takes little time, while the searches below can use up all of it on a big puzzle. It is the hint only
  // when they can't settle anybody: a hint that places someone always says more than one square crossed off.
  // (time counted from here: with a hidden role held by several people the preparation above can take a good part of the
  // budget, and then this search, which finds the plainest hints, must not be the one to go without)
  const T1 = Date.now();
  if (!someoneReady) sweep(T1 + BUDGET * 0.4, [0]);
  splitMax = 8;
  // A long story about one square is the last resort: first a smaller general rule about the notes, then (instead of a
  // really long one: the player's own notes come first) an easy rule or a short story about somebody not noted. Such a
  // step is remembered, so the long story gets shorter or isn't needed any more. Gives a hint, or { i, trials }.
  // (the squares of such a step with the shortest stories, a handful at most)
  const handful = (step) => {
    let total = 0;
    return [...step.trials].sort((a, b) => a.read - b.read).filter((tr, q, l) => q < 6 && tr.read <= l[0].read + 1 && ((total += tr.read) <= LONG_READ || q === 0));
  };
  // worth: only a step that passes this test (given the squares it rules out, and its length).
  const shorterStep = (length, worth = null) => {
    if (length <= LONG_SQUARE) return null;
    const enough = Math.max(length * 0.6, length - 5);
    const first = (list, out, len) => (worth ? list.slice(0, 6).find((s) => worth(out(s), len(s))) : list[0]);
    const easy = (list) => first(list.filter((g) => g.score <= enough).sort((a, b) => a.score - b.score || b.count - a.count), (g) => g.out, (g) => g.score);
    const shortest = (list) => first(list.map((s) => ({ ...s, least: Math.min(...s.trials.map((tr) => (tr.read ??= readLength(tr)))) }))
      .filter((s) => s.least <= enough).sort((a, b) => a.least - b.least || b.trials.length - a.trials.length), (s) => handful(s).map((tr) => [s.i, ...tr.cell]), (s) => handful(s).reduce((n, tr) => n + tr.read, 0));
    const mine = easy(generals(false, true)) || shortest(sweptAll);
    if (mine || !strict || length <= LONG_SQUARE + 3) return mine || null;
    const note = worth ? null : noteFact() || noteFew();
    if (note) return note;
    const was = swept;
    strict = false;
    const fact = easy(generals(false, true));
    if (fact) return fact;
    swept = null;
    const from = sweptAll.length;
    sweep(Date.now() + BUDGET * 0.6, [0]);
    splitMax = 8;
    const short = shortest(sweptAll.slice(from)) || null;
    swept = was;
    if (short) return short;
    strict = true;
    return null;
  };
  // and when there is no such step without a split: one with a split ("look at Vester, on each of his squares it goes
  // wrong"), as long as that fits in one hint. Only instead of a story that doesn't.
  const deepStep = (length) => {
    if (length <= LONG_READ) return null;
    const was = [swept, strict];
    swept = null;
    strict = false;
    sweep(Date.now() + BUDGET, [1], 6);
    splitMax = 8;
    const found = swept;
    [swept, strict] = was;
    if (!found || Math.min(...found.trials.map((tr) => tr.read)) > Math.min(Math.max(LONG_READ, length / 2), length - 3)) return null;
    strict = false;
    return found;
  };
  // the squares a hint shows as still possible: what the reasoning has left AND the player has not ruled out yet
  // (crossed, or left out of the notes); the player's own marks are never wrong here, mistakes are pointed out first
  const shown = (i) => {
    const left = [...cand[i]].filter((x) => isOpen(i, x));
    return (left.length ? left : [...cand[i]]).map(rc);
  };
  // such a step as a hint of its own: the squares with the shortest stories, a handful at most
  const stepHint = (step) => {
    if (step.kind) return step;
    const trials = handful(step).map(withPre);
    const out = trials.map((tr) => tr.cell);
    return { kind: 'exclude', i: step.i, options: shown(step.i), out, drop: out.filter(([r, c]) => noted1(step.i, r * C + c)), trials, score: step.score };
  };
  const noteHints = [];
  // (a rule check is quick, but with a hundred notes on the board they add up: bounded together)
  const glanceUntil = Date.now() + BUDGET * 0.3;
  for (const i of todo) {
    const own = [...(notes[i] || [])];
    if (own.length < 2 || !own.includes(solIdx(i))) continue;
    const wrong = own.filter((x) => x !== solIdx(i));
    let stuck = false; // (one note without a story: then this hint is off, and the others need none either)
    const why1 = wrong.map((x) => {
      const rule = Date.now() < glanceUntil ? ruleClash(p, placed, i, x) : null;
      if (rule) return { cell: rc(x), rule: ruleRef(rule), cost: 0 };
      const steps = why[i].filter((w) => w.cell === x);
      if (direct(steps)) return { cell: rc(x), steps: stepsFor(i, x, steps), cost: steps[0].round };
      const via = viaOthers(i, x);
      if (via) return { cell: rc(x), ...via, cost: 2 };
      if (!cellAt(p, ...rc(x)).occ) return { cell: rc(x), own: 'occ', cost: 0 };
      if (!unaryCells(p, i, M).some(([r, c]) => r * C + c === x)) return { cell: rc(x), ...ownClash(p, i, x, M), cost: 0 };
      if (someoneReady || stuck || over(0.5)) return { cell: rc(x), trial: null, cost: 1000 };
      const tr = tryCase(p, placed, known, M, { i, x }, 1, live);
      stuck = !(tr.dead || tr.branch);
      return { cell: rc(x), trial: withPre(tr), cost: tr.dead || tr.branch ? 2 + tr.cost : 1000 };
    });
    const cost = why1.reduce((a, w) => a + w.cost, 0);
    if (cost < 1000) noteHints.push({ kind: 'notes', i, cell: sol[i], wrong: why1, score: cost });
    // the notes that are wrong for a plain reason go first, also when others of them need a story (those come later)
    const plainWrong = why1.filter((w) => w.trial === undefined);
    if (plainWrong.length && plainWrong.length < why1.length) {
      noteHints.push({ kind: 'notes', i, cell: sol[i], wrong: plainWrong, score: plainWrong.reduce((a, w) => a + w.cost, 0) });
    }
  }
  // (nothing simple found: then the deeper searches below get a fair share of the time, whatever was used so far)
  if (!someoneReady && !swept) { T0 = Math.max(T0, Date.now() - BUDGET * 0.4); stopAt = T0 + BUDGET * 1.6; }
  // (a list of notes with a long story each: only the shortest of them now, the others in a next hint)
  for (const h of noteHints) {
    // (plain reasons: a reason counts once, however many notes it clears; those that clear most first)
    if (h.wrong.every((w) => !w.trial)) {
      const by = new Map();
      for (const w of h.wrong) { const key = plainReason(w); by.set(key, [...(by.get(key) || []), w]); }
      if (by.size > 6) {
        h.wrong = [...by.values()].sort((x, y) => y.length - x.length).slice(0, 6).flat();
        h.score = h.wrong.reduce((q, w) => q + w.cost, 0);
      }
      continue;
    }
    const len = (w) => (w.trial ? (w.trial.read ??= readLength(w.trial)) : 1);
    if (h.wrong.reduce((s, w) => s + len(w), 0) <= LONG_READ) continue;
    let total = 0;
    h.wrong = [...h.wrong].sort((a, b) => len(a) - len(b)).filter((w, q) => (total += len(w)) <= LONG_READ || q === 0);
    h.score = h.wrong.reduce((s, w) => s + w.cost, 0);
  }
  // Notes that are each wrong for a plain reason: say so first. Notes that need a "suppose" story each only win when
  // nothing simpler is found (one person with two squares is easier than refuting seven notes one by one).
  // (among the plain ones: those that clear most for the number of different reasons to read, not a single note first)
  const perNote = (h) => (h.wrong.some((w) => w.trial) ? Infinity
    : (2 + plainReasons(h)) / h.wrong.length);
  const worthOf = new Map(noteHints.map((h) => [h, perNote(h)]));
  const bestNote = noteHints.sort((a, b) => (worthOf.get(a) === worthOf.get(b) ? a.score - b.score : worthOf.get(a) - worthOf.get(b)))[0] || null;
  hintBase.generals = () => generals(false, true);
  hintBase.plain = noteHints.filter((h) => h.wrong.every((w) => !w.trial));
  // (several notes that all fall to one demand of the page: "only Alden can still do it" is told once, as a step)
  const oneDemand = bestNote && bestNote.wrong.length > 1 && cand[bestNote.i].size === 1
    && bestNote.wrong.every((w) => w.steps?.length === 1 && w.steps[0].tech === 'demand' && w.steps[0].must && w.steps[0].d === bestNote.wrong[0].steps[0].d);
  if (bestNote && !oneDemand && bestNote.wrong.every((w) => !w.trial)) {
    // (a general rule goes first when it clears more notes for the reading it takes: eight at once are worth more than a
    // short word about two)
    const value = (g) => g.drop.length / (2 + g.score);
    const [rule] = generals().filter((g) => g.drop.length >= bestNote.wrong.length + 2).sort((x, y) => value(y) - value(x));
    return rule && value(rule) >= 1 / worthOf.get(bestNote) ? rule : bestNote;
  }

  // "Someone has to stand beside a pot, and only Alden still can" says all about the squares that are not beside a
  // pot: whatever else rules those out is left out of the story.
  const needed = (i) => {
    const w = why[i].find((q) => q.tech === 'demand' && q.must);
    return w ? why[i].filter((q) => q === w || (q.tech === 'demand' && q.d === w.d) || evalSelf(p, w.test, i, q.cell, M, p.suspects.length)) : why[i];
  };
  // "Dick, Eva and Hans need rows 1, 2 and 3" says nothing to a player who still has Eva noted in row 7 as well: what a
  // reason silently rests on is told before it (why Eva can't be there), but only as far as the player can't see it.
  const backing = (i) => {
    const mine = needed(i);
    const t = { ...res, why: why.map((l, j) => (j === i ? mine : l)), seen: noNote };
    const start = p.suspects.map((s, j) => (placed[j] ? new Set([solIdx(j)]) : new Set((notes[j]?.has(solIdx(j)) ? [...notes[j]] : own0(j)).filter((x) => !blockedByPlaced(x)))));
    return backingOf(placed, t, i, start, rc);
  };
  // 1. the easiest suspect that has become certain (and agrees with the solution, as a safety net)
  const ready = todo.filter((i) => cand[i].size === 1 && [...cand[i]][0] === solIdx(i) && singleRound[i] < Infinity);
  if (ready.length) {
    // where the player is already busy (several squares noted) comes first, unless it is clearly harder
    const score = (i) => singleRound[i] * 100 + new Set(needed(i).map((w) => w.tech)).size * 10 + why[i].length / 100 - ((noted[i] || 0) > 1 ? 150 : 0);
    // (and what has to be told before it counts too: somebody whose story stands on its own is easier to follow)
    const told = new Map(ready.sort((a, b) => score(a) - score(b)).slice(0, 5).map((j) => [j, backing(j)]));
    const [i] = [...told.keys()].sort((a, b) => score(a) + 40 * told.get(a).length - score(b) - 40 * told.get(b).length);
    // (a whole list to tell first is no hint: then rather a step on the way there, if there is a short one)
    if (told.get(i).length > BEFORE_MOST) {
      const [rule] = generals(false, true).sort((x, y) => y.drop.length / (2 + y.score) - x.drop.length / (2 + x.score));
      if (rule) return rule;
      sweep(Date.now() + BUDGET * 0.3, [0]);
      if (swept && swept.rank <= LONG_SQUARE) return stepHint(swept);
    }
    return { kind: 'deduce', i, cell: sol[i], unary: unary[i], unaryCells: unaryCells(p, i, M), steps: summarize(needed(i), rc, why), before: told.get(i), all: p.rows * C };
  }

  // No straightforward step: try wrong values of hidden facts and wrong squares of suspects, and tell the story of
  // why each one goes wrong. Cheap tries first; deeper ones only when those explain nothing.
  const options = [];
  // (a fact with very many possibilities, like "which 3 of the 9 are the bandits", is never settled by trying them
  // one by one: that time goes to the people instead)
  const facts = openFacts(p, M, K).filter((f) => truth[f.key] !== undefined && f.values.length > 1 && f.values.length <= 20);
  const factTries = facts.map((f) => ({
    f,
    trials: f.values.filter((val) => !sameValue(val, truth[f.key])).flatMap((val) => (over(0.6) ? [] : [tryCase(p, placed, known, { ...M, [f.key]: val }, { key: f.key, value: val }, 1)])),
  }));
  // a fact whose wrong values were not all tried can only be narrowed, never settled
  for (const ft of factTries) ft.complete = ft.trials.length === ft.f.values.length - 1;
  const narrowed = (f, refuted, cost) => {
    const left = f.values.filter((val) => !refuted.some((tr) => sameValue(tr.hyp.value, val)));
    const o = { kind: 'narrow', fact: f, left, trials: refuted, score: 200 + cost + left.length * 10 };
    if (Array.isArray(left[0])) {
      o.pool = [...new Set(left.flat())].sort((a, b) => a - b);
      o.sure = o.pool.filter((x) => left.every((v) => v.includes(x)));
    }
    return o;
  };
  const addFact = (ft) => {
    const { f, trials } = ft;
    const refuted = trials.filter((tr) => tr.cost < 1000);
    const cost = refuted.reduce((s, tr) => s + tr.cost, 0);
    if (refuted.length === trials.length && ft.complete) options.push({ kind: 'fact', fact: f, value: truth[f.key], trials, score: cost - 1 });
    else if (refuted.length && trials.length - refuted.length < 6) options.push(narrowed(f, refuted, cost));
  };
  factTries.forEach(addFact);

  // whatever the hidden fact is, someone always ends up on the same square
  for (const { f, trials } of factTries) {
    const live = f.values.filter((val) => !trials.some((tr) => tr.cost < 1000 && sameValue(tr.hyp.value, val)));
    if (live.length < 2 || live.length > 6) continue;
    const runs = live.map((val) => ({ value: val, t: propagate(p, placed, cand, { ...M, [f.key]: val }) }));
    if (runs.some((r) => r.t.dead >= 0)) continue;
    const i = todo.find((j) => runs.every((r) => r.t.cand[j].size === 1 && [...r.t.cand[j]][0] === solIdx(j)));
    if (i === undefined) continue;
    options.push({
      kind: 'cases', fact: f, i, cell: sol[i], refuted: trials.filter((tr) => tr.cost < 1000),
      live: runs.map((r) => ({ value: r.value, steps: summarize(r.t.why[i], rc, r.t.why) })), score: 20 + live.length * 5,
    });
  }

  const open = todo.filter((i) => cand[i].size > 1).sort((a, b) => cand[a].size - cand[b].size);
  const cellTries = (depth, howMany = 4) => {
    // only people with few squares left: every wrong square gets its own story
    // people with the fewest squares first; every wrong square gets its own story, as long as time allows
    for (const i of open.slice(0, howMany)) {
      if (over(0.8) && options.length) break;
      const all = [...cand[i]].filter((x) => x !== solIdx(i));
      const mine = all.filter((x) => isOpen(i, x)); // (the squares the player still has open for them)
      const wrong = mine.length ? mine : all;
      const trials = [];
      for (const x of wrong) {
        if (over() && (options.length || trials.length)) break;
        trials.push(tryCase(p, placed, known, M, { i, x }, depth, live));
      }
      if (trials.length < wrong.length) { if (!trials.length) continue; trials.push({ cell: rc(wrong[trials.length]), chain: [], cost: 1000 }); }
      options.push({ kind: 'trial', i, cell: sol[i], options: shown(i), trials: trials.map(withPre), score: trials.reduce((s, tr) => s + tr.cost, 0) });
      if (trials.every((tr) => tr.cost < 6)) break;
    }
  };
  const good = () => options.some((o) => o.score < 1000 && o.kind !== 'narrow');
  cellTries(1);
  // nobody can be placed with an explanation of reasonable length: then the general rule that clears the most squares,
  // rather than a story about one square, or a long list of them
  // (somebody who can be placed with a longer explanation: then only a rule that really clears a lot goes first)
  const settles = Math.min(Infinity, ...options.filter((o) => o.kind !== 'narrow' && o.score < 1000)
    .map((o) => (o.trials || o.refuted || []).reduce((s, tr) => s + (tr.read ??= readLength(tr)), 0)));
  if (settles > 8) {
    const t = Date.now();
    const general = (!strict && noteFact()) || generals()[0];
    if (general && (settles > LONG_SETTLE || general.count >= 8 || general.note)) return general;
    // (what this search took is not taken from the ones below)
    T0 += Date.now() - t;
    stopAt += Date.now() - t;
  }
  // then the stories about who can still make a clue come true ("the bandit beside the piano can only be Albert or
  // Brianna, and both go wrong")
  // (also when the shortest story so far is a long one: the shorter of the two is told)
  if (!someoneReady && (!swept || swept.rank > 4)) {
    const first = swept;
    swept = null;
    helpOnly = true;
    sweep(Date.now() + BUDGET * 0.4, [1]);
    helpOnly = false;
    if (first && (!swept || first.rank <= swept.rank)) swept = first;
  }
  const quick = swept;
  if (!good()) { if (!quick) sweep(T0 + BUDGET * 1.2, [1]); splitMax = 8; }
  if (!good()) {
    // deeper: one more case split for the hidden facts, and (on small grids) for squares
    options.length = 0;
    // first one split deeper for the people with the fewest squares ("suppose E is there: then look at B, on each of
    // her squares it goes wrong"), then the hidden facts and everybody else
    cellTries(2, 2);
    if (!good()) {
      factTries.forEach((ft) => {
        ft.trials = ft.trials.map((tr) => (tr.cost < 1000 || over(0.7) ? tr : tryCase(p, placed, known, { ...M, [ft.f.key]: tr.hyp.value }, { key: ft.f.key, value: tr.hyp.value }, 2)));
        addFact(ft);
      });
      cellTries(1, open.length);
    }
  }
  options.sort((a, b) => a.score - b.score);
  if (bestNote && (!options.length || options[0].score >= 1000 || bestNote.score <= options[0].score)) {
    const step = bestNote.wrong.every((w) => w.trial) ? shorterStep(Math.min(...bestNote.wrong.map((w) => (w.trial.read ??= readLength(w.trial))))) : null;
    return step ? stepHint(step) : bestNote;
  }
  const size = (trials) => trials.reduce((s, tr) => s + (tr.read ??= readLength(tr)), 0);
  // the same for a hint that settles somebody or a hidden fact, but takes a whole page to do so
  {
    const told = options.length && options[0].score < 1000 ? (options[0].trials || options[0].refuted || []) : [];
    const reads = told.map((tr) => (tr.read ??= readLength(tr)));
    const total = reads.reduce((s, r) => s + r, 0);
    const longest = Math.max(0, ...reads);
    // (it does place somebody, which small steps don't: so only a step that makes this very story shorter goes first,
    // with no more to read in all, unless the story is endless)
    const length = Math.max(longest, total / 2);
    const until = Date.now() + BUDGET * 0.4;
    const saves = (most) => (out, len) => {
      if (Date.now() > until) return false;
      const less = known.map((set, j) => { const off = out.filter(([q]) => q === j).map(([, r, c]) => r * C + c); return off.length ? new Set([...set].filter((x) => !off.includes(x))) : set; });
      let left = 0;
      for (const tr of told) {
        const isFact = tr.hyp.key !== undefined;
        const again = tryCase(p, placed, less, isFact ? { ...M, [tr.hyp.key]: tr.hyp.value } : M, isFact ? tr.hyp : { i: tr.hyp.i, x: tr.hyp.cell[0] * C + tr.hyp.cell[1] }, tr.branch ? 2 : 1, isFact ? [] : live);
        left += again.cost < 1000 ? Math.min(tr.read, readLength(again)) : tr.read;
        if (left > most(len)) return false;
      }
      return true;
    };
    const step = longest > LONG_SQUARE + 3 || total > LONG_READ ? shorterStep(length, saves((len) => total + 2 - len))
      || (total > LONG_SETTLE ? shorterStep(length, saves((len) => total - len / 2)) : null) || (total > LONG_SETTLE * 2 ? shorterStep(length) : null) : null;
    if (step) return stepHint(step);
    // (several possibilities for a hidden fact: the shortest of them now, the others in the next hint)
    if (options.length && options[0].fact && told.length > 1 && total > LONG_SETTLE) {
      let sum = 0;
      const part = [...told].sort((a, b) => a.read - b.read).filter((tr, q) => (sum += tr.read) <= LONG_READ || q === 0);
      if (part.length < told.length) return narrowed(options[0].fact, part, size(part));
    }
    // (a story of two or three screens is shown in steps, see walk in game.js; this is for the endless ones)
    const deep = longest > LONG_SETTLE ? deepStep(longest) : null;
    if (deep) return stepHint(deep);
  }
  // the simplest story first: a hint shows one of them, not all
  // (squares the player still has open first: a story about a square they already crossed tells them nothing)
  const openFirst = (o, tr) => (o.i !== undefined && tr.cell && !isOpen(o.i, tr.cell[0] * C + tr.cell[1]) ? 1 : 0);
  for (const o of options) if (o.trials) o.trials.sort((a, b) => openFirst(o, a) - openFirst(o, b) || a.cost - b.cost);
  // Nobody can be settled in one go (every "try each square" leaves squares unexplained): then the hint is a
  // smaller step that does hold up: rule out the squares of one person that go wrong, each with its story. The
  // game remembers them (K['#out']), so the next hint builds on it, and a hard puzzle is solved in explained steps.
  // The same when settling somebody takes a whole page to read ("each of these 9 squares, each with its own cases")
  // while a small step would do: a few short hints are easier to follow than one endless one.
  const unsettled = !options.length || (options[0].kind === 'trial' && options[0].score >= 1000);
  const tooLong = !unsettled && !!options[0].trials && size(options[0].trials) > LONG_SETTLE;
  // (a hidden fact with a long list of possibilities that go wrong: the plainest of them now, the rest in a next hint)
  if (tooLong && options[0].fact) {
    let total = 0;
    const o = options[0];
    const some = [...o.trials].filter((tr) => tr.cost < 1000).sort((a, b) => a.read - b.read).filter((tr, q) => (total += tr.read) <= LONG_READ || q === 0);
    if (some.length && some[0].read <= LONG_SETTLE) return some.length === o.trials.length ? o : narrowed(o.fact, some, size(some));
  }
  if (unsettled || tooLong) {
    let pick = quick;
    // (a step towards settling that same person: the squares with the shortest stories first. So the small steps lead
    // somewhere, and after one or two of them the rest is short enough to settle them)
    let own = false;
    let toward = null; // (whom this small step helps to settle)
    if (tooLong && options[0].kind === 'trial') {
      const o = options[0];
      const got = o.trials.filter((tr) => tr.cost < 1000 && tr.cell && canDrop(o.i, tr.cell[0] * C + tr.cell[1]));
      const least = Math.min(...got.map((tr) => tr.read));
      if (got.length && (!quick || least <= Math.max(LONG_READ, quick.rank))) { pick = { i: o.i, trials: got, score: least }; own = true; }
    }
    // (one story that is long all by itself: first a square it leans on, "Vanessa can't be on row 2, column 6", with
    // its own short reason. Told and crossed off, that part drops out of the long story; any other square would not help)
    if (tooLong && !own) {
      const uses = storyUses(options[0].trials);
      let best = null;
      for (const { i, trials } of sweptAll) {
        const got = trials.filter((tr) => tr.read <= LONG_READ && uses.has(`${i}/${tr.cell}`));
        if (got.length && (!best || got.length > best.trials.length)) best = { i, trials: got, score: got[0].read };
      }
      if (best) { pick = best; own = true; toward = options[0].i ?? null; }
      else if (size(options[0].trials) <= LONG_SETTLE * 2) return options[0];
    }
    for (const o of pick ? [] : options) {
      if (o.kind !== 'trial') continue;
      // only squares the player still has open: ruling out what they already ruled out is no step
      const got = o.trials.filter((tr) => tr.cost < 1000 && tr.cell && canDrop(o.i, tr.cell[0] * C + tr.cell[1]));
      if (!got.length) continue;
      const score = Math.min(...got.map((tr) => tr.cost)) - got.length / 10;
      if (!pick || score < pick.score) pick = { i: o.i, trials: got, score };
    }
    if (!pick) pick = swept;
    // still nothing to explain: rather think a little longer than give a hint without a reason (rare: only when
    // the quick searches all came back empty; also before settling for a hint of a whole page)
    if (!pick) {
      const fact = strict && unsettled ? noteFact() || noteFew() : null;
      if (fact) return fact;
      stopAt = Date.now() + BUDGET * 2;
      // first the same kind of story one step longer ("... Brianna, and then she needs a bandit in row 7 as well")
      helpOnly = true;
      sweep(Date.now() + BUDGET, [2]);
      helpOnly = false;
      stopAt = Date.now() + BUDGET * 2;
      // then: whatever the hidden facts are, it goes wrong (each possibility checked directly), then deeper splits
      bigFacts = swept || tooLong ? [] : openFacts(p, M, K).filter((f) => f.values.length > 4 && f.values.length <= 120);
      if (bigFacts.length) sweep(stopAt, [1], 1);
      bigFacts = [];
      if (!swept) sweep(stopAt, [1], 8);
      splitMax = 8;
      pick = swept;
      // (nothing about the notes at all: then a step about someone without notes, rather than a hint without a reason)
      if (!pick && unsettled && strict) {
        strict = false;
        const [known1] = generals();
        if (known1) return known1;
        sweep(Date.now() + BUDGET, [0, 1]);
        splitMax = 8;
        pick = swept;
      }
    }
    // (a long story about one of the few notes there are, while there is an easy rule about someone not noted yet)
    if (strict && pick && Math.min(...pick.trials.map((tr) => (tr.read ??= readLength(tr)))) > 3) {
      const fact = noteFact() || (Math.min(...pick.trials.map((tr) => tr.read)) > 8 ? noteFew() : null);
      if (fact) return fact;
    }
    const least0 = pick ? Math.min(...pick.trials.map((tr) => (tr.read ??= readLength(tr)))) : 0;
    const step = shorterStep(least0);
    if (step?.kind) return step;
    const deep = step ? null : deepStep(least0);
    if (step || deep) { pick = step || deep; own = false; toward = null; }
    if (pick) {
      // (a square a rule of the puzzle already rules out at a glance gets that rule as its reason, not the story)
      // (only the plain ones: a long story next to a short one makes the whole hint long; it comes later, if still needed)
      for (const tr of pick.trials) tr.read ??= readLength(tr);
      const least = Math.min(...pick.trials.map((tr) => tr.read));
      // (and a handful at most: a list of thirty squares is no hint; the rest comes in the next one)
      const near = pick.trials.filter((tr) => own || tr.read <= least + 1.5).sort((a, b) => a.read - b.read);
      const short = near.filter((tr) => !tr.branch && (tr.dead?.steps?.length || 0) <= 4); // (no long list of reasons)
      const plain = (short.length && !own ? short : near).slice(0, near.some((tr) => tr.branch) && !own ? 3 : 6);
      // (together no longer than a hint can be: the rest comes in the next one)
      let total = 0;
      const fit = plain.filter((tr, q) => (total += tr.read) <= LONG_READ || q === 0);
      if (tooLong && size(fit) >= size(options[0].trials)) return options[0];
      const trials = fit.map((tr) => {
        const rule = ruleClash(p, placed, pick.i, tr.cell[0] * C + tr.cell[1]);
        return rule ? { ...tr, rule: ruleRef(rule) } : withPre(tr);
      });
      // (one or two squares: then a small general rule that clears more, for hardly more reading, goes first)
      const n = trials.length;
      const wide = generals(false, true).find((g) => g.count >= n + 2 && g.score - size(trials) <= (g.count - n) / 2);
      if (wide) return wide;
      return { kind: 'exclude', i: pick.i, options: shown(pick.i), out: trials.map((tr) => tr.cell), drop: trials.map((tr) => tr.cell).filter(([r, c]) => noted1(pick.i, r * C + c)), trials, score: pick.score, ...(toward !== null && toward !== pick.i ? { toward } : {}) };
    }
  }
  if (options.length) return options[0];
  if (!todo.length) return null;
  return { kind: 'trial', i: todo[0], cell: sol[todo[0]], options: shown(todo[0]), trials: [] };
}

// "Jacob has nowhere left: by his clue about Damien he could only be on column 3 or 4, and those are Damien's and
// Irene's": when a dead end is one clue about one other person plus rows and columns that are taken, name the squares
// that clue still allows and who takes each of them. (Plainer than "the row or column of Damien and Irene is taken;
// that doesn't fit Jacob's clue about Damien", which leaves the player to find out how the two fit together.)
function fitBlocked(p, M, dead, fixedPlaced, t, rc) {
  const steps = dead.steps || [];
  if (steps.length !== 2) return null;
  const block = steps.find((st) => st.tech === 'block');
  const pair = steps.find((st) => st.tech === 'pair');
  if (!block || !pair) return null;
  const j = dead.j;
  const o = pair.owner === j ? pair.other : pair.owner;
  if (o === j || o === undefined) return null;
  const at = (q) => fixedPlaced[q] || (t.singleCell[q] != null ? rc(t.singleCell[q]) : null);
  const oCell = at(o);
  if (!oCell) return null;
  const ks = rulesFor(p, M)[pair.owner].flatMap(pairParts).filter((k) => refsOf(p, k, M).includes(pair.owner === j ? o : j));
  if (!ks.length) return null;
  const n = p.suspects.length;
  // the squares the clue itself allows (row and column rules aside), and the line of someone placed that takes each
  const lines = [];
  for (const cell of dead.had) {
    const pos = Array(n).fill(null);
    pos[j] = cell;
    pos[o] = oCell;
    if (!ks.every((k) => evalConstraint(p, k, pair.owner, pos, M))) continue;
    const by = block.js.map((q) => [q, at(q)]).find(([, c]) => c && (c[0] === cell[0] || c[1] === cell[1]));
    if (!by) return null;
    const axis = by[1][1] === cell[1] ? 1 : 0; // (a column first: "column 3" over "row 8" when both)
    const line = by[1][axis];
    if (!lines.some((l) => l.axis === axis && l.line === line)) lines.push({ axis, line, by: by[0] });
  }
  if (!lines.length || lines.length > 4) return null;
  return { owner: pair.owner, about: pair.owner === j ? o : j, lines };
}

// A clue that needs someone else ("with a bandit who is beside the piano") while only a few people, each on a few
// squares, can still be that someone: [{ i, k, ci, by: [[person, square], ...] }], the fewest ways first. One of them
// has to be true, so a story can go through them ("only Albert or Brianna can still be that, on row 8, column 1").
const HELP_MAX = 8;
function helperSplits(p, now, M) {
  const C = p.cols;
  const n = p.suspects.length;
  const rc = (v) => [Math.floor(v / C), v % C];
  const out = [];
  needsOf(p, M, p.suspects.map((s, i) => rulesFor(p, M)[i])).forEach((list, i) => {
    const sub = { ...M, '@self': i };
    for (const { k, ci } of list) {
      const role = k.role ? (p.roles || []).find((r) => norm(r.id) === norm(k.role)) : null;
      const key = role && isHiddenRole(role) ? '@' + norm(role.id) : null;
      const by = [];
      let met = false;
      for (let j = 0; j < n && !met && by.length <= HELP_MAX; j++) {
        if (j === i) continue;
        const pos = Array(n).fill(null);
        const can = !role || (key && M[key] === undefined ? !roleSure[key]?.no.has(j) : null);
        const helps = (x, y) => {
          const a = rc(x), b = rc(y);
          if (a[0] === b[0] || a[1] === b[1]) return false;
          pos[i] = a;
          pos[j] = b;
          return (can ?? evalConstraint(p, { type: 'isRole', role: role.id }, j, pos, M)) && (!k.test || evalConstraint(p, k.test, j, pos, sub));
        };
        if (can === false) continue;
        for (const y of now[j]) {
          if (![...now[i]].some((x) => helps(x, y))) continue;
          if (now[j].size === 1) { met = true; break; } // (someone certain may be the one already: nothing to split)
          by.push([j, y]);
          if (by.length > HELP_MAX) break;
        }
      }
      if (!met && by.length && by.length <= HELP_MAX) out.push({ i, k, ci: ci ?? null, by });
    }
  });
  return out.sort((a, b) => a.by.length - b.by.length);
}

// Somebody with nowhere left who HAD to be somewhere ("someone must be in the freezer aisle, and only Val still can"):
// then only the squares there matter, and why those are out as well. What rules out the others is left out of the story.
// { heads: the eliminations that say where they must be, rest: those of the squares there }, or null.
function mustPath(p, M, list, j, rc) {
  const keyOf = (w) => (w.tech === 'demand' && w.must ? `d${w.d}` : w.tech === 'rowNeed' || w.tech === 'colNeed' ? w.tech + w.line : w.tech === 'murderer' ? 'm' : null);
  const inside = (w, x) => (w.tech === 'demand' ? evalSelf(p, w.test, j, x, M, p.suspects.length)
    : w.tech === 'murderer' ? cellAt(p, ...rc(x)).r === w.reg : rc(x)[w.tech === 'rowNeed' ? 0 : 1] === w.line);
  let best = null;
  for (const first of new Map(list.filter(keyOf).map((w) => [keyOf(w), w])).values()) {
    const heads = [first];
    let rest;
    for (;;) {
      rest = list.filter((w) => heads.every((h) => inside(h, w.cell)));
      const next = rest.find((w) => keyOf(w) && !heads.some((h) => keyOf(h) === keyOf(w)));
      if (!next) break;
      heads.push(next);
    }
    const size = 2 * heads.length + new Set(rest.map((w) => `${w.tech}/${w.owner ?? ''}/${w.other ?? ''}/${w.j ?? ''}`)).size;
    if (!best || size < best.size) best = { size, heads, rest };
  }
  return best;
}

// Every square a story says someone can't be on ("person/r,c"), at whatever depth.
function storyUses(trials) {
  const out = new Set();
  const steps = (j, list) => {
    for (const st of list || []) {
      for (const c of st.cells || []) out.add(`${j}/${c}`);
      for (const a of st.asides || []) { out.add(`${a.j}/${a.cell}`); steps(a.j, a.steps); }
    }
  };
  const walk = (tr) => {
    for (const c of tr.chain || []) { steps(c.j, c.steps); for (const x of c.out || []) out.add(`${c.j}/${x}`); }
    if (tr.dead) { if (tr.dead.j != null) steps(tr.dead.j, tr.dead.steps); for (const q of tr.dead.per || []) steps(q.j, q.steps); }
    for (const c of tr.branch?.cases || []) walk(c);
  };
  trials.forEach(walk);
  return out;
}

// How long a story is to read: its lines, plus every further reason, and every reason why a helper can't be there
// ("Brianna can't be on ... any more: ..."), in the steps of each line.
export function readLength(tr) {
  const steps = (list) => (list || []).reduce((s, st) => s + 0.5 + 0.5 * new Set((st.asides || []).map((a) => a.j + sameReason(a.steps))).size, -0.5);
  const own = (tr.chain || []).reduce((s, c) => s + Math.max(0, steps(c.steps)), 0) + Math.max(0, steps(tr.dead?.steps));
  return (tr.branch ? (tr.chain?.length || 0) + 2 + tr.branch.cases.reduce((s, c) => s + readLength(c), 0) : tr.cost) + own;
}
// "Suppose suspect i stands on square x" (or "suppose the hidden fact is ..."): follow what that forces until
// someone has nowhere left to go. When that needs one more case split, `branch` holds the cases.
// cost: how long the story is (1000 = no dead end found).
// (several people who lose the same squares for the same reason are told in one line: they count as one)
const sameReason = (steps) => JSON.stringify(steps.map((st) => [st.tech, st.d, st.own, st.taken, st.lines, st.owner, st.cells]));
const storyLines = (chain) => chain.filter((c) => !c.narrow).length + new Set(chain.filter((c) => c.narrow).map((c) => c.r + sameReason(c.steps))).size;
// (tell: only to tell the story again, see retell: { seen: squares told or plain to see already, split: whose squares the
// next step goes through })
function tryCase(p, placed, cand, M, hyp, depth, live = [], tell = null) {
  const C = p.cols;
  const rc = (v) => [Math.floor(v / C), v % C];
  const isArea = !!hyp.xs; // ("suppose Albert is somewhere in the saloon": several squares at once)
  const isCell = hyp.i !== undefined && !isArea;
  const fixedPlaced = isCell ? placed.map((q, j) => (j === hyp.i ? rc(hyp.x) : q)) : placed;
  const start = isCell ? cand.map((s, j) => (j === hyp.i ? new Set([hyp.x]) : new Set(s))) : cand.map((s, j) => new Set(isArea && j === hyp.i ? hyp.xs : s));
  const t = propagate(p, fixedPlaced, start, M);
  if (tell) {
    t.seen = tell.seen;
    // ("Gannon was alone there" says it for the whole area: no separate word about his row and column inside it)
    t.why = t.why.map((list) => {
      const alone = list.filter((w) => w.tech === 'alone' && w.sure);
      return !alone.length ? list : list.map((w) => {
        const a = w.tech === 'block' && alone.find((q) => q.owner === w.j && q.reg === cellAt(p, ...rc(w.cell)).r);
        return a ? { ...a, cell: w.cell, round: w.round } : w;
      });
    });
  }
  const coll = t.collide >= 0;
  const chain = t.singleRound
    .map((r, j) => ({ j, r }))
    .filter((o) => o.r > 0 && (o.r < t.deadRound || (coll && o.r === t.deadRound && (o.j === t.dead || o.j === t.collide))) && !fixedPlaced[o.j])
    .sort((a, b) => a.r - b.r)
    .map((o) => ({ j: o.j, r: o.r, cell: rc(t.singleCell[o.j]), steps: summarize(t.why[o.j].filter((w) => w.round <= o.r), rc, t.why) }));
  const fullChain = chain;
  const out = { hyp: isCell ? { i: hyp.i, cell: rc(hyp.x) } : isArea ? { i: hyp.i, area: hyp.area, outside: !!hyp.outside, cells: hyp.xs.map(rc) } : { key: hyp.key, value: hyp.value }, chain };
  // a hidden fact that contradicts someone's own clues outright: no board needed
  const fc = !isCell && !isArea && factClash(p, M);
  if (fc) {
    out.chain = [];
    out.dead = { j: fc.i, selfClash: true, role: fc.role, steps: [] };
    out.cost = 1;
    return out;
  }
  if (isCell) out.cell = rc(hyp.x);
  // (hyp.part: not the dead end is told but what is left for this person, as long as something is)
  const part = isArea && hyp.part && t.cand[hyp.i].size > 0;
  if ((t.emptyLine || t.demandDead) && !part) {
    // why nobody can use that row any more (or meet that demand of the page): the squares for it that fell away on
    // the way, per reason
    const { axis, line } = t.emptyLine || {};
    const dd = t.demandDead;
    const lost = [];
    for (let j = 0; j < t.why.length; j++) for (const w of t.why[j]) if (dd ? evalSelf(p, dd.test, j, w.cell, M, p.suspects.length) : rc(w.cell)[axis] === line) lost.push({ ...w, lostBy: j });
    const byWho = new Map();
    for (const w of lost) byWho.set(w.lostBy, [...(byWho.get(w.lostBy) || []), w]);
    const per = [...byWho].map(([j, ws]) => ({ j, cells: ws.map((w) => rc(w.cell)), steps: summarize(ws, rc, t.why) }));
    out.dead = { ...(dd ? { demand: { rule: ruleRef(dd.k), role: dd.k._role || null, test: dd.test, min: dd.min, ...(dd.left ? { left: dd.left } : {}) } } : { line: { axis, line } }), per, steps: per.flatMap((x) => x.steps) };
    const need = new Set([...per.map((x) => x.j), ...mentions(out.dead.steps)]);
    for (let k = chain.length - 1; k >= 0; k--) if (need.has(chain[k].j)) mentions(chain[k].steps).forEach((j) => need.add(j));
    out.chain = chain.filter((c) => need.has(c.j));
    addNarrows(out, t, fixedPlaced, start, fullChain, [...per.map((x) => [x.j, t.deadRound])], rc);
    out.cost = storyLines(out.chain) + 1 + Math.max(0, new Set(per.map((x) => sameReason(x.steps))).size - 2);
    return out;
  }
  if (t.dead >= 0 && !part) {
    const areas = !coll && takenAreas(p, M, t, fixedPlaced, start, rc);
    if (areas) t.why[t.dead] = areas;
    out.dead = coll
      ? { j: t.dead, other: t.collide, cell: rc(t.singleCell[t.dead]), otherCell: rc(t.singleCell[t.collide]), steps: [] }
      : { j: t.dead, had: [...start[t.dead]].map(rc), steps: summarize(t.why[t.dead], rc, t.why) };
    // (two rows that both need this person: that is the whole reason, whatever else rules out the squares there)
    for (const tech of ['rowNeed', 'colNeed']) {
      const both = out.dead.steps.filter((s) => s.tech === tech);
      if (new Set(both.map((s) => s.line)).size > 1) { out.dead.steps = both; break; }
    }
    if (!coll) out.dead.fit = fitBlocked(p, M, out.dead, fixedPlaced, t, rc);
    const must = !coll && !out.dead.fit && mustPath(p, M, t.why[t.dead], t.dead, rc);
    if (must) out.dead.steps = [...summarize(must.heads, rc, t.why).map((s) => ({ ...s, head: true })), ...summarize(must.rest, rc, t.why)];
    // only tell the part of the chain that leads to the dead end
    const need = new Set(coll ? [t.dead, t.collide] : mentions(out.dead.steps));
    for (let k = chain.length - 1; k >= 0; k--) if (need.has(chain[k].j)) mentions(chain[k].steps).forEach((j) => need.add(j));
    out.chain = chain.filter((c) => need.has(c.j));
    if (!coll) addNarrows(out, t, fixedPlaced, start, fullChain, [[t.dead, t.deadRound, must && [...must.heads, ...must.rest]]], rc);
    else addNarrows(out, t, fixedPlaced, start, fullChain, [], rc);
    out.cost = storyLines(out.chain) + 1;
    return out;
  }
  if (isArea) {
    // no dead end, but fewer squares there than it seemed: which ones are left, and why
    const left = [...t.cand[hyp.i]];
    if (left.length === hyp.xs.length) { out.cost = 1000; return out; }
    out.chain = [];
    addNarrows(out, t, fixedPlaced, start, fullChain, [[hyp.i, 99]], rc);
    out.chain = out.chain.filter((c) => c.j !== hyp.i);
    out.left = left.map(rc);
    out.steps = summarize(t.why[hyp.i], rc, t.why);
    out.cost = storyLines(out.chain) + 1;
    return out;
  }
  // everybody is forced onto one square, yet that board breaks a clue that only shows once all stand
  // (a rule for a hidden role nobody can meet, a count over everyone): that is the dead end
  const bc = boardClash(p, fixedPlaced, t.cand, M, rc);
  if (bc) {
    out.dead = bc;
    out.cost = chain.length + 2;
    return out;
  }
  if (depth > 0) {
    // one more split: a person with only a few squares left, each of which goes wrong
    const now = t.cand.map((s) => new Set(s));
    const fixedNow = fixedPlaced.map((q, j) => q || (now[j].size === 1 ? rc([...now[j]][0]) : null));
    // (people with up to 8 squares: "look at Betty: on each of her 7 squares it goes wrong" is still a story a
    // player can follow, and often the only one there is)
    const choices = now.map((s, j) => j).filter((j) => !fixedNow[j] && now[j].size >= 2 && now[j].size <= splitMax).sort((a, b) => now[a].size - now[b].size);
    const rest = live.filter((f) => M[f.key] === undefined);
    for (const { i, ci, k, by } of helperSplits(p, now, M)) {
      if (Date.now() > stopAt) break;
      const cases = [];
      for (const [j, y] of by) {
        const c = tryCase(p, fixedNow, now, M, { i: j, x: y }, depth - 1, rest);
        cases.push(c);
        if (!c.dead && !c.branch) break;
      }
      if (cases.length < by.length || !cases.every((c) => c.dead || c.branch)) continue;
      addNarrows(out, t, fixedPlaced, start, fullChain, fixedPlaced[i] ? [] : [[i, t.why[i].length ? 99 : 0]], rc);
      out.branch = { j: i, help: { ci, role: k.role || null, company: !!k._company }, cases };
      storyFrom.set(out.branch, { p, placed, cand, M });
      out.cost = chain.length + 2 + cases.reduce((s, c) => s + c.cost, 0);
      return out;
    }
    if (helpOnly) { out.cost = 1000; return out; }
    for (const z of choices) {
      if (Date.now() > stopAt) break;
      const cases = [];
      for (const y of now[z]) {
        const c = tryCase(p, fixedNow, now, M, { i: z, x: y }, depth - 1, rest);
        cases.push(c);
        if (!c.dead && !c.branch) break; // one square that holds up: this person doesn't settle it
      }
      if (cases.length === now[z].size && cases.every((c) => c.dead || c.branch)) {
        addNarrows(out, t, fixedPlaced, start, fullChain, [], rc);
        out.branch = { j: z, cases };
        storyFrom.set(out.branch, { p, placed, cand, M });
        out.cost = chain.length + 2 + cases.reduce((s, c) => s + c.cost, 0);
        return out;
      }
    }
    // or a split over a hidden fact that is down to a few possibilities ("whoever of them is the bandit ...")
    for (const f of rest) {
      const cases = f.values.map((val) => tryCase(p, fixedNow, now, { ...M, [f.key]: val }, { key: f.key, value: val }, depth - 1, rest.filter((g) => g !== f)));
      if (cases.every((c) => c.dead)) {
        addNarrows(out, t, fixedPlaced, start, fullChain, [], rc);
        out.branch = { key: f.key, cases };
        storyFrom.set(out.branch, { p, placed, cand, M });
        out.cost = chain.length + 2 + cases.reduce((s, c) => s + c.cost, 0);
        return out;
      }
    }
    for (const f of bigFacts) {
      if (M[f.key] !== undefined || rest.includes(f)) continue;
      const cases = [];
      for (const val of f.values) {
        if (Date.now() > stopAt) break;
        const c = tryCase(p, fixedNow, now, { ...M, [f.key]: val }, { key: f.key, value: val }, 0);
        cases.push(c);
        if (!c.dead) break; // one possibility that holds up: no story here
      }
      if (cases.length === f.values.length && cases.every((c) => c.dead)) {
        addNarrows(out, t, fixedPlaced, start, fullChain, [], rc);
        out.branch = { key: f.key, cases };
        storyFrom.set(out.branch, { p, placed, cand, M });
        out.cost = chain.length + 2 + cases.length;
        return out;
      }
    }
  }
  if (tell) out.left = t.cand;
  if (tell) addNarrows(out, t, fixedPlaced, start, fullChain, tell.split !== undefined ? [[tell.split, 99, null, true]] : [], rc);
  out.cost = 1000;
  return out;
}

// "Barnabas was alone": when in every area he could be in there is somebody in any case, that is the whole reason why he
// has nowhere to go, clearer than a row here and a column there. The reasons per square then, or null.
function takenAreas(p, M, t, placed, start, rc) {
  const i = t.dead;
  if (!rulesFor(p, M)[i].some((k) => k.type === 'alone' || (k.type === 'company' && k.n === 0))) return null;
  const areaOf = (x) => cellAt(p, ...rc(x)).r;
  const regs = new Set([...start[i]].map(areaOf));
  if (regs.size < 2) return null;
  // (everybody's squares just before it goes wrong)
  const last = start.map((s, j) => {
    if (placed[j]) return [placed[j][0] * p.cols + placed[j][1]];
    const gone = new Set(t.why[j].filter((w) => w.round < t.deadRound).map((w) => w.cell));
    return [...s].filter((x) => !gone.has(x));
  });
  const by = new Map();
  for (const reg of regs) {
    const there = last.map((l, j) => j).filter((j) => j !== i && last[j].length && last[j].every((x) => areaOf(x) === reg));
    if (!there.length) return null;
    by.set(reg, there.sort((a, b) => !!placed[b] - !!placed[a] || last[a].length - last[b].length)[0]);
  }
  return [...start[i]].map((x) => ({ tech: 'taken', owner: i, other: by.get(areaOf(x)), reg: areaOf(x), sure: last[by.get(areaOf(x))].length === 1, cell: x, round: t.deadRound }));
}

// A story that splits ("Don can only be here or there") reasons on, in every possibility, from all that followed before
// the split and from squares that fell away at once, also from what it never said. So the story a player gets to read is
// told again from the squares that are open on the board, so that each step says all it rests on. Only when it
// goes wrong there just as well, and does not get much longer; otherwise it stays as it was found.
const storyFrom = new WeakMap(); // (a split -> where its story started)
const TELL_MORE = 4; // (lines the new story may be longer per possibility, see readLength)
function retell(tr) {
  const from = tr?.branch && storyFrom.get(tr.branch);
  if (!from || tr.hyp.xs || tr.hyp.area !== undefined) return tr;
  const { p, placed, cand, M } = from;
  const { open, known } = hintBase || {};
  // (what the steps before this one in the same hint ruled out is told already)
  const wide = open && cand.map((s, j) => (placed[j] ? s : new Set([...s, ...[...open[j]].filter((x) => !known[j].has(x))])));
  const was = readLength(tr);
  for (const start of wide ? [wide, cand] : [cand]) {
    const res = retellCase(p, placed, start, M, tr, () => false);
    if (res && readLength(res) <= was + TELL_MORE * tr.branch.cases.length) return res;
  }
  return tr;
}
// null: from these squares it does not go wrong
function retellCase(p, placed, cand, M, tr, seen) {
  const C = p.cols;
  const hyp = tr.hyp.key ? { key: tr.hyp.key, value: tr.hyp.value } : { i: tr.hyp.i, x: tr.hyp.cell[0] * C + tr.hyp.cell[1] };
  if (tr.dead?.selfClash) return tr;
  const now = hyp.key ? { ...M, [hyp.key]: hyp.value } : M;
  const split = tr.branch && !tr.branch.key ? tr.branch.j : undefined;
  const again = tryCase(p, placed, cand, now, hyp, 0, [], { seen, split });
  if (again.dead) return { ...tr, branch: undefined, chain: again.chain, dead: again.dead };
  if (!tr.branch) return null;
  const next = placed.map((q, j) => q || (j === hyp.i ? tr.hyp.cell : again.chain.find((c) => !c.narrow && c.j === j)?.cell || null));
  const left = cand.map((s, j) => (next[j] ? new Set([next[j][0] * C + next[j][1]]) : s));
  // (the squares the split goes through have to be all there are)
  if (split !== undefined && !tr.branch.help) {
    const cells = new Set(tr.branch.cases.map((c) => c.hyp.cell[0] * C + c.hyp.cell[1]));
    if ([...again.left[split]].some((x) => !cells.has(x))) return null;
  }
  if (tr.branch.help) {
    const ways = new Set(tr.branch.cases.map((c) => `${c.hyp.i}/${c.hyp.cell[0] * C + c.hyp.cell[1]}`));
    const same = helperSplits(p, again.left, now).find((q) => q.i === tr.branch.j && q.ci === tr.branch.help.ci && (q.k.role || null) === tr.branch.help.role);
    if (!same || same.by.some(([j, x]) => !ways.has(`${j}/${x}`))) return null;
  }
  const told = new Set(again.chain.filter((c) => c.narrow).flatMap((c) => c.out.map(([r, k]) => `${c.j}/${r * C + k}`)));
  const known = (j, x) => seen(j, x) || told.has(`${j}/${x}`);
  const cases = [];
  for (const c of tr.branch.cases) {
    const q = retellCase(p, next, left, now, c, known);
    if (!q) return null;
    cases.push(q);
  }
  return { ...tr, chain: again.chain, branch: { ...tr.branch, cases } };
}
function retellHint(h) {
  for (const x of h?.parts || [h]) {
    if (!x) continue;
    if (x.trials) x.trials = x.trials.map(retell);
    if (x.trial) x.trial = retell(x.trial);
    for (const w of x.wrong || []) if (w.trial) w.trial = retell(w.trial);
  }
  return h;
}

// The whole board, when everybody is down to one square: which clue fails there for every reading of the hidden
// facts still open. { board: true, j, k } when it is always the same clue, { board: true, role, ks } when it differs
// per possible holder of a hidden role ("then nobody can be the bandit"); null when the board holds or isn't full.
function boardClash(p, placed, cand, M, rc) {
  const board = placed.map((q, j) => q || (cand[j].size === 1 ? rc([...cand[j]][0]) : null));
  if (board.some((q) => !q)) return null;
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const maps = nameMappings(p).filter((m) => Object.keys(M).every((key) => !(key in m) || same(m[key], M[key])));
  if (!maps.length || maps.length > 400) return null;
  let first = null;
  const seen = new Map();
  for (const m of maps) {
    const probs = checkPlacement(p, board, { ...m, ...M });
    if (!probs.length) return null;
    const pr = probs.find((x) => x.why === 'clue') || probs[0];
    if (!first) first = pr;
    const key = `${pr.i}|${pr.why}|${JSON.stringify(pr.k || null)}`;
    if (!seen.has(key)) seen.set(key, pr);
  }
  if (seen.size === 1) return { board: true, j: first.i, k: first.k, why: first.why, steps: [] };
  const role = (p.roles || []).find((r) => isHiddenRole(r) && M['@' + norm(r.id)] === undefined);
  if (role) return { board: true, role: role.id, ks: [...seen.values()].map((x) => x.k).filter(Boolean), steps: [] };
  return { board: true, j: first.i, k: first.k, why: first.why, steps: [] };
}

// Which other people's eliminations one elimination rests on, without saying so: "rows 4 and 9 are needed for Elliot
// and Gabrielle" rests on why Gabrielle can only be in those rows. [person, which of their squares matter (null: all)]
function storyDeps(w, s, n, rc) {
  const d = [];
  if (lostAsLines && w.lost) for (const [q, y] of w.lost) d.push([q, (x) => x === y]);
  const all = (fn) => { for (let q = 0; q < n; q++) if (q !== s) d.push([q, fn]); };
  switch (w.tech) {
    case 'pair': case 'names': d.push([w.owner === s ? w.other : w.owner, null]); break;
    case 'clash': if (w.owner !== s) d.push([w.owner, null]); break;
    case 'alone': if (w.sure === false) d.push([w.owner, null]); break;
    case 'taken': if (w.sure === false) d.push([w.other, null]); break;
    case 'empties': for (const q of w.tight.by) if (q !== s) d.push([q, null]); break;
    case 'rowNeed': all((x) => rc(x)[0] === w.line); break;
    case 'colNeed': all((x) => rc(x)[1] === w.line); break;
    case 'full': case 'fillup': for (const q of w.who) if (q !== s) d.push([q, null]); break;
    case 'voids': for (const o of w.occ) for (const q of o.who || []) if (q !== s) d.push([q, null]); break;
    case 'demand': all((x) => w.spots.some(([r, c]) => r === rc(x)[0] && c === rc(x)[1])); break;
    case 'groupRows': for (const q of w.group) d.push([q, (x) => !w.lines.includes(rc(x)[0])]); break;
    case 'groupCols': for (const q of w.group) d.push([q, (x) => !w.lines.includes(rc(x)[1])]); break;
    default: break;
  }
  return d;
}

// A story must not lean on squares that fell away for someone it never mentions: add a line for each such person
// ("then Gabrielle can only be on 4,2 or 4,3 any more (...)"), and the same again for what those lines rest on.
function addNarrows(out, t, fixedPlaced, start, fullChain, subjects, rc) {
  // (people brought back into the story by these lines may need lines of their own: repeat until nothing changes)
  for (let pass = 0; pass < 5; pass++) {
    const before = out.chain.filter((c) => !c.narrow).length;
    out.chain = out.chain.filter((c) => !c.narrow);
    narrowPass(out, t, fixedPlaced, start, fullChain, subjects, rc);
    if (out.chain.filter((c) => !c.narrow).length === before) return;
  }
}
function narrowPass(out, t, fixedPlaced, start, fullChain, subjects, rc) {
  const n = t.why.length;
  // when each person is placed in the story (0: before it starts); someone placed later doesn't count yet
  const at = new Map();
  fixedPlaced.forEach((q, j) => { if (q) at.set(j, 0); });
  for (const c of out.chain) if (!at.has(c.j)) at.set(c.j, c.r);
  const knownAt = (j, round) => at.has(j) && at.get(j) < round;
  // a square taken by the row or column of someone the story places is plain to see
  const plain = (v) => v.tech === 'block' && (v.js || [v.j]).every((j) => knownAt(j, v.round + 1));
  const narrows = new Map();
  const queue = [
    ...subjects.flatMap(([s, r, list]) => (list || t.why[s]).filter((w) => w.round <= r).map((w) => [s, w])),
    ...out.chain.flatMap((c) => t.why[c.j].filter((w) => w.round <= c.r).map((w) => [c.j, w])),
  ];
  // (own: this person's squares are what the next step is about, so those that fell away are told too)
  for (const [s, r, , own] of subjects) {
    const hid = own ? t.why[s].filter((v) => v.round <= r && !plain(v) && !t.seen?.(s, v.cell)) : [];
    if (hid.length) narrows.set(s, new Set(hid));
  }
  const seen = new Set();
  for (let guard = 0; queue.length && guard < 20000; guard++) {
    const [s, w] = queue.shift();
    if (seen.has(w)) continue;
    seen.add(w);
    for (const [q, fn] of storyDeps(w, s, n, rc)) {
      if (knownAt(q, w.round) || (!lostAsLines && w.lost?.some(([j]) => j === q))) continue;
      const hid = t.why[q].filter((v) => v.round < w.round && (!fn || fn(v.cell)) && !plain(v) && !t.seen?.(q, v.cell));
      if (!hid.length) continue;
      if (!narrows.has(q)) narrows.set(q, new Set());
      const ws = narrows.get(q);
      for (const v of hid) if (!ws.has(v)) { ws.add(v); queue.push([q, v]); }
    }
  }
  if (!narrows.size) return;
  // one line per person per moment in the story, so each line comes before the step that needs it
  const lines = [...narrows].flatMap(([j, ws]) => {
    const byRound = new Map();
    for (const v of ws) byRound.set(v.round, [...(byRound.get(v.round) || []), v]);
    return [...byRound].map(([r, list]) => {
      const goneNow = new Set(t.why[j].filter((v) => v.round <= r).map((v) => v.cell));
      // (nobody at all can stand there any more: "then nobody can be on ...")
      const nobody = list.every((v) => start.every((s, q) => !s.has(v.cell) || t.why[q].some((u) => u.cell === v.cell && u.round <= r)));
      return { j, r, narrow: true, nobody, out: list.map((v) => rc(v.cell)), left: [...start[j]].filter((x) => !goneNow.has(x)).map(rc), steps: summarize(list, rc, t.why) };
    });
  });
  // the people those lines mention, placed earlier in the story, are told as well
  const need = new Set(lines.flatMap((l) => mentions(l.steps)));
  for (let k = fullChain.length - 1; k >= 0; k--) if (need.has(fullChain[k].j)) mentions(fullChain[k].steps).forEach((j) => need.add(j));
  const chain = [...out.chain];
  for (const c of fullChain) if (need.has(c.j) && !chain.includes(c)) chain.push(c);
  out.chain = [...chain, ...lines].sort((a, b) => a.r - b.r || (a.narrow ? -1 : 1));
}

// (the squares a person can stand on by their own clues alone; asked thousands of times, so kept per puzzle)
const unaryLists = new WeakMap();
function unaryList(p, i, M, mk = mkOf(M)) {
  let m = unaryLists.get(p);
  if (!m) unaryLists.set(p, (m = new Map()));
  const key = `${i}/${mk}`;
  let out = m.get(key);
  if (out) return out;
  out = [];
  const pos = Array(p.suspects.length).fill(null);
  const rules = rulesFor(p, M)[i].flatMap(selfParts);
  for (let r = 0; r < p.rows; r++)
    for (let c = 0; c < p.cols; c++) {
      if (!cellAt(p, r, c).occ) continue;
      pos[i] = [r, c];
      if (rules.every((k) => evalConstraint(p, k, i, pos, M))) out.push(r * p.cols + c);
    }
  m.set(key, out);
  return out;
}
const unaryCells = (p, i, M) => unaryList(p, i, M).map((x) => [Math.floor(x / p.cols), x % p.cols]);
const fineCache = new WeakMap();
function fineMemo(p, key) {
  let m = fineCache.get(p);
  if (!m || m.size > 20000) fineCache.set(p, (m = new Map()));
  let a = m.get(key);
  if (!a) m.set(key, (a = new Uint8Array(p.rows * p.cols)));
  return a;
}

// What the reasons why person i has one square left (t: the reasoning, `start`: everybody's squares before it) rest on
// without saying so: the lines to tell first, as in the stories.
function backingOf(placed, t, i, start, rc) {
  const mine = t.why[i];
  const full = t.singleRound.map((r, j) => ({ j, r })).filter((o) => o.r > 0 && o.r < t.singleRound[i] && !placed[o.j] && o.j !== i).sort((a, b) => a.r - b.r)
    .map((o) => ({ ...o, cell: rc(t.singleCell[o.j]), steps: summarize(t.why[o.j].filter((w) => w.round <= o.r), rc, t.why) }));
  const need = new Set(mine.flatMap((w) => (w.tech === 'block' ? [w.j] : [])));
  for (let k = full.length - 1; k >= 0; k--) if (need.has(full[k].j)) mentions(full[k].steps).forEach((j) => need.add(j));
  const out = { chain: full.filter((c) => need.has(c.j)) };
  addNarrows(out, t, placed, start, full, [[i, Infinity]], rc);
  return out.chain.filter((c) => c.j !== i);
}

// Group the eliminations of one suspect into reasons (in the order they were found).
function summarize(list, rc, whyAll = null) {
  const groups = new Map();
  const musts = new Set(list.filter((w) => w.tech === 'demand' && w.must).map((w) => w.d));
  for (const w of list) {
    let key = w.tech;
    if (w.tech === 'block') key += w.j;
    if (w.tech === 'pair' || w.tech === 'names') key += `${w.owner}-${w.other}`;
    if (w.tech === 'clash' || w.tech === 'onlyOne' || w.tech === 'alone' || w.tech === 'support' || w.tech === 'needed') key += w.owner;
    if (w.tech === 'alone') key += `/${w.reg}/${w.sure}`;
    if (w.tech === 'taken') key += `${w.other}/${w.reg}/${w.sure}`;
    if (w.tech === 'cases') key += w.key;
    if (w.tech === 'full') key += `${w.reg}/${w.limJ}/${w.limRole}/${w.extra}/${w.who.join()}`;
    if (w.tech === 'role') key += w.role + (w.holders.length ? '+' : '-');
    if (w.tech === 'support' || w.tech === 'needed') key += `/${w.role || ''}/${w.company ? 'c' : ''}/${w.ci}/${w.few ? `${w.few.axis}:${w.few.lines}` : ''}`;
    if (w.tech === 'rowNeed' || w.tech === 'colNeed') key += w.line;
    if (w.tech === 'fillup') key += `${w.reg}/${w.axis}/${w.over}`;
    if (w.tech === 'empties') key += `${w.axis}/${w.sure ? w.line : ''}`;
    if (w.tech === 'demand') key += w.d + (w.own && !musts.has(w.d) ? JSON.stringify([w.own, w.taken]) : '');
    if (w.tech === 'groupRows' || w.tech === 'groupCols') key += w.group.join('-');
    if (!groups.has(key)) groups.set(key, { ...w, cells: [], ...(w.others ? { others: [] } : {}), ...(w.holders ? { holders: [] } : {}) });
    const g = groups.get(key);
    g.cells.push(rc(w.cell));
    // (in the end only this person was left for it: that says it all)
    if (w.tech === 'demand' && w.must && !g.must) { g.must = true; g.who = w.who; g.taken = w.taken; g.lost = w.lost; }
    if (w.holders) for (const j of w.holders) if (!g.holders.includes(j)) g.holders.push(j);
    if (w.tech === 'block' && w.line != null) {
      g.lines = g.lines || [];
      if (!g.lines.some((l) => l.axis === w.axis && l.line === w.line)) g.lines.push({ axis: w.axis, line: w.line, by: w.j });
    }
    // why the other people who could have helped can't any more (one level deep)
    if (w.lost?.length && whyAll) {
      g.asides = g.asides || [];
      for (const [j, y] of w.lost) {
        if (g.asides.some((a) => a.j === j && a.cell[0] === rc(y)[0] && a.cell[1] === rc(y)[1])) continue;
        const ws = whyAll[j].filter((v) => v.cell === y && v.round <= w.round);
        if (ws.length) g.asides.push({ j, cell: rc(y), steps: summarize(ws, rc) });
      }
    }
    // the people already in place differ per square: name all of them
    if (w.others) for (const j of w.others) if (!g.others.includes(j)) g.others.push(j);
  }
  const out = [...groups.values()];
  // merge the 'block' reasons into one
  const blocks = out.filter((g) => g.tech === 'block');
  const rest = out.filter((g) => g.tech !== 'block');
  if (blocks.length) {
    const lines = blocks.every((b) => b.lines?.length) ? blocks.flatMap((b) => b.lines) : null;
    rest.unshift({ tech: 'block', js: blocks.map((b) => b.j), ...(lines ? { lines } : {}), cells: blocks.flatMap((b) => b.cells), round: Math.min(...blocks.map((b) => b.round)) });
  }
  return rest.sort((a, b) => a.round - b.round);
}

// the people a list of reasons refers to
function mentions(steps) {
  const out = [];
  for (const st of steps) {
    if (st.js) out.push(...st.js);
    if (st.tech === 'full' || st.tech === 'fillup') out.push(...st.who);
    if (st.tech === 'voids') out.push(...st.occ.flatMap((o) => o.who || []));
    if (st.group) out.push(...st.group);
    for (const f of ['owner', 'other']) if (Number.isInteger(st[f])) out.push(st[f]);
    if (st.others) out.push(...st.others);
    if (st.holders) out.push(...st.holders);
    if (st.taken) out.push(...st.taken.map((l) => l.by));
    for (const a of st.asides || []) out.push(a.j, ...mentions(a.steps));
  }
  return out;
}
