// Scanning: the scan screen, the free route through the Claude app, a chapter scan and the check of a puzzle by Claude.
import { esc } from './board.js';
import {
  prepareImage, scanPuzzle, recheckPuzzle, imageFromDataUrl, scanChapter, maxScanCost, appScanFiles, appScanPrompt,
  checkAppAnswer, finishAppScan, repairText, appChapterPrompt, appChapterFiles, chapterFromText, maxChapterCost,
} from './scanner.js';
import { applyChapters, chapterLabel } from './chapters.js';
import { t } from './i18n.js';
import { downloadFiles, modal, message, h, toast, formatTime, ic, missingText, missingItemsText } from './ui.js';
import { saveSettings, saveUserPuzzle, newId, saveScanImages, loadScanImages, clearProgress } from './storage.js';
import { root, settings, allPuzzles, chapterList, scanExample } from './state.js';
import { go } from './nav.js';
import { pickChapters } from './chapter-screens.js';
import { requireKey } from './settings-dialogs.js';

// Progress dialog for a Claude call: phase, characters, elapsed time, a stop button; keeps the screen on.
function progressModal(title) {
  const ctrl = new AbortController();
  const m = modal(`<div class="modal-body center"><div class="spinner"></div><h3>${title}</h3><p class="muted">${t('scanningSub')}</p>
    <p class="prog"><b class="phase">${t('phaseWait')}</b><br><span class="muted detail"></span></p>
    <p class="muted elapsed">0:00</p></div>
    <div class="modal-foot"><button class="btn stop">■ ${t('stop')}</button></div>`, { sticky: true });
  const phaseEl = m.el.querySelector('.phase');
  const detailEl = m.el.querySelector('.detail');
  const elapsedEl = m.el.querySelector('.elapsed');
  const t0 = Date.now();
  const timer = setInterval(() => { elapsedEl.textContent = formatTime(Date.now() - t0); }, 1000);
  let wake = null;
  navigator.wakeLock?.request('screen').then((l) => { wake = l; }).catch(() => {});
  const res = {
    cancelled: false,
    cost: null,
    // what the scan cost, for a toast afterwards
    costText() { return res.cost ? t('scanCost', `$${res.cost.usd.toFixed(2)}`, Math.round(res.cost.output / 1000)) : ''; },
    opts: {
      onCost: (c) => { res.cost = c; },
      apiKey: settings.apiKey,
      model: settings.model,
      effort: settings.scanEffort || 'medium',
      // the chapters the scanner may recognise (their rules are added to the puzzle)
      chapters: chapterList().filter((c) => !c.off),
      signal: ctrl.signal,
      onProgress: ({ round, phase, thinking, text }) => {
        phaseEl.textContent = (round ? `${t('checkRound', round)} · ` : '') + t(phase === 'thinking' ? 'phaseThinking' : phase === 'writing' ? 'phaseWriting' : 'phaseWait');
        detailEl.textContent = phase === 'writing' ? t('charsWritten', text) : phase === 'thinking' ? t('charsThought', thinking) : '';
      },
    },
    close() {
      clearInterval(timer);
      wake?.release().catch(() => {});
      m.close();
    },
  };
  m.el.querySelector('.stop').addEventListener('click', () => { res.cancelled = true; ctrl.abort(); });
  return res;
}

const scanError = (e) => (e.name === 'AbortError' || /abort/i.test(e.message || '') ? t('stopped')
  : !e.status && /fetch|network|connection/i.test(e.message || '') ? t('netError')
  : e.status === 401 ? 'API-sleutel ongeldig (401). Controleer de sleutel bij Instellingen.'
  : e.status === 429 ? 'Te veel verzoeken (429). Probeer het zo opnieuw.'
  : e.message || String(e));

