// Cut a suspect's portrait out of a scan photo by hand: drag a square over the face, then "use".
import { modal } from './ui.js';
import { t } from './i18n.js';

// Turn a square portrait (data URL) a quarter, half or three quarters clockwise.
export async function rotatePortrait(url, deg) {
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
  const c = document.createElement('canvas');
  const turn = ((deg % 360) + 360) % 360;
  c.width = turn % 180 ? img.naturalHeight : img.naturalWidth;
  c.height = turn % 180 ? img.naturalWidth : img.naturalHeight;
  const ctx = c.getContext('2d');
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate((turn * Math.PI) / 180);
  ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
  return c.toDataURL('image/jpeg', 0.85);
}

// urls: scan photos (data URLs). Resolves with a 160×160 JPEG data URL, '' to remove the portrait, or null (cancel).
export function cropPortrait(urls, name) {
  return new Promise((resolve) => {
    let result = null;
    const m = modal(`<div class="modal-head"><h3>${t('cropTitle', name)}</h3><button class="x" data-close>✕</button></div>
      <div class="modal-body crop-body">
        <div class="crop-top"><p class="muted">${t('cropHelp')}</p><button class="btn small crop-none">🚫 ${t('cropRemove')}</button></div>
        ${urls.length > 1 ? `<div class="chips crop-pages">${urls.map((_, i) => `<button class="chip ${i ? '' : 'on'}" data-i="${i}">${t('photo')} ${i + 1}</button>`).join('')}</div>` : ''}
        <div class="crop-stage"><img class="crop-img" alt="" draggable="false"><div class="crop-box" hidden></div></div>
      </div>
      <div class="modal-foot">
        <button class="btn" data-close>${t('cancel')}</button><button class="btn primary crop-use" disabled>✔ ${t('cropUse')}</button></div>`,
    { wide: true, onClose: () => resolve(result) });
    const img = m.el.querySelector('.crop-img');
    const box = m.el.querySelector('.crop-box');
    const use = m.el.querySelector('.crop-use');
    let sel = null; // in image pixels: [x, y, side]
    const show = (i) => { img.src = urls[i]; sel = null; box.hidden = true; use.disabled = true; };
    show(0);
    m.el.querySelectorAll('.crop-pages .chip').forEach((b) => b.addEventListener('click', () => {
      m.el.querySelectorAll('.crop-pages .chip').forEach((x) => x.classList.toggle('on', x === b));
      show(+b.dataset.i);
    }));
    // drag a square (from the start point towards the finger)
    let start = null;
    const at = (e) => {
      const r = img.getBoundingClientRect();
      const k = img.naturalWidth / r.width;
      return [Math.max(0, Math.min(img.naturalWidth, (e.clientX - r.left) * k)), Math.max(0, Math.min(img.naturalHeight, (e.clientY - r.top) * k)), k];
    };
    const draw = () => {
      const k = img.naturalWidth / img.getBoundingClientRect().width;
      Object.assign(box.style, { left: `${sel[0] / k}px`, top: `${sel[1] / k}px`, width: `${sel[2] / k}px`, height: `${sel[2] / k}px` });
      box.hidden = false;
    };
    img.addEventListener('pointerdown', (e) => { e.preventDefault(); img.setPointerCapture?.(e.pointerId); start = at(e); });
    img.addEventListener('pointermove', (e) => {
      if (!start) return;
      const [x, y] = at(e);
      const side = Math.max(Math.abs(x - start[0]), Math.abs(y - start[1]));
      if (side < 4) return;
      sel = [x < start[0] ? start[0] - side : start[0], y < start[1] ? start[1] - side : start[1], side];
      draw();
    });
    const end = () => { start = null; use.disabled = !(sel && sel[2] >= 16); };
    img.addEventListener('pointerup', end);
    img.addEventListener('pointercancel', end);
    use.addEventListener('click', () => {
      const out = document.createElement('canvas');
      out.width = out.height = 160;
      const ctx = out.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, 160, 160);
      ctx.drawImage(img, sel[0], sel[1], sel[2], sel[2], 0, 0, 160, 160);
      result = out.toDataURL('image/jpeg', 0.85);
      m.close();
    });
    m.el.querySelector('.crop-none').addEventListener('click', () => { result = ''; m.close(); });
  });
}
