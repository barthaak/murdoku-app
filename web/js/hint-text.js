// What a hint says: the found steps (explain.js) in words, as pages with the squares they are about.
// The hint window itself is in game.js.
import { clueHtml, esc } from './board.js';
import { cellAt } from './solver.js';
import { labelCell } from './model.js';
import { fromPage, readLength, endSteps } from './explain.js';
import { t, getLang } from './i18n.js';
import { OBJECT_NL } from './art.js';

const list = (l) => `<ul>${l.map((x) => `<li>${x}</li>`).join('')}</ul>`;

// p: the puzzle; progress(): what the player has on the board now
export function hintTexts(p, progress) {
  const victimIdx = p.suspects.findIndex((s) => s.victim);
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

  // --- general rules: "Albert can only be beside the piano in the saloon" ---
  // the squares the rule is about that do stay possible
  // "the hall, the treasury or the guard room": all areas the rule is about
  const generalArea = (h, word = 'or') => (h.more ? joinWith(h.more.map((x) => regName(x.reg)), word) : regName(h.reg));
  // (the squares that fall away, without those that stay possible for the one it is about)
  const generalGone = (h) => (h.drop.length ? h.drop : h.cross?.length && !h.note ? h.cross.map((c) => [0, ...c]) : h.out).map(([, r, c]) => [r, c]).filter(([r, c]) => h.rule !== 'only' || !h.at.some((q) => q[0] === r && q[1] === c));
  const generalStays = (h) => (['blocks', 'lines', 'only', 'solo', 'spots', 'fills', 'tied', 'quota'].includes(h.rule) ? h.at : h.rule === 'area' ? h.left : []);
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
  const outMany = (h) => new Set((h.drop.length ? h.drop : h.out).map((o) => o[0])).size > 1;
  // "Gaia is in the saloon in any case (her clue). Albert was with exactly one other person (his clue). So Albert and
  // Gaia are there together, and nobody else fits in." `me`: the person the story supposes there
  function fullLine(st, me) {
    const saysIn = (k, reg) => (k.type === 'in' && k.region === reg) || (k.type === 'all' && (k.of || []).some((x) => saysIn(x, reg)));
    const parts = [];
    for (const j of st.who) {
      if (j === me) continue;
      const ci = (p.suspects[j].constraints || []).findIndex((k) => saysIn(k, st.reg));
      parts.push(progress().placed[j] ? t('hFullPlaced', nameOf(j), regName(st.reg)) : t('hFullSure', nameOf(j), regName(st.reg), ci >= 0 ? partRef(j, ci) : ''));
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
      const blocked = l.some((x) => x.tr.dead.steps.length > x.rest.length);
      const must = mustText(rest, tr.dead.j, blocked ? h.i : null);
      if (must) return `${t('hNotHereAny', who, manySqs(l.flatMap((x) => x.tr.also || [x.tr.cell])))}<ul class="story">${must.lead.map((x) => `<li>${x};</li>`).join('')}<li><b>${must.end}</b></li></ul>`;
      const taken = blocked ? ` ${t('hSameTaken', nameOf(tr.dead.j), who)}` : '';
      return `${t('hNotHereAny', who, manySqs(l.flatMap((x) => x.tr.also || [x.tr.cell])))}<ul class="story"><li>${t('hSameWhy', nameOf(tr.dead.j), reasons(rest, tr.dead.j))}${taken}</li></ul>`;
    });
  }
  // A hint in steps (see chainHint in explain.js): the small steps as pages of one hint, short ones together, and at the
  // end where they lead. Every page: { html, gone, stay: squares to mark, i: whose card }.
  const chainCache = new WeakMap();
  function chainPages(h) {
    if (chainCache.has(h)) return chainCache.get(h);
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
      const why = [...(h.before || []).map(beforeText), ...listSteps(h.end, h.i)];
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
    const shared = sharedOf(tr);
    const outer = shareTold;
    shareTold = new Map(outer);
    for (const c of tr.chain) {
      const rest = full(c.steps);
      if (!rest.length || tellShared({ ...c, steps: rest }, shared, lines)) continue;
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
      lines.push(...storyParts({ hyp: { i: h.i, cell: h.out[0].slice(1) }, chain: [], dead: d }).lines);
    } else {
      const rest = full(end);
      for (const st of rest) lines.push(st.tech === 'needed' ? neededLine(st, h.i, tr.left) : t(h.whole ? 'hAllLess' : 'hGenLess', nameOf(h.i), st.cells.length <= 4 ? sqs(st.cells) : t('hSquaresN', st.cells.length), reasons([st], h.i)));
    }
    shareTold = outer;
    return lines.map((x) => { const s = x.trim().replace(/[;.]\s*((?:<\/[^>]+>)*)$/, '$1'); return `${s.replace(/^((?:<[^>]+>|\s)*)(.)/, (m, tags, c) => tags + c.toUpperCase())}.`; });
  }
  // (nothing noted for them: nothing to cross off, but good to know)
  const remember = (h) => (h.drop.length ? '' : h.note ? `<p>${t('hNote3', nameOf(h.i), h.stay.length)}</p>` : h.rule === 'only' && h.at.length === 1 ? `<p>${t('hCanPlace', names(h.who))}</p>` : h.rule === 'only' && h.at.length <= 6 ? `<p>${t('hNoteThere', names(h.who), h.at.length)}</p>`
    : h.cross?.length ? `<p>${t('hCross', h.cross.length)}</p>` : `<p class="muted">${t('hRemember')}</p>`);
  // (the same squares for everybody: said once, at the start)
  const sameSpots = (h) => h.at.length <= 4 && h.proofs.every((x) => String([...x.cells].sort()) === String([...h.at].sort()));
  const onlyCould = (h) => t('hOnlyCould', names(h.could), sameSpots(h) ? sqs(h.at) : '');
  function onlyItem(h, x) {
    const l = areaLines({ ...h, ...x, outside: false });
    return `${t('hOnlyNot', nameOf(x.i), x.cells.length <= 4 && !sameSpots(h) ? sqs(x.cells) : '')}${l.length > 1 ? `<ul>${l.map((y) => `<li>${y}</li>`).join('')}</ul>` : ` ${l[0]}`}`;
  }
  // ("Val may be there, but not alone")
  const joinItem = (h) => (h.joins?.length ? [t('hOnlyJoin', names(h.joins), h.joins.length > 1, joinWith(h.joins.map((j) => (j === victimIdx ? t('hJoinVictim', nameOf(j)) : p.suspects[j].clue ? `“${clueHtml(p.suspects[j].clue)}”` : '')).filter(Boolean), 'and'))] : []);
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
      const items = [...h.proofs.map((x) => onlyItem(h, x)), ...joinItem(h)].map((x) => `<li>${x}</li>`);
      return `<p>${onlyNeed(h.need)} ${items.length ? onlyCould(h) : ''}</p>${items.length ? `<ul class="story">${items.join('')}</ul>` : ''}${onlyEnd(h)}`;
    }
    if (h.rule === 'solo') return `<p>${t('hSolo', nameOf(h.q), p.suspects[h.q].clue ? t('hQuote', clueHtml(p.suspects[h.q].clue)) : '')}</p><p><b>${t('hSoloSo', outNames(h), outMany(h))}</b> ${h.drop.length ? t('hGenGone', h.drop.length) : ''}</p>${remember(h)}`;
    if (h.rule === 'spots') {
      const l = h.line ? ` ${t('hSpotsLine', lineOne(h.line), h.at.length === 1)}` : '';
      const loose = h.cells.length ? ` ${t('hSpotsLoose', sqs(h.cells), !!h.line, h.cells.length > 1)}` : '';
      return `<p>${onlyNeed(h.need)} ${t('hSpotsAt', h.at.length > 6 ? t('hYellowN', h.at.length) : sqs(h.at))}${l}${loose}</p><p><b>${t('hSpotsSo', outNames(h))}</b> ${h.drop.length ? t('hGenGone', h.drop.length) : ''}</p>${remember(h)}`;
    }
    if (h.rule === 'tied') {
      const items = h.options.map((o) => t('hTiedIf', nameOf(h.m), lineNo(h.axis, o.line), joinWith([
        ...o.mates.filter((q) => q.lines.length === 1 && h.lines.includes(q.lines[0])).map((q) => t('hTiedAt', nameOf(q.j), lineNo(h.axis, q.lines[0]))),
        ...(h.lines.includes(o.line) ? [t('hTiedSelf', lineNo(h.axis, o.line))] : [])], 'and')));
      if (h.none.length) items.push(t('hTiedNone', nameOf(h.m), lineNo(h.axis, ...h.none), names(h.group.slice(1)), h.group.length > 2));
      return `<p>${t('hTiedBy', names(h.group), tiedRefs(h))}</p><ul class="story">${items.map((x) => `<li>${x}</li>`).join('')}</ul><p><b>${t('hTiedSo', linesOrOne(h), joinWith(h.group.map(nameOf), h.lines.length > 1 ? 'and' : 'or'), outNames(h), h.lines.length > 1, outMany(h))}</b> ${h.drop.length ? t('hGenGone', h.drop.length) : ''}</p>${remember(h)}`;
    }
    if (h.rule === 'quota') {
      const items = [...(h.sure.length ? [t('hQuotaSure', names(h.sure), h.sure.length > 1)] : []), ...crowdLines(h).map((x) => `${x} ${t('hQuotaThere', h.max - h.sure.length > crowdLines(h).length)}`)];
      return `<p>${quotaText(h)}</p><ul class="story">${items.map((x) => `<li>${x}</li>`).join('')}</ul><p><b>${t('hQuotaSo', h.max, outNames(h))}</b> ${h.drop.length ? t('hGenGone', h.drop.length) : ''}</p>${remember(h)}`;
    }
    if (h.rule === 'fills' && h.groups) return `<ul class="story">${crowdLines(h).map((x) => `<li>${x}</li>`).join('')}</ul><p>${t('hCrowdRows', h.lines.length, linesName(h))}</p><p><b>${t('hCrowdSo', linesName(h), outNames(h), outMany(h))}</b> ${h.drop.length ? t('hGenGone', h.drop.length) : ''}</p>${remember(h)}`;
    if (h.rule === 'fills') return `<p>${leastText(h)} ${t('hFillRows', regName(h.reg), linesName(h), h.lines.length, t(h.axis ? 'colsWord' : 'rowsWord'))}</p><p><b>${t('hFillSo', regName(h.reg), linesName(h), outNames(h), outMany(h))}</b> ${h.drop.length ? t('hGenGone', h.drop.length) : ''}</p>${remember(h)}`;
    if (h.rule === 'lines') return `<p>${h.tight ? `${cap(tightText(h.tight))}. ` : ''}${t('hGenLines', names(h.group), linesName(h), h.hidden, !!h.tight)}</p><p><b>${t('hGenLinesSo', outNames(h), h.hidden, outMany(h))}</b> ${h.drop.length ? t('hGenGone', h.drop.length) : ''}</p>${remember(h)}`;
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
    if (c.left.length && c.left.length <= 3) return t('hThenOnlyMore', who, sqs(c.left), why, many);
    // (all that is left lies in one area: that says more than a number of squares)
    const regs = new Set(c.left.map(([r, k]) => p.cells[r][k].r));
    if (regs.size === 1 && c.out.some(([r, k]) => !regs.has(p.cells[r][k].r))) return t('hThenArea', who, regName([...regs][0]), why, many);
    if (c.out.length > 3) return t('hThenNotN', who, c.out.length, why);
    const per = new Map();
    for (const cell of c.out) {
      const w = reasons(c.steps.filter((st) => st.cells?.some(([r, k]) => r === cell[0] && k === cell[1])), c.j);
      per.set(w, [...(per.get(w) || []), cell]);
    }
    if (per.size < 2) return t('hThenNot', who, sqs(c.out), why, many);
    return t('hThenNot', who, [...per].map(([w, cells]) => sqs(cells) + (w ? ` (${w})` : '')).join(t('hOrNot')), '', many);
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
  // Reasons that take whole rows or columns for a few people ("the quay has two rows, and those are for Conrad and Don")
  // often return for one person after the other in a story: then they are told once, and named in short after that.
  let shareTold = new Map();
  const shareKey = (st) => (st.tech === 'fillup' && !st.over ? `f${st.reg}/${st.least}/${st.who.join()}` : st.tech === 'groupRows' || st.tech === 'groupCols' ? `${st.tech}${st.lines.join()}/${st.group.join()}` : null);
  const axesOf = (st) => (st.both || [st]).map((s) => s.axis);
  const isTold = (st) => { const g = shareTold.get(shareKey(st)); return !!g && (st.tech !== 'fillup' || axesOf(st).every((a) => g.steps.some((s) => s.axis === a && String(s.lines) === String((st.both || [st]).find((x) => x.axis === a).lines)))); };
  function sharedOf(tr) {
    const all = new Map();
    for (const c of tr.chain || []) for (const k of new Set((c.steps || []).map(shareKey))) {
      if (!k) continue;
      const g = all.get(k) || { n: 0, r: c.r, steps: [] };
      g.n++;
      // (only what holds by then: a reason about columns may follow later than the one about rows)
      if (c.r === g.r) for (const st of c.steps) if (shareKey(st) === k && !g.steps.some((s) => s.axis === st.axis)) g.steps.push(st);
      all.set(k, g);
    }
    for (const st of [...(tr.dead?.steps || []), ...(tr.dead?.per || []).flatMap((x) => x.steps || []), ...(tr.steps || [])]) if (all.has(shareKey(st))) all.get(shareKey(st)).n++;
    for (const [k, g] of all) if (g.n < 2) all.delete(k);
    return all;
  }
  // A reason that returns in several lines: a line of its own the first time, with the few squares it leaves somebody at
  // once. True when that says all there is to say about this step of the story.
  function tellShared(c, shared, lines) {
    for (const k of new Set((c.steps || []).map(shareKey))) {
      if (!k || !shared.has(k) || shareTold.has(k)) continue;
      const g = { ...shared.get(k), at: lines.length, lines, round: c.r };
      lines.push(t('hShared', reasons(g.steps, c.j)));
      shareTold.set(k, g);
    }
    const keys = new Set((c.steps || []).map(shareKey));
    const g = c.narrow && keys.size === 1 && c.steps.every(isTold) && shareTold.get([...keys][0]);
    if (!g || g.lines !== lines || g.round !== c.r) return false;
    if (c.left.length && c.left.length <= 3) lines[g.at] = `${lines[g.at].replace(/;$/, '.')} ${t('hSharedLeft', nameOf(c.j), sqs(c.left))}`;
    return true; // (nobody else can be there: only worth a word when few squares are left)
  }
  function storyParts(tr) {
    // (narrow: a person who isn't placed yet but loses squares that a later step needs)
    const lines = [];
    const same = new Map(); // (several people who lose the same squares for the same reason, right after each other: one line)
    const shared = sharedOf(tr);
    const outer = shareTold; // (a case of a split: what was told before it still holds)
    shareTold = new Map(outer);
    for (const c of tr.chain) {
      const n = lines.length;
      if (tellShared(c, shared, lines)) { same.clear(); continue; }
      if (lines.length > n) same.clear();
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
      const had = tr.dead.had.length <= 3 ? sqs(tr.dead.had) : null;
      const why = reasons(tr.dead.steps, tr.dead.j);
      const fit = tr.dead.fit;
      const must = mustText(tr.dead.steps, tr.dead.j);
      if (must) lines.push(...must.lead.map((x) => `${x};`), `<b>${must.end}</b>`);
      else if (tr.dead.j === tr.hyp?.i && !fit && why) lines.push(`<b>${t('hSelfStuck', why)}</b>`);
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
        lines.push(`${t('hEither', nameOf(tr.branch.j), sqs(tr.branch.cases.map((c) => c.cell)), tr.branch.cases.length)}${sub}`);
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
    shareTold = outer;
    const first = pre.length ? `${t('hKnowFirst')}<ul>${pre.map((x) => `<li>${x}</li>`).join('')}</ul>` : '';
    return { first, head, lines };
  }
  // "someone must be in the freezer aisle, and only Val still can; so Val would have to be there, but that can't be: ..."
  // (`by`: whose row or column takes the other squares there, when that isn't in the steps)
  function mustText(steps, j, by) {
    const heads = steps.filter((s) => s.head);
    if (!heads.length) return null;
    const rest = steps.filter((s) => !s.head);
    // (a row or the victim's area: that nobody else can go there fits behind it; what the page demands is a line of its own)
    const lead = heads.filter((s) => s.tech === 'demand');
    const does = heads.map((s) => (s.tech === 'demand' ? demandWhat(s) : t('dIn', s.tech === 'murderer' ? regName(s.reg) : t(s.tech === 'rowNeed' ? 'rowWord' : 'colWord', s.line + 1))));
    const where = joinWith(getLang() === 'nl' ? does.map((x, q) => (q < does.length - 1 ? x.replace(/ staan$/, '') : x)) : does, 'and');
    const lines = heads.filter((s) => s.tech !== 'demand');
    const nobody = lines.length ? t(lines.every((s) => s.tech === 'murderer') ? 'rOnlyMate' : 'rOnlyThere', lines.find((s) => s.tight) ? tightText(lines.find((s) => s.tight).tight) : '') : '';
    const only = heads.some((s) => s.tech === 'demand' && s.test.type === 'in' && s.who.length === 1); // (nobody else can be there at all)
    const why = rest.map((s) => (s.tech === 'victimMate' ? t(only ? 'rMustAlone' : 'rMustMate', nameOf(j)) : reasons([s], j))).filter(Boolean);
    if (by != null) why.push(t('rMustTaken', nameOf(by)));
    return { lead: lead.map((s) => reasons([s], j)), end: t('hMustDead', nameOf(j), where, why.join('; '), nobody, lead.length > 0) };
  }
  // "Giselle has nowhere left": per square its own reason ("lies in Fabian's column", "Hank has to stand there"),
  // where each reason is about one square; null when that can't be told square by square
  function nowhereEach(tr, d) {
    const at = new Map(); // where the people stand at that point of the story
    progress().placed.forEach((q, j) => { if (q) at.set(j, q); });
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
    const nmd = r?.name || progress().names?.[id];
    if (nmd) return `<b>${esc(nmd)}</b>`;
    // (an area without a name yet: say where it is; a clue can also mention it by a name whose place is not known)
    return r ? `<b>${t('hAreaRef', sq(labelCell(p, r)))}</b>` : id && (p.unknownNames || []).includes(id) ? `<b>${esc(id)}</b>` : t('thatArea');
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
  // (two others needed, and per square another row or column that is too small for them: once, "in a single row or column")
  const mergeFews = (steps) => {
    const key = (st) => (st.tech === 'support' && st.few && !st.asides?.length ? `${st.owner}/${st.ci}/${st.few.need}` : null);
    const same = (st) => steps.filter((x) => key(x) === key(st));
    return steps.filter((st) => !key(st) || same(st)[0] === st).map((st) => (key(st) && same(st).length > 1 ? { ...st, few: { ...st.few, any: true }, cells: same(st).flatMap((x) => x.cells) } : st));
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
    // ("Ayla and Beckie could only do that in row 6, and that is taken by Emilio")
    const could = (st.could || []).filter((q) => !st.who.includes(q));
    const why = st.taken.length && st.taken.length <= 4 ? [could.length && could.length <= 3 && !st.asides?.some((a) => a.j !== j)
      ? t('rDemandCould', names(could), joinWith(sortLines(st.taken).map(lineWord), 'or'), takenText(st.taken), could.length > 1) : takenText(st.taken)] : [];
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
    steps = mergeFews(mergeFills(steps));
    // ("was alone", and somebody is in each of a few areas: in one go)
    const busy = steps.filter((st) => st.tech === 'taken');
    if (busy.length > 1) {
      last.push(t('rTakenAll', nameOf(busy[0].owner), joinWith(busy.map((st) => t('rTakenIn', regName(st.reg), nameOf(st.other))), 'and')));
      steps = steps.filter((st) => st.tech !== 'taken');
    }
    // (rows and columns that the story already said are for others: in short, all together)
    const gone = steps.filter(isTold);
    if (gone.length) {
      const no = [new Set(), new Set()];
      for (const st of gone) for (const s of st.both || [st]) for (const x of s.lines) no[st.tech === 'fillup' ? s.axis : st.tech === 'groupCols' ? 1 : 0].add(x + 1);
      const said = [0, 1].filter((a) => no[a].size).map((a) => t(a ? 'hColsN' : 'hRowsN', joinWith([...no[a]].sort((x, y) => x - y), 'and')));
      last.push(t('rLinesGone', joinWith(said, 'and')));
      steps = steps.filter((st) => !isTold(st));
    }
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
        case 'onlyOne': r = t('rOnly', nameOf(st.owner), p.suspects[st.owner].clue ? t('hQuote', clueHtml(p.suspects[st.owner].clue)) : ''); break;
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
      case 'alone': return t('hLookAlone', nameOf(key.owner), who, regName(key.reg));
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
      const why = listSteps(v.steps, v.j).map((x) => `<li>${x}</li>`).join('');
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
  // the reasons to list for why somebody stands somewhere. Rows and columns of people who are already on the board are
  // left out: the player sees those (the crosses are there). Only when nothing else is left they are the reason.
  function listSteps(steps, i) {
    const open = (j) => !progress().placed[j];
    const rest = steps.flatMap((st) => {
      if (st.tech !== 'block') return [st];
      const js = (st.js || []).filter(open);
      return js.length ? [{ ...st, js, ...(st.lines ? { lines: st.lines.filter((l) => open(l.by)) } : {}) }] : [];
    });
    const texts = rest.map((st) => stepText(st, i)).filter(Boolean);
    if (texts.length) return texts;
    const all = steps.map((st) => (new Set(st.js).size > 2 ? t('hBlockSeen') : stepText(st, i)));
    return all.filter(Boolean);
  }
  // what a reason rests on without saying so ("rows 1, 2 and 3 are for Dick, Eva and Hans": why Eva can't be anywhere
  // else), one line per person, told before it
  function beforeText(c) {
    const n = nameOf(c.j);
    // ("Francesco was alone. In the barracks is Dick in any case, on the beach Hans": the same clue, said once)
    const taken = c.steps.filter((st) => st.tech === 'taken' && st.owner === c.j);
    if (c.narrow && taken.length > 1 && taken.length === c.steps.length) {
      return t('hBefTaken', n, joinWith(taken.map((st) => `${regName(st.reg)} (${nameOf(st.other)})`), 'and'), taken.every((st) => st.sure));
    }
    const why = beforeWhy(c);
    const line = (text) => `${text}${why ? `: ${why}` : ''}.`;
    // (where they do stand, with reasons about all the other places: that has to be said)
    const only = (text) => (!why || c.steps.every((st) => st.tech === 'pair') ? line(text) : t('hBefElse', text, why));
    if (!c.narrow || c.left.length === 1) return only(t('hBefAt', n, sq(c.narrow ? c.left[0] : c.cell)));
    if (c.left.length <= 3) return only(t('hBefOnly', n, joinWith(c.left.map(sq), 'or')));
    const area = ([r, k]) => cellAt(p, r, k).r;
    const areas = (cells) => [...new Set(cells.map(area))];
    const left = areas(c.left);
    const out = areas(c.out);
    const named = (list) => list.every((x) => p.regions.find((g) => g.id === x)?.name);
    if (!out.some((x) => left.includes(x))) {
      if (left.length <= Math.min(2, out.length) && named(left)) return only(t('hBefIn', n, joinWith(left.map(regName), 'or')));
      if (named(out)) return line(t('hBefNotIn', n, joinWith(out.map(regName), 'or')));
    }
    return line(t('hBefNot', n, c.out.length <= 4 ? sqs(c.out) : t('hSquaresN', c.out.length)));
  }
  function beforeWhy(c) {
    // (rows and columns of people on the board: the player sees those, see listSteps)
    const seen = (st) => st.tech === 'block' && (st.js || []).every((j) => progress().placed[j]);
    const steps = c.steps.some((st) => !seen(st)) ? c.steps.filter((st) => !seen(st)) : c.steps;
    const parts = steps.map((st) => (st.tech === 'pair' && c.narrow ? t('hBefClue', partRef(st.owner, st.ci)) : reasons([st], c.j)));
    return [...new Set(parts.filter(Boolean))].join('; ');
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
        case 'onlyOne': return t('hOnlyOne', nameOf(st.owner), q(st.owner), who);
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
      case 'alone': return st.sure === false ? `${t('rAloneArea', nameOf(st.owner), regName(st.reg))}: ${t('hAloneSo', who, m)}` : t('hAlone', nameOf(st.owner), who, regName(st.reg));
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
  return {
    chainPages, pagesOf, sq, sqs, generalStays, generalGone, names, linesName, outNames, onlyNeed, nameOf, joinWith,
    quotaText, takenAreas, crowdLines, leastText, generalArea, regName, supposeText, onlyCould, remember, onlyEnd,
    ruleWhy, viaText, stepText, listSteps, beforeText, story, ownWhy, notesItems, tiedRefs, generalText, excludeItems, nudge, factOf,
    factQuestion, roleName, areaRef, factAnswer, valuesText, alsoText, quoteOnce,
  };
}
