/* De dónde salen las imágenes de la vista previa. Cada fuente da pares { before, after } de un elemento del DOM.
   Los PDF se abren solo mientras se miran y se pintan página a página. */
import { h } from '../lib/dom.js';
import { openPdf } from '../core/vendor.js';
import { renderPage } from '../core/pdf.js';

const LONG_SIDE = 1700;
const PHOTO_EXT = /\.(jpe?g|png|webp|gif|bmp|avif)$/i;

function imageSource(pairs, kind) {
  const urls = [];
  const img = blob => { const u = URL.createObjectURL(blob); urls.push(u); const n = h('img', { alt: '', draggable: 'false' }); n.src = u; return n.decode().then(() => n); };
  return {
    count: pairs.length, kind, start: 0,
    async load(i) { const [before, after] = await Promise.all([img(pairs[i][0]), pairs[i][1] ? img(pairs[i][1]) : null]); return { before, after }; },
    close() { urls.forEach(u => URL.revokeObjectURL(u)); }
  };
}

function pdfSource(it, res) {
  const open = new Map(); let closed = false;
  const doc = blob => {
    if (!open.has(blob)) open.set(blob, blob.arrayBuffer().then(b => openPdf(new Uint8Array(b))));
    return open.get(blob).then(d => { if (closed) { d.destroy(); throw new Error('cerrado'); } return d; });
  };
  const page = async (blob, i) => {
    const d = await doc(blob), v = (await d.getPage(i + 1)).getViewport({ scale: 1 });
    return renderPage(d, i, LONG_SIDE / Math.max(v.width, v.height) * 72);
  };
  const after = i => {
    if (!res) return null;
    if (res.kind !== 'parts') return page(res.data, i);
    const p = res.parts.find(x => i >= x.from && i <= x.to);
    return page(p.data, i - p.from);
  };
  return {
    count: it.info?.pages || it.check?.pages || 1, kind: 'page', start: it.info?.heavyPage || 0,
    async load(i) { const before = await page(it.file, i); return { before, after: await after(i) }; },
    close() { closed = true; open.forEach(p => p.then(d => d.destroy(), () => {})); open.clear(); }
  };
}

/** Devuelve null si no hay nada que enseñar, o { empty: clave } si hay que explicarlo. */
export function previewSource(it, res) {
  const changed = res && res.zone !== 'original' ? res : null;
  if (it.type === 'pdf') return pdfSource(it, changed);
  if (it.type === 'img') return imageSource([[it.file, changed?.data]], 'image');
  if (it.type === 'aud') return { audio: [it.file, changed?.data] };
  if (it.type === 'off') return changed?.shots?.length ? imageSource(changed.shots.map(x => [x.a, x.b]), 'image') : { empty: changed ? 'cmp.noImages' : it.go ? 'cmp.none' : 'cmp.later' };
  return PHOTO_EXT.test(it.file.name) ? imageSource([[it.file, null]], 'image') : { empty: 'cmp.none' };
}
