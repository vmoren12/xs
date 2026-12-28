/* OCR: reconoce el texto de las páginas escaneadas con Tesseract, en un Worker propio. */
import { STALE } from '../config.js';
import { AppError, msg } from '../i18n.js';
import { applied, ocrLangs } from '../settings.js';
import { fetchGzip, WORKERS } from './vendor.js';
import { capScale, release } from './images.js';
import { renderPage } from './pdf.js';

const IDLE_MS = 20000;
const cache = new WeakMap(); // archivo → Map('idiomas|página' → capa de texto)
let worker = null, starting = null, startedWith = '', idleTimer = 0, seq = 0;
const waiting = new Map(); // cada petición lleva número: una respuesta tardía no se mezcla con la siguiente

function ask(message, transfer = [], onP) {
  return new Promise((res, rej) => { message.id = ++seq; waiting.set(message.id, { res, rej, onP }); worker.postMessage(message, transfer); });
}
function stop() {
  clearTimeout(idleTimer); starting = null; startedWith = '';
  worker?.terminate(); worker = null;
  waiting.forEach(w => w.rej(new AppError('err.ocrStopped'))); waiting.clear();
}
/** Libera la memoria del motor cuando lleva un rato sin trabajo. */
function stopWhenIdle() { clearTimeout(idleTimer); idleTimer = setTimeout(() => waiting.size ? stopWhenIdle() : stop(), IDLE_MS); }

function start(langs) {
  clearTimeout(idleTimer);
  const key = langs.join('+');
  if (starting && startedWith !== key) stop();
  startedWith = key;
  return starting ||= boot(langs);
}
async function boot(langs) {
  try {
    const [wasm, ...data] = await Promise.all(['tesseract/tesseract-core.wasm.gz', ...langs.map(l => `tesseract/${l}.traineddata.gz`)].map(fetchGzip));
    worker = new Worker(new URL('ocr.worker.js', WORKERS));
    worker.onmessage = ({ data: d }) => {
      const w = waiting.get(d.id); if (!w) return;
      if (d.p != null) { w.onP?.(d.p); return; }
      waiting.delete(d.id);
      if (d.err) w.rej(new Error(d.err)); else w.res(d);
    };
    worker.onerror = e => { e.preventDefault(); stop(); };
    await ask({ wasm: wasm.buffer, langs: Object.fromEntries(langs.map((l, i) => [l, data[i]])) }, [wasm.buffer, ...data.map(d => d.buffer)]);
  } catch (e) { stop(); throw e instanceof AppError ? e : new AppError('err.ocrStart'); }
}

/* El reconocedor lee la ele geminada catalana como un guion: «col-legi». Se corrige también en la capa invisible. */
const GEMINATE = /([lL])[-–•]([lL])/g;
async function fixGeminate(pdf, text) {
  if (!text.match(GEMINATE)) return pdf;
  const { PDFDocument, PDFName, decodePDFRawStream } = window.PDFLib;
  const doc = await PDFDocument.load(pdf, { updateMetadata: false }), node = doc.getPages()[0].node, C = PDFName.of('Contents');
  const t = new TextDecoder('latin1').decode(decodePDFRawStream(doc.context.lookup(node.get(C))).decode())
    .replace(/<([0-9A-Fa-f]+)>/g, (m, hex) => '<' + (hex.match(/.{4}/g) || []).join(' ').replace(/(006C|004C) (002D|2013|2022) (?=006C|004C)/gi, '$1 00B7 ').replace(/ /g, '') + '>');
  node.set(C, doc.context.register(doc.context.flateStream(t)));
  return doc.save();
}

function toPgm(canvas) {
  const w = canvas.width, h = canvas.height, d = canvas.getContext('2d').getImageData(0, 0, w, h).data;
  const head = new TextEncoder().encode(`P5\n${w} ${h}\n255\n`), out = new Uint8Array(head.length + w * h);
  out.set(head);
  for (let p = 0, o = head.length; p < d.length; p += 4) out[o++] = (d[p] * 77 + d[p + 1] * 150 + d[p + 2] * 29) >> 8;
  return out;
}

/** Devuelve un Map: página → { pdf (capa invisible) | null, text, conf }. */
export async function recognize(A, pages, tick, stale) {
  const langs = ocrLangs(applied), prefix = langs.join('+') + '|', done = cache.get(A.file) || new Map();
  cache.set(A.file, done);
  const todo = pages.filter(i => !done.has(prefix + i));
  if (todo.length) {
    tick(.02, msg('busy.ocrStart'));
    try {
      for (let k = 0; k < todo.length; k++) {
        const i = todo[k], at = { i: k + 1, n: todo.length };
        await start(langs);
        if (stale()) throw STALE;
        tick(.03 + .5 * k / todo.length, msg('busy.ocr', at));
        const v = (await A.pdf.getPage(i + 1)).getViewport({ scale: 1 });
        const dpi = Math.min(250, 4000 / Math.max(v.width, v.height) * 72, 250 * capScale(v.width * 250 / 72, v.height * 250 / 72));
        const c = await renderPage(A.pdf, i, dpi), img = toPgm(c);
        release(c);
        if (stale()) throw STALE;
        const r = await ask({ img, dpi: Math.round(dpi) }, [img.buffer], p => { if (!stale()) tick(null, msg('busy.ocr', { ...at, p: Math.max(0, Math.min(100, Math.round(p))) })); });
        const text = r.text.trim().replace(GEMINATE, '$1·$2');
        done.set(prefix + i, text ? { pdf: await fixGeminate(r.pdf, r.text), text, conf: r.conf } : { pdf: null, text: '', conf: 0 });
        if (stale()) throw STALE;
      }
    } catch (e) { if (e !== STALE) stop(); throw e; }
    finally { stopWhenIdle(); }
  }
  return new Map(pages.map(i => [i, done.get(prefix + i)]));
}