// Let Claude re-check a (hand-corrected) puzzle against its photo(s).
export async function aiCheck(id, cp, after) {
  const images = [];
  for (const url of await loadScanImages(id)) {
    try { images.push(await imageFromDataUrl(url)); } catch { /* skip broken image */ }
  }
  const m = modal(`<div class="modal-head"><h3>🤖 ${t('aiCheck')}</h3><button class="x" data-close>${ic('close')}</button></div>
    <div class="modal-body"><p>${t('aiCheckText')}</p><div class="thumbs"></div>
      <label class="btn">🖼️ ${t('aiAddPhoto')}<input type="file" accept="image/*" multiple hidden class="upl"></label>
      <p class="muted nophoto">${t('aiCheckNoPhoto')}</p></div>
    <div class="modal-foot"><button class="btn" data-close>${t('cancel')}</button><button class="btn primary go">🤖 ${t('aiCheckGo')}</button></div>`);
  const thumbs = m.el.querySelector('.thumbs');
  const goBtn = m.el.querySelector('.go');
  const draw = () => {
    thumbs.innerHTML = '';
    images.forEach((img) => {
      const tEl = h(`<div class="thumb"><img src="${img.dataUrl}"><button class="iconbtn rm">${ic('close')}</button></div>`);
      tEl.querySelector('.rm').addEventListener('click', () => { images.splice(images.indexOf(img), 1); draw(); });
      thumbs.appendChild(tEl);
    });
    goBtn.disabled = !images.length;
    m.el.querySelector('.nophoto').hidden = !!images.length;
  };
  photoSources(m.el, async (files) => {
    for (const f of files) {
      try { images.push(await prepareImage(f)); } catch (err) { toast(err.message); }
    }
    draw();
  });
  draw();
  goBtn.addEventListener('click', async () => {
    if (!settings.apiKey) { m.close(); requireKey(); return; }
    m.close();
    const w = progressModal(t('aiChecking'));
    try {
      // the puzzle's chapters count as known: Claude only checks that they fit
      const chosen = cp.chapters?.length ? cp.chapters : null;
      const fixed = await recheckPuzzle(images, cp, { ...w.opts, chosenChapters: chosen, example: await scanExample(chosen, id) });
      const { builtin, overridesBuiltin, ...rest } = fixed;
      void builtin; void overridesBuiltin;
      const sameGrid = JSON.stringify([cp.rows, cp.cols, cp.regionMap, (cp.suspects || []).map((s) => s.name)])
        === JSON.stringify([rest.rows, rest.cols, rest.regionMap, (rest.suspects || []).map((s) => s.name)]);
      saveUserPuzzle({ ...rest, id, format: 1 });
      if (!sameGrid) clearProgress(id);
      await saveScanImages(id, images.map((i) => i.dataUrl)).catch(() => {});
      w.close();
      after();
      toast(`🤖 ${t('aiCheckDone')} ${w.costText()} ${missingText(rest)} ${missingItemsText(rest)}`, 7000);
    } catch (e) {
      w.close();
      console.error(e);
      if (!w.cancelled) message(t('scanFailed'), scanError(e));
    }
  });
}

// ---------------- scan ----------------
let pendingFiles = [];
let scanAdd = null; // adds photos to the open scan screen
export function openScan(files) {
  pendingFiles = files;
  go('#/scan');
}

// The camera and upload buttons (labels around a file input) give their photos to `add`.
export function photoSources(scope, add) {
  const pick = (e) => { if (e.target.files?.length) add([...e.target.files]); e.target.value = ''; };
  scope.querySelector('input.cam')?.addEventListener('change', pick);
  scope.querySelector('input.upl')?.addEventListener('change', pick);
}

// The photos on a page: a small picture of each with a button to take it out; the go button works once there is one.
export function photoPicker(el) {
  const images = [];
  const thumbs = el.querySelector('.thumbs');
  const goBtn = el.querySelector('.go');
  const add = async (files) => {
    for (const f of files) {
      try {
        const img = await prepareImage(f);
        images.push(img);
        const tEl = h(`<div class="thumb"><img src="${img.dataUrl}"><button class="iconbtn rm">${ic('close')}</button></div>`);
        tEl.querySelector('.rm').addEventListener('click', () => { images.splice(images.indexOf(img), 1); tEl.remove(); goBtn.disabled = !images.length; });
        thumbs.appendChild(tEl);
      } catch (e) {
        toast(e.message);
      }
    }
    goBtn.disabled = !images.length;
  };
  photoSources(el, add);
  const clear = () => {
    images.length = 0;
    thumbs.innerHTML = '';
    goBtn.disabled = true;
  };
  return { images, add, clear, goBtn };
}

