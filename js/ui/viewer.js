/* Vista previa del archivo elegido, con sus niveles de compresión y sus acciones. */
import { t } from '../i18n.js';
import { $, h, replaceKeepingFocus, setText } from '../lib/dom.js';
import { duration, fmt, outputName } from '../lib/format.js';
import { nameRules, setSettings, settings } from '../settings.js';
import { choose, eachCap, locked, nudgeTo, onChange, photoToPdf, result, selected, session, setFlag, setProfile, stateOf, totalCap, update } from '../session.js';
import { mountCompare } from './compare.js';
import { isTextLoss, notes, status } from './describe.js';
import { download, saveBlob } from './download.js';
import { sync as syncLimits } from './limits.js';

const parts = {};
let mounted = { id: null, res: undefined, lang: '' }, unmount = () => {};

/* ---------- Niveles ---------- */
function levels(it) {
  if (it.type === 'other' || it.split || locked(it) || !it.measured || it.err || it.mn > it.top * .97) return [];
  const L = [], add = (kind, size, label, extra = {}) => L.push({ kind, size, label, ...extra });
  const each = isFinite(eachCap()) && it.hi < it.top, shared = isFinite(totalCap()) && session.items.length > 1;
  if (shared && !it.pick && !it.decide) add(null, it.eff, 'lvl.limit');
  else if (each) add('limit', Math.max(it.mn, it.hi), it.mn > it.hi ? 'lvl.max' : 'lvl.limit');
  if (it.sf < it.top * .98) add('safe', it.sf, 'lvl.safe');
  if (it.lo < it.sf * .97 || (it.decide && it.sf >= it.top * .98)) add('floor', it.lo, it.type === 'aud' ? 'lvl.floorAud' : isTextLoss(it) ? 'lvl.floorText' : 'lvl.floor', { suggested: it.decide });
  if (it.decide && !L.some(l => l.suggested)) { const s = L.find(l => l.kind === 'safe'); if (s) s.suggested = true; }
  if (it.pick?.kind === 'size') add('size', it.eff, 'lvl.custom');
  return L.filter((l, i) => !(l.kind === 'limit' && it.decide && it.mn >= it.lo * .97)).sort((a, b) => b.size - a.size);
}
const isActive = (it, l) => it.pick ? l.kind === it.pick.kind : it.decide ? !!l.suggested : l.kind === null || l.kind === 'limit';

/* Escala de raíz: afina más en los tamaños pequeños. */
const toPos = (it, v) => Math.round((Math.sqrt(v) - Math.sqrt(it.mn)) / (Math.sqrt(it.top) - Math.sqrt(it.mn)) * 1000);
const toSize = (it, p) => Math.round((Math.sqrt(it.mn) + (Math.sqrt(it.top) - Math.sqrt(it.mn)) * p / 1000) ** 2);

/** Salto de los botones − y +: 5 KB en archivos pequeños y algo proporcionado en los grandes. */
const jump = v => v < 5e5 ? 5e3 : v < 2e6 ? 2e4 : v < 1e7 ? 1e5 : 5e5;

