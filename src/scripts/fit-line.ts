/**
 * Keeps the next-project card's logo + title on one line at any width: when the line would be
 * wider than its column, the font size shrinks to fit (never grows past the CSS size).
 * Re-fits whenever the column resizes (views opening, rotation, fonts arriving).
 */
const SEL = '.pp-next__id';
const ros = new WeakMap<object, ResizeObserver>();
const watched = new WeakSet<Element>();

function fit(id: HTMLElement) {
  const box = id.parentElement;
  if (!box) return;
  id.style.removeProperty('--fit');
  const avail = box.clientWidth;
  if (!avail) return; // hidden view: fitted when it gets a size
  const need = id.scrollWidth;
  if (need <= avail + 0.5) return;
  const fs = parseFloat(getComputedStyle(id).fontSize) || 16;
  id.style.setProperty('--fit', `${Math.floor(fs * (avail / need) * 0.98 * 100) / 100}px`);
}

export function fitLines(root: ParentNode = document) {
  const ids = root.querySelectorAll<HTMLElement>(SEL);
  if (!ids.length) return;
  const win = (ids[0].ownerDocument.defaultView ?? window) as Window & typeof globalThis;
  // one observer per window: the CMS builder runs this inside each preview iframe
  let ro = ros.get(win);
  if (!ro) { ro = new win.ResizeObserver((es) => es.forEach((e) => { const id = (e.target as HTMLElement).querySelector<HTMLElement>(SEL); if (id) fit(id); })); ros.set(win, ro); }
  ids.forEach((id) => {
    fit(id);
    const box = id.parentElement;
    if (box && !watched.has(box)) { watched.add(box); ro!.observe(box); }
  });
  ids[0].ownerDocument.fonts?.ready.then(() => ids.forEach(fit));
}
