// Runs the solver off the main thread (Web Worker) so opening or editing a big puzzle never freezes the UI.
import { analyse, diagnose } from './solver.js';
import { nextHint } from './explain.js';

const plainOf = (p) => {
  const { cells, _errors, ...plain } = p;
  void cells; void _errors;
  return JSON.parse(JSON.stringify(plain));
};

function startWorker() {
  try {
    return new Worker(new URL('./solve-worker.js', import.meta.url), { type: 'module' });
  } catch {
    return null;
  }
}

export function analyseAsync(p) {
  return new Promise((resolve) => {
    const worker = startWorker();
    const local = () => { worker?.terminate(); resolve(analyse(p)); };
    if (!worker) { setTimeout(local, 0); return; }
    worker.onmessage = (e) => { worker.terminate(); resolve(e.data); };
    worker.onerror = (e) => { e.preventDefault?.(); local(); };
    worker.postMessage({ puzzle: plainOf(p), why: false });
  });
}

// The next explaining hint (can take a moment on big puzzles, so off the main thread too). The worker stays for the
// next hint of the same puzzle: what it worked out about the board is still there then, which saves about half the time.
const HINT_IDLE_MS = 180000;
let hintWorker = null; // { worker, key, busy, timer }
const dropHintWorker = (h) => { clearTimeout(h.timer); h.worker.terminate(); if (hintWorker === h) hintWorker = null; };
export function hintAsync(p, placed, sol, known, truth, marks) {
  return new Promise((resolve) => {
    const puzzle = plainOf(p);
    const key = JSON.stringify(puzzle);
    if (hintWorker && (hintWorker.busy || hintWorker.key !== key)) {
      if (hintWorker.busy) hintWorker = null; // (it goes away by itself when its answer is there)
      else dropHintWorker(hintWorker);
    }
    let h = hintWorker;
    if (!h) {
      const worker = startWorker();
      if (!worker) { setTimeout(() => resolve(nextHint(p, placed, sol, known, truth, marks)), 0); return; }
      h = hintWorker = { worker, key };
    }
    clearTimeout(h.timer);
    h.busy = true;
    h.worker.onmessage = (e) => {
      h.busy = false;
      if (hintWorker === h) h.timer = setTimeout(() => dropHintWorker(h), HINT_IDLE_MS);
      else dropHintWorker(h);
      resolve(e.data.hint);
    };
    h.worker.onerror = (e) => { e.preventDefault?.(); dropHintWorker(h); resolve(nextHint(p, placed, sol, known, truth, marks)); };
    h.worker.postMessage({ puzzle, puzzleKey: key, hint: { placed, sol, known, truth, marks } });
  });
}

// Editor check: resolves with the analysis as soon as it is known; onWhy(lines) follows later with the diagnosis
// (only when there is not exactly one solution). Starting a new check cancels the running one (it resolves null),
// so a burst of edits never queues up solver work.
const CHECK_MS = 60000;
let cancelRunning = null;
export function checkAsync(p, onWhy) {
  cancelRunning?.();
  return new Promise((resolve) => {
    const worker = startWorker();
    let cancelled = false;
    // a check never runs forever: after CHECK_MS it stops and says so (resolves { timedOut: true })
    let timer = null;
    const done = () => { clearTimeout(timer); if (cancelRunning === cancel) cancelRunning = null; worker?.terminate(); };
    const cancel = () => { cancelled = true; done(); resolve(null); };
    cancelRunning = cancel;
    const local = () => {
      done();
      const a = analyse(p);
      resolve(a);
      if (!a.uniquePositions) setTimeout(() => { if (!cancelled) onWhy?.(diagnose(p)); }, 0);
    };
    if (!worker) { setTimeout(local, 0); return; }
    let got = null;
    timer = setTimeout(() => { done(); if (!got) resolve({ timedOut: true }); }, CHECK_MS);
    worker.onmessage = (e) => {
      if (!got) {
        got = e.data;
        resolve(got);
        if (got.uniquePositions) done();
      } else {
        done();
        onWhy?.(e.data.why);
      }
    };
    worker.onerror = (e) => { e.preventDefault?.(); if (!got) local(); else done(); };
    worker.postMessage({ puzzle: plainOf(p), why: true });
  });
}

// Stop whatever the editor check is doing (editor closed).
export function cancelCheck() {
  cancelRunning?.();
}

// Check a fresh scan (raw JSON from Claude): null when it loads and has exactly one solution, otherwise a list of
// problems for a repair round. Runs in a worker and gives up after `ms` (resolves null: nothing to report), so a
// transcription that sends the solver into a very long search never freezes the app.
export function scanCheckAsync(raw, ms = 20000) {
  return new Promise((resolve) => {
    const worker = startWorker();
    if (!worker) { resolve(null); return; }
    const timer = setTimeout(() => { worker.terminate(); resolve(null); }, ms);
    const finish = (v) => { clearTimeout(timer); worker.terminate(); resolve(v); };
    worker.onmessage = (e) => {
      const { problems, loadError } = e.data.scanCheck;
      finish(problems ? Object.assign(problems, loadError ? { loadError: true } : {}) : null);
    };
    worker.onerror = (e) => { e.preventDefault?.(); finish(null); };
    worker.postMessage({ scanCheck: JSON.parse(JSON.stringify(raw)) });
  });
}
