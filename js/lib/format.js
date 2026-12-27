/* Números, tamaños y nombres. El formato sigue al idioma elegido. */

let locale = 'es-ES';
export const setLocale = l => { locale = l; };

const num = (v, min, max = min) => v.toLocaleString(locale, { minimumFractionDigits: min, maximumFractionDigits: max });

/** Tamaño medido: «480 KB», «4,21 MB». */
export function fmt(b) {
  if (!isFinite(b) || b <= 0) return '0 KB';
  if (b < 999500) return num(Math.max(1, Math.round(b / 1e3)), 0) + ' KB';
  return num(b / 1e6, b < 1e7 ? 2 : 1) + ' MB';
}

/** Límite escrito por la persona: sin ceros de relleno. */
export const fmtLimit = b => b < 1e6 ? num(Math.round(b / 1e3), 0) + ' KB' : num(b / 1e6, 0, 2) + ' MB';

export const plainNumber = v => v.toLocaleString(locale, { maximumFractionDigits: 2, useGrouping: false });

/** Lee «1,5» y «1.5». Devuelve NaN si no es un número positivo. */
export function parseNumber(text) {
  const v = parseFloat(String(text).replace(/\s/g, '').replace(',', '.'));
  return v > 0 ? v : NaN;
}

export const saved = (out, inp) => Math.max(0, Math.min(out > 0 ? 99 : 100, Math.round((1 - out / inp) * 100)));

export function duration(s) {
  const m = Math.floor(s / 60), h = Math.floor(m / 60);
  if (h) return `${h} h ${m % 60} min`;
  return m ? `${m} min${Math.round(s % 60) ? ` ${Math.round(s % 60)} s` : ''}` : `${Math.round(s)} s`;
}

/* ---------- Nombres de archivo ---------- */

export const extOf = name => (name.match(/\.[^./]+$/) || [''])[0].toLowerCase();

/** Nombre sin extensión, sin caracteres de control ni los que prohíben los sistemas de archivos. */
export const baseName = name => name.replace(/\.[^.]+$/, '')
  .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '')
  .replace(/[\\/:*?"<>|]+/g, '_').trim().slice(0, 100) || 'archivo';

const toPlain = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/_{2,}/g, '_').replace(/^[_-]+|[_-]+$/g, '');

/**
 * Nombre de salida. Sin sufijo, sin cambio de formato y sin reglas, devuelve el original tal cual.
 * @param {{plain?: boolean, max?: number|null}} rules
 */
export function outputName(name, { suffix = '', ext = null, plain = false, max = null } = {}) {
  const e = ext || (name.match(/\.[^.]+$/) || [''])[0];
  if (!suffix && !ext && !plain && !max) return name;
  let stem = baseName(name);
  if (plain) stem = toPlain(stem) || 'archivo';
  if (max) stem = stem.slice(0, Math.max(1, max - suffix.length - e.length)).trim();
  return stem + suffix + e;
}

/** Añade -2, -3… a los nombres repetidos, respetando la longitud máxima. */
export function uniqueNames(files, max = null) {
  const used = new Set();
  return files.map(f => {
    let name = f.name, k = 2;
    while (used.has(name.toLowerCase())) name = outputName(f.name, { suffix: `-${k++}`, max });
    used.add(name.toLowerCase());
    return { ...f, name };
  });
}
