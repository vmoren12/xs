/* Mientras la prensa trabaja, la página queda bloqueada: solo responden el avance y «Parar».
   Al terminar, el foco vuelve a donde estaba. */
import { $, $$ } from '../lib/dom.js';
import { isBusy, onChange } from '../session.js';
import { nudge } from './dock.js';

let held = null;

function lock(on) {
  const { body } = document;
  if (on === body.classList.contains('busy')) return;
  if (on) {
    const node = document.activeElement;
    held = node && node !== body ? { node, k: node.dataset.k, dock: $('#dock').contains(node) } : null;
  }
  body.classList.toggle('busy', on);
  $$('.head, main, .foot').forEach(n => { n.inert = on; });
  if (!on && held) requestAnimationFrame(giveBack); // después de que se haya repintado todo
}
function giveBack() {
  if (isBusy() || !held) return;
  const { node, k, dock } = held; held = null;
  if (document.activeElement !== document.body) return;
  const target = node.isConnected ? node : k && $(`[data-k="${k}"]`) || dock && $('#dock .btn');
  if (target) target.focus({ preventScroll: true });
}

/** Va antes que el resto de la interfaz, para anotar el foco antes de que se repinte. */
export function initBusy() {
  onChange(what => { if (what !== 'busy') lock(isBusy()); });
  addEventListener('pointerdown', e => { if (isBusy() && !e.target.closest?.('.dock, .toast, dialog')) nudge(); });
}
