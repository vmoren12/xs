/* Vaciar la prensa: pregunta antes. Después, el aviso sigue ofreciendo «Deshacer». */
import { t } from '../i18n.js';
import { $, setText } from '../lib/dom.js';
import { clearAll, onChange, result, session } from '../session.js';

export function initClear() {
  const box = $('#ask');
  let asked = 0;
  $('#clear').addEventListener('click', () => {
    asked = session.items.length;
    const unsaved = session.items.some(i => result(i) && i.got !== i.res);
    setText($('#askText'), [t('clear.text', { n: asked }), unsaved && t('clear.unsaved', { n: asked })].filter(Boolean).join(' '));
    box.showModal();
  });
  $('#askNo').addEventListener('click', () => box.close());
  $('#askYes').addEventListener('click', () => { box.close(); clearAll(); $('#pick').focus({ preventScroll: true }); });
  box.addEventListener('click', e => { if (e.target === box) box.close(); }); // clic fuera de la placa
  onChange(() => { if (box.open && session.items.length !== asked) box.close(); }); // han soltado más archivos encima
}