function drawLevels(it) {
  const st = stateOf(it), L = levels(it);
  if (it.type === 'aud' && !it.err) parts.audio.replaceChildren(drawProfile(it)); else parts.audio.replaceChildren();
  if (!L.length && !(it.measured && it.mn < it.top * .97 && !it.split && !locked(it) && it.type !== 'other' && !it.err)) {
    const can = st === 'kept' && !it.measured && it.type !== 'other' && !locked(it) && it.orig > 6e4;
    parts.fine.replaceChildren();
    replaceKeepingFocus(parts.levels, can && h('div', {}, h('button', { class: 'btn soft', type: 'button', 'data-k': 'more', onclick: () => { it.explore = true; update(); } }, t('lvl.more'))));
    return;
  }
  const done = result(it), cards = L.map(l => {
    const on = isActive(it, l), size = on && done && done.kind !== 'parts' ? done.outBytes : l.size;
    return h('button', { class: 'level', type: 'button', 'data-k': 'lvl-' + l.kind, 'aria-pressed': String(on), onclick: () => choose(it, l.kind === 'size' ? it.pick : l.kind ? { kind: l.kind } : null) },
      h('b', {}, fmt(size)), h('span', {}, t(l.label)), l.suggested && h('em', {}, t('lvl.suggested')));
  });
  const now = done && done.kind !== 'parts' ? done.outBytes : it.eff, out = h('output', {}, fmt(now));
  let keys = false; // con el teclado, cada pulsación es un cambio: se espera a que pare
  const range = h('input', { class: 'range', type: 'range', min: '0', max: '1000', 'data-k': 'range', 'aria-label': t('lvl.slider'), 'aria-valuetext': fmt(now),
    style: { '--f': `${toPos(it, it.lo) / 10}%`, '--s': `${toPos(it, it.sf) / 10}%` },
    oninput: e => { const v = toSize(it, Number(e.target.value)); setText(out, fmt(v)); e.target.setAttribute('aria-valuetext', fmt(v)); },
    onkeydown: () => { keys = true; }, onpointerdown: () => { keys = false; },
    onchange: e => choose(it, { kind: 'size', size: toSize(it, Number(e.target.value)) }, keys ? 600 : 0) });
  range.value = toPos(it, Math.max(it.mn, Math.min(it.top, now)));
  /* Se cuenta desde lo que pesa; si el último + no llegó a notarse, desde lo que se pidió. */
  let aim = now;
  const by = jump(now), ends = v => v <= it.mn ? -1 : v >= it.top ? 1 : 0;
  const key = (dir, k, label) => h('button', { class: `notch ${k}`, type: 'button', 'data-k': k, 'aria-label': t(label, { s: by }), title: t(label, { s: by }), 'aria-disabled': String(ends(now) === dir), onclick: () => {
    if (ends(aim) === dir) return;
    if (dir > 0 && aim === now && it.pick?.aim > now) aim = it.pick.aim;
    aim = Math.max(it.mn, Math.min(it.top, (dir > 0 ? Math.floor(aim / by + .01) + 1 : Math.ceil(aim / by - .01) - 1) * by));
    range.value = toPos(it, aim); setText(out, fmt(aim));
    nudgeTo(it, aim, aim > now ? now : 0);
  } });
  replaceKeepingFocus(parts.levels, cards.length > 0 && h('div', { class: 'level-row', role: 'group', 'aria-label': t('lvl.label') }, cards));
  replaceKeepingFocus(parts.fine,
    h('div', { class: 'fine' }, key(-1, 'minus', 'lvl.minus'), range, key(1, 'plus', 'lvl.plus'), out),
    it.pick && h('div', {}, h('button', { class: 'link', type: 'button', 'data-k': 'auto', onclick: () => choose(it, null) }, t('lvl.auto'))));
}
function drawProfile(it) {
  return h('div', { class: 'seg', role: 'group', 'aria-label': t('aud.label') }, h('span', {}, t('aud.label')),
    ['voice', 'music'].map(p => h('button', { class: it.profile === p ? 'btn' : 'btn soft', type: 'button', 'aria-pressed': String(it.profile === p), onclick: () => setProfile(it, p) }, t('aud.' + p))));
}

/* ---------- Acciones ---------- */
const saveText = it => saveBlob(outputName(it.file.name, { ...nameRules(), suffix: t('file.text'), ext: '.txt' }),
  new Blob(['\uFEFF' + it.res.ocr.pages.map(p => `${t('file.page', { i: p.page })}\n${p.text}`).join('\n\n')], { type: 'text/plain' }));

function drawActions(it) {
  const st = stateOf(it), r = result(it), L = [], c = it.check || {}, idle = !session.working;
  const link = (k, fn) => L.push(h('button', { class: 'link', type: 'button', 'data-k': k, onclick: fn }, t(k)));
  if (st === 'locked') L.push(h('button', { class: 'btn', type: 'button', 'data-k': 'unsign', onclick: () => setFlag(it, { breakSignature: true }) }, t('act.unsign')));
  if ((st === 'done' || st === 'kept') && session.items.length > 1) L.push(h('button', { class: 'btn', type: 'button', 'data-k': 'dl', onclick: () => download(it) }, r?.kind === 'parts' ? t('act.downloadParts', { n: r.parts.length }) : t(st === 'kept' || r.zone === 'original' ? 'act.downloadOriginal' : 'act.download')));
  if (st === 'kept' && locked(it) && it.type === 'pdf' && (settings.ocr || settings.pdfa)) link('act.unsign', () => setFlag(it, { breakSignature: true }));
  if (it.split) link('act.unsplit', () => setFlag(it, { split: false }));
  else if (it.type === 'pdf' && c.pages > 1 && !c.encrypted && !locked(it) && !it.err && isFinite(eachCap()) && it.orig > eachCap()) link('act.split', () => setFlag(it, { split: true }));
  if (r?.canFlat && !it.flat) link('act.flat', () => setFlag(it, { flat: true }));
  if (r?.ocr?.n) link('act.text', () => saveText(it));
  if (it.type === 'pdf' && !settings.ocr && it.scanPages > 0 && !c.encrypted && !locked(it)) link('act.ocr', () => { setSettings({ ocr: true }); syncLimits(); update(); });
  if (it.type === 'img' && idle && !it.err) link('act.toPdf', () => photoToPdf(it));
  if (it.err && it.split) link('act.unsplit', () => setFlag(it, { split: false, err: null }));
  replaceKeepingFocus(parts.actions, L);
}

