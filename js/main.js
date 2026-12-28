/* Arranque. */
import { getLang, initLang, setLang } from './i18n.js';
import { applySettings, loadSettings } from './settings.js';
import { $$ } from './lib/dom.js';
import { refresh, session } from './session.js';
import { drawLimits, initLimits } from './ui/limits.js';
import { initAbout } from './ui/about.js';
import { initBusy } from './ui/busy.js';
import { initClear } from './ui/clear.js';
import { initDock } from './ui/dock.js';
import { initDrop } from './ui/drop.js';
import { initReadout } from './ui/readout.js';
import { initTheme, labelTheme } from './ui/theme.js';
import { initList } from './ui/list.js';
import { initViewer } from './ui/viewer.js';

loadSettings();
applySettings();
initLang();
initBusy();
initLimits();
initList();
initViewer();
initReadout();
initDock();
initDrop();
initClear();
initTheme();
initAbout();

const markLang = () => $$('[data-lang]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.lang === getLang())));
$$('[data-lang]').forEach(b => b.addEventListener('click', () => { setLang(b.dataset.lang); markLang(); labelTheme(); drawLimits(); refresh(); }));
markLang();

addEventListener('beforeunload', e => { if (session.items.length && !session.saved) e.preventDefault(); });

/* Funciona sin conexión después de la primera visita. */
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
