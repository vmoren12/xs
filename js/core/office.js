/* Word, Excel, PowerPoint, LibreOffice y EPUB: son ZIP con XML e imágenes.
   Solo se reducen las imágenes. El texto, las tablas y las fórmulas no se tocan. */
import { OFF_STEPS, OFF_TOP, OFF_SAFE, OFF_FLOOR, OFF_LAST, MARGIN, STALE } from '../config.js';
import { AppError, msg } from '../i18n.js';
import { refine, stepAt } from './refine.js';
import { loadJSZip } from './vendor.js';
import { capScale, encode, exifOrientation, release } from './images.js';

const MAX_SHOTS = 12;

async function openOffice(file) {
  const JSZip = await loadJSZip(), u8 = new Uint8Array(await file.arrayBuffer());
  if (u8[0] === 0xD0 && u8[1] === 0xCF) throw new AppError('err.officeOld');
  let zip;
  try { zip = await JSZip.loadAsync(u8); } catch { throw new AppError('err.officeBroken'); }
  if (!zip.file('[Content_Types].xml') && !zip.file('mimetype')) throw new AppError('err.officeFake');
  let total = 0; zip.forEach((_, f) => { total += f._data?.uncompressedSize || 0; });
  if (total > 1.5e9) throw new AppError('err.officeHuge');
  return zip;
}

export async function checkOffice(file) {
  const names = Object.keys((await openOffice(file)).files);
  return {
    signed: names.some(n => /^_xmlsignatures\/.+\.xml$|documentsignatures\.xml$|^META-INF\/signatures\.xml$/i.test(n)),
    macros: names.some(n => /vbaProject\.bin$|^Basic\/.+/i.test(n)),
    attach: names.some(n => /\/embeddings\/.+\.(bin|exe)$/i.test(n))
  };
}

function imagesIn(zip) {
  const re = zip.file('META-INF/container.xml') ? /\.(jpe?g|png)$/i : /(^|\/)(media|Pictures)\/[^/]+\.(jpe?g|png|bmp)$/i;
  return Object.values(zip.files).filter(f => !f.dir && re.test(f.name));
}

export async function analyzeOffice(file, P, stale) {
  P(.05, msg('busy.open'));
  const L = imagesIn(await openOffice(file));
  const A = { kind: 'off', file, origBytes: file.size, runs: {}, pages: 0, images: L.length, imgBytes: L.reduce((s, f) => s + (f._data?.compressedSize || 0), 0) };
  P(.2, msg('busy.measure'));
  const size = async idx => (await runOffice(A, idx, () => P(null), stale)).blob.size;
  A.safe = Math.min(file.size, await size(OFF_SAFE));
  A.floor = A.images ? Math.min(A.safe, await size(OFF_FLOOR)) : A.safe;
  A.min = A.images ? Math.min(A.floor, await size(OFF_LAST)) : A.safe;
  return A;
}

const hasAlpha = (x, w, h) => { const d = x.getImageData(0, 0, w, h).data; for (let i = 3; i < d.length; i += 4) if (d[i] < 250) return true; return false; };

async function runOffice(A, idx, onP, stale) {
  if (A.runs[idx]) return A.runs[idx];
  const [long, q] = stepAt(OFF_STEPS, idx, OFF_TOP), zip = await openOffice(A.file), ooxml = !!zip.file('[Content_Types].xml');
  const L = imagesIn(zip), renamed = new Map(), shots = [], cv = document.createElement('canvas');
  for (let k = 0; k < L.length; k++) {
    onP(k / L.length);
    if (stale()) throw STALE;
    const f = L[k], u8 = await f.async('uint8array'), jpg = u8[0] === 0xFF && u8[1] === 0xD8;
    if (u8.length < 20000 || (jpg && exifOrientation(u8) !== 1)) continue;
    let bmp;
    try { bmp = await createImageBitmap(new Blob([u8])); } catch { continue; }
    const s = Math.min(1, long / Math.max(bmp.width, bmp.height), capScale(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * s)), h = Math.max(1, Math.round(bmp.height * s));
    cv.width = w; cv.height = h;
    const x = cv.getContext('2d', { willReadFrequently: true });
    x.clearRect(0, 0, w, h); x.imageSmoothingQuality = 'high'; x.drawImage(bmp, 0, 0, w, h); bmp.close();
    let b;
    if (!jpg && (!ooxml || hasAlpha(x, w, h))) { if (s === 1) continue; b = await new Promise(r => cv.toBlob(r, 'image/png')); }
    else b = await encode(cv, q);
    if (!b || b.size > u8.length * .95) continue;
    let name = f.name;
    if (!jpg && b.type === 'image/jpeg') { // de PNG a JPG: hay que cambiar el nombre y todas sus referencias
      name = f.name.replace(/\.[^.]+$/, '_p.jpeg');
      while (zip.file(name)) name = name.replace('_p.jpeg', '_p_p.jpeg');
      renamed.set(f.name.split('/').pop(), name.split('/').pop());
      zip.remove(f.name);
    }
    zip.file(name, b, { compression: 'STORE' });
    shots.push({ size: u8.length, a: new Blob([u8]), b });
  }
  release(cv);
  if (renamed.size) await fixReferences(zip, renamed);
  if (stale()) throw STALE;
  const names = Object.keys(zip.files).filter(n => !zip.files[n].dir);
  const blob = await repack(zip, names, A.file.type || 'application/octet-stream');
  shots.sort((a, b) => b.size - a.size);
  const run = { blob, shots: shots.slice(0, MAX_SHOTS), n: names.length, changed: shots.length, long: Math.round(long), q };
  if (Number.isInteger(idx) || blob.size < 2e6) A.runs[idx] = run;
  return run;
}

