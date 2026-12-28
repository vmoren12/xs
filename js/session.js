/* La lista de archivos y su cola de trabajo: revisar → medir → repartir el límite → comprimir.
   Siempre se comprime desde el original (item.file), nunca desde un resultado anterior. */
import { MARGIN, STALE } from './config.js';
import { errorMsg, msg, t } from './i18n.js';
import { nameRules, settings } from './settings.js';
import { outputName, uniqueNames } from './lib/format.js';
import { sleep } from './lib/dom.js';
import { analyze, check, press } from './core/engine.js';
import { audioZones } from './core/audio.js';
import { heavyLimit } from './core/device.js';
import { outExt, typeOf } from './core/filetypes.js';
import { mergeToPdf } from './core/pdf-merge.js';
import { canSplit, pressSplit } from './core/pdf-split.js';
import { reserve, wantsExtras } from './core/pdf-extras.js';
import { buildZip, expandZip, zipOverhead } from './core/zip.js';

export const session = {
  items: [],
  selected: null,
  /** true mientras la cola trabaja. */
  working: false,
  /** true mientras se abre un ZIP o se crea un ejemplo, antes de que haya archivos en la lista. */
  opening: false,
  stopped: false,
  /** Total con el que se aceptó pasarse (accepted) o apretar por debajo de lo legible (hard). */
  accepted: 0,
  hard: 0,
  /** La suma no cabe en el total ni con la máxima compresión legible. */
  short: false,
  zipName: null,
  note: null,
  undo: null,
  saved: true
};

let run = 0, seq = 0, timer = 0, batch = new Set(), reached = 0;
const listeners = new Set();
export const onChange = fn => listeners.add(fn);
const emit = (what = 'all', item = null) => listeners.forEach(fn => fn(what, item));

/* ---------- Elementos ---------- */
function newItem(file) {
  const type = typeOf(file), other = !type || type === 'zip', orig = other && file.packed ? Math.min(file.size, file.packed) : file.size;
  return {
    id: ++seq, file, type: other ? 'other' : type, orig, check: other ? {} : null, A: null, measured: false,
    safe: orig, floor: orig, min: orig, textFloor: 0, pages: 0, scanPages: null, canSplit: false,
    /** Lo que la persona ha decidido: null (automático) o { kind: 'safe' | 'floor' | 'limit' | 'size', size }.
        aim y from vienen de los botones − y +: véase nudgeTo. */
    pick: null,
    explore: false, breakSignature: false, flat: false, split: false, profile: 'voice',
    cap: orig, eff: orig, lo: orig, mn: orig, sf: orig, hi: orig, top: orig, decide: false,
    res: null, resKey: '', resCap: 0, err: null, busy: null
  };
}
const dropAnalysis = it => { try { it.A?.pdf?.destroy(); } catch { /* ya estaba cerrado */ } it.A = null; };
const byId = id => session.items.find(i => i.id === id);
export const selected = () => byId(session.selected) || null;

/** Firmado y sin permiso para romper la firma: no se toca. */
export const locked = it => !it.err && !!it.check?.signed && !it.breakSignature;
export const lockedTooBig = it => locked(it) && it.orig > eachCap();

/* ---------- Límites ---------- */
export const zipOn = () => settings.scope === 'zip' && session.items.length > 0;
const pathOf = it => it.file.zipPath || it.file.name;
export function totalCap() {
  if (zipOn()) return Math.max(1000, settings.limit - zipOverhead(session.items.map(pathOf)));
  return settings.scope === 'each' ? settings.other || Infinity : settings.limit;
}
/** Límite de cada archivo. El total solo cuenta como tal si hay un único archivo: con varios, se reparte. */
export function eachCap() {
  const own = zipOn() ? Infinity : settings.scope === 'each' ? settings.limit : settings.other || Infinity;
  return session.items.length > 1 ? own : Math.min(totalCap(), own);
}

