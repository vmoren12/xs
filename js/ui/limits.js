/* Placa superior: tamaño máximo, a qué se aplica y ajustes secundarios. */
import { MAX_LIMIT, MIN_LIMIT, OCR_LANGS, PRESETS } from '../config.js';
import { t } from '../i18n.js';
import { $, h, setText } from '../lib/dom.js';
import { fmtLimit, parseNumber, plainNumber } from '../lib/format.js';
import { activeExtras, applied, ocrLangs, revertSettings, setSettings, settings } from '../settings.js';
import { awaiting, onChange, refresh, session, single, start, studyMore } from '../session.js';

let customOpen = false;

/** Los mandos no comprimen nada: solo dejan listo lo que hará «Comprimir». */
function change(patch) { setSettings(patch); sync(); refresh(); }

export function compressNow() { if (validCustom()) start(); }
export function discardChanges() { customOpen = false; revertSettings(); sync(); refresh(); }

/* ---------- Tamaño ---------- */
function drawChips() {
  const box = $('#chips'), legend = $('legend', box);
  box.replaceChildren(legend, h('span', { class: 'chip auto' },
    h('input', { type: 'radio', name: 'limit', id: 'sAuto', value: 'auto', onchange: () => { customOpen = false; change({ auto: true }); studyMore(); } }),
    h('label', { for: 'sAuto' }, t('limit.auto'))), ...PRESETS.map(v => h('span', { class: 'chip' },
    h('input', { type: 'radio', name: 'limit', id: `s${v}`, value: String(v), onchange: () => { customOpen = false; change({ auto: false, limit: v }); } }),
    h('label', { for: `s${v}` }, fmtLimit(v)))),
  h('span', { class: 'chip' },
    h('input', { type: 'radio', name: 'limit', id: 'sOther', value: 'other', onchange: () => { customOpen = true; change({ auto: false }); $('#customValue').focus(); $('#customValue').select(); } }),
    h('label', { for: 'sOther' }, t('limit.other'))));
}
const customSize = () => Math.round((parseNumber($('#customValue').value) || 0) * Number($('#customUnit :checked').value));
function readCustom() {
  const b = customSize();
  $('#customValue').setCustomValidity(b < MIN_LIMIT ? t('limit.min') : '');
  if (b >= MIN_LIMIT) change({ auto: false, limit: Math.min(MAX_LIMIT, b) });
}
/** Lo escrito a mano tiene que valer: si no, se comprimiría con el límite anterior. */
function validCustom() { return $('#custom').hidden || $('#customValue').reportValidity(); }

function drawScope() {
  const box = $('#scope'), legend = $('legend', box);
  box.replaceChildren(legend, ...['each', 'total'].map(v => h('span', {},
    h('input', { type: 'radio', name: 'scope', id: `scope-${v}`, value: v, onchange: () => change({ scope: v }) }),
    h('label', { for: `scope-${v}` }, t('scope.' + v)))));
}

