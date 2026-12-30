// Book chapters ("hoofdstukken"): every chapter of a Murdoku book adds a special rule that is explained once, on the
// chapter's first pages, and NOT repeated on its puzzles (noble areas, task squares, Anubis/Ra squares, bandits…).
// A chapter is data, so a newly scanned chapter works exactly like the built-in ones:
//   cues     how to recognise the chapter's puzzles in a photo (for the scanner)
//   guide    how to transcribe its special things into the puzzle JSON (for the scanner)
//   rules    constraints that hold for every suspect of its puzzles; the app adds them itself (puzzle.chapterRules)
//   roles    role templates: puzzle roles with the same id get these fields (e.g. the test that defines a task)
//   summary  the rule in words, for the player (in the printed language)
// Data + helpers, no DOM: the scanner, the editor and the solver worker can all use it.

// The book's chapters and its general rules are the book's content, so they come with the puzzles
// (puzzles/chapters.json: { general: { nl: {...}, en: {...} }, chapters: [...] }), loaded when the app starts.
// Without that file the app knows no book chapters; chapters the user scans or makes still work.
let BOOK = { general: null, chapters: [] };
export function setBookChapters(data) {
  BOOK = { general: data?.general || null, chapters: Array.isArray(data?.chapters) ? data.chapters : [] };
}
// the book's general rules (goal, basic rules, glossary, objects) for the player, or null
export const generalRules = (lang) => (BOOK.general ? BOOK.general[lang] || BOOK.general.nl || Object.values(BOOK.general)[0] : null);

// the list without doubles (rules and roles are objects: compared by what is in them)
export function uniqueItems(list) {
  const seen = new Set();
  return list.filter((x) => { const k = JSON.stringify(x); return !seen.has(k) && seen.add(k); });
}

// Chapter list for the app: the book's ones (unless the user replaced one with an own scan) + scanned ones.
// A stored record of a built-in chapter with a title replaces it (rescanned); one with only {id, off} switches it off.
export function allChapters(userChapters = []) {
  const own = new Map(userChapters.map((c) => [c.id, c]));
  const out = BOOK.chapters.map((c) => {
    const o = own.get(c.id);
    return { ...c, ...(o && o.title ? o : {}), off: !!o?.off, builtin: true, edited: !!o?.title };
  });
  for (const c of userChapters) if (c.title && !BOOK.chapters.some((b) => b.id === c.id)) out.push({ ...c, off: !!c.off });
  // a chapter the user made "with the rules of chapter X (and Y)" gets their current rules, also after a rescan of X
  const byId = new Map(out.map((c) => [c.id, c]));
  const merged = out.map((c) => {
    const from = (c.inherits || []).map((id) => byId.get(id)).filter((x) => x && x.id !== c.id);
    if (!from.length) return c;
    const all = [...from, c];
    const cat = (k) => all.flatMap((x) => x[k] || []);
    return {
      ...c,
      ruleName: c.ruleName || from.map((x) => x.ruleName).filter(Boolean).join(' + '),
      summary: uniqueItems(cat('summary')),
      occupiable: uniqueItems(cat('occupiable')),
      notOccupiable: uniqueItems(cat('notOccupiable')),
      rules: uniqueItems(cat('rules')),
      roles: uniqueItems(cat('roles')),
      marks: uniqueItems(cat('marks')),
      cues: [c.cues, ...from.map((x) => x.cues ? `Like chapter "${x.title}": ${x.cues}` : '')].filter(Boolean).join(' '),
      guide: all.map((x) => x.guide).filter(Boolean).join(' '),
    };
  });
  return merged.sort((a, b) => (a.number ?? 99) - (b.number ?? 99) || String(a.title).localeCompare(String(b.title)));
}

