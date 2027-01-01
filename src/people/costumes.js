// Costumes are plain data. A costume names a body, the pieces from the inside
// out and a choice of colours for every colour name that the pieces use. The
// first set is everyday dress of the late 18th century in northern Europe, in
// the muted shades of natural dyes. The others show other times in broad
// strokes: about 1400, about 1640 and today; `ERAS` lists them by time. They
// are types for a crowd, not studies of single garments. Your own costume has
// the same form.

const LINEN = ['#d9d2c0', '#cfc6b2', '#ddd8ca'];
const HAIR = ['#3f2d1f', '#5a4029', '#7a5a38', '#94754a', '#33271f', '#6b6259', '#7a4a2c', '#a88b5e'];
const POWDER = ['#b9b4aa', '#c7c2b7', '#a9a298'];
const LEATHER = ['#241c17', '#2e231b'];
const BRASS = ['#a5823f'];
const PEWTER = ['#8e8c86'];

/** Shades for `tints` that suit a figure made with `undyed: true`. */
export const DYES = {
  fine: ['#5b3a2c', '#3d4652', '#6a6a5a', '#4a2c30', '#7d7462', '#3b4a3c', '#54463a', '#8a6f52'],
  plain: ['#6b5a45', '#7c715f', '#55524c', '#4d5964', '#8a7a60', '#5f4a38', '#6d6a55'],
  wool: ['#6b4a38', '#59624c', '#4c5868', '#7a6a4c', '#7b4136', '#6a6258', '#87714e', '#4f4238'],
  habits: ['#6b655c', '#54483b', '#2f2d2e', '#7a7266', '#4a4038'],
  rich: ['#6d2f2a', '#2f4a42', '#33415c', '#5a3350', '#7a5a2c', '#3a3431'],
  sober: ['#2e2b2a', '#4a4540', '#57493c', '#3d4448', '#5f5648', '#4d3a33'],
  modern: ['#2b3442', '#59606a', '#7a3330', '#3e5a4a', '#b09a76', '#23262b', '#8a94a0', '#46587a'],
  gowns: ['#6e4c42', '#586069', '#847658', '#675057', '#5c6351', '#978769', '#4c4952', '#846551'],
};

