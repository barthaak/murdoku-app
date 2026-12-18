// Web Worker: normalise + analyse a puzzle and post the result back. With `why`, a second message follows with
// the (much slower) diagnosis, so the verdict shows at once and the explanation when it is ready.
import { normalizePuzzle } from './model.js';
import { analyse, diagnose } from './solver.js';
import { nextHint } from './explain.js';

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
  const p = normalizePuzzle(e.data.puzzle);
  if (e.data.hint) {
    const { placed, sol, known, truth, marks } = e.data.hint;
    self.postMessage({ hint: nextHint(p, placed, sol, known, truth, marks) });
    return;
  }
  const a = analyse(p);
  self.postMessage(a);
  if (e.data.why) self.postMessage({ why: a.uniquePositions ? [] : diagnose(p) });
};
