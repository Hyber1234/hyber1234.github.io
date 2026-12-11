/**
 * 12×12 pixel icons for the level-up cards and the owned-upgrades strip. Each icon is a grid
 * of palette letters ('.' = empty), drawn as crisp SVG rectangles (horizontal runs merged).
 */
const PAL: Record<string, string> = {
  w: '#ffffff', g: '#b8c2cc', d: '#5a6470', k: '#2a3038', y: '#ffd84a', o: '#ff8a2a', r: '#ff4048',
  c: '#50ecff', b: '#3a7bff', p: '#b066ff', G: '#46f08c', m: '#ff5fd2', i: '#a6e8ff',
};

const I: Record<string, string[]> = {
  dmg: [
    '..........ww', '.........wgw', '........wgw.', '.......wgw..', '......wgw...', '.....wgw....',
    '..o.wgw.....', '...owgw.....', '....oo......', '...o.oo.....', '..y...o.....', '.yy.........',
  ],
  rapid: [
    '......yyyy..', '.....yyyy...', '....yyyy....', '...yyyy.....', '..yyyyyyyy..', '......yyy...',
    '.....yyy....', '....yyy.....', '...yy.......', '..yy........', '.y..........', '............',
  ],
  multi: [
    '..........w.', '........ww..', '.......w....', '.cc..www....', '.cccww......', '.cccwwwwwww.',
    '.cccww......', '.cc..www....', '.......w....', '........ww..', '..........w.', '............',
  ],
  pierce: [
    '............', '......dd....', '......dd....', '.w....dd..w.', '.ww...dd..ww', 'wwwwwwwwwwww',
    'wwwwwwwwwwww', '.ww...dd..ww', '.w....dd..w.', '......dd....', '......dd....', '............',
  ],
  bounce: [
    '............', 'cc..........', '.cc.......w.', '..cc.....ww.', '...cc...ww..', '....cc.ww...',
    '.....cww....', '......c.....', '............', 'dddddddddddd', 'dddddddddddd', '............',
  ],
  crit: [
    '.....rr.....', '...rrrrrr...', '..r..rr..r..', '.r...rr...r.', '.r........r.', 'rrrr.ww.rrrr',
    'rrrr.ww.rrrr', '.r........r.', '.r...rr...r.', '..r..rr..r..', '...rrrrrr...', '.....rr.....',
  ],
  magnet: [
    '............', '..rrrrrrrr..', '.rrrrrrrrrr.', '.rrr....rrr.', '.rrr....rrr.', '.rrr....rrr.',
    '.rrr....rrr.', '.www....www.', '.www....www.', '............', '..c......c..', '.c........c.',
  ],
  orbit: [
    '.....cc.....', '............', '..c......c..', '............', '.....ww.....', 'cc..wwww..cc',
    'cc..wwww..cc', '.....ww.....', '............', '..c......c..', '............', '.....cc.....',
  ],
  homing: [
    '..........ww', '........wwww', '.......wwwrw', '......wwwrrw', '.....wwwwww.', '..o.wwwwww..',
    '..oowwwwww..', '...owwwwo...', '..oo.ww.o...', '.oy...o.....', 'oy..........', 'y...........',
  ],
  chain: [
    '.......cc...', '......cc....', '.....cc.....', '....cc......', '...ccccccc..', '.......cc...',
    '......cc....', '.....cc..c..', '....cc....c.', '...c.......c', '..c.........', '.c..........',
  ],
  explosive: [
    '.........yo.', '........o...', '.......d....', '....dddd....', '...dddddd...', '..dddddddd..',
    '..ddwddddd..', '..dwwddddd..', '..dddddddd..', '...dddddd...', '....dddd....', '............',
  ],
  drone: [
    '............', '.gggg..gggg.', '....d..d....', '....dddd....', '..dddddddd..', '.ddcccccccd.',
    '..dddddddd..', '....d..d....', '...o....o...', '...o....o...', '............', '............',
  ],
  bang: [
    'o....o....o.', '.o...o...o..', '..o..o..o...', '...yyyyy....', 'oooyywyyooo.', '...yyyyy....',
    '..o..o..o...', '.o...o...o..', 'o....o....o.', '............', '............', '............',
  ],
  velocity: [
    '............', '............', '.w...w......', '..w...w.....', '...w...wyy..', '....w...wyyy',
    '...w...wyy..', '..w...w.....', '.w...w......', '............', '............', '............',
  ],
  heavy: [
    '............', '....gggg....', '...gwwwgg...', '..gwwgggdd..', '..gwggggdd..', '..ggggggdd..',
    '..ggggggdd..', '..gggggddd..', '...gdddd....', '...dddddd...', '..dddddddd..', '............',
  ],
  back: [
    '............', '..w.........', '.ww.........', 'wwwwwww.....', '.ww.........', '..w.........',
    '.........w..', '.........ww.', '.....wwwwwww', '.........ww.', '.........w..', '............',
  ],
  spiral: [
    '....cccc....', '..cc....c...', '.c..ww...c..', '.c.w..w..c..', 'c..w.w...c..', 'c..w....c...',
    'c...wwww....', '.c..........', '.c.......c..', '..cc....cc..', '....cccc....', '............',
  ],
  split: [
    '............', '.........ww.', '........ww..', '.......w....', '.ww..ww.....', 'wwwwww......',
    '.ww..ww.....', '.......w....', '........ww..', '.........ww.', '............', '............',
  ],
  laser: [
    '............', '............', 'dd..........', 'ddd.........', 'dddmmmmmmmmm', 'dddwwwwwwwww',
    'dddmmmmmmmmm', 'ddd.........', 'dd..........', '............', '............', '............',
  ],
  mines: [
    '.....r......', '.....r......', '..d.ddd.d...', '...ddddd....', '..ddrdrdd...', 'rddddddddr..',
    '..ddrdrdd...', '...ddddd....', '..d.ddd.d...', '.....r......', '.....r......', '............',
  ],
  saw: [
    '.....gg.....', '..g.gggg.g..', '...gggggg...', '.gggg..gggg.', 'gggg....gggg', '.ggg.dd.ggg.',
    '.ggg.dd.ggg.', 'gggg....gggg', '.gggg..gggg.', '...gggggg...', '..g.gggg.g..', '.....gg.....',
  ],
  frost: [
    '.....i......', '...i.i.i....', '....iii.....', '.i...i...i..', '..i..i..i...', 'iiiiiwiiiii.',
    '..i..i..i...', '.i...i...i..', '....iii.....', '...i.i.i....', '.....i......', '............',
  ],
  shield: [
    '............', '..bbbbbbbb..', '.bccccccccb.', '.bcwwcccccb.', '.bcwccccccb.', '.bccccccccb.',
    '.bccccccccb.', '..bccccccb..', '..bccccccb..', '...bccccb...', '....bccb....', '.....bb.....',
  ],
  buffer: [
    'gggggggggggg', 'g..........g', 'g.GG.GG.GG.g', 'g.GG.GG.GG.g', 'g..........g', 'g.GG.GG....g',
    'g.GG.GG....g', 'g..........g', 'gggggggggggg', '.....yy.....', '....yyyy....', '.....yy.....',
  ],
  secondwind: [
    '..rr...rr...', '.rrrr.rrrr..', 'rrwrrrrrrrr.', 'rrrrrrrrrrr.', 'rrrrrrrrrrr.', '.rrrrrrrrr..',
    '..rrrrrrr...', '...rrrrr..y.', '....rrr..yyy', '.....r....y.', '............', '............',
  ],
  scholar: [
    '............', '.gggggggggg.', '.gwwwwgwwwg.', '.gwddwgwddg.', '.gwwwwgwwwg.', '.gwddwgwddg.',
    '.gwwwwgwwwg.', '.gggggggggg.', '....GG......', '...GGGG.....', '....GG......', '............',
  ],
  fortune: [
    '............', '....yyyy....', '..yyyyyyyy..', '.yyyowwoyyy.', '.yyyowoyyyy.', '.yyyoyyyyyy.',
    '.yyyowoyyyy.', '.yyyowwoyyy.', '..yyyyyyyy..', '....yyyy....', '............', '............',
  ],
  bounty: [
    '.....yy.....', '...yyyyyy...', '..yy.yy..y..', '..yy.yy.....', '...yyyyy....', '.....yyyy...',
    '.....yy.yy..', '..y..yy.yy..', '...yyyyyy...', '.....yy.....', '............', '............',
  ],
  bosshunter: [
    '..wwwwwwww..', '.wwwwwwwwww.', 'wwwwwwwwwwww', 'ww..wwww..ww', 'ww..wwww..ww', 'wwwwwwwwwwww',
    '.wwww..wwww.', '..wwwwwwww..', '..w.w..w.w..', '............', 'rrrrrrrrrrrr', '............',
  ],
  overcharge: [
    '....yyyy....', '...yooooy...', '..yoowwooy..', '.yoowwwwooy.', '.yowwwwwwoy.', 'yowwwwwwwwoy',
    'yowwwwwwwwoy', '.yowwwwwwoy.', '.yoowwwwooy.', '..yoowwooy..', '...yooooy...', '....yyyy....',
  ],
  glass: [
    '.....ii.....', '....iwii....', '...iwiiii...', '...iwiiii...', '...iiiiii...', '....iiii....',
    '.....ii.....', '.....ii.....', '.....ii.....', '....iiii....', '...rrrrrr...', '............',
  ],
  fortress: [
    'g.g.g..g.g.g', 'gggggggggggg', 'gggggggggggg', '.gggggggggg.', '.gg.gggg.gg.', '.gg.gggg.gg.',
    '.gggggggggg.', '.gggg..gggg.', '.ggg....ggg.', '.ggg....ggg.', 'dddddddddddd', '............',
  ],
  thunder: [
    '.r....yy....', 'rrr..yy.....', '.r..yy......', '...yyyyyy...', '......yy....', '.....yy..c..',
    '....yy..ccc.', '...yy....c..', '..yy..c.....', '.y...ccc....', '......c.....', '............',
  ],
  cluster: [
    '.o........o.', 'oyo..dd..oyo', '.o..dddd..o.', '...dddddd...', '...ddwdddd..', '...dddddd...',
    '.o..dddd..o.', 'oyo..dd..oyo', '.o........o.', '............', '............', '............',
  ],
  halo: [
    '...cwcwcw...', '..w......c..', '.c........w.', 'w..........c', 'c....yy....w', 'w...yyyy...c',
    'c...yyyy...w', 'w....yy....c', 'c..........w', '.w........c.', '..c......w..', '...wcwcwc...',
  ],
  gunship: [
    '.gggg..gggg.', '....d..d....', '..dddddddd..', '.ddcccccccd.', '..dddddddd..', '...d....d...',
    '...ww...ww..', '..wrw..wrw..', '...ww...ww..', '...o.....o..', '..oy....oy..', '............',
  ],
  gravity: [
    '.p........p.', '..p..pp..p..', '...pppppp...', '..pp.GG.pp..', '.pp.GGGG.pp.', 'pp.GGwwGG.pp',
    'pp.GGwwGG.pp', '.pp.GGGG.pp.', '..pp.GG.pp..', '...pppppp...', '..p..pp..p..', '.p........p.',
  ],
  score: [
    '....yyyy....', '..yyyyyyyy..', '.yyoyyyyoyy.', '.yyoooooyy..', '.yyyyoyyyyy.', '.yyyyoyyyyy.',
    '.yyyyoyyyyy.', '.yyyyoyyyyy.', '..yyyyyyyy..', '....yyyy....', '............', '............',
  ],
  heal: [
    '............', '..rr...rr...', '.rrrr.rrrr..', 'rrwrrrrrrrr.', 'rrrrrrrrrrr.', 'rrrrrwrrrrr.',
    '.rrrwwwrrr..', '..rrrwrrr...', '...rrrrr....', '....rrr.....', '.....r......', '............',
  ],
};

const cache = new Map<string, string>();
export function iconSvg(id: string, size = 48): string {
  const key = `${id}|${size}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const rows = I[id] ?? I.score;
  let rects = '';
  rows.slice(0, 12).forEach((row, y) => {
    const r = row.padEnd(12, '.').slice(0, 12);
    for (let x = 0; x < 12;) {
      const ch = r[x];
      if (ch === '.' || !PAL[ch]) { x++; continue; }
      let e = x + 1;
      while (e < 12 && r[e] === ch) e++;
      rects += `<rect x="${x}" y="${y}" width="${e - x}" height="1" fill="${PAL[ch]}"/>`;
      x = e;
    }
  });
  const svg = `<svg class="px-icon" viewBox="0 0 12 12" width="${size}" height="${size}" shape-rendering="crispEdges" aria-hidden="true">${rects}</svg>`;
  cache.set(key, svg);
  return svg;
}
