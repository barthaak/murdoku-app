// Sync of own puzzles, profiles, progress (per profile) and hidden example puzzles between devices through one private GitHub Gist.
// Every device does read → merge → write; per puzzle / per progress the newest change wins, deletions are kept as
// tombstones so they win over older copies. Settings (API key, token) are never synced.
import { loadSettings, exportState, importState, onLocalChange, activeProfile, LEGACY_PROFILE } from './storage.js';

const FILE = 'murdoku-sync.json';
const API = 'https://api.github.com';
const K_META = 'murdoku.sync.v1';

export function syncMeta() {
  try {
    return JSON.parse(localStorage.getItem(K_META)) || {};
  } catch {
    return {};
  }
}
function saveMeta(m) {
  localStorage.setItem(K_META, JSON.stringify({ ...syncMeta(), ...m }));
}

// Without a token of its own the hosted web app syncs through the site (functions/api/gh): the site adds the token
// it keeps as a secret. Known after hostCheck(): true when the site offers that.
let hostSync = false;
export function hostSyncs() {
  return hostSync;
}
export async function hostCheck() {
  if (window.Capacitor?.isNativePlatform?.()) return (hostSync = false); // (the apps: own token only)
  try {
    const r = await fetch('/api/gh/status', { cache: 'no-store', credentials: 'same-origin' });
    hostSync = r.ok && (await r.json()).ok === true;
  } catch {
    hostSync = false; // offline, or the login has expired (the answer is the login page, not JSON)
  }
  return hostSync;
}
export const syncAvailable = () => !!loadSettings().gistToken || hostSync;

