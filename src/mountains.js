// Each mountain on its own: what one passes on the way down its real line (tools/routes.py), from climbing and ski-descent accounts.
// Altitudes are metres; sources differ, so they are approximate.
//   size:  [w, h]                  the field in metres, as tools/peaks.py cut it out
//   way:   [name, from, to, kind, more]  the named parts of the line. more: half the width in metres (w), how much of it is blue ice (blue)
//          and how much rock looks through a thin cover of snow (thin), 0..1, where the accounts say so
//   camps: [name, altitude]        tents; a name with "Hut" gets a hut. They stand where the ground near that height is flattest
//   end:   where the run stops
// kinds: ridge, traverse, step, cliff, couloir, band (dark rock), yellow (the yellow limestone), face (firn and ice), serac, icefall, shelf, cwm
export const MOUNTAINS = {
  everest: { size: [4096, 8192], end: 'Base Camp', way: [['Summit Ridge', 8842, 8803, 'ridge', { w: 5.5 }], ['Hillary Step', 8796, 8780, 'step', { w: 4.6 }], ['Cornice Traverse', 8776, 8735, 'ridge', { w: 4, knife: 1 }], ['South Summit Slabs', 8712, 8655, 'band'], ['South-East Ridge', 8640, 8460, 'ridge'], ['The Balcony', 8440, 8395, 'shelf'], ['Triangular Face', 8370, 8010, 'face', { thin: .8 }], ['South Col', 7935, 7875, 'shelf'], ['Geneva Spur', 7850, 7742, 'band'], ['Yellow Band', 7640, 7530, 'yellow'], ['Lhotse Face', 7500, 6780, 'face', { blue: .8 }], ['Western Cwm', 6710, 6060, 'cwm'], ['Khumbu Icefall', 6005, 5745, 'icefall'], ['Football Field', 5730, 5700, 'shelf'], ['The Popcorn', 5680, 5440, 'icefall']],
    camps: [['Camp 4, South Col', 7915], ['Camp 3', 7280], ['Camp 2', 6480], ['Camp 1', 6070]] },
  k2: { size: [2048, 4096], end: 'Glacier', way: [['Summit Snowfield', 8590, 8420, 'face'], ['Under the Great Serac', 8405, 8305, 'traverse'], ['The Bottleneck', 8300, 8160, 'couloir', { w: 6 }], ['The Shoulder', 8060, 7930, 'shelf'], ['Česen Spur', 7880, 7440, 'face'], ['Messner Traverse', 7380, 6760, 'traverse'], ['Polish Line', 6720, 6330, 'couloir'], ['South Face Snows', 6200, 5700, 'face'], ['Godwin-Austen Glacier', 5550, 5340, 'cwm']],
    camps: [['Camp 4, the Shoulder', 8000]] },
  kangchenjunga: { size: [2048, 6144], end: 'Glacier', way: [['Summit Rocks', 8570, 8440, 'band'], ['The Gangway', 8380, 7960, 'couloir'], ['The Great Shelf', 7640, 7270, 'shelf'], ['Upper Icefall', 7230, 7060, 'icefall'], ['The Hump', 6900, 6420, 'face'], ['Lower Icefall', 6170, 5650, 'icefall'], ['Yalung Glacier', 5470, 5420, 'cwm']],
    camps: [['Camp 4', 7560], ['Camp 3', 7250], ['Camp 2', 6240]] },
  lhotse: { size: [2048, 4096], end: 'Camp 2', way: [['Summit Rocks', 8513, 8498, 'step', { thin: .9 }], ['Lhotse Couloir', 8490, 8010, 'couloir', { w: 4.6 }], ['Upper Snows', 7950, 7680, 'face'], ['Yellow Band', 7640, 7530, 'yellow'], ['Lhotse Face', 7500, 6790, 'face', { blue: .6 }], ['Western Cwm', 6720, 6480, 'cwm']],
    camps: [['Camp 4', 7850], ['Camp 3', 7280]] },
  makalu: { size: [2048, 6144], end: 'Camp 1', way: [['Summit Ridge', 8475, 8385, 'ridge'], ['French Couloir', 8340, 7900, 'couloir'], ['Upper Glacier', 7760, 7560, 'shelf'], ['Makalu La', 7450, 7415, 'shelf'], ['Ice Slopes', 7380, 6960, 'face'], ['Lower Glacier', 6740, 6260, 'cwm']],
    camps: [['Camp 4', 7650], ['Camp 3, Makalu La', 7430], ['Camp 2', 6720]] },
  'cho-oyu': { size: [2048, 6144], end: 'Advanced Base', way: [['Summit Plateau', 8180, 8080, 'shelf'], ['Yellow Band', 7720, 7580, 'yellow'], ['Snow Ramps', 7390, 6960, 'face'], ['The Ice Cliff', 6720, 6640, 'cliff'], ['Gyabrag Glacier', 6300, 5820, 'cwm']],
    camps: [['Camp 3', 7450], ['Camp 1', 6340]] },
  dhaulagiri: { size: [4096, 6144], end: 'Base Camp', way: [['Summit Traverse', 8140, 7930, 'traverse'], ['Summit Ramps', 7860, 7420, 'face'], ['North-East Ridge', 7150, 6580, 'ridge'], ['North-East Col', 5960, 5880, 'shelf'], ['Eiger Icefall', 5790, 5260, 'icefall'], ['Chhonbardan Glacier', 5150, 4850, 'cwm']],
    camps: [['Camp 3', 7300], ['Camp 2', 6500], ['Camp 1', 5910]] },
  manaslu: { size: [4096, 6144], end: 'Moraine', way: [['Summit Ridge', 8155, 8070, 'ridge'], ['Summit Plateau', 7920, 7680, 'shelf'], ['Upper Slopes', 7400, 7000, 'face'], ['Ice Wall', 6640, 6560, 'cliff'], ['Serac Slopes', 6340, 6140, 'serac'], ['The Hourglass', 6080, 5760, 'icefall'], ['Manaslu Glacier', 5560, 4990, 'cwm']],
    camps: [['Camp 4', 7440], ['Camp 3', 6800], ['Camp 2', 6430], ['Camp 1', 5640]] },
  'nanga-parbat': { size: [2048, 8192], end: 'Base Camp', way: [['Summit Trapezoid', 8110, 7870, 'band'], ['Bazhin Basin', 7380, 7110, 'shelf'], ['Serac Barrier', 7060, 6900, 'serac'], ['Kinshofer Icefield', 6700, 6240, 'face'], ['Kinshofer Wall', 6100, 5640, 'couloir'], ['Lower Couloir', 5600, 5110, 'couloir'], ['Diamir Glacier', 4960, 4500, 'icefall']],
    camps: [['Camp 4', 7160], ['Camp 3', 6830], ['Camp 1', 4940]] },
  annapurna: { size: [2048, 6144], end: 'Camp 1', way: [['Summit Couloirs', 8060, 7660, 'couloir'], ['The Sickle', 7180, 6700, 'serac'], ['Dutch Rib', 6500, 6020, 'ridge'], ['North Glacier', 5780, 5160, 'icefall']],
    camps: [['Camp 4', 7290], ['Camp 3', 6370], ['Camp 2', 5820]] },
  'gasherbrum-1': { size: [2048, 4096], end: 'Camp 1', way: [['Summit Pyramid', 8065, 7680, 'face'], ['Japanese Couloir', 7170, 6690, 'couloir'], ['Gasherbrum La', 6470, 6400, 'shelf'], ['South Gasherbrum Glacier', 6320, 5985, 'cwm']],
    camps: [['Camp 3', 7240], ['Camp 2', 6430]] },
  'broad-peak': { size: [2048, 6144], end: 'Glacier', way: [['Summit Ridge', 8060, 8020, 'ridge', { w: 5, knife: .6 }], ['Col Gully', 7780, 7440, 'couloir'], ['Upper Snowfields', 7240, 6940, 'face'], ['West Spur', 6660, 6630, 'ridge'], ['Spur Snows', 6540, 6120, 'face'], ['Lower Spur', 6060, 5660, 'band'], ['Lower Couloir', 5640, 5060, 'couloir']],
    camps: [['Camp 3', 7080], ['Camp 2', 6640]] },
  'gasherbrum-2': { size: [2048, 4096], end: 'Camp 1', way: [['Summit Pyramid', 8025, 7760, 'face'], ['Pyramid Traverse', 7560, 7430, 'traverse'], ['South-West Ridge', 7340, 6960, 'face'], ['Banana Ridge', 6640, 6170, 'ridge']],
    camps: [['Camp 4', 7400], ['Camp 2', 6420]] },
  shishapangma: { size: [2048, 4096], end: 'Glacier', way: [['Summit Ridge', 8020, 7920, 'ridge', { w: 5, knife: .6 }], ['Upper Snows', 7850, 7480, 'face'], ['North Face', 7050, 6420, 'couloir'], ['Glacier Head', 6300, 6090, 'serac'], ['Yebokangal Glacier', 6040, 5875, 'cwm']],
    camps: [['Camp 3', 7420], ['Camp 1', 6060]] },
  'mont-blanc': { size: [2048, 6144], end: 'Glacier', way: [['Bosses Ridge', 4795, 4460, 'ridge'], ['Col du Dôme', 4290, 4220, 'shelf'], ['Grand Plateau', 4060, 3930, 'cwm'], ['Petit Plateau', 3790, 3640, 'serac'], ['Grands Mulets', 3180, 3060, 'shelf'], ['La Jonction', 2790, 2580, 'icefall']],
    camps: [['Vallot Hut', 4390], ['Grands Mulets Hut', 3100]] },
  'monte-rosa': { size: [2048, 6144], end: 'Glacier', way: [['Summit Rocks', 4630, 4590, 'step', { thin: .7 }], ['Silbersattel', 4550, 4470, 'face'], ['Monte Rosa Glacier', 4120, 3480, 'cwm'], ['Serac Step', 3290, 3130, 'serac'], ['Lower Glacier', 3080, 2970, 'cwm']],
    camps: [] },
  matterhorn: { size: [2048, 4096], end: 'Glacier', way: [['Summit Roof', 4460, 4280, 'face'], ['East Face', 4240, 3420, 'face'], ['Lower Face', 3360, 3000, 'couloir'], ['Furgg Glacier', 2850, 2735, 'cwm']],
    camps: [] },
  jungfrau: { size: [2048, 6144], end: 'Glacier', way: [['Summit Slope', 4150, 3950, 'face'], ['Rottal Saddle', 3920, 3888, 'ridge'], ['Saddle Slopes', 3860, 3500, 'face'], ['Jungfraufirn', 3440, 2870, 'cwm']],
    camps: [] },
  eiger: { size: [2048, 4096], end: 'Glacier', way: [['Summit Snowfield', 3955, 3700, 'face'], ['West Flank', 3660, 3220, 'band'], ['Lower Couloir', 3150, 2880, 'couloir'], ['Eiger Glacier', 2690, 2300, 'serac']],
    camps: [] },
  grossglockner: { size: [2048, 4096], end: 'Glacier', way: [['Kleinglockner', 3788, 3700, 'ridge'], ['Glocknerleitl', 3660, 3560, 'face'], ['Adlersruhe', 3505, 3460, 'shelf'], ['Hut Couloir', 3430, 3220, 'couloir'], ['Ködnitzkees', 3180, 2930, 'cwm']],
    camps: [['Archduke Johann Hut', 3475]] },
};
const id = /^[a-z0-9-]{2,24}$/.exec(new URLSearchParams(location.search).get('m') || '')?.[0];
/** the real mountain this page was opened for, if any */
export const PEAK = id || null;
/** the field the game is played on: x0..x0 + w across, 0..h down, in metres */
export const [FW, FH] = MOUNTAINS[id]?.size || [2048, 4096];
