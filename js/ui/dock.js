/* Base de la prensa: qué falta por decidir, los totales y la descarga. */
import { t, tr } from '../i18n.js';
import { $, h, replaceKeepingFocus, setText } from '../lib/dom.js';
import { fmt, saved } from '../lib/format.js';
import { settings } from '../settings.js';
import { acceptTotal, advance, awaiting, canForce, canMerge, changed, decideAll, eachLimit, fitsAlready, forceTotal, forecast, isBusy, lockedTooBig, mergeAll, newcomers, onChange, select, session, sizeOf, stop, totalCanForce, totalLimit, totalReachable, totals, undecided, undo, zipped } from '../session.js';
import { isTextLoss } from './describe.js';
import { download } from './download.js';
import { compressNow, discardChanges } from './limits.js';

const btn = (k, label, onclick, soft) => h('button', { class: soft ? 'btn soft' : 'btn', type: 'button', 'data-k': k, onclick }, label);
const link = (k, label, onclick) => h('button', { class: 'link', type: 'button', 'data-k': k, onclick }, label);
const text = (main, ...small) => h('p', { class: 'dock-text' }, main, small.filter(Boolean).map(x => h('small', {}, x)));

/** En automático no hay límite que decir: se dice en qué quedará. */
function autoText(n) {
  const { before, after: b, pending } = forecast();
  return b === null ? t(pending ? 'dock.count' : 'dock.later', { n }) : b < before ? t('dock.goes', { n, b }) : t('dock.optimal', { n });
}
/** Falta comprimir: qué se va a hacer y el botón para hacerlo. */
let drawn = '', pressed = -1000;
function setup() {
  const n = session.items.filter(i => !i.err).length, fresh = newcomers().length, { limit: b, scope } = settings;
  const hints = [session.stopped && t('dock.stopped'), changed() && t('dock.changed'), fresh > 0 && fresh < n && t('dock.added', { n: fresh }), fitsAlready() && t('dock.fits', { n })];
  const main = settings.auto ? autoText(n) : t('dock.ready', { n, b, each: n > 1 && scope === 'each', zip: zipped(n, settings) }), label = t(session.stopped && !fresh && !changed() ? 'act.resume' : 'act.compress'), back = changed(), merge = canMerge();
  /* Mientras se revisan los archivos llegan muchos avisos: si nada cambia, no se rehace, o se perdería la pulsación. */
  const key = JSON.stringify([main, hints, label, back, merge]);
  if (key === drawn) return null;
  drawn = key;
  return [text(main, ...hints), h('div', { class: 'dock-actions' }, btn('start', label, () => { pressed = performance.now(); compressNow(); }),
    back && link('discard', t('act.discard'), discardChanges), merge && link('merge', t('act.merge'), mergeAll))];
}

/** Lo que espera una respuesta: aceptar la sugerencia o apretar más. */
function decision() {
  const L = undecided(), b = isFinite(eachLimit()) ? eachLimit() : totalLimit();
  if (L.length) {
    const it = L[0], n = L.length, s = sizeOf(it), force = L.some(canForce), over = L.every(i => i.mn > i.hi);
    const line = n > 1 ? t(force ? 'dock.decideMany' : 'dock.stuckMany', { n, b }) : force ? t('dock.decideOne', { name: it.file.name, b, s, text: isTextLoss(it), audio: it.type === 'aud' }) : t('dock.stuckOne', { name: it.file.name, s });
    return [text(line), h('div', { class: 'dock-actions' }, btn('accept', t('dock.accept', { n, s }), () => decideAll('floor')), force && btn('force', t('dock.force', { b, max: over }), () => decideAll('limit'), true),
      session.selected !== it.id && link('see', t('act.see'), () => show(it)))];
  }
  if (session.short) {
    const s = totals().after;
    return [text(t('dock.short', { b: totalLimit(), s })), h('div', { class: 'dock-actions' }, btn('accept', t('dock.accept', { n: 1, s }), acceptTotal), totalCanForce() && btn('force', t('dock.force', { b: totalLimit(), max: !totalReachable() }), forceTotal, true))];
  }
  return null;
}
function show(it) { select(it.id); $('#viewer').scrollIntoView({ block: 'nearest' }); }

function warnings(T) {
  const L = [], errors = session.items.filter(i => i.err).length, signed = session.items.filter(lockedTooBig).length;
  if (errors) L.push(t('dock.errors', { n: errors }));
  if (signed) L.push(t('dock.locked', { n: signed }));
  if (settings.maxFiles && !settings.zip && !session.zipName && T.files > settings.maxFiles) L.push(t('dock.many', { n: T.files, max: settings.maxFiles }));
  if (T.after > T.cap + 1) L.push(t('dock.overTotal', { b: totalLimit() }));
  return L;
}