const up = b => Math.ceil(b / MARGIN);
const flatPages = it => it.check?.pages || it.pages || 1;
/** Bytes que añadirán OCR y PDF/A. */
const extra = it => it.type !== 'pdf' || locked(it) || !it.check ? 0 : reserve(it.check, it.flat ? flatPages(it) : it.scanPages ?? flatPages(it), it.flat);
const base = it => (it.flat ? Math.max(it.orig, flatPages(it) * 350e3) : it.orig) + extra(it);
const optKey = it => `${it.type === 'pdf' && wantsExtras(it.check) ? `${+settings.ocr}${+settings.pdfa}${(settings.ocrLangs || []).join()}` : ''}|${+it.flat}|${it.split ? settings.maxFiles || 1 : ''}|${it.type === 'aud' ? it.profile : ''}`;

/** Tamaños de referencia del elemento, con lo que haya que añadirle. */
function bounds(it, P) {
  const ex = extra(it), top = base(it), at = b => Math.min(top, up(b) + ex);
  it.top = top; it.hi = Math.min(top, P);
  if (it.flat) {
    const pp = flatPages(it) * 1000 + ex;
    it.mn = Math.min(top, 50 * pp); it.lo = Math.min(top, 90 * pp); it.sf = Math.min(top, 180 * pp);
  } else {
    it.mn = at(it.min); it.lo = at(Math.max(it.floor, it.textFloor)); it.sf = Math.max(it.lo, at(it.safe));
  }
}
const pickedCap = it => ({ safe: it.sf, floor: it.lo, limit: Math.max(it.mn, it.hi), size: Math.max(it.mn, Math.min(it.top, it.pick.size)) })[it.pick.kind];

/** Reparto del total: los pequeños no se tocan y el recorte recae en los que más pesan,
    sin bajar de la calidad segura mientras sea posible. */
function allocate() {
  const P = eachCap(), T = totalCap(), auto = [];
  let R = T;
  session.short = false;
  if (session.hard !== T) session.hard = 0;
  if (session.accepted !== T) session.accepted = 0;
  for (const it of session.items) {
    it.decide = false;
    if (it.err) { it.cap = it.eff = 0; continue; }
    if (!it.check || locked(it) || it.type === 'other') { it.cap = it.eff = it.orig; R -= it.orig; continue; }
    bounds(it, P);
    if (it.split) { it.cap = it.eff = Math.min(P, it.orig); R -= sizeOf(it); continue; }
    if (it.pick) { it.cap = it.eff = pickedCap(it); R -= it.eff; continue; }
    auto.push(it);
  }
  const S = f => auto.reduce((s, i) => s + f(i), 0);
  const hi = i => i.hi, sf = i => Math.min(i.sf, i.hi), lo = i => Math.min(i.lo, i.hi), mn = i => Math.min(i.mn, i.hi);
  const ratio = (a, b) => Math.max(0, Math.min(1, (R - a) / ((b - a) || 1)));
  if (S(hi) <= R) auto.forEach(i => { i.cap = i.hi; });
  else if (S(sf) <= R) {
    let a = 0, b = Math.max(0, ...auto.map(hi));
    const at = L => i => Math.max(sf(i), Math.min(hi(i), L));
    for (let k = 0; k < 50; k++) { const m = (a + b) / 2; if (S(at(m)) <= R) a = m; else b = m; }
    auto.forEach(i => { i.cap = Math.floor(at(a)(i)); });
  } else if (S(lo) <= R) {
    const f = ratio(S(lo), S(sf));
    auto.forEach(i => { i.cap = Math.floor(lo(i) + f * (sf(i) - lo(i))); });
  } else if (session.hard) {
    const f = ratio(S(mn), S(lo));
    auto.forEach(i => { i.cap = Math.floor(mn(i) + f * (lo(i) - mn(i))); });
  } else {
    auto.forEach(i => { i.cap = lo(i); });
    session.short = !session.accepted;
  }
  for (const it of auto) {
    it.eff = it.cap;
    if (it.cap >= it.lo - 1 || !it.measured) continue;
    if (session.hard && it.hi >= it.lo - 1) { it.eff = Math.max(it.mn, it.cap); continue; }
    it.eff = it.lo; it.decide = true; // el límite obliga a bajar de lo legible: se propone lo legible y se pregunta
  }
}

