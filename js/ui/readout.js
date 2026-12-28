/* Lectura de la prensa: qué se ha cargado y, una vez comprimido, cuánto ocupa todo junto. */
import { t } from '../i18n.js';
import { $, h } from '../lib/dom.js';
import { fmt, saved } from '../lib/format.js';
import { newcomers, onChange, session, totals } from '../session.js';

const cell = (label, value, cls) => h('div', { class: cls }, h('dt', {}, t(label)), h('dd', {}, value));

function render() {
  const box = $('#readout'), T = totals();
  box.hidden = !T.before;
  if (box.hidden) return;
  if (newcomers().length && !session.working) {
    const n = session.items.length, pages = session.items.reduce((s, i) => s + (i.check?.pages || 0), 0);
    box.replaceChildren(...[cell('size.before', fmt(T.before)), n > 1 && cell('size.files', String(n)), pages > 0 && cell('size.pages', String(pages))].filter(Boolean));
    return;
  }
  /* Hasta que no están todos, el resultado sería una suma a medias. */
  const settled = !session.working && !T.pending, less = settled ? saved(T.after, T.before) : 0;
  box.replaceChildren(...[
    cell('size.before', fmt(T.before)),
    (less > 0 || session.working) && cell('size.after', settled ? fmt(T.after) : '…', 'after'),
    less > 0 && cell('size.saved', t('size.less', { n: less }), 'less')
  ].filter(Boolean));
}

export function initReadout() { onChange(what => { if (what !== 'busy') render(); }); }
