/* Lo que la persona ha elegido. Se recuerda en este navegador. */
import { MIN_LIMIT, MAX_LIMIT, OCR_LANGS } from './config.js';
import { getLang } from './i18n.js';

const KEY = 'plaf:prefs';

export const settings = {
  limit: 2e6,
  /** A qué se aplica el límite: 'each' (cada archivo), 'total' (la suma) o 'zip' (un único ZIP). */
  scope: 'each',
  /** Segundo límite opcional: el total si scope es 'each', o cada archivo si es 'total'. */
  other: null,
  maxFiles: null,
  ocr: false,
  /** Idiomas del OCR. null = según el idioma de la página. */
  ocrLangs: null,
  pdfa: false,
  plainNames: false,
  maxName: null
};

const validSize = v => typeof v === 'number' && v >= MIN_LIMIT && v <= MAX_LIMIT;
const validCount = (v, max) => Number.isInteger(v) && v > 0 && v <= max;

export function loadSettings() {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) || '{}');
    if (validSize(p.limit)) settings.limit = p.limit;
    if (['each', 'total'].includes(p.scope)) settings.scope = p.scope;
    if (validSize(p.other)) settings.other = p.other;
    if (validCount(p.maxFiles, 999)) settings.maxFiles = p.maxFiles;
    if (validCount(p.maxName, 255)) settings.maxName = Math.max(12, p.maxName);
    for (const k of ['ocr', 'pdfa', 'plainNames']) settings[k] = p[k] === true;
    if (Array.isArray(p.ocrLangs)) settings.ocrLangs = p.ocrLangs.filter(l => OCR_LANGS.includes(l));
    if (!settings.ocrLangs?.length) settings.ocrLangs = null;
  } catch { /* preferencias ilegibles: se usan las de serie */ }
}

export function setSettings(patch) {
  Object.assign(settings, patch);
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* sin almacenamiento */ }
}

export const ocrLangs = () => settings.ocrLangs || (getLang() === 'en' ? ['eng'] : ['spa', 'cat']);
export const nameRules = () => ({ plain: settings.plainNames, max: settings.maxName });
/** Cuántos ajustes secundarios están en uso. */
export const activeExtras = () => [settings.other && settings.scope !== 'zip', settings.maxFiles, settings.ocr, settings.pdfa, settings.plainNames, settings.maxName].filter(Boolean).length;
