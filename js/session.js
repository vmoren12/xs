/* La lista de archivos y su cola de trabajo: revisar → medir → repartir el límite → comprimir.
   Al cargarlos solo se revisan. Se comprimen al pulsar «Comprimir» (start), con los ajustes de ese momento (applied).
   Siempre se comprime desde el original (item.file), nunca desde un resultado anterior. */
import { AUTO_GAIN, AUTO_MIN, MARGIN, STALE } from './config.js';
import { errorMsg, msg, t } from './i18n.js';
import { applied, applySettings, borrowScope, nameRules, ocrLangs, returnScope, settings, settingsChanged } from './settings.js';
import { outputName, uniqueNames } from './lib/format.js';
import { sleep } from './lib/dom.js';
import { analyze, check, press } from './core/engine.js';
import { audioZones } from './core/audio.js';
import { heavyLimit, studyLimit } from './core/device.js';
import { outExt, typeOf } from './core/filetypes.js';
import { mergeToPdf } from './core/pdf-merge.js';
import { canSplit, pressSplit } from './core/pdf-split.js';
import { reserve, wantsExtras } from './core/pdf-extras.js';
import { buildZip, expandZip, zipOverhead } from './core/zip.js';

export const session = {
  items: [],
  selected: null,
  /** true mientras la cola comprime. Revisar y analizar por adelantado no cuenta: no bloquea nada. */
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

let run = 0, seq = 0, batch = new Set(), reached = 0;
const listeners = new Set();
export const onChange = fn => listeners.add(fn);
const emit = (what = 'all', item = null) => listeners.forEach(fn => fn(what, item));

/* ---------- Elementos ---------- */
function newItem(file) {
  const type = typeOf(file), other = !type || type === 'zip', orig = other && file.packed ? Math.min(file.size, file.packed) : file.size;
  return {
    id: ++seq, file, type: other ? 'other' : type, orig, check: other ? {} : null, A: null, measured: false,
    /** Ya se ha pedido comprimirlo. Hasta entonces no cuenta en el reparto. */
    go: false,
    /** Análisis en marcha. Lo comparten el de por adelantado y el de la cola. */
    job: null, studied: false,
    /** Hay que medirlo antes de saber si cabe. */
    due: false,
    safe: orig, floor: orig, min: orig, textFloor: 0, pages: 0, scanPages: null, canSplit: false,
    /** Lo que la persona ha decidido: null (automático) o { kind: 'safe' | 'floor' | 'limit' | 'size', size }.
        aim es lo que se pidió a mano. */
    pick: null,
    /** Tamaño puesto en la barra y aún sin aplicar. */
    draft: null,
    explore: false, breakSignature: false, flat: false, split: false, profile: 'voice',
    cap: orig, eff: orig, lo: orig, mn: orig, sf: orig, hi: orig, top: orig, decide: false,
    res: null, resKey: '', resCap: 0, err: null, busy: null,
    /** El último resultado que se ha descargado. */
    got: null
  };
}
const dropAnalysis = it => { try { it.A?.pdf?.destroy(); } catch { /* ya estaba cerrado */ } it.A = null; };
const byId = id => session.items.find(i => i.id === id);
const going = () => session.items.filter(i => i.go && !i.err);
const live = () => session.items.filter(i => !i.err);
/** Con un solo archivo, da igual que el límite sea de cada uno o del total. */
export const single = () => live().length < 2;
const quit = it => { if (it.job) it.job.off = true; it.job = null; };
export const selected = () => byId(session.selected) || null;

/** Firmado y sin permiso para romper la firma: no se toca. */
export const locked = it => !it.err && !!it.check?.signed && !it.breakSignature;
export const lockedTooBig = it => locked(it) && it.orig > eachCap();

/* ---------- Límites ---------- */
/** ¿Se descargará un ZIP? Varios archivos, siempre; uno solo, si se pide o si venía en un ZIP. */
export const zipped = (n = live().length, from = applied) => n > 1 || from.zip || !!session.zipName;
/** Lo que añade el ZIP a lo que pesan los archivos: cuenta para el límite. */
const wrapping = (L, from = applied) => zipped(L.length, from) ? zipOverhead(L.flatMap(i => Array(i.res?.parts?.length || 1).fill(i.file.zipPath || i.file.name))) + Math.ceil((from.auto ? from.other || 0 : from.limit) * .0004) : 0;
/* …Limit es lo que se ha pedido, y lo que se enseña; …Cap, lo que queda para los archivos. */
const mainLimit = () => applied.auto ? Infinity : applied.limit;
export const totalLimit = () => applied.scope === 'each' ? applied.other || Infinity : mainLimit();
export const totalCap = () => Math.max(1000, totalLimit() - wrapping(going()));
/** Límite de cada archivo. El total solo cuenta como tal si hay un único archivo: con varios, se reparte. */
export function eachLimit() {
  const own = applied.scope === 'each' ? mainLimit() : applied.other || Infinity;
  return going().length > 1 ? own : Math.min(totalLimit(), own);
}
export const eachCap = () => going().length > 1 ? eachLimit() : Math.max(1000, eachLimit() - wrapping(going()));

const up = b => Math.ceil(b / MARGIN);
const flatPages = it => it.check?.pages || it.pages || 1;
/** Bytes que añadirán OCR y PDF/A. */
const extra = it => it.type !== 'pdf' || locked(it) || !it.check ? 0 : reserve(it.check, it.flat ? flatPages(it) : it.scanPages ?? flatPages(it), it.flat);
const base = it => (it.flat ? Math.max(it.orig, flatPages(it) * 350e3) : it.orig) + extra(it);
const optKey = it => `${it.type === 'pdf' && wantsExtras(it.check) ? `${+applied.ocr}${+applied.pdfa}${applied.ocr ? ocrLangs(applied).join() : ''}` : ''}|${+it.flat}|${it.split ? applied.maxFiles || 1 : ''}|${it.type === 'aud' ? it.profile : ''}`;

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
  if (applied.auto && it.measured && it.sf < top * AUTO_GAIN) it.hi = Math.min(it.hi, it.sf);
}
const pickedCap = it => ({ safe: it.sf, floor: it.lo, limit: Math.max(it.mn, it.hi), size: Math.max(it.mn, Math.min(it.top, it.pick.size)) })[it.pick.kind];

