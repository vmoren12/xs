/* Botón de tema claro u oscuro. Mientras coincide con el del sistema no se guarda nada: así lo sigue si cambia. */
import { t } from '../i18n.js';
import { $ } from '../lib/dom.js';

const KEY = 'prensit:theme'; // también en js/theme.js, que lo aplica al cargar
const root = document.documentElement, system = matchMedia('(prefers-color-scheme: dark)');
const ofSystem = () => system.matches ? 'dark' : 'light';
const other = () => root.dataset.theme === 'dark' ? 'light' : 'dark';

export function labelTheme() {
  const text = t(`theme.${other()}`), b = $('#theme');
  b.setAttribute('aria-label', text); b.title = text;
}
function apply(theme) {
  root.dataset.theme = theme;
  $('meta[name="theme-color"]').content = getComputedStyle(root).getPropertyValue('--bg').trim();
  labelTheme();
}

export function initTheme() {
  apply(root.dataset.theme);
  $('#theme').addEventListener('click', () => {
    const next = other();
    try { if (next === ofSystem()) localStorage.removeItem(KEY); else localStorage.setItem(KEY, next); } catch { /* sin almacenamiento */ }
    apply(next);
  });
  system.addEventListener('change', () => {
    let saved = null;
    try { saved = localStorage.getItem(KEY); } catch { /* sin almacenamiento */ }
    if (!saved) apply(ofSystem());
  });
}