export function showScan() {
  root.innerHTML = '';
  const el = h(`<div class="scan">
    <header class="g-head"><button class="iconbtn back">${ic('back')}</button><div class="logo">MUR<span class="o">D</span>OKU <small>${t('appSub')}</small></div></header>
    <section class="scan-body">
      <h2>${t('scanTitle')}</h2>
      <p class="muted">${t('scanHint')}</p>
      <div class="thumbs"></div>
      <div class="h-buttons">
        <label class="btn">${t('takePhoto')}<input type="file" accept="image/*" capture="environment" hidden class="cam"></label>
        <label class="btn">${t('scanAnother')}<input type="file" accept="image/*" multiple hidden class="upl"></label>
        <button class="btn primary big go" disabled>🔍 ${t('analyseBtn')}</button>
      </div>
    </section></div>`);
  root.appendChild(el);
  el.querySelector('.back').addEventListener('click', () => go('#/'));
  const { images, add, goBtn } = photoPicker(el);
  scanAdd = (files) => { if (el.isConnected) add(files); else { scanAdd = null; openScan(files); } };
  if (pendingFiles.length) { add(pendingFiles); pendingFiles = []; }

  // first ask which chapter it is: a known chapter makes the scan more focused (and the AI checks it quickly).
  // Resolves to the chosen ids, null (let the AI decide) or undefined (cancelled).
  const askChapter = async (okLabel) => {
    const valid = (ids) => (ids || []).filter((id) => chapterList().some((c) => c.id === id));
    // no chapters at all (no puzzle repo, none made yet): nothing to choose from, Claude reads the page as it is
    if (!chapterList().some((c) => !c.off)) return null;
    const answer = await pickChapters({
      title: t('scanChapterQ'), sub: t('scanChapterSub'), selected: valid(settings.lastScanChapters),
      okLabel, autoLabel: t('scanAuto'),
    });
    if (!answer) return undefined;
    const chosen = answer === 'auto' ? null : answer;
    settings.lastScanChapters = chosen || [];
    saveSettings(settings);
    return chosen;
  };
  // the free route; its dialog can go back to the chapter choice
  const startFree = async () => {
    const chosen = await askChapter(`${t('freeNext')} ${ic('next')}`);
    if (chosen !== undefined) appScan(images, chosen, startFree);
  };
  goBtn.addEventListener('click', async () => {
    // via the Claude app (free, the default) or the API (paid, automatic): asked until the choice is remembered
    const via = settings.scanMethod === 'app' || settings.scanMethod === 'api' ? settings.scanMethod : await askScanMethod(images);
    if (!via) return;
    if (via === 'app') { startFree(); return; }
    if (!requireKey(startFree)) return;
    const chosen = await askChapter(`🔍 ${t('scanGo')}`);
    if (chosen === undefined) return;
    const m = progressModal(t('scanning'));
    try {
      const all = chapterList();
      const opts = { ...m.opts, chapters: all.filter((c) => !c.off || chosen?.includes(c.id)), chosenChapters: chosen, example: await scanExample(chosen) };
      const raw = await scanPuzzle(images, opts);
      m.close();
      await storeScan(raw, chosen, images);
      if (m.cost) toast(m.costText(), 7000);
    } catch (e) {
      m.close();
      console.error(e);
      if (!m.cancelled) message(t('scanFailed'), scanError(e));
    }
  });
}

// right after a scan the editor first says what the scanner could not place (an unknown theme)
let scanMessage = null;
export function takeScanMessage(id) {
  const m = scanMessage && scanMessage.id === id ? scanMessage.msg : null;
  scanMessage = null;
  return m;
}

// A scanned puzzle saved as the user's own (under a name the user confirms), its photos kept for the AI check,
// and opened in the editor.
async function storeScan(raw, chosen, images) {
  const all = chapterList();
  raw.title = await askTitle(raw.title);
  raw.id = newId(raw.title);
  const msgs = [];
  if (chosen) {
    if (raw.chapterCheck) {
      msgs.push(t('chapterMismatch', chosen.map((id) => chapterLabel(all.find((c) => c.id === id))).join(' + '), raw.chapterCheck));
    } else if (JSON.stringify([...(raw.chapters || [])].sort()) !== JSON.stringify([...chosen].sort())) {
      // no objection from the AI: the user's choice wins
      raw.chapters = chosen;
      applyChapters(raw, all);
    }
  }
  delete raw.chapterCheck;
  if (raw.unknownTheme) msgs.push(t('themeUnknown', raw.unknownTheme));
  if (missingText(raw)) msgs.push(missingText(raw));
  const kind = msgs.length ? 'warn' : 'info';
  if (missingItemsText(raw)) msgs.push(missingItemsText(raw));
  if (msgs.length) scanMessage = { id: raw.id, msg: { text: msgs.join(' '), kind } };
  raw.format = 1;
  saveUserPuzzle(raw);
  await saveScanImages(raw.id, images.map((i) => i.dataUrl)).catch(() => {});
  location.hash = `#/edit/${encodeURIComponent(raw.id)}`;
}

