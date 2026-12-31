/* Traduce el estado de un archivo a frases. Una sola fuente para la lista y la vista previa. */
import { msg, tr } from '../i18n.js';
import { AUTO_MIN } from '../config.js';
import { applied, settings } from '../settings.js';
import { canForce, eachLimit, forecastSize, locked, overLimit, readable, result, session, sizeOf, stateOf, totalLimit } from '../session.js';

const limitFor = () => isFinite(eachLimit()) ? eachLimit() : totalLimit();
export const isTextLoss = it => it.type === 'pdf' && it.textFloor > it.floor * 1.02;

/** Recién cargado: lo que se sabe de él antes de comprimirlo. */
function loaded(it) {
  const c = it.check || {}, L = [];
  if (it.type === 'other') return { tone: 'idle', text: tr(msg('st.other')) };
  if (c.pages) L.push(msg('st.pages', { n: c.pages }));
  if (c.signed) L.push(msg('st.signed'));
  else if (settings.auto && !(it.measured && forecastSize(it) < readable(it) * .99)) {
    const s = forecastSize(it);
    if (it.orig <= AUTO_MIN) L.push(msg('st.light'));
    else if (s !== null) L.push(s < it.orig ? msg('st.goes', { s }) : msg('st.optimal'));
    else if (it.job) L.push(msg('st.count'));
  } else if (it.measured) {
    const s = readable(it), own = settings.auto ? settings.other : settings.scope === 'each' || session.items.length === 1 ? settings.limit : settings.scope === 'total' && settings.other;
    if (s > it.orig * .95) L.push(msg('st.stuck'));
    else if (own && own < s * .99) return { tone: 'ask', text: tr(msg('st.below', { b: own, s, img: it.type === 'img' })) };
    else L.push(msg('st.from', { s, img: it.type === 'img' }));
  } else if (it.job && it.type === 'pdf') L.push(msg('st.study'));
  return { tone: 'idle', text: tr(L.length ? L : msg('st.new')) };
}

/** Por qué se ha quedado como estaba. */
const kept = it => !applied.auto ? msg('st.kept') : locked(it) ? msg('st.locked') : [msg(it.orig <= AUTO_MIN ? 'st.light' : 'st.optimal'), msg('st.same')];

/** @returns {{tone: 'busy'|'idle'|'ok'|'ask'|'bad', text: string}} */
export function status(it) {
  const st = stateOf(it), aud = it.type === 'aud';
  if (st === 'error') return { tone: 'bad', text: tr(it.err) };
  if (st === 'busy') return { tone: 'busy', text: tr(it.busy) };
  if (st === 'new') return loaded(it);
  if (st === 'wait') return { tone: 'idle', text: tr(msg(session.stopped ? 'st.new' : 'st.wait')) };
  if (st === 'locked') return { tone: 'ask', text: tr(msg('st.locked')) };
  if (it.decide) return { tone: 'ask', text: tr(!canForce(it) ? it.lo > it.orig * .95 ? msg('st.stuck') : msg('st.least', { s: sizeOf(it) }) : msg(aud ? 'st.decideAud' : isTextLoss(it) ? 'st.decideText' : 'st.decide', { b: limitFor() })) };
  if (st === 'kept') return { tone: 'ok', text: tr(it.type === 'other' ? msg('st.other') : kept(it)) };
  const r = result(it), parts = r.kind === 'parts';
  const L = [parts ? msg('st.parts', { n: r.parts.length }) : r.zone === 'original' ? kept(it) : msg('st.' + r.zone + (aud && ['safe', 'legible', 'forced'].includes(r.zone) ? 'Aud' : ''))];
  if (r.raster && !r.ocr?.n) L.push(msg('st.raster'));
  if (it.check.signed && r.zone !== 'original') L.push(msg('st.unsigned'));
  if (overLimit(it)) L.push(msg('st.over', { b: limitFor() }));
  return { tone: r.zone === 'forced' ? 'bad' : 'ok', text: tr(L) };
}

/** Avisos sobre el archivo y notas sobre lo que se le ha hecho. */
export function notes(it) {
  const c = it.check || {}, r = result(it), L = [], warn = k => L.push({ warn: true, text: tr(msg(k)) }), note = m => L.push({ text: tr(m) });
  const extras = it.go && (applied.ocr || applied.pdfa);
  if (c.js || c.launch) warn('warn.actions');
  if (c.macros) warn('warn.macros');
  if (c.attach) warn('warn.attach');
  if (c.encrypted && !c.needsPassword && extras) warn('warn.encrypted');
  if (c.pdfa && !applied.pdfa && r && r.zone !== 'original') warn('warn.pdfa');
  if (it.type === 'pdf' && locked(it) && extras) warn('warn.signedKept');
  if (r?.kind === 'parts') { warn('warn.split'); if (c.form) warn('warn.form'); }
  if (r?.ocr) note(r.ocr.n ? msg('note.ocr', r.ocr) : msg('note.ocrEmpty'));
  if (r?.pdfa) note(msg('note.pdfa'));
  r?.notes?.forEach(note);
  return L;
}
