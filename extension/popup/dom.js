// Petits outils partagés par les vues du popup.
import { formatPrice } from '../src/util.js';

export const $ = (sel) => document.querySelector(sel);
export const send = (msg) => chrome.runtime.sendMessage(msg);

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) if (c != null && c !== false) el.append(c.nodeType ? c : String(c));
  return el;
}

/** Ouvre une page web, jamais autre chose. */
export const open = (url) => { if (/^https:\/\//.test(url || '')) chrome.tabs.create({ url }); };

/** Prix ; « ≈ » quand il est estimé à partir du dollar. */
export const money = (n, approx) => `${approx ? '≈ ' : ''}${formatPrice(n)}`;

/** Image avec solutions de repli, puis l'initiale du jeu. */
export function cover(images, title, { contain = false, tag = null } = {}) {
  const box = h('div', { class: `cover${contain ? ' contain' : ''}` });
  const urls = [...new Set([].concat(images || []).filter(Boolean))];
  const placeholder = () => box.prepend(h('div', { class: 'ph' }, (title || '?').trim()[0]));
  if (urls.length) {
    const img = h('img', { alt: '', loading: 'lazy', referrerpolicy: 'no-referrer', src: urls.shift() });
    img.addEventListener('error', () => {
      if (urls.length) img.src = urls.shift();
      else {
        img.remove();
        placeholder();
      }
    });
    box.append(img);
  } else placeholder();
  if (tag) box.append(h('span', { class: 'tag' }, tag));
  return box;
}

export const empty = (title, ...text) => h('div', { class: 'empty' }, h('strong', {}, title), ...text);
export const skeletons = (n = 3) => Array.from({ length: n }, () => h('div', { class: 'skeleton' }));

let timer = null;
export function snackbar(text, undo) {
  const bar = $('#snackbar');
  bar.replaceChildren(h('span', {}, text));
  if (undo) bar.append(h('button', { type: 'button', onclick: async () => { bar.hidden = true; await undo(); } }, 'Annuler'));
  bar.hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => { bar.hidden = true; }, 5000);
}
