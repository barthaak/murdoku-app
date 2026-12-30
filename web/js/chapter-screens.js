// Chapters: moving puzzles to them, choosing, making and changing them, and the 📖 page with their rules.
import { esc } from './board.js';
import { prepareImage } from './scanner.js';
import { generalRules, chapterLabel, newChapterId, uniqueItems } from './chapters.js';
import { t, getLang } from './i18n.js';
import { modal, h, toast, ic } from './ui.js';
import { loadUserChapters, saveUserChapter, deleteUserChapter, setPlacement } from './storage.js';
import { root, chapterList } from './state.js';
import { go } from './nav.js';
import { scanChapterVia, photoSources, photoPicker } from './scan-screen.js';

// ---------------- chapter dialogs ----------------
// Move puzzles to chapter folders: the folder is the chapter, so its rules apply to them from now on.
export function movePuzzles(ids, chapterIds) {
  for (const id of ids) setPlacement(id, chapterIds);
  const chs = chapterList();
  const name = chapterIds.length ? chapterIds.map((id) => chapterLabel(chs.find((c) => c.id === id))).join(' + ') : t('noChapter');
  toast(`📁 ${t('movedTo', ids.length, name)}`);
}

// Choose the chapter(s) of a puzzle. Resolves to the chosen ids, 'auto' (scan: let the AI decide) or null (cancelled).
export function pickChapters({ title = t('moveTo'), sub = t('pickChapterSub'), selected = [], okLabel = t('save'), autoLabel = null } = {}) {
  return new Promise((resolve) => {
    let result = null;
    const chosen = new Set(selected);
    const m = modal(`<div class="modal-head"><h3>📁 ${esc(title)}</h3><button class="x" data-close>${ic('close')}</button></div>
      <div class="modal-body"><p class="muted">${esc(sub)}</p><div class="chpick big"></div>
        <button class="btn small addch">＋ ${t('newChapter')}</button></div>
      <div class="modal-foot">${autoLabel ? `<button class="btn auto">${esc(autoLabel)}</button>` : `<button class="btn" data-close>${t('cancel')}</button>`}
        <button class="btn primary ok">${okLabel /* (the app's own text, may hold an icon) */}</button></div>`, { onClose: () => resolve(result) });
    const list = m.el.querySelector('.chpick');
    const okBtn = m.el.querySelector('.ok');
    const draw = () => {
      const chs = chapterList();
      list.innerHTML = chs.map((c) => `<label class="chk chrow ${c.off ? 'off' : ''}"><input type="checkbox" value="${esc(c.id)}" ${chosen.has(c.id) ? 'checked' : ''}>
        <span><b>${esc(chapterLabel(c))}</b>${c.ruleName ? `<small>${esc(c.ruleName)}</small>` : (c.summary || []).length ? '' : `<small>${t('rulesStandard')}</small>`}</span></label>`).join('');
      list.querySelectorAll('input').forEach((box) => box.addEventListener('change', () => {
        if (box.checked) chosen.add(box.value); else chosen.delete(box.value);
        list.querySelectorAll('.chrow').forEach((r) => r.classList.toggle('on', r.querySelector('input').checked));
        if (autoLabel) okBtn.disabled = !chosen.size;
      }));
      list.querySelectorAll('.chrow').forEach((r) => r.classList.toggle('on', r.querySelector('input').checked));
      if (autoLabel) okBtn.disabled = !chosen.size;
    };
    draw();
    m.el.querySelector('.addch').addEventListener('click', async () => {
      const ch = await editChapter();
      if (ch) { chosen.add(ch.id); draw(); }
    });
    m.el.querySelector('.auto')?.addEventListener('click', () => { result = 'auto'; m.close(); });
    okBtn.addEventListener('click', () => { result = [...chosen]; m.close(); });
  });
}

