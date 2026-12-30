// The app: which screen is shown, what a sync changes on it, and starting up.
import { normalizePuzzle } from './model.js';
import { mountGame } from './game.js';
import { mountEditor } from './editor.js';
import { setBookChapters } from './chapters.js';
import { t } from './i18n.js';
import { toast } from './ui.js';
import { noTapZoom } from './no-zoom.js';
import {
  saveSettings, saveUserPuzzle, loadBuiltinPuzzles, loadBookChapters, markOpened, clearPlacement, activeProfile,
  setActiveProfile, profileChosen, deviceHasProgress,
} from './storage.js';
import { startAutoSync } from './sync.js';
import { GENERAL_EXAMPLE } from './scan-example.js';
import { root, settings, applySettings, setBuiltins, findPuzzle, chapterList } from './state.js';
import { navDepth, trackDepth, onRoute, route, go, refresh } from './nav.js';
import { showHome, syncHome } from './home.js';
import { showScan, takeScanMessage, aiCheck, takeSharedPhotos } from './scan-screen.js';
import { movePuzzles, pickChapters, showChapters } from './chapter-screens.js';
import { openProfiles, redrawProfiles } from './settings-dialogs.js';

noTapZoom(); // iPhone/iPad (Safari or the home-screen app): tapping never zooms in
let current = null; // mounted view with destroy()

function unmount() {
  current?.destroy?.();
  current = null;
  window.scrollTo(0, 0);
}

// Called by the Android app on the phone's back button. Returns 'exit' to let Android leave the app.
window.murdokuBack = () => {
  const open = [...document.querySelectorAll('.modal-back')].pop();
  if (open) { (open.querySelector('.x[data-close]') || open.querySelector('[data-close]'))?.click(); return 'handled'; }
  const [, view] = location.hash.split('/');
  if (current?.back?.()) return 'handled'; // the page handled it itself (home: end the selection)
  if (!view) return 'exit';
  current?.beforeBack?.();
  if (navDepth > 0) history.back();
  else location.replace('#/'); // opened straight on this page: back goes home
  return 'handled';
};

function showRoute() {
  trackDepth();
  const [, view, id] = location.hash.split('/');
  unmount();
  if (view === 'play' && findPuzzle(decodeURIComponent(id))) return showGame(decodeURIComponent(id));
  if (view === 'edit' && findPuzzle(decodeURIComponent(id))) return showEditor(decodeURIComponent(id));
  if (view === 'scan') return showScan();
  if (view === 'chapters') return showChapters();
  current = showHome();
}
onRoute(showRoute);

// ---------------- game / editor ----------------
function showGame(id) {
  markOpened(id);
  const p = normalizePuzzle(findPuzzle(id));
  current = mountGame(root, p, {
    settings,
    onBack: () => { saveSettings(settings); go('#/'); },
    onEdit: () => go(`#/edit/${encodeURIComponent(id)}`),
    onAiCheck: () => aiCheck(id, findPuzzle(id), () => { unmount(); showGame(id); }),
    onSolved: () => saveSettings(settings),
    chapters: chapterList(),
    // the chapter folder, shown in the header: tap to move the puzzle
    onChapter: async () => {
      const chosen = await pickChapters({ selected: p.chapters || [] });
      if (!chosen || chosen === 'auto') return;
      movePuzzles([id], chosen);
      unmount();
      showGame(id);
    },
  });
  saveSettings(settings);
}

function showEditor(id, initialMessage) {
  markOpened(id);
  const raw = findPuzzle(id);
  current = mountEditor(root, raw, {
    initialMessage: initialMessage || takeScanMessage(id),
    chapters: chapterList(),
    pickChapters: async (selected) => {
      const ids = await pickChapters({ selected, okLabel: t('ok') });
      return ids && ids !== 'auto' ? { ids, chapters: chapterList() } : null;
    },
    onBack: () => go('#/'),
    // the saved puzzle itself now says which chapters it belongs to
    onSave: (cp) => { const { builtin, overridesBuiltin, ...rest } = cp; void builtin; void overridesBuiltin; saveUserPuzzle({ ...rest, id }); clearPlacement(id); },
    onPlay: () => go(`#/play/${encodeURIComponent(id)}`),
    onAiCheck: (cp) => aiCheck(id, cp, () => { unmount(); showEditor(id); }),
  });
}

// ---------------- sync ----------------
// Newer data arrived from another device: refresh what is on screen (never the editor, to keep unsaved edits).
function onPulled(d) {
  if (d.profiles) redrawProfiles();
  settings.hiddenBuiltins = d.state.hidden.ids;
  settings.hiddenAt = d.state.hidden.at;
  const [, view, id] = location.hash.split('/');
  const pid = id && decodeURIComponent(id);
  if (!view) return syncHome(d.puzzles.size > 0 || d.chapters);
  if (view === 'play' && (d.puzzles.has(pid) || d.progress.has(pid))) {
    // (the page, the cards and the selected person stay as the player has them)
    const boxes = ['.cards', '.g-suspects', '.g-main', '.g-note'];
    const was = boxes.map((s) => { const x = root.querySelector(s); return x && [x.scrollLeft, x.scrollTop]; });
    const chosen = current?.selected?.();
    current?.supersede?.();
    refresh();
    if (chosen != null) current?.select?.(chosen);
    boxes.forEach((s, i) => { const x = root.querySelector(s); if (x && was[i]) [x.scrollLeft, x.scrollTop] = was[i]; });
    toast('⟳ ' + t('syncUpdated'));
  }
}

// ---------------- boot ----------------
async function boot() {
  applySettings();
  // the puzzles and chapters of the book live apart from the app's code (puzzles/: index.json, the puzzles,
  // chapters.json). Without them the app still works: it shows a made-up example puzzle to try, and scanning or
  // entering puzzles works as always.
  const [book, chapters] = await Promise.all([loadBuiltinPuzzles(), loadBookChapters()]);
  setBookChapters(chapters);
  setBuiltins(book.length ? book : [{ ...JSON.parse(JSON.stringify(GENERAL_EXAMPLE)), id: 'voorbeeld-buitenhuis', builtin: true }]);
  window.addEventListener('hashchange', route);
  route();
  takeSharedPhotos(); // the app opened by sharing photos to it
  startAutoSync(onPulled);
  // a new device: first ask who is playing (a device that was played on already keeps its profile, unasked)
  if (!profileChosen()) {
    if (deviceHasProgress()) setActiveProfile(activeProfile()?.id || 'bart');
    else openProfiles({ first: true });
  }
  if ('serviceWorker' in navigator && location.protocol.startsWith('http') && !/^(localhost|127\.)/.test(location.hostname)) {
    navigator.serviceWorker.register('sw.js').catch((e) => console.warn('sw', e));
  }
}
boot();
