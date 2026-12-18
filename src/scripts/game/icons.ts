/**
 * 12×12 pixel icons for the level-up cards and the owned-upgrades strip. Each icon is a grid
 * of palette letters ('.' = empty), drawn as crisp SVG rectangles (horizontal runs merged).
 */
const PAL: Record<string, string> = {
  w: '#ffffff', g: '#b8c2cc', d: '#5a6470', k: '#2a3038', y: '#ffd84a', o: '#ff8a2a', r: '#ff4048',
  c: '#50ecff', b: '#3a7bff', p: '#b066ff', G: '#46f08c', m: '#ff5fd2', i: '#a6e8ff', R: '#a01828', D: '#1f8a4a',
};

const I: Record<string, string[]> = {
  'shop-magnetar': ['G..rrrrrr..G', '..rrrrrrrr..', '.rrr....rrr.', '.rr.GGGG.rr.', '.rr.GwGG.rr.', '.rr.GGGG.rr.', '.www....www.', '.www....www.', 'G..........G', '...G....G...', '.....GG.....', '............'],
  'shop-thornmail': ['.r..r..r..r.', 'rgggggggggg.', '.gddddddddgr', 'rgdgggggdg..', '.gdg.r.gdgr.', 'rgdg...gdg..', '.gdgggggdgr.', 'rgddddddddg.', '.gggggggggg.', 'r..r..r..r..', '............', '............'],
  'shop-vampire': ['..rrrrrrrr..', '.rrrrrrrrrr.', 'rrkkrrrrkkrr', 'rrrkrrrrkrrr', 'rrrrrrrrrrrr', 'rrrrrrrrrrrr', 'rwwrrrrrrwwr', 'rwwrrrrrrwwr', '.rwrrrrrrwr.', '..rrrrrrrr..', '....rr......', '....r.......'],
  'shop-droneswarm': ['gg.gg.gg.gg.', '.d...d..d...', 'dbd.dbd.dbd.', 'dcd.dcd.dcd.', '.d...d..d...', '............', 'gg.gg.gg.gg.', '.d...d..d...', 'dbd.dbd.dbd.', 'dcd.dcd.dcd.', '.d...d..d...', '............'],
  'shop-xpcrown': ['............', '.G...G...G..', '.GG.GGG.GG..', '.GGGGGGGGG..', '.GGwGGGwGG..', '.GGGGGGGGG..', '.ddddddddd..', '............', '..GG..GG....', '.GGGGGGGG...', '..GG..GG....', '............'],
  'shop-timestop': ['.wwwwwwwwww.', '.w........w.', '..wiiiiiiw..', '...wiiiiw...', '....wiiw....', '.....ww.....', '....w..w....', '...w....w...', '..w..ii..w..', '.w.iiiiii.w.', '.wwwwwwwwww.', '............'],
  'shop-nova': ['p....y....p.', '.p...y...p..', '..p.yyy.p...', '...yyoyy....', '..yyowoyy...', 'yyyowwwoyyyy', '..yyowoyy...', '...yyoyy....', '..p.yyy.p...', '.p...y...p..', 'p....y....p.', '............'],
  'shop-warlord': ['.d..........', '.drrrrrrr...', '.drrrryrr...', '.drrryyyr...', '.drrrryrr...', '.drrrrrrr...', '.d..........', '.d..........', '.d..........', '.d..........', 'ddd.........', '............'],
  'shop-sawstorm': ['.g....g....g', 'ggg..ggg..gg', '.g....g....g', '............', '....gggg....', '...gddddg...', '..gd....dg..', '..gd.ww.dg..', '..gd....dg..', '...gddddg...', '....gggg....', '............'],
  'shop-hydra': ['r.....r....r', '.r...r....r.', '..o.o....o..', '...oo...o...', '...o...o....', '..ooooo.....', '.oggggo.....', 'oggggggo....', 'ogggggggo...', '.ooooooo....', '............', '............'],
  'shop-quicksilver': ['....iiii....', '..ii....ii..', '.i...w....i.', 'i....w.....i', 'i....w.....i', 'i....wwww..i', 'i..........i', '.i........i.', '..ii....ii..', '....iiii....', '.ccc...ccc..', '............'],
  'shop-eagleeye': ['....yyyy....', '..yyyyyyyy..', '.yyy....yyy.', 'yyy..rr..yyy', 'yy..rkkr..yy', 'yy.rkwkkr.yy', 'yy.rkkkkr.yy', 'yy..rkkr..yy', 'yyy..rr..yyy', '.yyy....yyy.', '..yyyyyyyy..', '....yyyy....'],
  'shop-midas': ['............', '...yyyyyy...', '..yy....yy..', '.yy.yyyy.yy.', '.y.yy..yy.y.', '.y.y.yy.y.y.', '.y.yy..yy.y.', '.yy.yyyy.yy.', '..yy....yy..', '...yyyyyy...', '....w...w...', '..w...w.....'],
  'shop-heartcrystal': ['............', '..ii....ii..', '.iwii..iiii.', 'iwiiiiiiiiii', 'iiiiiiiiiiii', 'iiiiiiiiiiii', '.iiiiiiiiii.', '..iiiiiiii..', '...iiiiii...', '....iiii....', '.....ii.....', '............'],
  'shop-aegis': ['bbbbbbbbbbbb', 'bccccccccccb', 'bcwwwwwwwwcb', 'bcwbbbbbbwcb', 'bcwbyyyybwcb', 'bcwbyyyybwcb', '.bcwbyybwcb.', '.bcwbbbbwcb.', '..bcwwwwcb..', '...bccccb...', '....bccb....', '.....bb.....'],
  'shop-stormheart': ['..rr...rr...', '.rrrr.rrrr..', 'rrrrrrrrrr..', 'rrrrcrrrrr..', 'rrrccrrrrr..', '.rrcccrrr...', '..rrccrr....', '...rrcc.....', '....r.cc....', '.......cc...', '........cc..', '.........c..'],
  'shop-phasecore': ['............', '..p...p...p.', '..p...p...p.', '..p...p...p.', 'mmmmmmmmmmmw', 'wwwwwwwwwwww', 'mmmmmmmmmmmw', '..p...p...p.', '..p...p...p.', '..p...p...p.', '............', '............'],
  'shop-twinbarrel': ['............', '..........yo', 'dddddddddyyy', 'dgggggggg...', 'dddddddddyyy', '..........yo', '..........yo', 'dddddddddyyy', 'dgggggggg...', 'dddddddddyyy', '..........yo', '............'],
  'shop-overclock': ['....gggg....', '..gg.yy.gg..', '.g..yyy...g.', '.g.yyy....g.', 'g..yyyyyy..g', 'g....yyy...g', 'g...yyy....g', '.g..yy....g.', '.g.yy.....g.', '..ggyggggg..', '....gggg....', '............'],
  'shop-goldfang': ['.........yy.', '........yyy.', '.......yyw..', '......yyw...', '.....yyw....', '....yyw.....', '...yyw......', '..yyw.......', '.oyy........', 'oo.y........', 'o...........', '............'],
  'shop': ['.pbpbpbpbpb.', 'pbpbpbpbpbpb', 'pbpbpbpbpbpb', '.p.b.p.b.p.b', '.o........o.', '.o..yy.G..o.', '.o..yy.GG.o.', '.oooooooooo.', '.ogggggggggo', '.oooooooooo.', '.o........o.', '.o........o.'],
  'dmg': ['.r........ww', 'rrr......wgw', '.r......wgw.', '.r.....wgw..', '......wgw...', '.....wgw....', '..o.wgw.....', '...owg......', '....oo......', '...o.oo.....', '..y...o.....', '.yy.........'],
  'rapid': ['............', '.g.g...yyyo.', '.g.g...yyyyo', '............', 'g.g...yyyo..', 'g.g...yyyyo.', '............', '.g.g...yyyo.', '.g.g...yyyyo', '............', '............', '............'],
  'multi': ['............', '..........yo', '........w...', '......w.....', 'dddd.w......', 'dgggwwwwwwyo', 'dddd.w......', '......w.....', '........w...', '..........yo', '............', '............'],
  'pierce': ['............', '...rr...rr..', '...RR...RR..', '...rr...rr..', '...rr...rr..', 'wwwwwwwwwwyo', 'wwwwwwwwwwyo', '...rr...rr..', '...rr...rr..', '...RR...RR..', '...rr...rr..', '............'],
  'bounce': ['.........w..', '........w...', 'dd.....w....', 'dd....w.....', 'dd...w......', 'dd..w.......', 'ddcy........', 'dd..w.......', 'dd...w......', 'dd....w.....', 'dd.....yo...', '............'],
  'crit': ['.....rr.....', '..rrrrrrrr..', '.r...rr...r.', '.r...rr...r.', '.r........r.', 'rrrr.yy.rrrr', 'rrrr.yy.rrrr', '.r........r.', '.r...rr...r.', '.r...rr...r.', '..rrrrrrrr..', '.....rr.....'],
  'magnet': ['..rrrrrrrr..', '.rrrrrrrrrr.', '.rrr....rrr.', '.rrr....rrr.', '.www....www.', '.www....www.', '............', '.....GG.....', '..G..GG..G..', '............', '.G...GG...G.', '.....GG.....'],
  'orbit': ['.....cc.....', '....cccc....', '..d......d..', '.d........d.', '.d...ww...d.', 'cc..wwww..cc', 'cc..wwww..cc', '.d...ww...d.', '.d........d.', '..d......d..', '....cccc....', '.....cc.....'],
  'homing': ['........rrr.', '.......r...r', '.......r.r.r', '.......r...r', '........rrr.', '.........w..', '........w...', '.......w....', '..o..ww.....', '.oggg.......', 'oggggo......', '.oo.........'],
  'chain': ['rr..........', 'rr.c........', '...cc.......', '....c...rr..', '....cc.crr..', '.....cc.....', '......c.....', '......cc....', '.......c.rr.', '.......cccrr', '............', '............'],
  'explosive': ['.......o.y..', '........oyy.', '.....y.oyyyo', '......yyyyy.', 'ggggyyywyyyo', 'wwwwyywwwyy.', 'ggggyyywyyyo', '......yyyyy.', '.....y.oyyyo', '........oyy.', '.......o.y..', '............'],
  'drone': ['gggg....gggg', '..d......d..', '..dd.kk.dd..', '...dkddkd...', '..dbbbbbbd..', '.dbbccccbbd.', '.dbccwwccbd.', '.dbbccccbbd.', '..dbbbbbbd..', '...dd..dd...', '....r..r....', '....y..y....'],
  'bang': ['..y..y...y..', '...y.y..y...', '.y..yyy...y.', '..yyyyyyy...', '...yyoyy....', 'yyyyoooyyyy.', '...yyoyyw...', '..yyyyyywww.', '.y..yyy.wwww', '...y.y..www.', '..y..y...w.w', '...........w'],
  'velocity': ['............', 'ggg.........', '....gggg....', '............', 'gggggg..yyo.', '.......yyyyo', 'gggggg..yyo.', '............', '....gggg....', 'ggg.........', '............', '............'],
  'heavy': ['............', '..oooooo....', '.oyyyyyyo...', 'oyyyyyyyyo..', 'oyyyyyyyyyo.', 'oyywyyyyyyyo', 'oyywyyyyyyyo', 'oyyyyyyyyyo.', 'oyyyyyyyyo..', '.oyyyyyyo...', '..oooooo....', '............'],
  'back': ['............', '............', '............', 'yyo......oyy', 'yyyo....oyyy', 'yyo.dddd.oyy', '....dggd....', '....dddd....', '............', '............', '............', '............'],
  'spiral': ['.....yy.....', '..y......y..', '.y...ww...y.', '....w..w....', 'y..w....w..y', 'y..w.ww.w..y', 'y..w.ww.w..y', 'y..w....w..y', '....w..w....', '.y...ww...y.', '..y......y..', '.....yy.....'],
  'split': ['.........yyo', '........yy..', '.......w....', '......w.....', 'yyyo.w......', 'yyyyw.......', 'yyyo.w......', '......w.....', '.......w....', '........yy..', '.........yyo', '............'],
  'laser': ['............', '............', '..rr........', '.rwwr.......', 'rwwwwrrrrrrr', 'rwwwwwwwwwww', 'rwwwwwwwwwww', 'rwwwwrrrrrrr', '.rwwr.......', '..rr........', '............', '............'],
  'mines': ['.....g......', '..g..g..g...', '...gdddg....', '..ddddddd...', 'gdddrrdddg..', '.dddrrddd...', '..ddddddd...', '...gdddg....', '..g..g..g...', '.....g......', '............', '............'],
  'saw': ['.....gg.....', '..g.gggg.g..', '..gggggggg..', '.ggggddgggg.', '..ggd..dgg..', 'gggd.ww.dggg', 'gggd.ww.dggg', '..ggd..dgg..', '.ggggddgggg.', '..gggggggg..', '..g.gggg.g..', '.....gg.....'],
  'shield': ['.bbbbbbbbbb.', 'bccccccccccb', 'bc.rr..rr.cb', 'bcrrrrrrrrcb', 'bcrrrrrrrrcb', 'bc.rrrrrr.cb', 'bc..rrrr..cb', '.bc..rr..cb.', '.bcc....ccb.', '..bcc..ccb..', '...bccccb...', '....bbbb....'],
  'buffer': ['............', '.wwwwwwwwww.', '.w........w.', '.wGGGGGGcc.w', '.wGGGGGGcc.w', '.w........w.', '.wwwwwwwwww.', '............', '....w..w....', '...www.ww...', '....w..w....', '............'],
  'secondwind': ['............', '.rr..rr.....', 'rrrrrrrr....', 'rrrrrrrr.ccc', 'rrrrrrrr...c', '.rrrrrr..cc.', '..rrrr..c...', '...rr...c...', '.......c....', '..cccccc....', '.c..........', '..cc........'],
  'scholar': ['.....dd.....', '...dddddd...', '.dddddddddd.', '...dddddd.y.', '....dddd..y.', '..........y.', '............', '.....GG.....', '....GGGG....', '..GG.GG.GG..', '.GGGG..GGGG.', '..GG....GG..'],
  'fortune': ['............', '.wwwwwwww...', '.wbwwwwbw...', '.wwwwwwww...', '.wwwbbwww...', '.wwwwwwwwyy.', '.wbwwwwbw.yy', '.wwwwwwww.yy', '..........yy', '........yyyy', '.........yy.', '............'],
  'bounty': ['.....y......', '....yyy.....', '..yyyyyyy...', '...yyyyy....', '...y...y....', '............', '..oyyyyyo...', '..oyyyyyo...', '.oyyyyyyyo..', '.oyyyyyyyo..', 'oyyyyyyyyyo.', 'oooooooooooo'],
  'bosshunter': ['.....rr.....', '..r.wwww.r..', '.r.wwwwww.r.', '..wwwwwwww..', '..wkkwwkkw..', 'rrwkkwwkkwrr', '..wwwwwwww..', '...wwkkww...', '.r.w.ww.w.r.', '..r......r..', '.....rr.....', '............'],
  'overcharge': ['....y.......', '...yy.......', '..yyyyy.....', '....yy..ooo.', '...yy..oyyyo', '......oyywyy', '......oyywyy', '.......oyyyo', '........ooo.', '............', '............', '............'],
  'glass': ['.iiiiiiiiii.', 'i..........i', 'i.w.....w..i', 'i..w...w...i', 'i...w.w....i', 'i....w.....i', 'i...w.w....i', 'i..w...w...i', 'i.w.....w..i', 'i..........i', '.iiiiiiiiii.', '............'],
  'fortress': ['.g.g.g.g.g..', '.ggggggggg..', '.ggggggggg..', '..ggggggg...', '..ggdddgg...', '..ggdkdgg...', '..ggdkdgg...', '..ggggggg...', '..ggggggg...', '.gggrrrggg..', '.gggrrrggg..', '.ggggggggg..'],
  'thunder': ['..gggggg....', '.gggggggg...', 'gggggggggg..', '.gggggggg...', '....yy......', '...yy.......', '..yyyyy.....', '....yy......', '...yy.......', '..yy........', '.yy.........', '.y..........'],
  'cluster': ['.o......o...', 'ooo....ooo..', '.o......o...', '....yy......', '...yyyy.....', '..yyyyyy....', '..yyyyyy....', '...yyyy.....', '.o..yy..o...', 'ooo....ooo..', '.o......o...', '............'],
  'halo': ['....y..y....', '..yggggggy..', '.yg......gy.', '.g........g.', 'yg........gy', '.g...ww...g.', '.g...ww...g.', 'yg........gy', '.g........g.', '.yg......gy.', '..yggggggy..', '....y..y....'],
  'gunship': ['.....dd.....', '....dccd....', '...dccccd...', '.ddddccdddd.', 'dggggddggggd', '.dddddddddd.', '....d..d....', '...o....o...', '...o....o...', '..oyo..oyo..', '...y....y...', '............'],
  'gravity': ['G..........G', '..pppppp....', '.p......p...', 'p..pppp..p..', 'p.p....p.p..', 'p.p.kk.p.p.G', 'p.p.kk.p.p..', 'p..pp...p...', '.p.....p....', '..ppppp.....', '.G..........', '..........G.'],
  'boomerang': ['..oooo......', '.oyyyyo.....', '.oyooyyo....', '.oo..oyyo...', '.......oyo..', '........oyo.', '.........oy.', '..w.......o.', '.w..........', 'w...........', '.w..........', '..w.........'],
  'scatter': ['.........y..', '.......y...y', '......y..y..', 'dddd.y.y....', 'dggggy.y..y.', 'dddd.y.y....', '......y..y..', '.......y...y', '.........y..', '............', '............', '............'],
  'aura': ['....cccc....', '..cc....cc..', '.c..c..c..c.', '.c........c.', 'c....ww....c', 'c...wwww...c', 'c...wwww...c', 'c....ww....c', '.c........c.', '.c..c..c..c.', '..cc....cc..', '....cccc....'],
  'meteor': ['r...........', '.o..........', '..o.r.......', '...oo.......', '....ooo.....', '.....oyyo...', '.....oyyyo..', '......oyyyo.', '......oyyyo.', '.......oooo.', '............', 'gggggggggggg'],
  'seeker': ['..........rr', '.........r.r', '........r.r.', '.........r..', '........w...', '......ww....', '....ww......', '..ww........', '.w..........', 'yyo.........', 'yyyo........', '............'],
  'venom': ['.....GG.....', '....GGGG....', '...GGGGGG...', '..GGGGGGGG..', '..GGwGGGGG..', '..GwGGGGGG..', '..GGGGGGGG..', '...GGGGGG...', '....GGGG....', '......G.....', '......G.....', '.....GGG....'],
  'executioner': ['....gggg....', '...ggwwgg...', '..ggwwwwgg..', '..gwwwwwwg..', '...ggwwgg...', '.....dd.....', '.....dd.....', '.....oo.....', '.....oo.....', '.....oo.....', '.....oo.....', '.....oo.....'],
  'berserk': ['..rrrrrrrr..', '.rrrrrrrrrr.', 'rrwwrrrrwwrr', 'rrrwwrrwwrrr', 'rrrrrrrrrrrr', 'rrkkrrrrkkrr', 'rrkkrrrrkkrr', 'rrrrrrrrrrrr', 'rrrkkkkkkrrr', 'rrkwkwkwkkrr', '.rrrrrrrrrr.', '..rrrrrrrr..'],
  'haste': ['.....wwww...', '...ww....ww.', '..w...k....w', '.w....k....w', 'gg....k....w', '.w....kkk..w', 'gg.........w', '.w.........w', 'gg.w.....w..', '....ww..ww..', '......ww....', '............'],
  'adrenaline': ['............', '..rr.rr.....', '.rrrrrrr....', '.rrrrrrr....', '..rrrrr.....', '...rrr......', '....r.......', '............', '.......r....', '......r.r...', 'rrrrr.r..rrr', '.....r......'],
  'deadeye': ['.....rr.....', '.r........r.', '...wwwwww...', '..ww....ww..', '.ww..kk..ww.', 'rw..kbbk..wr', 'rw..kbbk..wr', '.ww..kk..ww.', '..ww....ww..', '...wwwwww...', '.r........r.', '.....rr.....'],
  'shrapnel': ['g....y....g.', '..g..y..g...', '.....y......', '.g.yyyyy.g..', '...yyryy....', 'yyyyrrryyyyy', '...yyryy....', '.g.yyyyy.g..', '.....y......', '..g..y..g...', 'g....y....g.', '............'],
  'bigblast': ['..y..y..y...', 'y.yy.y.yy..y', '.yyyyyyyyy..', '.yyooooyyyy.', 'yyoowwooyy..', '.yowwwwoyyy.', 'yyoowwooyyy.', '.yyooooyyy..', '..yyyyyyyy.y', '.y.yy.yy.y..', 'y..y..y..y..', '............'],
  'aftershock': ['...oooooo...', '..o......o..', '.o..yyyy..o.', 'o..y....y..o', 'o.y..ww..y.o', 'o.y.wwww.y.o', 'o.y.wwww.y.o', 'o.y..ww..y.o', 'o..y....y..o', '.o..yyyy..o.', '..o......o..', '...oooooo...'],
  'thorns': ['.....r......', '.r...r...r..', '..r..r..r...', '...rwwwr....', '....wwww....', 'rrrwwwwwwrrr', '....wwww....', '...rwwwr....', '..r..r..r...', '.r...r...r..', '.....r......', '............'],
  'slipstream': ['.......w....', '.......ww...', '.......www..', 'cccc...wwww.', '.......wwwww', 'ccccc..www..', '.......w.ww.', 'cccc......ww', '............', '..cccccc....', '............', '............'],
  'afterburner': ['.........w..', '.........ww.', '.........www', 'r..o..y.wwww', 'rro.oyyywww.', '.roooyyyww..', 'r..o..y..w..', '............', '............', '............', '............', '............'],
  'vacuum': ['G.........G.', '..G.....G...', '............', '.wwwwwwwwww.', '..wwwwwwww..', '...wwwwww...', '....wwww....', '.....ww.....', '.....ww.....', '.....ww.....', '....G..G....', '............'],
  'study': ['............', '.wwww..wwww.', 'wkkkww.wkkkw', 'wwwwww.wwwww', 'wkkkww.wkkkw', 'wwwwwwwwwwww', '.....ww.....', '............', '...GG..GG...', '..GGGGGGGG..', '...GG..GG...', '............'],
  'vitality': ['............', '.rrr..rrr...', 'rrrrrrrrrr..', 'rrrrrrrrr..w', 'rrrrrrrrr.ww', '.rrrrrrrr..w', '..rrrrrr....', '...rrrr.....', '....rr......', '............', '............', '............'],
  'regen': ['..gggggg....', '.g......g...', 'g..rr.rr.g..', 'g.rrrrrrr.g.', 'g.rrrrrrr.gg', 'g..rrrrr..g.', '.g..rrr...g.', '..g..r...g..', '...g....g...', 'gg..gggg....', '.gg.........', '..g.........'],
  'reaper': ['..pppppppp..', '.pp......pp.', 'p..........p', '...........p', '.........dpp', '........d...', '.......d....', '......d.....', '.....d......', '....d.......', '...d........', '..d.........'],
  'treasure': ['............', '..oooooooo..', '.oyyyyyyyyo.', 'oyyyyyyyyyyo', 'oooooyyooooo', 'oyyyyowoyyyo', 'oyyyyoooyyyo', 'oyyyyyyyyyyo', 'oyyyyyyyyyyo', 'oooooooooooo', '............', '............'],
  'horizon': ['.....pp.....', '...pp..pp...', '..p..mm..p..', '.p.mm..mm.p.', '.p.m.kk.m.p.', 'p.m.kkkk.m.p', 'p.m.kkkk.m.p', '.p.m.kk.m.p.', '.p.mm..mm.p.', '..p..mm..p..', '...pp..pp...', '.....pp.....'],
  'rage': ['............', '.yy....yy...', '..yy..yy....', '...yyyy.....', '....yy.....m', '...yyyy...mm', '..yy..yy..m.', '.yy....yy.mm', '...........m', '..rrrrrrrrrr', '..r.r.r.r.r.', '............'],
  'sentinel': ['............', '..wwww......', '.wbbbbw.....', 'wbbccbbwrrrr', 'wbbccbbwrrrr', '.wbbbbw.....', '..wwww......', '...dd.......', '..d..d......', '.d....d.....', 'd......d....', '............'],
  'score': ['....yyyy....', '..yyyyyyyy..', '.yy.yyyy.yy.', '.y..yyyy..y.', '....yyyy....', '.....yy.....', '.....yy.....', '....yyyy....', '...yyyyyy...', '...yyyyyy...', '............', '............'],
  'heal': ['............', '.....rr.....', '.....rr.....', '...rrrrrr...', '...rrrrrr...', '.....rr.....', '.....rr.....', '............', '............', '............', '............', '............'],
  'item-whetstone': ['..........w.', '.........wg.', '........wg..', '.......wg...', '......wg....', '..oooowooo..', '.oyyyyyyyyo.', 'oyyyyyyyyyyo', 'oyyyyyyyyyyo', '.oooooooooo.', '............', '............'],
  'item-hourglass': ['.oooooooooo.', '..wyyyyyyw..', '..wyyyyyyw..', '...wyyyyw...', '....wyyw....', '.....yy.....', '....w..w....', '...w.yy.w...', '..w.yyyy.w..', '..wyyyyyyw..', '.oooooooooo.', '............'],
  'item-coin': ['....yyyy....', '..yyyyyyyy..', '.yyyyooyyyy.', '.yyyoyyoyyy.', 'yyyyyyoyyyyy', 'yyyyyoyyyyyy', 'yyyyoyyyyyyy', 'yyyyyyyyyyyy', '.yyyoooyyyy.', '.yyyyyyyyyy.', '..yyyyyyyy..', '....yyyy....'],
  'item-scope': ['....dddd....', '..dd....dd..', '.d...rr...d.', '.d...rr...d.', 'd..........d', 'drrr.ww.rrrd', 'drrr.ww.rrrd', 'd..........d', '.d...rr...d.', '.d...rr...dd', '..dd....dddd', '....dddd.ddd'],
  'item-battery': ['....dddd....', '.dddddddddd.', '.d........d.', '.dGGGGGGGGd.', '.dGGGGGGGGd.', '.d...y....d.', '.dGG.yyy.Gd.', '.dGGGG.yGGd.', '.dGGGG.yGGd.', '.dGGGGGGGGd.', '.dddddddddd.', '............'],
  'item-lodestone': ['.G........G.', '....dddd....', '..dpppppd...', '.dpmpppppd..', '.dpppppmpd.G', '.dppmppppd..', '..dpppppd...', '....dddd....', 'G...........', '......G.....', '..G.......G.', '............'],
  'item-tome': ['............', '..oooooooo..', '.oyyyyyyyyo.', '.oyGGGGGGyo.', '.oyG....Gyo.', '.oyGGGGGGyo.', '.oyyyyyyyyo.', '.oyyyyyyyyo.', '.oyyyyyyyyo.', '.owwwwwwwwo.', '..oooooooo..', '............'],
  'item-powder': ['.....w......', '......w.....', '.....oy.....', '....dddd....', '...dddddd...', '..dkkkkkkd..', '..dkkkkkkd..', '..dkkyykkd..', '..dkkyykkd..', '..dkkkkkkd..', '...dddddd...', '............'],
  'item-charm': ['.....ii.....', '....i..i....', '.....ii.....', '.....i......', '....ccc.....', '...ccccc....', '..ccciccc...', '..cciiicc...', '..ccciccc...', '...ccccc....', '....ccc.....', '............'],
  'item-crown': ['............', '.y...y...y..', '.yy.yyy.yy..', '.yyyyyyyyy..', '.yyryyyryy..', '.yyyyyyyyy..', '.yyyyyyyyy..', '.ooooooooo..', '............', '............', '............', '............'],
  'item-rod': ['.....c......', '....cc......', '...ccccc....', '.....cc.....', '....cc......', '.....d......', '.....d......', '.....d......', '.....d......', '.....d......', '...ggggg....', '..ggggggg...'],
  'item-locket': ['...yyyyy....', '..y.....y...', '..y.....y...', '...y...y....', '....yyy.....', '...rr.rr....', '..rrrrrrr...', '..rrrrrrr...', '...rrrrr....', '....rrr.....', '.....r......', '............'],
  'item-vial': ['....dddd....', '.....ww.....', '.....ww.....', '....wGGw....', '...wGGGGw...', '..wGGGGGGw..', '..wGGwGGGw..', '..wGGGGGGw..', '..wGGGGGGw..', '...wwwwww...', '............', '............'],
  'item-sparedrone': ['.gg......gg.', 'gggg....gggg', '..d......d..', '..dddddddd..', '..dccccccd..', '..dcwwwwcd..', '..dccccccd..', '..dddddddd..', '............', '....w.......', '...www......', '....w.......'],
  'item-clover': ['...GG..GG...', '..GGGGGGGG..', '..GGGGGGGG..', '...GG..GG...', '.GG..DD..GG.', 'GGGG.DD.GGGG', 'GGGG.DD.GGGG', '.GG..DD..GG.', '......D.....', '......D.....', '.......D....', '............'],
  'frost': ['.....i......', '..i..i..i...', '...i.i.i....', '.i..iii..i..', '..iiicii....', 'iiiicwciiii.', '..iiicii....', '.i..iii..i..', '...i.i.i....', '..i..i..i...', '.....i......', '............'],
  repulse: ['g..........g', '.g........g.', '..g......g..', '............', '....wwww....', '....wddw....', '....wddw....', '....wwww....', '............', '..g......g..', '.g........g.', 'g..........g'],
  'timewarp': ['...pppppp...', '..p......p..', '.p..wwww..p.', 'p..w.k..w..p', 'p.w..k...w.p', 'p.w..kkk.w.p', 'p.w......w.p', 'p..w....w..p', '.p..wwww..pp', '..p......ppp', '...pppp...pp', '............'],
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
