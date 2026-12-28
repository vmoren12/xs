/* Ajuste a mano. La barra y los botones − y + solo mueven el tamaño: no se comprime nada hasta pulsar «Aplicar». */
import { t } from '../i18n.js';
import { h, setText } from '../lib/dom.js';
import { fmt } from '../lib/format.js';
import { chooseSize } from '../session.js';

/* Escala de raíz: afina más en los tamaños pequeños. */
const toPos = (it, v) => Math.round((Math.sqrt(v) - Math.sqrt(it.mn)) / (Math.sqrt(it.top) - Math.sqrt(it.mn)) * 1000);
const toSize = (it, p) => (Math.sqrt(it.mn) + (Math.sqrt(it.top) - Math.sqrt(it.mn)) * p / 1000) ** 2;

/** De 5 en 5 KB. A partir de 1 MB, el salto más pequeño que se ve en la cifra. */
const jump = v => v < 1e6 ? 5e3 : v < 1e7 ? 1e4 : 1e5;
const ARROWS = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 };

/** @param {number} now lo que pesa el archivo en este momento */
export function fineTune(it, now) {
  const clamp = v => Math.max(it.mn, Math.min(it.top, v));
  const out = h('output', {}), apply = h('button', { class: 'btn', type: 'button', 'data-k': 'apply', onclick: accept });
  const range = h('input', { class: 'range', type: 'range', min: '0', max: '1000', 'data-k': 'range', 'aria-label': t('lvl.slider'),
    style: { '--f': `${toPos(it, it.lo) / 10}%`, '--s': `${toPos(it, it.sf) / 10}%` },
    oninput: () => { const p = Number(range.value), v = toSize(it, p), by = jump(v); move(p === 0 ? it.mn : p === 1000 ? it.top : Math.round(v / by) * by, false); },
    onkeydown: e => {
      if (e.key === 'Enter') accept();
      else if (e.key === 'Escape') move(now);
      else if (ARROWS[e.key]) step(ARROWS[e.key]);
      else return;
      e.preventDefault();
    } });
  const minus = stepper(-1, 'minus', 'lvl.minus'), plus = stepper(1, 'plus', 'lvl.plus');
  let want = clamp(it.draft ?? now);

  function move(v, thumb = true) {
    want = clamp(v);
    const pending = fmt(want) !== fmt(clamp(now)), text = fmt(pending ? want : now);
    it.draft = pending ? want : null; // sobrevive a mirar otro archivo o cambiar de idioma
    if (thumb) range.value = toPos(it, want);
    range.setAttribute('aria-valuetext', text);
    setText(out, text); out.classList.toggle('sr', pending);
    setText(apply, t('lvl.apply', { s: want })); apply.hidden = !pending;
    minus.setAttribute('aria-disabled', String(want <= it.mn)); plus.setAttribute('aria-disabled', String(want >= it.top));
  }
  function step(dir, times = 1) {
    const by = jump(dir < 0 ? want - 1 : want);
    let v = (dir > 0 ? Math.floor(want / by + .001) + times : Math.ceil(want / by - .001) - times) * by;
    if (fmt(v) === fmt(want)) v += dir * by; // que cada paso se vea en la cifra
    move(v);
  }
  function accept() {
    if (it.draft == null) return;
    range.focus({ preventScroll: true }); // el botón desaparece: el foco vuelve a la barra al terminar
    chooseSize(it, want);
  }
  /** Un toque, un paso. Si se mantiene pulsado, sigue solo y va acelerando. */
  function stepper(dir, k, label) {
    let timer = 0, turns = 0;
    const end = () => clearTimeout(timer);
    const turn = () => { if (!button.isConnected) return; turns++; step(dir, turns > 50 ? 10 : turns > 20 ? 3 : 1); timer = setTimeout(turn, 60); };
    const name = t(label, { s: jump(now) });
    const button = h('button', { class: `step ${k}`, type: 'button', 'data-k': k, 'aria-label': name, title: name,
      onpointerdown: e => { if (e.button) return; turns = 0; end(); timer = setTimeout(turn, 400); },
      onpointerup: end, onpointerleave: end, onpointercancel: end, oncontextmenu: e => e.preventDefault(),
      onclick: () => { end(); if (!turns) step(dir); turns = 0; } });
    return button;
  }

  move(want);
  return h('div', { class: 'fine' }, minus, range, plus, h('div', { class: 'fine-end' }, out, apply));
}
