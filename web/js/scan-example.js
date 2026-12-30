// The worked example the scanner shows Claude with every scan (one, so a scan costs the same as before).
// It shows the JSON format filled in; the instructions in the prompt say what each field means.
//
// Which one: for a scan of a known chapter, a checked puzzle of that very chapter, so Claude sees how its special
// things (roles, rules, task squares, …) are written down. A chapter without puzzles yet (just added), "work it out
// yourself", or an app without any puzzles at all: the general example below, made for this app (not from a book).
// A puzzle the player scanned counts once it loads and has exactly one solution, so every chapter gets a better
// example as soon as its first puzzle is done.
// Pure data + helpers (no DOM): the caller gives the puzzles and the check.

import { foldObjectColors } from './object-colors.js';

// A small made-up puzzle with exactly one solution (positions and the names of the two unnamed areas): areas with
// and without a name, multi-square furniture, things to sit or lie on, a boat on water (where one may stand, as in the books),
// and clues of several kinds, each with the words it stands for.
export const GENERAL_EXAMPLE = {
  format: 1,
  title: '1. Het buitenhuis',
  intro: 'Op een stille zomeravond werd er iemand gevonden bij het oude buitenhuis.',
  note: 'De schuur en de kas hebben geen bordje. Achterhaal welk gebied welk is.',
  lang: 'nl',
  rows: 6,
  cols: 6,
  regionMap: ['KKKSSS', 'KKKSSS', 'GGGGSS', 'XXGGYY', 'XXGGYY', 'WWWWWW'],
  terrainMap: ['tttccc', 'tttccc', 'ggggcc', 'ffggff', 'ffggff', 'wwwwww'],
  terrainKey: { t: 'tiles', c: 'carpet', g: 'grass', f: 'floor', w: 'water' },
  terrainColors: { t: '#e9e2cf', c: '#c9a3d6', g: '#9cc96b', f: '#c8a982', w: '#9fc9e8' },
  regions: [
    { id: 'K', name: 'Keuken', kind: 'room', labelCell: [1, 0] },
    { id: 'S', name: 'Slaapkamer', kind: 'room', labelCell: [2, 5] },
    { id: 'G', name: 'Tuin', kind: 'garden', labelCell: [4, 2] },
    { id: 'X', name: null, kind: 'room', labelCell: [4, 0] },
    { id: 'Y', name: null, kind: 'room', labelCell: [4, 4] },
    { id: 'W', name: 'Vijver', kind: 'water', labelCell: [5, 0] },
  ],
  unknownNames: ['Schuur', 'Kas'],
  objects: [
    { type: 'table', cells: [[0, 1], [1, 1]], occupiable: false },
    { type: 'chair', cells: [[0, 0]], occupiable: true },
    { type: 'chair', cells: [[1, 2]], occupiable: true },
    { type: 'bed', cells: [[0, 4], [0, 5]], occupiable: true },
    { type: 'cabinet', cells: [[2, 5]], occupiable: false },
    { type: 'tree', cells: [[2, 1]], occupiable: false },
    { type: 'shrub', cells: [[3, 3]], occupiable: false },
    { type: 'barrel', cells: [[3, 0]], occupiable: false },
    { type: 'plant', cells: [[4, 5]], occupiable: false },
    { type: 'rowboat', cells: [[5, 5]], occupiable: true },
  ],
  synonyms: { stoel: 'chair', bed: 'bed', struik: 'shrub', ton: 'barrel', roeiboot: 'rowboat', plant: 'plant', tafel: 'table', kast: 'cabinet' },
  suspects: [
    { name: 'Anna', gender: 'f', clue: 'Zat op een **stoel**.', constraints: [{ type: 'on', what: 'chair' }] },
    {
      name: 'Bram', gender: 'm', clue: 'Lag in een **bed**, ten noorden van **Anna**.', constraints: [
        { type: 'on', what: 'bed', text: 'Lag in een **bed**' },
        { type: 'dir', dir: 'north', person: 'Anna', text: 'ten noorden van **Anna**' },
      ],
    },
    {
      name: 'Cees', gender: 'm', clue: 'Was in de **Schuur**, in de **tweede kolom**.', constraints: [
        { type: 'in', region: 'Schuur', text: 'Was in de **Schuur**' },
        { type: 'col', n: 2, text: 'in de **tweede kolom**' },
      ],
    },
    {
      name: 'Daan', gender: 'm', clue: 'Stond **naast** een **struik**, in dezelfde **rij** als de **kast**.', constraints: [
        { type: 'beside', what: 'shrub', text: 'Stond **naast** een **struik**' },
        { type: 'sameRow', what: 'cabinet', text: 'in dezelfde **rij** als de **kast**' },
      ],
    },
    {
      name: 'Emma', gender: 'f', clue: 'Zat in de **roeiboot**. Niemand stond in de **Kas**.', constraints: [
        { type: 'on', what: 'rowboat', text: 'Zat in de **roeiboot**.' },
        { type: 'count', n: 0, test: { type: 'in', region: 'Kas' }, text: 'Niemand stond in de **Kas**.' },
      ],
    },
    // (as in the books: the victim comes last, has a name with a V, and was alone with the murderer)
    { name: 'Vera', gender: 'f', victim: true, clue: '**Het slachtoffer** Was alleen met haar moordenaar.', constraints: [] },
  ],
};