/* ---------- Detalles ---------- */
function about(it) {
  const i = it.info; if (!i) return '';
  if (i.kind === 'pdf') return [t(i.mixed ? 'd.pdfMixed' : i.hasText ? 'd.pdfText' : 'd.pdfScan', { n: i.pages, scan: i.scan }), i.imgShare > .01 && t('d.imgShare', { p: Math.round(i.imgShare * 100) })].filter(Boolean).join('. ') + '.';
  if (i.kind === 'img') return t('d.photo', i) + '.';
  if (i.kind === 'aud') return t('d.audio', { dur: duration(i.dur) }) + '.';
  return t('d.office', { n: i.images }) + '.';
}
function drawDetails(it) {
  const r = result(it), rows = [];
  parts.details.hidden = !it.measured && !r;
  if (parts.details.hidden) return;
  const row = (k, v) => rows.push(h('div', {}, h('dt', {}, t(k)), h('dd', {}, fmt(v))));
  row('d.original', it.orig);
  if (it.measured) {
    if (it.info?.lossless < it.orig * .99) row('d.lossless', it.info.lossless);
    row('d.safe', it.safe);
    if (it.floor < it.safe) row('d.floor', it.floor);
    if (it.min < it.floor * .97) row('d.min', it.min);
  }
  const text = [about(it), ...(r?.detail || []).map(m => t(m.k, m.p))].filter(Boolean).join(' ');
  parts.detailsBody.replaceChildren(h('dl', { class: 'measures' }, rows), h('p', {}, text));
}

/* ---------- Pintar ---------- */
function drawStatus(it) {
  const { tone, text } = status(it);
  parts.status.className = `v-status tone-${tone}`; setText(parts.status, text);
}
function render() {
  const it = selected();
  if (!it) { unmount(); unmount = () => {}; mounted = { id: null }; parts.stage.replaceChildren(); return; }
  setText(parts.name, it.file.name);
  drawStatus(it);
  const st = stateOf(it), res = result(it), lang = document.documentElement.lang;
  parts.stage.hidden = st === 'error' && !it.info;
  /* Mientras se recalcula, se deja a la vista el resultado anterior. */
  const settled = st === 'done' || st === 'kept' || mounted.id !== it.id;
  if (!parts.stage.hidden && settled && (mounted.id !== it.id || mounted.res !== res || mounted.lang !== lang)) {
    unmount();
    mounted = { id: it.id, res, lang };
    unmount = mountCompare(parts.stage, it, res);
  }
  drawLevels(it);
  parts.notes.replaceChildren(...notes(it).map(n => h('li', { class: n.warn ? 'warn' : '' }, n.text)));
  parts.notes.hidden = !parts.notes.children.length;
  drawActions(it); drawDetails(it);
}

export function initViewer() {
  parts.name = h('h2', { class: 'v-name' }); parts.status = h('p', { class: 'v-status' });
  parts.stage = h('div'); parts.levels = h('div', { class: 'levels' }); parts.fine = h('div', { class: 'levels' }); parts.audio = h('div');
  parts.notes = h('ul', { class: 'v-notes' }); parts.actions = h('div', { class: 'v-actions' });
  parts.detailsBody = h('div'); parts.summary = h('summary');
  parts.details = h('details', { class: 'v-details' }, parts.summary, parts.detailsBody);
  $('#viewer').append(h('div', { class: 'sr' }, parts.name, parts.status), parts.levels, parts.stage, parts.fine, parts.audio, parts.notes, parts.actions, parts.details);
  onChange((what, it) => {
    setText(parts.summary, t('act.details'));
    if (what === 'busy') { if (it.id === session.selected) drawStatus(it); return; }
    render();
  });
}