/* ---------- Ajustes ---------- */
const refs = {};
function toggle(key, label, hint, set = v => change({ [key]: v })) {
  refs[key] = h('input', { type: 'checkbox', onchange: e => set(e.target.checked) });
  return h('label', { class: 'opt switch' }, h('span', {}, t(label), hint && h('small', {}, t(hint))), refs[key], h('i', { 'aria-hidden': 'true' }));
}
function count(key, label, min, max) {
  refs[key] = h('input', { type: 'text', inputmode: 'numeric', id: `opt-${key}`, placeholder: t('opt.none'), autocomplete: 'off', onchange: e => {
    const v = Math.round(parseNumber(e.target.value));
    change({ [key]: v ? Math.max(min, Math.min(max, v)) : null });
  } });
  return h('div', { class: 'opt' }, h('label', { for: `opt-${key}` }, t(label)), h('div', { class: 'field count' }, refs[key]));
}
/** Con varios archivos ya se descarga un ZIP: no hay nada que volver a comprimir. */
function setZip(zip) { if (!single()) applied.zip = zip; change({ zip }); }
function drawSettings() {
  refs.other = h('input', { type: 'text', inputmode: 'decimal', id: 'opt-other', placeholder: t('opt.none'), autocomplete: 'off', onchange: e => {
    const v = parseNumber(e.target.value);
    change({ other: v ? Math.max(MIN_LIMIT, Math.min(MAX_LIMIT, Math.round(v * 1e6))) : null });
  } });
  refs.otherLabel = h('label', { for: 'opt-other' });
  refs.otherRow = h('div', { class: 'opt' }, refs.otherLabel, h('div', { class: 'field count' }, refs.other, h('span', {}, 'MB')));
  refs.langs = h('div', { class: 'pickables', role: 'group', 'aria-label': t('opt.ocrLangs') }, OCR_LANGS.map(l => h('span', { class: 'pickable' },
    h('input', { type: 'checkbox', id: `ocr-${l}`, value: l, onchange: () => {
      const on = OCR_LANGS.filter(x => document.getElementById(`ocr-${x}`).checked);
      change({ ocrLangs: on.length ? on : null });
    } }),
    h('label', { for: `ocr-${l}` }, t('lang.' + l)))));
  $('#settingsBody').replaceChildren(
    h('div', {}, refs.otherRow, count('maxFiles', 'opt.maxFiles', 1, 999), toggle('zip', 'opt.zip', 'opt.zipHint', setZip), toggle('plainNames', 'opt.plain'), count('maxName', 'opt.maxName', 12, 255)),
    h('div', {}, toggle('ocr', 'opt.ocr', 'opt.ocrHint'), refs.langs, toggle('pdfa', 'opt.pdfa', 'opt.pdfaHint')));
}

const put = (input, value) => { if (document.activeElement !== input) input.value = value; };
export function sync() {
  const { auto } = settings, custom = !auto && (customOpen || !PRESETS.includes(settings.limit));
  document.getElementById(auto ? 'sAuto' : custom ? 'sOther' : `s${settings.limit}`).checked = true;
  $('#custom').hidden = !custom;
  if (!custom || (!$('#custom').contains(document.activeElement) && $('#customValue').validity.valid)) {
    $('#customValue').setCustomValidity('');
    const mb = settings.limit >= 1e6;
    $(mb ? '#unitMB' : '#unitKB').checked = true;
    $('#customValue').value = plainNumber(settings.limit / (mb ? 1e6 : 1e3));
  }
  document.getElementById(`scope-${settings.scope}`).checked = true;
  setText($('#under'), auto ? t('limit.asIs') : t('limit.under', { b: settings.limit }));
  /* Con un solo archivo, repartir el límite no significa nada. */
  $('#scope').hidden = session.items.length > 0 && single();
  $('#scope').disabled = auto; // sin límite no hay nada que repartir, pero se queda para que la fila no salte
  refs.otherRow.hidden = $('#scope').hidden && !settings.other;
  setText(refs.otherLabel, t(settings.scope === 'total' ? 'opt.otherEach' : 'opt.otherTotal'));
  put(refs.other, settings.other ? plainNumber(settings.other / 1e6) : '');
  put(refs.maxFiles, settings.maxFiles || ''); put(refs.maxName, settings.maxName || '');
  for (const k of ['zip', 'ocr', 'pdfa', 'plainNames']) refs[k].checked = settings[k];
  refs.langs.hidden = !settings.ocr;
  for (const l of OCR_LANGS) $(`#ocr-${l}`).checked = ocrLangs().includes(l);
  const n = activeExtras();
  $('#optCount').hidden = !n; $('#optCount').replaceChildren(String(n), h('span', {}, t('opt.active')));
}

export function drawLimits() { drawChips(); drawScope(); drawSettings(); sync(); }

export function initLimits() {
  drawLimits();
  $('#settings').addEventListener('click', e => {
    const open = $('#settingsBody').hidden;
    $('#settingsBody').hidden = !open; e.currentTarget.setAttribute('aria-expanded', String(open));
  });
  $('#customValue').addEventListener('input', readCustom);
  $('#customUnit').addEventListener('change', readCustom);
  $('#customValue').addEventListener('change', validCustom);
  /* Intro en un tamaño equivale a pulsar «Comprimir». */
  $('.controls').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('#customValue, #chips input, #scope input') && awaiting()) { e.preventDefault(); compressNow(); } });
  let last = '';
  onChange(() => { const now = settings.scope + single(); if (now !== last) { last = now; sync(); } });
}
