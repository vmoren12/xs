/* Lo que la persona ha elegido. Se recuerda en este navegador.
   settings es lo que marcan los mandos; applied, aquello con lo que se ha comprimido. Pasa de uno a otro al pulsar «Comprimir». */
import { MIN_LIMIT, MAX_LIMIT, OCR_LANGS } from './config.js';
import { getLang } from './i18n.js';

const KEY = 'prensit:prefs';

export const settings = {
  /** Cada archivo, hasta donde no se nota. Si es false, manda limit, que se recuerda por si se vuelve a él. */
  auto: true,
  limit: 2e6,
  /** A qué se aplica el límite: 'each' (cada archivo) o 'total' (la suma). */
  scope: 'each',
  /** Segundo límite opcional: el total si scope es 'each', o cada archivo si es 'total'. */
  other: null,
  maxFiles: null,
  /** Un archivo suelto también se descarga dentro de un ZIP. Varios van siempre en uno. */
  zip: false,
  ocr: false,
  /** Idiomas del OCR. null = según el idioma de la página. */
  ocrLangs: null,
  pdfa: false,
  plainNames: false,
  maxName: null
};

export const applied = {};
/** Lo que obliga a volver a comprimir. Los nombres se cambian sobre la marcha. */
const WORK = ['auto', 'limit', 'scope', 'other', 'maxFiles', 'zip', 'ocr', 'ocrLangs', 'pdfa'];
const copy = (from, to) => WORK.forEach(k => { to[k] = from[k]; });
export const applySettings = () => copy(settings, applied);
export const revertSettings = () => { copy(applied, settings); setSettings({}); };
/** ¿Marcan los mandos algo distinto de lo aplicado? ignore: los ajustes que ahora mismo no cambian nada. */
export const settingsChanged = ignore => WORK.some(k => !ignore.includes(k) && (k === 'ocrLangs' ? settings.ocr && ocrLangs(settings).join() !== ocrLangs(applied).join() : settings[k] !== applied[k]));

/* Al abrir un ZIP el límite pasa a ser el del conjunto, pero solo mientras esté cargado: no cambia la preferencia. */
let ownScope = null;
export function borrowScope(scope) { ownScope ??= settings.scope; settings.scope = scope; }
export function returnScope() { if (ownScope) settings.scope = ownScope; ownScope = null; }

const validSize = v => typeof v === 'number' && v >= MIN_LIMIT && v <= MAX_LIMIT;
const validCount = (v, max) => Number.isInteger(v) && v > 0 && v <= max;

export function loadSettings() {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) || '{}');
    /* Quien ya había elegido un tamaño lo conserva. */
    if (validSize(p.limit)) { settings.limit = p.limit; settings.auto = p.auto === true; }
    if (['each', 'total'].includes(p.scope)) settings.scope = p.scope;
    if (validSize(p.other)) settings.other = p.other;
    if (validCount(p.maxFiles, 999)) settings.maxFiles = p.maxFiles;
    if (validCount(p.maxName, 255)) settings.maxName = Math.max(12, p.maxName);
    for (const k of ['zip', 'ocr', 'pdfa', 'plainNames']) settings[k] = p[k] === true;
    if (Array.isArray(p.ocrLangs)) settings.ocrLangs = p.ocrLangs.filter(l => OCR_LANGS.includes(l));
    if (!settings.ocrLangs?.length) settings.ocrLangs = null;
  } catch { /* preferencias ilegibles: se usan las de serie */ }
}

export function setSettings(patch) {
  if ('scope' in patch) ownScope = null;
  Object.assign(settings, patch);
  try { localStorage.setItem(KEY, JSON.stringify({ ...settings, scope: ownScope || settings.scope })); } catch { /* sin almacenamiento */ }
}

export const ocrLangs = (from = settings) => from.ocrLangs || (getLang() === 'en' ? ['eng'] : ['spa', 'cat']);
export const nameRules = () => ({ plain: settings.plainNames, max: settings.maxName });
/** Cuántos ajustes secundarios están en uso. */
export const activeExtras = () => [settings.other, settings.maxFiles, settings.zip, settings.ocr, settings.pdfa, settings.plainNames, settings.maxName].filter(Boolean).length;