export const COSTUMES = {
  gentleman: {
    body: 'man', dyes: 'fine', tint: ['coat'],
    colors: {
      coat: DYES.fine, waistcoat: ['#b9a67e', '#a99a86', '#8f8468', '#c2b59a', '#6e3f35'], breeches: ['#5a4c3f', '#8d8068', '#3a3835', '#6d6353'],
      stockings: ['#cfcabd', '#bdb8ac', '#8f9298'], shoes: LEATHER, linen: LINEN, hat: ['#211e1c'], hair: POWDER, ribbon: ['#1d1b1b'], metal: PEWTER, lace: ['#8f7d55', '#6d675c'],
    },
    pieces: [
      ['breeches'], ['stockings'], ['shoes'], ['waistcoat'], ['coat', { frill: 'linen' }], ['cravat'], ['hair', { style: 'wig' }],
      ['hat', { sides: 3, brim: 0.108, up: 1.42, flat: 0.2, crown: 0.09, round: 0.75, trim: 'lace', sit: 0.157 }],
    ],
  },
  labourer: {
    body: 'man', dyes: 'plain', tint: ['jacket'],
    colors: {
      jacket: DYES.plain, waistcoat: ['#6e5b43', '#7f7a6b', '#5d4236'], breeches: ['#6c5f4c', '#4c463e', '#81735a'], stockings: ['#8d8a80', '#a39c8a', '#5f6468'], shoes: LEATHER,
      linen: ['#c6bba2', '#b8ad95'], scarf: ['#74443a', '#4a5663', '#8c7a4a'], hat: ['#4a3f33', '#3a332c', '#5d5344'], hair: HAIR, metal: PEWTER, belt: LEATHER,
    },
    pieces: [
      ['breeches'], ['stockings'], ['shoes', { buckle: null }], ['waistcoat'],
      ['coat', { color: 'jacket', hem: 0.84, open: [[0.84, 0.42], [1.0, 0.3], [1.2, 0.24], [1.42, 0.3], [1.47, 0.42]], cuff: null, pockets: false }],
      ['cravat', { color: 'scarf', knot: 'plain' }], ['hair', { style: 'short' }],
      ['hat', { brim: 0.075, crown: 0.095, top: 0.8, round: 1, flat: -0.15, wave: 1, tilt: [-0.1, 0.03] }],
    ],
  },
  sailor: {
    body: 'man', dyes: 'plain', tint: ['jacket'],
    colors: {
      jacket: ['#363f4d', '#414a52', '#4a4038', '#30363f'], waistcoat: ['#8a4136', '#7d4a3c', '#b0a48c'], trousers: ['#c2b799', '#b3a78c', '#cdc6b2'], stockings: ['#a8a294'], shoes: LEATHER,
      linen: ['#c9c0aa'], scarf: ['#26262a', '#7a2f2a'], hat: ['#1f1d1c', '#2c2824'], hair: HAIR, metal: BRASS, ribbon: ['#1d1b1b'],
    },
    pieces: [
      ['stockings', { from: 0.3 }], ['shoes'], ['trousers'], ['waistcoat', { hem: 0.96 }],
      ['coat', { color: 'jacket', hem: 0.90, open: [[0.90, 0.55], [1.05, 0.42], [1.25, 0.3], [1.42, 0.3], [1.47, 0.42]], cuff: null, pockets: false }],
      ['cravat', { color: 'scarf', knot: 'plain' }], ['hair', { style: 'queue' }],
      ['hat', { brim: 0.052, crown: 0.105, top: 0.9, round: 0.35, flat: 0.12, ribbon: 'ribbon', tilt: [-0.12, 0.05] }],
    ],
  },
  soldier: {
    body: 'man', dyes: 'fine', tint: ['coat'],
    colors: {
      coat: ['#74352e'], facings: ['#c9c2ae'], lining: ['#c4bca8'], waistcoat: ['#cbc4b2'], breeches: ['#c8c1ae'], stockings: ['#22201f'], shoes: LEATHER, linen: LINEN, hat: ['#1b1918'], lace: ['#c4bda9'],
      hair: POWDER, ribbon: ['#1d1b1b'], metal: BRASS, belt: ['#d2ccbb'], pouch: ['#1c1917'], wood: ['#4a2f1e'], iron: ['#6f7072'],
    },
    options: { musket: false },
    pieces: [
      ['breeches'], ['stockings'], ['shoes'], ['waistcoat'], ['coat', { facings: 'facings', lining: 'lining', cuffColor: 'facings', collarColor: 'facings', hem: 0.52 }],
      ['cravat', { knot: null }], ['crossbelts'], ['hair', { style: 'wig' }],
      ['hat', { sides: 3, brim: 0.108, up: 1.45, flat: 0.25, crown: 0.09, round: 0.75, trim: 'lace', sit: 0.158 }], ['musket', { if: 'musket' }],
    ],
  },
  carrier: {
    body: 'man', dyes: 'plain', tint: ['jacket'], extends: 'labourer',
    colors: { wicker: ['#8d7046', '#7a6242'], sacking: ['#a08e6c', '#8f8062'], strap: ['#4a3626'] },
    options: { load: 'basket' },
    pieces: [
      ['breeches'], ['stockings'], ['shoes', { buckle: null }], ['waistcoat'],
      ['coat', { color: 'jacket', hem: 0.84, open: [[0.84, 0.42], [1.0, 0.3], [1.2, 0.24], [1.42, 0.3], [1.47, 0.42]], cuff: null, pockets: false }],
      ['cravat', { color: 'scarf', knot: 'plain' }], ['hair', { style: 'short' }], ['cap'],
      ['backbasket', { if: { load: 'basket' } }], ['sack', { if: { load: 'sack' } }],
    ],
  },
  townswoman: {
    body: 'woman', dyes: 'gowns', tint: ['gown'],
    colors: { gown: DYES.gowns, linen: LINEN, stockings: ['#b9b4a6'], shoes: LEATHER, hair: HAIR, metal: PEWTER, ribbon: ['#56667a', '#7c4a44', '#6a6a4c'], shawl: ['#7d5a44', '#5d6458', '#8b7d66', '#6b3d38'] },
    options: { shawl: false },
    pieces: [
      ['shoes'], ['stockings', { from: 0.42 }], ['gown', { hem: 0.085 }], ['kerchief', { if: { shawl: false } }], ['kerchief', { if: 'shawl', size: 0.8, knot: false }], ['shawl', { if: 'shawl' }],
      ['hair', { style: 'up' }], ['mobcap', { ribbon: 'ribbon' }],
    ],
  },
  maid: {
    body: 'woman', dyes: 'gowns', tint: ['bodice', 'skirt'],
    colors: {
      bodice: ['#5a4a3e', '#4d5662', '#6d4038', '#5c5f4a'], skirt: ['#6c6152', '#50596a', '#7a5b45', '#5b5348'], apron: ['#cbc4b0', '#c0b8a2', '#979d9e'], linen: LINEN, stockings: ['#9d988a'], shoes: LEATHER,
      hair: HAIR, metal: PEWTER, wicker: ['#94784c', '#806643'],
    },
    options: { basket: true },
    pieces: [
      ['shoes', { buckle: null }], ['stockings', { from: 0.42 }], ['gown', { color: 'bodice', skirt: 'skirt', hem: 0.16, full: 0.92, frill: null }], ['apron'], ['kerchief', { size: 0.9 }],
      ['hair', { style: 'up' }], ['mobcap', { puff: 0.016, frill: 0.013 }], ['armbasket', { if: 'basket' }],
    ],
  },
  boy: {
    body: 'child', dyes: 'plain', tint: ['jacket'],
    colors: {
      jacket: DYES.plain, waistcoat: ['#8a7a5c', '#6b6f68'], breeches: ['#5d5243', '#7a6e58'], stockings: ['#a39c8a', '#777a7c'], shoes: LEATHER, linen: LINEN, hat: ['#3f372e', '#544a3c'], hair: HAIR, metal: PEWTER,
    },
    pieces: [
      ['breeches'], ['stockings'], ['shoes', { buckle: null }], ['waistcoat'],
      ['coat', { color: 'jacket', hem: 0.84, open: [[0.84, 0.42], [1.0, 0.3], [1.2, 0.24], [1.42, 0.3], [1.47, 0.42]], cuff: null, pockets: false }],
      ['cravat', { knot: null }], ['hair', { style: 'loose' }], ['hat', { brim: 0.05, crown: 0.098, round: 0.7, flat: 0.05, wave: 0.5, tilt: [-0.16, 0.04] }],
    ],
  },
  girl: {
    body: 'child', dyes: 'gowns', tint: ['gown'],
    colors: { gown: DYES.gowns, apron: ['#cfc8b5', '#c3bba6'], linen: LINEN, stockings: ['#b9b4a6'], shoes: LEATHER, hair: HAIR, metal: PEWTER, ribbon: ['#7c4a44', '#56667a'] },
    pieces: [
      ['shoes'], ['stockings', { from: 0.42 }], ['gown', { hem: 0.2, full: 0.85, frill: null, folds: 16 }], ['apron', { hem: 0.32 }], ['kerchief', { size: 0.85, knot: false }],
      ['hair', { style: 'loose' }], ['mobcap', { puff: 0.012, frill: 0.011, ears: 0.105 }],
    ],
  },

  // ---------------------------------------------------------------- about 1400

  'medieval-townsman': {
    body: 'man', dyes: 'wool', tint: ['tunic'],
    colors: {
      tunic: DYES.wool, hose: ['#4a4038', '#5b4a3a', '#3f4a50', '#6a3c32'], shoes: LEATHER, linen: LINEN, hood: ['#5b3a30', '#46503f', '#3f4958', '#6d5a3c'], hair: HAIR, belt: LEATHER, metal: BRASS, pouch: ['#5a4029'],
    },
    options: { hood: true },
    pieces: [
      ['stockings', { color: 'hose', from: 0.95 }], ['shoes', { buckle: null }], ['tunic', { hem: 0.55 }], ['hair', { style: 'loose' }],
      ['hood', { if: { hood: true } }], ['hood', { if: { hood: false }, up: false }],
    ],
  },
  'medieval-merchant': {
    body: 'man', dyes: 'rich', tint: ['robe'],
    colors: { robe: DYES.rich, hose: ['#3a3431'], shoes: LEATHER, linen: LINEN, trim: ['#4a3a2c', '#7d6a50'], hat: ['#2c2a30', '#5c2a28', '#33402f'], hair: HAIR, belt: LEATHER, metal: BRASS },
    pieces: [
      ['stockings', { color: 'hose', from: 0.5 }], ['shoes', { buckle: null }], ['tunic', { color: 'robe', hem: 0.13, ease: 0.02, pleats: 1.2, sleeves: { ease: 0.026, gather: 0.004, cuff: 'cuff', cuffColor: 'trim', cuffSize: 0.05, cuffWide: 0.012 } }],
      ['kerchief', { color: 'trim', size: 0.25, knot: false }], ['hair', { style: 'loose' }], ['cap', { slouch: 0.055 }],
    ],
  },
  'medieval-labourer': {
    body: 'man', dyes: 'wool', tint: ['tunic'],
    colors: { tunic: DYES.wool, hose: ['#6a5c48', '#75695a', '#514739'], shoes: LEATHER, linen: ['#c6bba2', '#b8ad95'], hat: ['#b59a62', '#a58b56'], hair: HAIR, belt: ['#6b553c'], metal: PEWTER, wicker: ['#8d7046', '#7a6242'], sacking: ['#a08e6c', '#8f8062'], strap: ['#4a3626'] },
    options: { hat: true, load: null },
    pieces: [
      ['stockings', { color: 'hose', from: 0.95 }], ['shoes', { buckle: null }], ['tunic', { hem: 0.6, pleats: 0.9 }], ['cravat', { knot: null, width: 0.02 }], ['hair', { style: 'short' }],
      ['hat', { if: 'hat', brim: 0.095, crown: 0.09, round: 1, flat: -0.12, wave: 0.6 }], ['cap', { if: { hat: false }, color: 'linen', slouch: 0.004, roll: false }],
      ['backbasket', { if: { load: 'basket' } }], ['sack', { if: { load: 'sack' } }],
    ],
  },
  'medieval-woman': {
    body: 'woman', dyes: 'wool', tint: ['gown'],
    colors: { gown: DYES.wool, linen: LINEN, apron: ['#cbc4b0', '#b9b19c'], stockings: ['#9d988a'], shoes: LEATHER, hair: HAIR, metal: PEWTER, belt: LEATHER, wicker: ['#94784c', '#806643'] },
    options: { apron: false, basket: false },
    pieces: [
      ['shoes', { buckle: null }], ['stockings', { from: 0.42 }], ['gown', { hem: 0.07, full: 0.86, sleeves: 'long', frill: null, folds: 12 }], ['apron', { if: 'apron', hem: 0.2, reach: 0.8 }],
      ['kerchief', { size: 0.4, knot: false }], ['hair', { style: 'up' }], ['veil'], ['armbasket', { if: 'basket' }],
    ],
  },
  'medieval-guard': {
    body: 'man', dyes: 'wool', tint: ['tunic'],
    colors: { tunic: ['#6d6650', '#7a6f58'], hose: ['#4a4038'], shoes: LEATHER, linen: LINEN, hood: ['#5e6062'], hat: ['#8b8d8f'], hair: HAIR, belt: LEATHER, metal: BRASS, pouch: LEATHER, wood: ['#5b4029'], iron: ['#83868a'] },
    options: { weapon: 'halberd' },
    pieces: [
      ['stockings', { color: 'hose', from: 0.95 }], ['shoes', { buckle: null }], ['tunic', { hem: 0.62, ease: 0.024, pleats: 0.4 }], ['hair', { style: 'short' }], ['hood', { tail: 0, size: 1, tight: true }],
      ['hat', { brim: 0.055, crown: 0.115, top: 0.8, round: 0.9, flat: -0.35, ease: 0.026, sit: 0.156 }], ['sword'],
      ['polearm', { if: { weapon: 'halberd' }, head: 'halberd' }], ['polearm', { if: { weapon: 'spear' }, head: 'spear' }], ['crossbow', { if: { weapon: 'crossbow' } }],
    ],
  },
  // A parish priest in a long gown and cap, or a friar in a grey or brown habit with cowl and cord.
  'medieval-cleric': {
    body: 'man', dyes: 'habits', tint: ['habit'],
    colors: { habit: DYES.habits, hose: ['#3a3431'], shoes: LEATHER, linen: LINEN, hat: ['#26242a', '#33262a'], hair: HAIR, rope: ['#c9bd9c', '#b8aa86'], belt: LEATHER, metal: PEWTER },
    options: { order: 'friar' },
    pieces: [
      ['stockings', { color: 'hose', from: 0.5 }], ['shoes', { buckle: null }],
      ['tunic', { if: { order: 'friar' }, color: 'habit', hem: 0.09, ease: 0.022, pleats: 1, belt: 'rope', sleeves: { ease: 0.030, gather: 0.002 } }],
      ['tunic', { if: { order: 'priest' }, color: 'habit', hem: 0.07, ease: 0.020, pleats: 1.2, belt: null, sleeves: { ease: 0.022, gather: 0.003, cuff: 'cuff', cuffColor: 'linen', cuffSize: 0.03, cuffWide: 0.004 } }],
      ['hair', { style: 'tonsure' }], ['hood', { if: { order: 'friar' }, color: 'habit', up: false }],
      ['kerchief', { if: { order: 'priest' }, color: 'habit', size: 0.55, knot: false }], ['cap', { if: { order: 'priest' }, slouch: 0.004, roll: false }],
    ],
  },
  'medieval-child': {
    body: 'child', dyes: 'wool', tint: ['tunic'],
    colors: { tunic: DYES.wool, hose: ['#5b4a3a', '#6a5c48'], shoes: LEATHER, linen: LINEN, hood: ['#5b3a30', '#46503f'], hair: HAIR, belt: LEATHER, metal: PEWTER },
    pieces: [['stockings', { color: 'hose', from: 0.95 }], ['shoes', { buckle: null }], ['tunic', { hem: 0.5 }], ['hair', { style: 'loose' }], ['hood', { up: false }]],
  },

  // ---------------------------------------------------------------- about 1640

  'baroque-cavalier': {
    body: 'man', dyes: 'rich', tint: ['doublet', 'breeches'],
    colors: {
      doublet: DYES.rich, breeches: DYES.rich, boots: ['#4a3626', '#33271f', '#6b5236'], linen: LINEN, cloak: ['#2e2b2a', '#5c2a28', '#33415c', '#4d3a33'], hat: ['#1f1d1c', '#4a4038'], plume: ['#d9d2c0', '#a5443a', '#4a6078'], hair: HAIR, metal: BRASS, belt: LEATHER, pouch: LEATHER, ribbon: ['#7a2f2a', '#3f5870'],
    },
    options: { cloak: true },
    pieces: [
      ['trousers', { color: 'breeches', hem: 0.46, wide: 0.012 }], ['boots', { top: 0.5, wide: 0.05 }], ['coat', { color: 'doublet', hem: 0.86, closed: true, open: [[0.86, -0.04], [1.47, -0.04]], collar: null, cuff: 'cuff', cuffColor: 'linen', cuffSize: 0.08, metal: 'metal', pockets: false }],
      ['fallingband', { wide: 0.75 }], ['cloak', { if: 'cloak', collar: false }], ['sword'], ['hair', { style: 'loose', volume: 1.5 }],
      ['hat', { brim: 0.115, crown: 0.10, top: 0.86, round: 0.35, flat: 0.12, wave: 1.2, ribbon: 'ribbon', tilt: [-0.08, 0.08] }], ['plume'],
    ],
  },
  'baroque-townsman': {
    body: 'man', dyes: 'sober', tint: ['doublet'],
    colors: { doublet: DYES.sober, breeches: ['#3a3633', '#51483d', '#5f5344'], stockings: ['#6d675c', '#8d8a80', '#4b4a48'], shoes: LEATHER, linen: LINEN, cloak: ['#2e2b2a', '#3d3833'], hat: ['#1f1d1c', '#3a332c'], hair: HAIR, metal: PEWTER, ribbon: ['#1d1b1b'] },
    options: { cloak: false },
    pieces: [
      ['stockings', { from: 0.52 }], ['shoes'], ['trousers', { color: 'breeches', hem: 0.47, wide: 0.03 }], ['coat', { color: 'doublet', hem: 0.82, closed: true, open: [[0.82, -0.04], [1.47, -0.04]], collar: null, cuff: null, metal: 'metal', pockets: false }],
      ['fallingband', { wide: 0.45 }], ['cloak', { if: 'cloak', collar: false }], ['hair', { style: 'loose' }], ['hat', { brim: 0.09, crown: 0.12, top: 0.84, round: 0.25, flat: 0.03, wave: 0.5, ribbon: 'ribbon' }],
    ],
  },
  'baroque-labourer': {
    body: 'man', dyes: 'plain', tint: ['jacket'], extends: 'baroque-townsman',
    colors: { jacket: DYES.plain, scarf: ['#c6bba2', '#8c7a4a'], sacking: ['#a08e6c', '#8f8062'], wicker: ['#8d7046', '#7a6242'], strap: ['#4a3626'] },
    options: { load: null },
    pieces: [
      ['stockings', { from: 0.52 }], ['shoes', { buckle: null }], ['trousers', { color: 'breeches', hem: 0.45, wide: 0.04 }], ['tunic', { color: 'jacket', hem: 0.78, belt: null }], ['cravat', { color: 'scarf', knot: 'plain' }], ['hair', { style: 'short' }],
      ['hat', { color: 'hat', brim: 0.075, crown: 0.095, top: 0.8, round: 1, flat: -0.15, wave: 1 }], ['backbasket', { if: { load: 'basket' } }], ['sack', { if: { load: 'sack' } }],
    ],
  },
  'baroque-woman': {
    body: 'woman', dyes: 'gowns', tint: ['bodice'],
    colors: { bodice: DYES.gowns, skirt: ['#4a4540', '#57493c', '#3d4448', '#6c6152'], apron: ['#cbc4b0', '#c0b8a2'], linen: LINEN, stockings: ['#9d988a'], shoes: LEATHER, hair: HAIR, metal: PEWTER, wicker: ['#94784c', '#806643'] },
    options: { apron: true, basket: false },
    pieces: [
      ['shoes', { buckle: null }], ['stockings', { from: 0.42 }], ['gown', { color: 'bodice', skirt: 'skirt', hem: 0.09, full: 0.95, sleeves: 'long', frill: null }], ['apron', { if: 'apron', hem: 0.2 }], ['kerchief', { size: 0.9, knot: false }],
      ['hair', { style: 'up' }], ['mobcap', { puff: 0.008, frill: 0.004 }], ['armbasket', { if: 'basket' }],
    ],
  },
  'baroque-pikeman': {
    body: 'man', dyes: 'sober', tint: ['doublet'], extends: 'baroque-townsman',
    colors: { doublet: ['#8a7550', '#7d6c4e'], hat: ['#77797c'], belt: LEATHER, pouch: LEATHER, metal: BRASS, wood: ['#6b4f33'], iron: ['#83868a'] },
    options: { weapon: 'pike' },
    pieces: [
      ['stockings', { from: 0.52 }], ['shoes'], ['trousers', { color: 'breeches', hem: 0.47, wide: 0.03 }], ['tunic', { color: 'doublet', hem: 0.72, ease: 0.018, pleats: 0.4 }], ['fallingband', { wide: 0.3 }], ['hair', { style: 'loose' }],
      ['hat', { brim: 0.055, crown: 0.12, top: 0.8, round: 0.9, flat: -0.05, ease: 0.02 }], ['sword'], ['polearm', { if: { weapon: 'pike' }, head: 'pike', length: 3.4 }], ['musket', { if: { weapon: 'musket' } }],
    ],
  },

  // ---------------------------------------------------------------- today

  'modern-man': {
    body: 'man', dyes: 'modern', tint: ['jacket'],
    colors: { jacket: DYES.modern, shirt: ['#e4e2dc', '#9aa3ab', '#30343a', '#a8574c'], trousers: ['#34435a', '#2a2c30', '#8a7d66', '#4d5a6e'], shoes: ['#e2e0da', '#2a2a2c', '#6b4f38'], linen: LINEN, hair: HAIR, pack: ['#23262b', '#5a3f32', '#3e5a4a'], metal: PEWTER },
    options: { pack: false, jacket: true },
    pieces: [
      ['shoes', { buckle: null }], ['trousers', { hem: 0.07, wide: 0.014 }], ['waistcoat', { if: 'jacket', color: 'shirt', hem: 0.93, metal: null }], ['shirt', { if: { jacket: false }, color: 'shirt', sleeves: false, hem: 0.9, ease: 0.009, flare: 0.022 }], ['sleeves', { if: { jacket: false }, color: 'shirt', to: 0.62, cuff: null, ease: 0.013 }], ['forearms', { if: { jacket: false }, from: 0.52 }],
      ['coat', { if: 'jacket', color: 'jacket', hem: 0.86, open: [[0.86, 0.2], [1.1, 0.12], [1.35, 0.16], [1.47, 0.42]], cuff: null, metal: null, pockets: false, pleats: 0.3 }], ['hair', { style: 'short', volume: 0.6 }], ['backpack', { if: 'pack' }],
    ],
  },
  'modern-woman': {
    body: 'woman', dyes: 'modern', tint: ['jacket'],
    colors: { jacket: DYES.modern, shirt: ['#e4e2dc', '#c9a9a0', '#30343a', '#8fa3a8'], trousers: ['#34435a', '#1f2126', '#5b6b80', '#cfc8ba'], shoes: ['#e2e0da', '#2a2a2c', '#8a5a44'], linen: LINEN, hair: HAIR, pack: ['#23262b', '#7a4a3c', '#47586a'], metal: PEWTER },
    options: { pack: false, jacket: true },
    pieces: [
      ['shoes', { buckle: null }], ['trousers', { hem: 0.08, wide: 0.010 }], ['waistcoat', { if: 'jacket', color: 'shirt', hem: 0.93, metal: null }], ['shirt', { if: { jacket: false }, color: 'shirt', sleeves: false, hem: 0.9, ease: 0.008, flare: 0.022 }], ['sleeves', { if: { jacket: false }, color: 'shirt', to: 0.5, cuff: null, ease: 0.011 }], ['forearms', { if: { jacket: false }, from: 0.42 }],
      ['coat', { if: 'jacket', color: 'jacket', hem: 0.72, open: [[0.72, 0.35], [1.1, 0.16], [1.35, 0.18], [1.47, 0.42]], cuff: null, metal: null, pockets: false, pleats: 0.3 }], ['hair', { style: 'loose', volume: 1.4 }], ['backpack', { if: 'pack', size: 0.85 }],
    ],
  },
  'modern-child': {
    body: 'child', dyes: 'modern', tint: ['jacket'], extends: 'modern-man',
    colors: { jacket: ['#a8433a', '#3f6a8a', '#c29a3c', '#4f7a56'] },
    pieces: [
      ['shoes', { buckle: null }], ['trousers', { hem: 0.09, wide: 0.014 }], ['waistcoat', { color: 'shirt', hem: 0.93, metal: null }],
      ['coat', { color: 'jacket', hem: 0.84, open: [[0.84, 0.14], [1.35, 0.12], [1.47, 0.42]], cuff: null, metal: null, pockets: false, pleats: 0.3 }], ['hair', { style: 'loose' }], ['backpack', { if: 'pack' }],
    ],
  },
};

/** Names of the costumes by time. */
export const ERAS = {
  1400: Object.keys(COSTUMES).filter((n) => n.startsWith('medieval-')),
  1640: Object.keys(COSTUMES).filter((n) => n.startsWith('baroque-')),
  1780: ['gentleman', 'labourer', 'sailor', 'soldier', 'carrier', 'townswoman', 'maid', 'boy', 'girl'],
  today: Object.keys(COSTUMES).filter((n) => n.startsWith('modern-')),
};
