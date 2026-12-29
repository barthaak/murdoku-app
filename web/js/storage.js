import { carpetsToTerrain } from './model.js';
// Local persistence (localStorage). Puzzles, profiles and progress can additionally be synced (sync.js);
// settings (API key, tokens) and the chosen profile never leave the device.
// Puzzles are shared by everyone; progress is per profile, under the key "<profile>/<puzzle>".
const K_PUZZLES = 'murdoku.puzzles.v1';
const K_SETTINGS = 'murdoku.settings.v1';
const K_PROGRESS_V1 = 'murdoku.progress.v1.'; // before profiles: one progress per puzzle (now Bart's)
const K_PROGRESS = 'murdoku.progress.v2.';
const K_PROFILES = 'murdoku.profiles.v1';
// book chapters: scanned ones, and the on/off switch of every chapter ({ id: chapter | {id, off} })
const K_CHAPTERS = 'murdoku.chapters.v1';
const K_ACTIVE = 'murdoku.profile.active';
// profiles joined by the sync (the same name made on two devices): { old id: id it joined } (see sync.js joinProfiles)
const K_ALIASES = 'murdoku.profileAliases.v1';
// chapter folder of a puzzle, chosen by the user ({ puzzleId: { chapters: [ids], updatedAt } }); also for built-in
// puzzles, which can't be changed themselves (an override copy would stop them from getting fixes)
const K_PLACES = 'murdoku.places.v1';
const K_RECENT = 'murdoku.recent.v1.'; // old: per profile, per device, newest first (migrated to K_RECENT2)
const K_RECENT2 = 'murdoku.recent.v2'; // synced, see loadRecent
// tombstones for sync: { 'puzzle:<id>' | 'progress:<profile>/<puzzle>' | 'profile:<id>': deletedAt }
const K_DELETED = 'murdoku.deleted.v1';

// Progress from before profiles existed (only on the very first installs) goes to this profile. Fixed ids and
// times, so every such device creates the very same ones and the sync never doubles them. A new install starts
// without profiles: the first screen asks who is playing and the player adds their own.
export const LEGACY_PROFILE = 'bart';
const SEED_PROFILES = { bart: { id: 'bart', name: 'Bart', createdAt: 1, updatedAt: 1 }, marjo: { id: 'marjo', name: 'Marjo', createdAt: 2, updatedAt: 2 } };

// Change notifications for the sync (muted while sync itself writes).
const listeners = new Set();
let muted = false;
export function onLocalChange(fn) {
  listeners.add(fn);
}
export function notifyChange() {
  if (!muted) for (const fn of listeners) fn();
}
function tomb(key, on) {
  const d = read(K_DELETED, {});
  if (on) d[key] = Date.now();
  else if (!(key in d)) return;
  else delete d[key];
  write(K_DELETED, d);
}

const DEFAULT_SETTINGS = {
  lang: 'nl',
  dark: false,
  autoX: true,
  preventX: true,
  showTimer: true,
  apiKey: '',
  model: 'claude-opus-5-5',
  tutorialSeen: false,
  scanEffort: 'medium',
  gistToken: '',
};

