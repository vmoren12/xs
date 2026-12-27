/* Comparador: original a la izquierda, comprimido a la derecha, página a página y con lupa. */
import { t } from '../i18n.js';
import { h, s } from '../lib/dom.js';
import { previewSource } from './preview-source.js';

const arrow = d => s('svg', { viewBox: '0 0 12 16', 'aria-hidden': 'true' }, s('path', { d }));

/** Monta la vista previa de un archivo y devuelve cómo cerrarla. */
export function mountCompare(host, it, res) {
  const src = previewSource(it, res), urls = [];
  if (src.audio) { mountAudio(host, src.audio, urls); return () => urls.forEach(u => URL.revokeObjectURL(u)); }
  const sheet = h('div', { class: 'sheet wait' }, t(src.empty || 'cmp.loading')), stage = h('div', { class: `stage${src.empty ? ' flat' : ''}` }, sheet);
  host.replaceChildren(stage);
  if (src.empty) return () => {};

  let index = Math.min(it.viewPage ?? src.start, src.count - 1), token = 0, zoomed = false;
  const label = h('span', { 'aria-live': 'polite' });
  const prev = h('button', { class: 'round', type: 'button', 'aria-label': t('cmp.prev'), onclick: () => go(index - 1) }, arrow('M10 2L3 8l7 6'));
  const next = h('button', { class: 'round', type: 'button', 'aria-label': t('cmp.next'), onclick: () => go(index + 1) }, arrow('M2 2l7 6-7 6'));
  const zoom = h('button', { class: 'link', type: 'button', 'aria-pressed': 'false', onclick: () => setZoom(!zoomed) }, t('cmp.zoom'));
  stage.append(h('div', { class: 'stage-bar' }, src.count > 1 && h('div', { class: 'pager' }, prev, label, next), zoom));

  const setPos = p => { sheet.style.setProperty('--pos', p + '%'); const r = sheet.querySelector('input'); if (r) r.value = p; };
  function setZoom(on) {
    zoomed = on;
    sheet.classList.toggle('zoomed', on); zoom.setAttribute('aria-pressed', String(on)); zoom.textContent = t(on ? 'cmp.unzoom' : 'cmp.zoom');
    const r = sheet.querySelector('input'); if (r) r.hidden = on;
    if (on) { sheet.style.setProperty('--ox', '50%'); sheet.style.setProperty('--oy', '30%'); }
  }
  async function go(i) {
    index = it.viewPage = Math.max(0, Math.min(src.count - 1, i));
    const mine = ++token;
    prev.disabled = index === 0; next.disabled = index === src.count - 1;
    label.textContent = t('cmp.' + src.kind, { i: index + 1, n: src.count });
    let pair;
    try { pair = await src.load(index); }
    catch (e) { if (mine === token && sheet.isConnected) { console.warn(e); sheet.className = 'sheet wait'; sheet.replaceChildren(t('cmp.fail')); stage.classList.add('flat'); zoom.hidden = true; } return; }
    if (mine !== token) return;
    show(pair);
  }
  function show({ before, after }) {
    const w = before.naturalWidth || before.width, hh = before.naturalHeight || before.height;
    sheet.style.setProperty('--ar', (w / hh).toFixed(4));
    before.classList.add('before'); after?.classList.add('after');
    sheet.className = 'sheet' + (zoomed ? ' zoomed' : '');
    sheet.replaceChildren(...[before, after, after && h('span', { class: 'edge', 'aria-hidden': 'true' }),
      after && h('input', { type: 'range', min: '0', max: '100', value: '50', 'aria-label': t('cmp.slide'), oninput: e => sheet.style.setProperty('--pos', e.target.value + '%') }),
      after && h('span', { class: 'tag l' }, t('cmp.before')), after && h('span', { class: 'tag r' }, t('cmp.after'))].filter(Boolean));
    setPos(50); setZoom(zoomed);
  }
  pan(sheet, () => zoomed, setPos);
  go(index);
  return () => { token++; src.close(); };
}

/** Con la lupa: arrastrar o mover el ratón desplaza; un toque alterna entre antes y después. */
function pan(sheet, active, setPos) {
  let ox = 50, oy = 30, last = null, moved = 0;
  const clamp = v => Math.max(0, Math.min(100, v));
  const put = () => { ox = clamp(ox); oy = clamp(oy); sheet.style.setProperty('--ox', ox.toFixed(1) + '%'); sheet.style.setProperty('--oy', oy.toFixed(1) + '%'); };
  sheet.addEventListener('pointerdown', e => {
    if (!active()) return;
    last = [e.clientX, e.clientY]; moved = 0;
    ox = parseFloat(sheet.style.getPropertyValue('--ox')); oy = parseFloat(sheet.style.getPropertyValue('--oy'));
    sheet.setPointerCapture(e.pointerId);
  });
  sheet.addEventListener('pointermove', e => {
    if (!active()) return;
    const b = sheet.getBoundingClientRect();
    if (e.pointerType === 'mouse' && !e.buttons) { ox = (e.clientX - b.left) / b.width * 100; oy = (e.clientY - b.top) / b.height * 100; put(); }
    else if (last) {
      const dx = e.clientX - last[0], dy = e.clientY - last[1];
      moved += Math.abs(dx) + Math.abs(dy); last = [e.clientX, e.clientY];
      ox -= dx / (2 * b.width) * 100; oy -= dy / (2 * b.height) * 100; put();
    }
  });
  sheet.addEventListener('pointerup', () => { if (active() && last && moved < 8) setPos(parseFloat(sheet.style.getPropertyValue('--pos')) < 50 ? 100 : 0); last = null; });
  sheet.addEventListener('pointercancel', () => { last = null; });
}

function mountAudio(host, [before, after], urls) {
  const player = (label, blob) => { const u = URL.createObjectURL(blob); urls.push(u); return h('label', {}, t(label), h('audio', { controls: true, preload: 'metadata', src: u })); };
  host.replaceChildren(h('div', { class: 'listen' }, player('cmp.before', before), after && player('cmp.after', after)));
}