/** ¿Hay que comprimirlo o prepararlo, o ya cumple tal cual? */
const untouched = it => locked(it) || it.type === 'other' || (!it.split && it.eff >= base(it) && optKey(it) === '|0||' + (it.type === 'aud' ? it.profile : ''));
const levelFor = it => {
  if (it.eff >= base(it)) return 0;
  if (it.flat) return it.eff >= it.sf ? 0 : it.eff >= it.lo ? 1 : 2;
  const B = (it.eff - extra(it)) * MARGIN + 1;
  return B >= it.safe && B >= it.textFloor ? 0 : B >= it.floor ? 1 : 2;
};
/** El resultado sigue valiendo si cabe en el tamaño actual y no se ha ganado un margen apreciable. A mano, cada cambio cuenta. */
const fresh = it => !!it.res && it.resKey === optKey(it) && (it.split || it.resCap === it.eff || (it.pick?.kind !== 'size' && it.res.outBytes <= it.eff && it.eff <= it.resCap * 1.03));

const needsPress = it => !it.err && it.check && !untouched(it) && !fresh(it);
function needsMeasure(it, sum, T, P) {
  if (it.measured || it.err || !it.check || locked(it) || it.type === 'other') return false;
  return base(it) > P || it.pick || it.explore || it.split || it.flat || (sum > T && it.orig > 60e3);
}

/** 'error' | 'wait' | 'busy' | 'locked' | 'kept' | 'done' */
export function stateOf(it) {
  if (it.err) return 'error';
  if (it.busy) return 'busy';
  if (!it.check) return 'wait';
  if (lockedTooBig(it)) return 'locked';
  if (untouched(it)) return 'kept';
  return fresh(it) ? 'done' : 'wait';
}
export const result = it => stateOf(it) === 'done' ? it.res : null;
export const sizeOf = it => it.err ? 0 : fresh(it) && !untouched(it) ? it.res.outBytes : Math.min(it.eff, it.orig);
export const overLimit = it => { const r = result(it), P = eachCap(); return r?.kind === 'parts' ? r.parts.some(p => p.outBytes > P) : (r ? r.outBytes : it.orig) > P; };

const isPending = it => ['wait', 'busy'].includes(stateOf(it));
export const isBusy = () => session.working || session.opening;

const begin = () => { batch = new Set(session.items.filter(isPending)); reached = 0; };
/** Avance de la tanda en curso, de 0 a 1. Cada archivo pasa por revisar, medir y comprimir. Nunca retrocede. */
export function advance() {
  const L = session.items.filter(i => batch.has(i) || isPending(i));
  const done = i => {
    if (!isPending(i)) return 1;
    const p = i.busy?.p, from = i.measured ? .4 : i.check ? .1 : 0;
    return from + (p?.n ? (1 - from) * .9 * (p.i - 1) / p.n : 0);
  };
  return (reached = Math.max(reached, L.length ? L.reduce((s, i) => s + done(i), 0) / L.length : 0));
}

/* ---------- Cola ---------- */
export function update(delay = 0) {
  clearTimeout(timer);
  if (delay) { run++; timer = setTimeout(update, delay); return; }
  session.stopped = false;
  work();
}
async function work() {
  const id = ++run, stale = () => id !== run;
  session.items.forEach(i => { i.busy = null; });
  session.working = true; session.saved = false;
  allocate();
  begin(); emit();
  try {
    for (const it of session.items) if (!it.check && !it.err) { await step(it, msg('busy.check'), stale, () => inspect(it)); if (stale()) return; allocate(); emit(); }
    for (let it; (it = nextToMeasure());) { await step(it, msg('busy.measure'), stale, () => measure(it, stale)); if (stale()) return; allocate(); emit(); }
    for (let it; (it = nextToPress());) { await step(it, msg('busy.press'), stale, () => compress(it, stale)); if (stale()) return; allocate(); emit(); }
  } finally {
    if (!stale()) { session.working = false; emit(); }
  }
}
async function step(it, message, stale, fn) {
  it.busy = message; emit('busy', it);
  await sleep(10);
  try { if (!stale()) await fn(); }
  catch (e) {
    if (e === STALE || stale()) return;
    console.error(e);
    it.err = errorMsg(e); it.res = null;
  } finally { if (!stale()) it.busy = null; }
}
const first = list => list.find(i => i.id === session.selected) || list[0];
function nextToMeasure() {
  const P = eachCap(), T = totalCap(), sum = session.items.reduce((s, i) => s + (i.err ? 0 : Math.min(base(i), P)), 0);
  return first(session.items.filter(i => needsMeasure(i, sum, T, P)));
}
const nextToPress = () => first(session.items.filter(needsPress));