/** Reparto del total: los pequeños no se tocan y el recorte recae en los que más pesan,
    sin bajar de la calidad segura mientras sea posible. */
function allocate() {
  const P = eachCap(), T = totalCap(), asked = totalLimit(), auto = [];
  let R = T;
  session.short = false;
  if (session.hard !== asked) session.hard = 0;
  if (session.accepted !== asked) session.accepted = 0;
  for (const it of session.items) {
    it.decide = false;
    if (it.err) { it.cap = it.eff = 0; continue; }
    if (!it.go) { it.cap = it.eff = it.orig; continue; }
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

const needsPress = it => it.go && !it.err && it.check && !untouched(it) && !fresh(it);
function needsMeasure(it, sum, T, P) {
  if (!it.go || it.measured || it.err || !it.check || locked(it) || it.type === 'other') return false;
  return (applied.auto && it.orig > AUTO_MIN) || base(it) > P || it.pick || it.explore || it.split || it.flat || (sum > T && it.orig > 60e3);
}

/** 'error' | 'new' | 'wait' | 'busy' | 'locked' | 'kept' | 'done' */
export function stateOf(it) {
  if (it.err) return 'error';
  if (it.busy) return 'busy';
  if (!it.go) return 'new';
  if (!it.check) return 'wait';
  if (it.due) return 'wait';
  if (lockedTooBig(it)) return 'locked';
  if (untouched(it)) return 'kept';
  return fresh(it) ? 'done' : 'wait';
}
export const result = it => stateOf(it) === 'done' ? it.res : null;
export const sizeOf = it => it.err ? 0 : fresh(it) && !untouched(it) ? it.res.outBytes : Math.min(it.eff, it.orig);
export const overLimit = it => { const r = result(it), P = eachCap(); return r?.kind === 'parts' ? r.parts.some(p => p.outBytes > P) : (r ? r.outBytes : it.orig) > P; };

const isPending = it => it.go && ['wait', 'busy'].includes(stateOf(it));
export const isBusy = () => session.working || session.opening;

/* ---------- Antes de comprimir ---------- */
/** Cargados y aún sin comprimir. */
export const newcomers = () => session.items.filter(i => !i.go && !i.err);
/** Hay resultados, pero los mandos marcan otra cosa. */
export const changed = () => going().length > 0 && settingsChanged([!session.items.some(i => i.split) && 'maxFiles', (single() || (settings.auto && applied.auto && !settings.other)) && 'scope', settings.auto && applied.auto && 'limit', !(single() && !session.zipName) && 'zip']);
/** Falta pulsar «Comprimir». */
export const awaiting = () => session.stopped || newcomers().length > 0 || changed();
/** Se está revisando o analizando por adelantado. */
export const reading = it => !it.go && !it.err && !!(it.job || it.busy);
/** El menor tamaño con el que se lee bien, según el análisis. */
export const readable = it => Math.min(it.orig, up(Math.max(it.floor, it.textFloor)));
/** Lo que ocupará en automático, según el análisis. Es el tamaño original si no merece la pena tocarlo. */
export function autoSize(it) {
  const s = up(Math.max(it.safe, it.floor, it.textFloor));
  return s < it.orig * AUTO_GAIN ? s : it.orig;
}
/** En cuánto quedará un archivo con lo que marcan ahora los mandos, o null si aún no se ha analizado. */
export function forecastSize(it) {
  const small = it.orig <= AUTO_MIN, own = settings.scope === 'total' || single() ? settings.other || Infinity : Infinity;
  if (it.type === 'other' || locked(it)) return it.orig;
  if (it.go && it.pick && it.measured) return Math.min(it.eff, it.orig);
  if (!it.measured && !small) return null;
  const added = it.type === 'pdf' ? reserve(it.check, it.scanPages ?? it.check?.pages ?? 0, false, settings) : 0;
  return Math.min((it.measured ? autoSize(it) : it.orig) + added, own);
}
/** Previsión del conjunto en automático. pending: aún se está calculando; after es null si no se puede saber antes de comprimir. */
export function forecast() {
  const L = live(), before = L.reduce((s, i) => s + i.orig, 0), sizes = L.map(forecastSize);
  if (L.some(i => !i.check || worthStudy(i)) && !session.stopped) return { before, after: null, pending: true };
  if (sizes.includes(null)) return { before, after: null };
  return { before, after: Math.min(sizes.reduce((s, b) => s + b, 0), settings.scope === 'each' && settings.other || Infinity) };
}
/** Con lo que marcan los mandos, ¿caben todos sin tocarlos? */
export function fitsAlready() {
  const L = live(), sum = L.reduce((s, i) => s + i.orig, 0), { limit, scope, other, ocr, pdfa } = settings;
  if (settings.auto || ocr || pdfa || L.some(i => i.go)) return false;
  const most = other || Infinity, all = sum + wrapping(L, settings);
  if (L.length === 1) return all <= Math.min(limit, most);
  return L.every(i => i.orig <= (scope === 'each' ? limit : most)) && all <= (scope === 'each' ? most : limit);
}
/** Aplica los ajustes a todos los archivos. */
export function start() {
  applySettings();
  session.items.forEach(i => {
    i.go = true; i.draft = null; // con otro límite, lo que quedó a medias en la barra ya no cuenta
    if (applied.auto && !applied.other) { i.split = false; if (['safe', 'limit'].includes(i.pick?.kind)) i.pick = null; } // es lo mismo que hace solo
  });
  session.note = null;
  update();
}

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
/** @param {boolean} resume si la cola está parada, ¿continúa? */
export function update(resume = true) {
  if (resume) session.stopped = false;
  work();
}
async function work() {
  const id = ++run, stale = () => id !== run;
  session.items.forEach(i => { i.busy = null; });
  allocate();
  const due = nextToMeasure() || nextToPress() || going().find(i => !i.check && !i.err);
  session.working = !session.stopped && !!due;
  if (session.working) { session.saved = false; begin(); }
  emit();
  try {
    for (const it of session.items) if (!it.check && !it.err) { await step(it, msg('busy.check'), stale, () => inspect(it)); if (stale()) return; allocate(); emit(); }
    for (let it; session.working && (it = nextToMeasure());) { await step(it, msg('busy.measure'), stale, () => measure(it, stale)); if (stale()) return; allocate(); emit(); }
    for (let it; session.working && (it = nextToPress());) { await step(it, msg('busy.press'), stale, () => compress(it, stale)); if (stale()) return; allocate(); emit(); }
  } finally {
    if (!stale()) { session.working = false; emit(); }
  }
  study(stale);
}
/* En automático se analiza todo lo que quepa en memoria: ese trabajo ya sirve para comprimir. Con un límite fijo puede que no haga falta. */
const studyMax = () => settings.auto ? heavyLimit() : studyLimit();
const worthStudy = i => (!i.go || (settings.auto && !applied.auto)) && !i.err && !!i.check && !i.measured && !i.studied && !i.check.signed && i.type !== 'other' && i.orig > AUTO_MIN && i.orig <= studyMax();
/** Mientras se elige el límite, averigua en segundo plano hasta dónde se puede reducir cada archivo. */
let studying = -1;
async function study(stale) {
  const next = () => first(session.items.filter(worthStudy)), id = run;
  if (studying === id) return; // ya hay uno en marcha, y también verá los nuevos
  studying = id;
  for (let it; !stale() && !session.stopped && (it = next());) {
    try { const done = look(it); emit('busy', it); await done; }
    catch (e) { if (e !== STALE) console.warn(e); if (stale()) break; } // si de verdad falla, ya se dirá al comprimir
    it.studied = true; emit();
  }
  if (studying === id) studying = -1;
}
/** Al pasar a automático puede quedar algo por analizar. */
export function studyMore() { const id = run; if (!isBusy() && !session.stopped) study(() => id !== run); }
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
  session.items.forEach(i => { i.due = needsMeasure(i, sum, T, P); });
  return first(session.items.filter(i => i.due));
}
const nextToPress = () => first(session.items.filter(needsPress));

async function inspect(it) {
  const c = await (it.looking ||= check(it.file, it.type));
  it.check = c;
  if (c.needsPassword) it.err = msg('err.password');
}
const progress = (it, stale) => (p, m) => { if (stale()) throw STALE; if (m) { it.busy = m; emit('busy', it); } };

async function measure(it, stale) {
  await look(it);
  if (stale()) throw STALE;
}
/** Analiza un archivo. Si ya se estaba haciendo, espera a ese mismo análisis. */
function look(it) {
  if (it.job) return it.job.done;
  const job = it.job = { off: false }, off = () => job.off;
  const tell = (p, m) => { if (job.off) throw STALE; if (m && it.busy) { it.busy = m; emit('busy', it); } };
  job.done = (async () => {
    try {
      const A = await analyze(it.file, it.type, tell, off, it.profile);
      if (job.off) { A.pdf?.destroy(); throw STALE; }
      store(it, A);
    } finally { if (it.job === job) it.job = null; }
    if (!session.working) { allocate(); emit(); }
  })();
  job.done.catch(() => {}); // quien lo espera ya recibe el error
  return job.done;
}
function store(it, A) {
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
    const r = it.split ? await pressSplit(A, applied.maxFiles, tick, stale) : await press(A, levelFor(it), tick, stale);
    if (stale()) throw STALE;
    if (it.split && r.kind !== 'parts') { it.split = false; it.resKey = optKey(it); } else it.resKey = key;
    it.res = r; it.resCap = A.cap;
  } finally { if (!kept) A.pdf?.destroy(); }
}

