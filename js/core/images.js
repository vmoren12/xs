/* Fotos y utilidades de imagen que comparten los demás formatos. */
import { SAFE_LONG, FLOOR_LONG, MIN_LONG, SAFE_Q, FLOOR_Q, MIN_Q, MARGIN, STALE } from '../config.js';
import { AppError, msg } from '../i18n.js';

export const encode = (canvas, q) => new Promise((res, rej) => canvas.toBlob(b => b ? res(b) : rej(new AppError('err.encode')), 'image/jpeg', q));
const dims = src => [src.naturalWidth || src.width, src.naturalHeight || src.height];
/** Safari en iPhone deja en blanco los lienzos de más de 16,7 millones de píxeles. */
export const capScale = (w, h) => Math.min(1, Math.sqrt(16.7e6 / (w * h)));
export const release = canvas => { canvas.width = canvas.height = 0; };

/* ---------- EXIF: el navegador gira las fotos según esta marca; los PDF y los documentos la ignoran ---------- */
function exifAt(u8) {
  if (u8[0] !== 0xFF || u8[1] !== 0xD8) return null;
  for (let i = 2; i + 4 < u8.length && u8[i] === 0xFF;) {
    const m = u8[i + 1], len = (u8[i + 2] << 8) | u8[i + 3];
    if (m === 0xDA || len < 2) break;
    if (m === 0xE1 && u8[i + 4] === 0x45 && u8[i + 5] === 0x78) return { at: i, len: len + 2 };
    i += 2 + len;
  }
  return null;
}
export function exifOrientation(u8) {
  const e = exifAt(u8); if (!e) return 1;
  try {
    const t = e.at + 10, v = new DataView(u8.buffer, u8.byteOffset, Math.min(u8.length, e.at + e.len)), le = v.getUint16(t) === 0x4949;
    const d = t + v.getUint32(t + 4, le), n = v.getUint16(d, le);
    for (let k = 0; k < n; k++) if (v.getUint16(d + 2 + k * 12, le) === 0x0112) return v.getUint16(d + 10 + k * 12, le);
  } catch { /* EXIF mal formado */ }
  return 1;
}
export function stripExif(u8) {
  const e = exifAt(u8); if (!e) return u8;
  const o = new Uint8Array(u8.length - e.len);
  o.set(u8.subarray(0, e.at)); o.set(u8.subarray(e.at + e.len), e.at);
  return o;
}

/* ---------- Fotos ---------- */
export async function decode(file) {
  try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch {
    const url = URL.createObjectURL(file);
    try { const img = new Image(); img.src = url; await img.decode(); return img; }
    catch { throw new AppError('err.photo', { name: file.name }); }
    finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
  }
}

export async function encodeAt(src, long, q) {
  const [W, H] = dims(src), k = Math.min(1, long / Math.max(W, H), capScale(W, H));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(W * k)); c.height = Math.max(1, Math.round(H * k));
  const x = c.getContext('2d', { alpha: false });
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, c.width, c.height);
  const b = await encode(c, q);
  release(c);
  return b;
}

export async function analyzeImage(file, P, stale) {
  P(.1, msg('busy.measure'));
  const src = await decode(file);
  if (stale()) throw STALE;
  const [W, H] = dims(src), L = Math.max(W, H);
  const safeLong = Math.min(L, SAFE_LONG), floorLong = Math.min(L, FLOOR_LONG);
  const safe = Math.min(file.size, (await encodeAt(src, safeLong, SAFE_Q)).size);
  const floor = Math.min(safe, (await encodeAt(src, floorLong, FLOOR_Q)).size);
  const min = Math.min(floor, (await encodeAt(src, Math.min(L, MIN_LONG), MIN_Q)).size);
  src.close?.();
  if (stale()) throw STALE;
  return { kind: 'img', file, origBytes: file.size, W, H, L, safeLong, floorLong, safe, floor, min, pages: 0 };
}