// Copy what the puzzle's chapters bring into the puzzle itself (rules + role definitions), so a puzzle stays
// self-contained: it can be solved, shared and synced without the chapter list. Re-applying replaces the old copy.
// keepUnknown: a puzzle that names a chapter this device doesn't know (deleted, not synced yet) keeps its old copy.
export function applyChapters(raw, chapters, { keepUnknown = false } = {}) {
  const known = (id) => chapters.some((c) => c.id === id);
  if (keepUnknown && (raw.chapters || []).some((id) => !known(id))) return raw;
  const ids = (raw.chapters || []).filter(known);
  raw.chapters = ids;
  const used = chapters.filter((c) => ids.includes(c.id));
  const rules = [];
  const seen = new Set();
  for (const c of used) for (const k of c.rules || []) {
    const key = JSON.stringify(k);
    // (_chapter: so a hint can name the chapter's rule when it has no text of its own, e.g. from a scanned chapter)
    if (!seen.has(key)) { seen.add(key); rules.push({ ...k, _chapter: c.ruleName || c.title || c.id }); }
  }
  if (rules.length) raw.chapterRules = rules;
  else delete raw.chapterRules;
  for (const c of used) for (const tpl of c.roles || []) {
    const role = (raw.roles || []).find((r) => String(r.id).toLowerCase() === String(tpl.id).toLowerCase());
    if (role) for (const [k, v] of Object.entries(tpl)) if (k !== 'id' && role[k] === undefined) role[k] = v;
  }
  return raw;
}

// "2. Het Wilde Westen"
export const chapterLabel = (c) => (c ? `${c.number != null && c.number !== '' ? c.number + '. ' : ''}${c.title || c.id}` : '');

// a fresh id for a chapter the user makes (unique among the known ones)
export function newChapterId(title, chapters) {
  const base = String(title || 'hoofdstuk').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'hoofdstuk';
  let id = base;
  for (let i = 2; chapters.some((c) => c.id === id); i++) id = `${base}-${i}`;
  return id;
}

const chapterEntry = (c) => `- id "${c.id}" — chapter ${c.number ?? '?'}: ${c.title}${c.ruleName ? ` (special rule: ${c.ruleName})` : ''}
  Rule: ${(c.summary || []).join(' ') || 'no special rule: only the general rules apply.'}
  Recognise it by: ${c.cues || '-'}
  Transcribe it like this: ${c.guide || '-'}`;

// Text for the scanner's system prompt: the chapters it knows, how to recognise them and what to do.
// chosen: the chapter ids the user picked before the scan (null = let the model decide). Then only those chapters are
// explained in full and the model just checks that the page fits; the others are listed in one line each, as a fallback.
export function chapterPrompt(chapters, chosen = null) {
  const picked = chosen?.length ? chapters.filter((c) => chosen.includes(c.id)) : [];
  if (picked.length) {
    const others = chapters.filter((c) => !chosen.includes(c.id));
    return `

Book chapters. Murdoku books are split into themed chapters. Each chapter adds a special rule that is explained only once, at the start of the chapter, and is NOT printed on its puzzles.
The user says this puzzle belongs to: ${picked.map((c) => `"${c.id}" (${c.title})`).join(' + ')}. Trust this and do not search further for the chapter:
${picked.map(chapterEntry).join('\n')}
Put "chapters": ${JSON.stringify(picked.map((c) => c.id))} and follow these chapters' transcription instructions. Do NOT write a chapter's own rules into "rules" or the clues: the app adds them itself from the chapter.
Only take a quick look whether the page fits this choice. If it clearly does not (for example task squares on the page while the chosen chapter has none, or a completely different setting), use the right chapter(s) from this list instead and set "chapterCheck": "<one short sentence in the puzzle's language: what on the page does not fit>":
${others.map((c) => `- "${c.id}": ${c.title}${c.ruleName ? ` (${c.ruleName})` : ''}. ${c.cues || ''}`).join('\n') || '(none)'}
Leave "chapterCheck" out when the choice fits. If the page shows special things that neither the printed text nor the chapters explain, set "unknownTheme": "<short description in the puzzle's language>".`;
  }
  const list = chapters.map(chapterEntry).join('\n');
  return `

Book chapters. Murdoku books are split into themed chapters. Each chapter adds a special rule that is explained only once, at the start of the chapter, and is NOT printed on its puzzles. The app knows these chapters:
${list || '(none)'}
Decide which of these chapters the puzzle belongs to, from its setting, its special squares/areas/name plates and its rule badges. A puzzle can combine the rules of several chapters (for example a later puzzle that has both task squares and noble areas): list every chapter whose special things appear. Put the ids in "chapters": ["<id>", ...] and follow each chapter's transcription instructions. Do NOT write a chapter's own rules into "rules" or the clues: the app adds them itself from the chapter.
If the page shows special things that neither the printed text nor any of these chapters explains (coloured or framed squares, symbols on squares, coloured name plates, badges, a theme you cannot place) set "unknownTheme": "<short description in the puzzle's language of what is unexplained>". Leave "unknownTheme" out when everything is explained.`;
}

