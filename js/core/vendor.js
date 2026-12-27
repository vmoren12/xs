/* Carga perezosa de los componentes de terceros: nada se descarga hasta que hace falta. */
import { AppError } from '../i18n.js';

const VENDOR = new URL('../../vendor/', import.meta.url);
export const WORKERS = new URL('../workers/', import.meta.url);
const pending = new Map();

function once(key, load) {
  if (!pending.has(key)) pending.set(key, load().catch(e => { pending.delete(key); throw e; }));
  return pending.get(key);
}

export const loadScript = path => once(path, () => new Promise((res, rej) => {
  const n = document.createElement('script');
  n.src = new URL(path, VENDOR);
  n.onload = () => res();
  n.onerror = () => { n.remove(); rej(new AppError('err.network')); };
  document.head.append(n);
}));

async function fetchBytes(path) {
  let r;
  try { r = await fetch(new URL(path, VENDOR)); } catch { throw new AppError('err.network'); }
  if (!r.ok) throw new AppError('err.network');
  return new Uint8Array(await r.arrayBuffer());
}

export async function fetchGzip(path) {
  if (typeof DecompressionStream === 'undefined') throw new AppError('err.oldBrowser');
  const b = await fetchBytes(path);
  if (b[0] !== 0x1f || b[1] !== 0x8b) return b; // el servidor ya lo ha descomprimido
  return new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}

export const loadJSZip = async () => { await loadScript('jszip/jszip.js'); return window.JSZip; };
export const loadPdfLib = async () => { await loadScript('pdf-lib/pdf-lib.js'); return window.PDFLib; };

/* ---------- pdf.js ---------- */
class LocalFonts {
  async fetch({ filename }) { return fetchBytes('pdfjs/standard_fonts/' + filename); }
}

let pdfWorker = null;
/** El PDF se interpreta en un Worker aislado. Si el navegador no lo permite, se usa el hilo principal. */
function startPdfWorker() {
  return new Promise((res, rej) => {
    const w = new Worker(new URL('pdfjs/pdf.worker.js', VENDOR));
    const end = (ok, e) => { clearTimeout(timer); w.removeEventListener('message', ready); if (ok) res(w); else { w.terminate(); rej(e); } };
    const ready = () => end(true);
    const timer = setTimeout(() => end(false, new Error('Worker sin respuesta')), 15000);
    w.addEventListener('message', ready);
    w.addEventListener('error', e => { e.preventDefault(); end(false, new Error('Worker no disponible')); }, { once: true });
  });
}
export const ensurePdf = () => once('pdf-engine', async () => {
  await Promise.all([loadScript('pdfjs/pdf.js'), loadPdfLib()]);
  try { pdfWorker = window.pdfjsLib.PDFWorker.fromPort({ port: await startPdfWorker() }); }
  catch {
    await loadScript('pdfjs/pdf.worker.js');
    if (!window.pdfjsWorker) throw new AppError('err.pdfEngine');
  }
});

export async function openPdf(bytes) {
  await ensurePdf();
  return window.pdfjsLib.getDocument({
    data: bytes.slice(), isEvalSupported: false, enableXfa: false, disableFontFace: true, useSystemFonts: false,
    useWorkerFetch: false, StandardFontDataFactory: LocalFonts, standardFontDataUrl: 'local/', stopAtErrors: false, verbosity: 0,
    ...(pdfWorker ? { worker: pdfWorker } : {})
  }).promise;
}