export function stop() { run++; session.stopped = true; session.working = false; session.items.forEach(i => { i.busy = null; quit(i); }); emit(); }

/* ---------- Añadir, quitar, unir ---------- */
const remember = () => { session.undo = { items: session.items, zipName: session.zipName, selected: session.selected, stopped: session.stopped, scope: settings.scope }; };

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
      if (!session.items.length && !session.zipName) { session.zipName = f.name; borrowScope('total'); }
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
  update(false);
}

export function removeItem(it) {
  remember(); quit(it);
  const i = session.items.indexOf(it);
  session.items = session.items.filter(x => x !== it);
  if (session.selected === it.id) session.selected = (session.items[i] || session.items[i - 1])?.id ?? null;
  session.note = msg('note.removed', { name: it.file.name });
  session.items.length ? update(false) : reset();
}
export function clearAll() { remember(); session.items.forEach(quit); session.items = []; session.note = msg('note.cleared'); reset(); }
function reset() {
  run++;
  Object.assign(session, { items: [], selected: null, working: false, stopped: false, accepted: 0, hard: 0, short: false, zipName: null, saved: true });
  returnScope();
  emit();
}
export function undo() {
  const u = session.undo; if (!u) return;
  if (u.zipName && !session.zipName) borrowScope(u.scope);
  const { scope, ...rest } = u;
  Object.assign(session, rest, { undo: null, note: null });
  update(false);
}

