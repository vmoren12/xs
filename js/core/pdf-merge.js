/* Une PDF y fotos en un solo PDF. */
import { decode, encodeAt } from './images.js';
import { ensurePdf } from './vendor.js';
import { loadUnlinked } from './pdf.js';

const A4 = [595.28, 841.89], EDGE = 40;

async function addPhoto(doc, file) {
  const src = await decode(file), b = await encodeAt(src, 6000, .92);
  src.close?.();
  const img = await doc.embedJpg(new Uint8Array(await b.arrayBuffer())), P = img.width > img.height ? [...A4].reverse() : A4;
  const k = Math.min((P[0] - EDGE) / img.width, (P[1] - EDGE) / img.height), width = img.width * k, height = img.height * k;
  doc.addPage(P).drawImage(img, { x: (P[0] - width) / 2, y: (P[1] - height) / 2, width, height });
}

/** @param {{file: File, type: 'pdf'|'img'}[]} items */
export async function mergeToPdf(items, name) {
  await ensurePdf();
  const doc = await window.PDFLib.PDFDocument.create();
  for (const { file, type } of items) {
    if (type === 'img') { await addPhoto(doc, file); continue; }
    const src = await loadUnlinked(new Uint8Array(await file.arrayBuffer()));
    (await doc.copyPages(src, src.getPageIndices())).forEach(p => doc.addPage(p));
  }
  return new File([await doc.save({ useObjectStreams: true })], name, { type: 'application/pdf' });
}
