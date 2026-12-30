// Small UI helpers: modals, toasts, avatars.
import { esc } from './board.js';
import { avatarColor, missingDrawings, OBJECT_NL } from './art.js';
import { missingItems } from './table-items.js';
import { t, getLang } from './i18n.js';

// Small line icons for buttons. Text arrows and crosses (← → ✕ ↶ ↷ ↺) sit at a different height in every font
// (Safari on iPad draws its own), so they never look centred; an SVG of 1em does, everywhere.
const ICONS = {
  back: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
  next: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  chev: '<path d="M15 6l-6 6 6 6"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
  redo: '<path d="M15 14l5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/>',
  reset: '<path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/>',
};
export const ic = (name, cls = '') => `<svg class="ic${cls ? ' ' + cls : ''}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;

export function h(html) {
  const tpl = document.createElement('template');
  tpl.innerHTML = html.trim();
  return tpl.content.firstElementChild;
}

export function modal(innerHtml, { onClose, wide = false, sticky = false } = {}) {
  const back = h(`<div class="modal-back"><div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true">${innerHtml}</div></div>`);
  const close = () => {
    back.remove();
    document.removeEventListener('keydown', onKey);
    onClose?.();
  };
  const onKey = (e) => { if (e.key === 'Escape' && !sticky) close(); };
  back.addEventListener('pointerdown', (e) => { if (e.target === back && !sticky) close(); });
  document.addEventListener('keydown', onKey);
  document.body.appendChild(back);
  back.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', close));
  return { el: back.querySelector('.modal'), close };
}

export function message(title, text, extraHtml = '') {
  return modal(`<div class="modal-head"><h3>${esc(title)}</h3><button class="x" data-close>${ic('close')}</button></div>
    <div class="modal-body"><p>${esc(text)}</p>${extraHtml}</div>
    <div class="modal-foot"><button class="btn primary" data-close>${t('close')}</button></div>`);
}

let toastTimer = null;
export function toast(text, ms = 3500) {
  let el = document.querySelector('.toast');
  if (!el) {
    el = h(`<div class="toast" role="status"><span></span><button aria-label="close">${ic('close')}</button></div>`);
    el.querySelector('button').addEventListener('click', () => el.classList.remove('show'));
    document.body.appendChild(el);
  }
  el.querySelector('span').textContent = text;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

export function avatarHtml(s, i, cls = '') {
  if (s.portrait) return `<img class="avatar ${cls}" src="${esc(s.portrait)}" alt="" draggable="false">`;
  return `<span class="avatar ${cls}" style="background:${avatarColor(i)}">${esc((s.name || '?')[0].toUpperCase())}</span>`;
}

// "No drawing yet for: telescope (shown as camera)", or '' when every thing in the puzzle has its own drawing
export function missingText(p) {
  const shown = (type) => (getLang() === 'en' ? type : OBJECT_NL[type] || type);
  const list = missingDrawings(p).map((m) => t('noDrawingItem', m.name, m.standIn && shown(m.standIn)));
  return list.length ? t('noDrawing', list.join(', ')) : '';
}

// the same for the small things on tables, or '': only decoration, so a remark and no warning
export function missingItemsText(p) {
  const list = missingItems(p);
  return list.length ? t('noDrawingOnTable', list.join(', ')) : '';
}

export function formatTime(ms) {
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  const hh = Math.floor(m / 60);
  const pad = (n) => String(n).padStart(2, '0');
  return hh ? `${hh}:${pad(m % 60)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}

const toBase64 = (blob) => new Promise((ok, fail) => {
  const r = new FileReader();
  r.onload = () => ok(r.result.slice(r.result.indexOf(',') + 1));
  r.onerror = () => fail(r.error);
  r.readAsDataURL(blob);
});
// (an iPad says it is a Mac, but a Mac has no touch screen)
const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

// Saves files ([{ name, blob }]) on the device. An ordinary download link does nothing in the Android app (its WebView
// can't download: the app itself puts them in Downloads, else the share menu) and is unreliable on iPhone/iPad in an
// app on the home screen (there the share menu, with "Save to Files").
export async function downloadFiles(files) {
  const native = window.MurdokuNative;
  if (native?.save || native?.share) {
    try {
      const list = JSON.stringify(await Promise.all(files.map(async (f) => ({ name: f.name, type: f.blob.type, base64: await toBase64(f.blob) }))));
      if (native.save?.(list)) toast(`⤓ ${t('savedInDownloads', files.map((f) => f.name))}`, 5000);
      else if (!native.share?.(list, '', files[0].name, '')) toast(t('saveFailed'));
    } catch (e) {
      console.error(e);
      toast(t('saveFailed'));
    }
    return;
  }
  if (isIOS()) {
    const data = { files: files.map((f) => new File([f.blob], f.name, { type: f.blob.type })) };
    if (navigator.canShare?.(data)) {
      try { await navigator.share(data); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
  }
  files.forEach((f, i) => setTimeout(() => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(f.blob);
    a.download = f.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }, i * 400));
}
export const downloadText = (name, text) => downloadFiles([{ name, blob: new Blob([text], { type: 'application/json' }) }]);