export const canMerge = () => !session.working && live().length > 1 && live().every(i => i.type === 'img' || (i.type === 'pdf' && i.check && !i.check.encrypted && !locked(i)));
export async function mergeAll() {
  const id = ++run, items = live();
  session.working = true; session.note = msg('busy.merge'); begin(); emit();
  try {
    const f = await mergeToPdf(items, t('file.merged') + '.pdf');
    if (id !== run) return;
    replaceWith(f, items.every(i => i.go), msg('note.merged', { n: items.length }));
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
    remember(); quit(it);
    const n = newItem(f); n.go = it.go;
    session.items = session.items.map(i => i === it ? n : i);
    if (session.selected === it.id) session.selected = n.id;
    session.note = msg('note.converted');
    update();
  } catch (e) { if (id !== run) return; console.error(e); it.busy = null; session.note = errorMsg(e, 'err.merge'); update(); }
}
function replaceWith(file, go, note) {
  remember(); session.items.forEach(quit);
  session.items = [newItem(file)]; session.items[0].go = go; session.selected = session.items[0].id; session.zipName = null; session.note = note;
  returnScope();
  update();
}

/* ---------- Decisiones ---------- */
export const select = id => { session.selected = id; emit('select'); };
export function choose(it, pick) { it.pick = pick; it.draft = null; it.split = false; session.note = null; update(); }
/** Tamaño elegido a mano: el resultado pesa eso como mucho. */
export const chooseSize = (it, aim) => choose(it, { kind: 'size', size: aim < it.top ? Math.min(up(aim) + extra(it), it.top - 1) : it.top, aim });
export const undecided = () => session.items.filter(i => i.decide);
/** ¿Se puede bajar más de lo que se sugiere? */
export const canForce = it => it.mn < it.lo * .97;
/** Acepta la sugerencia (kind 'floor') o aprieta hasta el límite (kind 'limit') en todos los que esperan. */
export function decideAll(kind) {
  undecided().forEach(i => { i.pick = { kind: kind === 'limit' && !canForce(i) ? 'floor' : kind }; });
  update();
}
export const acceptTotal = () => { session.accepted = totalLimit(); update(); };
export const forceTotal = () => { session.hard = totalLimit(); update(); };
const free = it => !it.err && !it.pick && !it.split && it.type !== 'other' && !locked(it);
/** ¿Se puede reducir más el conjunto? ¿Llegaría a caber apretando al máximo? */
export const totalCanForce = () => session.items.some(i => free(i) && canForce(i));
export const totalReachable = () => session.items.reduce((s, i) => s + (i.err ? 0 : free(i) ? Math.min(i.mn, i.hi) : i.eff), 0) <= totalCap();
export function setFlag(it, patch) { Object.assign(it, patch); it.res = null; if ('breakSignature' in patch) it.err = null; if ('split' in patch) it.pick = null; update(); }
export function setProfile(it, profile) { it.profile = profile; if (it.A) applyZones(it, audioZones(it.A, profile)); else { it.measured = false; quit(it); } it.pick = null; update(); }