// How to analyse: through the Claude app (free with a Claude subscription; the default) or the API (paid per scan,
// automatic), with what an API scan can cost at most. "Remember" (on by default) stores the choice, which can be
// changed in the settings. Resolves to 'app', 'api' or null (cancelled).
function apiCostText(images) {
  const imageCount = images ? images.length + images.filter((i) => i.board).length : 2;
  return `$${maxScanCost({ model: settings.model, effort: settings.scanEffort, imageCount }).toFixed(2)}`;
}
function askScanMethod(images, cost = apiCostText(images)) {
  return new Promise((resolve) => {
    let result = null;
    const pick = settings.scanMethod === 'api' ? 'api' : 'app';
    const m = modal(`<div class="modal-head"><h3>🔍 ${t('viaTitle')}</h3><button class="x" data-close>${ic('close')}</button></div>
      <div class="modal-body via-pick">
        <label class="chk opt"><input type="radio" name="via" value="app" ${pick === 'app' ? 'checked' : ''}> <span><b>🆓 ${t('viaApp')}</b><small>${t('viaAppSub')}</small></span></label>
        <label class="chk opt"><input type="radio" name="via" value="api" ${pick === 'api' ? 'checked' : ''}> <span><b>⚡ ${t('viaApi')}</b><small>${t('viaApiSub', cost)}</small></span></label>
        <label class="chk remember"><input type="checkbox" name="remember" checked> <span>${t('viaRemember')}</span></label>
      </div>
      <div class="modal-foot"><button class="btn" data-close>${t('cancel')}</button><button class="btn primary ok">${t('freeNext')} ${ic('next')}</button></div>`, { onClose: () => resolve(result) });
    m.el.querySelector('.ok').addEventListener('click', () => {
      result = m.el.querySelector('input[name=via]:checked').value;
      if (m.el.querySelector('[name=remember]').checked) { settings.scanMethod = result; saveSettings(settings); }
      m.close();
    });
  });
}

// ---------------- free scan through the Claude app ----------------
// No API key: the user's own Claude app (claude.ai or the mobile app, on their subscription) reads the photos. One
// tap shares everything at once (the photos, the straightened close-ups and the instruction as a text file); the
// user sends it, copies the JSON from Claude's answer and pastes it here. The solver checks it; on problems the app
// gives the repair text to take back, as an API scan does itself.
const b64File = (base64, name, type) => {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new File([bytes], name, { type });
};
const copyText = async (text) => {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
};
const utf8Base64 = (text) => {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
};
const CLAUDE_ANDROID = 'com.anthropic.claude';
const INSTRUCTION_FILE = 'murdoku-instructie.txt';

