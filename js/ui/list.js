/* Lista de archivos. Cada fila lleva una prensa en miniatura: la extensión se aplasta tanto como el archivo. */
import { t } from '../i18n.js';
import { $, h, s, setText } from '../lib/dom.js';
import { extOf, fmt, saved } from '../lib/format.js';
import { onChange, reading, removeItem, select, selected, session, sizeOf, stateOf } from '../session.js';
import { status } from './describe.js';

const rows = new Map();
const narrow = matchMedia('(max-width: 920px)');
const FULL = 20; // alto de las letras sin comprimir, en unidades del SVG
const FLOOR = 48; // donde se apoyan

/** Permite partir la línea tras un guion o una barra, para no cortar la extensión. */
const breakable = name => name.split(/(?<=[_\-/])/).flatMap((part, i) => i ? [h('wbr'), part] : [part]);

function buildRow(it) {
  const label = (extOf(it.file.name).slice(1) || '?').toUpperCase().slice(0, 4);
  /* Todas ocupan el mismo ancho: las de cuatro letras parten de una más estrecha para no deformarse más que el resto. */
  const text = s('text', { class: label.length > 3 ? 'slim' : '', 'text-anchor': 'middle', textLength: 46, lengthAdjust: 'spacingAndGlyphs' }, label);
  const plate = s('path', { class: 'p', d: 'M20-60h12V-9H51q1 0 1 1v6q0 1-1 1H1q-1 0-1-1v-6q0-1 1-1H20Z' });
  const clip = s('clipPath', { id: `clip${it.id}` }, s('rect', { x: -2, y: 0, width: 56, height: 56 }));
  const icon = s('svg', { class: 'row-press', viewBox: '0 0 52 52', 'aria-hidden': 'true' }, clip, s('g', { 'clip-path': `url(#clip${it.id})` }, plate, text), s('path', { class: 'b', d: 'M0 49h52v3H0Z' }));
  const name = h('span', { class: 'row-name' }, breakable(it.file.zipPath || it.file.name)), state = h('span', { class: 'row-status' });
  const before = h('s'), after = h('b'), less = h('i'), size = h('span', { class: 'row-size' }, before, after, less);
  const main = h('button', { class: 'row-main', type: 'button', onclick: () => select(narrow.matches && session.selected === it.id ? null : it.id) }, icon, name, size, state);
  const x = h('button', { class: 'row-x', type: 'button', onclick: () => removeItem(it) }, s('svg', { viewBox: '0 0 14 14', 'aria-hidden': 'true' }, s('path', { d: 'M2 2l10 10M12 2L2 12' })));
  const li = h('li', { class: 'row' }, main, x);
  return { li, main, x, text, plate, before, after, less, state };
}

function paint(it) {
  const r = rows.get(it.id); if (!r) return;
  const st = stateOf(it), { tone, text } = status(it), size = sizeOf(it), settled = st === 'done' || st === 'kept';
  /* Escala de raíz cuadrada, para que las reducciones grandes se distingan. */
  const k = settled ? Math.max(.3, Math.sqrt(Math.min(1, size / it.orig))) : 1, tall = FULL * k;
  r.text.style.transform = `translate(26px, ${FLOOR}px) scaleY(${(tall / 11.6).toFixed(3)})`;
  r.plate.style.transform = `translateY(${(FLOOR - tall).toFixed(1)}px)`;
  r.li.className = `row${session.selected === it.id ? ' on' : ''}${reading(it) ? ' is-reading' : st === 'busy' ? ' is-busy' : ''}`;
  r.state.className = `row-status tone-${tone}`;
  setText(r.state, text);
  const changed = st === 'done' && it.res.zone !== 'original';
  setText(r.before, changed ? fmt(it.orig) : ''); setText(r.after, fmt(changed ? size : it.orig));
  /* Con un solo archivo, el ahorro ya se lee en la prensa. */
  const n = changed && session.items.length > 1 ? saved(size, it.orig) : 0;
  setText(r.less, n ? t('size.less', { n }) : '');
  r.main.setAttribute(narrow.matches ? 'aria-expanded' : 'aria-pressed', String(session.selected === it.id));
  r.main.removeAttribute(narrow.matches ? 'aria-pressed' : 'aria-expanded');
  r.x.setAttribute('aria-label', t('act.removeName', { name: it.file.name }));
}

/** En pantallas anchas la vista previa va al lado; en las estrechas, dentro de la fila elegida. */
function placeViewer() {
  const v = $('#viewer'), host = narrow.matches ? rows.get(session.selected)?.li : $('#viewCol');
  v.hidden = !host || !selected();
  const target = host || $('#viewCol');
  if (v.parentElement !== target) target.append(v);
}

function render() {
  const list = $('#list'), ids = new Set(session.items.map(i => i.id));
  if (!narrow.matches && !selected() && session.items.length) session.selected = session.items[0].id;
  for (const it of session.items) if (!rows.has(it.id)) rows.set(it.id, buildRow(it));
  placeViewerHomeIfGone(ids);
  for (const id of [...rows.keys()]) if (!ids.has(id)) { rows.get(id).li.remove(); rows.delete(id); }
  session.items.forEach((it, i) => { const { li } = rows.get(it.id); if (list.children[i] !== li) list.insertBefore(li, list.children[i] || null); paint(it); });
  placeViewer();
}
/** Antes de borrar una fila, saca de ella la vista previa. */
function placeViewerHomeIfGone(ids) {
  const v = $('#viewer');
  for (const [id, r] of rows) if (!ids.has(id) && r.li.contains(v)) $('#viewCol').append(v);
}

export function initList() {
  narrow.addEventListener('change', render);
  onChange((what, it) => { if (what === 'busy') paint(it); else render(); });
}
