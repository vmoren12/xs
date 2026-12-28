/* ZIP: se abre, se comprime lo de dentro y se vuelve a cerrar con las mismas carpetas. */
import { ZIP_MAX_BYTES, ZIP_MAX_FILES } from '../config.js';
import { AppError } from '../i18n.js';
import { extOf } from '../lib/format.js';
import { loadJSZip } from './vendor.js';

const JUNK = /(^|\/)(__MACOSX\/|\.DS_Store$|Thumbs\.db$|desktop\.ini$)/i;
const STORED = /\.(jpe?g|png|docx|xlsx|pptx|epub|zip|mp[34])$/i;

export async function expandZip(file) {
  const JSZip = await loadJSZip();
  let zip;
  try { zip = await JSZip.loadAsync(await file.arrayBuffer()); }
  catch (e) { throw new AppError(/encrypt/i.test(String(e)) ? 'err.zipPassword' : 'err.zipBroken', { name: file.name }); }
  const L = Object.values(zip.files).filter(f => !f.dir && !JUNK.test(f.name));
  if (!L.length) throw new AppError('err.zipEmpty', { name: file.name });
  if (L.length > ZIP_MAX_FILES) throw new AppError('err.zipMany', { name: file.name, n: L.length, max: ZIP_MAX_FILES });
  if (L.reduce((s, f) => s + (f._data?.uncompressedSize || 0), 0) > ZIP_MAX_BYTES) throw new AppError('err.zipHuge', { name: file.name });
  const out = [];
  for (const f of L) {
    const b = await f.async('uint8array'), name = f.name.split('/').pop();
    out.push(Object.assign(new File([b], name, { type: /\.pdf$/i.test(name) ? 'application/pdf' : '' }), { zipPath: f.name, packed: Math.ceil((f._data?.compressedSize || b.length) * 1.02) }));
  }
  return out;
}

/** Lo que ocupa la estructura del ZIP, aparte de los archivos. Las rutas con tildes se guardan dos veces. */
export const zipOverhead = paths => 150 + paths.reduce((s, p) => { const n = new TextEncoder().encode(p).length; return s + 170 + (n > p.length ? 4 : 2) * n; }, 0);

/** Ruta dentro del ZIP: la original, con la extensión y el número de parte del archivo de salida. */
function pathFor(f) {
  let p = f.path;
  if (extOf(p) !== extOf(f.name)) p = p.replace(/\.[^./]+$/, '') + extOf(f.name);
  return f.part ? p.replace(/(\.[^./]+)?$/, x => `_${f.part}${x}`) : p;
}

/** @param {{name: string, blob: Blob, path?: string, part?: number}[]} files */
export async function buildZip(files) {
  const JSZip = await loadJSZip(), zip = new JSZip(), used = new Set();
  for (const f of files) {
    const p = f.path ? pathFor(f) : f.name;
    let q = p, k = 2;
    while (used.has(q.toLowerCase())) q = p.replace(/(\.[^./]+)?$/, x => `-${k++}${x}`);
    used.add(q.toLowerCase());
    zip.file(q, f.blob, { compression: STORED.test(q) ? 'STORE' : 'DEFLATE', createFolders: false });
  }
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 9 } });
}
