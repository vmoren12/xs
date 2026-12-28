/* Guardar archivos en el dispositivo. */
import { msg } from '../i18n.js';
import { settings } from '../settings.js';
import { packageFor, refresh, session } from '../session.js';

export function saveBlob(name, blob) {
  const u = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = u; a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 30000);
  session.note = msg('dock.downloaded', { name }); refresh();
}

/** Descarga un archivo de la lista o, sin argumento, todos. */
export async function download(it = null) {
  try {
    if (!it && session.items.length > 1) { session.note = msg('dock.zipping'); refresh(); }
    const f = await packageFor(it);
    saveBlob(f.name, f.blob);
    (it ? [it] : session.items).forEach(i => { i.got = i.res; });
    if (session.items.every(i => i.got === i.res)) session.saved = true;
    if (f.zip && f.blob.size > settings.limit) { session.note = msg('dock.zipOver', { s: f.blob.size, b: settings.limit }); refresh(); }
  } catch (e) { console.error(e); session.note = msg('dock.downloadFail'); refresh(); }
}