// ... and as the scanner shows it: with the colours of the things (the app itself draws this puzzle in the usual ones)
export const GENERAL_SCAN_EXAMPLE = {
  ...GENERAL_EXAMPLE,
  objectColors: {
    table: '#b98552', chair: '#c48a52', bed: '#7aa3c9', cabinet: '#a8763f', tree: '#6aa84f', shrub: '#7aa65a',
    barrel: '#a8763f', plant: ['#5c9b3a', '#c46a3a'], rowboat: '#b07a45',
  },
};

// what an example keeps: the puzzle as Claude should write it (no app bookkeeping, portraits or chapter rules,
// which the app adds itself)
const KEEP = ['format', 'title', 'intro', 'note', 'lang', 'rows', 'cols', 'regionMap', 'terrainMap', 'terrainKey', 'terrainColors',
  'terrainOccupiable', 'regions', 'unknownNames', 'synonyms', 'roles', 'rules', 'chapters', 'objects', 'objectColors', 'suspects'];
function exampleOf(puzzle) {
  const raw = foldObjectColors(puzzle);
  const out = {};
  for (const k of KEEP) if (raw[k] !== undefined) out[k] = JSON.parse(JSON.stringify(raw[k]));
  out.suspects = (out.suspects || []).map(({ portrait, portraitBox, ...s }) => s);
  return out;
}

// JSON as an example in the prompt: one level per line, short lists (coordinates, map rows) on one line, so it
// reads like the files and costs fewer tokens than one value per line
export function exampleText(raw) {
  const flat = (v) => typeof v !== 'object' || v === null || (Array.isArray(v) && v.every((x) => typeof x !== 'object' || x === null || (Array.isArray(x) && x.every((y) => typeof y !== 'object'))));
  const fmt = (v, ind) => {
    if (flat(v) || JSON.stringify(v).length < 90) return JSON.stringify(v);
    const pad = ' '.repeat(ind + 1);
    if (Array.isArray(v)) return `[\n${v.map((x) => pad + fmt(x, ind + 1)).join(',\n')}\n${' '.repeat(ind)}]`;
    return `{\n${Object.entries(v).map(([k, x]) => `${pad}${JSON.stringify(k)}: ${fmt(x, ind + 1)}`).join(',\n')}\n${' '.repeat(ind)}}`;
  };
  return fmt(raw, 0);
}

const MAX_SIZE = 6000; // (characters, as sent: about the old fixed example; a bigger puzzle teaches no more but costs more)
const sameSet = (a, b) => a.length === b.length && a.every((x) => b.includes(x));

// The example for a scan: { raw, from } with from = the id of the puzzle used, or 'general'.
// puzzles: every puzzle the app has (raw); chosen: the chapter ids the player picked (null/[] = "work it out");
// exclude: the puzzle being re-checked (never its own example); verified(raw) -> Promise<boolean> for a puzzle the
// player made (built-in ones are checked already).
export async function pickExample(puzzles, chosen, { exclude = null, verified = async () => false, tries = 3 } = {}) {
  if (chosen?.length) {
    const fits = (raw) => raw.id !== exclude && Array.isArray(raw.chapters) && raw.chapters.length
      && !raw.unknownTheme && Array.isArray(raw.suspects) && raw.suspects.length;
    const size = (raw) => exampleText(exampleOf(raw)).length;
    // exactly the chosen chapter(s) first; else a puzzle that has them all (and something more)
    const pools = [
      puzzles.filter((raw) => fits(raw) && sameSet(raw.chapters, chosen)),
      puzzles.filter((raw) => fits(raw) && !sameSet(raw.chapters, chosen) && chosen.every((c) => raw.chapters.includes(c))),
    ];
    for (const pool of pools) {
      // the smallest (it shows the chapter's things just as well): built-in ones first among equals (checked already)
      const list = pool.map((raw) => ({ raw, n: size(raw) })).filter((x) => x.n <= MAX_SIZE)
        .sort((a, b) => a.n - b.n || (b.raw.builtin ? 1 : 0) - (a.raw.builtin ? 1 : 0));
      let left = tries;
      for (const { raw } of list) {
        if (raw.builtin) return { raw: exampleOf(raw), from: raw.id };
        if (left-- <= 0) continue;
        if (await verified(raw)) return { raw: exampleOf(raw), from: raw.id };
      }
    }
  }
  return { raw: GENERAL_SCAN_EXAMPLE, from: 'general' };
}