function summary() {
  const T = totals(), n = session.items.length, less = saved(T.after, T.before);
  const p = h('p', { class: 'dock-text' }, h('span', { class: 'dock-sum' }, h('b', {}, fmt(T.after))), h('small', {}, [t('dock.files', { n: T.files }), less && t('dock.saved', { n: less })].filter(Boolean).join(', ')), warnings(T).map(w => h('small', {}, w)));
  /* Los que han fallado no cuentan en T.files; los firmados sin decidir sí, pero no se descargan. */
  const ready = T.ready, failed = session.items.filter(i => i.err).length, count = T.files - (n - failed - ready);
  const label = t(zipped(count) ? 'act.downloadZip' : 'act.download');
  return [p, h('div', { class: 'dock-actions' },
    ready > 0 && btn('download', label, () => download(n === 1 ? session.items[0] : null)),
    canMerge() && link('merge', t('act.merge'), mergeAll))];
}

/* ---------- Avance ---------- */
const work = { title: h('span', { role: 'status' }), step: h('small', { class: 'dock-step' }), bar: h('div', { class: 'dock-bar', role: 'progressbar' }) };
let hint = 0;
const lowerFirst = x => x.charAt(0).toLowerCase() + x.slice(1);

function paintWork() {
  const it = session.items.find(i => i.busy), n = totals().pending, making = /^busy\./.test(session.note?.k || '');
  setText(work.title, making ? tr(session.note) : n > 1 ? t('dock.working', { n }) : t('busy.press'));
  setText(work.step, hint ? t('dock.locked.hint') : it ? `${it.file.name}: ${lowerFirst(tr(it.busy))}` : '');
  const p = Math.round(advance() * 100);
  work.bar.style.setProperty('--done', `${Math.max(4, p)}%`);
  work.bar.setAttribute('aria-valuenow', String(p)); work.bar.setAttribute('aria-label', t('dock.progress'));
}
function drawWork() {
  drawn = '';
  if (!work.step.isConnected) replaceKeepingFocus($('#dock .wrap'), work.bar, h('p', { class: 'dock-text' }, work.title, work.step), session.working && h('div', { class: 'dock-actions' }, btn('stop', t('act.stop'), stop, true)));
  paintWork();
}
/** Han pulsado en la parte bloqueada: señala la salida. */
export function nudge() {
  const dock = $('#dock');
  if (dock.hidden || !session.working) return;
  clearTimeout(hint); hint = setTimeout(() => { hint = 0; if (session.working) paintWork(); }, 3000);
  paintWork();
  dock.classList.remove('nudge'); void dock.offsetWidth; dock.classList.add('nudge');
}

function render() {
  const dock = $('#dock'), on = session.items.length > 0;
  dock.hidden = !on;
  document.body.classList.toggle('loaded', on);
  $('#work').hidden = !on;
  if (!on) { drawn = ''; dock.replaceChildren(); return; }
  if (!dock.firstChild) dock.append(h('div', { class: 'wrap' }));
  dock.classList.toggle('working', isBusy());
  if (isBusy()) { dock.classList.remove('deciding'); drawWork(); return; }
  dock.classList.remove('nudge');
  let body, deciding = false;
  if (awaiting()) body = setup();
  else { drawn = ''; body = decision(); deciding = !!body; body ||= summary(); }
  dock.classList.toggle('deciding', deciding);
  if (!body) return;
  const held = dock.contains(document.activeElement);
  replaceKeepingFocus(dock.firstChild, body);
  if (held && document.activeElement === document.body) $('.btn', dock)?.focus({ preventScroll: true });
}

/* ---------- Avisos breves ---------- */
let shown = null, timer = 0;
function toast() {
  const n = $('#toast');
  if (session.note === shown && n.dataset.lang === document.documentElement.lang) return;
  shown = session.note; n.dataset.lang = document.documentElement.lang;
  clearTimeout(timer);
  /* Lo que está en marcha ya se lee en la base. */
  n.hidden = !shown || (session.items.length > 0 && isBusy() && /^busy\./.test(shown.k));
  if (!shown) return;
  n.replaceChildren(h('span', {}, tr(shown)), ...(session.undo && /^note\.(removed|cleared|merged|converted)$/.test(shown.k) ? [link('undo', t('act.undo'), undo)] : []));
  /* «Deshacer» sigue disponible hasta que se ve el resultado. */
  const hide = () => { if (session.opening || (session.working && session.undo)) { timer = setTimeout(hide, 6000); return; } n.hidden = true; shown = session.note = null; };
  timer = setTimeout(hide, session.undo ? 12000 : 7000);
}

export function initDock() {
  /* «Comprimir», «Parar» y «Descargar» comparten sitio: la segunda pulsación de un doble clic no cuenta. */
  $('#dock').addEventListener('click', e => { if (performance.now() - pressed < 500) { e.preventDefault(); e.stopPropagation(); } }, true);
  /* La altura de la base la usan los avisos y la vista previa. */
  new ResizeObserver(([e]) => document.documentElement.style.setProperty('--dock', `${e.target.offsetHeight}px`)).observe($('#dock'));
  onChange(what => { if (what === 'busy') { paintWork(); return; } render(); toast(); });
}