async function fixReferences(zip, renamed) {
  for (const f of Object.values(zip.files)) {
    if (!/\.rels$/.test(f.name)) continue;
    const t = await f.async('string');
    const n = t.replace(/(\/|")([^"/]+\.(?:png|bmp))"/gi, (m, p, base) => renamed.has(base) ? `${p}${renamed.get(base)}"` : m);
    if (n !== t) zip.file(f.name, n);
  }
  let ct = await zip.file('[Content_Types].xml').async('string');
  for (const old of renamed.keys()) ct = ct.replace(new RegExp(`<Override[^>]*PartName="[^"]*/${old.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*/>`, 'g'), '');
  if (!/Extension="jpeg"/i.test(ct)) ct = ct.replace(/(<Types[^>]*>)/, '$1<Default Extension="jpeg" ContentType="image/jpeg"/>');
  zip.file('[Content_Types].xml', ct);
}

/** En LibreOffice y EPUB, «mimetype» debe ir primero y sin comprimir. */
async function repack(zip, names, mimeType) {
  const JSZip = await loadJSZip(), out = new JSZip();
  if (zip.file('mimetype')) out.file('mimetype', await zip.file('mimetype').async('uint8array'), { compression: 'STORE' });
  for (const n of names) if (n !== 'mimetype') out.file(n, await zip.file(n).async('uint8array'), { compression: /\.(jpe?g|png|gif)$/i.test(n) ? 'STORE' : 'DEFLATE', createFolders: false });
  return out.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 9 }, mimeType });
}

async function verify(r) {
  const JSZip = await loadJSZip(), z = await JSZip.loadAsync(r.blob);
  if (Object.values(z.files).filter(f => !f.dir).length !== r.n) throw new AppError('err.officeVerify');
  for (const f of z.file(/\.(xml|rels)$/).slice(0, 40)) {
    if (new DOMParser().parseFromString(await f.async('string'), 'application/xml').querySelector('parsererror')) throw new AppError('err.officeVerify');
  }
}

export async function pressOffice(A, level, tick, stale) {
  const B = A.cap * MARGIN, say = p => tick(.1 + .8 * p, msg('busy.images'));
  const [lo, hi, zone] = B >= A.safe || level === 0 ? [0, OFF_SAFE, 'safe'] : B >= A.floor || level === 1 ? [OFF_SAFE + 1, OFF_FLOOR, 'legible'] : [OFF_FLOOR + 1, OFF_LAST, 'forced'];
  let L = lo, H = hi;
  while (L < H) {
    const m = (L + H) >> 1;
    if ((await runOffice(A, m, say, stale)).blob.size <= B) H = m; else L = m + 1;
  }
  const at = i => runOffice(A, i, say, stale), r = A.fine ? await refine(at, x => x.blob.size, H, B, A.runs[H - 1]?.blob.size) : await at(H);
  tick(.96, msg('busy.verify'));
  await verify(r);
  return {
    kind: 'off', data: r.blob, outBytes: r.blob.size, zone: r.changed ? zone : 'lossless', shots: r.shots,
    detail: [r.changed ? msg('detail.office', { n: r.changed, px: r.long, q: Math.round(r.q * 100) }) : msg('detail.officeNone')]
  };
}
