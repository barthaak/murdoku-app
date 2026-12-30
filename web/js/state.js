// What every screen shares: the settings, the page element, and the puzzles and chapters as they are now.
import { normalizePuzzle } from './model.js';
import { allChapters, applyChapters } from './chapters.js';
import { setLang } from './i18n.js';
import { loadSettings, saveSettings, loadUserPuzzles, isOutdatedCopy, loadUserChapters, loadPlacements } from './storage.js';
import { pickExample } from './scan-example.js';
import { analyseAsync } from './analysis.js';

export const root = document.getElementById('app');
export const settings = loadSettings();
let builtins = [];
export const setBuiltins = (list) => { builtins = list; };

export function applySettings() {
  setLang(settings.lang);
  document.body.classList.toggle('dark', !!settings.dark);
  saveSettings(settings);
}

export function allPuzzles() {
  const user = loadUserPuzzles();
  const map = new Map();
  const hidden = new Set(settings.hiddenBuiltins || []);
  for (const b of builtins) if (!hidden.has(b.id)) map.set(b.id, b);
  for (const u of Object.values(user)) {
    const bundled = builtins.find((b) => b.id === u.id);
    if (map.has(u.id) && isOutdatedCopy(u, bundled)) continue;
    map.set(u.id, { ...u, builtin: false, overridesBuiltin: !!bundled });
  }
  // the chapter folder the user moved a puzzle to (its rules come with it)
  const places = loadPlacements();
  for (const [id, pl] of Object.entries(places)) if (map.has(id)) map.set(id, { ...map.get(id), chapters: pl.chapters });
  return [...map.values()];
}
export const chapterList = () => allChapters(Object.values(loadUserChapters()));
// a puzzle always gets the current version of its chapters' rules (a chapter may have been rescanned since)
export const findPuzzle = (id) => {
  const raw = allPuzzles().find((x) => x.id === id);
  return raw && raw.chapters?.length ? applyChapters(JSON.parse(JSON.stringify(raw)), chapterList(), { keepUnknown: true }) : raw;
};

// The worked example a scan shows Claude (see scan-example.js): a checked puzzle of the chosen chapter(s), else the
// general one. A puzzle the player scanned counts once it loads and has exactly one solution.
export async function scanExample(chosen, exclude = null) {
  const verified = async (raw) => {
    const q = normalizePuzzle(applyChapters(JSON.parse(JSON.stringify(raw)), chapterList(), { keepUnknown: true }));
    if (q._errors.length) return false;
    const a = await Promise.race([analyseAsync(q), new Promise((r) => setTimeout(() => r(null), 8000))]);
    return !!a?.uniquePositions;
  };
  try {
    return (await pickExample(allPuzzles(), chosen, { exclude, verified })).raw;
  } catch (e) {
    console.warn('scan example', e);
    return null; // (the scanner then uses the general example)
  }
}
