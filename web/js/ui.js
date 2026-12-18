// Small UI helpers: modals, toasts, avatars.
import { esc } from './board.js';
import { avatarColor } from './art.js';
import { t } from './i18n.js';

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
  return modal(`<div class="modal-head"><h3>${esc(title)}</h3><button class="x" data-close>✕</button></div>
    <div class="modal-body"><p>${esc(text)}</p>${extraHtml}</div>
    <div class="modal-foot"><button class="btn primary" data-close>${t('close')}</button></div>`);
}

let toastTimer = null;
export function toast(text, ms = 3500) {
  let el = document.querySelector('.toast');
  if (!el) {
    el = h('<div class="toast" role="status"><span></span><button aria-label="close">✕</button></div>');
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

export function formatTime(ms) {
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  const hh = Math.floor(m / 60);
  const pad = (n) => String(n).padStart(2, '0');
  return hh ? `${hh}:${pad(m % 60)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}

export function downloadText(filename, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