async function inspect(it) {
  const c = await check(it.file, it.type);
  it.check = c;
  if (c.needsPassword) it.err = msg('err.password');
}
const progress = (it, stale) => (p, m) => { if (stale()) throw STALE; if (m) { it.busy = m; emit('busy', it); } };

async function measure(it, stale) {
  const A = await analyze(it.file, it.type, progress(it, stale), stale, it.profile);
  if (stale()) { A.pdf?.destroy(); throw STALE; }
  dropAnalysis(it);
  it.A = A; it.measured = true; it.pages = A.pages; it.canSplit = canSplit(A);
  if (A.kind === 'pdf') it.scanPages = A.encrypted ? 0 : A.scan.length;
  applyZones(it, A);
  it.info = { kind: A.kind, pages: A.pages, scan: A.scan?.length, hasText: A.hasText, mixed: A.mixed, imgShare: A.imgBytes ? A.imgBytes / A.origBytes : 0, lossless: A.lossless?.length, images: A.images, W: A.W, H: A.H, dur: A.dur, heavyPage: heaviest(A.pageWeight) };
  if (session.items.reduce((s, i) => s + i.orig, 0) > heavyLimit()) dropAnalysis(it);
}
function applyZones(it, A) {
  it.safe = Math.min(A.safe, it.orig); it.floor = Math.min(A.floor, it.safe); it.min = Math.min(A.min, it.floor);
  it.textFloor = Math.min(A.textFloor || 0, it.orig);
}
const heaviest = w => w?.length ? Math.max(0, w.indexOf(Math.max(...w))) : 0;

async function compress(it, stale) {
  const tick = progress(it, stale), key = optKey(it), kept = !!it.A;
  /* Copia superficial: comparte lo ya calculado, pero un trabajo caducado no puede cambiarle el límite a este. */
  const A = { ...(it.A || await analyze(it.file, it.type, tick, stale, it.profile)), check: it.check, flat: it.flat, cap: it.eff, fine: it.pick?.kind === 'size' };
  try {
    if (A.kind === 'pdf' && it.scanPages == null) it.scanPages = A.encrypted ? 0 : A.scan.length;
    let r = it.split ? await pressSplit(A, settings.maxFiles, tick, stale) : await press(A, levelFor(it), tick, stale);
    if (it.pick?.from) r = await untilBigger(it, A, r, tick, stale);
    if (stale()) throw STALE;
    if (it.split && r.kind !== 'parts') { it.split = false; it.resKey = optKey(it); } else it.resKey = key;
    it.res = r; it.resCap = A.cap;
  } finally { if (!kept) A.pdf?.destroy(); }
}

/** Con el botón +, si el tamaño pedido da el mismo resultado que había, sigue hasta el siguiente que exista. */
async function untilBigger(it, A, r, tick, stale) {
  const { pick, res: before } = it, step = Math.max(5e3, pick.aim - pick.from), start = performance.now();
  for (let k = 1; k < 12 && r.outBytes <= pick.from && it.eff < it.top && performance.now() - start < 6000; k++) {
    if (stale()) throw STALE;
    pick.aim += step * k; pick.size = up(pick.aim) + extra(it);
    A.cap = it.eff = pickedCap(it);
    if (it.eff >= base(it)) break; // ya es el original
    r = await press(A, levelFor(it), tick, stale);
  }
  return r.outBytes < pick.from && before?.outBytes === pick.from && it.resKey === optKey(it) ? before : r; // nunca a menos
}

export function stop() { run++; clearTimeout(timer); session.stopped = true; session.working = false; session.items.forEach(i => { i.busy = null; }); emit(); }