function read(key, fallback) {
  try {
    const v = localStorage.getItem(key);
    return v ? JSON.parse(v) : fallback;
  } catch {
    return fallback;
  }
}
function write(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

export function loadSettings() {
  return { ...DEFAULT_SETTINGS, ...read(K_SETTINGS, {}) };
}
export function saveSettings(s) {
  write(K_SETTINGS, s);
}

// user puzzles: { id: compactPuzzle }
// ---------------- profiles ----------------
function allKeys() {
  const out = [];
  for (let i = 0; i < localStorage.length; i++) out.push(localStorage.key(i));
  return out;
}
// once per device: move the progress from before profiles (if any) to the legacy profile
function migrateProfiles() {
  if (localStorage.getItem(K_PROFILES) !== null) return;
  let legacy = false;
  for (const k of allKeys()) {
    if (!k.startsWith(K_PROGRESS_V1)) continue;
    legacy = true;
    const id = k.slice(K_PROGRESS_V1.length);
    // "profile/puzzle" here was pulled from a newer device by the old app version: keep its profile
    const key = id.includes('/') ? id : LEGACY_PROFILE + '/' + id;
    if (localStorage.getItem(K_PROGRESS + key) === null) localStorage.setItem(K_PROGRESS + key, localStorage.getItem(k));
    localStorage.removeItem(k);
  }
  const d = read(K_DELETED, {});
  for (const k of Object.keys(d)) {
    if (k.startsWith('progress:') && !k.includes('/')) {
      d[`progress:${LEGACY_PROFILE}/${k.slice(9)}`] = d[k];
      delete d[k];
    }
  }
  write(K_DELETED, d);
  write(K_PROFILES, legacy ? SEED_PROFILES : {});
}
migrateProfiles();
migrateRecent();

// { id: { id, name, createdAt, updatedAt } }
function loadProfiles() {
  return read(K_PROFILES, {});
}
export function profileList() {
  return Object.values(loadProfiles()).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
}
// the profile used on this device (falls back to the first one when it was removed elsewhere)
export function activeProfile() {
  const all = loadProfiles();
  const id = resolveProfile(localStorage.getItem(K_ACTIVE));
  return all[id] || profileList()[0] || null;
}
// the profile an id stands for now: itself, or the one it was joined with
function resolveProfile(id) {
  const aliases = read(K_ALIASES, {});
  const seen = new Set();
  while (id && aliases[id] && aliases[id] !== id && !seen.has(id)) { seen.add(id); id = aliases[id]; }
  return id;
}
// Recently opened puzzles, per profile and synced: { "<profile>/<puzzle id>": { opened, hidden } } (times in ms).
// "hidden" is when it was taken out of the list by hand; opening it again, or new moves after that, bring it back.
const recentKey = (puzzleId) => (activeProfile()?.id || LEGACY_PROFILE) + '/' + puzzleId;
function loadRecent() {
  return read(K_RECENT2, {});
}
function migrateRecent() {
  // the old per-device lists (newest first) keep their order, but lose to every open that has a real time
  const all = read(K_RECENT2, null);
  if (all) return;
  const out = {};
  for (const k of allKeys()) {
    if (!k.startsWith(K_RECENT) || k.endsWith('.hidden')) continue;
    const prof = k.slice(K_RECENT.length);
    let ids = [];
    try { ids = JSON.parse(localStorage.getItem(k) || '[]'); } catch { ids = []; }
    ids.forEach((id, i) => { out[prof + '/' + id] = { opened: 1000 - i }; });
    let hid = {};
    try { hid = JSON.parse(localStorage.getItem(k + '.hidden') || '{}'); } catch { hid = {}; }
    for (const [id, at] of Object.entries(hid)) out[prof + '/' + id] = { ...out[prof + '/' + id], hidden: at };
  }
  write(K_RECENT2, out);
}
export function markOpened(puzzleId) {
  const all = loadRecent();
  all[recentKey(puzzleId)] = { ...all[recentKey(puzzleId)], opened: Date.now() };
  write(K_RECENT2, all);
  notifyChange();
}
// { puzzle id: { opened, hidden } } of the active profile
export function recentOf() {
  const me = (activeProfile()?.id || LEGACY_PROFILE) + '/';
  const out = {};
  for (const [k, v] of Object.entries(loadRecent())) if (k.startsWith(me)) out[k.slice(me.length)] = v;
  return out;
}
export function removeFromRecent(puzzleId) {
  const all = loadRecent();
  all[recentKey(puzzleId)] = { ...all[recentKey(puzzleId)], hidden: Date.now() };
  write(K_RECENT2, all);
  notifyChange();
}
export function setActiveProfile(id) {
  localStorage.setItem(K_ACTIVE, id);
}
// whether a profile was ever chosen on this device (a new browser or app has none yet)
export function profileChosen() {
  return !!localStorage.getItem(K_ACTIVE);
}
// whether anything was played on this device yet (progress of any profile, also from before profiles existed)
export function deviceHasProgress() {
  return allKeys().some((k) => k.startsWith(K_PROGRESS) || k.startsWith(K_PROGRESS_V1));
}
export function saveProfile(pr) {
  const all = loadProfiles();
  const now = Date.now();
  all[pr.id] = { ...pr, createdAt: pr.createdAt || now, updatedAt: now };
  write(K_PROFILES, all);
  tomb('profile:' + pr.id, false);
  notifyChange();
  return all[pr.id];
}
export function newProfile(name) {
  const id = 'p-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  return saveProfile({ id, name });
}
export function deleteProfile(id) {
  const all = loadProfiles();
  delete all[id];
  write(K_PROFILES, all);
  tomb('profile:' + id, true);
  for (const k of allKeys()) {
    if (k.startsWith(K_PROGRESS + id + '/')) {
      localStorage.removeItem(k);
      tomb('progress:' + k.slice(K_PROGRESS.length), true);
    }
  }
  notifyChange();
}
const progKey = (puzzleId) => `${activeProfile()?.id || LEGACY_PROFILE}/${puzzleId}`;

// ---------------- chapters ----------------
export function loadUserChapters() {
  return read(K_CHAPTERS, {});
}
export function saveUserChapter(c) {
  const all = loadUserChapters();
  all[c.id] = { ...c, updatedAt: Date.now() };
  write(K_CHAPTERS, all);
  tomb('chapter:' + c.id, false);
  notifyChange();
}
export function deleteUserChapter(id) {
  const all = loadUserChapters();
  delete all[id];
  write(K_CHAPTERS, all);
  tomb('chapter:' + id, true);
  notifyChange();
}

// ---------------- chapter folders of puzzles ----------------
export function loadPlacements() {
  return read(K_PLACES, {});
}
export function setPlacement(puzzleId, chapters) {
  const all = loadPlacements();
  all[puzzleId] = { chapters: [...new Set(chapters)], updatedAt: Date.now() };
  write(K_PLACES, all);
  tomb('place:' + puzzleId, false);
  notifyChange();
}
// the puzzle itself now says where it belongs (saved from the editor)
export function clearPlacement(puzzleId) {
  const all = loadPlacements();
  if (!all[puzzleId]) return;
  delete all[puzzleId];
  write(K_PLACES, all);
  tomb('place:' + puzzleId, true);
  notifyChange();
}

// ---------------- puzzles ----------------
export function loadUserPuzzles() {
  return read(K_PUZZLES, {});
}
export function saveUserPuzzle(p) {
  const all = loadUserPuzzles();
  all[p.id] = { ...p, updatedAt: Date.now() };
  // rugs are ground, not objects; no terrain where there is no square (older edits could leave some outside the board)
  const q = carpetsToTerrain(all[p.id]);
  if (Array.isArray(q.terrainMap) && Array.isArray(q.regionMap))
    q.terrainMap = q.terrainMap.map((row, r) => [...row].map((ch, c) => (q.regionMap[r]?.[c] === '.' ? '.' : ch)).join(''));
  write(K_PUZZLES, all);
  tomb('puzzle:' + p.id, false);
  notifyChange();
}
export function deleteUserPuzzle(id) {
  const all = loadUserPuzzles();
  delete all[id];
  write(K_PUZZLES, all);
  tomb('puzzle:' + id, true);
  for (const k of allKeys()) {
    if (k.startsWith(K_PROGRESS) && k.endsWith('/' + id)) {
      localStorage.removeItem(k);
      tomb('progress:' + k.slice(K_PROGRESS.length), true);
    }
  }
  deleteScanImages(id).catch(() => {});
  notifyChange();
}

let revised = 0; // from index.json, see isOutdatedCopy
export async function loadBuiltinPuzzles() {
  try {
    const idx = await (await fetch('puzzles/index.json', { cache: 'no-cache' })).json();
    revised = Number(idx.revised) || 0;
    // all at once (not one after another): with a login in front of the site every request has its own wait
    const out = await Promise.all(idx.puzzles.map(async (f) => {
      try {
        const p = await (await fetch(`puzzles/${f}`)).json();
        p.builtin = true;
        return p;
      } catch (e) {
        console.warn('puzzle not loaded', f, e);
        return null;
      }
    }));
    return out.filter(Boolean);
  } catch (e) {
    console.warn('builtin puzzles not loaded', e);
    return [];
  }
}

// An own copy of a bundled puzzle (made by editing it) hides the bundled one, also every later correction and the
// colours and drawings of the book. index.json can say `revised` (ms): all its puzzles were checked against the book
// then, so an own copy from before that has nothing left to add and the bundled puzzle is shown again. The copy itself
// stays stored, and an edit made after that date wins as always. Never when the areas or the suspects differ: the
// progress belongs to those.
export function isOutdatedCopy(own, bundled) {
  const names = (p) => JSON.stringify((p.suspects || []).map((s) => s.name));
  return !!bundled && (own.updatedAt || 0) < revised
    && layoutSig(own) === layoutSig(bundled) && names(own) === names(bundled);
}

// The book's chapters and general rules (see chapters.js), or null when there are none.
export async function loadBookChapters() {
  try {
    const res = await fetch('puzzles/chapters.json', { cache: 'no-cache' });
    return res.ok ? await res.json() : null;
  } catch (e) {
    console.warn('chapters not loaded', e);
    return null;
  }
}

// progress of the active profile
export function loadProgress(id) {
  return read(K_PROGRESS + progKey(id), null);
}

// Fingerprint of what progress depends on: grid size, areas and the number of suspects. Other edits (clues,
// objects, names) keep everyone's progress; a change here makes all profiles' progress on that puzzle stale.
export function layoutSig(p) {
  const map = p.regionMap || [];
  const text = JSON.stringify([p.rows || map.length, p.cols || (map[0] || '').length, map, (p.suspects || []).length]);
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return h.toString(36);
}
// Is this progress made on an older layout of the puzzle? (progress from before fingerprints: check that it fits)
export function isStale(prog, p) {
  if (!prog) return false;
  if (prog.sig) return prog.sig !== layoutSig(p);
  const map = p.regionMap || [];
  const rows = p.rows || map.length;
  const cols = p.cols || (map[0] || '').length;
  return !Array.isArray(prog.placed) || prog.placed.length !== (p.suspects || []).length
    || prog.placed.some((q) => q && (q[0] >= rows || q[1] >= cols));
}
// progress of the active profile, or null when the puzzle was changed under it
export function currentProgress(p) {
  const prog = loadProgress(p.id);
  return isStale(prog, p) ? null : prog;
}
// "started": the player gave the first input on this puzzle (a person, a cross, a note, a name for an unknown area…).
// The clock only runs from then on. Erasing everything keeps it started (and the time keeps counting); only a reset
// ("start over") makes it unstarted again. Progress from before this flag counts as started when it holds any input.
export function hasStarted(prog) {
  if (!prog) return false;
  if (prog.started) return true;
  return (prog.placed || []).some(Boolean) || (prog.xManual || []).length > 0
    || Object.values(prog.xAuto || {}).some((v) => v && v.length) || Object.values(prog.notes || {}).some((v) => v && v.length)
    || Object.keys(prog.names || {}).length > 0;
}
// "busy" (shown on the home page): started and not solved yet
export const isBusy = (prog) => !!prog && !prog.solved && hasStarted(prog);
// updatedAt only moves on real moves, not on timer ticks, so a running clock never beats a move made elsewhere
// (the layout fingerprint `sig` is bookkeeping, not a move either)
const moves = (prog) => JSON.stringify({ ...prog, elapsed: undefined, updatedAt: undefined, sig: undefined });
export function saveProgress(id, prog) {
  const key = progKey(id);
  const old = read(K_PROGRESS + key, null);
  const moved = !old || moves(old) !== moves(prog);
  prog.updatedAt = moved ? Date.now() : old.updatedAt || 0;
  write(K_PROGRESS + key, prog);
  if (moved) {
    tomb('progress:' + key, false);
    notifyChange();
  }
}
// Undo history of a puzzle: kept on this device only (never synced), for the few puzzles played last, so undo still
// works after the puzzle or the app was closed. Only for the progress it was made on (see game.js).
const K_UNDO = 'murdoku.undo.v1.';
const K_UNDO_INDEX = 'murdoku.undo.index.v1';
const UNDO_PUZZLES = 4;
export function loadUndo(id) {
  return read(K_UNDO + progKey(id), null);
}
export function saveUndo(id, data) {
  const k = K_UNDO + progKey(id);
  const index = [k, ...read(K_UNDO_INDEX, []).filter((x) => x !== k)];
  for (const old of index.splice(UNDO_PUZZLES)) localStorage.removeItem(old);
  write(K_UNDO_INDEX, index);
  const text = JSON.stringify(data);
  try {
    localStorage.setItem(k, text);
  } catch {
    // storage full: the undo history of other puzzles goes first, then this one is only kept in memory
    for (const old of index.slice(1)) localStorage.removeItem(old);
    write(K_UNDO_INDEX, [k]);
    try { localStorage.setItem(k, text); } catch { localStorage.removeItem(k); }
  }
}
export function clearUndo(id) {
  localStorage.removeItem(K_UNDO + progKey(id));
}
export function clearProgress(id) {
  const key = progKey(id);
  localStorage.removeItem(K_PROGRESS + key);
  tomb('progress:' + key, true);
  notifyChange();
}

// Everything that is synced, as one object.
export function exportState() {
  const progress = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k.startsWith(K_PROGRESS)) {
      const v = read(k, null);
      if (v) progress[k.slice(K_PROGRESS.length)] = v;
    }
  }
  const s = loadSettings();
  return {
    puzzles: loadUserPuzzles(),
    chapters: loadUserChapters(),
    places: loadPlacements(),
    profiles: loadProfiles(),
    aliases: read(K_ALIASES, {}),
    progress,
    recent: loadRecent(),
    deleted: read(K_DELETED, {}),
    hidden: { ids: s.hiddenBuiltins || [], at: s.hiddenAt || 0 },
  };
}
export function importState(st) {
  muted = true;
  try {
    write(K_PUZZLES, st.puzzles);
    write(K_CHAPTERS, st.chapters || {});
    write(K_PLACES, st.places || {});
    write(K_PROFILES, st.profiles);
    write(K_ALIASES, st.aliases || {});
    // this device chose a profile that was joined with another one: it plays on as that one
    const active = localStorage.getItem(K_ACTIVE);
    if (active && resolveProfile(active) !== active) localStorage.setItem(K_ACTIVE, resolveProfile(active));
    const keep = new Set(Object.keys(st.progress).map((id) => K_PROGRESS + id));
    for (const k of allKeys()) if (k.startsWith(K_PROGRESS) && !keep.has(k)) localStorage.removeItem(k);
    for (const [id, v] of Object.entries(st.progress)) write(K_PROGRESS + id, v);
    write(K_RECENT2, st.recent || {});
    write(K_DELETED, st.deleted);
    const s = loadSettings();
    s.hiddenBuiltins = st.hidden.ids;
    s.hiddenAt = st.hidden.at;
    saveSettings(s);
  } finally {
    muted = false;
  }
}

export function newId(title) {
  const slug = String(title || 'puzzel').toLowerCase().normalize('NFD').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
  return `${slug || 'puzzel'}-${Date.now().toString(36)}`;
}

// Scan photos (JPEG data URLs) per puzzle, in IndexedDB (too big for localStorage). Used for the AI re-check.
function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('murdoku', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('scans');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function scanStore(mode, fn) {
  const db = await idb();
  return new Promise((res, rej) => {
    const tx = db.transaction('scans', mode);
    const req = fn(tx.objectStore('scans'));
    tx.oncomplete = () => res(req?.result);
    tx.onerror = () => rej(tx.error);
  });
}
export function saveScanImages(id, dataUrls) {
  return scanStore('readwrite', (st) => st.put(dataUrls, id));
}
export async function loadScanImages(id) {
  try {
    return (await scanStore('readonly', (st) => st.get(id))) || [];
  } catch {
    return [];
  }
}
function deleteScanImages(id) {
  return scanStore('readwrite', (st) => st.delete(id));
}
