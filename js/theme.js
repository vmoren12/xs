/* Va en <head>, antes de todo lo demás. Pasa al nombre nuevo lo guardado cuando la página se llamaba Plaf y aplica el tema elegido o, si no hay ninguno, el del sistema. */
{
  let saved = null;
  try {
    for (const k of ['theme', 'lang', 'prefs', 'about']) {
      const before = localStorage.getItem('plaf:' + k);
      if (before === null) continue;
      if (localStorage.getItem('prensit:' + k) === null) localStorage.setItem('prensit:' + k, before);
      localStorage.removeItem('plaf:' + k);
    }
    saved = localStorage.getItem('prensit:theme');
  } catch { /* sin almacenamiento */ }
  document.documentElement.dataset.theme = /^(light|dark)$/.test(saved) ? saved : matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}