// Make a chapter or change any chapter (also a book chapter): name, number and which rules apply. The dialog opens
// with the chapter's current choice selected and shows what those rules are. Resolves to the chapter or null.
const hasOwnRules = (c) => !!(c && (c.ruleName || c.summary?.length || c.rules?.length || c.roles?.length || c.marks?.length));
const CH_LISTS = ['summary', 'occupiable', 'notOccupiable', 'rules', 'roles', 'marks'];
function mergeChapterRules(a, b) {
  const out = { ...a, ...b };
  for (const k of CH_LISTS) out[k] = uniqueItems([...(a[k] || []), ...(b[k] || [])]);
  out.ruleName = [a.ruleName, b.ruleName].filter(Boolean).filter((x, i, arr) => arr.indexOf(x) === i).join(' + ');
  out.cues = [a.cues, b.cues].filter(Boolean).join(' ');
  out.guide = [a.guide, b.guide].filter(Boolean).join(' ');
  return out;
}
export function editChapter(existing = null) {
  return new Promise((resolve) => {
    let result = null;
    const others = chapterList().filter((c) => c.id !== existing?.id && !(c.inherits || []).includes(existing?.id) && hasOwnRules(c));
    const images = [];
    // the chapter's own record (before inherited rules are mixed in) tells where its rules come from now
    const ownRec = existing ? loadUserChapters()[existing.id] : null;
    const base = existing?.builtin && !ownRec?.title ? existing : (ownRec || existing);
    const inherits = existing?.inherits || [];
    const current = !existing ? 'standard' : inherits.length && !hasOwnRules(base) ? 'copy' : hasOwnRules(base) ? 'photo' : 'standard';
    const ruleList = (c) => (c.summary?.length ? `<ul class="currules">${c.summary.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : `<p class="muted currules">${t('chapterRulesCount', (c.rules || []).length + (c.roles || []).length)}</p>`);
    const ownRules = existing && current === 'photo';
    const cur = (v) => (existing && current === v ? ` <span class="tag curtag">${t('rulesCurrent')}</span>` : '');
    const m = modal(`<div class="modal-head"><h3>📁 ${existing ? t('chapterEdit') : t('newChapter')}</h3><button class="x" data-close>${ic('close')}</button></div>
      <div class="modal-body chform">
        <div class="row"><label class="grow">${t('chapterName')}<input class="cname" maxlength="60" value="${esc(existing?.title || '')}"></label>
          <label class="cnumw">${t('chapterNumber')} <small class="muted">(${t('optional')})</small><input class="cnum" type="number" min="0" max="99" value="${existing?.number ?? ''}"></label></div>
        <h4>${t('rulesSource')}</h4>
        <label class="chk opt"><input type="radio" name="src" value="standard"> <span><b>${t('rulesStandard')}${cur('standard')}</b><small>${t('rulesStandardSub')}</small></span></label>
        <label class="chk opt"><input type="radio" name="src" value="copy"> <span><b>${t('rulesCopy')}${cur('copy')}</b><small>${t('rulesCopySub')}</small></span></label>
        <div class="sub copy-list chpick">${others.map((c) => `<label class="chk"><input type="checkbox" value="${esc(c.id)}" ${inherits.includes(c.id) ? 'checked' : ''}> ${esc(chapterLabel(c))}${c.ruleName ? ` <small class="muted">(${esc(c.ruleName)})</small>` : ''}</label>`).join('')}</div>
        <label class="chk opt"><input type="radio" name="src" value="photo"> <span><b>${ownRules ? t('rulesOwn') : t('rulesPhoto')}${cur('photo')}</b><small>${ownRules ? t('rulesOwnSub') : t('rulesPhotoSub')}</small></span></label>
        <div class="sub photo-box">${ownRules ? `${base.ruleName ? `<p><b>${esc(base.ruleName)}</b></p>` : ''}${ruleList(base)}` : ''}
          <div class="thumbs"></div><div class="h-buttons">
          <label class="btn small">${t('takePhoto')}<input type="file" accept="image/*" capture="environment" hidden class="cam"></label>
          <label class="btn small">${t('scanAnother')}<input type="file" accept="image/*" multiple hidden class="upl"></label></div>
          ${ownRules ? `<div class="newphoto" hidden><label class="chk"><input type="radio" name="how" value="replace" checked> ${t('rulesReplace')}</label>
            <label class="chk"><input type="radio" name="how" value="add"> ${t('rulesAdd')}</label></div>` : ''}</div>
      </div>
      <div class="modal-foot"><button class="btn" data-close>${t('cancel')}</button><button class="btn primary ok">${existing ? t('save') : t('create')}</button></div>`, { onClose: () => resolve(result) });
    const f = m.el;
    const radios = [...f.querySelectorAll('input[name=src]')];
    const src = () => radios.find((r) => r.checked)?.value;
    const showSub = () => {
      f.querySelector('.copy-list').hidden = src() !== 'copy';
      f.querySelector('.photo-box').hidden = src() !== 'photo';
      radios.forEach((r) => r.closest('.opt').classList.toggle('on', r.checked));
    };
    radios.find((r) => r.value === current).checked = true;
    radios.forEach((r) => r.addEventListener('change', showSub));
    showSub();
    const thumbs = f.querySelector('.thumbs');
    const newPhoto = f.querySelector('.newphoto');
    const add = async (files) => {
      for (const file of files) {
        try {
          const img = await prepareImage(file);
          images.push(img);
          const tEl = h(`<div class="thumb"><img src="${img.dataUrl}"><button class="iconbtn rm">${ic('close')}</button></div>`);
          tEl.querySelector('.rm').addEventListener('click', () => { images.splice(images.indexOf(img), 1); tEl.remove(); if (newPhoto) newPhoto.hidden = !images.length; });
          thumbs.appendChild(tEl);
        } catch (e) { toast(e.message); }
      }
      if (newPhoto) newPhoto.hidden = !images.length;
      radios.find((r) => r.value === 'photo').checked = true;
      showSub();
    };
    photoSources(f, add);
    f.querySelector('.ok').addEventListener('click', async () => {
      const title = f.querySelector('.cname').value.trim();
      const numText = f.querySelector('.cnum').value.trim();
      const number = numText === '' ? null : Number(numText);
      const mode = src();
      if (!title && mode !== 'photo') { toast(t('chapterNameNeeded')); f.querySelector('.cname').focus(); return; }
      const id = existing?.id || newChapterId(title || 'hoofdstuk', chapterList());
      const empty = { ruleName: '', summary: [], occupiable: [], notOccupiable: [], cues: '', guide: '', rules: [], roles: [], marks: [] };
      let ch;
      if (mode === 'photo' && !images.length) {
        if (!ownRules) { toast(t('needRulesPhoto')); return; }
        // the rules stay as they are; a book chapter keeps following the book (only its name and number are stored)
        ch = { ...(ownRec?.title ? ownRec : { id }), title, number, inherits: [] };
        if (!ownRec?.title && !existing.builtin) ch = { ...base, title, number, inherits: [] };
      } else if (mode === 'photo') {
        const read = await scanChapterVia(images);
        if (!read) return;
        if (read.cost) toast(read.cost, 7000);
        const fresh = { ...read, id, title: title || read.title, number: number ?? read.number ?? null, inherits: [] };
        const how = f.querySelector('input[name=how]:checked')?.value;
        ch = how === 'add' ? mergeChapterRules(base, fresh) : fresh;
      } else {
        const inh = mode === 'copy' ? [...f.querySelectorAll('.copy-list input:checked')].map((x) => x.value) : [];
        if (mode === 'copy' && !inh.length) { toast(t('rulesCopy')); return; }
        if (existing && hasOwnRules(base) && !confirm(t(mode === 'standard' ? 'rulesStandardWarn' : 'rulesCopyWarn', base.ruleName || chapterLabel(existing)))) return;
        ch = { id, number, title, lang: existing?.lang || getLang(), ...empty, inherits: inh };
      }
      ch.id = id;
      // a book chapter left exactly as it is needs no record of its own
      if (existing?.builtin && !ownRec?.title && mode === 'photo' && !images.length && title === existing.title && number === (existing.number ?? null)) { result = existing; m.close(); return; }
      delete ch.off;
      if (ownRec?.off) ch.off = true;
      saveUserChapter(ch);
      result = ch;
      m.close();
    });
  });
}

// ---------------- chapters ----------------
export function showChapters() {
  root.innerHTML = '';
  const el = h(`<div class="scan chapters">
    <header class="g-head"><button class="iconbtn back">${ic('back')}</button><div class="logo">MUR<span class="o">D</span>OKU <small>${t('appSub')}</small></div></header>
    <section class="scan-body">
      <h2>📖 ${t('chapters')}</h2>
      <div class="chlist general"></div>
      <h3>${t('chapterListTitle')}</h3>
      <p class="muted">${t('chaptersIntro')}</p>
      <div class="chlist"></div>
      <button class="btn newch">＋ ${t('newChapter')}</button>
      <h3>${t('chapterScan')}</h3>
      <p class="muted">${t('chapterScanHint')}</p>
      <div class="thumbs"></div>
      <div class="h-buttons">
        <label class="btn">${t('takePhoto')}<input type="file" accept="image/*" capture="environment" hidden class="cam"></label>
        <label class="btn">${t('scanAnother')}<input type="file" accept="image/*" multiple hidden class="upl"></label>
        <button class="btn primary go" disabled>🔍 ${t('analyseBtn')}</button>
      </div>
    </section></div>`);
  root.appendChild(el);
  el.querySelector('.back').addEventListener('click', () => go('#/'));
  const listEl = el.querySelector('.chlist:not(.general)');
  // the general rules from the start of the book: always shown first (when the book's data is there)
  const g = generalRules(getLang());
  const tags = (arr) => (arr || []).map((x) => `<span class="tag">${esc(x)}</span>`).join(' ');
  if (g) el.querySelector('.chlist.general').appendChild(h(`<details class="chcard">
    <summary><span class="chnum">★</span><span class="chtitle"><b>${t('generalRules')}</b><small>${t('generalSub')}</small></span></summary>
    <h4>${t('goalTitle')}</h4><p>${esc(g.goal || '')}</p>
    <h4>${t('basicsTitle')}</h4><ul>${(g.rules || []).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
    <h4>${t('glossaryTitle')}</h4><dl class="gloss">${(g.glossary || []).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
    <p><b>${t('occTitle')}:</b> ${tags(g.occupiable)}</p>
    <p><b>${t('noOccTitle')}:</b> ${tags(g.notOccupiable)}</p>
  </details>`));
  const draw = () => {
    listEl.innerHTML = '';
    const own = loadUserChapters();
    for (const c of chapterList()) {
      const card = h(`<details class="chcard ${c.off ? 'off' : ''}">
        <summary><span class="chnum">${c.number ?? '·'}</span><span class="chtitle"><b>${esc(c.title || c.id)}</b>
          <small>${c.ruleName ? `${t('chapterRule')}: ${esc(c.ruleName)}` : ''}</small></span>
          <span class="tag">${c.builtin ? (c.edited ? t('chapterEdited') : t('chapterBuiltin')) : t('chapterOwn')}</span></summary>
        <label class="chk"><input type="checkbox" class="on" ${c.off ? '' : 'checked'}> ${t('chapterOn')}</label>
        <ul>${(c.summary || []).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
        ${c.occupiable?.length ? `<p><b>${t('occTitle')}:</b> ${tags(c.occupiable)}</p>` : ''}
        ${c.notOccupiable?.length ? `<p><b>${t('noOccTitle')}:</b> ${tags(c.notOccupiable)}</p>` : ''}
        <p class="muted">${t('chapterRulesCount', (c.rules || []).length + (c.roles || []).length)}</p>
        <div class="row">${c.builtin && c.edited ? `<button class="btn small revert">↩ ${t('chapterRevert')}</button>` : ''}
          <button class="btn small edit">✏️ ${t('chapterEdit')}</button>${!c.builtin ? `<button class="btn small del">🗑 ${t('chapterDelete')}</button>` : ''}</div>
      </details>`);
      card.querySelector('.on').addEventListener('change', (e) => {
        const rec = own[c.id] || { id: c.id };
        saveUserChapter({ ...rec, off: !e.target.checked });
        card.classList.toggle('off', !e.target.checked);
      });
      card.querySelector('.revert')?.addEventListener('click', () => { deleteUserChapter(c.id); if (c.off) saveUserChapter({ id: c.id, off: true }); draw(); });
      card.querySelector('.del')?.addEventListener('click', () => { if (confirm(t('confirmChapterDelete'))) { deleteUserChapter(c.id); draw(); } });
      card.querySelector('.edit')?.addEventListener('click', async () => { if (await editChapter(c)) draw(); });
      listEl.appendChild(card);
    }
  };
  draw();
  el.querySelector('.newch').addEventListener('click', async () => { if (await editChapter()) draw(); });
  const { images, clear, goBtn } = photoPicker(el);
  goBtn.addEventListener('click', async () => {
    const ch = await scanChapterVia(images);
    if (!ch) return;
    // the same chapter scanned again (same number and title) replaces the earlier one, whatever id Claude chose
    const same = chapterList().find((c) => c.id === ch.id || (c.number != null && c.number === ch.number && String(c.title).toLowerCase() === String(ch.title).toLowerCase()));
    if (same) ch.id = same.id;
    delete ch.off;
    saveUserChapter(ch);
    clear();
    draw();
    toast(`${t('chapterSaved', ch.title || ch.id)} ${ch.cost || ''}`, 7000);
  });
}
