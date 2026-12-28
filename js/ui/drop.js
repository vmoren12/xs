/* Zona de carga: elegir, soltar, pegar y probar con ejemplos. */
import { errorMsg, msg } from '../i18n.js';
import { $, $$ } from '../lib/dom.js';
import { accept } from '../core/filetypes.js';
import { addFiles, isBusy, refresh, session } from '../session.js';

export function initDrop() {
  const input = $('#fileInput');
  input.accept = accept();
  $('#pick').addEventListener('click', () => input.click());
  input.addEventListener('change', () => { const L = [...input.files]; input.value = ''; addFiles(L); });

  let depth = 0;
  const drag = on => document.body.classList.toggle('dragging', on);
  const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
  addEventListener('dragenter', e => { if (hasFiles(e) && !isBusy()) { depth++; drag(true); } });
  addEventListener('dragleave', e => { if (hasFiles(e)) { depth = Math.max(0, depth - 1); if (!depth) drag(false); } });
  /* Con la prensa en marcha no se admiten, pero hay que decirlo: si no, el navegador abriría el archivo. */
  addEventListener('dragover', e => { if (!hasFiles(e)) return; e.preventDefault(); if (isBusy()) e.dataTransfer.dropEffect = 'none'; });
  addEventListener('drop', e => { if (!hasFiles(e)) return; e.preventDefault(); depth = 0; drag(false); if (!isBusy()) addFiles(e.dataTransfer.files); });
  addEventListener('paste', e => { if (e.clipboardData?.files.length && !isBusy()) addFiles(e.clipboardData.files); });

  $$('[data-example]').forEach(b => b.addEventListener('click', async () => {
    session.note = msg('busy.example'); session.opening = true; refresh();
    try {
      const { examplePdf, examplePhoto } = await import('../examples.js');
      const f = await (b.dataset.example === 'pdf' ? examplePdf() : examplePhoto());
      session.note = null; session.opening = false; addFiles([f]);
    } catch (e) { console.error(e); session.note = errorMsg(e, 'err.example'); session.opening = false; refresh(); }
  }));
}
