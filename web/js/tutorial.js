import { t } from './i18n.js';
import { modal, ic } from './ui.js';
import { esc } from './board.js';

export function showTutorial() {
  const pages = t('tut');
  let i = 0;
  const m = modal('<div class="tut"></div>');
  const box = m.el.querySelector('.tut');
  const draw = () => {
    const [icon, title, text] = pages[i];
    box.innerHTML = `<div class="modal-head"><span class="count">${String(i + 1).padStart(2, '0')} / ${String(pages.length).padStart(2, '0')}</span><button class="x">${ic('close')}</button></div>
      <div class="modal-body center"><div class="tut-icon">${icon}</div><h3>${esc(title)}</h3><p>${esc(text)}</p></div>
      <div class="modal-foot spread"><button class="link skip">${t('skip')}</button>
        <div class="dots">${pages.map((_, j) => `<i class="${j === i ? 'on' : ''}"></i>`).join('')}</div>
        <div>${i > 0 ? `<button class="btn prev">${t('back')}</button>` : ''}<button class="btn primary nextb">${i === pages.length - 1 ? t('letsPlay') : t('next')}</button></div></div>`;
    box.querySelector('.x').onclick = m.close;
    box.querySelector('.skip').onclick = m.close;
    box.querySelector('.nextb').onclick = () => { if (i === pages.length - 1) m.close(); else { i++; draw(); } };
    const prev = box.querySelector('.prev');
    if (prev) prev.onclick = () => { i--; draw(); };
  };
  draw();
}