// The dialog of the free route: share the photos and the instruction (a text file) with the Claude app, paste
// Claude's answer back. files: [{ name, base64, type, dataUrl (images) }]. check(text, resultEl, close) handles a
// pasted answer. top: optional HTML above the steps. Returns the modal.
function freeDialog({ title, top = '', help = null, files, prompt, message, check, onClose }) {
  const fileObjs = files.map((f) => b64File(f.base64, f.name, f.type));
  // the Android app shares through its own bridge (its WebView has no navigator.share), straight to the Claude app
  const native = window.MurdokuNative?.share ? window.MurdokuNative : null;
  const canShare = !!native || !!navigator.canShare?.({ files: fileObjs });
  const pics = files.filter((f) => f.dataUrl);
  const m = modal(`<div class="modal-head"><h3>🆓 ${title}</h3><button class="x" data-close>${ic('close')}</button></div>
    <div class="modal-body free-scan">
      ${top}
      <ol class="steps">
        <li><b>${t('freeStep1')}</b>
          <div class="thumbs free-imgs">${pics.map((f) => `<img src="${f.dataUrl}" alt="${esc(f.name)}" title="${esc(f.name)}">`).join('')}<span class="free-doc" title="${INSTRUCTION_FILE}">📄</span></div>
          ${canShare ? `<p class="muted"><small>${t('freeNewChat')}</small></p>
          <div class="h-buttons"><button class="btn primary big share">📤 ${t('freeShare')}</button></div>` : ''}
          <p class="muted"><small>${canShare ? help || t('freeStep1Help') : t('freeStep1HelpSave')}</small></p>
          <details class="free-alt" ${canShare ? '' : 'open'}><summary>${t('freeAlt')}</summary>
            <div class="h-buttons"><button class="btn dl">⬇️ ${t('freeDownload', pics.length)}</button>
              <button class="btn copy">📋 ${t('freeCopy')}</button>
              <a class="btn" href="https://claude.ai/new" target="_blank" rel="noopener">↗ claude.ai</a></div>
            <p class="muted"><small>${t('freeAltHelp')}</small></p></details></li>
        <li><b>${t('freeStep2')}</b>
          <textarea class="answer" rows="4" placeholder="${t('freePastePh')}"></textarea>
          <div class="h-buttons"><button class="btn paste">📥 ${t('freePaste')}</button><button class="btn primary check">${t('freeNext')} ${ic('next')}</button></div>
          <div class="free-result" aria-live="polite"></div></li>
      </ol>
    </div>
    <div class="modal-foot spread"><button class="btn" data-close>${ic('back')} ${t('back')}</button></div>`, { wide: true, sticky: true, onClose });
  const q = (sel) => m.el.querySelector(sel);
  q('.copy').addEventListener('click', async () => toast(await copyText(prompt) ? `📋 ${t('freeCopied')}` : t('freeCopyFailed')));
  q('.dl').addEventListener('click', () => downloadFiles(pics.map((f) => ({ name: f.name, blob: b64File(f.base64, f.name, f.type) }))));
  q('.share')?.addEventListener('click', async () => {
    if (native) {
      if (!native.share(JSON.stringify(files.map(({ name, base64 }) => ({ name, base64 }))), message, t('freeShare'), CLAUDE_ANDROID)) toast(t('freeShareFailed'));
      return;
    }
    try { await navigator.share({ files: fileObjs, text: message }); } catch (e) { if (e.name !== 'AbortError') toast(t('freeShareFailed')); }
  });
  const ta = q('.answer');
  q('.paste').addEventListener('click', async () => {
    try { ta.value = await navigator.clipboard.readText(); } catch { toast(t('freePasteSelf')); ta.focus(); }
  });
  q('.check').addEventListener('click', () => {
    const text = ta.value.trim();
    if (!text) { ta.focus(); return; }
    check(text, q('.free-result'), ta);
  });
  return m;
}
const imageFiles = (list) => list.map((f) => ({ name: f.name, base64: f.dataUrl.split(',')[1], type: 'image/jpeg', dataUrl: f.dataUrl }));
const instructionFile = (prompt) => ({ name: INSTRUCTION_FILE, base64: utf8Base64(prompt), type: 'text/plain' });

// rechoose: back to the chapter choice (which starts this again)
async function appScan(images, chosen, rechoose) {
  const all = chapterList();
  const opts = { chapters: all.filter((c) => !c.off || chosen?.includes(c.id)), chosenChapters: chosen, example: await scanExample(chosen) };
  const prompt = appScanPrompt(images, opts);
  let previous = null;
  const keep = async (puzzle) => {
    m.close();
    await storeScan(finishAppScan(puzzle, images), chosen, images);
  };
  const m = freeDialog({
    title: t('freeScanTitle'),
    top: all.some((c) => !c.off) ? `<p class="free-chapter">📁 ${t('freeChapter')}: <b>${esc(chosen ? chosen.map((id) => chapterLabel(all.find((c) => c.id === id))).join(' + ') : t('freeChapterAuto'))}</b>
        <button type="button" class="linkbtn rechoose">${t('freeChapterChange')}</button></p>` : '', /* (no chapters: nothing to choose) */
    // what goes into Claude's message box: the instruction itself is the attached text file
    files: [...imageFiles(appScanFiles(images)), instructionFile(prompt)],
    prompt,
    message: t('freeMessage', INSTRUCTION_FILE),
    check: async (text, result, ta) => {
      result.innerHTML = `<p class="muted">${t('freeChecking')}</p>`;
      let res;
      try {
        res = await checkAppAnswer(text, { chapters: opts.chapters, previous });
      } catch {
        result.innerHTML = `<p class="warn">${t('freeNoJson')}</p>`;
        return;
      }
      previous = res.puzzle;
      if (!res.feedback) { toast(`✔ ${t('freeOk')}`); await keep(res.puzzle); return; }
      result.innerHTML = `<p class="warn">${t('freeProblems')}</p><ul class="muted">${res.feedback.slice(0, 4).map((f) => `<li><small>${esc(f)}</small></li>`).join('')}</ul>
        <div class="h-buttons"><button class="btn primary copyfix">📋 ${t('freeCopyFix')}</button><button class="btn keepit">💾 ${t('freeKeep')}</button></div>
        <p class="muted"><small>${t('freeFixHelp')}</small></p>`;
      result.querySelector('.copyfix').addEventListener('click', async () => {
        toast(await copyText(repairText(res.feedback)) ? `📋 ${t('freeCopied')}` : t('freeCopyFailed'));
        ta.value = '';
      });
      result.querySelector('.keepit').addEventListener('click', () => keep(previous));
    },
  });
  m.el.querySelector('.rechoose')?.addEventListener('click', () => { m.close(); rechoose(); });
}

