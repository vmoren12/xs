/* Idioma: el botón muestra el actual y despliega los demás. */
import { getLang, setLang, t } from '../i18n.js';
import { $, $$, setText } from '../lib/dom.js';
import { refresh } from '../session.js';
import { drawLimits } from './limits.js';
import { labelTheme } from './theme.js';

const items = () => $$('#langMenu [data-lang]');

function mark() {
  for (const b of items()) {
    const on = b.dataset.lang === getLang();
    b.setAttribute('aria-checked', String(on));
    if (!on) continue;
    setText($('#langOpen'), b.dataset.short);
    $('#langOpen').setAttribute('aria-label', `${t('lang.label')}: ${b.textContent}`);
  }
}
function toggle(open) {
  $('#langMenu').hidden = !open;
  $('#langOpen').setAttribute('aria-expanded', String(open));
}
function choose(lang) {
  toggle(false);
  $('#langOpen').focus();
  if (lang === getLang()) return;
  setLang(lang); mark(); labelTheme(); drawLimits(); refresh();
}

export function initLangMenu() {
  const box = $('#lang'), button = $('#langOpen'), menu = $('#langMenu');
  const open = () => { toggle(true); (items().find(b => b.dataset.lang === getLang()) || items()[0]).focus(); };
  button.addEventListener('click', () => { if (menu.hidden) open(); else toggle(false); });
  button.addEventListener('keydown', e => { if (/^Arrow(Down|Up)$/.test(e.key)) { e.preventDefault(); open(); } });
  items().forEach(b => b.addEventListener('click', () => choose(b.dataset.lang)));
  menu.addEventListener('keydown', e => {
    const all = items(), i = all.indexOf(document.activeElement);
    const next = { ArrowDown: (i + 1) % all.length, ArrowUp: (i - 1 + all.length) % all.length, Home: 0, End: all.length - 1 }[e.key];
    if (next !== undefined) { e.preventDefault(); all[next].focus(); }
    if (e.key === 'Escape') { toggle(false); button.focus(); }
  });
  /* Se cierra al pulsar fuera o al salir con el tabulador. */
  addEventListener('pointerdown', e => { if (!box.contains(e.target)) toggle(false); });
  box.addEventListener('focusout', e => { if (e.relatedTarget && !box.contains(e.relatedTarget)) toggle(false); });
  mark();
}
