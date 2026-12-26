/**
 * Keeps the next-project card's logo + title on one line at any width: when the line would be
 * wider than its column, the font size shrinks to fit (never grows past the CSS size).
 *
 * And keeps a project's big title and its tags together: on desktop and tablet the title shrinks
 * so the tags fit beside it; on phones the tags go under it, scaled to always take a single row.
 * Re-fits whenever the column resizes (views opening, rotation, fonts arriving).
 */
const SEL = '.pp-next__id';
const HERO = '.pp-hero__shade';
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

function fitHero(box: HTMLElement) {
  const title = box.querySelector<HTMLElement>('.pp-title'), tags = box.querySelector<HTMLElement>('.pp-tags');
  if (!title) return;
  const win = box.ownerDocument.defaultView!;
  const clear = () => { title.style.removeProperty('--title-fs'); title.classList.remove('is-line'); box.classList.remove('is-stacked'); tags?.style.removeProperty('--tags-w'); tags?.style.removeProperty('--tag-k'); };
  clear();
  const cs = win.getComputedStyle(box), W = box.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  if (!tags || W <= 0) return; // hidden view: fitted when it gets a size
  const stack = () => {
    clear();
    box.classList.add('is-stacked');
    const need = () => { const ps = [...tags.children] as HTMLElement[], last = ps[ps.length - 1]; return last ? last.offsetLeft + last.offsetWidth - ps[0].offsetLeft : 0; };
    // borders don't scale, so the first guess can be a hair short: a second pass settles it
    let k = 1;
    for (let i = 0; i < 3 && need() > W; i++) { k *= (W / need()) * 0.99; tags.style.setProperty('--tag-k', k.toFixed(3)); }
  };
  if (win.innerWidth < 640) { stack(); return; }
  // the least space between title and tags: 130px on desktop, easing to the plain gap on tablets
  const plain = parseFloat(cs.columnGap) || 0;
  const gap = plain + (130 - plain) * Math.max(0, Math.min(1, (win.innerWidth - 834) / (1100 - 834)));
  const max = parseFloat(win.getComputedStyle(title).fontSize);
  // widths at the full size: the title on one line, and its longest word
  const measure = (w: string) => { title.style.width = w; const v = title.getBoundingClientRect().width / scale; title.style.width = ''; return v; };
  const scale = box.getBoundingClientRect().width / box.offsetWidth || 1;
  title.classList.add('is-line');
  const line = measure('max-content');
  title.classList.remove('is-line');
  const pills = [...tags.children] as HTMLElement[];
  const row = tags.offsetWidth, widest = Math.max(0, ...pills.map((p) => p.offsetWidth));
  const size = (text: number, room: number) => Math.min(max, (max * room * 0.985) / text);
  let fs = size(line, W - gap - row), tagsW = 0;
  const good = max * 0.66;
  if (fs < good) {
    if (win.innerWidth < 900) { stack(); return; } // small tablets: like phones, rather than a tiny title
    // a very long name: the tags take rows, still beside it
    fs = Math.min(good, size(line, W - gap - widest - 1));
    tagsW = W - gap - (line * fs) / max / 0.985;
  }
  let one = true;
  if (fs < 24) {
    // a long name on a small screen: it may take more lines, as long as its longest word fits
    title.style.overflowWrap = 'normal';
    const word = measure('min-content');
    title.style.overflowWrap = '';
    one = false;
    fs = Math.min(good, Math.max(18, size(word, W - gap - widest - 1)));
    tagsW = Math.max(widest + 1, Math.min(W * 0.4, W - gap - (word * fs) / max / 0.985));
  }
  title.classList.toggle('is-line', one);
  title.style.setProperty('--title-fs', `${Math.floor(fs * 100) / 100}px`);
  if (tagsW) tags.style.setProperty('--tags-w', `${Math.floor(tagsW)}px`);
}

export function fitLines(root: ParentNode = document) {
  const ids = root.querySelectorAll<HTMLElement>(SEL), heroes = root.querySelectorAll<HTMLElement>(HERO);
  const any = ids[0] ?? heroes[0];
  if (!any) return;
  const win = (any.ownerDocument.defaultView ?? window) as Window & typeof globalThis;
  // one observer per window: the CMS builder runs this inside each preview iframe
  let ro = ros.get(win);
  if (!ro) {
    ro = new win.ResizeObserver((es) => es.forEach((e) => {
      const el = e.target as HTMLElement;
      if (el.matches(HERO)) { fitHero(el); return; }
      const id = el.querySelector<HTMLElement>(SEL);
      if (id) fit(id);
    }));
    ros.set(win, ro);
  }
  const watch = (el: Element | null) => { if (el && !watched.has(el)) { watched.add(el); ro!.observe(el); } };
  ids.forEach((id) => { fit(id); watch(id.parentElement); });
  heroes.forEach((h) => { fitHero(h); watch(h); });
  any.ownerDocument.fonts?.ready.then(() => { ids.forEach(fit); heroes.forEach(fitHero); });
}