// A chapter introduction read through the Claude app. Resolves to the chapter definition, or null (closed).
function appChapterScan(images) {
  return new Promise((resolve) => {
    let done = null;
    const prompt = appChapterPrompt(images);
    const m = freeDialog({
      title: t('freeChapterTitle'),
      help: t('freeChapterHelp'),
      files: [...imageFiles(appChapterFiles(images)), instructionFile(prompt)],
      prompt,
      message: t('freeChapterMessage', INSTRUCTION_FILE),
      check: (text, result) => {
        try {
          done = chapterFromText(text);
        } catch {
          result.innerHTML = `<p class="warn">${t('freeNoChapterJson')}</p>`;
          return;
        }
        m.close();
      },
      onClose: () => resolve(done),
    });
  });
}

// A chapter scan: via the Claude app or the API, as the user chooses (the same choice as for puzzles).
// Resolves to the chapter (with what an API scan cost as `cost`, text, not saved), or null (cancelled or failed;
// the user has been told).
export async function scanChapterVia(images) {
  const cost = `$${maxChapterCost({ model: settings.model, imageCount: images.length }).toFixed(2)}`;
  const via = settings.scanMethod === 'app' || settings.scanMethod === 'api' ? settings.scanMethod : await askScanMethod(images, cost);
  if (!via) return null;
  if (via === 'app') return appChapterScan(images);
  // no key: the key dialog can still switch to the free route
  if (!settings.apiKey) return new Promise((resolve) => requireKey(() => resolve(appChapterScan(images)), () => resolve(null)));
  const w = progressModal(t('chapterScanning'));
  try {
    const ch = await scanChapter(images, w.opts);
    w.close();
    return Object.defineProperty(ch, 'cost', { value: w.cost ? w.costText() : '', enumerable: false });
  } catch (e) {
    w.close();
    console.error(e);
    if (!w.cancelled) message(t('scanFailed'), scanError(e));
    return null;
  }
}

// The name of a scanned puzzle, before it is saved: read from the photo, changeable, and unique among all puzzles
// (a puzzle scanned a second time is kept next to the first under a name of its own).
const titleKey = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
function askTitle(suggested) {
  return new Promise((resolve) => {
    const taken = new Set(allPuzzles().map((p) => titleKey(p.title)));
    const m = modal(`<div class="modal-head"><h3>📝 ${t('nameTitle')}</h3></div>
      <div class="modal-body"><p class="muted">${t('nameHelp')}</p>
        <input class="tname" maxlength="60" value="${esc(suggested || '')}" aria-label="${t('nameTitle')}">
        <p class="name-taken" hidden>⚠ ${t('nameTaken')}</p></div>
      <div class="modal-foot"><button class="btn primary ok">💾 ${t('save')}</button></div>`, { sticky: true });
    const inp = m.el.querySelector('.tname');
    const ok = m.el.querySelector('.ok');
    const warn = m.el.querySelector('.name-taken');
    const check = () => {
      const key = titleKey(inp.value);
      warn.hidden = !taken.has(key);
      ok.disabled = !key || taken.has(key);
    };
    inp.addEventListener('input', check);
    const done = () => {
      if (ok.disabled) return;
      m.close();
      resolve(inp.value.trim().replace(/\s+/g, ' '));
    };
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') done(); });
    ok.addEventListener('click', done);
    check();
    inp.focus();
    inp.select();
  });
}

// Photos shared into the Android app from another app (Google Photos: Share → Murdoku): to the scan screen, or
// added to it when it is already open.
export function takeSharedPhotos() {
  let list = [];
  try { list = JSON.parse(window.MurdokuNative?.takeShared?.() || '[]'); } catch { list = []; }
  if (!list.length) return;
  const files = list.map((f, i) => b64File(f.base64, `gedeeld-${i + 1}.jpg`, f.type || 'image/jpeg'));
  if (scanAdd) scanAdd(files);
  else openScan(files);
}
window.murdokuShared = takeSharedPhotos;
