/* Presentación: se abre sola en la primera visita y después desde el pie. */
import { t } from '../i18n.js';
import { $, setText } from '../lib/dom.js';
import { onChange, session } from '../session.js';

const KEY = 'plaf:about';
const seen = () => { try { return !!localStorage.getItem(KEY); } catch { return false; } };

export function initAbout() {
  const box = $('#about');
  const open = label => { setText($('#aboutClose'), t(label)); box.showModal(); $('.plate-body', box).scrollTop = 0; };
  $('#aboutOpen').addEventListener('click', () => open('about.close'));
  $('#aboutClose').addEventListener('click', () => box.close());
  /* Un clic fuera de la placa también la cierra. */
  box.addEventListener('click', e => { if (e.target === box) box.close(); });
  box.addEventListener('close', () => { try { localStorage.setItem(KEY, '1'); } catch { /* sin almacenamiento */ } });
  onChange(() => { if (box.open && session.items.length) box.close(); }); // han soltado archivos encima
  if (!seen()) open('about.start');
}