// Prompt to turn photos of a chapter's introduction page(s) into a chapter definition.
export const CHAPTER_SCAN_PROMPT = `These photos show the introduction page(s) of a chapter of a "Murdoku" puzzle book (the pages may be rotated or upside down). A chapter introduces a special rule that holds for all its puzzles but is not repeated on them. Often an example puzzle with a worked solution follows; use it to understand the rule exactly (for instance whether "only someone with a task may stand on its square" also means "whoever has the task stands on such a square").

Output ONE JSON object in a \`\`\`json code block:
{
  "id": "<short lowercase id, a-z and -, from the chapter title>",
  "number": <chapter number or null>,
  "title": "<chapter title as printed>",
  "ruleName": "<name of the new special rule as printed>",
  "lang": "<language of the page>",
  "summary": ["<the rule in short, clear sentences in the printed language, everything a player needs; also the meaning of special squares, colours, symbols and name plates>"],
  "occupiable": ["<objects listed as 'can be occupied', printed names>"],
  "notOccupiable": ["<objects listed as 'cannot be occupied', printed names>"],
  "cues": "<in English: how to recognise this chapter's puzzles in a photo: setting, special squares/frames/colours/symbols, name plate styles, badges>",
  "guide": "<in English: exact instructions for transcribing this chapter's puzzles into the puzzle JSON (described below): which objects, region tags, roles to add and how clues about them are encoded>",
  "rules": [<constraints that hold for EVERY suspect of every puzzle in this chapter, in the constraint language below>],
  "roles": [<role templates, see below>],
  "marks": [<the special squares of this chapter, if any: {"label":"<the label used in mark objects and tests>","color":"<frame colour as #rrggbb>","icon":"<icon type that fits the symbol>"}>]
}

The puzzle JSON the app uses (relevant parts):
- regions: {"id","name","kind","tags":[...]} — a special kind of area gets a tag, e.g. "tags":["noble"]; {"type":"inKind","kind":"noble"} then tests "in such an area".
- objects: {"type","label","cells":[[r,c],...],"occupiable"}. A special square (coloured frame, symbol, marking) is {"type":"mark","label":"<name>","color":"<css colour>","icon":"<object type for its symbol>","cells":[...],"occupiable":true}; {"type":"on","what":"<label>"} tests standing on it. A thing on the line between squares is {"type":"<object type>","between":true,"cells":[the squares around it],"occupiable":true} (a door in a wall: the 2 squares on both sides; a window in a wall likewise; at the outer edge its one square plus "side":"t|b|l|r"; a thing on the crossing of four squares: those 4); these squares count as beside it.
- roles: {"id","name","count"} = a hidden role (count holders, unknown to the player); {"id","name","members":[names]} = a visible class whose members are known from the page (e.g. the colour of a name plate); {"id","name","count","test":{constraint}} = a role that a suspect has exactly when it satisfies test (e.g. a task that goes with special squares: "test":{"type":"on","what":"<label>"}). In "roles" of the chapter give templates WITHOUT count/members (those differ per puzzle), only id, name and, for the third kind, test.
- Constraint types: on, only, beside, sharedBeside, besideArea, in, notIn, inKind, corner, edge, wall, diagonal, row, col, dir, sameRow, sameCol, with, alone, same, differ, emptyRow, emptyCol, emptyAreas, diffAreas, offset, company, gender, isRole, isVictim, count, any, all, not (as in Murdoku puzzle transcriptions: {"type":"alone"} = nobody else in my area; {"type":"isRole","role":"x"}; {"type":"isVictim"} = this suspect is the victim; {"type":"count","role"?,"n"|"min"|"max","test"} counts OTHER suspects).
  Example: "who stands on an X square must be alone" = {"type":"any","of":[{"type":"not","of":{"type":"on","what":"x"}},{"type":"alone"}]}.
Only rules that the chapter states for all its puzzles go into "rules"; numbers that differ per puzzle (how many bandits, how many hunters) do not.`;
