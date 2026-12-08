/**
 * Header heart: click to set it on fire (cyan flames + spark burst + ring), click again
 * to put it out (smoke puff). The state is remembered between visits.
 */
const KEY = 'heart-lit';
const SPARKS = 12;

export function initHeart(btn: HTMLButtonElement) {
  const fx = btn.querySelector<HTMLElement>('.heart__fx');
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const set = (lit: boolean) => {
    btn.classList.toggle('is-lit', lit);
    btn.setAttribute('aria-pressed', String(lit));
    btn.setAttribute('aria-label', lit ? 'Put the fire out' : 'Set the heart on fire');
  };
  let lit = false;
  try { lit = localStorage.getItem(KEY) === '1'; } catch { /* private mode */ }
  set(lit);

  const spawn = (cls: string, style: Record<string, string>, life: number) => {
    if (!fx) return;
    const el = document.createElement('span');
    el.className = cls;
    for (const [k, v] of Object.entries(style)) el.style.setProperty(k, v);
    fx.append(el);
    setTimeout(() => el.remove(), life);
  };

  const ignite = () => {
    spawn('heart__ring', {}, 600);
    for (let i = 0; i < SPARKS; i++) {
      // sparks fly out all round, but mostly upwards like embers
      const a = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.6;
      const d = 16 + Math.random() * 18;
      const dur = 0.45 + Math.random() * 0.35;
      spawn('heart__spark', {
        '--dx': `${(Math.cos(a) * d).toFixed(1)}px`,
        '--dy': `${(Math.sin(a) * d - 6).toFixed(1)}px`,
        '--dur': `${dur.toFixed(2)}s`,
      }, dur * 1000 + 50);
    }
  };
  const extinguish = () => {
    for (let i = 0; i < 4; i++) {
      setTimeout(() => spawn('heart__smoke', { '--dx': `${((Math.random() - 0.5) * 16).toFixed(1)}px` }, 950), i * 90);
    }
  };

  btn.addEventListener('click', () => {
    lit = !lit;
    set(lit);
    try { localStorage.setItem(KEY, lit ? '1' : '0'); } catch { /* private mode */ }
    if (reduce) return;
    btn.classList.remove('is-pop');
    void btn.offsetWidth; // restart the pop
    btn.classList.add('is-pop');
    if (lit) ignite(); else extinguish();
  });
  btn.addEventListener('animationend', (e) => {
    if (e.animationName === 'heart-pop') btn.classList.remove('is-pop');
  });
}
