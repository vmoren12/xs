/* Arranque. */
import { initLang } from './i18n.js';
import { applySettings, loadSettings } from './settings.js';
import { session } from './session.js';
import { initLimits } from './ui/limits.js';
import { initAbout } from './ui/about.js';
import { initBusy } from './ui/busy.js';
import { initClear } from './ui/clear.js';
import { initDock } from './ui/dock.js';
import { initDrop } from './ui/drop.js';
import { initInstall } from './ui/install.js';
import { initLangMenu } from './ui/lang.js';
import { initReadout } from './ui/readout.js';
import { initTheme } from './ui/theme.js';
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
initLangMenu();
initAbout();
initInstall();

addEventListener('beforeunload', e => { if (session.items.length && !session.saved) e.preventDefault(); });

/* Funciona sin conexión después de la primera visita. */
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
