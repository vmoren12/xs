/* Ventanas informativas: la presentación, que se abre sola en la primera visita, y las del pie. */
import { t } from '../i18n.js';
import { $, $$, setText } from '../lib/dom.js';
import { onChange, session } from '../session.js';

const KEY = 'prensit:about';
const seen = () => { try { return !!localStorage.getItem(KEY); } catch { return false; } };
const show = box => { box.showModal(); $('.plate-body', box).scrollTop = 0; };

export function initAbout() {
  const about = $('#about'), all = $$('dialog.about');
  const open = label => { setText($('#aboutClose'), t(label)); show(about); };
  $('#aboutOpen').addEventListener('click', () => open('about.close'));
  /* Son enlaces al texto original: se pueden abrir aparte con Ctrl o el botón central. */
  $$('[data-window]').forEach(a => a.addEventListener('click', e => {
    if (e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault(); show(document.getElementById(a.dataset.window));
  }));
  for (const box of all) {
    $('[data-close]', box).addEventListener('click', () => box.close());
    /* Un clic fuera de la placa también la cierra. */
    box.addEventListener('click', e => { if (e.target === box) box.close(); });
  }
  about.addEventListener('close', () => { try { localStorage.setItem(KEY, '1'); } catch { /* sin almacenamiento */ } });
  onChange(() => { if (session.items.length) all.forEach(box => { if (box.open) box.close(); }); }); // han soltado archivos encima
  if (!seen()) open('about.start');
}