// etag: answer 304 (null) when the resource did not change since; GitHub does not count those against the rate limit
async function gh(token, path, { method = 'GET', body, etag, meta } = {}) {
  // (a request that hangs, e.g. after the device woke up, would block every later sync: give up after 25 s)
  const ctl = new AbortController();
  const stop = setTimeout(() => ctl.abort(), 25000);
  let r;
  try {
    r = await fetch(token ? API + path : '/api/gh' + path, {
    signal: ctl.signal,
    method,
    cache: 'no-store',
    credentials: 'same-origin',
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(etag ? { 'If-None-Match': etag } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  } catch (err) {
    const e = new Error(err.name === 'AbortError' ? 'geen antwoord binnen 25 s' : `geen verbinding (${err.message})`);
    e.network = true;
    throw e;
  } finally {
    clearTimeout(stop);
  }
  if (meta) meta.etag = r.headers.get('ETag');
  if (r.status === 304) return null;
  if (!r.ok) {
    const msg = (await r.json().catch(() => ({}))).message || r.statusText;
    // GitHub's limits (too many requests or writes in a short time): wait as long as it asks, at least a minute
    if (r.status === 429 || (r.status === 403 && /rate limit/i.test(msg))) {
      const after = Number(r.headers.get('Retry-After')) || 0;
      const reset = Number(r.headers.get('X-RateLimit-Reset')) || 0;
      pauseUntil = Math.max(Date.now() + 60000, Date.now() + after * 1000, reset * 1000);
      const e = new Error(`GitHub vraagt even pauze (te veel verzoeken); opnieuw om ${new Date(pauseUntil).toLocaleTimeString()}`);
      e.status = r.status;
      throw e;
    }
    const e = new Error(`GitHub ${r.status}: ${msg}`);
    e.status = r.status;
    e.network = r.status >= 500; // (GitHub itself hiccuping: passes)
    throw e;
  }
  // (an answer that is no JSON: the Cloudflare login page after the login expired)
  if (r.status === 204) return null;
  try {
    return await r.json();
  } catch {
    throw new Error('geen geldig antwoord (is de inlog bij de website verlopen? herlaad de pagina)');
  }
}

async function findGist(token) {
  for (let page = 1; page <= 10; page++) {
    const list = await gh(token, `/gists?per_page=100&page=${page}`);
    const hit = list.find((g) => g.files && g.files[FILE]);
    if (hit) return hit.id;
    if (list.length < 100) break;
  }
  return null;
}

let pauseUntil = 0; // after hitting a GitHub limit: no requests before this time
// what this device wrote last and when: the same content is never written twice (right after a write GitHub can still
// answer with the copy from before it, which would look like a difference every time), and writes keep a gap, so
// playing fast never runs into GitHub's limit on writes (some hundreds per hour)
let lastWritten = { id: null, content: null, at: 0 };
const WRITE_GAP = 30000; // (while playing: at most two writes a minute; leaving the puzzle or the app writes at once)
let writeLater = null;
// the last read, so an unchanged gist costs one small "not modified" answer
let lastRead = null; // { id, etag, data }
async function readGist(token, id) {
  const meta = {};
  const known = lastRead?.id === id ? lastRead : null;
  const g = await gh(token, `/gists/${id}`, { etag: known?.etag, meta });
  if (!g && known) return known.data;
  const f = g?.files?.[FILE];
  if (!f) return null;
  // large files (scanned portraits) come back truncated: fetch the raw file instead
  const text = f.truncated ? await (await fetch(f.raw_url, { cache: 'no-store' })).text() : f.content;
  const data = text ? JSON.parse(text) : null;
  lastRead = meta.etag ? { id, etag: meta.etag, data } : null;
  return data;
}

const EMPTY = { puzzles: {}, chapters: {}, places: {}, profiles: {}, aliases: {}, progress: {}, recent: {}, deleted: {}, hidden: { ids: [], at: 0 } };
// Progress written before profiles existed (an older app version) has a plain puzzle id as key: that is Bart's.
const withProfile = (k) => (k.includes('/') ? k : `${LEGACY_PROFILE}/${k}`);
function clean(st) {
  const progress = {};
  for (const [k, v] of Object.entries(st?.progress || {})) {
    const key = withProfile(k);
    if (!progress[key] || (v.updatedAt || 0) > (progress[key].updatedAt || 0)) progress[key] = v;
  }
  const deleted = {};
  for (const [k, v] of Object.entries(st?.deleted || {})) {
    const key = k.startsWith('progress:') ? 'progress:' + withProfile(k.slice(9)) : k;
    deleted[key] = Math.max(deleted[key] || 0, v);
  }
  return {
    puzzles: st?.puzzles || {},
    chapters: st?.chapters || {},
    places: st?.places || {},
    profiles: st?.profiles || {},
    aliases: st?.aliases || {},
    progress,
    recent: st?.recent || {},
    deleted,
    hidden: { ids: st?.hidden?.ids || [], at: st?.hidden?.at || 0 },
  };
}

// Pure merge of two states (exported for tests).
export function merge(a, b) {
  a = clean(a);
  b = clean(b);
  const deleted = { ...a.deleted };
  for (const [k, v] of Object.entries(b.deleted)) deleted[k] = Math.max(deleted[k] || 0, v);
  const pick = (kind, A, B) => {
    const out = {};
    for (const id of new Set([...Object.keys(A), ...Object.keys(B)])) {
      const x = A[id];
      const y = B[id];
      const best = !x ? y : !y ? x : (y.updatedAt || 0) > (x.updatedAt || 0) ? y : x;
      if (best && (best.updatedAt || 0) > (deleted[`${kind}:${id}`] || 0)) out[id] = best;
    }
    return out;
  };
  return joinProfiles({
    puzzles: pick('puzzle', a.puzzles, b.puzzles),
    chapters: pick('chapter', a.chapters, b.chapters),
    places: pick('place', a.places, b.places),
    profiles: pick('profile', a.profiles, b.profiles),
    aliases: { ...a.aliases, ...b.aliases },
    progress: pick('progress', a.progress, b.progress),
    recent: mergeRecent(a.recent, b.recent),
    deleted,
    hidden: b.hidden.at > a.hidden.at ? b.hidden : a.hidden,
  });
}

// One player, one profile. Two devices that each made "Bart" before their sync was on have two profiles with that
// name (each with its own id). They are joined: the oldest one stays (the same choice on every device: oldest
// createdAt, then id), the other one's progress and recent list move to it, and `aliases` remembers the old id, so
// a device that still has it as its chosen profile follows (see activeProfile). Names count without case or spaces.
const nameKey = (n) => String(n || '').trim().toLowerCase();
function joinProfiles(st) {
  const aliases = { ...st.aliases };
  const groups = new Map();
  for (const p of Object.values(st.profiles)) {
    const k = nameKey(p.name);
    if (k) groups.set(k, [...(groups.get(k) || []), p]);
  }
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    list.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    for (const dup of list.slice(1)) aliases[dup.id] = list[0].id;
  }
  const to = (id) => {
    const seen = new Set();
    while (aliases[id] && aliases[id] !== id && !seen.has(id)) { seen.add(id); id = aliases[id]; }
    return id;
  };
  if (!Object.keys(aliases).length) return { ...st, aliases };
  const deleted = { ...st.deleted };
  const gone = (key, at) => { deleted[key] = Math.max(deleted[key] || 0, at || 0); };
  const profiles = {};
  for (const [id, p] of Object.entries(st.profiles)) {
    if (to(id) === id) profiles[id] = p;
    else gone(`profile:${id}`, p.updatedAt);
  }
  // "<profile>/<puzzle>" of an old id -> the same puzzle of the profile it joined
  const moved = (k) => {
    const i = k.indexOf('/');
    return i < 0 ? k : to(k.slice(0, i)) + k.slice(i);
  };
  const progress = {};
  for (const [k, v] of Object.entries(st.progress)) {
    const nk = moved(k);
    if (nk !== k) {
      gone(`progress:${k}`, v.updatedAt);
      if ((v.updatedAt || 0) <= (deleted[`progress:${nk}`] || 0)) continue;
    }
    if (!progress[nk] || (v.updatedAt || 0) > (progress[nk].updatedAt || 0)) progress[nk] = v;
  }
  const recent = {};
  for (const [k, v] of Object.entries(st.recent)) {
    const nk = moved(k);
    const r = { ...recent[nk] };
    for (const f of ['opened', 'hidden']) if (v[f] || r[f]) r[f] = Math.max(v[f] || 0, r[f] || 0);
    recent[nk] = r;
  }
  return { ...st, profiles, aliases, progress, recent, deleted };
}

// recently opened: per puzzle the latest open and the latest removal from the list
function mergeRecent(A, B) {
  const out = {};
  for (const k of new Set([...Object.keys(A), ...Object.keys(B)])) {
    const v = {};
    for (const f of ['opened', 'hidden']) {
      const t = Math.max(A[k]?.[f] || 0, B[k]?.[f] || 0);
      if (t) v[f] = t;
    }
    out[k] = v;
  }
  return out;
}

// key-order independent comparison
function canon(v) {
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(',')}}`;
  return JSON.stringify(v);
}
const same = (a, b) => canon(clean(a)) === canon(clean(b));

// what changed locally because of a pull: { puzzles: Set<id>, progress: Set<puzzle id> (of the active profile),
// profiles: bool, hidden: bool }
function diff(before, after) {
  const ids = (kind) => {
    const s = new Set();
    for (const id of new Set([...Object.keys(before[kind]), ...Object.keys(after[kind])])) {
      if (canon(before[kind][id]) !== canon(after[kind][id])) s.add(id);
    }
    return s;
  };
  const me = activeProfile()?.id + '/';
  const progress = new Set([...ids('progress')].filter((k) => k.startsWith(me)).map((k) => k.slice(me.length)));
  return { puzzles: ids('puzzles'), chapters: ids('chapters').size > 0, places: ids('places').size > 0, progress, profiles: ids('profiles').size > 0, hidden: canon(before.hidden) !== canon(after.hidden), state: after };
}

let onPulled = null;
let flushing = false; // the app goes away: write now, without waiting for the gap
async function once() {
  const token = hostSync ? '' : loadSettings().gistToken; // (the website: always through the site, which has the token)
  if (!token && !hostSync) return;
  if (Date.now() < pauseUntil) throw new Error(`GitHub vraagt even pauze (te veel verzoeken); opnieuw om ${new Date(pauseUntil).toLocaleTimeString()}`);
  let id = syncMeta().gistId || null;
  let remote = null;
  if (id) {
    try {
      remote = await readGist(token, id);
    } catch (e) {
      if (e.status !== 404) throw e;
      id = null; // gist removed, or another account's token
    }
  }
  if (!id) {
    id = await findGist(token);
    if (id) remote = await readGist(token, id);
  }
  const local = clean(exportState());
  const merged = merge(local, remote || EMPTY);
  if (!same(merged, local)) {
    importState(merged);
    onPulled?.(diff(local, merged));
  }
  const content = JSON.stringify({ app: 'murdoku-scanner', version: 2, ...merged });
  if (!id) {
    const g = await gh(token, '/gists', { method: 'POST', body: { description: 'Murdoku Scanner sync', public: false, files: { [FILE]: { content } } } });
    id = g.id;
    lastWritten = { id, content, at: Date.now() };
  } else if ((!remote || !same(merged, remote)) && !(lastWritten.id === id && lastWritten.content === content)) {
    const wait = lastWritten.at + WRITE_GAP - Date.now();
    if (wait > 0 && !flushing) {
      // too soon after the last write: write then (what came in was taken in already)
      if (!writeLater) writeLater = setTimeout(() => { writeLater = null; syncNow().catch(() => {}); }, wait);
    } else {
      await gh(token, `/gists/${id}`, { method: 'PATCH', body: { files: { [FILE]: { content } } } });
      lastWritten = { id, content, at: Date.now() };
      lastRead = null; // (the next read fetches it whole)
    }
  }
  saveMeta({ gistId: id, lastSync: Date.now(), error: null });
}

let running = null;
let again = false;
let failStreak = 0;
// listeners for the sync button: 'busy', 'ok' or 'error'
const stateFns = new Set();
export function onSyncState(fn) {
  stateFns.add(fn);
  return () => stateFns.delete(fn);
}
const tell = (s) => stateFns.forEach((fn) => fn(s));
export function syncNow() {
  if (running) {
    again = true;
    return running;
  }
  tell('busy');
  running = (async () => {
    try {
      do {
        again = false;
        await once();
      } while (again);
      failStreak = 0;
      tell('ok');
    } catch (e) {
      // every failure is kept with its time (settings show it); the sync button only turns red when it keeps failing
      // or GitHub asks for a pause, not for one missed connection (e.g. right after the device woke up)
      failStreak++;
      const log = [{ at: Date.now(), msg: e.message }, ...(syncMeta().errors || [])].slice(0, 5);
      saveMeta({ error: e.message, errorAt: Date.now(), errors: log });
      tell(e.network && failStreak < 3 ? 'retry' : 'error');
      throw e;
    } finally {
      running = null;
    }
  })();
  return running;
}

// Forget the gist link (e.g. after changing the token to another account).
export function resetSync() {
  localStorage.removeItem(K_META);
}

// Automatic sync: at start, shortly after local changes, when the app comes back and when it goes away, and every
// so many seconds while it is on screen (then mostly a "not modified" answer), to see changes from other devices.
const POLL_MS = 5000;
export function startAutoSync(pulled) {
  onPulled = pulled;
  let timer = null;
  const quiet = () => syncNow().catch((e) => console.warn('sync', e.message));
  onLocalChange(() => {
    if (!syncAvailable()) return;
    clearTimeout(timer);
    timer = setTimeout(() => { timer = null; quiet(); }, 1500);
  });
  setInterval(() => {
    if (syncAvailable() && !document.hidden && navigator.onLine !== false && !running && !timer && Date.now() >= pauseUntil) quiet();
  }, POLL_MS);
  window.addEventListener('online', () => { if (syncAvailable()) quiet(); });
  // leaving a puzzle (back to the home screen, another puzzle): what waits for the gap between writes goes now
  window.addEventListener('hashchange', () => {
    if (!writeLater || !syncAvailable()) return;
    clearTimeout(writeLater); writeLater = null;
    flushing = true;
    syncNow().catch((e) => console.warn('sync', e.message)).finally(() => { flushing = false; });
  });
  document.addEventListener('visibilitychange', () => {
    if (!syncAvailable()) return;
    if (document.hidden) {
      if (timer || writeLater) {
        clearTimeout(timer); timer = null;
        clearTimeout(writeLater); writeLater = null;
        flushing = true;
        syncNow().catch((e) => console.warn('sync', e.message)).finally(() => { flushing = false; });
      }
    } else quiet();
  });
  // the website asks the site first (it syncs through the site when that is set up); the apps use their own token
  hostCheck().then((ok) => { if (ok || loadSettings().gistToken) quiet(); else tell('none'); });
}
