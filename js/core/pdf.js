/* PDF: mide hasta dónde se puede reducir y lo comprime.
   Orden de preferencia: reorganizar sin pérdida → recomprimir imágenes → convertir páginas en imagen. */
import { IMG_STEPS, IMG_TOP, IMG_SAFE_LAST, IMG_FLOOR, IMG_LAST, FORCE, MARGIN, STALE, ZONES } from '../config.js';
import { AppError, msg } from '../i18n.js';
import { sleep } from '../lib/dom.js';
import { refine, stepAt } from './refine.js';
import { ensurePdf, openPdf } from './vendor.js';
import { capScale, encode, release, stripExif } from './images.js';

const LOAD = { ignoreEncryption: true, updateMetadata: false };
const asBlob = bytes => new Blob([bytes], { type: 'application/pdf' });
const range = n => Array.from({ length: n }, (_, i) => i);

/** Peldaños para convertir páginas en imagen: [ppp, calidad, soloEscaneadas]. */
export function rasterSteps(A) {
  if (A.mixed) return {
    safe: [[150, .8, true], [150, .7, true]],
    warn: [[135, .62, true], [125, .56, true], [120, .5, true], [200, .75], [170, .68], [150, .6]],
    force: [...FORCE.map(x => [...x, true]), ...FORCE]
  };
  return A.hasText
    ? { safe: [], warn: [[200, .75], [170, .68], [150, .6]], force: FORCE } // con texto: nunca por debajo de 150 ppp sin permiso
    : { safe: [[150, .8], [150, .7]], warn: [[135, .62], [125, .56], [120, .5]], force: FORCE };
}

const pageChars = async page => (await page.getTextContent()).items.reduce((s, it) => s + (it.str ? it.str.trim().length : 0), 0);

export async function renderPage(pdf, i, dpi) {
  const page = await pdf.getPage(i + 1), v1 = page.getViewport({ scale: 1 });
  const vp = page.getViewport({ scale: Math.min(dpi / 72, 4000 / Math.max(v1.width, v1.height)) });
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(vp.width)); c.height = Math.max(1, Math.round(vp.height));
  const x = c.getContext('2d', { alpha: false });
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: x, viewport: vp }).promise;
  page.cleanup();
  return Object.assign(c, { points: [v1.width, v1.height] });
}

/* ---------- Inventario de imágenes ---------- */
function inventory(doc, A) {
  const { PDFName, PDFRawStream, PDFArray, PDFNumber, PDFRef, PDFBool } = window.PDFLib;
  const N = PDFName.of, ctx = doc.context, objs = ctx.enumerateIndirectObjects(), masks = new Set(), sizes = new Map();
  for (const [, o] of objs) if (o instanceof PDFRawStream) { const m = o.dict.get(N('SMask')); if (m instanceof PDFRef) masks.add(m.toString()); }
  for (const [ref, o] of objs) {
    if (!(o instanceof PDFRawStream)) continue;
    const get = k => ctx.lookup(o.dict.get(N(k)));
    if (get('Subtype') !== N('Image')) continue;
    const size = o.contents.length;
    A.imgBytes += size; sizes.set(ref.toString(), size);
    if (size < 15000 || masks.has(ref.toString())) continue;
    const f = get('Filter'), only = f instanceof PDFArray && f.size() === 1 ? ctx.lookup(f.get(0)) : f;
    const dct = only === N('DCTDecode'), flate = only === N('FlateDecode');
    if (!dct && !flate) continue;
    const { skip, comps } = colorInfo(get('ColorSpace'), ctx);
    if (skip || get('Decode') || get('Mask') instanceof PDFArray || get('ImageMask') === PDFBool.True) continue;
    if (dct) { A.pics.push({ ref, size }); continue; }
    const n = k => { const v = get(k); return v instanceof PDFNumber ? v.asNumber() : 0; };
    if (n('BitsPerComponent') !== 8 || (comps !== 1 && comps !== 3) || n('Width') * n('Height') > 6e7) continue;
    A.pics.push({ ref, size, raw: { w: n('Width'), h: n('Height'), comps } }); // sin pérdida (PNG, capturas)
  }
  /* Peso de las imágenes de cada página: la vista previa se abre por la que más cambia. */
  A.pageWeight = doc.getPages().map(p => {
    let w = 0;
    try { const x = ctx.lookup(p.node.Resources().get(N('XObject'))); if (x) for (const [, r] of x.entries()) w += sizes.get(r.toString()) || 0; } catch { /* página sin recursos */ }
    return w;
  });
}
function colorInfo(cs, ctx) {
  const { PDFName, PDFArray, PDFNumber } = window.PDFLib, N = PDFName.of;
  let skip = cs === N('DeviceCMYK'), comps = cs === N('DeviceRGB') ? 3 : cs === N('DeviceGray') ? 1 : 0;
  if (cs instanceof PDFArray) {
    const fam = ctx.lookup(cs.get(0));
    if ([N('Indexed'), N('DeviceN'), N('Separation')].includes(fam)) skip = true;
    if (fam === N('ICCBased')) {
      const st = ctx.lookup(cs.get(1)), n = st?.dict ? ctx.lookup(st.dict.get(N('N'))) : null;
      if (n instanceof PDFNumber) { comps = n.asNumber(); if (comps === 4) skip = true; }
    }
    if (fam === N('CalRGB')) comps = 3;
    if (fam === N('CalGray')) comps = 1;
  }
  return { skip, comps };
}

