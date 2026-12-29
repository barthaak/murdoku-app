// Web Worker: normalise + analyse a puzzle and post the result back. With `why`, a second message follows with
// the (much slower) diagnosis, so the verdict shows at once and the explanation when it is ready.
import { normalizePuzzle } from './model.js';
import { analyse, diagnose } from './solver.js';
import { nextHint } from './explain.js';

let last = null;
self.onmessage = (e) => {
  if (e.data.scanCheck) {
    let out;
    try {
      const q = normalizePuzzle(e.data.scanCheck);
      if (q._errors.length) out = { problems: [...q._errors], loadError: true };
      else out = { problems: analyse(q).uniquePositions ? null : diagnose(q) };
    } catch (err) {
      out = { problems: [`The JSON does not load: ${err.message}`], loadError: true };
    }
    self.postMessage({ scanCheck: out });
    return;
  }
  // (the same puzzle as last time: keep the board, everything worked out about it hangs on it)
  const p = last && e.data.puzzleKey && last.key === e.data.puzzleKey ? last.p : normalizePuzzle(e.data.puzzle);
  last = { key: e.data.puzzleKey, p };
  if (e.data.hint) {
    const { placed, sol, known, truth, marks } = e.data.hint;
    self.postMessage({ hint: nextHint(p, placed, sol, known, truth, marks) });
    return;
  }
  const a = analyse(p);
  self.postMessage(a);
  if (e.data.why) self.postMessage({ why: a.uniquePositions ? [] : diagnose(p) });
};
