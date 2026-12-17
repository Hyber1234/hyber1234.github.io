/** Shared by the home card game and survival mode: every logo drawn as crisp pixels. */
let cache: Promise<string | null> | null = null, cacheKey = '';
/** the logo re-drawn as a pixel grid (one SVG of crisp squares, still coloured by `currentColor`) */
const PIXEL_LOGO_N = 26;
export function pixelateLogo(svgMarkup: string): Promise<string | null> {
  if (cache && cacheKey === svgMarkup) return cache;
  cacheKey = svgMarkup;
  return (cache = new Promise((resolve) => {
    try {
      const N = PIXEL_LOGO_N, S = 8; // rasterise big, then sample each cell's coverage
      let svg = svgMarkup.replace(/currentColor/g, '#000');
      if (!/xmlns=/.test(svg)) svg = svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
      svg = svg.replace(/<svg([^>]*)>/, (m, a) => `<svg${a.replace(/\s(width|height)="[^"]*"/g, '')} width="${N * S}" height="${N * S}">`);
      const img = new Image();
      img.onload = () => {
        const c = document.createElement('canvas');
        c.width = c.height = N * S;
        const g = c.getContext('2d', { willReadFrequently: true })!;
        g.drawImage(img, 0, 0, N * S, N * S);
        const d = g.getImageData(0, 0, N * S, N * S).data;
        // the logo's eye = the holes in its crossbar (background not connected to the outside);
        // they're tiny at this grid, so any cell they touch stays open and the eye always reads
        const M = N * S, outside = new Uint8Array(M * M), stack: number[] = [];
        const empty = (i: number) => d[i * 4 + 3] < 128;
        for (let k = 0; k < M; k++) for (const i of [k, (M - 1) * M + k, k * M, k * M + M - 1]) if (empty(i) && !outside[i]) { outside[i] = 1; stack.push(i); }
        while (stack.length) {
          const i = stack.pop()!, x = i % M, y = (i / M) | 0;
          for (const j of [x > 0 ? i - 1 : -1, x < M - 1 ? i + 1 : -1, y > 0 ? i - M : -1, y < M - 1 ? i + M : -1]) if (j >= 0 && !outside[j] && empty(j)) { outside[j] = 1; stack.push(j); }
        }
        const hole = (x: number, y: number) => {
          let n = 0;
          for (let yy = 0; yy < S; yy++) for (let xx = 0; xx < S; xx++) { const i = (y * S + yy) * M + x * S + xx; if (empty(i) && !outside[i]) n++; }
          return n / (S * S) > 0.1;
        };
        let path = '';
        for (let y = 0; y < N; y++) {
          let run = -1;
          for (let x = 0; x <= N; x++) {
            let on = false;
            if (x < N) {
              let cov = 0;
              for (let yy = 0; yy < S; yy += 2) for (let xx = 0; xx < S; xx += 2) cov += d[((y * S + yy) * N * S + x * S + xx) * 4 + 3];
              on = cov / ((S / 2) * (S / 2)) > 50 && !hole(x, y);
            }
            if (on && run < 0) run = x;
            if (!on && run >= 0) { path += `M${run} ${y}h${x - run}v1h${run - x}z`; run = -1; }
          }
        }
        resolve(path ? `<svg viewBox="0 0 ${N} ${N}" preserveAspectRatio="none" shape-rendering="crispEdges" aria-hidden="true"><path fill="currentColor" d="${path}"/></svg>` : null);
      };
      img.onerror = () => resolve(null);
      img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    } catch { resolve(null); }
  }));
}

