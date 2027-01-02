// Original tile art in a flat "puzzle book" style: terrain patterns (CSS backgrounds) and object icons (inline SVG).
// Every object type maps to a drawn icon; words are only shown when a puzzle explicitly labels an object.

import { BOOK_ICONS, BOOK_TINTS } from './book-icons.js';
import { hasItems, itemsSvg } from './table-items.js';

const svgUrl = (svg) => `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
const P = (w, h, body) => `<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}'>${body}</svg>`;

// ---------------------------------------------------------------- terrain
// Every terrain kind is a texture drawn in shades of one colour. The colour has a sensible default per kind,
// and a puzzle can set its own per terrain letter ("terrainColors"), so the board looks like the page in the book
// (cream bricks in one room, purple bricks in the next, red planks in a saloon…).
const hex2rgb = (h) => { const m = /^#?([0-9a-f]{6})$/i.exec(h || ''); if (!m) return null; const n = parseInt(m[1], 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
const rgb2hex = (r, g, b) => '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
// mix a colour with black (amt < 0) or white (amt > 0)
function shade(hex, amt) {
  const c = hex2rgb(hex) || [200, 200, 200];
  const t = amt < 0 ? 0 : 255;
  const a = Math.abs(amt);
  return rgb2hex(...c.map((v) => v + (t - v) * a));
}
export const isColor = (v) => !!hex2rgb(v);

// Drawings shared by several grounds, after the puzzle books (40×40, the same on every square, as in the books).
const STONES = 'M-3 0.7Q-3 -3 7.3 -3Q17.5 -3 17.4 2.2Q17.3 7.5 13.4 9.2Q9.5 10.9 3.3 7.7Q-3 4.4 -3 0.7zM18.9 2.3Q19 -3 31 -3Q43 -3 43 -0.6Q43 1.9 34.7 7.7Q26.4 13.5 22.6 10.5Q18.8 7.6 18.9 2.3zM-0.5 22.4Q-3 22.4 -3 14.2Q-3 6.1 2.8 9.1Q8.5 12.1 7 16Q5.4 19.9 3.6 21.1Q1.9 22.4 -0.5 22.4zM15.4 20Q7.1 19.6 8.6 16Q10.1 12.3 14 10.6Q18 8.9 21.8 11.8Q25.7 14.8 25.9 15.9Q26.1 16.9 24.9 18.7Q23.6 20.4 15.4 20zM35.1 9.2Q43 3.7 43 12.1Q43 20.5 35.3 18.5Q27.5 16.5 27.4 15.6Q27.2 14.7 35.1 9.2zM17.7 30.1Q12.1 32.1 7.7 27.7Q3.3 23.2 4.8 22.2Q6.2 21.1 14.7 21.5Q23.3 21.9 23.2 25Q23.2 28.2 17.7 30.1zM35.1 20Q43 22 43 24.6Q43 27.2 36.8 29.7Q30.7 32.1 27.7 30.2Q24.7 28.3 24.7 24.8Q24.8 21.4 26 19.7Q27.2 18 35.1 20zM9.7 38.1Q8.4 43 2.7 43Q-3 43 -3 33.4Q-3 23.9 -0.6 23.9Q1.8 23.9 6.4 28.5Q11 33.2 9.7 38.1zM30.1 38.2Q30.3 43 20.1 43Q9.9 43 11.2 38.3Q12.5 33.6 18.2 31.5Q23.9 29.5 26.9 31.5Q29.9 33.4 30.1 38.2zM37.2 31.1Q43 28.8 43 35.9Q43 43 37.4 43Q31.8 43 31.6 38.2Q31.4 33.5 37.2 31.1z'; // flat irregular stones
const PEBBLES = 'M0 5.3Q0 3.4 0 2Q0 0.7 1.4 1.4Q2.7 2.1 3.1 3.2Q3.4 4.3 1.7 5.8Q0 7.2 0 5.3zM4.3 3.1Q3.9 2 5.5 1Q7.1 0 9.7 0.5Q12.3 0.9 11.4 3.4Q10.4 5.9 9.5 6.7Q8.6 7.5 6.6 5.8Q4.7 4.2 4.3 3.1zM12.4 3.5Q13.3 1 15.1 0.5Q16.9 0 18.2 3.2Q19.5 6.4 18.6 7Q17.6 7.5 14.5 6.8Q11.4 6 12.4 3.5zM19.9 3.4Q19.4 0.2 22.6 0.2Q25.9 0.2 26.8 1Q27.7 1.9 27.7 3.7Q27.6 5.4 26.1 6.9Q24.6 8.4 22.5 7.4Q20.5 6.5 19.9 3.4zM28.8 3.7Q28.8 1.8 31.3 0.9Q33.7 0 35.2 0.9Q36.7 1.7 36.7 3.5Q36.6 5.2 35.4 6.7Q34.2 8.1 31.5 6.8Q28.8 5.5 28.8 3.7zM37.8 3.5Q37.8 1.7 38.9 0.9Q40 0.2 40 1.4Q40 2.6 40 4.2Q40 5.8 38.9 5.6Q37.8 5.3 37.8 3.5zM0.9 10.4Q0.2 8.1 2.1 6.5Q4.1 5 6.1 6.6Q8.1 8.3 8 9.4Q7.8 10.6 6.3 12Q4.8 13.3 3.2 13.1Q1.7 12.8 0.9 10.4zM9.2 9.5Q9.3 8.4 10.2 7.6Q11.1 6.9 14.2 7.6Q17.2 8.3 16.6 10.2Q16.1 12.1 14.1 12.4Q12.2 12.7 10.6 11.6Q9 10.6 9.2 9.5zM17.7 10.4Q18.3 8.5 19.2 8Q20.1 7.4 22 8.4Q24 9.3 24.1 10.4Q24.2 11.5 22.3 13.6Q20.4 15.7 18.8 14Q17.2 12.2 17.7 10.4zM25.3 10.4Q25.2 9.2 26.8 7.8Q28.3 6.3 31.1 7.6Q33.8 8.9 34.1 10.9Q34.5 12.9 31.8 13.5Q29.1 14.2 27.2 12.9Q25.4 11.5 25.3 10.4zM35.2 10.9Q34.9 9 36.1 7.6Q37.3 6.1 38.6 7Q40 8 40 10.3Q40 12.6 38.5 13.3Q36.9 14 36.2 13.4Q35.5 12.7 35.2 10.9zM0 18.8Q0 15.9 0.6 14.9Q1.1 13.9 2.7 14.1Q4.3 14.3 4.6 16.5Q5 18.7 2.5 20.2Q0 21.7 0 18.8zM5.7 16.4Q5.3 14.3 6.9 12.8Q8.5 11.4 10.1 12.5Q11.7 13.7 12.3 16.6Q12.9 19.5 10.5 20.1Q8.1 20.8 7.1 19.7Q6.1 18.5 5.7 16.4zM13.2 16.5Q12.6 13.7 14.6 13.4Q16.6 13.1 18.2 14.7Q19.8 16.4 18.3 18.5Q16.9 20.6 15.4 20Q13.9 19.4 13.2 16.5zM23.3 18.1Q21 16.4 22.9 14.3Q24.8 12.3 26.6 13.7Q28.5 15.1 28.1 16.7Q27.8 18.4 26.7 19.1Q25.6 19.8 23.3 18.1zM29.2 16.8Q29.6 15.1 32.2 14.4Q34.8 13.7 35.5 14.4Q36.2 15 36.4 17.1Q36.5 19.2 35.2 20.6Q33.9 21.9 31.4 20.2Q28.9 18.6 29.2 16.8zM37.4 17.1Q37.3 14.9 38.6 14.3Q40 13.6 40 14.5Q40 15.4 40 17.4Q40 19.3 38.8 19.3Q37.6 19.3 37.4 17.1zM0 23.5Q0 22.4 2.7 20.9Q5.3 19.5 6.4 20.6Q7.4 21.6 7.2 23.2Q6.9 24.8 4.9 26Q3 27.2 1.5 25.9Q0 24.6 0 23.5zM8.3 23.3Q8.6 21.7 10.9 21Q13.3 20.4 14.8 21Q16.4 21.5 16.7 22.9Q17 24.2 14.5 26.4Q12 28.5 10 26.7Q8.1 24.9 8.3 23.3zM17.8 22.7Q17.5 21.4 18.9 19.9Q20.4 18.3 22.8 19.5Q25.2 20.6 25.3 22.7Q25.3 24.8 23.1 25.7Q21 26.5 19.6 25.3Q18.1 24.1 17.8 22.7zM26.3 22.7Q26.3 20.7 27.4 20Q28.4 19.3 30.9 20.9Q33.4 22.5 31 24.2Q28.6 25.8 27.5 25.3Q26.3 24.8 26.3 22.7zM35.5 25.4Q34.6 22.7 35.8 21.5Q37.1 20.2 38.5 21.1Q40 21.9 40 24.1Q40 26.2 38.2 27.1Q36.4 28 35.5 25.4zM0 29.8Q0 27 1.2 27.6Q2.4 28.1 2.4 29.8Q2.4 31.5 1.5 32.9Q0.6 34.3 0.3 33.4Q0 32.5 0 29.8zM3.5 29.8Q3.5 28 5.5 26.9Q7.5 25.7 9.4 27.4Q11.3 29.2 9.8 30.7Q8.4 32.2 5.9 31.9Q3.5 31.5 3.5 29.8zM14.2 31.7Q12.5 29.2 15 27.1Q17.4 25 18.9 26.2Q20.4 27.4 20.5 29.5Q20.6 31.6 18.2 32.9Q15.8 34.3 14.2 31.7zM21.6 29.5Q21.5 27.4 23.6 26.6Q25.7 25.7 26.9 26.3Q28 26.8 28.3 29.2Q28.5 31.7 26.9 32.9Q25.3 34 23.5 32.8Q21.7 31.6 21.6 29.5zM29.3 29.2Q29 26.7 31.3 25.7Q33.5 24.6 34.6 26.7Q35.6 28.7 35.4 30.2Q35.2 31.6 32.4 31.6Q29.6 31.7 29.3 29.2zM36.6 30.3Q36.8 28.8 38.4 28Q40 27.2 40 28.2Q40 29.3 40 30.3Q40 31.4 38.1 31.6Q36.3 31.9 36.6 30.3zM1.6 36.4Q1.3 35.1 2.2 33.7Q3.2 32.4 5.6 32.8Q8.1 33.2 7.9 36.4Q7.7 39.5 6.6 39.5Q5.4 39.5 3.7 38.6Q1.9 37.7 1.6 36.4zM8.8 36.4Q9 33.3 10.4 32.4Q11.9 31.5 13.5 33.3Q15.1 35.1 15 36Q14.8 36.9 13 38.4Q11.2 40 9.9 39.7Q8.6 39.5 8.8 36.4zM16.2 36Q16.3 35 18.7 33.8Q21.1 32.5 22.9 33.7Q24.8 34.9 24.9 36.4Q25 37.9 23.1 39Q21.2 40 18.6 38.5Q16 37 16.2 36zM26 36.3Q25.9 34.8 27.6 33.7Q29.2 32.6 31.7 33Q34.3 33.5 34.5 35.4Q34.7 37.3 32 38.7Q29.3 40 27.7 38.9Q26.1 37.8 26 36.3zM35.6 35.4Q35.3 33.5 37.6 33.4Q40 33.3 40 36Q40 38.7 38.9 38.8Q37.7 38.9 36.8 38.1Q35.9 37.2 35.6 35.4zM14.7 40Q11.5 40 13.5 38.8Q15.5 37.6 18.2 38.8Q20.8 40 19.4 40Q17.9 40 14.7 40zM31.2 40Q29.7 40 32.4 39.1Q35.2 38.1 36.2 39.1Q37.3 40 35 40Q32.7 40 31.2 40z'; // the same, smaller
const gaps = (cells, a) => `<path d='M0 0h40v40H0z${cells}' fill-rule='evenodd' fill='${a}'/>`; // the lines between them
const blobs = (a) => `<path d='M0 0h40v40H0z' fill='#fff' opacity='.4'/><path d='${STONES}' fill='${a}' opacity='.75'/>`; // water, lava
const strokes = (d, a, w) => `<path d='${d}' fill='none' stroke='${a}' stroke-width='${w}' stroke-linecap='round'/>`;
const WAVES = 'M-3 11Q2 9 2 4T7 -4M-10 31Q-4 27 -3 20T4 9M6 5Q12 2 13 -5T20 -15M-0 25Q5 22 5 15T11 6M14 2Q19 0 19 -6T24 -14M-0 33Q5 30 5 25T10 17M12 13Q18 10 19 2T27 -9M-1 43Q5 39 5 33T12 22M15 18Q21 15 21 8T28 -2M-1 50Q5 48 5 42T10 34M12 30Q18 27 19 21T25 11M27 7Q33 4 34 -3T40 -13M10 43Q16 39 17 32T24 21M27 17Q31 15 31 10T36 3M14 45Q20 42 20 36T26 27M28 23Q33 21 33 15T38 8M15 52Q22 48 23 41T30 30M32 26Q38 22 39 15T46 4M23 49Q29 45 30 38T37 27M32 43Q38 40 38 34T44 25M35 48Q40 46 40 40T45 33';
const RIPPLES = 'M-2 3Q3 1 7 3T15 3M18 3Q21 1 23 3T29 3M-1 8Q3 10 5 8T11 8M14 7Q17 9 20 7T25 7M28 8Q31 6 33 8T38 8M1 12Q4 10 6 12T11 12M14 12Q18 14 21 12T28 12M0 16Q3 18 5 16T10 16M13 16Q17 14 19 16T25 16M28 16Q31 18 33 16T39 16M0 20Q3 22 5 20T9 20M12 21Q16 19 18 21T24 21M27 21Q31 23 34 21T41 21M1 24Q4 26 6 24T12 24M15 25Q19 27 22 25T30 25M2 29Q6 31 9 29T15 29M18 29Q21 27 23 29T28 29M-1 34Q3 32 5 34T10 34M13 34Q16 36 18 34T22 34M25 34Q30 36 32 34T39 34M1 38Q4 40 6 38T11 38M14 39Q18 37 20 39T27 39';
const SPRIGS = 'M18 22l3 -1M18 22l0 3M34 19l-1 -4M34 19l3 0M34 19l-1 2M9 20l2 3M9 20l-3 1M24 30l-3 1M24 30l0 -3M24 30l2 1M6 13l-3 -3M6 13l3 -1M6 31l3 -2M6 31l1 3M6 31l-3 -0M27 4l-3 3M27 4l-1 -3M36 36l-3 -2M36 36l2 -2M36 36l1 2M8 4l3 -2M8 4l1 3M19 12l1 -3M19 12l2 2M19 12l-2 1M32 27l3 -1M32 27l0 3M29 12l-4 1M29 12l0 -3M29 12l2 1M13 33l-2 -3M13 33l3 -1M18 5l1 3M18 5l-3 -0M18 5l1 -2M27 20l-1 -4M27 20l3 0M34 6l1 -3M34 6l2 2M34 6l-2 1';
const BLADES = 'M3 6l1 -3M10 6l2 -4M16 6l1 -4M23 5l2 -4M30 5l1 -3M37 5l1 -3M6 11l1 -4M12 11l2 -4M20 11l2 -3M26 11l2 -4M33 11l1 -4M39 11l2 -3M3 16l2 -4M10 16l2 -3M16 16l1 -3M23 16l2 -3M29 17l1 -4M36 17l2 -4M5 22l2 -4M13 22l2 -4M18 22l1 -4M25 22l1 -3M32 21l2 -4M39 21l2 -4M2 27l1 -4M10 27l2 -3M16 27l2 -3M23 28l2 -3M29 28l2 -3M35 27l2 -3M6 32l1 -3M13 32l1 -3M20 32l1 -4M26 32l2 -3M32 33l1 -3M38 33l2 -3M3 38l2 -3M10 38l1 -3M17 38l2 -4M22 37l1 -3M30 39l2 -3M36 37l2 -4';

// texture(d, l): d = darker line colour, l = lighter highlight colour; 40×40, stretched over the square
const T = {
  grass: (d) => strokes(SPRIGS, d, 1.5),
  garden: (d, l) => T.grass(d) + `<g fill='${l}'><circle cx='20' cy='10' r='2.2'/><circle cx='7' cy='30' r='2'/><circle cx='34' cy='20' r='2'/></g><g fill='#f3d36b'><circle cx='20' cy='10' r='.9'/><circle cx='7' cy='30' r='.8'/><circle cx='34' cy='20' r='.8'/></g>`,
  field: (d) => strokes(BLADES, d, 1.5),
  sand: (d) => `<g opacity='.6'>${strokes(WAVES, d, 1.7)}</g>`,
  dirt: (d) => `<g fill='${d}'><circle cx='8' cy='9' r='1.5'/><circle cx='28' cy='15' r='1.3'/><circle cx='17' cy='29' r='1.7'/><circle cx='34' cy='34' r='1.1'/></g>`,
  mud: (d) => `<g fill='${d}'><ellipse cx='11' cy='11' rx='7' ry='3.5'/><ellipse cx='29' cy='27' rx='8' ry='4'/><ellipse cx='9' cy='33' rx='4' ry='2'/></g>`,
  gravel: (d, l) => `<g fill='${d}'><circle cx='6' cy='6' r='2'/><circle cx='19' cy='9' r='1.6'/><circle cx='33' cy='5' r='2.2'/><circle cx='11' cy='20' r='1.8'/><circle cx='27' cy='18' r='2'/><circle cx='36' cy='28' r='1.6'/><circle cx='6' cy='33' r='2.1'/><circle cx='20' cy='31' r='1.7'/></g><g fill='${l}'><circle cx='14' cy='3' r='1.2'/><circle cx='24' cy='26' r='1.3'/><circle cx='31' cy='37' r='1.1'/></g>`,
  ash: (d) => `<g fill='${d}'><circle cx='7' cy='7' r='1.3'/><circle cx='25' cy='11' r='1'/><circle cx='15' cy='22' r='1.4'/><circle cx='33' cy='25' r='1.2'/><circle cx='9' cy='33' r='1'/><circle cx='26' cy='35' r='1.3'/></g>`,
  water: (d) => blobs(d),
  marsh: (d, l) => strokes(RIPPLES, l, 1.4) + `<g stroke='${d}' stroke-width='1.5' stroke-linecap='round'><path d='M30 13v-8M33 13v-6M27 13v-5'/><path d='M10 28v-7M13 28v-5'/></g>`,
  ice: (d, l) => `<g stroke='${l}' stroke-width='2' stroke-linecap='round'><path d='M6 30l10-10M24 14l8-8'/></g><g stroke='${d}' stroke-width='1' stroke-linecap='round' fill='none'><path d='M3 12l7 4 3 8M28 30l6-3'/></g>`,
  snow: (d) => `<g opacity='.6'>${strokes(WAVES, d, 1.7)}</g>`,
  lava: (d) => blobs(d),
  planks: (d) => `<g stroke='${d}' stroke-width='1.4'><path d='M10 0v40M20 0v40M30 0v40'/><path d='M0 14h10M10 30h10M20 8h10M30 24h10'/></g>`,
  deck: (d) => `<g stroke='${d}' stroke-width='1.4'><path d='M0 10h40M0 20h40M0 30h40'/><path d='M13 0v10M29 10v10M9 20v10M25 30v10'/></g>`,
  brick: (d) => `<g stroke='${d}' stroke-width='1.3' fill='none'><path d='M0 10h40M0 20h40M0 30h40'/><path d='M10 0v10M30 0v10M0 10v10M20 10v10M10 20v10M30 20v10M0 30v10M20 30v10'/></g>`,
  stone: (d) => `<g fill='none' stroke='${d}' stroke-width='1.4'><path d='M0 13h40M0 27h40M12 0v13M30 13v14M18 27v13'/></g>`,
  cobbles: (d) => gaps(STONES, d),
  tiles: (d) => `<rect width='20' height='20' fill='${d}' opacity='.35'/><rect x='20' y='20' width='20' height='20' fill='${d}' opacity='.35'/>`,
  marble: (d, l) => `<g fill='none' stroke='${d}' stroke-width='.9' opacity='.8'><path d='M0 20h40M20 0v40'/><path d='M3 6q6 4 9 12M25 4q4 7 12 9M6 26q5 3 7 11M24 30q6-2 13 3'/></g><g stroke='${l}' stroke-width='1.2' fill='none'><path d='M30 22q-3 6-1 14'/></g>`,
  carpet: (d) => rugBorder(d, () => false),
  rock: (d) => gaps(STONES, d),
  cave: (d) => gaps(STONES, d),
  track: (d) => `<path d='M10 5v30M30 5v30' stroke='${d}' stroke-width='7'/><path d='M0 5h40M0 35h40' stroke='#4a4444' stroke-width='4'/><path d='M0 5h40M0 35h40' stroke='#a9a5a2' stroke-width='1.8'/>`,
  stairs: (d, l) => `<g fill='${d}'><rect y='8' width='40' height='3'/><rect y='18' width='40' height='3'/><rect y='28' width='40' height='3'/><rect y='38' width='40' height='2'/></g><g fill='${l}'><rect y='0' width='40' height='2'/><rect y='11' width='40' height='2'/><rect y='21' width='40' height='2'/><rect y='31' width='40' height='2'/></g>`,
};

// kind → texture, default colour and names. The order is the order in the editor.
const TERRAINS = {
  floor: { tex: 'planks', color: '#d9b98c', nl: 'Houten vloer (planken)', en: 'Wooden floor (planks)' },
  brick: { tex: 'brick', color: '#e6d8b8', nl: 'Bakstenen vloer', en: 'Brick floor' },
  stone: { tex: 'stone', color: '#c9c7c1', nl: 'Stenen platen', en: 'Stone slabs' },
  cobbles: { tex: 'cobbles', color: '#cfc6b6', nl: 'Kinderkopjes (keien)', en: 'Cobblestones' },
  tiles: { tex: 'tiles', color: '#f0ece4', nl: 'Tegels', en: 'Tiles' },
  marble: { tex: 'marble', color: '#ece8e0', nl: 'Marmer', en: 'Marble' },
  carpet: { tex: 'carpet', color: '#d9917e', nl: 'Tapijt', en: 'Carpet' },
  stairs: { tex: 'stairs', color: '#cdb594', nl: 'Trap', en: 'Stairs' },
  boat: { tex: 'deck', color: '#e8cf9f', nl: 'Scheepsdek', en: 'Ship deck' },
  grass: { tex: 'grass', color: '#b5d38a', nl: 'Gras', en: 'Grass' },
  garden: { tex: 'garden', color: '#b9d68f', nl: 'Tuin (gras met bloemen)', en: 'Garden' },
  prairie: { tex: 'grass', color: '#f1e6b8', nl: 'Prairie / steppe', en: 'Prairie / steppe' },
  field: { tex: 'field', color: '#e9d48e', nl: 'Akker / veld met gewas', en: 'Crop field' },
  marsh: { tex: 'marsh', color: '#a9c9b2', nl: 'Moeras', en: 'Marsh' },
  sand: { tex: 'sand', color: '#f1dca0', nl: 'Zand', en: 'Sand' },
  dirt: { tex: 'dirt', color: '#e2b08c', nl: 'Aarde', en: 'Dirt' },
  mud: { tex: 'mud', color: '#b89474', nl: 'Modder', en: 'Mud' },
  path: { tex: 'gravel', color: '#d8d2c4', nl: 'Pad / grind', en: 'Path / gravel' },
  track: { tex: 'track', color: '#c9b08e', nl: 'Spoorrails', en: 'Railway track' },
  rock: { tex: 'rock', color: '#b9ada0', nl: 'Rots', en: 'Rock' },
  cave: { tex: 'cave', color: '#a99c8e', nl: 'Grotbodem', en: 'Cave floor' },
  water: { tex: 'water', color: '#a9c6e0', nl: 'Water', en: 'Water' },
  ice: { tex: 'ice', color: '#d8ecf4', nl: 'IJs', en: 'Ice' },
  snow: { tex: 'snow', color: '#f4f7fa', nl: 'Sneeuw', en: 'Snow' },
  lava: { tex: 'lava', color: '#e06a2c', nl: 'Lava', en: 'Lava' },
  ash: { tex: 'ash', color: '#a7a19b', nl: 'As', en: 'Ash' },
};

const TERRAIN_ALIAS = {
  wood: 'floor', planks: 'floor', vloer: 'floor', hout: 'floor', parquet: 'floor', planken: 'floor',
  bricks: 'brick', baksteen: 'brick', bakstenen: 'brick', wall: 'brick',
  sea: 'water', zee: 'water', ocean: 'water', oceaan: 'water', lake: 'water', meer: 'water', river: 'water', rivier: 'water', pool: 'water',
  kitchen: 'tiles', tegels: 'tiles', tile: 'tiles', bathroom: 'tiles', marmer: 'marble',
  deck: 'boat', ship: 'boat', schip: 'boat', boot: 'boat', dek: 'boat',
  gras: 'grass', lawn: 'grass', meadow: 'grass', weide: 'grass',
  tuin: 'garden', flowers: 'garden', bloemen: 'garden',
  akker: 'field', crops: 'field', wheat: 'field', graan: 'field', papyrus: 'field',
  plain: 'prairie', plains: 'prairie', vlakte: 'prairie', steppe: 'prairie', savanna: 'prairie', hay: 'prairie',
  swamp: 'marsh', moeras: 'marsh', bog: 'marsh',
  zand: 'sand', beach: 'sand', strand: 'sand', desert: 'sand', woestijn: 'sand',
  aarde: 'dirt', earth: 'dirt', soil: 'dirt', clay: 'dirt', modder: 'mud',
  pad: 'path', road: 'path', weg: 'path', street: 'path', straat: 'path', gravel: 'path', grind: 'path',
  rails: 'track', railway: 'track', spoor: 'track',
  cobble: 'cobbles', keien: 'cobbles', steen: 'stone', paving: 'stone',
  cliff: 'rock', rots: 'rock', mountain: 'rock', berg: 'rock', grot: 'cave', cavern: 'cave',
  trap: 'stairs', steps: 'stairs',
  sneeuw: 'snow', ijs: 'ice', as: 'ash',
};
export const terrainKind = (terrain) => {
  const key = String(terrain || 'floor').toLowerCase().trim();
  return TERRAINS[key] ? key : TERRAIN_ALIAS[key] || null;
};
export const terrainLabel = (terrain, lang = 'nl') => {
  const k = terrainKind(terrain);
  return k ? TERRAINS[k][lang] || TERRAINS[k].nl : String(terrain);
};
export const terrainDefaultColor = (terrain) => TERRAINS[terrainKind(terrain)]?.color || null;

const TERRAIN_COLORS = ['#c7d9a7', '#e8c9d8', '#cfd8ee', '#f2e2b8', '#d7cbe8', '#c9e6e0', '#f0cfb8'];

// Floor patterns a puzzle can choose per terrain letter ("terrainLooks"), whatever the kind of ground: only the
// drawing changes, never what the clues mean. a = the second colour, drawn on the ground's own colour.
const squares = (n, a) => {
  const w = 40 / n;
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if ((r + c) % 2 === 0) d += `M${c * w} ${r * w}h${w}v${w}h${-w}z`;
  return `<path d='${d}' fill='${a}'/>`;
};
const spread = (step, shape) => { // a small shape on every crossing of the tiles, also half over the square's edges
  let d = '';
  for (let y = 0; y <= 40; y += step) for (let x = 0; x <= 40; x += step) d += shape(x, y);
  return d;
};
const PATTERNS = {
  plain: () => '',
  tiles: (a) => squares(2, a),
  checks: (a) => squares(4, a),
  diamond: (a) => `<path d='M20 0L40 20L20 40L0 20z' fill='${a}'/>`,
  dots: (a) => `<path d='M20 0v40M0 20h40' stroke='${a}' stroke-width='.6'/><path d='${spread(20, (x, y) => `M${x} ${y - 3}l3 3l-3 3l-3 -3z`)}' fill='${a}'/>`,
  slabs: (a) => `<rect x='2.5' y='2.5' width='35' height='35' fill='none' stroke='${a}' stroke-width='1.6'/>`,
  parquet: (a) => `<path d='M0 5h20M0 10h20M0 15h20M20 25h20M20 30h20M20 35h20M25 0v20M30 0v20M35 0v20M5 20v20M10 20v20M15 20v20M20 0v40M0 20h40' stroke='${a}' stroke-width='.9' fill='none'/>`,
  lattice: (a) => `<path d='M0 0L40 40M20 0L40 20M0 20L20 40M40 0L0 40M20 0L0 20M40 20L20 40' stroke='${a}' stroke-width='3' fill='none'/>`,
  asphalt: (a) => `<g fill='${a}'><path d='M4 6l3-1 1 2-3 2zM15 3l2 1-1 3-2-1zM27 7l3 0 0 2-3 1zM36 3l2 2-2 1zM9 15l2-1 2 2-3 1zM21 14l3 1-1 2-3 0zM33 16l2-1 1 3-2 0zM3 24l2 0 1 3-3 0zM15 25l3-1 0 3-2 0zM27 24l2 1-1 3-2-1zM37 27l2-1 0 3-2 0zM8 34l3-1 0 2-2 1zM20 35l2-2 2 2-2 1zM31 34l3 0-1 3-2-1z'/></g>`,
  planks: (a) => T.planks(a),
  brick: (a) => `<path d='M10 0v40M20 0v40M30 0v40M0 0v40M0 12h10M0 32h10M10 4h10M10 22h10M20 12h10M20 32h10M30 4h10M30 22h10' stroke='${a}' stroke-width='1' fill='none'/>`,
  stonewall: (a) => `<g fill='none' stroke='${a}' stroke-width='1.2' stroke-linecap='round'><path d='M0 10q10 1 20 0t20 0M0 20q10-1.2 20 0t20 0M0 30q10 1 20 0t20 0'/><path d='M14 0l-1 10M34 0v10M5 10v10M25 10l1 10M15 20v10M36 20l-1 10M7 30v10M27 30l-1 10'/></g>`,
  grass: (a) => T.grass(a),
  water: (a) => blobs(a),
  rock: (a) => T.rock(a),
  snow: (a) => T.snow(a),
  field: (a) => T.field(a),
  bricks: (a) => T.brick(a),
  blocks: (a) => `<path d='M0 20h40M11 0v20M31 20v20' stroke='${a}' stroke-width='1.3' fill='none'/>`,
  stones: (a) => gaps(STONES, a),
  pebbles: (a) => `<g opacity='.75'>${gaps(PEBBLES, a)}</g>`,
  waves: (a) => T.sand(a),
  ripples: (a) => strokes(RIPPLES, a, 1.6),
  trellis: (a) => `<path d='M0 0L40 40M20 0L40 20M0 20L20 40M40 0L0 40M20 0L0 20M40 20L20 40' stroke='${a}' stroke-width='1.1' fill='none'/>`,
  gleam: () => `<path d='M-2 27Q15 20 27-2h7Q21 25-2 34zM12 42Q30 34 42 14v5Q33 36 19 42z' fill='#fff' opacity='.4'/>`,
  spots: (a) => `<g fill='${a}'><circle cx='7' cy='8' r='2.4'/><circle cx='22' cy='5' r='2'/><circle cx='34' cy='13' r='2.4'/><circle cx='14' cy='20' r='2'/><circle cx='27' cy='24' r='2.4'/><circle cx='6' cy='32' r='2.2'/><circle cx='19' cy='35' r='2.4'/><circle cx='35' cy='35' r='2'/></g>`,
  patches: (a) => `<path d='M0 0h13q3 5-1 8t-5 6-7 1zM22 9q5-4 8 0t7 2-1 8-9 2-7-3 2-9zM5 25q6-3 9 1t6 5-3 8H4q-4-6 1-14zM30 30q5-3 10 0v10H28q-2-6 2-10z' fill='${a}'/>`,
};

// A rug is one piece, however many squares it covers: a double border runs along its outer edge only.
// `same(dr, dc)`: does the square there belong to the same rug?
function rugBorder(a, same) {
  const line = (k, w) => {
    const [t, r, b, l] = [same(-1, 0), same(0, 1), same(1, 0), same(0, -1)];
    const e = 40 - k;
    let d = '';
    if (!t) d += `M${l ? 0 : k} ${k}H${r ? 40 : e}`;
    if (!b) d += `M${l ? 0 : k} ${e}H${r ? 40 : e}`;
    if (!l) d += `M${k} ${t ? 0 : k}V${b ? 40 : e}`;
    if (!r) d += `M${e} ${t ? 0 : k}V${b ? 40 : e}`;
    // inner corners (an L-shaped rug): the border turns in the corner of this square
    if (t && l && !same(-1, -1)) d += `M${k} 0V${k}H0`;
    if (t && r && !same(-1, 1)) d += `M${e} 0V${k}H40`;
    if (b && l && !same(1, -1)) d += `M${k} 40V${e}H0`;
    if (b && r && !same(1, 1)) d += `M${e} 40V${e}H40`;
    return d && `<path d='${d}' fill='none' stroke='${a}' stroke-width='${w}' stroke-linecap='square'/>`;
  };
  return line(2.4, 1.8) + line(6.4, 1);
}

// look: { pattern, color2 } of this terrain letter; same: which neighbours are the same rug (none = a loose square)
export function terrainArt(terrain, color, look, same) {
  const kind = terrainKind(terrain);
  const def = kind && TERRAINS[kind];
  let bg = isColor(color) ? color : def?.color;
  if (!bg) {
    // unknown terrain: stable pastel colour derived from the name
    let h = 0;
    for (const ch of String(terrain)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    bg = TERRAIN_COLORS[h % TERRAIN_COLORS.length];
  }
  const second = isColor(look?.color2) ? look.color2 : null;
  let art = null;
  if (PATTERNS[look?.pattern]) art = PATTERNS[look.pattern](second || shade(bg, -0.16));
  else if (kind === 'carpet') art = rugBorder(second || shade(bg, -0.3), same || (() => false));
  else if (def) art = T[def.tex](second || shade(bg, -0.16), shade(bg, 0.45));
  return { bg, art };
}
export function terrainStyle(terrain, color, look, same) { // the same as CSS
  const { bg, art } = terrainArt(terrain, color, look, same);
  if (!art) return `background-color:${bg}`;
  return `background-color:${bg};background-image:${svgUrl(P(40, 40, art))};background-size:100% 100%`;
}

export const TERRAIN_LIST = Object.keys(TERRAINS);

// ---------------------------------------------------------------- objects
// 64×64 flat icons, dark outline. Shared outline attributes:
const O = `stroke='#3b2f29' stroke-width='2.5' stroke-linejoin='round' stroke-linecap='round'`;
const svg = (body) => `<svg viewBox='0 0 64 64' aria-hidden='true'>${body}</svg>`;

const horseBody = (fill, mane) => `<path d='M21 40l-2 16h4l3-15M43 40l1 16h4l0-16' fill='${fill}' ${O} opacity='.8'/><path d='M12 31c0-6 6-9 14-9h14c4 0 6-2 7-6l3-8c1-2 4-3 6-1l6 9c1 2 0 4-2 4h-4l-3 10c-1 5-4 9-8 10l0 16h-4l-1-15H23l-2 15h-4l-1-16c-3-2-4-5-4-9z' fill='${fill}' ${O}/><path d='M49 9c-3 5-6 11-8 16' fill='none' stroke='${mane}' stroke-width='4' stroke-linecap='round'/><path d='M12 31c-4 2-6 9-5 15' fill='none' stroke='${mane}' stroke-width='4' stroke-linecap='round'/><circle cx='53' cy='13' r='1.5' fill='#3b2f29'/>`;

const ICONS = {
  gift: svg(`<rect x='10' y='26' width='44' height='30' rx='2' fill='#ee9db4' ${O}/><rect x='7' y='18' width='50' height='11' rx='2' fill='#f6bccb' ${O}/><rect x='27' y='18' width='10' height='38' fill='#cfe0ee' ${O}/><path d='M32 18C22 18 16 14 18 9c3-5 12-1 14 9zM32 18c10 0 16-4 14-9-3-5-12-1-14 9z' fill='#cfe0ee' ${O}/>`),
  punchbag: svg(`<path d='M32 2v8M22 12l10-7 10 7' fill='none' ${O}/><path d='M18 16c0-4 6-6 14-6s14 2 14 6v38c0 4-6 6-14 6s-14-2-14-6z' fill='#e0382e' ${O}/><path d='M18 22c6 4 22 4 28 0M18 46c6 4 22 4 28 0' fill='none' stroke='#8f1f1a' stroke-width='3'/><path d='M25 28v14' stroke='#f58a80' stroke-width='4' stroke-linecap='round'/>`),
  locker: svg(`<rect x='15' y='4' width='34' height='54' rx='2' fill='#7d90b5' ${O}/><rect x='20' y='9' width='24' height='44' rx='1' fill='#95a7c9' ${O}/><path d='M26 16h12M26 21h12M26 26h12' stroke='#3b2f29' stroke-width='2.5' stroke-linecap='round'/><circle cx='25' cy='36' r='3' fill='#e3c06a' ${O}/><path d='M20 58v3M44 58v3' ${O}/>`),
  oil: svg(`<path d='M12 36c-3-8 6-14 14-11 3-7 16-7 19 0 8-3 13 5 8 11 4 7-4 12-12 9-6 5-14 5-19 1-8 2-13-4-10-10z' fill='#3a3a42' ${O}/><path d='M22 34c3-4 10-5 14-3' fill='none' stroke='#8f86b8' stroke-width='3' stroke-linecap='round'/><path d='M38 40c4 0 7-1 9-3' fill='none' stroke='#6fa0a8' stroke-width='3' stroke-linecap='round'/><circle cx='10' cy='20' r='3' fill='#3a3a42'/><circle cx='53' cy='52' r='3' fill='#3a3a42'/>`),
  pump: svg(`<rect x='10' y='54' width='38' height='6' rx='2' fill='#8d9296' ${O}/><rect x='14' y='6' width='30' height='48' rx='4' fill='#e2705f' ${O}/><rect x='19' y='12' width='20' height='14' rx='2' fill='#dcecf3' ${O}/><path d='M23 17h12M23 21h8' stroke='#3b2f29' stroke-width='2'/><path d='M44 30h5c3 0 4 2 4 5v10c0 6 6 5 6 0V24l-7-8' fill='none' ${O}/><rect x='20' y='34' width='18' height='12' rx='2' fill='#c95747'/>`),
  vase: svg(`<ellipse cx='32' cy='57' rx='16' ry='4' fill='#0002'/><path d='M22 14c0 6-12 10-12 24 0 12 10 19 22 19s22-7 22-19c0-14-12-18-12-24z' fill='#e3e7ec' ${O}/><ellipse cx='32' cy='13' rx='14' ry='6' fill='#f4f6f8' ${O}/><ellipse cx='32' cy='13' rx='8' ry='3' fill='#5d6670'/><path d='M11 34c12 6 30 6 42 0M12 42c12 6 28 6 40 0' fill='none' stroke='#8fa3bd' stroke-width='3'/>`),
  towel: svg(`<rect x='8' y='12' width='48' height='40' rx='3' fill='#cbb9e6' ${O}/><rect x='14' y='18' width='36' height='28' rx='1' fill='none' stroke='#f3edfb' stroke-width='3'/><g fill='#f3edfb'><circle cx='24' cy='27' r='3'/><circle cx='40' cy='27' r='3'/><circle cx='32' cy='35' r='3'/></g>`),
  lion: svg(`<path d='M44 40c10 2 14-4 13-12' fill='none' ${O}/><circle cx='57' cy='25' r='4' fill='#9c5f26' ${O}/><path d='M22 32h20c6 0 9 4 9 9l1 16h-6l-3-9H31l-2 9h-6l-3-12z' fill='#e6b35c' ${O}/><circle cx='20' cy='24' r='16' fill='#a8682b' ${O}/><circle cx='19' cy='25' r='10' fill='#f0c573' ${O}/><circle cx='15' cy='23' r='1.8' fill='#3b2f29'/><circle cx='23' cy='23' r='1.8' fill='#3b2f29'/><path d='M16 27h6l-3 3zM19 30v2M15 33c2 1 6 1 8 0' fill='#3b2f29' stroke='#3b2f29' stroke-width='1.6'/>`),
  pumpkin: svg(`<path d='M31 18c0-6 2-10 7-12l3 4c-4 2-4 5-4 9z' fill='#5c8a3a' ${O}/><ellipse cx='17' cy='38' rx='12' ry='17' fill='#e07b2c' ${O}/><ellipse cx='47' cy='38' rx='12' ry='17' fill='#e07b2c' ${O}/><ellipse cx='32' cy='38' rx='15' ry='20' fill='#ef8f3c' ${O}/><path d='M18 34l7-6 3 8zM46 34l-7-6-3 8zM16 43c8 4 24 4 32 0-3 11-29 11-32 0z' fill='#3b2f29'/>`),
  bin: svg(`<path d='M12 18h40l-5 40H17z' fill='#c98a4a' ${O}/><path d='M22 22l2 34M32 22v34M42 22l-2 34' stroke='#8d5a2e' stroke-width='2.5'/><ellipse cx='32' cy='17' rx='21' ry='7' fill='#5b4a3a' ${O}/><g fill='#a9bd62' ${O}><circle cx='24' cy='15' r='5'/><circle cx='37' cy='14' r='6'/></g>`),
  tree: svg(`<path d='M29 40h6l2 18h-10z' fill='#9b6b3f' ${O}/><circle cx='32' cy='26' r='18' fill='#6aa84f' ${O}/><circle cx='25' cy='21' r='5' fill='#8cc56d'/><circle cx='38' cy='30' r='3.5' fill='#8cc56d'/>`),
  pine: svg(`<path d='M29 48h6v10h-6z' fill='#9b6b3f' ${O}/><path d='M32 4L14 30h8L10 48h44L42 30h8z' fill='#4f8d4a' ${O}/>`),
  palm: svg(`<path d='M27 60c2-10 2-20 2-32h6c0 12 1 22 4 32z' fill='#a8763f' ${O}/><path d='M29 38h7M28 45h9M28 52h10' stroke='#7f562b' stroke-width='2'/><g fill='#5c9b3a' ${O} stroke-width='2.4'><path d='M32 22C24 8 12 8 5 17c4 0 5 1 7 4 3-1 5 0 7 2 4-2 9-2 13-1z'/><path d='M32 22c8-14 20-14 27-5-4 0-5 1-7 4-3-1-5 0-7 2-4-2-9-2-13-1z'/><path d='M32 22C19 18 7 24 5 40c4-3 7-3 9-2 1-3 3-5 6-5 3-4 7-8 12-11z'/><path d='M32 22c13-4 25 2 27 18-4-3-7-3-9-2-1-3-3-5-6-5-3-4-7-8-12-11z'/><path d='M32 24c-7-6-9-14-3-21 2 2 3 2 5 0 7 7 5 15-2 21z' fill='#7dba57'/></g>`),
  shrub: svg(`<g fill='#7aa65a' ${O}><circle cx='21' cy='38' r='13'/><circle cx='43' cy='38' r='13'/><circle cx='32' cy='26' r='14'/></g><g fill='#a3c97f'><circle cx='27' cy='22' r='4'/><circle cx='42' cy='33' r='3'/><circle cx='19' cy='36' r='3'/></g><path d='M10 50h44' ${O}/>`),
  plant: svg(`<path d='M19 41h26l-3 13q-1 4-5 4H27q-4 0-5-4z' fill='#c46a3a' ${O}/><path d='M18 38h28v6H18z' fill='#c46a3a' ${O}/><g fill='#5c9b3a' ${O} stroke-width='2'><path d='M30 40Q16 36 8 24Q22 24 32 38z'/><path d='M34 40Q48 36 56 24Q42 24 32 38z'/><path d='M30 40Q12 42 7 36Q18 31 32 38z'/><path d='M34 40Q52 42 57 36Q46 31 32 38z'/><path d='M31 40Q18 26 17 11Q29 20 33 38z'/><path d='M33 40Q46 26 47 11Q35 20 31 38z'/><path d='M32 41Q25 22 32 5Q39 22 32 41z'/></g>`),
  flower: svg(`<path d='M32 34v24' ${O}/><path d='M32 48c-6-6-12-4-14-2 6 2 10 3 14 2z' fill='#6aa84f' ${O}/><g fill='#f28fb1' ${O}><circle cx='32' cy='16' r='7'/><circle cx='42' cy='24' r='7'/><circle cx='38' cy='36' r='7'/><circle cx='26' cy='36' r='7'/><circle cx='22' cy='24' r='7'/></g><circle cx='32' cy='27' r='6' fill='#f6d04d' ${O}/>`),
  cactus: svg(`<path d='M27 58V16a5 5 0 0 1 10 0v42z' fill='#6aa84f' ${O}/><path d='M27 36h-7a5 5 0 0 1-5-5v-9a3 3 0 0 1 6 0v8h6M37 30h6v-8a3 3 0 0 1 6 0v9a5 5 0 0 1-5 5h-7' fill='#6aa84f' ${O}/><path d='M20 58h24' ${O}/>`),
  rock: svg(`<path d='M9 50c-2-11 6-25 20-27 14-2 25 8 25 20 0 8-6 10-23 10S10 56 9 50z' fill='#b9bdc0' ${O}/><path d='M19 35c4-6 10-8 16-7' stroke='#e4e7ea' stroke-width='3.5' fill='none' stroke-linecap='round'/><path d='M12 52c10 2 30 2 40-1' stroke='#8d9296' stroke-width='3' fill='none' stroke-linecap='round'/>`),
  log: svg(`<rect x='8' y='24' width='44' height='18' rx='9' fill='#a8763f' ${O}/><ellipse cx='50' cy='33' rx='6' ry='9' fill='#e0b27a' ${O}/><ellipse cx='50' cy='33' rx='2.5' ry='4' fill='none' stroke='#a8763f' stroke-width='1.5'/>`),
  hay: svg(`<rect x='8' y='20' width='48' height='30' rx='5' fill='#ecc95e' ${O}/><path d='M8 30h48M8 40h48' stroke='#c9a43a' stroke-width='2'/><path d='M20 20v30M44 20v30' stroke='#9a6b2a' stroke-width='3'/>`),

  shark: svg(`<path d='M6 48q13-6 26 0t26 0' fill='none' stroke='#e9f2fa' stroke-width='4' stroke-linecap='round'/><path d='M14 48C22 38 30 22 46 10c-6 14-6 28-2 38z' fill='#5d6670' ${O}/>`),
  fish: svg(`<path d='M8 32c8-12 30-14 40 0-10 14-32 12-40 0z' fill='#f2a65a' ${O}/><path d='M48 32l10-9v18z' fill='#f2a65a' ${O}/><circle cx='18' cy='29' r='2.2' fill='#3b2f29'/>`),
  horse: svg(horseBody('#c9a27e', '#6b4a33')),
  pony: null,
  donkey: svg(horseBody('#a9a39c', '#5a524c')),
  bison: svg(`<path d='M14 44c-4-6-3-18 6-24 8-6 22-6 30 0 6 4 8 12 6 18-1 4-4 6-8 6l1 10h-4l-2-9H24l-1 9h-4l-1-10z' fill='#8b7466' ${O}/><path d='M20 20c-6 2-12 10-12 20 0 5 3 8 7 8 4 0 6-4 6-8' fill='#5c4a40' ${O}/><path d='M12 26c-4-2-6-6-4-9M18 22c0-4 2-7 5-7' fill='none' ${O}/><circle cx='12' cy='36' r='1.5' fill='#f3ead8'/>`),
  cow: svg(`<path d='M16 26h30c6 0 10 4 10 10v6c0 3-2 5-5 5l1 11h-4l-2-10H24l-1 10h-4l-1-11c-3-1-5-4-5-8V30z' fill='#f6f1e7' ${O}/><path d='M30 28c4 0 6 4 4 8-3 4-8 2-8-2 0-3 2-6 4-6zM44 38c3-1 6 1 6 4' fill='#3b2f29'/><path d='M16 22c-5 0-9 4-9 10 0 5 3 8 7 8s6-3 6-7v-7' fill='#f6f1e7' ${O}/><path d='M10 21l-3-5M18 20l2-5' ${O}/><ellipse cx='11' cy='36' rx='4' ry='3' fill='#f3b6b0' ${O}/>`),
  sheep: svg(`<g fill='#f6f1e7' ${O}><circle cx='24' cy='30' r='9'/><circle cx='36' cy='28' r='10'/><circle cx='46' cy='34' r='8'/><circle cx='32' cy='38' r='10'/></g><path d='M24 46v10M42 46v10' ${O}/><ellipse cx='14' cy='32' rx='6' ry='7' fill='#4a3f3a' ${O}/>`),
  pig: svg(`<ellipse cx='34' cy='34' rx='22' ry='15' fill='#f4b8b8' ${O}/><path d='M22 46v10M44 46v10' ${O}/><ellipse cx='12' cy='34' rx='5' ry='6' fill='#f4b8b8' ${O}/><path d='M24 20l4 6M40 20l-2 6' ${O}/><circle cx='22' cy='30' r='1.6' fill='#3b2f29'/>`),
  chicken: svg(`<path d='M18 34c0-12 8-20 18-20 6 0 8 4 8 8 6 0 12 4 12 12 0 10-10 16-20 16S18 44 18 34z' fill='#fbf7ef' ${O}/><path d='M36 10l3-4 3 4' fill='#e05a4a' ${O}/><path d='M44 22l7 2-7 3z' fill='#f2b13a' ${O}/><path d='M30 50v8M38 50v8' ${O}/><circle cx='40' cy='20' r='1.6' fill='#3b2f29'/>`),
  dog: svg(`<path d='M14 34c0-6 5-10 12-10h16l6-8 4 2v10c3 2 4 5 4 8l-6 2-2 18h-4l-2-14H24l-2 14h-4l-2-14c-2-2-2-5-2-8z' fill='#c99566' ${O}/><path d='M48 18l-2 10 6 2' fill='#7a5233' ${O}/><path d='M14 34c-4 0-6-4-6-8' fill='none' ${O}/><circle cx='52' cy='24' r='1.6' fill='#3b2f29'/>`),
  cat: svg(`<path d='M20 56c-4-8-4-20 4-26l-2-14 8 8h8l8-8-2 14c8 6 8 18 4 26z' fill='#9aa0a6' ${O}/><circle cx='27' cy='34' r='2' fill='#3b2f29'/><circle cx='37' cy='34' r='2' fill='#3b2f29'/><path d='M44 56c8 0 12-6 10-12' fill='none' ${O}/>`),

  chest: svg(`<path d='M10 26c0-8 6-12 22-12s22 4 22 12v26H10z' fill='#b4743e' ${O}/><path d='M10 28h44' ${O}/><path d='M20 15v37M44 15v37' stroke='#7d4a20' stroke-width='3'/><rect x='27' y='24' width='10' height='11' rx='2' fill='#e8c55a' ${O}/>`),
  box: svg(`<rect x='10' y='14' width='44' height='40' rx='2' fill='#d1a46a' ${O}/><path d='M10 14l44 40M54 14L10 54' stroke='#a87a43' stroke-width='3'/><rect x='10' y='14' width='44' height='40' rx='2' fill='none' ${O}/>`),
  safe: svg(`<rect x='9' y='9' width='46' height='44' rx='4' fill='#5f6670' ${O}/><rect x='15' y='15' width='34' height='32' rx='3' fill='#7b838e' ${O}/><circle cx='32' cy='31' r='8' fill='#c9ced6' ${O}/><path d='M32 25v6l4 3' ${O}/><path d='M44 23v16' stroke='#3b2f29' stroke-width='3.5' stroke-linecap='round'/><path d='M15 53v5M49 53v5' ${O}/>`),
  dynamite: svg(`<rect x='7' y='36' width='50' height='20' rx='2' fill='#8a8f96' ${O}/><path d='M7 44h50' stroke='#6c7178' stroke-width='2'/><rect x='10' y='25' width='34' height='9' rx='4.5' fill='#d9443a' ${O}/><rect x='16' y='16' width='34' height='9' rx='4.5' fill='#e85a4f' ${O}/><rect x='12' y='30' width='34' height='9' rx='4.5' fill='#c9372e' ${O}/><path d='M50 20c5-2 7-6 6-11' fill='none' stroke='#3b2f29' stroke-width='2'/><circle cx='56' cy='8' r='3' fill='#ffd54a' stroke='#e08a1e' stroke-width='1.5'/>`),
  register: svg(`<rect x='8' y='34' width='48' height='22' rx='3' fill='#b89a5a' ${O}/><rect x='14' y='12' width='36' height='22' rx='3' fill='#d9c58e' ${O}/><rect x='18' y='16' width='28' height='7' rx='1' fill='#3f5a3f' ${O}/><g fill='#3b2f29'><rect x='18' y='26' width='5' height='4' rx='1'/><rect x='26' y='26' width='5' height='4' rx='1'/><rect x='34' y='26' width='5' height='4' rx='1'/><rect x='42' y='26' width='4' height='4' rx='1'/></g><path d='M8 46h48' ${O}/><rect x='28' y='48' width='8' height='3' rx='1' fill='#3b2f29'/>`),
  barrel: svg(`<path d='M16 10h32c4 8 4 36 0 44H16c-4-8-4-36 0-44z' fill='#b57a45' ${O}/><path d='M14 20h36M14 44h36' stroke='#55606a' stroke-width='4'/><path d='M27 11v42M37 11v42' stroke='#8d5a2e' stroke-width='2'/>`),
  basket: svg(`<path d='M8 28h48l-6 24H14z' fill='#d4a565' ${O}/><path d='M12 36h40M14 44h36M22 28l-2 24M32 28v24M42 28l2 24' stroke='#9a6b33' stroke-width='2'/><path d='M8 28h48' ${O}/><path d='M18 28c0-10 28-10 28 0' fill='none' stroke='#9a6b33' stroke-width='3'/>`),
  bag: svg(`<path d='M24 18c-10 8-16 20-14 30 2 8 10 10 22 10s20-2 22-10c2-10-4-22-14-30z' fill='#efe6d2' ${O}/><path d='M22 12h20l-4 7H26z' fill='#efe6d2' ${O}/><path d='M24 19c4 2 12 2 16 0' fill='none' stroke='#a08d6a' stroke-width='3' stroke-linecap='round'/><path d='M38 20c2 4 6 6 8 4' fill='none' stroke='#a08d6a' stroke-width='2' stroke-linecap='round'/>`),
  bucket: svg(`<path d='M14 22h36l-5 34H19z' fill='#9fb3c2' ${O}/><path d='M16 32h32' stroke='#7b8f9e' stroke-width='3'/><path d='M14 22c0-14 36-14 36 0' fill='none' ${O}/>`),
  bowl: svg(`<path d='M8 28h48c0 14-10 24-24 24S8 42 8 28z' fill='#c9b49a' ${O}/><ellipse cx='32' cy='28' rx='24' ry='6' fill='#9e8b74' ${O}/><path d='M14 38h36' stroke='#a8937a' stroke-width='2'/>`),
  pot: svg(`<path d='M10 24h44v8c0 14-10 22-22 22S10 46 10 32z' fill='#4a4f55' ${O}/><ellipse cx='32' cy='24' rx='22' ry='5' fill='#6b7178' ${O}/><path d='M10 28H4M54 28h6' ${O}/><path d='M24 54l-4 6M40 54l4 6' ${O}/>`),
  plate: null,
  crate: null,

  // the wooden chair of the books: two posts with a rail between them (you see the floor through the back), arms, a seat
  chair: svg(`<path d='M12 27h40q4 9 4 19 0 13-12 13H20Q8 59 8 46q0-10 4-19z' fill='#9a6634' ${O}/><g stroke='#3b2f29' stroke-width='2' stroke-linejoin='round'><rect x='20' y='7' width='24' height='8' fill='#c48a52'/><path d='M12 5q4-2 9 0v23h-9zM43 5q5-2 9 0v23h-9zM12 45h7l-1 10h-4zM45 45h7l-2 10h-4z' fill='#c48a52'/><rect x='19' y='46' width='26' height='5' fill='#c48a52'/><rect x='19' y='27' width='26' height='20' rx='3' fill='#d99b5e'/><rect x='10.5' y='25' width='8.5' height='22' rx='3.5' fill='#d99b5e'/><rect x='45' y='25' width='8.5' height='22' rx='3.5' fill='#d99b5e'/></g>`),
  // seen from the front: a rounded, closed back, two arms, a cushion and a broad base
  armchair: svg(`<path d='M9 40h46v9q0 10-10 10H19q-10 0-10-10z' fill='#a86c5a' ${O}/><path d='M17 40V17Q17 5 32 5T47 17V40z' fill='#c98f7c' ${O}/><path d='M19 17Q21 10 32 10T45 17' fill='none' stroke='#a86c5a' stroke-width='2' stroke-linecap='round'/><rect x='8' y='27' width='11' height='24' rx='5' fill='#b77a67' ${O}/><rect x='45' y='27' width='11' height='24' rx='5' fill='#b77a67' ${O}/><rect x='19' y='31' width='26' height='18' rx='3' fill='#dba796' ${O}/>`),
  stool: svg(`<ellipse cx='32' cy='22' rx='18' ry='7' fill='#d99b5e' ${O}/><path d='M20 26l-4 30M44 26l4 30M32 28v28M18 44h28' ${O}/>`),
  bench: svg(`<rect x='4' y='14' width='56' height='10' rx='3' fill='#c48a52' ${O}/><rect x='4' y='30' width='56' height='10' rx='3' fill='#d99b5e' ${O}/><path d='M10 40v16M54 40v16M10 24v6M54 24v6' ${O}/>`),
  table: svg(`<rect x='6' y='16' width='52' height='32' rx='5' fill='#b98552' ${O}/><path d='M6 26h52M6 38h52' stroke='#97683b' stroke-width='2'/><rect x='6' y='16' width='52' height='32' rx='5' fill='none' ${O}/>`),
  counter: svg(`<rect x='4' y='18' width='56' height='28' rx='3' fill='#9c6b3c' ${O}/><path d='M4 26h56' stroke='#7d5530' stroke-width='2'/><rect x='4' y='18' width='56' height='28' rx='3' fill='none' ${O}/>`),
  desk: svg(`<rect x='4' y='18' width='56' height='10' rx='2' fill='#a8763f' ${O}/><rect x='38' y='28' width='18' height='28' fill='#c48a52' ${O}/><path d='M38 40h18M8 28v28' ${O}/><circle cx='47' cy='34' r='1.6' fill='#3b2f29'/><circle cx='47' cy='47' r='1.6' fill='#3b2f29'/>`),
  furbed: null,
  bed: svg(`<rect x='10' y='4' width='44' height='56' rx='5' fill='#a8763f' ${O}/><rect x='14' y='8' width='36' height='48' rx='3' fill='#f3efe6' ${O}/><rect x='18' y='11' width='28' height='11' rx='4' fill='#ffffff' ${O}/><path d='M14 28h36v28H14z' fill='#7aa3c9' ${O}/><path d='M14 34h36' stroke='#5f87ad' stroke-width='2'/>`),
  sofa: svg(`<rect x='6' y='14' width='52' height='22' rx='7' fill='#7f9ec2' ${O}/><rect x='4' y='28' width='12' height='22' rx='5' fill='#6a88ab' ${O}/><rect x='48' y='28' width='12' height='22' rx='5' fill='#6a88ab' ${O}/><rect x='14' y='32' width='36' height='14' rx='4' fill='#98b5d6' ${O}/><path d='M32 32v14' stroke='#6a88ab' stroke-width='2'/>`),
  cabinet: svg(`<rect x='12' y='4' width='40' height='54' rx='3' fill='#8a6747' ${O}/><path d='M32 8v46' ${O}/><rect x='16' y='8' width='12' height='46' rx='1' fill='#a07b57'/><rect x='36' y='8' width='12' height='46' rx='1' fill='#a07b57'/><path d='M32 8v46' ${O}/><circle cx='28' cy='31' r='1.8' fill='#e8c55a'/><circle cx='36' cy='31' r='1.8' fill='#e8c55a'/><path d='M16 58v3M48 58v3' ${O}/>`),
  bookshelf: svg(`<rect x='7' y='5' width='50' height='54' rx='3' fill='#8a6747' ${O}/><g fill='#3b2f29' fill-opacity='.45'><rect x='12' y='10' width='40' height='13'/><rect x='12' y='26' width='40' height='13'/><rect x='12' y='42' width='40' height='12'/></g><g stroke='#3b2f29' stroke-width='1.5'><rect x='14' y='12' width='5' height='11' fill='#d9534f'/><rect x='19' y='13' width='5' height='10' fill='#5b8fd1'/><rect x='24' y='12' width='5' height='11' fill='#e8c55a'/><rect x='37' y='13' width='5' height='10' fill='#6aa84f'/><rect x='42' y='12' width='6' height='11' fill='#c27bd1'/><rect x='14' y='28' width='6' height='11' fill='#e8c55a'/><rect x='28' y='29' width='5' height='10' fill='#c27bd1'/><rect x='33' y='28' width='5' height='11' fill='#d9534f'/><rect x='38' y='29' width='5' height='10' fill='#5b8fd1'/><rect x='43' y='28' width='6' height='11' fill='#e8c55a'/><rect x='14' y='44' width='5' height='10' fill='#6aa84f'/><rect x='19' y='43' width='5' height='11' fill='#d9534f'/><rect x='24' y='44' width='5' height='10' fill='#e8c55a'/><rect x='29' y='43' width='5' height='11' fill='#5b8fd1'/><rect x='43' y='44' width='6' height='10' fill='#d9534f'/></g>`),
  stove: svg(`<path d='M18 54l-4 6M46 54l4 6' ${O}/><path d='M16 22c0-8 7-14 16-14s16 6 16 14v22c0 6-7 10-16 10s-16-4-16-10z' fill='#5d6670' ${O}/><rect x='24' y='30' width='16' height='12' rx='3' fill='#f2a65a' ${O}/><path d='M28 8V2h8v6' fill='#5d6670' ${O}/>`),
  oven: svg(`<rect x='8' y='8' width='48' height='50' rx='3' fill='#e9e6df' ${O}/><rect x='14' y='22' width='36' height='28' rx='2' fill='#5d6670' ${O}/><circle cx='18' cy='14' r='2.5' fill='#3b2f29'/><circle cx='28' cy='14' r='2.5' fill='#3b2f29'/><circle cx='38' cy='14' r='2.5' fill='#3b2f29'/>`),
  fireplace: svg(`<rect x='6' y='8' width='52' height='50' fill='#c2765a' ${O}/><path d='M6 18h52' ${O}/><path d='M16 58V30a16 12 0 0 1 32 0v28z' fill='#3b2f29' ${O}/><path d='M32 54c-8 0-10-6-6-12 1 4 3 4 4 2-1-6 4-10 8-12-2 6 6 8 4 16-1 4-5 6-10 6z' fill='#f2a65a'/>`),
  fire: svg(`<g fill='#c9c4bd' ${O}><circle cx='14' cy='50' r='5'/><circle cx='24' cy='54' r='5'/><circle cx='36' cy='54' r='5'/><circle cx='48' cy='50' r='5'/></g><path d='M32 48c-10 0-14-8-9-17 1 5 4 6 6 4-2-9 4-17 11-21-3 9 9 13 6 24-1 6-7 10-14 10z' fill='#f29a3a' ${O}/><path d='M32 46c-5 0-7-4-4-9 1 3 4 3 4 0 2 3 6 4 5 7-1 2-3 2-5 2z' fill='#f8d34d'/>`),
  campfire: null,
  lamp: svg(`<path d='M20 30h24L38 8H26z' fill='#f6d77a' ${O}/><path d='M32 30v22M22 56h20' ${O}/>`),
  lantern: svg(`<path d='M24 6h16' ${O}/><path d='M22 14h20v32H22z' fill='#f6d77a' ${O}/><path d='M20 14h24M20 46h24M22 14l4-8h12l4 8' fill='none' ${O}/><path d='M26 46v10h12V46' fill='none' ${O}/>`),
  candle: svg(`<rect x='26' y='24' width='12' height='30' rx='2' fill='#f3efe6' ${O}/><path d='M32 22c-5-4-3-10 0-14 3 4 5 10 0 14z' fill='#f2a65a' ${O}/><ellipse cx='32' cy='56' rx='14' ry='4' fill='#c9b49a' ${O}/>`),
  piano: svg(`<rect x='6' y='10' width='52' height='26' rx='3' fill='#3b3f45' ${O}/><rect x='6' y='36' width='52' height='12' fill='#f6f3ec' ${O}/><g fill='#3b2f29'><rect x='13' y='36' width='3' height='7'/><rect x='21' y='36' width='3' height='7'/><rect x='33' y='36' width='3' height='7'/><rect x='41' y='36' width='3' height='7'/><rect x='49' y='36' width='3' height='7'/></g><path d='M10 48v10M54 48v10' ${O}/>`),
  tv: svg(`<path d='M12 44h40l5 9q1 5-4 5H11q-5 0-4-5z' fill='#5a616b' ${O}/><path d='M22 51h20' ${O}/><rect x='9' y='7' width='46' height='36' rx='4' fill='#3b3f45' ${O}/><rect x='15' y='13' width='34' height='24' rx='2' fill='#eef3f6' ${O} stroke-width='2'/><path d='M29 30V19l8-2v11' fill='none' stroke='#3b2f29' stroke-width='2'/><circle cx='27' cy='30' r='2.6' fill='#3b2f29'/><circle cx='35' cy='28' r='2.6' fill='#3b2f29'/>`),
  computer: svg(`<rect x='8' y='8' width='48' height='32' rx='3' fill='#3b3f45' ${O}/><rect x='12' y='12' width='40' height='24' fill='#8fb3d4'/><path d='M4 54h56l-6-10H10z' fill='#c9cdd2' ${O}/>`),
  clock: svg(`<circle cx='32' cy='32' r='24' fill='#f6f1e7' ${O}/><path d='M32 16v16l10 6' ${O}/>`),
  mirror: svg(`<ellipse cx='32' cy='30' rx='17' ry='24' fill='#c9a46a' ${O}/><ellipse cx='32' cy='30' rx='12' ry='19' fill='#cfe3f1' ${O}/><path d='M26 20l8-6M26 30l12-10' stroke='#fff' stroke-width='2.5' stroke-linecap='round'/>`),
  toilet: svg(`<rect x='18' y='6' width='28' height='16' rx='3' fill='#f6f6f3' ${O}/><path d='M14 26h36c0 12-6 20-18 20S14 38 14 26z' fill='#f6f6f3' ${O}/><path d='M24 46l-2 12h20l-2-12' fill='#f6f6f3' ${O}/>`),
  bath: svg(`<path d='M4 26h56v6c0 12-10 20-24 20h-8C14 52 4 44 4 32z' fill='#f6f6f3' ${O}/><path d='M10 32h44' stroke='#9cc3e0' stroke-width='4' stroke-linecap='round'/><path d='M12 10c0-4 6-4 6 0v16' fill='none' ${O}/>`),
  sink: svg(`<rect x='8' y='22' width='48' height='16' rx='4' fill='#f6f6f3' ${O}/><ellipse cx='32' cy='30' rx='14' ry='4' fill='#cfe3f1' ${O}/><path d='M32 22v-8h8' fill='none' ${O}/><path d='M18 38l2 20h24l2-20' fill='#e1ded6' ${O}/>`),
  fridge: svg(`<rect x='14' y='4' width='36' height='56' rx='4' fill='#e9eef2' ${O}/><path d='M14 24h36' ${O}/><path d='M20 12v6M20 30v10' ${O}/>`),
  door: svg(`<rect x='16' y='4' width='32' height='56' rx='2' fill='#a8763f' ${O}/><rect x='21' y='10' width='22' height='18' rx='1' fill='#c48a52' ${O}/><rect x='21' y='34' width='22' height='20' rx='1' fill='#c48a52' ${O}/><circle cx='42' cy='32' r='2' fill='#e8c55a'/>`),
  window: svg(`<rect x='10' y='8' width='44' height='48' rx='2' fill='#cfe3f1' ${O}/><path d='M32 8v48M10 32h44' ${O}/>`),
  statue: svg(`<rect x='18' y='48' width='28' height='10' fill='#b9bdc0' ${O}/><circle cx='32' cy='14' r='7' fill='#d8dbdd' ${O}/><path d='M22 48l2-22c0-4 4-6 8-6s8 2 8 6l2 22z' fill='#d8dbdd' ${O}/>`),
  fountain: svg(`<path d='M6 44h52l-4 14H10z' fill='#b9bdc0' ${O}/><ellipse cx='32' cy='44' rx='26' ry='5' fill='#a9c6e0' ${O}/><path d='M28 44V24h8v20' fill='#d8dbdd' ${O}/><path d='M32 22c-6-8-14-6-16 2M32 22c6-8 14-6 16 2' fill='none' stroke='#6fa0cc' stroke-width='3' stroke-linecap='round'/>`),
  well: svg(`<path d='M10 34h44v20H10z' fill='#b9bdc0' ${O}/><path d='M10 42h44M22 34v8M42 34v8M32 42v12' stroke='#8d9296' stroke-width='2'/><path d='M14 34V12M50 34V12' ${O}/><path d='M8 14l24-8 24 8' fill='#a8763f' ${O}/><path d='M32 14v12' ${O}/><rect x='28' y='24' width='8' height='6' fill='#9fb3c2' ${O}/>`),
  grave: svg(`<path d='M16 58V22c0-10 7-16 16-16s16 6 16 16v36z' fill='#b9bdc0' ${O}/><path d='M32 18v20M24 26h16' stroke='#7f8589' stroke-width='3' stroke-linecap='round'/><path d='M8 58h48' ${O}/>`),
  skull: svg(`<path d='M14 30c0-12 8-20 18-20s18 8 18 20c0 6-3 10-6 12v8H20v-8c-3-2-6-6-6-12z' fill='#f3efe6' ${O}/><circle cx='25' cy='30' r='5' fill='#3b2f29'/><circle cx='39' cy='30' r='5' fill='#3b2f29'/><path d='M27 50v-5M32 50v-5M37 50v-5' stroke='#3b2f29' stroke-width='2'/>`),
  tent: svg(`<path d='M4 54L32 10l28 44z' fill='#e8b860' ${O}/><path d='M32 10v44M24 54l8-16 8 16z' fill='#8a5a2e' ${O}/>`),
  anchor: svg(`<circle cx='32' cy='12' r='5' fill='none' ${O}/><path d='M32 17v38M20 26h24M10 38c2 10 10 17 22 17s20-7 22-17' fill='none' stroke='#5d6670' stroke-width='5' stroke-linecap='round'/><path d='M32 17v38M20 26h24M10 38c2 10 10 17 22 17s20-7 22-17' fill='none' stroke='#3b2f29' stroke-width='1' stroke-linecap='round'/>`),
  cannon: svg(`<circle cx='22' cy='46' r='10' fill='#a8763f' ${O}/><path d='M14 38l38-18 4 8-36 22z' fill='#4a4f55' ${O}/><circle cx='22' cy='46' r='3' fill='#3b2f29'/>`),
  wheel: svg(`<circle cx='32' cy='32' r='24' fill='none' stroke='#a8763f' stroke-width='7'/><circle cx='32' cy='32' r='24' fill='none' ${O}/><circle cx='32' cy='32' r='5' fill='#a8763f' ${O}/><path d='M32 8v48M8 32h48M15 15l34 34M49 15L15 49' stroke='#8a5a2e' stroke-width='3'/>`),
  wagon: svg(`<path d='M6 18h52l-4 22H10z' fill='#c48a52' ${O}/><path d='M6 28h52' stroke='#97683b' stroke-width='2'/><circle cx='18' cy='46' r='8' fill='#8a5a2e' ${O}/><circle cx='46' cy='46' r='8' fill='#8a5a2e' ${O}/>`),
  car: svg(`<path d='M6 40v-8c0-3 2-5 5-5h6l6-9h18l7 9h5c3 0 5 2 5 5v8z' fill='#d9534f' ${O}/><path d='M25 20h7v8H20zM36 20h5l5 8H36z' fill='#cfe3f1'/><circle cx='18' cy='42' r='6' fill='#3b3f45' ${O}/><circle cx='46' cy='42' r='6' fill='#3b3f45' ${O}/>`),
  bicycle: svg(`<circle cx='16' cy='42' r='10' fill='none' ${O}/><circle cx='48' cy='42' r='10' fill='none' ${O}/><path d='M16 42l10-18h16l6 18M26 24l8 18h-18M30 18h8' fill='none' stroke='#d9534f' stroke-width='3' stroke-linejoin='round'/>`),
  umbrella: svg(`<path d='M6 32c2-14 12-22 26-22s24 8 26 22c-4-4-8-4-13 0-4-4-9-4-13 0-4-4-9-4-13 0-5-4-9-4-13 0z' fill='#d9534f' ${O}/><path d='M32 32v20c0 4-6 4-6 0' fill='none' ${O}/>`),
  lifebuoy: svg(`<circle cx='32' cy='32' r='22' fill='#f6f3ec' ${O}/><circle cx='32' cy='32' r='10' fill='#a9c6e0' ${O}/><path d='M17 17l7 7M47 17l-7 7M17 47l7-7M47 47l-7-7' stroke='#d9534f' stroke-width='9'/><circle cx='32' cy='32' r='22' fill='none' ${O}/><circle cx='32' cy='32' r='10' fill='none' ${O}/>`),
  raft: svg(`<g fill='#c08a52' ${O}><rect x='9' y='8' width='9' height='48' rx='4'/><rect x='18' y='8' width='9' height='48' rx='4'/><rect x='27' y='8' width='9' height='48' rx='4'/><rect x='36' y='8' width='9' height='48' rx='4'/><rect x='45' y='8' width='9' height='48' rx='4'/></g><g fill='#a8733f' ${O}><rect x='6' y='16' width='51' height='6' rx='2'/><rect x='6' y='42' width='51' height='6' rx='2'/></g>`),
  boat: svg(`<path d='M4 30h56l-9 20H13z' fill='#c48a52' ${O}/><path d='M9 38h46' stroke='#97683b' stroke-width='2'/><path d='M32 30V8l16 18H32' fill='#f6f3ec' ${O}/>`),
  rowboat: svg(`<path d='M6 28h52c-2 12-10 18-26 18S8 40 6 28z' fill='#c48a52' ${O}/><path d='M18 28v10M46 28v10' stroke='#97683b' stroke-width='3'/><path d='M4 18l20 22M60 18L40 40' stroke='#8a5a2e' stroke-width='3' stroke-linecap='round'/>`),
  rope: svg(`<ellipse cx='32' cy='34' rx='22' ry='14' fill='none' stroke='#d4a565' stroke-width='6'/><ellipse cx='32' cy='34' rx='12' ry='7' fill='none' stroke='#d4a565' stroke-width='6'/><ellipse cx='32' cy='34' rx='22' ry='14' fill='none' stroke='#3b2f29' stroke-width='1.5'/>`),
  book: svg(`<path d='M8 14c8-4 16-4 24 2v38c-8-6-16-6-24-2z' fill='#f3efe6' ${O}/><path d='M56 14c-8-4-16-4-24 2v38c8-6 16-6 24-2z' fill='#f3efe6' ${O}/><path d='M14 24h12M14 32h12M38 24h12M38 32h12' stroke='#a8a29a' stroke-width='2'/>`),
  gem: svg(`<path d='M14 24l8-12h20l8 12-18 28z' fill='#7fd1d6' ${O}/><path d='M14 24h36M26 12l-4 12 10 28 10-28-4-12' fill='none' stroke='#3b2f29' stroke-width='1.6'/>`),
  key: svg(`<circle cx='20' cy='32' r='11' fill='#e8c55a' ${O}/><circle cx='20' cy='32' r='4' fill='#fff' ${O}/><path d='M31 32h26v8M48 32v6' fill='none' stroke='#3b2f29' stroke-width='4' stroke-linecap='round'/>`),
  camel: svg(`<path d='M10 34c0-6 3-9 7-9 2-8 7-12 11-12 3 0 4 4 6 9 2-6 5-9 9-9 5 0 7 6 8 12h3c3-6 0-14 4-16l3 2-2 6c2 4 1 10-3 12-2 1-4 1-5 0v1c0 5-3 8-6 9l1 14h-4l-2-12H22l-1 12h-4l-1-13c-4-2-6-4-6-6z' fill='#d8b27a' ${O}/><circle cx='56' cy='19' r='1.3' fill='#3b2f29'/>`),
  crocodile: svg(`<path d='M4 36c6-6 14-8 22-8h14c6 0 12 2 18 6l2 4-6 1c-6 3-14 4-22 4H22c-6 0-12-2-18-7z' fill='#6f9a4a' ${O}/><path d='M40 33l20 3' stroke='#3b2f29' stroke-width='2'/><path d='M14 42l-3 8M24 44l-2 8M36 44l2 8' ${O}/><g fill='#4f7a32'><circle cx='20' cy='31' r='2'/><circle cx='28' cy='30' r='2'/><circle cx='36' cy='30' r='2'/></g><circle cx='46' cy='31' r='1.5' fill='#3b2f29'/>`),
  obelisk: svg(`<path d='M26 14l6-8 6 8 4 40H22z' fill='#e2c98f' ${O}/><rect x='16' y='54' width='32' height='6' fill='#c9ad72' ${O}/><path d='M29 22h6M29 30l6 0M30 38h4M29 46h6' stroke='#9a7d45' stroke-width='2' stroke-linecap='round'/>`),
  sarcophagus: svg(`<path d='M20 6h24c4 0 6 4 6 8v30c0 6-4 14-18 14S14 50 14 44V14c0-4 2-8 6-8z' fill='#e8c55a' ${O}/><path d='M22 10h20v14H22z' fill='#3d6db3' ${O}/><circle cx='32' cy='17' r='5' fill='#f3d9a8' ${O}/><path d='M22 30h20M22 38h20M24 46h16' stroke='#b48a2a' stroke-width='3'/>`),
  pillar: svg(`<rect x='14' y='6' width='36' height='8' rx='2' fill='#e2d6bd' ${O}/><rect x='14' y='50' width='36' height='8' rx='2' fill='#e2d6bd' ${O}/><rect x='20' y='14' width='24' height='36' fill='#efe6d2' ${O}/><path d='M26 16v32M32 16v32M38 16v32' stroke='#c9bc9f' stroke-width='2'/>`),
  puddle: svg(`<path d='M10 38c-4-8 6-14 14-12 4-6 16-6 20 0 8-2 14 6 10 12 4 6-4 12-12 10-6 4-16 4-22 0-8 2-14-4-10-10z' fill='#7a5a3c' ${O}/><ellipse cx='26' cy='36' rx='6' ry='3' fill='#9c7a58'/><ellipse cx='40' cy='42' rx='4' ry='2' fill='#9c7a58'/>`),
  weaponrack: svg(`<rect x='8' y='50' width='48' height='8' rx='2' fill='#8a6747' ${O}/><path d='M12 50V10M52 50V10M10 22h44' stroke='#8a6747' stroke-width='5' stroke-linecap='round'/><path d='M22 48V12l3-6 3 6v36M38 48V14' stroke='#9aa0a6' stroke-width='4' stroke-linecap='round'/><path d='M34 14h8l-4 -8z' fill='#9aa0a6' ${O}/>`),
  jug: svg(`<path d='M24 8h16v6c8 4 12 12 12 22 0 14-8 22-20 22S12 50 12 36c0-10 4-18 12-22z' fill='#5d6670' ${O}/><ellipse cx='32' cy='9' rx='9' ry='3' fill='#3b3f45' ${O}/><path d='M50 22c8 2 8 14 0 18' fill='none' ${O}/>`),
  boar: svg(`<path d='M10 38c0-12 10-20 24-20 10 0 18 6 20 14l6 4-2 6h-6l-2 14h-4l-2-10H24l-2 10h-4l-2-12c-4-2-6-4-6-6z' fill='#6b4a33' ${O}/><path d='M18 20l4-6 4 6' fill='#6b4a33' ${O}/><path d='M54 40c2 2 6 0 6-4' fill='none' stroke='#f3efe6' stroke-width='3' stroke-linecap='round'/><circle cx='48' cy='30' r='1.6' fill='#fff'/><path d='M20 22c6-4 14-4 20-2' stroke='#4a3122' stroke-width='3' fill='none'/>`),
  tiger: svg(`<path d='M8 40c0-10 8-16 18-16h12c4-6 10-8 16-6l4 8-4 6v6l-6 2-2 14h-4l-2-12H24l-2 12h-4l-2-14c-4-2-8-4-8-0z' fill='#f2e3c4' ${O}/><path d='M24 26l2 8M32 25l1 8M40 26l-1 7' stroke='#c98a3a' stroke-width='3' stroke-linecap='round'/><path d='M50 36l1 8M54 36l0 7' stroke='#f6f6f3' stroke-width='3' stroke-linecap='round'/><path d='M50 36v8M54 36v7' ${O}/><circle cx='52' cy='26' r='1.6' fill='#3b2f29'/>`),
  wolf: svg(`<path d='M10 42c0-10 8-16 18-16h10l8-10 4 2 2-6 4 4 0 10 4 6-6 4-4 0-2 18h-4l-2-14H26l-2 14h-4l-2-14c-6 0-8-2-8-6z' fill='#8d9296' ${O}/><path d='M10 42c-4 0-6-6-4-10' fill='none' stroke='#8d9296' stroke-width='5' stroke-linecap='round'/><circle cx='52' cy='22' r='1.6' fill='#3b2f29'/>`),
  bones: svg(`<g fill='#f3efe6' ${O}><path d='M14 46l30-26a5 5 0 1 1 6 6L20 52a5 5 0 1 1-6-6z'/><path d='M18 18l28 30a5 5 0 1 1-6 6L12 24a5 5 0 1 1 6-6z'/></g>`),
  coal: svg(`<g fill='#3b3f45' ${O}><path d='M8 50l8-14 10 2 4 12z'/><path d='M24 52l6-18 12-4 8 10-2 12z'/><path d='M42 54l4-12 10 2 2 10z'/></g><path d='M32 38l6-2M46 46l4 0' stroke='#6b7178' stroke-width='2'/>`),
  hammock: svg(`<path d='M6 14l10 12M58 14L48 26' stroke='#8a6747' stroke-width='3' stroke-linecap='round'/><path d='M16 26c10 14 22 14 32 0v6c-10 14-22 14-32 0z' fill='#e9c98a' ${O}/><path d='M22 32c6 6 14 6 20 0' stroke='#c9a46a' stroke-width='2' fill='none'/>`),
  sun: svg(`<circle cx='32' cy='32' r='13' fill='#f2c84b' ${O}/><g stroke='#d9a521' stroke-width='4' stroke-linecap='round'><path d='M32 6v8M32 50v8M6 32h8M50 32h8M13 13l6 6M45 45l6 6M13 51l6-6M45 19l6-6'/></g>`),
  bow: svg(`<path d='M18 6c22 8 30 30 22 52' fill='none' stroke='#a8763f' stroke-width='5' stroke-linecap='round'/><path d='M18 6l22 52' stroke='#efe6d2' stroke-width='2'/><path d='M8 40l44-16' ${O}/><path d='M50 18l6 5-8 3z' fill='#8d9296' ${O}/>`),
  axe: svg(`<path d='M22 58L40 10' stroke='#a8763f' stroke-width='6' stroke-linecap='round'/><path d='M34 14c8-6 18-4 22 2-6 2-10 8-10 14-8-2-14-8-12-16z' fill='#9aa0a6' ${O}/>`),
  bottle: svg(`<path d='M27 6h10v12c6 3 8 8 8 14v22c0 3-2 5-5 5H24c-3 0-5-2-5-5V32c0-6 2-11 8-14z' fill='#7aa65a' ${O}/><rect x='21' y='34' width='22' height='12' fill='#f3efe6' ${O}/>`),
};
ICONS.pony = ICONS.horse;
ICONS.campfire = ICONS.fire;
// objects met in the scanned book puzzles (stone age, Egypt, mixed eras)
Object.assign(ICONS, {
  rubble: svg(`<g ${O}><path d='M8 52l6-14 12 2 4 12z' fill='#b9b2a6'/><path d='M26 52l6-18 14-2 6 20z' fill='#cfc8bc'/><path d='M20 40l8-16 12 4-4 10z' fill='#a39c90'/></g><path d='M24 26l20 22' stroke='#e8e2d6' stroke-width='5' stroke-linecap='round'/>`),
  mammoth: svg(`<path d='M10 44c0-16 10-26 26-26 12 0 18 8 18 18v18h-8V44h-6v10h-8V44h-8v10h-8V44z' fill='#8a5a3c' ${O}/><path d='M50 30c6 4 8 12 4 20' fill='none' ${O} stroke-width='4'/><path d='M44 40c-4 6-10 8-16 6' fill='none' stroke='#f3ead8' stroke-width='4' stroke-linecap='round'/><circle cx='42' cy='28' r='2' fill='#3b2f29'/>`),
  bear: svg(`<circle cx='18' cy='16' r='7' fill='#7a4f33' ${O}/><circle cx='46' cy='16' r='7' fill='#7a4f33' ${O}/><circle cx='32' cy='34' r='22' fill='#8b5a3a' ${O}/><ellipse cx='32' cy='42' rx='9' ry='7' fill='#d2a679' ${O}/><circle cx='32' cy='39' r='2.5' fill='#3b2f29'/><circle cx='24' cy='30' r='2.2' fill='#3b2f29'/><circle cx='40' cy='30' r='2.2' fill='#3b2f29'/>`),
  monkey: svg(`<circle cx='14' cy='30' r='7' fill='#c98f5a' ${O}/><circle cx='50' cy='30' r='7' fill='#c98f5a' ${O}/><circle cx='32' cy='30' r='18' fill='#8b5a3a' ${O}/><ellipse cx='32' cy='36' rx='11' ry='9' fill='#e6bf8f' ${O}/><circle cx='26' cy='28' r='2.2' fill='#3b2f29'/><circle cx='38' cy='28' r='2.2' fill='#3b2f29'/><path d='M28 40q4 3 8 0' fill='none' ${O}/>`),
  shell: svg(`<path d='M32 10L8 40c6 10 42 10 48 0z' fill='#f6c7b0' ${O}/><path d='M32 10L20 46M32 10v38M32 10l12 36' fill='none' stroke='#d08f74' stroke-width='2.5'/><path d='M24 48h16v6H24z' fill='#f6c7b0' ${O}/>`),
  hole: svg(`<ellipse cx='32' cy='36' rx='24' ry='16' fill='#e8f2fa' ${O}/><ellipse cx='32' cy='37' rx='16' ry='10' fill='#3c78a8' ${O}/><path d='M24 34q4-3 8 0' stroke='#9cc8e8' stroke-width='2.5' fill='none' stroke-linecap='round'/>`),
  papyrus: svg(`<path d='M22 58l4-30M32 58V22M42 58l-4-30' stroke='#5c9b3a' stroke-width='4' stroke-linecap='round'/><g fill='#9cc56d' ${O}><path d='M26 28c-8-2-14-8-14-14 8 0 13 6 14 14z'/><path d='M32 22c-4-6-4-14 0-18 4 4 4 12 0 18z'/><path d='M38 28c8-2 14-8 14-14-8 0-13 6-14 14z'/></g>`),
  lily: svg(`<path d='M10 40c0-10 10-16 22-16s22 6 22 16-10 14-22 14S10 50 10 40z' fill='#6aa84f' ${O}/><path d='M32 40L18 30' stroke='#4f8d4a' stroke-width='3'/><g fill='#f6b3cf' ${O}><path d='M32 38c-6-6-6-14 0-18 6 4 6 12 0 18z'/><path d='M32 38c-8-2-12-8-10-14 6 2 10 8 10 14z'/><path d='M32 38c8-2 12-8 10-14-6 2-10 8-10 14z'/></g>`),
  grain: svg(`<path d='M14 54h36l-4-24H18z' fill='#d9b25e' ${O}/><path d='M18 30c2-10 8-16 14-16s12 6 14 16' fill='#ecc95e' ${O}/><path d='M24 30l-2-12M32 30V12M40 30l2-12' stroke='#b8892f' stroke-width='3' stroke-linecap='round'/>`),
  block: svg(`<path d='M10 24l22-10 22 10v24L32 58 10 48z' fill='#e2c48e' ${O}/><path d='M10 24l22 10 22-10M32 34v24' fill='none' ${O}/>`),
  sphinx: svg(`<path d='M8 54V40c0-6 6-10 14-10h12V18c0-8 6-12 12-12s12 4 12 12v36z' fill='#d8b46a' ${O}/><path d='M36 18c0-6 4-10 10-10s10 4 10 10v10H36z' fill='#5b8fc9' ${O}/><path d='M40 18h12M40 23h12' stroke='#f2d45c' stroke-width='2.5'/><ellipse cx='46' cy='30' rx='6' ry='5' fill='#c8a05a' ${O}/>`),
  coffin: svg(`<path d='M24 6h16l8 14-6 38H22l-6-38z' fill='#8b5a3a' ${O}/><path d='M32 16v20M26 22h12' stroke='#e8d6b0' stroke-width='3.5' stroke-linecap='round'/>`),
  gold: svg(`<g ${O}><path d='M8 50l8-14h14l6 14z' fill='#f2c84b'/><path d='M28 50l8-16h14l6 16z' fill='#e8b830'/><path d='M18 36l8-14h12l6 14z' fill='#f6d86a'/></g><path d='M22 30l4-4' stroke='#fff6c8' stroke-width='3' stroke-linecap='round'/>`),
  blood: svg(`<path d='M12 44c-2-8 8-12 14-10 4-6 16-6 20 2 8 0 10 10 4 14-6 6-34 6-38-6z' fill='#b3261e' ${O}/><circle cx='24' cy='40' r='3' fill='#e0605a'/>`),
  catapult: svg(`<path d='M8 50h48' stroke='#7a5230' stroke-width='6' stroke-linecap='round'/><circle cx='16' cy='52' r='6' fill='#a8763f' ${O}/><circle cx='48' cy='52' r='6' fill='#a8763f' ${O}/><path d='M22 48L46 12' stroke='#a8763f' stroke-width='5' stroke-linecap='round'/><path d='M40 10c4-4 12-2 12 4s-8 8-12 4z' fill='#8d9296' ${O}/><path d='M18 48l14-18' stroke='#7a5230' stroke-width='4'/>`),
  house: svg(`<path d='M10 30L32 10l22 20v26H10z' fill='#e8c9a0' ${O}/><path d='M6 32L32 8l26 24' fill='none' stroke='#b3412e' stroke-width='5' stroke-linecap='round' stroke-linejoin='round'/><rect x='27' y='40' width='10' height='16' fill='#8b5a3a' ${O}/>`),
  loom: svg(`<path d='M12 10v46M52 10v46M8 14h48M8 50h48' ${O} stroke-width='4'/><path d='M18 14v36M24 14v36M30 14v36M36 14v36M42 14v36M48 14v36' stroke='#c46a3a' stroke-width='2'/><path d='M14 32h36' stroke='#6aa84f' stroke-width='5'/>`),
  timemachine: svg(`<rect x='10' y='14' width='44' height='40' rx='6' fill='#8d9aa8' ${O}/><circle cx='32' cy='34' r='12' fill='#cfe6f6' ${O}/><path d='M32 26v8l6 4' ${O} fill='none'/><circle cx='16' cy='20' r='2.5' fill='#f2d45c'/><circle cx='48' cy='20' r='2.5' fill='#e0605a'/>`),
  carpet: svg(`<rect x='8' y='14' width='48' height='36' rx='3' fill='#e3a94f' ${O}/><rect x='15' y='21' width='34' height='22' fill='none' stroke='#f6d898' stroke-width='3' stroke-dasharray='6 4'/><path d='M8 18H4M8 26H4M8 34H4M8 42H4M56 18h4M56 26h4M56 34h4M56 42h4' stroke='#b07a2e' stroke-width='2'/>`),
  urn: svg(`<path d='M24 8h16v6c8 4 12 12 12 20 0 12-8 22-20 22S12 46 12 34c0-8 4-16 12-20z' fill='#c97b4a' ${O}/><path d='M16 34h32' stroke='#7a3f22' stroke-width='3'/>`),
});
ICONS.reed = ICONS.papyrus; // the plant (papyrus itself is a pile of sheets)
Object.assign(ICONS, BOOK_ICONS); // these drawings win from the simple ones above
ICONS.furbed = ICONS.bed;
ICONS.plate = ICONS.bowl;
ICONS.pony = ICONS.horse;
ICONS.campfire = ICONS.fire;

// Words (English plural / Dutch / near-synonyms) → icon key.
const ALIAS = {
  trees: 'tree', boom: 'tree', bomen: 'tree', oak: 'tree', eik: 'tree', 'palm tree': 'palm', palmboom: 'palm', palmtree: 'palm',
  dennenboom: 'pine', spruce: 'pine', fir: 'pine', conifer: 'pine', kerstboom: 'pine',
  bush: 'shrub', bushes: 'shrub', struik: 'shrub', struiken: 'shrub', hedge: 'shrub', heg: 'shrub', haag: 'shrub',
  'potted plant': 'plant', kamerplant: 'plant', potplant: 'plant', fern: 'plant', varen: 'plant',
  bloem: 'flower', bloemen: 'flower', flowers: 'flower', rose: 'flower', roos: 'flower', tulip: 'flower', tulp: 'flower',
  stone: 'rock', boulder: 'rock', rocks: 'rock', kei: 'rock', rots: 'rock', steen: 'rock', keien: 'rock',
  logs: 'log', boomstam: 'log', firewood: 'log', brandhout: 'log', hooi: 'hay', hooibaal: 'hay', haybale: 'hay',
  haai: 'shark', vis: 'fish', paard: 'horse', paarden: 'horse', horses: 'horse', ezel: 'donkey', mule: 'donkey',
  buffalo: 'bison', bizon: 'bison', buffel: 'bison', ox: 'cow', koe: 'cow', bull: 'cow', stier: 'cow', schaap: 'sheep', varken: 'pig',
  kip: 'chicken', rooster: 'chicken', haan: 'chicken', hond: 'dog', kat: 'cat',
  kluis: 'safe', brandkast: 'safe', 'safe box': 'safe', strongbox: 'safe', geldkist: 'safe',
  dynamiet: 'dynamite', tnt: 'dynamite', explosives: 'dynamite', springstof: 'dynamite', 'dynamite crate': 'dynamite',
  kassa: 'register', 'cash register': 'register', till: 'register', kasregister: 'register',
  toonbank: 'counter', balie: 'counter', bar: 'counter', bureautafel: 'desk', werkbank: 'table', workbench: 'table',
  kist: 'box', kisten: 'box', schatkist: 'chest', 'treasure chest': 'chest', treasure: 'chest', trunk: 'chest', koffer: 'chest',
  doos: 'box', krat: 'crate', kratten: 'crate', crates: 'crate', boxes: 'box', package: 'box', pakket: 'box',
  ton: 'barrel', vat: 'barrel', barrels: 'barrel', keg: 'barrel', cask: 'barrel', tonnen: 'barrel',
  mand: 'basket', manden: 'basket', baskets: 'basket', zak: 'bag', sack: 'bag', bags: 'bag', zakken: 'bag', sac: 'bag', meelzak: 'bag',
  emmer: 'bucket', pail: 'bucket', kom: 'bowl', schaal: 'bowl', plate: 'bowl', bord: 'bowl', dish: 'bowl', trough: 'bowl', trog: 'bowl',
  pan: 'pot', ketel: 'pot', cauldron: 'pot', kookpot: 'pot', kettle: 'pot',
  stoel: 'chair', stoelen: 'chair', chairs: 'chair', seat: 'chair', fauteuil: 'armchair', leunstoel: 'armchair', 'arm chair': 'armchair',
  kruk: 'stool', bankje: 'bench', bank: 'sofa', couch: 'sofa', settee: 'sofa',
  tafel: 'table', tafels: 'table', tables: 'table', bureau: 'desk', bed: 'bed', bedden: 'bed', beds: 'bed', cot: 'bed', bunk: 'bed', 
  kast: 'cabinet', cupboard: 'cabinet', wardrobe: 'cabinet', closet: 'cabinet', kledingkast: 'cabinet', dresser: 'cabinet', commode: 'cabinet', shelf: 'bookshelf', boekenkast: 'bookshelf', bookcase: 'bookshelf', shelves: 'bookshelf', plank: 'bookshelf',
  kachel: 'stove', heater: 'stove', fornuis: 'oven', range: 'oven', cooker: 'oven', haard: 'fireplace', openhaard: 'fireplace', chimney: 'fireplace',
  vuur: 'fire', kampvuur: 'fire', bonfire: 'fire', vlam: 'fire', flames: 'fire',
  lamp: 'lamp', lampen: 'lamp', 'floor lamp': 'lamp', lantaarn: 'lantern', lantaren: 'lantern', torch: 'lantern', fakkel: 'lantern', kaars: 'candle', candles: 'candle',
  piano: 'piano', televisie: 'tv', television: 'tv', computer: 'computer', laptop: 'computer', klok: 'clock', spiegel: 'mirror',
  wc: 'toilet', bad: 'bath', bathtub: 'bath', badkuip: 'bath', shower: 'bath', douche: 'bath', wasbak: 'sink', gootsteen: 'sink', aanrecht: 'sink', koelkast: 'fridge', refrigerator: 'fridge',
  deur: 'door', raam: 'window', standbeeld: 'statue', beeld: 'statue', bust: 'statue', fontein: 'fountain', put: 'well', waterput: 'well',
  graf: 'grave', tombstone: 'grave', grafsteen: 'grave', gravestone: 'grave', schedel: 'skull', botten: 'bones',
  tent: 'tent', tenten: 'tent', anker: 'anchor', kanon: 'cannon', wiel: 'wheel', rad: 'wheel', helm: 'wheel', 'ship wheel': 'wheel', stuurwiel: 'wheel',
  wagen: 'wagon', kar: 'wagon', cart: 'wagon', huifkar: 'wagon', carriage: 'wagon', koets: 'wagon', auto: 'car', fiets: 'bicycle', bike: 'bicycle',
  parasol: 'umbrella', paraplu: 'umbrella', reddingsboei: 'lifebuoy', boei: 'lifebuoy', buoy: 'lifebuoy',
  vlot: 'raft', boot: 'boat', bootje: 'boat', sloep: 'rowboat', roeiboot: 'rowboat', canoe: 'rowboat', kano: 'rowboat', kayak: 'rowboat',
  zon: 'sun', ra: 'sun', boog: 'bow', 'pijl en boog': 'bow', bijl: 'axe', 'stenen bijl': 'axe', hatchet: 'axe',
  wolven: 'wolf', jakhals: 'wolf', jackal: 'wolf', anubis: 'wolf', everzwijn: 'boar', 'wild boar': 'boar', zwijn: 'boar',
  sabeltandtijger: 'tiger', sabretooth: 'tiger', 'sabre-tooth tiger': 'tiger', tijger: 'tiger', kruik: 'jug', pilaar: 'pillar', zuil: 'pillar', column: 'pillar',
  kameel: 'camel', dromedaris: 'camel', krokodil: 'crocodile', sarcofaag: 'sarcophagus', mummie: 'sarcophagus', modderplas: 'puddle', modder: 'puddle', mud: 'puddle', plas: 'puddle',
  wapenrek: 'weaponrack', 'weapon rack': 'weaponrack', kolen: 'coal', steenkool: 'coal', hangmat: 'hammock', bot: 'bones', bone: 'bones',
  bessen: 'basket', berries: 'basket',
  'open chest': 'openchest', 'covered wagon': 'coveredwagon', huifwagen: 'coveredwagon', spar: 'pine', 'bare tree': 'baretree', 'round table': 'roundtable', rack: 'weaponrack', speerrek: 'weaponrack', steenpuin: 'rubble', puin: 'rubble', debris: 'rubble', mammoet: 'mammoth', beer: 'bear', aap: 'monkey', schelp: 'shell', wak: 'hole', 'ice hole': 'hole',
  papyrusstengels: 'reed', riet: 'reed', reeds: 'reed', papyrusrollen: 'scrolls', scroll: 'scrolls', rollen: 'scrolls', waterlelie: 'lily', 'water lily': 'lily', lotus: 'lily', graan: 'grain', korenschoof: 'grain', wheat: 'grain', tarwe: 'grain',
  zandsteen: 'block', 'blok zandsteen': 'block', 'stone block': 'block', sfinx: 'sphinx', doodskist: 'coffin', gouderts: 'gold', goud: 'gold', 'gold ore': 'gold', nugget: 'gold', bloed: 'blood', 'plas bloed': 'blood',
  katapult: 'catapult', cadeau: 'gift', cadeautje: 'gift', present: 'gift', bokszak: 'punchbag', 'punching bag': 'punchbag', kluisje: 'locker', kluisjes: 'locker', olievlek: 'oil', olie: 'oil', 'oil spill': 'oil', benzinepomp: 'pump', tankstation: 'pump', 'gas pump': 'pump', 'petrol pump': 'pump',
  handdoek: 'towel', leeuw: 'lion', pompoen: 'pumpkin', vuilnisbak: 'bin', prullenbak: 'bin', 'trash can': 'bin', 'garbage can': 'bin', trash: 'bin', huis: 'house', hut: 'house', weefgetouw: 'loom', tijdmachine: 'timemachine', 'time machine': 'timemachine', vaas: 'vase', amfoor: 'urn',
  stall: 'counter', stand: 'counter', kraam: 'counter', mijnkarretje: 'minecart', 'mine cart': 'minecart', agaves: 'agave', waterrad: 'waterwheel', 'water wheel': 'waterwheel', rijtuig: 'wagon', os: 'ox', bizons: 'bison',
  touw: 'rope', boek: 'book', books: 'book', boeken: 'book', edelsteen: 'gem', diamond: 'gem', diamant: 'gem', jewel: 'gem', sleutel: 'key', fles: 'bottle',
};

// exact: only the word itself (or its plural), not a drawing that merely ends the same ("lighthouse" → house)
function iconKey(word, exact = false) {
  let w = String(word || '').toLowerCase().trim().replace(/[_-]+/g, ' ');
  if (ICONS[w]) return w;
  if (ALIAS[w]) return ALIAS[w];
  w = w.replace(/\s+/g, '');
  if (ICONS[w]) return w;
  if (ALIAS[w]) return ALIAS[w];
  // simple plural / diminutive stripping
  for (const cut of [/s$/, /es$/, /en$/, /je$/, /tje$/]) {
    const s = w.replace(cut, '');
    if (ICONS[s]) return s;
    if (ALIAS[s]) return ALIAS[s];
  }
  if (exact) return null;
  // last word of a compound ("wooden chair", "eettafel")
  for (const k of Object.keys(ICONS)) if (k.length >= 4 && w.endsWith(k)) return k;
  for (const k of Object.keys(ALIAS)) if (k.length >= 4 && w.endsWith(k)) return ALIAS[k];
  return null;
}

// The drawing of an object. A thing without a drawing of its own can name the one that looks most like it as `standIn`;
// that only counts until its own drawing is added here.
const drawingOf = (type, iconHint, o) => iconKey(iconHint) || iconKey(type, true) || iconKey(o?.standIn) || iconKey(type);

// The kinds of things in a puzzle that have no drawing of their own: [{ name, standIn }] (standIn: the type drawn
// instead, or null for the neutral block)
export function missingDrawings(p) {
  const out = new Map();
  for (const o of p.objects || []) {
    if (o.type === 'mark' || iconKey(o.icon) || iconKey(o.type, true) || (!o.standIn && iconKey(o.type))) continue;
    if (!out.has(o.type)) out.set(o.type, { name: o.label || o.type, standIn: drawingOf(o.type, null, o) });
  }
  return [...out.values()];
}

// Generic fallbacks: a neutral block (can't stand there) or a cushion (can stand there). No words.
const GENERIC_SOLID = svg(`<rect x='12' y='12' width='40' height='40' rx='8' fill='#b9b2a6' ${O}/><path d='M20 20h24' stroke='#d9d3c9' stroke-width='3' stroke-linecap='round'/>`);
const GENERIC_OCC = svg(`<rect x='12' y='16' width='40' height='32' rx='10' fill='#e6c9a1' ${O}/><path d='M20 32h24' stroke='#c9a77a' stroke-width='3' stroke-linecap='round'/>`);

// The books colour the furniture per puzzle (purple tables, cream armchairs, a red blanket). An object can carry
// `color` (its main colour) and `color2` (a plant's pot, the books in a bookcase); each drawing says which of its
// fixed colours those replace: [part, shade]. Drawings without an entry change their first fill.
const TINTS = {
  chair: { '#c48a52': [1, 0], '#d99b5e': [1, 0.18], '#9a6634': [1, -0.25] },
  armchair: { '#c98f7c': [1, 0], '#b77a67': [1, -0.06], '#dba796': [1, 0.22], '#a86c5a': [1, -0.28] },
  table: { '#b98552': [1, 0], '#97683b': [1, -0.12] },
  bed: { '#7aa3c9': [1, 0], '#5f87ad': [1, -0.2] },
  bookshelf: { '#8a6747': [1, 0], '#d9534f': [2, 0], '#5b8fd1': [2, -0.18], '#e8c55a': [2, 0.3], '#6aa84f': [2, -0.08], '#c27bd1': [2, 0.15] },
  box: { '#d1a46a': [1, 0], '#a87a43': [1, -0.25] },
  gift: { '#ee9db4': [1, -0.05], '#f6bccb': [1, 0.2] },
  locker: { '#7d90b5': [1, -0.1], '#95a7c9': [1, 0.1] },
  tree: { '#6aa84f': [1, 0], '#8cc56d': [1, 0.25] },
  shrub: { '#7aa65a': [1, 0], '#a3c97f': [1, 0.3] },
  register: { '#b89a5a': [1, 0], '#d9c58e': [1, 0.2] },
  tv: { '#3b3f45': [1, 0], '#5a616b': [1, 0.12] },
  plant: { '#5c9b3a': [1, 0], '#c46a3a': [2, 0] },
  palm: { '#5c9b3a': [1, 0], '#7dba57': [1, 0.2], '#a8763f': [2, 0], '#7f562b': [2, -0.25] },
  shark: { '#5d6670': [1, 0] },
  cannon: { '#4a4f55': [1, 0], '#a8763f': [2, 0] },
  ...BOOK_TINTS,
  reed: { '#5c9b3a': [1, -0.25], '#9cc56d': [1, 0] },
};
const rgbOf = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const lightness = (h) => { const [r, g, b] = rgbOf(h); return r * 0.3 + g * 0.59 + b * 0.11; };
function sameHue(h1, h2) {
  const [a, b] = [h1, h2].map((h) => { const l = lightness(h); return rgbOf(h).map((v) => (v - l) / (l + 40)); });
  const [la, lb] = [Math.hypot(...a), Math.hypot(...b)];
  if (la < 0.09 || lb < 0.09) return Math.abs(la - lb) < 0.09; // greys go with greys
  return a.reduce((t, v, i) => t + v * b[i], 0) / (la * lb) > 0.85;
}
function shadeBetween(from, to) { // how much lighter (+) or darker (-) `to` is, as shade() takes it
  const [f, t] = [lightness(from), lightness(to)];
  return t < f ? t / f - 1 : (t - f) / Math.max(1, 255 - f);
}
const tinted = new Map();
function tint(markup, key, color, color2) {
  const c = isColor(color) ? color : null;
  const c2 = isColor(color2) ? color2 : null;
  if (!c && !c2) return markup;
  const id = `${key}|${c}|${c2}`;
  if (tinted.has(id)) return tinted.get(id);
  let map = TINTS[key];
  if (!map) {
    // no list of its own: the first fill is the main colour, and what has the same hue (planks, manes, highlights) follows
    const first = /fill='(#[0-9a-f]{6})'/i.exec(markup.replace(/fill='#3b2f29'/gi, ''))?.[1];
    map = {};
    for (const h of first ? markup.match(/#[0-9a-f]{6}/gi) : []) if (h.toLowerCase() !== '#3b2f29' && sameHue(h, first)) map[h] = [1, shadeBetween(first, h)];
  }
  const out = markup.replace(/#[0-9a-f]{6}/gi, (h) => {
    const m = map[h.toLowerCase()] || map[h];
    const base = m && (m[0] === 1 ? c : c2);
    return base ? shade(base, m[1]) : h;
  });
  tinted.set(id, out);
  return out;
}

// o: the object, for its own colours
export function objectIcon(type, iconHint, occupiable = true, o = null) {
  const key = drawingOf(type, iconHint, o);
  if (key) return o ? tint(ICONS[key], key, o.color, o.color2) : ICONS[key];
  return occupiable === false ? GENERIC_SOLID : GENERIC_OCC;
}

// An icon over several squares: crop it to its drawing and let it fill the object's block; turn it a quarter
// when its long side runs the other way (a sarcophagus over two squares side by side lies down).
const iconBoxes = new Map();
function iconBox(markup) {
  if (iconBoxes.has(markup)) return iconBoxes.get(markup);
  let box = [0, 0, 64, 64];
  try {
    const host = document.createElement('div');
    host.style.cssText = 'position:absolute;left:-9999px;top:0;width:64px;height:64px;visibility:hidden';
    host.innerHTML = markup.replace('<svg ', "<svg xmlns='http://www.w3.org/2000/svg' width='64' height='64' ");
    document.body.appendChild(host);
    const b = host.firstElementChild.getBBox();
    host.remove();
    if (b.width > 4 && b.height > 4) box = [b.x - 2, b.y - 2, b.width + 4, b.height + 4];
  } catch { /* no layout (tests): keep the full box */ }
  iconBoxes.set(markup, box);
  return box;
}
export function fitIconSvg(markup, w, h) {
  const inner = markup.replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '');
  const [x, y, bw, bh] = iconBox(markup);
  const turn = w !== h && (w > h) !== (bw > bh) && Math.abs(bw - bh) > bw * 0.15;
  // the drawing fills every square of the object, as a table does (a sphinx over 2×4 squares is 2×4 squares big),
  // turned a quarter when that stretches it less
  if (!turn) return `<svg viewBox='${x} ${y} ${bw} ${bh}' preserveAspectRatio='none' aria-hidden='true'>${inner}</svg>`;
  return `<svg viewBox='0 0 ${bh} ${bw}' preserveAspectRatio='none' aria-hidden='true'><g transform='translate(${bh} 0) rotate(90) translate(${-x} ${-y})'>${inner}</g></svg>`;
}

// Objects that are one thing over several squares (a bed, a table, a sphinx): squares painted in one stroke join
// one object. Everything else (a chair, a shrub, a tree) is one thing per square, also side by side.
const SPANNING = new Set(['bed', 'sofa', 'bench', 'bookshelf', 'cabinet', 'piano', 'bath', 'stove', 'oven', 'wagon', 'raft',
  'sarcophagus', 'coffin', 'sphinx', 'hammock', 'car', 'workbench', 'well', 'mammoth', 'boat', 'ship', 'canoe', 'cart',
  'carriage', 'train', 'tent', 'counter', 'desk', 'bar', 'altar', 'stand', 'wheel', 'pool', 'fountain', 'bridge',
  'coveredwagon', 'minecart', 'roundtable', 'waterwheel']);
export function spansSquares(type, iconHint) {
  const key = iconKey(iconHint) || iconKey(type) || String(type || '').toLowerCase();
  return key !== 'armchair' && (SPANNING.has(key) || key in PLATES);
}

export function hasIcon(word) {
  return !!iconKey(word);
}

// Canonical object types (offered in the editor and to the scanner).
// (a rug is not an object but terrain "carpet": things can stand on it)
// (nor are these: other drawings of a type, given as its `icon`, so that clues keep saying "a tree", "a bed")
const ICON_VARIANTS = ['baretree', 'hydrangea', 'berrybush', 'agave', 'falconstatue', 'jackalstatue', 'openchest', 'opensafe', 'sidecannon', 'coveredwagon', 'minecart', 'scrolls', 'furbed', 'roundtable', 'waterwheel'];
export const OBJECT_TYPES = Object.keys(ICONS).filter((k) => !['pony', 'campfire', 'plate', 'carpet', ...ICON_VARIANTS].includes(k));

// ---------------------------------------------------------------- ships
// A wooden hull filling a w×h block of cells (100 units per cell): round stern, pointed bow, plank deck.
export function shipSvg(w, h, id = 's', deck = null) {
  const deckFill = isColor(deck) ? deck : '#ead1a0';
  const deckLine = isColor(deck) ? shade(deck, -0.16) : '#c9a56d';
  const horiz = w >= h;
  const L = (horiz ? w : h) * 100; // length
  const B = (horiz ? h : w) * 100; // beam
  const i = 7;
  const stern = Math.min(B / 2 - i, 55);
  const bow = Math.min(L * 0.3, B * 0.75, 110);
  const hull = (k) => {
    const t = i + k;
    const b = B - i - k;
    const m = B / 2;
    const sx = i + k;
    const bx = L - i - k;
    return `M${sx + stern},${t} L${bx - bow},${t} Q${bx - bow * 0.25},${t} ${bx},${m} Q${bx - bow * 0.25},${b} ${bx - bow},${b} L${sx + stern},${b} Q${sx},${b} ${sx},${m} Q${sx},${t} ${sx + stern},${t} Z`;
  };
  const pid = `deck-${String(id).replace(/[^\w-]/g, '')}`;
  const planks = Array.from({ length: Math.floor(B / 34) }, (_, n) => `<path d='M0 ${(n + 1) * 34}H${L}' stroke='${deckLine}' stroke-width='2'/>`).join('');
  const g = `<defs><clipPath id='${pid}'><path d='${hull(16)}'/></clipPath></defs>
    <path d='${hull(0)}' fill='#7a4b26' stroke='#2e2420' stroke-width='9' stroke-linejoin='round'/>
    <path d='${hull(16)}' fill='${deckFill}' stroke='#5a3a1e' stroke-width='3'/>
    <g clip-path='url(#${pid})'>${planks}</g>`;
  const tr = horiz ? '' : ` transform='translate(${w * 100},0) rotate(90)'`;
  return `<svg viewBox='0 0 ${w * 100} ${h * 100}' preserveAspectRatio='none' aria-hidden='true'><g${tr}>${g}</g></svg>`;
}

// Deterministic avatar colours for suspects without a portrait.
const AVATAR = ['#e07a5f', '#3d85c6', '#81b29a', '#f2cc8f', '#9b5de5', '#f15bb5', '#00bbf9', '#8d6e63', '#43aa8b', '#f8961e'];
export function avatarColor(i) {
  return AVATAR[i % AVATAR.length];
}

// Dutch names of the object types (editor labels).
export const OBJECT_NL = {
  carpet: 'tapijt', bookcase: 'boekenkast', gold: 'goud', cart: 'kar', monkey: 'aap', ra: 'beeld van Ra', anubis: 'beeld van Anubis', bush: 'struik', blood: 'bloedvlek', lava: 'lava', rack: 'rek', sabretooth: 'sabeltandtijger', mammoth: 'mammoet', block: 'blok', house: 'huis',
  tree: 'boom', pine: 'spar', baretree: 'kale boom', hydrangea: 'hortensia', reed: 'riet', papyrus: 'papyrus', scrolls: 'papyrusrollen', falconstatue: 'valkenbeeld', jackalstatue: 'jakhalsbeeld', openchest: 'open schatkist', opensafe: 'open kluis', sidecannon: 'kanon (zijkant)', ox: 'os', coveredwagon: 'huifkar', roundtable: 'ronde tafel', furbed: 'bed met vacht', berrybush: 'bessenstruik', agave: 'agave', minecart: 'mijnkarretje', tub: 'kuip', waterwheel: 'waterrad', palm: 'palm', shrub: 'struik', plant: 'plant', flower: 'bloem', cactus: 'cactus', rock: 'rots', log: 'boomstam', hay: 'hooi',
  shark: 'haai', fish: 'vis', horse: 'paard', donkey: 'ezel', bison: 'bizon', cow: 'koe', sheep: 'schaap', pig: 'varken', chicken: 'kip', dog: 'hond', cat: 'kat',
  chest: 'kist', safe: 'kluis', dynamite: 'dynamiet', register: 'kassa', counter: 'toonbank', box: 'doos', barrel: 'ton', basket: 'mand', bag: 'zak', bucket: 'emmer', bowl: 'schaal', pot: 'pan',
  chair: 'stoel', armchair: 'fauteuil', stool: 'kruk', bench: 'bankje', table: 'tafel', desk: 'bureau', bed: 'bed', sofa: 'bank', cabinet: 'kast', bookshelf: 'boekenkast',
  stove: 'kachel', oven: 'fornuis', fireplace: 'haard', fire: 'vuur', lamp: 'lamp', lantern: 'lantaarn', candle: 'kaars', piano: 'piano', tv: 'tv', computer: 'computer',
  clock: 'klok', mirror: 'spiegel', toilet: 'wc', bath: 'bad', sink: 'wasbak', fridge: 'koelkast', door: 'deur', window: 'raam', statue: 'beeld', fountain: 'fontein',
  well: 'put', grave: 'graf', skull: 'schedel', tent: 'tent', anchor: 'anker', cannon: 'kanon', wheel: 'stuurwiel', wagon: 'kar', car: 'auto', bicycle: 'fiets',
  umbrella: 'parasol', lifebuoy: 'reddingsboei', raft: 'vlot', boat: 'boot', rowboat: 'roeiboot', rope: 'touw', book: 'boek', gem: 'edelsteen', key: 'sleutel', bottle: 'fles', sun: 'zon', bow: 'boog', axe: 'bijl', camel: 'kameel', crocodile: 'krokodil', obelisk: 'obelisk', sarcophagus: 'sarcofaag', pillar: 'pilaar', puddle: 'modderplas', weaponrack: 'wapenrek', jug: 'kruik', boar: 'everzwijn', tiger: 'sabeltandtijger', wolf: 'wolf', bones: 'botten', coal: 'kolen', hammock: 'hangmat',
  gift: 'cadeau', punchbag: 'bokszak', locker: 'kluisje', oil: 'olievlek', pump: 'benzinepomp', vase: 'vaas', towel: 'handdoek', lion: 'leeuw', pumpkin: 'pompoen', bin: 'vuilnisbak', crate: 'krat', rubble: 'puin', catapult: 'katapult', urn: 'urn',
};

// ---------------------------------------------------------------- multi-square furniture
// Furniture and other big things that cover several squares (tables, beds, sofas, bookcases, a piano, a bath, …)
// are drawn as ONE piece in the exact shape of those squares (also an L or a T), instead of one small icon.
// Geometry: the object's bounding box is w×h squares of 100 units; `has(r,c)` tells whether a square belongs to it.
const OUT = `stroke='#3b2f29' stroke-width='5' stroke-linejoin='round'`;
// a woven rug: an inner border line around the whole shape
function carpetDecor(g) {
  return g.cells.map(([r, c]) => `<rect x='${c * 100 + 18}' y='${r * 100 + 18}' width='64' height='64' fill='none' stroke='#f6d898' stroke-width='5' stroke-dasharray='10 7'/>`).join('');
}

const PLATES = {
  table: { top: '#b98552', side: '#7d5530', grain: '#97683b' },
  carpet: { top: '#e3a94f', side: '#b07a2e', gap: 6, decor: carpetDecor },
  towel: { top: '#cbb9e6', side: '#9a86bd', gap: 8, decor: carpetDecor },
  desk: { top: '#a8763f', side: '#6f4a24', grain: '#8a5f31' },
  counter: { top: '#9c6b3c', side: '#5f3f1f', grain: '#7d5530' },
  bench: { top: '#d99b5e', side: '#a8763f', grain: '#b97f45', gap: 14 },
  raft: { top: '#c9a26b', side: '#8a6a3a', grain: '#a5834f' },
  wagon: { top: '#c48a52', side: '#8a5a2c', grain: '#a06d3c', decor: wagonDecor },
  bed: { top: '#f3efe6', side: '#a8763f', decor: bedDecor },
  furbed: { top: '#ead9c4', side: '#7a5a3c', decor: furBedDecor },
  sofa: { top: '#98b5d6', side: '#5f7fa3', decor: sofaDecor },
  armchair: { top: '#c98a6b', side: '#8f5a43', decor: sofaDecor },
  bookshelf: { top: '#8a6747', side: '#5a412b', decor: shelfDecor },
  cabinet: { top: '#8a6747', side: '#5a412b', decor: cabinetDecor },
  piano: { top: '#34302e', side: '#141211', decor: pianoDecor },
  bath: { top: '#f4f6f8', side: '#aab4bf', decor: bathDecor },
  stove: { top: '#5d5f63', side: '#2f3033', decor: stoveDecor },
  oven: { top: '#5d5f63', side: '#2f3033', decor: stoveDecor },
};

// rectangles whose union is the object's shape, `m` units inside the outer border (inner seams stay closed)
function shapeRects(g, m, mb = 0) {
  return g.cells.map(([r, c]) => {
    // inner seams overlap a little, so no hairline shows between two squares of one piece
    const x0 = c * 100 + (g.has(r, c - 1) ? -1 : m);
    const x1 = (c + 1) * 100 - (g.has(r, c + 1) ? -1 : m);
    const y0 = r * 100 + (g.has(r - 1, c) ? -1 : m);
    const y1 = (r + 1) * 100 - (g.has(r + 1, c) ? -1 : m + mb);
    return [x0, y0, x1 - x0, y1 - y0];
  });
}
const rectsSvg = (rects, dy = 0) => rects.map(([x, y, w, h]) => `<rect x='${x}' y='${y + dy}' width='${w}' height='${h}'/>`).join('');
// a filled shape with one outline around the whole union (outline drawn first, fill on top hides inner seams)
const blob = (rects, fill, dy = 0) => `<g fill='${fill}' ${OUT}>${rectsSvg(rects, dy)}</g><g fill='${fill}'>${rectsSvg(rects, dy)}</g>`;

// the "head" square: where a bed has its pillow, a sofa its back, a piano its keys (top/left end of the shape)
const firstCell = (g) => g.cells.slice().sort((a, b) => (g.horiz ? a[1] - b[1] || a[0] - b[0] : a[0] - b[0] || a[1] - b[1]))[0];

function bedDecor(g) {
  const [hr, hc] = firstCell(g);
  const blanket = shapeRects({ ...g, cells: g.cells.filter(([r, c]) => r !== hr || c !== hc), has: g.has }, 16, 8)
    .map(([x, y, w, h]) => [x, y, w, h]);
  const px = hc * 100 + 18;
  const py = hr * 100 + 18;
  const col = g.st.blanket || '#7aa3c9';
  return `${blob(blanket, col)}<g clip-path='url(#${g.id})'><path d='${g.cells.map(([r, c]) => (g.horiz ? `M${c * 100 + 50} ${r * 100}v100` : `M${c * 100} ${r * 100 + 50}h100`)).join('')}' stroke='${shade(col, 0.25)}' stroke-width='3'/></g>
    <rect x='${px}' y='${py}' width='${g.horiz ? 30 : 64}' height='${g.horiz ? 64 : 30}' rx='9' fill='#fff' stroke='#3b2f29' stroke-width='4'/>`;
}
// the prehistoric bed: a hide with a ragged edge instead of a blanket, and a fur pillow
function furBedDecor(g) {
  const col = g.st.blanket || '#b58a6a';
  const [W, H] = [g.w * 100, g.h * 100];
  const [len, wid] = g.horiz ? [W, H] : [H, W];
  const at = (u, v) => (g.horiz ? `${u} ${v}` : `${v} ${u}`); // u: from the pillow to the foot
  const hide = [[len * 0.44, 22], [len * 0.52, 12], [len * 0.6, 20], [len * 0.72, 8], [len * 0.82, 18], [len * 0.93, 6], [len - 14, 26], [len - 22, wid * 0.4], [len - 8, wid * 0.55], [len - 18, wid - 30],
    [len * 0.93, wid - 8], [len * 0.8, wid - 20], [len * 0.7, wid - 9], [len * 0.58, wid - 21], [len * 0.47, wid - 14], [len * 0.42, wid * 0.7], [len * 0.47, wid * 0.52], [len * 0.4, wid * 0.36]];
  const spots = [[0.58, 0.36, 7], [0.7, 0.62, 9], [0.83, 0.34, 8], [0.87, 0.68, 6], [0.57, 0.7, 5], [0.71, 0.3, 4]];
  const pil = [[20, 24], [30, 17], [46, 21], [58, 16], [64, 30], [60, wid * 0.5], [65, wid - 32], [54, wid - 20], [40, wid - 25], [26, wid - 19], [17, wid - 34], [21, wid * 0.5]];
  return `<path d='M${hide.map(([u, v]) => at(u, v)).join('L')}z' fill='${col}' stroke='#3b2f29' stroke-width='4.5' stroke-linejoin='round'/>`
    + `<g fill='${shade(col, -0.22)}'>${spots.map(([u, v, r]) => { const [x, y] = at(u * len, v * wid).split(' '); return `<circle cx='${x}' cy='${y}' r='${r}'/>`; }).join('')}</g>`
    + `<path d='M${pil.map(([u, v]) => at(u, v)).join('L')}z' fill='${shade(col, 0.45)}' stroke='#3b2f29' stroke-width='4' stroke-linejoin='round'/>`;
}
function sofaDecor(g) {
  // back rest along the outer top edge (left edge when the sofa stands vertically), seams between the cushions
  const back = [];
  for (const [r, c] of g.cells) {
    if (g.horiz && !g.has(r - 1, c)) back.push([c * 100 + (g.has(r, c - 1) ? 0 : 9), r * 100 + 9, 100 - (g.has(r, c - 1) ? 0 : 9) - (g.has(r, c + 1) ? 0 : 9), 26]);
    if (!g.horiz && !g.has(r, c - 1)) back.push([c * 100 + 9, r * 100 + (g.has(r - 1, c) ? 0 : 9), 26, 100 - (g.has(r - 1, c) ? 0 : 9) - (g.has(r + 1, c) ? 0 : 17)]);
  }
  const seams = g.cells.filter(([r, c]) => (g.horiz ? g.has(r, c + 1) : g.has(r + 1, c)))
    .map(([r, c]) => (g.horiz ? `M${(c + 1) * 100} ${r * 100 + 40}v45` : `M${c * 100 + 40} ${(r + 1) * 100}h45`)).join('');
  return `${blob(back, g.st.side)}<path d='${seams}' stroke='${g.st.side}' stroke-width='4' stroke-linecap='round'/>`;
}
function shelfDecor(g) {
  const b = g.st.second;
  const colors = b ? [b, shade(b, -0.18), shade(b, 0.3), shade(b, -0.08), shade(b, 0.15)] : ['#d9534f', '#5b8fd1', '#e8c55a', '#6aa84f', '#c27bd1'];
  return g.cells.map(([r, c], i) => {
    const x = c * 100;
    const y = r * 100;
    let out = `<path d='M${x + 14} ${y + 40}h72M${x + 14} ${y + 66}h72' stroke='#3b2f29' stroke-width='3'/>`;
    for (let k = 0; k < 5; k++) out += `<rect x='${x + 18 + k * 13}' y='${y + 20 + (k % 2) * 3}' width='9' height='${20 - (k % 2) * 3}' fill='${colors[(k + i) % 5]}' stroke='#3b2f29' stroke-width='1.5'/>`;
    for (let k = 0; k < 4; k++) out += `<rect x='${x + 24 + k * 14}' y='${y + 46}' width='9' height='20' fill='${colors[(k + i + 2) % 5]}' stroke='#3b2f29' stroke-width='1.5'/>`;
    return out;
  }).join('');
}
function cabinetDecor(g) {
  return g.cells.map(([r, c]) => {
    const x = c * 100;
    const y = r * 100;
    return `<rect x='${x + 18}' y='${y + 18}' width='30' height='58' rx='2' fill='#a07b57' stroke='#3b2f29' stroke-width='2.5'/><rect x='${x + 52}' y='${y + 18}' width='30' height='58' rx='2' fill='#a07b57' stroke='#3b2f29' stroke-width='2.5'/><circle cx='${x + 44}' cy='${y + 47}' r='3' fill='#e8c55a'/><circle cx='${x + 56}' cy='${y + 47}' r='3' fill='#e8c55a'/>`;
  }).join('');
}
function pianoDecor(g) {
  // keyboard along the outer bottom edge (right edge when vertical)
  const keys = [];
  for (const [r, c] of g.cells) {
    if (g.horiz && !g.has(r + 1, c)) keys.push([c * 100 + (g.has(r, c - 1) ? 0 : 14), r * 100 + 58, 100 - (g.has(r, c - 1) ? 0 : 14) - (g.has(r, c + 1) ? 0 : 14), 22]);
    if (!g.horiz && !g.has(r, c + 1)) keys.push([c * 100 + 58, r * 100 + (g.has(r - 1, c) ? 0 : 14), 22, 100 - (g.has(r - 1, c) ? 0 : 14) - (g.has(r + 1, c) ? 0 : 22)]);
  }
  const black = keys.map(([x, y, w, h]) => {
    let d = '';
    if (g.horiz) for (let k = x + 8; k < x + w - 4; k += 11) d += `M${k} ${y}v${h * 0.6}`;
    else for (let k = y + 8; k < y + h - 4; k += 11) d += `M${x} ${k}h${w * 0.6}`;
    return d;
  }).join('');
  return `${blob(keys, '#fbfaf6')}<path d='${black}' stroke='#141211' stroke-width='5'/>`;
}
function bathDecor(g) {
  return blob(shapeRects(g, 22, 8), '#8cc4e8') + g.cells.slice(0, 1).map(([r, c]) => `<circle cx='${c * 100 + 30}' cy='${r * 100 + 30}' r='5' fill='#c9ced6' stroke='#3b2f29' stroke-width='2'/>`).join('');
}
function stoveDecor(g) {
  return g.cells.map(([r, c]) => `<circle cx='${c * 100 + 34}' cy='${r * 100 + 38}' r='12' fill='#2a2b2e' stroke='#8a8d92' stroke-width='3'/><circle cx='${c * 100 + 66}' cy='${r * 100 + 38}' r='12' fill='#2a2b2e' stroke='#8a8d92' stroke-width='3'/>`).join('');
}
function wagonDecor(g) {
  // wheels at the four outer corners of the bounding box
  const W = g.w * 100;
  const H = g.h * 100;
  return [[18, 22], [W - 18, 22], [18, H - 26], [W - 18, H - 26]]
    .map(([x, y]) => `<circle cx='${x}' cy='${y}' r='13' fill='#6f4a24' stroke='#3b2f29' stroke-width='4'/><circle cx='${x}' cy='${y}' r='3' fill='#3b2f29'/>`).join('');
}

let plateSeq = 0;
// Types drawn in their own shape when they cover several squares.
// cells: [[r,c],...] of one object. Returns an SVG covering the object's bounding box, or null (use the icon).
export function objectShapeSvg(type, iconHint, cells, o = null) {
  const key = drawingOf(type, iconHint, o);
  if (key === 'sphinx' && cells?.length > 1) return sphinxSvg(cells);
  let st = PLATES[key];
  if (st && isColor(o?.color)) {
    // a bed keeps its frame and sheets: its colour is the blanket's
    st = key === 'bed' || key === 'furbed' ? { ...st, blanket: o.color }
      : { ...st, top: o.color, side: shade(o.color, -0.5), grain: null };
  }
  if (st && isColor(o?.color2)) st = { ...st, second: o.color2 };
  // (a table with its own colour is also drawn as a piece on one square: a flat top that fills it)
  if (!st || !cells || (cells.length < 2 && !(key === 'table' && isColor(o?.color)) && !hasItems(o))) return null;
  const r0 = Math.min(...cells.map((x) => x[0]));
  const c0 = Math.min(...cells.map((x) => x[1]));
  const local = cells.map(([r, c]) => [r - r0, c - c0]);
  const set = new Set(local.map(([r, c]) => `${r},${c}`));
  const h = Math.max(...local.map((x) => x[0])) + 1;
  const w = Math.max(...local.map((x) => x[1])) + 1;
  const g = { cells: local, has: (r, c) => set.has(`${r},${c}`), w, h, horiz: w >= h, st, id: `pl${++plateSeq}` };
  const body = shapeRects(g, st.gap || 9, 8);
  let grain = '';
  if (st.grain) {
    const d = [];
    if (g.horiz) for (let y = 25; y < h * 100; y += 25) d.push(`M0 ${y}H${w * 100}`);
    else for (let x = 25; x < w * 100; x += 25) d.push(`M${x} 0V${h * 100}`);
    grain = `<path d='${d.join('')}' stroke='${st.grain}' stroke-width='2.5' clip-path='url(#${g.id})'/>`;
  }
  return `<svg class='plate' viewBox='0 0 ${w * 100} ${h * 100}' preserveAspectRatio='none' aria-hidden='true'>
    <defs><clipPath id='${g.id}'>${rectsSvg(body)}</clipPath></defs>
    ${blob(body, st.side, 8)}${blob(body, st.top)}${grain}${st.decor ? st.decor(g) : ''}${hasItems(o) ? itemsSvg({ ...o, cells }, r0, c0) : ''}
  </svg>`;
}

// A sphinx over several squares, filling them as in the books: squares that stand upright show it from the front
// (the striped royal headdress around the face, the chest, the front paws reaching forward), squares that lie
// across show it from the side (lying lion's body, raised head, paws stretched out in front).
let sphinxSeq = 0;
function sphinxSvg(cells) {
  const W = (Math.max(...cells.map((x) => x[1])) - Math.min(...cells.map((x) => x[1])) + 1) * 100;
  const H = (Math.max(...cells.map((x) => x[0])) - Math.min(...cells.map((x) => x[0])) + 1) * 100;
  const id = `sx${++sphinxSeq}`;
  const S = `stroke='#3b2f29' stroke-width='3.5' stroke-linejoin='round' stroke-linecap='round'`;
  const L = `stroke='#3b2f29' stroke-width='2.5' stroke-linecap='round' fill='none'`;
  const stone = '#dcb877';
  const dark = '#c29a55';
  const blue = '#4f84c4';
  const gold = '#f2d45c';
  const m = 8;
  const stripes = (x0, x1, y0, y1, n) => {
    const d = [];
    for (let k = 1; k < n; k++) { const y = y0 + ((y1 - y0) * k) / n; d.push(`M${x0} ${y}H${x1}`); }
    return `<path d='${d.join('')}' stroke='${gold}' stroke-width='5' clip-path='url(#${id})'/>`;
  };
  // a face seen from the front (cx, cy: centre; r: half its width)
  const face = (cx, cy, r) => `<ellipse cx='${cx}' cy='${cy}' rx='${r}' ry='${r * 1.25}' fill='${stone}' ${S}/>`
    + `<path d='M${cx - r * 0.55} ${cy - r * 0.2}h${r * 0.35}M${cx + r * 0.2} ${cy - r * 0.2}h${r * 0.35}' ${L} stroke-width='4'/>`
    + `<path d='M${cx} ${cy - r * 0.05}v${r * 0.45}h${-r * 0.15}M${cx - r * 0.28} ${cy + r * 0.72}h${r * 0.56}' ${L}/>`
    + `<rect x='${cx - r * 0.16}' y='${cy + r * 1.2}' width='${r * 0.32}' height='${r * 0.55}' rx='${r * 0.1}' fill='${dark}' ${S}/>`;
  let art;
  if (H >= W) {
    const cx = W / 2;
    const hs = Math.min(W * 0.52, H * 0.4); // width of the headdress's top
    const hy = m + hs * 0.55; // centre of the face
    const lap = hy + hs * 0.95; // the headdress's lappets end on the chest
    const py0 = Math.max(lap - hs * 0.15, H * 0.56); // the paws start
    const pw = W * 0.3;
    // chest and shoulders behind the head, down to the paws
    const chest = `M${cx - W * 0.44} ${H - m} L${cx - W * 0.44} ${hy + hs * 0.6} Q${cx - W * 0.44} ${hy + hs * 0.25} ${cx - hs * 0.6} ${hy + hs * 0.2}`
      + ` L${cx + hs * 0.6} ${hy + hs * 0.2} Q${cx + W * 0.44} ${hy + hs * 0.25} ${cx + W * 0.44} ${hy + hs * 0.6} L${cx + W * 0.44} ${H - m} Z`;
    const paw = (x) => `<rect x='${x}' y='${py0}' width='${pw}' height='${H - m - py0}' rx='${pw * 0.45}' fill='${stone}' ${S}/>`
      + `<path d='M${x + pw * 0.3} ${H - m - 2}v${-pw * 0.3}M${x + pw * 0.5} ${H - m - 2}v${-pw * 0.34}M${x + pw * 0.7} ${H - m - 2}v${-pw * 0.3}' ${L}/>`;
    // the headdress: a rounded cap over the forehead, widening into lappets on both sides of the face
    const nemes = `M${cx - hs * 0.42} ${hy - hs * 0.32} Q${cx} ${hy - hs * 0.78} ${cx + hs * 0.42} ${hy - hs * 0.32}`
      + ` L${cx + hs * 0.7} ${lap} L${cx + hs * 0.3} ${lap} L${cx + hs * 0.3} ${hy + hs * 0.3}`
      + ` L${cx - hs * 0.3} ${hy + hs * 0.3} L${cx - hs * 0.3} ${lap} L${cx - hs * 0.7} ${lap} Z`;
    art = `<defs><clipPath id='${id}'><path d='${nemes}'/></clipPath></defs>`
      + `<path d='${chest}' fill='${dark}' ${S}/>`
      + `<path d='${nemes}' fill='${blue}'/>${stripes(cx - hs, cx + hs, hy - hs * 0.8, lap, 9)}<path d='${nemes}' fill='none' ${S}/>`
      + face(cx, hy, hs * 0.28)
      + `<path d='M${cx - hs * 0.3} ${hy - hs * 0.36}Q${cx} ${hy - hs * 0.5} ${cx + hs * 0.3} ${hy - hs * 0.36}' stroke='${gold}' stroke-width='6' fill='none'/>`
      + `<circle cx='${cx}' cy='${hy - hs * 0.5}' r='${hs * 0.07}' fill='${gold}' ${S}/>`
      + paw(cx - W * 0.44 + 2) + paw(cx + W * 0.44 - 2 - pw);
  } else {
    const g = H - m; // the ground
    const hs = Math.min(H * 0.62, W * 0.3); // height of the head
    const hx = W - m - hs * 0.95; // the head's back edge
    // the lion's body: haunch at the back, the back line, the shoulder under the head
    const body = `M${m + 4} ${g} C${m} ${g - H * 0.5} ${m + W * 0.1} ${g - H * 0.62} ${m + W * 0.22} ${g - H * 0.6}`
      + ` L${hx + hs * 0.1} ${g - H * 0.55} L${hx + hs * 0.35} ${g} Z`;
    const leg = `M${m + W * 0.16} ${g}c${-W * 0.02} ${-H * 0.3} ${W * 0.12} ${-H * 0.34} ${W * 0.16} ${-H * 0.1}`;
    const tail = `M${m + 6} ${g - H * 0.35}c${W * 0.05} ${-H * 0.12} ${W * 0.12} ${H * 0.02} ${W * 0.1} ${H * 0.12}`;
    const paws = `<rect x='${hx - hs * 0.1}' y='${g - H * 0.2}' width='${W - m - hx + hs * 0.1}' height='${H * 0.2}' rx='${H * 0.09}' fill='${stone}' ${S}/>`
      + `<path d='M${W - m - H * 0.06} ${g - 3}v${-H * 0.08}M${W - m - H * 0.12} ${g - 3}v${-H * 0.08}' ${L}/>`;
    // the head from the side: the headdress hanging behind it, the face looking ahead
    const ht = g - H * 0.2 - hs * 1.2; // top of the head
    const nemes = `M${hx} ${ht + hs * 0.25} Q${hx + hs * 0.35} ${ht - hs * 0.08} ${hx + hs * 0.72} ${ht + hs * 0.18}`
      + ` L${hx + hs * 0.72} ${ht + hs * 0.75} L${hx + hs * 0.45} ${ht + hs * 0.75} L${hx + hs * 0.3} ${ht + hs * 1.35} L${hx - hs * 0.08} ${ht + hs * 1.35} Z`;
    const profile = `M${hx + hs * 0.55} ${ht + hs * 0.2} L${hx + hs * 0.86} ${ht + hs * 0.3} L${hx + hs * 0.92} ${ht + hs * 0.55}`
      + ` L${hx + hs * 1.0} ${ht + hs * 0.66} L${hx + hs * 0.9} ${ht + hs * 0.72} L${hx + hs * 0.88} ${ht + hs * 0.9} L${hx + hs * 0.55} ${ht + hs * 1.0} Z`;
    art = `<defs><clipPath id='${id}'><path d='${nemes}'/></clipPath></defs>`
      + `<path d='${tail}' ${S} fill='none'/><path d='${body}' fill='${stone}' ${S}/><path d='${leg}' ${L}/>`
      + `<path d='${nemes}' fill='${blue}'/>${stripes(hx - hs, hx + hs, ht - hs * 0.1, ht + hs * 1.35, 8)}<path d='${nemes}' fill='none' ${S}/>`
      + `<path d='${profile}' fill='${stone}' ${S}/>`
      + `<circle cx='${hx + hs * 0.76}' cy='${ht + hs * 0.48}' r='${hs * 0.05}' fill='#3b2f29'/>`
      + `<rect x='${hx + hs * 0.74}' y='${ht + hs * 1.0}' width='${hs * 0.12}' height='${hs * 0.28}' rx='${hs * 0.04}' fill='${dark}' ${S}/>`
      + paws;
  }
  return `<svg class='plate' viewBox='0 0 ${W} ${H}' preserveAspectRatio='none' aria-hidden='true'>${art}</svg>`;
}

// A door is drawn where the books draw it: in the wall, across the opening, not as a door panel filling the square.
// It is one plain wooden door seen from above (frame posts, planks, a knob), the same in every chapter, like a
// table or a bed: never a saloon door or other chapter-specific style. `vertical`: the wall runs up and down.
export function isDoorway(type, iconHint) {
  return (iconKey(iconHint) || iconKey(type)) === 'door';
}
export function isWindow(type, iconHint) {
  return (iconKey(iconHint) || iconKey(type)) === 'window';
}
// a window in a wall, seen from above: a white frame with a pane of glass
export function wallWindowSvg(vertical) {
  const body = `<rect x='6' y='3' width='28' height='94' rx='7' fill='#fbfcfe' stroke='#3b2f29' stroke-width='4'/>`
    + `<rect x='14' y='13' width='12' height='74' rx='4' fill='#bcd9ee' stroke='#3b2f29' stroke-width='2.5'/>`
    + `<path d='M20 22V52' stroke='#fff' stroke-width='3.5' stroke-linecap='round'/>`;
  return vertical
    ? `<svg viewBox='0 0 40 100' preserveAspectRatio='none' aria-hidden='true'>${body}</svg>`
    : `<svg viewBox='0 0 100 40' preserveAspectRatio='none' aria-hidden='true'><g transform='translate(100 0) rotate(90)'>${body}</g></svg>`;
}
export function doorwaySvg(vertical) {
  const body = `<rect x='9' y='0' width='22' height='100' fill='#f3ead6'/>`
    + `<rect x='4' y='0' width='32' height='9' rx='2' fill='#5a4636' stroke='#3b2f29' stroke-width='3'/>`
    + `<rect x='4' y='91' width='32' height='9' rx='2' fill='#5a4636' stroke='#3b2f29' stroke-width='3'/>`
    + `<rect x='11' y='10' width='18' height='80' rx='2' fill='#b07a43' stroke='#3b2f29' stroke-width='3.5'/>`
    + `<path d='M17 14V86M23 14V86' stroke='#7a4f26' stroke-width='2.5'/>`
    + `<circle cx='20' cy='72' r='3.4' fill='#e3c06a' stroke='#3b2f29' stroke-width='2'/>`;
  return vertical
    ? `<svg viewBox='0 0 40 100' preserveAspectRatio='none' aria-hidden='true'>${body}</svg>`
    : `<svg viewBox='0 0 100 40' preserveAspectRatio='none' aria-hidden='true'><g transform='translate(100 0) rotate(90)'>${body}</g></svg>`;
}