/* ---------- Salida ---------- */
/** Lo que venía en un ZIP vuelve a su carpeta con su nombre, salvo que se hayan pedido nombres simples o cortos. */
function pathOf(path, rules) {
  if (!path || !(rules.plain || rules.max)) return path;
  const at = path.lastIndexOf('/') + 1;
  return path.slice(0, at) + outputName(path.slice(at), rules);
}
/** Archivos listos para descargar. Sin argumento, los de toda la lista. */
function outputs(only = null) {
  const out = [], rules = nameRules();
  for (const it of only ? [only] : session.items) {
    const st = stateOf(it);
    if (st !== 'done' && st !== 'kept') continue;
    const suffix = t('file.suffix') + (it.check.signed && st === 'done' ? t('file.unsigned') : ''), r = it.res, path = pathOf(it.file.zipPath, rules);
    if (st === 'kept' || r.zone === 'original') out.push({ name: outputName(it.file.name, rules), size: it.orig, blob: it.file, path });
    else if (r.kind === 'parts') r.parts.forEach((p, k) => out.push({ name: outputName(it.file.name, { ...rules, suffix: `_${k + 1}`, ext: '.pdf' }), size: p.outBytes, blob: p.data, path, part: k + 1 }));
    else out.push({ name: outputName(it.file.name, { ...rules, suffix, ext: outExt(it.file, it.type) }), size: r.outBytes, blob: r.data, path });
  }
  return uniqueNames(out, rules.max);
}

/** Lo que se guarda: un archivo suelto o un ZIP. */
export async function packageFor(only = null) {
  const files = outputs(only), rules = nameRules(), all = !only || session.items.length === 1, one = only || (session.items.length === 1 && session.items[0]);
  if (files.length === 1 && !(all && zipped(1))) return files[0];
  const name = all && session.zipName ? outputName(session.zipName, { ...rules, suffix: t('file.suffix'), ext: '.zip' }) : one ? outputName(one.file.name, { ...rules, ext: '.zip' }) : t('file.bundle') + '.zip';
  /* limit: el que tiene que cumplir el ZIP entero, si lo hay. */
  const limit = !all ? Infinity : live().length > 1 ? totalLimit() : one?.res?.kind === 'parts' ? Infinity : eachLimit();
  return { name, limit, blob: await buildZip(all ? files : files.map(({ name, blob }) => ({ name, blob }))) };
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
