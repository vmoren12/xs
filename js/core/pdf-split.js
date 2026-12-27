/* Divide un PDF en partes seguidas que caben cada una en el límite. */
import { IMG_SAFE_LAST, MARGIN, PDFA_RESERVE, STALE } from '../config.js';
import { AppError, msg } from '../i18n.js';
import { sleep } from '../lib/dom.js';
import { buildRaster, extractPages, loadUnlinked, rasterSteps, verifyPages } from './pdf.js';
import { applyExtras, ocrSummary, prepareExtras, pressPdfFull } from './pdf-extras.js';

export const canSplit = A => A.kind === 'pdf' && A.pages > 1 && !A.encrypted;

/** Llena cada parte con tantas páginas como quepan. Devuelve null si una página sola ya no cabe. */
async function pack(bytes, B, say, stale) {
  const src = await loadUnlinked(bytes), n = src.getPageCount(), parts = [];
  for (let i = 0; i < n;) {
    say(i, n);
    await sleep(0);
    let lo = i, hi = n - 1, best = null, j = Math.min(n - 1, i + Math.max(0, Math.floor(B / (bytes.length / n)) - 1));
    while (lo <= hi) {
      const out = await extractPages(src, Array.from({ length: j - i + 1 }, (_, k) => i + k));
      if (stale()) throw STALE;
      if (out.length <= B) { best = { bytes: out, from: i, to: j }; lo = j + 1; } else hi = j - 1;
      j = Math.max(lo, (lo + hi) >> 1);
    }
    if (!best) return null;
    parts.push(best);
    i = best.to + 1;
  }
  return parts;
}

/** maxParts: número de archivos que se admiten, si hay límite. */
export async function pressSplit(A, maxParts, tick, stale) {
  const X = await prepareExtras(A, tick, stale), B = A.cap * MARGIN - (X?.pdfa ? PDFA_RESERVE : 0);
  const say = (i, n) => tick(.1 + .8 * i / n, msg('busy.split', { i: i + 1, n }));
  const sources = [['lossless', async () => A.lossless || A.orig]], R = A.pdf ? rasterSteps(A) : { safe: [] };
  if (A.imgRuns[IMG_SAFE_LAST]) sources.push(['safe', async () => A.imgRuns[IMG_SAFE_LAST].bytes]);
  if (R.safe.length) sources.push(['safe', async () => (await buildRaster(A, R.safe.at(-1), 'safe', tick, stale)).bytes]);
  let pick = null;
  for (const [zone, get] of sources) {
    let src = await get();
    if (X?.layers) src = await applyExtras(A, src, { layers: X.layers, pages: X.pages });
    const parts = await pack(src, B, say, stale);
    if (!parts) continue;
    const ok = !maxParts || parts.length <= maxParts;
    if (!pick || ok || parts.length < pick.parts.length) pick = { parts, zone };
    if (ok) break;
  }
  if (!pick) throw new AppError('err.split', { cap: A.cap });
  if (pick.parts.length === 1) return pressPdfFull(A, 0, tick, stale); // con compresión segura ya cabe entero

  let issues = [];
  if (X?.pdfa) for (const p of pick.parts) { const Y = { pdfa: true, issues: [] }; p.bytes = await applyExtras(A, p.bytes, Y); issues.push(...Y.issues); }
  tick(.95, msg('busy.verify'));
  const parts = [];
  for (const p of pick.parts) {
    await verifyPages(A, p.bytes, p.from, p.to, { sameText: true, skip: X?.layers ? new Set(X.pages) : null });
    parts.push({ data: new Blob([p.bytes], { type: 'application/pdf' }), outBytes: p.bytes.length, from: p.from, to: p.to });
  }
  const unique = [...new Map(issues.map(m => [JSON.stringify(m), m])).values()];
  return {
    kind: 'parts', parts, zone: pick.zone, outBytes: parts.reduce((s, p) => s + p.outBytes, 0), detail: [msg('detail.parts')],
    pdfa: !!X?.pdfa && !unique.length, ocr: ocrSummary(X), notes: unique.length ? [msg('note.notPdfa', { why: unique })] : []
  };
}