/** Descomprime una imagen Flate y deshace el predictor PNG o TIFF. */
async function rawBitmap(obj, ctx, { w, h, comps }) {
  const { PDFName, PDFDict, PDFArray, PDFNumber } = window.PDFLib, N = PDFName.of;
  let u8;
  try { u8 = new Uint8Array(await new Response(new Blob([obj.contents]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer()); }
  catch { u8 = window.PDFLib.decodePDFRawStream(obj).decode(); }
  let dp = ctx.lookup(obj.dict.get(N('DecodeParms'))); if (dp instanceof PDFArray) dp = ctx.lookup(dp.get(0));
  const pv = dp instanceof PDFDict ? ctx.lookup(dp.get(N('Predictor'))) : null, pred = pv instanceof PDFNumber ? pv.asNumber() : 1;
  const row = w * comps, px = new Uint8Array(row * h);
  if (pred >= 10) {
    if (u8.length < (row + 1) * h) throw new Error('imagen incompleta');
    for (let y = 0; y < h; y++) {
      const t = u8[y * (row + 1)], s = y * (row + 1) + 1, d = y * row;
      for (let i = 0; i < row; i++) {
        const a = i >= comps ? px[d + i - comps] : 0, b = y ? px[d + i - row] : 0, c = y && i >= comps ? px[d + i - row - comps] : 0;
        let p = 0;
        if (t === 1) p = a; else if (t === 2) p = b; else if (t === 3) p = (a + b) >> 1;
        else if (t === 4) { const e = a + b - c, pa = Math.abs(e - a), pb = Math.abs(e - b), pc = Math.abs(e - c); p = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
        px[d + i] = u8[s + i] + p;
      }
    }
  } else {
    if (u8.length < row * h) throw new Error('imagen incompleta');
    px.set(u8.subarray(0, row * h));
    if (pred === 2) for (let y = 0; y < h; y++) for (let i = comps; i < row; i++) px[y * row + i] += px[y * row + i - comps];
  }
  const im = new ImageData(w, h), o = im.data, g = comps === 3 ? 1 : 0;
  for (let i = 0, j = 0; j < o.length; i += comps, j += 4) { o[j] = px[i]; o[j + 1] = px[i + g]; o[j + 2] = px[i + 2 * g]; o[j + 3] = 255; }
  return createImageBitmap(im);
}

/* ---------- Recomprimir las imágenes: el texto y los vectores no se tocan ---------- */
async function runImg(A, idx, onP, stale) {
  if (A.imgRuns[idx]) return A.imgRuns[idx];
  const { PDFDocument, PDFName, PDFRawStream, PDFNumber } = window.PDFLib, N = PDFName.of, [dpi, q] = stepAt(IMG_STEPS, idx, IMG_TOP);
  const doc = await PDFDocument.load(A.orig, LOAD), ctx = doc.context, maxLong = Math.round(dpi / 72 * A.maxSide);
  const cv = document.createElement('canvas'), x = cv.getContext('2d', { alpha: false });
  for (let k = 0; k < A.pics.length; k++) {
    onP(k / A.pics.length);
    const { ref, raw } = A.pics[k], obj = ctx.lookup(ref);
    if (!(obj instanceof PDFRawStream)) continue;
    const before = raw ? obj.contents : stripExif(obj.contents);
    let bmp;
    try { bmp = raw ? await rawBitmap(obj, ctx, raw) : await createImageBitmap(new Blob([before], { type: 'image/jpeg' })); } catch { continue; }
    const s = Math.min(1, maxLong / Math.max(bmp.width, bmp.height), capScale(bmp.width, bmp.height));
    const w = cv.width = Math.max(1, Math.round(bmp.width * s)), h = cv.height = Math.max(1, Math.round(bmp.height * s));
    x.fillStyle = '#fff'; x.fillRect(0, 0, w, h);
    x.imageSmoothingQuality = 'high'; x.drawImage(bmp, 0, 0, w, h);
    bmp.close();
    const after = new Uint8Array(await (await encode(cv, q)).arrayBuffer());
    if (after.length < before.length * .95) {
      const d = obj.dict;
      d.set(N('Width'), PDFNumber.of(w)); d.set(N('Height'), PDFNumber.of(h));
      d.set(N('ColorSpace'), N('DeviceRGB')); d.set(N('BitsPerComponent'), PDFNumber.of(8));
      d.set(N('Filter'), N('DCTDecode')); d.delete(N('DecodeParms'));
      ctx.assign(ref, PDFRawStream.of(d, after));
    }
    if (stale()) throw STALE;
  }
  release(cv);
  const run = { bytes: await doc.save({ useObjectStreams: true }), dpi: Math.round(dpi), q };
  /* Los intentos intermedios pesados no se guardan, para no llenar la memoria. */
  if (Number.isInteger(idx) || run.bytes.length < 2e6) A.imgRuns[idx] = run;
  return run;
}

/* ---------- Copiar páginas ---------- */
/** Quita enlaces internos y referencias cruzadas: si no, copiar una página arrastraría otras. */
function unlinkPages(doc) {
  const { PDFName, PDFDict, PDFArray } = window.PDFLib, N = PDFName.of, ctx = doc.context;
  for (const p of doc.getPages()) {
    p.node.delete(N('B'));
    const an = ctx.lookup(p.node.get(N('Annots')));
    if (!(an instanceof PDFArray)) continue;
    for (let i = an.size() - 1; i >= 0; i--) {
      const a = ctx.lookup(an.get(i));
      if (!(a instanceof PDFDict)) continue;
      const act = ctx.lookup(a.get(N('A')));
      if (a.get(N('Dest')) || (act instanceof PDFDict && ctx.lookup(act.get(N('S'))) === N('GoTo'))) an.remove(i);
      else a.delete(N('P'));
    }
  }
  return doc;
}
export const loadUnlinked = async bytes => unlinkPages(await window.PDFLib.PDFDocument.load(bytes, LOAD));
export async function extractPages(src, idx) {
  const out = await window.PDFLib.PDFDocument.create();
  (await out.copyPages(src, idx)).forEach(p => out.addPage(p));
  return out.save({ useObjectStreams: true });
}

/* ---------- Convertir páginas en imagen ---------- */
const keyOf = ([dpi, q, only]) => `${dpi}|${q}|${only ? 1 : 0}`;
const textPages = A => A.chars.map((_, i) => i).filter(i => !A.scan.includes(i));

/** Estima el tamaño a partir de tres páginas de muestra. */
export async function estRaster(A, step, stale) {
  const [dpi, , only] = step, key = keyOf(step);
  if (A.rEst[key] != null) return A.rEst[key];
  const list = only ? A.scan : range(A.pdf.numPages), n = list.length;
  if (only && A.textBytes == null) A.textBytes = (await extractPages(await loadUnlinked(A.lossless || A.orig), textPages(A))).length;
  const cs = [];
  for (const i of new Set([0, Math.floor((n - 1) / 2), n - 1])) { cs.push(await renderPage(A.pdf, list[i], dpi)); if (stale()) throw STALE; }
  const R = rasterSteps(A), qs = new Set([...R.safe, ...R.warn, ...R.force].filter(s => s[0] === dpi && !s[2] === !only).map(s => s[1])).add(step[1]);
  for (const q of qs) {
    let s = 0;
    for (const c of cs) s += (await encode(c, q)).size;
    A.rEst[keyOf([dpi, q, only])] = s * (n / cs.length) + 1500 + n * 700 + (only ? A.textBytes : 0);
  }
  cs.forEach(release);
  return A.rEst[key];
}

export async function buildRaster(A, step, zone, tick, stale) {
  const [dpi, q, only] = step, key = keyOf(step);
  if (A.rRuns[key]) return A.rRuns[key];
  const n = A.pdf.numPages, out = await window.PDFLib.PDFDocument.create(), keep = new Map();
  if (only) {
    const t = textPages(A);
    (await out.copyPages(await loadUnlinked(A.lossless || A.orig), t)).forEach((p, k) => keep.set(t[k], p));
  }
  for (let i = 0; i < n; i++) {
    if (keep.has(i)) { out.addPage(keep.get(i)); continue; }
    tick(.15 + .8 * (i / n), msg('busy.raster', { i: i + 1, n }));
    await sleep(0);
    const c = await renderPage(A.pdf, i, dpi), [width, height] = c.points;
    const img = await out.embedJpg(new Uint8Array(await (await encode(c, q)).arrayBuffer()));
    out.addPage([width, height]).drawImage(img, { x: 0, y: 0, width, height });
    release(c);
    if (stale()) throw STALE;
  }
  return (A.rRuns[key] = { bytes: await out.save({ useObjectStreams: true }), dpi, q, zone, only: !!only });
}

/* ---------- Medir ---------- */
export async function analyzePdf(file, P, stale) {
  P(.02, msg('busy.engine'));
  await ensurePdf();
  const orig = new Uint8Array(await file.arrayBuffer());
  const A = { kind: 'pdf', file, orig, origBytes: orig.length, imgRuns: {}, rEst: {}, rRuns: {}, chars: [], scan: [], mixed: false, pics: [], imgBytes: 0, pageWeight: [], lossless: null, pages: 0, maxSide: 0, hasText: true, pdf: null, encrypted: false };
  P(.06, msg('busy.measure'));
  await sleep(20);
  let doc = null;
  try { doc = await window.PDFLib.PDFDocument.load(orig, LOAD); } catch { /* estructura rara: queda pdf.js */ }
  A.encrypted = !!doc?.isEncrypted;
  if (doc && !A.encrypted) {
    A.pages = doc.getPageCount();
    A.maxSide = Math.max(...doc.getPages().map(p => { const s = p.getSize(); return Math.max(s.width, s.height); }));
    inventory(doc, A);
    try { const ll = await doc.save({ useObjectStreams: true }); if (ll.length < orig.length) A.lossless = ll; } catch { /* no se puede reorganizar */ }
  }
  if (stale()) throw STALE;
  try { A.pdf = await openPdf(orig); }
  catch (e) {
    if (e instanceof AppError) throw e;
    if (e?.name === 'PasswordException') throw new AppError('err.password');
    if (!doc) throw new AppError('err.pdfBroken');
  }
  try {
    if (A.pdf) await findText(A, doc, P, stale);
    A.maxSide ||= 842;
    await measureZones(A, P, stale);
    return A;
  } catch (e) { A.pdf?.destroy(); throw e; }
}

/** Mira todas las páginas: una sola con texto basta para no convertirla en imagen sin avisar. */
async function findText(A, doc, P, stale) {
  const n = A.pdf.numPages;
  A.pages ||= n;
  for (let i = 0; i < n; i++) {
    const page = await A.pdf.getPage(i + 1);
    if (!A.maxSide) { const v = page.getViewport({ scale: 1 }); A.maxSide = Math.max(v.width, v.height); }
    A.chars.push(await pageChars(page));
    page.cleanup();
    if (stale()) throw STALE;
    if (n > 40 && i % 25 === 0) P(null, msg('busy.text', { i: i + 1, n }));
  }
  A.scan = A.chars.map((c, i) => c < 20 ? i : -1).filter(i => i >= 0);
  A.hasText = A.scan.length < n;
  A.mixed = A.hasText && A.scan.length > 0 && !!doc && !A.encrypted;
}

async function measureZones(A, P, stale) {
  const base = A.lossless ? A.lossless.length : A.origBytes, bytesOf = i => A.imgRuns[i] ? A.imgRuns[i].bytes.length : base;
  P(.25, msg('busy.measure'));
  if (A.pics.length) for (const i of [IMG_SAFE_LAST, IMG_FLOOR]) await runImg(A, i, () => P(null), stale);
  A.imgSafe = bytesOf(IMG_SAFE_LAST); A.imgFloor = bytesOf(IMG_FLOOR);
  let rSafe = Infinity, rFloor = Infinity;
  if (A.pdf) {
    const R = rasterSteps(A);
    if (R.safe.length) rSafe = await estRaster(A, R.safe.at(-1), stale);
    rFloor = await estRaster(A, R.warn.at(-1), stale);
    if (A.mixed) { A.scanFloor = await estRaster(A, [120, .5, true], stale); rFloor = Math.min(rFloor, A.scanFloor); }
  }
  A.safe = Math.min(A.origBytes, base, A.imgSafe, rSafe);
  A.floor = Math.min(A.safe, A.imgFloor, rFloor);
  A.min = A.floor;
  if (A.pdf) {
    const F = rasterSteps(A).force;
    for (const e of A.mixed ? [F.at(-1), F[FORCE.length - 1]] : [F.at(-1)]) A.min = Math.min(A.min, await estRaster(A, e, stale));
  }
  /* Por debajo de este tamaño, alguna página con texto tendría que pasar a ser imagen. */
  A.textFloor = !A.hasText ? 0 : Math.min(A.pics.length ? A.imgFloor : Infinity, base, A.mixed ? A.scanFloor : Infinity);
}

/* ---------- Comprimir ---------- */
export const pdfResult = (A, bytes, zone, extra) => ({ kind: 'pdf', data: asBlob(bytes), outBytes: bytes.length, zone, ...extra });
const losslessResult = A => pdfResult(A, A.lossless, 'lossless', { method: 'lossless', detail: [msg('detail.lossless', { pages: A.pages })] });
const imgResult = (A, run, zone) => pdfResult(A, run.bytes, zone, { method: 'img', detail: [msg('detail.img', { dpi: run.dpi, q: Math.round(run.q * 100), text: A.hasText, pages: A.pages })] });
export const rasterResult = (A, run) => pdfResult(A, run.bytes, run.zone, {
  method: 'raster', only: run.only, raster: A.hasText && !run.only,
  detail: [run.only ? msg('detail.scanOnly', { n: A.scan.length, dpi: run.dpi, q: Math.round(run.q * 100), rest: A.pages - A.scan.length }) : msg('detail.raster', { dpi: run.dpi, q: Math.round(run.q * 100), pages: A.pages })]
});

async function searchImg(A, lo, hi, B, tick, stale) {
  let L = lo, H = hi, done = 0;
  const total = Math.ceil(Math.log2(hi - lo + 1)) + 1, onP = p => tick(.1 + .85 * Math.min(1, (done + p) / total), msg('busy.images'));
  await runImg(A, H, onP, stale);
  while (L < H) {
    const m = (L + H) >> 1; done++;
    if ((await runImg(A, m, onP, stale)).bytes.length <= B) H = m; else L = m + 1;
  }
  return A.fine ? refine(i => runImg(A, i, () => tick(null, msg('busy.images')), stale), r => r.bytes.length, H, B, A.imgRuns[H - 1]?.bytes.length) : A.imgRuns[H];
}
async function tryRaster(A, step, zone, B, tick, stale) {
  if (await estRaster(A, step, stale) > B * 1.03) return null;
  const run = await buildRaster(A, step, zone, tick, stale);
  if (run.bytes.length > B) return null;
  return A.fine && await finerRaster(A, step, zone, run, B, tick, stale) || run;
}

/** Con la misma resolución, sube la calidad de las páginas en imagen hasta donde quepa. */
async function finerRaster(A, [dpi, q, only], zone, run, B, tick, stale) {
  const scale = run.bytes.length / A.rEst[keyOf([dpi, q, only])]; // cuánto se desvía la estimación
  let lo = q, hi = Math.min(.92, q * 1.7);
  for (let k = 0; k < 4; k++) {
    const m = Math.round((lo + hi) * 50) / 100;
    if (m <= lo || m >= hi) break;
    if (await estRaster(A, [dpi, m, only], stale) * scale <= B * .995) lo = m; else hi = m;
  }
  if (lo === q) return null;
  const finer = await buildRaster(A, [dpi, lo, only], zone, tick, stale);
  return finer.bytes.length <= B ? finer : null;
}

/** level: 0 = calidad segura, 1 = hasta el mínimo legible, 2 = lo que haga falta. */
export async function pressPdf(A, level, tick, stale) {
  const B = A.cap * MARGIN, R = A.pdf ? rasterSteps(A) : { safe: [], warn: [], force: [] };
  tick(.04, msg('busy.press'));
  if (A.lossless && A.lossless.length <= B) return losslessResult(A);
  if (A.pics.length && A.imgSafe <= B) return imgResult(A, await searchImg(A, 0, IMG_SAFE_LAST, B, tick, stale), 'safe');
  for (const st of R.safe) { const r = await tryRaster(A, st, 'safe', B, tick, stale); if (r) return rasterResult(A, r); }
  if (level > 0) {
    if (A.pics.length && A.imgFloor <= B) return imgResult(A, await searchImg(A, IMG_SAFE_LAST + 1, IMG_FLOOR, B, tick, stale), 'legible');
    for (const st of R.warn) { const r = await tryRaster(A, st, 'legible', B, tick, stale); if (r) return rasterResult(A, r); }
  }
  if (level === 2) { // primero se intenta conservar el texto; convertir en imagen es lo último
    if (A.pics.length && (await runImg(A, IMG_LAST, p => tick(.1 + .4 * p, msg('busy.images')), stale)).bytes.length <= B) return imgResult(A, await searchImg(A, IMG_FLOOR + 1, IMG_LAST, B, tick, stale), 'forced');
    for (const st of R.force) { const r = await tryRaster(A, st, 'forced', B, tick, stale); if (r) return rasterResult(A, r); }
    if (R.force.length) await buildRaster(A, R.force.at(-1), 'forced', tick, stale);
  }
  return smallestAllowed(A, level);
}

/** No se alcanza el tamaño sin salir de la calidad permitida: se entrega lo más pequeño de lo permitido. */
function smallestAllowed(A, level) {
  const c = [], i = [IMG_SAFE_LAST, IMG_FLOOR, IMG_LAST][level], zone = ['safe', 'legible', 'forced'][level];
  if (A.lossless) c.push([A.lossless.length, () => losslessResult(A)]);
  if (A.imgRuns[i]) c.push([A.imgRuns[i].bytes.length, () => imgResult(A, A.imgRuns[i], zone)]);
  for (const run of Object.values(A.rRuns)) if (ZONES.indexOf(run.zone) <= 2 + level) c.push([run.bytes.length, () => rasterResult(A, run)]);
  if (!c.length) return { kind: 'pdf', data: A.file, outBytes: A.origBytes, zone: 'original', detail: [msg('detail.stuck')] };
  return c.reduce((a, b) => b[0] < a[0] ? b : a)[1]();
}

/* ---------- Comprobar el resultado antes de entregarlo ---------- */
export async function verifyPages(A, bytes, from, to, { sameText = false, skip = null } = {}) {
  let pdf;
  try { pdf = await openPdf(bytes); } catch { throw new AppError('err.verify', { why: msg('why.open') }); }
  try {
    if (pdf.numPages !== to - from + 1) throw new AppError('err.verify', { why: msg('why.pages') });
    if (!sameText || !A.chars.length) return;
    for (let i = 0; i < pdf.numPages; i++) {
      const page = await pdf.getPage(i + 1), c = await pageChars(page);
      page.cleanup();
      if (c !== A.chars[from + i] && !skip?.has(from + i)) throw new AppError('err.verify', { why: msg('why.text') });
    }
  } finally { pdf.destroy(); }
}
export async function verified(A, r, tick) {
  if (r.zone === 'original') return r;
  tick(.98, msg('busy.verify'));
  const sameText = r.method !== 'raster' || r.only;
  await verifyPages(A, new Uint8Array(await r.data.arrayBuffer()), 0, A.pages - 1, { sameText, skip: r.skip || (r.only ? new Set(A.scan) : null) });
  r.detail.push(msg(sameText && A.hasText ? 'detail.verifiedText' : 'detail.verified'));
  return r;
}
