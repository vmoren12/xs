/* Va en <head>, antes de los estilos: aplica el tema elegido o, si no hay ninguno, el del sistema. */
{
  let saved = null;
  try { saved = localStorage.getItem('plaf:theme'); } catch { /* sin almacenamiento */ }
  document.documentElement.dataset.theme = /^(light|dark)$/.test(saved) ? saved : matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}
