/* Ayudas mínimas para el DOM. Todo el texto entra como nodo de texto: nunca como HTML. */

export const $ = (s, root = document) => root.querySelector(s);
export const $$ = (s, root = document) => [...root.querySelectorAll(s)];

const SVG = 'http://www.w3.org/2000/svg';

function fill(node, props, children) {
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (k === 'class') node.setAttribute('class', v);
    else if (k === 'style') for (const [p, x] of Object.entries(v)) node.style.setProperty(p, x);
    else if (k in node && typeof v !== 'string' && !(node instanceof SVGElement)) node[k] = v;
    else node.setAttribute(k, v === true ? '' : v);
  }
  node.append(...children.flat(Infinity).filter(c => c != null && c !== false && c !== ''));
  return node;
}

/** h('button', { class: 'btn', onclick: fn }, 'Texto') */
export const h = (tag, props, ...children) => fill(document.createElement(tag), props, children);
export const s = (tag, props, ...children) => fill(document.createElementNS(SVG, tag), props, children);

export const setText = (node, text) => { if (node.textContent !== text) node.textContent = text; };
export const sleep = ms => new Promise(r => setTimeout(r, ms));

/** Sustituye los hijos sin perder el foco de los botones con data-k. */
export function replaceKeepingFocus(node, ...children) {
  const key = node.contains(document.activeElement) ? document.activeElement.dataset.k : null;
  node.replaceChildren(...children.flat(Infinity).filter(Boolean));
  if (key) node.querySelector(`[data-k="${key}"]`)?.focus({ preventScroll: true });
}

