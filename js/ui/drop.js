/* Zona de carga: elegir, soltar, pegar y probar con ejemplos. */
import { errorMsg, msg } from '../i18n.js';
import { $, $$ } from '../lib/dom.js';
import { accept } from '../core/filetypes.js';
import { addFiles, refresh, session } from '../session.js';

export function initDrop() {
  const input = $('#fileInput');
  input.accept = accept();
  $('#pick').addEventListener('click', () => input.click());
  input.addEventListener('change', () => { const L = [...input.files]; input.value = ''; addFiles(L); });

  let depth = 0;
  const drag = on => document.body.classList.toggle('dragging', on);
  const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
  addEventListener('dragenter', e => { if (hasFiles(e)) { depth++; drag(true); } });
  addEventListener('dragleave', e => { if (hasFiles(e)) { depth = Math.max(0, depth - 1); if (!depth) drag(false); } });
  addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
  addEventListener('drop', e => { if (!hasFiles(e)) return; e.preventDefault(); depth = 0; drag(false); addFiles(e.dataTransfer.files); });
  addEventListener('paste', e => { if (e.clipboardData?.files.length) addFiles(e.clipboardData.files); });

  $$('[data-example]').forEach(b => b.addEventListener('click', async () => {
    b.disabled = true; session.note = msg('busy.example'); refresh();
    try {
      const { examplePdf, examplePhoto } = await import('../examples.js');
      const f = await (b.dataset.example === 'pdf' ? examplePdf() : examplePhoto());
      session.note = null; addFiles([f]);
    } catch (e) { console.error(e); session.note = errorMsg(e, 'err.example'); refresh(); }
    finally { b.disabled = false; }
  }));
}