/** level: 0 = calidad segura, 1 = hasta el mínimo legible, 2 = lo que haga falta. */
function photoPasses(A, level) {
  const p = [{ startLong: Math.min(6000, A.L), minLong: A.safeLong, minQ: SAFE_Q, maxQ: A.fine ? .98 : .92, zone: 'safe' }];
  if (level) p.push({ startLong: A.safeLong, minLong: A.floorLong, minQ: FLOOR_Q, maxQ: .7, zone: 'legible' });
  if (level === 2) p.push({ startLong: A.floorLong, minLong: Math.min(A.L, MIN_LONG), minQ: MIN_Q, maxQ: .5, zone: 'forced' });
  return p;
}

/** Busca la mayor calidad que cabe, pasada a pasada, de la zona segura hacia abajo. */
async function compressImage(src, budget, passes, onP, fine) {
  const [W, H] = dims(src), L = Math.max(W, H);
  const cv = document.createElement('canvas'), ctx = cv.getContext('2d', { alpha: false });
  let smallest = null, n = 0;
  try {
    for (const ps of passes) {
      const longs = [];
      for (let l = ps.startLong; l > ps.minLong * 1.01; l = Math.round(l * .87)) longs.push(l);
      longs.push(ps.minLong);
      for (const long of longs) {
        const k = Math.min(1, long / L, capScale(W, H));
        const w = Math.max(1, Math.round(W * k)), h = Math.max(1, Math.round(H * k));
        cv.width = w; cv.height = h;
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
        ctx.imageSmoothingQuality = 'high'; ctx.drawImage(src, 0, 0, w, h);
        onP(Math.min(.95, ++n / 8));
        let lo = ps.minQ, hi = ps.maxQ;
        const top = await encode(cv, hi);
        if (top.size <= budget) return { blob: top, q: hi, w, h, W, H, zone: ps.zone };
        const low = await encode(cv, lo);
        if (!smallest || low.size < smallest.blob.size) smallest = { blob: low, q: lo, w, h, W, H, zone: ps.zone };
        if (low.size > budget) continue;
        let best = low, bq = lo;
        for (let i = 0; i < 5; i++) {
          const m = (lo + hi) / 2, b = await encode(cv, m);
          if (b.size <= budget) { best = b; bq = m; lo = m; } else hi = m;
        }
        const r = { blob: best, q: bq, w, h, W, H, zone: ps.zone };
        return fine ? await grow(src, cv, r, budget, long === longs[0] ? long : longs[longs.indexOf(long) - 1]) : r;
      }
    }
    return smallest;
  } finally { release(cv); }
}

/** Ajuste fino: con la calidad ya elegida, agranda la foto lo poco que aún cabe. */
async function grow(src, cv, r, budget, maxLong) {
  const ctx = cv.getContext('2d', { alpha: false });
  for (let i = 0; i < 3 && budget - r.blob.size > Math.max(1000, budget * .008); i++) {
    const k = Math.min(maxLong / Math.max(r.w, r.h), r.W / r.w, Math.sqrt(budget / r.blob.size) * .999), w = Math.round(r.w * k), h = Math.round(r.h * k);
    if (w <= r.w || h <= r.h) break;
    cv.width = w; cv.height = h;
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
    ctx.imageSmoothingQuality = 'high'; ctx.drawImage(src, 0, 0, w, h);
    const blob = await encode(cv, r.q);
    if (blob.size > budget) break;
    r = { ...r, blob, w, h };
  }
  return r;
}

export async function pressImage(A, level, tick, stale) {
  const src = await decode(A.file);
  const r = await compressImage(src, A.cap * MARGIN, photoPasses(A, level), p => tick(p, msg('busy.photo')), A.fine);
  src.close?.();
  if (stale()) throw STALE;
  return { kind: 'img', data: r.blob, outBytes: r.blob.size, zone: r.zone, detail: [msg('detail.photo', { q: Math.round(r.q * 100), W: r.W, H: r.H, w: r.w, h: r.h })] };
}
