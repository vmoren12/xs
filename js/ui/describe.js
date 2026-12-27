/* Traduce el estado de un archivo a frases. Una sola fuente para la lista y la vista previa. */
import { msg, tr } from '../i18n.js';
import { settings } from '../settings.js';
import { canForce, eachCap, locked, overLimit, result, session, sizeOf, stateOf, totalCap } from '../session.js';

const limitFor = () => isFinite(eachCap()) ? eachCap() : totalCap();
export const isTextLoss = it => it.type === 'pdf' && it.textFloor > it.floor * 1.02;

/** @returns {{tone: 'busy'|'idle'|'ok'|'ask'|'bad', text: string}} */
export function status(it) {
  const st = stateOf(it), aud = it.type === 'aud';
  if (st === 'error') return { tone: 'bad', text: tr(it.err) };
  if (st === 'busy') return { tone: 'busy', text: tr(it.busy) };
  if (st === 'wait') return { tone: 'idle', text: tr(msg(session.stopped ? 'dock.stopped' : 'st.wait')) };
  if (st === 'locked') return { tone: 'ask', text: tr(msg('st.locked')) };
  if (it.decide) return { tone: 'ask', text: tr(!canForce(it) ? it.lo > it.orig * .95 ? msg('st.stuck') : msg('st.least', { s: sizeOf(it) }) : msg(aud ? 'st.decideAud' : isTextLoss(it) ? 'st.decideText' : 'st.decide', { b: limitFor() })) };
  if (st === 'kept') return { tone: 'ok', text: tr(msg(it.type === 'other' ? 'st.other' : 'st.kept')) };
  const r = result(it), parts = r.kind === 'parts';
  const L = [parts ? msg('st.parts', { n: r.parts.length }) : r.zone === 'original' ? msg('st.kept') : msg('st.' + r.zone + (aud && ['safe', 'legible', 'forced'].includes(r.zone) ? 'Aud' : ''))];
  if (r.raster && !r.ocr?.n) L.push(msg('st.raster'));
  if (it.check.signed && r.zone !== 'original') L.push(msg('st.unsigned'));
  if (overLimit(it)) L.push(msg('st.over', { b: limitFor() }));
  return { tone: r.zone === 'forced' ? 'bad' : 'ok', text: tr(L) };
}

/** Avisos sobre el archivo y notas sobre lo que se le ha hecho. */
export function notes(it) {
  const c = it.check || {}, r = result(it), L = [], warn = k => L.push({ warn: true, text: tr(msg(k)) }), note = m => L.push({ text: tr(m) });
  const extras = settings.ocr || settings.pdfa;
  if (c.js || c.launch) warn('warn.actions');
  if (c.macros) warn('warn.macros');
  if (c.attach) warn('warn.attach');
  if (c.encrypted && !c.needsPassword && extras) warn('warn.encrypted');
  if (c.pdfa && !settings.pdfa && r && r.zone !== 'original') warn('warn.pdfa');
  if (it.type === 'pdf' && locked(it) && extras) warn('warn.signedKept');
  if (r?.kind === 'parts') { warn('warn.split'); if (c.form) warn('warn.form'); }
  if (r?.ocr) note(r.ocr.n ? msg('note.ocr', r.ocr) : msg('note.ocrEmpty'));
  if (r?.pdfa) note(msg('note.pdfa'));
  r?.notes?.forEach(note);
  return L;
}
