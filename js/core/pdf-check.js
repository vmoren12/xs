/* Revisa un PDF antes de tocarlo: firma, cifrado, acciones, adjuntos y formularios. */
import { AppError } from '../i18n.js';
import { ensurePdf, openPdf } from './vendor.js';

function hasBytes(u8, text) {
  const p = [...text].map(c => c.charCodeAt(0));
  for (let i = u8.indexOf(p[0]); i !== -1; i = u8.indexOf(p[0], i + 1)) {
    let k = 1;
    while (k < p.length && u8[i + k] === p[k]) k++;
    if (k === p.length) return true;
  }
  return false;
}

export async function checkPdf(file) {
  await ensurePdf();
  const u8 = new Uint8Array(await file.arrayBuffer());
  if (!hasBytes(u8.subarray(0, 1024), '%PDF-')) throw new AppError('err.notPdf');
  const c = { signed: hasBytes(u8, '/ByteRange'), encrypted: hasBytes(u8, '/Encrypt'), needsPassword: false, pdfa: hasBytes(u8, 'pdfaid:part') || hasBytes(u8, 'pdfaid="'), js: false, launch: false, attach: false, form: false, pages: 0 };
  try {
    const doc = await window.PDFLib.PDFDocument.load(u8, { ignoreEncryption: true, updateMetadata: false });
    c.encrypted = doc.isEncrypted;
    c.pages = doc.getPageCount();
    walk(doc, c);
  } catch { /* estructura rara: queda la búsqueda directa en los bytes */ }
  if (c.encrypted) {
    try { (await openPdf(u8)).destroy(); } catch (e) { if (e?.name === 'PasswordException') c.needsPassword = true; }
  }
  return c;
}

function walk(doc, c) {
  const { PDFName, PDFDict, PDFRawStream, PDFArray } = window.PDFLib, N = PDFName.of, ctx = doc.context, seen = new Set();
  const visit = (o, depth) => {
    if (o instanceof PDFRawStream) o = o.dict;
    if (depth > 12 || !o || seen.has(o)) return;
    if (o instanceof PDFArray) { seen.add(o); for (let i = 0; i < o.size(); i++) visit(o.get(i), depth + 1); return; }
    if (!(o instanceof PDFDict)) return;
    seen.add(o);
    const get = k => ctx.lookup(o.get(N(k))), type = get('Type'), ft = get('FT'), act = get('S');
    if (type === N('Sig') || type === N('DocTimeStamp') || (ft === N('Sig') && get('V')) || get('ByteRange')) c.signed = true;
    if (act === N('JavaScript') || get('JS')) c.js = true;
    if (act === N('Launch')) c.launch = true;
    if (type === N('Filespec') && get('EF')) c.attach = true;
    if (ft && ft !== N('Sig')) c.form = true;
    for (const [, v] of o.entries()) visit(v, depth + 1);
  };
  for (const [, o] of ctx.enumerateIndirectObjects()) visit(o, 0);
}
