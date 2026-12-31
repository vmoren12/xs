/* Instalar la página como app. El enlace solo aparece donde se puede; una vez instalada, se guardan todos los componentes. */
import { msg } from '../i18n.js';
import { $ } from '../lib/dom.js';
import { isBusy, refresh, session } from '../session.js';

const asApp = matchMedia('(display-mode: standalone)');
const installed = () => asApp.matches || navigator.standalone === true;
/* Un iPad se presenta como un Mac, pero con pantalla táctil. */
const isApple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
let offer = null;

/** Un aviso breve, si no tapa otro ni hay una compresión en marcha. */
function say(key) {
  if (isBusy() || (session.note && !session.note.k.startsWith('install.'))) return;
  session.note = msg(key); refresh();
}

/** Pide al service worker lo que falte. Responde cuántos archivos ha guardado, o null si no ha podido con todos. */
async function saveAll() {
  const { active } = await navigator.serviceWorker.ready, { port1, port2 } = new MessageChannel();
  return new Promise(done => { port1.onmessage = e => done(e.data); active.postMessage('save-all', [port2]); });
}
async function prepare(justInstalled = false) {
  if (!('serviceWorker' in navigator)) return;
  navigator.storage?.persist?.().catch(() => {}); // que el navegador no lo borre para hacer sitio
  if (justInstalled) say('install.loading');
  const n = await saveAll();
  if (n === null) { if (justInstalled) say('install.partial'); } else if (n || justInstalled) say('install.ready');
}

export function initInstall() {
  const link = $('#install'), show = () => { link.hidden = installed() || !(offer || isApple); };
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); offer = e; show(); });
  addEventListener('appinstalled', () => { offer = null; link.hidden = true; prepare(true); });
  asApp.addEventListener('change', show);
  link.addEventListener('click', async () => {
    if (!offer) { $('#installHelp').showModal(); return; }
    const asked = offer; offer = null; // cada oferta del navegador sirve una sola vez
    await asked.prompt(); await asked.userChoice;
    show();
  });
  show();
  if (!installed()) return;
  prepare();
  /* Una versión nueva empieza con la copia vacía. */
  navigator.serviceWorker?.addEventListener('controllerchange', () => prepare());
}
