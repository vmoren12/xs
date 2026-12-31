/* Traducción. Los mensajes viajan como { k, p } y se traducen al pintarlos, para poder cambiar de idioma en caliente. */
import es from './locales/es.js';
import en from './locales/en.js';
import { setLocale } from './lib/format.js';

const DICTS = { es, en };
const KEY = 'prensit:lang';
let lang = 'es';

export const getLang = () => lang;

/** Traduce una clave. Las entradas pueden ser texto o una función de sus parámetros. */
export function t(key, params = {}) {
  const v = DICTS[lang][key] ?? DICTS.es[key];
  if (v === undefined) { console.warn('Falta la traducción:', key); return key; }
  return typeof v === 'function' ? v(resolve(params)) : v;
}

/** Los parámetros también pueden ser mensajes, o listas de mensajes. */
const isMsg = v => !!v && typeof v === 'object' && 'k' in v;
const resolve = params => Object.fromEntries(Object.entries(params).map(([k, v]) => [k, isMsg(v) ? tr(v) : Array.isArray(v) && v.some(isMsg) ? v.map(tr) : v]));

export const msg = (k, p) => ({ k, p });

/** Traduce un mensaje, una lista de mensajes o nada. */
export const tr = m => m == null || m === false ? '' : typeof m === 'string' ? m : Array.isArray(m) ? m.map(tr).filter(Boolean).join(' ') : t(m.k, m.p);

/** Error con un mensaje que la persona puede entender. */
export class AppError extends Error {
  constructor(key, params) { super(key); this.msg = msg(key, params); }
}
export const errorMsg = (e, fallback = 'err.generic') => e instanceof AppError ? e.msg : msg(fallback);

export function setLang(next, { save = true } = {}) {
  lang = DICTS[next] ? next : 'es';
  setLocale(lang === 'es' ? 'es-ES' : 'en-GB');
  document.documentElement.lang = lang;
  if (save) try { localStorage.setItem(KEY, lang); } catch { /* sin almacenamiento */ }
  translatePage();
}

/** Textos fijos del HTML: data-t para el contenido y data-t-<atributo> para los atributos. */
function translatePage(root = document) {
  root.querySelectorAll('[data-t]').forEach(n => { n.textContent = t(n.dataset.t); });
  root.querySelectorAll('[data-t-label]').forEach(n => n.setAttribute('aria-label', t(n.dataset.tLabel)));
  document.title = t('page.title');
  document.querySelector('meta[name="description"]').content = t('page.description');
}

/** ?lang=en, lo último elegido o el idioma del navegador. */
export function initLang() {
  let saved = null;
  try { saved = localStorage.getItem(KEY); } catch { /* sin almacenamiento */ }
  const asked = new URLSearchParams(location.search).get('lang');
  const browser = /^(es|ca|gl|eu|ast|an)\b/i.test(navigator.language || 'es') ? 'es' : 'en';
  setLang(DICTS[asked] ? asked : DICTS[saved] ? saved : browser, { save: false });
}
