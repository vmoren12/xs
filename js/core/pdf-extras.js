/* Añade al PDF comprimido lo que se haya pedido (OCR y PDF/A), contando esos bytes dentro del límite. */
import { FORCE, MARGIN, OCR_PAGE_RESERVE, PDFA_RESERVE, STALE } from '../config.js';
import { msg } from '../i18n.js';
import { applied } from '../settings.js';
import { baseName } from '../lib/format.js';
import { buildRaster, estRaster, pdfResult, pressPdf, rasterResult, verified } from './pdf.js';
import { makePdfA, pdfaIssues } from './pdfa.js';
import { recognize } from './ocr.js';

/** ¿Hay algo que añadir a este PDF? A los cifrados no se les puede añadir nada. */
export const wantsExtras = (check, from = applied) => (from.ocr || from.pdfa) && !(check?.encrypted || check?.needsPassword);
/** Bytes que se reservan dentro del límite. scan = páginas que reconocer. */
export const reserve = (check, scan, flat, from = applied) => !wantsExtras(check, from) ? 0 : (from.pdfa ? PDFA_RESERVE : 0) + (from.ocr || flat ? scan * OCR_PAGE_RESERVE : 0);

const ocrPages = A => A.flat ? Array.from({ length: A.pages }, (_, i) => i) : A.scan;

export async function prepareExtras(A, tick, stale) {
  if (!A.pdf || A.encrypted || !wantsExtras(A.check)) return null;
  const pages = ocrPages(A), layers = (applied.ocr || A.flat) && pages.length ? await recognize(A, pages, tick, stale) : null;
  if (!applied.pdfa && !layers) return null;
  const layerBytes = layers ? [...layers.values()].reduce((s, l) => s + (l.pdf ? l.pdf.length + 900 : 0), 0) : 0;
  return { pdfa: applied.pdfa, layers, pages, issues: [], bytes: (applied.pdfa ? PDFA_RESERVE : 0) + layerBytes };
}

/** Coloca el texto reconocido, invisible, encima de cada página. */
async function addLayers(doc, X) {
  const { pushGraphicsState, popGraphicsState, concatTransformationMatrix, drawObject } = window.PDFLib, pages = doc.getPages();
  for (const i of X.pages) {
    const l = X.layers.get(i); if (!l?.pdf) continue;
    const [ep] = await doc.embedPdf(l.pdf, [0]);
    const p = pages[i], b = p.getCropBox(), rot = ((p.getRotation().angle % 360) + 360) % 360, W = b.width, H = b.height;
    const vw = rot % 180 ? H : W, vh = rot % 180 ? W : H, sx = vw / ep.width, sy = vh / ep.height;
    const m = rot === 90 ? [0, sx, -sy, 0, W, 0] : rot === 180 ? [-sx, 0, 0, -sy, W, H] : rot === 270 ? [0, -sx, sy, 0, 0, H] : [sx, 0, 0, sy, 0, 0];
    m[4] += b.x; m[5] += b.y;
    p.pushOperators(pushGraphicsState(), concatTransformationMatrix(...m), drawObject(p.node.newXObject('Text', ep.ref)), popGraphicsState());
  }
  await doc.flush();
}
export async function applyExtras(A, bytes, X) {
  const doc = await window.PDFLib.PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  if (X.layers) await addLayers(doc, X);
  if (X.pdfa) { X.issues = pdfaIssues(doc); if (!X.issues.length) makePdfA(doc, baseName(A.file.name)); }
  return doc.save({ useObjectStreams: true, updateFieldAppearances: false });
}

export function ocrSummary(X) {
  if (!X?.layers) return null;
  const L = X.pages.map(i => X.layers.get(i)), hits = L.filter(l => l.pdf);
  return { n: hits.length, conf: hits.length ? Math.round(hits.reduce((s, l) => s + l.conf, 0) / hits.length) : 0, pages: X.pages.map((i, k) => ({ page: i + 1, text: L[k].text })) };
}

/** Convierte todas las páginas en imagen: lo pide la persona cuando un PDF no puede ser PDF/A tal cual. */
async function pressFlat(A, level, tick, stale) {
  const B = A.cap * MARGIN, L = [[200, .75], [170, .68], [150, .6], [135, .55], [120, .5], ...(level === 2 ? FORCE : [])];
  let run;
  for (let k = 0; k < L.length; k++) {
    if (k < L.length - 1 && await estRaster(A, L[k], stale) > B * 1.03) continue;
    run = await buildRaster(A, L[k], k < 3 ? 'safe' : k < 5 ? 'legible' : 'forced', tick, stale);
    if (run.bytes.length <= B) break;
  }
  return { ...rasterResult(A, run), raster: false };
}

export async function pressPdfFull(A, level, tick, stale) {
  const cap = A.cap, check = A.check, X = await prepareExtras(A, tick, stale);
  const untouched = () => ({ kind: 'pdf', data: A.file, outBytes: A.origBytes, zone: 'original', detail: [msg('detail.untouched')] });
  const notes = () => [
    applied.ocr && wantsExtras(check) && !A.scan.length && !A.flat && msg('note.ocrNotNeeded'),
    X?.pdfa && X.issues.length > 0 && msg('note.notPdfa', { why: X.issues })
  ].filter(Boolean);

  if (!X || (check.pdfa && !X.layers && A.origBytes <= cap)) {
    const r = A.origBytes <= cap ? untouched() : await verified(A, await pressPdf(A, level, tick, stale), tick);
    r.notes = [...notes(), ...(X ? [msg('note.alreadyPdfa')] : [])];
    return r;
  }

  const sub = (p, m) => tick(p == null ? null : .55 + .4 * p, m);
  let r, out;
  for (let k = 0, extra = X.bytes; k < 2; k++) {
    A.cap = Math.max(2000, cap - extra / MARGIN);
    let fitted;
    try {
      r = A.flat ? await pressFlat(A, level, sub, stale)
        : A.origBytes <= A.cap ? pdfResult(A, A.lossless || A.orig, 'lossless', { method: 'lossless', detail: [msg('detail.lossless', { pages: A.pages })] })
        : await pressPdf(A, level, sub, stale);
      fitted = r.outBytes <= A.cap;
    } finally { A.cap = cap; }
    tick(.96, msg(X.pdfa ? 'busy.pdfa' : 'busy.layers'));
    out = await applyExtras(A, new Uint8Array(await r.data.arrayBuffer()), X);
    if (stale()) throw STALE;
    if (out.length <= cap || !fitted) break;
    extra += out.length - cap + 2000; // se ha pasado por poco: segundo intento con más margen
  }
  if (X.issues.length && !X.layers && A.origBytes <= cap) return { ...untouched(), notes: notes(), canFlat: true };
  if (r.zone === 'original') Object.assign(r, { zone: 'lossless', method: 'lossless' });
  Object.assign(r, { data: new Blob([out], { type: 'application/pdf' }), outBytes: out.length, notes: notes(), canFlat: X.issues.length > 0, pdfa: X.pdfa && !X.issues.length, ocr: ocrSummary(X) });
  if (X.layers) r.skip = new Set(X.pages);
  return verified(A, r, tick);
}