/* ---------- Añadir, quitar, unir ---------- */
const remember = () => { session.undo = { items: session.items, zipName: session.zipName, selected: session.selected }; };

export async function addFiles(list) {
  const all = [...list];
  if (!all.length) return;
  const usable = all.filter(typeOf), dropped = all.length - usable.length;
  session.note = !usable.length ? msg('note.unsupported') : dropped ? msg('note.dropped', { n: dropped }) : null;
  if (!usable.length) { emit(); return; }
  const files = [];
  for (const f of usable) {
    if (typeOf(f) !== 'zip') { files.push(f); continue; }
    session.note = msg('busy.zip'); session.opening = true; begin(); emit();
    try {
      files.push(...await expandZip(f));
      session.zipName ||= f.name;
      if (!session.items.length) settings.scope = 'zip'; // no se guarda: vuelve a su sitio al vaciar
      session.note = null;
    } catch (e) { console.error(e); session.note = errorMsg(e, 'err.zipBroken'); }
  }
  session.opening = false;
  const key = f => (f.zipPath || f.name) + '|' + f.size, have = new Set(session.items.map(i => key(i.file)));
  const items = files.filter(f => !have.has(key(f))).map(newItem);
  if (items.length < files.length) session.note = msg('note.repeated');
  if (!items.length) { emit(); return; }
  session.undo = null;
  session.items = [...session.items, ...items];
  if (!selected()) session.selected = items[0].id;
  update();
}

export function removeItem(it) {
  remember();
  const i = session.items.indexOf(it);
  session.items = session.items.filter(x => x !== it);
  if (session.selected === it.id) session.selected = (session.items[i] || session.items[i - 1])?.id ?? null;
  session.note = msg('note.removed', { name: it.file.name });
  session.items.length ? update() : reset();
}
export function clearAll() { remember(); session.items = []; session.note = msg('note.cleared'); reset(); }
function reset() {
  run++; clearTimeout(timer);
  Object.assign(session, { items: [], selected: null, working: false, accepted: 0, hard: 0, short: false, zipName: null, saved: true });
  if (settings.scope === 'zip') settings.scope = 'each';
  emit();
}
export function undo() {
  const u = session.undo; if (!u) return;
  Object.assign(session, u, { undo: null, note: null });
  if (session.zipName) settings.scope = 'zip';
  update();
}

const live = () => session.items.filter(i => !i.err);
export const canMerge = () => !session.working && live().length > 1 && live().every(i => i.type === 'img' || (i.type === 'pdf' && i.check && !i.check.encrypted && !locked(i)));
export async function mergeAll() {
  const id = ++run, items = live();
  session.working = true; session.note = msg('busy.merge'); begin(); emit();
  try {
    const f = await mergeToPdf(items, t('file.merged') + '.pdf');
    if (id !== run) return;
    replaceWith([f], msg('note.merged', { n: items.length }));
  } catch (e) {
    if (id !== run) return;
    console.error(e); session.working = false; session.note = msg('err.merge'); emit();
  }
}
export async function photoToPdf(it) {
  const id = ++run;
  it.busy = msg('busy.merge'); session.working = true; begin(); emit();
  try {
    const f = await mergeToPdf([it], it.file.name.replace(/\.[^.]+$/, '') + '.pdf');
    if (id !== run) return;
    if (it.file.zipPath) f.zipPath = it.file.zipPath.replace(/\.[^./]+$/, '') + '.pdf';
    remember();
    const n = newItem(f);
    session.items = session.items.map(i => i === it ? n : i);
    if (session.selected === it.id) session.selected = n.id;
    session.note = msg('note.converted');
    update();
  } catch (e) { if (id !== run) return; console.error(e); it.busy = null; session.note = errorMsg(e, 'err.merge'); update(); }
}
function replaceWith(files, note) {
  remember();
  session.items = files.map(newItem); session.selected = session.items[0].id; session.zipName = null; session.note = note;
  if (settings.scope === 'zip') settings.scope = 'each';
  update();
}

/* ---------- Decisiones ---------- */
export const select = id => { session.selected = id; emit('select'); };
export function choose(it, pick, delay = 0) { it.pick = pick; it.split = false; session.note = null; update(delay); }
/** Mueve el tamaño un poco: aim es lo que debe pesar el resultado y from, al subir, lo que pesa ahora. */
export const nudgeTo = (it, aim, from = 0) => choose(it, { kind: 'size', size: aim < it.top ? Math.min(up(aim) + extra(it), it.top - 1) : it.top, aim, from }, 600);
export const undecided = () => session.items.filter(i => i.decide);
/** ¿Se puede bajar más de lo que se sugiere? */
export const canForce = it => it.mn < it.lo * .97;
/** Acepta la sugerencia (kind 'floor') o aprieta hasta el límite (kind 'limit') en todos los que esperan. */
export function decideAll(kind) {
  undecided().forEach(i => { i.pick = { kind: kind === 'limit' && !canForce(i) ? 'floor' : kind }; });
  update();
}
export const acceptTotal = () => { session.accepted = totalCap(); update(); };
export const forceTotal = () => { session.hard = totalCap(); update(); };
const free = it => !it.err && !it.pick && !it.split && it.type !== 'other' && !locked(it);
/** ¿Se puede reducir más el conjunto? ¿Llegaría a caber apretando al máximo? */
export const totalCanForce = () => session.items.some(i => free(i) && canForce(i));
export const totalReachable = () => session.items.reduce((s, i) => s + (i.err ? 0 : free(i) ? Math.min(i.mn, i.hi) : i.eff), 0) <= totalCap();
export function setFlag(it, patch) { Object.assign(it, patch); it.res = null; if ('breakSignature' in patch) it.err = null; if ('split' in patch) it.pick = null; update(); }
export function setProfile(it, profile) { it.profile = profile; if (it.A) applyZones(it, audioZones(it.A, profile)); else it.measured = false; it.pick = null; update(); }

/* ---------- Salida ---------- */
/** Archivos listos para descargar. Sin argumento, los de toda la lista. */
function outputs(only = null) {
  const out = [], rules = nameRules();
  for (const it of only ? [only] : session.items) {
    const st = stateOf(it);
    if (st !== 'done' && st !== 'kept') continue;
    const suffix = t('file.suffix') + (it.check.signed && st === 'done' ? t('file.unsigned') : ''), r = it.res, path = pathOf(it);
    if (st === 'kept' || r.zone === 'original') out.push({ name: outputName(it.file.name, rules), size: it.orig, blob: it.file, path });
    else if (r.kind === 'parts') r.parts.forEach((p, k) => out.push({ name: outputName(it.file.name, { ...rules, suffix: `_${k + 1}`, ext: '.pdf' }), size: p.outBytes, blob: p.data, path, part: k + 1 }));
    else out.push({ name: outputName(it.file.name, { ...rules, suffix, ext: outExt(it.file, it.type) }), size: r.outBytes, blob: r.data, path });
  }
  return uniqueNames(out, rules.max);
}

/** Lo que se guarda: un archivo suelto o un ZIP. */
export async function packageFor(only = null) {
  const files = outputs(only), rules = nameRules();
  if (!only && zipOn()) return { name: outputName(session.zipName || t('file.bundle') + '.zip', { ...rules, suffix: t('file.suffix'), ext: '.zip' }), blob: await buildZip(files), zip: true };
  if (files.length === 1) return files[0];
  const name = only ? outputName(only.file.name, { ...rules, ext: '.zip' }) : t('file.bundle') + '.zip';
  return { name, blob: await buildZip(files.map(({ name, blob }) => ({ name, blob }))) };
}

export function totals() {
  const L = live();
  return {
    before: L.reduce((s, i) => s + i.orig, 0), after: L.reduce((s, i) => s + sizeOf(i), 0), cap: totalCap(),
    files: L.reduce((s, i) => s + (result(i)?.parts?.length || 1), 0), ready: session.items.filter(i => ['done', 'kept'].includes(stateOf(i)) && !i.decide).length,
    pending: session.items.filter(isPending).length
  };
}
export const refresh = () => emit();
