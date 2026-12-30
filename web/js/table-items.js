// The small things that lie on a table in the puzzle books (a mug, papers, a chessboard): decoration only, never part
// of a clue or the solver. A table lists them as `items: [{ what, at: [row, col], color? }]`; `at` is the middle of
// the thing on the board, in squares (3.5 = halfway the fourth row). They are drawn with a thin line, so that they
// don't look like objects that stand on a square of their own.
const S = `stroke='#3b2f29' stroke-width='2.4' stroke-linejoin='round' stroke-linecap='round'`;
const T = `stroke='#3b2f29' stroke-width='1.5' stroke-linejoin='round' stroke-linecap='round'`;
const many = (list, one) => list.map(([x, y, a = 0, k = 1]) => `<g transform='translate(${x} ${y}) rotate(${a}) scale(${k})'>${one}</g>`).join('');
const sheet = (x, y, a) => `<g transform='rotate(${a} ${x + 13} ${y + 17})'><rect x='${x}' y='${y}' width='27' height='35' rx='1' fill='#fdfbf4' ${S}/><path d='M${x + 5} ${y + 8}h17M${x + 5} ${y + 14}h17M${x + 5} ${y + 20}h17M${x + 5} ${y + 26}h11' stroke='#9aa3ad' stroke-width='2'/></g>`;
const DISH = `<ellipse cx='32' cy='33' rx='29' ry='25' fill='#fbfaf6' ${S}/><ellipse cx='32' cy='33' rx='20' ry='16.5' fill='#ece8de' stroke='#c9c2b4' stroke-width='1.5'/>`;
const BREAD = `<path d='M7 40Q4 26 22 20t34-1q6 12-10 21T14 48q-5-2-7-8z' fill='#dba45c' ${S}/><path d='M19 25l5 13M30 21l5 14M42 19l4 12' stroke='#f6dca8' stroke-width='4' stroke-linecap='round'/>`;
const CAN = `<path d='M-10-14v28q0 5 10 5t10-5v-28z' fill='#c9ced6' ${S}/><path d='M-10-6v15q10 6 20 0V-6q-10 6-20 0z' fill='var(--c)' ${T}/><ellipse cy='-14' rx='10' ry='4.5' fill='#eef1f4' ${S}/>`;
const CROISSANT = `<path d='M6 44Q4 20 30 14q24-2 28 20-2 8-9 6-3-8-15-8-12 1-16 14-8 5-12-2z' fill='#e2a549' ${S}/><path d='M16 24l8 10M29 15l3 16M44 17l-4 15' stroke='#a86e22' stroke-width='2.4' stroke-linecap='round'/>`;
const GOBLET = `<path d='M18 6h28q3 25-14 27Q15 31 18 6z' fill='#f4f8fa' ${S}/><path d='M18.5 15h27q-1 14-13.5 16-12-2-13.5-16z' fill='#9c2742'/><path d='M32 33v19M21 55q11-5 22 0z' fill='#f4f8fa' ${S}/>`;

// what: [size in squares, drawing (64×64)]
const ITEMS = {
  paper: [0.54, sheet(18, 14, 9)],
  papers: [0.58, sheet(6, 14, -9) + sheet(29, 13, 9)],
  note: [0.54, `${sheet(18, 14, 4)}<path d='M24 45L45 25' stroke='#3b2f29' stroke-width='6' stroke-linecap='round'/><path d='M24 45L45 25' stroke='#4a86c5' stroke-width='3' stroke-linecap='round'/>`],
  plate: [0.5, DISH],
  meal: [0.54, `${DISH}<path d='M17 32q3-12 17-10 11 2 12 9-8 9-18 8-9 0-11-7z' fill='#d98a7c' ${T}/><path d='M36 42q3-7 10-6-1 8-10 6z' fill='#78ab58' ${T}/>`],
  mug: [0.44, `<path d='M45 24q14-3 13 9t-14 12' fill='none' stroke='#3b2f29' stroke-width='9'/><path d='M45 24q14-3 13 9t-14 12' fill='none' stroke='#fbfaf6' stroke-width='4.5'/><path d='M8 18v28q4 10 19 10t19-10V18z' fill='#fbfaf6' ${S}/><ellipse cx='27' cy='18' rx='19' ry='9' fill='#fbfaf6' ${S}/><ellipse cx='27' cy='19' rx='14' ry='6' fill='#6b4128' ${T}/>`],
  beer: [0.5, `<path d='M44 22h9q6 2 6 8v9q0 7-6 8h-9' fill='none' stroke='#3b2f29' stroke-width='8'/><path d='M44 22h9q6 2 6 8v9q0 7-6 8h-9' fill='none' stroke='#d99a4a' stroke-width='3.5'/><path d='M9 16h36l2 40H7z' fill='#e8ab4e' ${S}/><path d='M8 46h38M18 24v31M35 24v31' stroke='#a86c25' stroke-width='2.5'/><path d='M7 19q-3-9 7-10 4-7 12-3 9-4 13 3 10 1 7 10-5 5-9 1-5 5-10 0-6 5-11 0-5 4-9-1z' fill='#fffdf5' ${S}/>`],
  glass: [0.44, `<path d='M15 8h34l-3 46q-14 6-28 0z' fill='#eef6fa' ${S}/><path d='M16.5 24q15 6 31 0l-2 28q-13 5-27 0z' fill='#8ec4e4'/><ellipse cx='32' cy='9' rx='17' ry='4.5' fill='#fff' ${S}/>`],
  juice: [0.44, `<path d='M15 8h34l-3 46q-14 6-28 0z' fill='#fdf9ea' ${S}/><path d='M16.5 22q15 6 31 0l-2 30q-13 5-27 0z' fill='#f0c23c'/><ellipse cx='32' cy='9' rx='17' ry='4.5' fill='#fff' ${S}/>`],
  wine: [0.46, GOBLET],
  bottle: [0.52, `<path d='M26 4h12v14q9 5 9 14v24q0 4-4 4H21q-4 0-4-4V32q0-9 9-14z' fill='#4f7d56' ${S}/><path d='M17 35h30v14H17z' fill='#f3e6c4' ${T}/><path d='M26 4h12v6H26z' fill='#b3503e' ${T}/>`],
  book: [0.44, `<path d='M10 9h42v36H10z' fill='#8a63b0' ${S}/><path d='M10 45h42v11H14q-4-1-4-5z' fill='#fdfbf4' ${S}/><path d='M15 50h36' stroke='#b9b2a6' stroke-width='1.5'/><path d='M20 18h22M20 25h15' stroke='#e9dcf6' stroke-width='3' stroke-linecap='round'/>`],
  books: [0.5, `<path d='M8 42h46v14H8z' fill='#c4574a' ${S}/><path d='M12 27h46v14H12z' fill='#4f83b8' ${S}/><path d='M7 12h44v14H7z' fill='#8a63b0' ${S}/><path d='M46 14v10M53 29v10M49 44v10' stroke='#fdfbf4' stroke-width='5'/>`],
  cards: [0.54, `<g fill='#fffdf8' ${S}><rect x='21' y='9' width='23' height='35' rx='3' transform='rotate(-28 32 60)'/><rect x='21' y='9' width='23' height='35' rx='3' transform='rotate(-4 32 60)'/><rect x='21' y='9' width='23' height='35' rx='3' transform='rotate(20 32 60)'/></g><path d='M44 24q-5-6-7 0 0 5 5 9 6-3 7-8-1-5-5-1z' fill='#d1352b'/><path d='M23 14l5 6-5 7-5-7z' fill='#d1352b'/>`],
  chips: [0.5, [[17, 40, '#7a4fa8'], [33, 24, '#c9382e'], [47, 42, '#3a78b5']].map(([x, y, c]) => `<g transform='translate(${x} ${y})'><path d='M-11-6v14q0 5 11 5t11-5v-14z' fill='#fff' ${S}/><path d='M-5-2v14M5-2v14' stroke='${c}' stroke-width='4'/><ellipse cy='-6' rx='11' ry='5.5' fill='${c}' ${S}/></g>`).join('')],
  dice: [0.48, `<g fill='#fffdf8' ${S}><rect x='6' y='22' width='26' height='26' rx='5' transform='rotate(-10 19 35)'/><rect x='35' y='14' width='24' height='24' rx='5' transform='rotate(14 47 26)'/></g><g fill='#3b2f29'><circle cx='13' cy='30' r='2.6'/><circle cx='19' cy='35' r='2.6'/><circle cx='25' cy='40' r='2.6'/><circle cx='43' cy='22' r='2.6'/><circle cx='51' cy='30' r='2.6'/></g>`],
  chess: [0.74, `<rect x='4' y='4' width='56' height='56' fill='#fbf8ef' ${T}/><path d='${Array.from({ length: 18 }, (_, i) => { const r = Math.floor(i / 3); return `M${4 + 56 / 6 * ((i % 3) * 2 + (r % 2))} ${4 + 56 / 6 * r}h9.33v9.33h-9.33z`; }).join('')}' fill='#5b5f68'/><g ${T}>${many([[18, 13], [36, 22], [46, 13]], `<path d='M-4 5h8l-2-6a3.5 3.5 0 1 0-4 0z' fill='#24262b'/>`)}${many([[27, 48], [46, 41], [13, 40]], `<path d='M-4 5h8l-2-6a3.5 3.5 0 1 0-4 0z' fill='#fff'/>`)}</g><rect x='4' y='4' width='56' height='56' fill='none' ${S}/>`],
  fish: [0.62, `<path d='M5 33Q18 14 42 28l15-11-3 16 4 14-16-9Q18 50 5 33z' fill='#7fa3c4' ${S}/><path d='M18 24q5 9 0 18M27 27q3 6 0 12' fill='none' ${T}/><circle cx='12.5' cy='31' r='2.2' fill='#3b2f29'/>`],
  scroll: [0.62, `<path d='M12 9h40v46H12z' fill='#f4e8c4' ${S}/><path d='M7 5h50v8H7zM7 51h50v8H7z' fill='#dcc78f' ${S}/><path d='M20 20h6v6h6M38 20q5 0 5 6M20 34q4-5 8 0t8 0M42 32v7M21 44h9M35 43l4 4 4-4' fill='none' stroke='#80673a' stroke-width='2.6' stroke-linecap='round'/>`],
  bandage: [0.66, `<path d='M7 44q8-22 20-13t16-7q6-8 14-6' fill='none' stroke='#3b2f29' stroke-width='14' stroke-linecap='round'/><path d='M7 44q8-22 20-13t16-7q6-8 14-6' fill='none' stroke='#fbf8ee' stroke-width='9.5' stroke-linecap='round'/><path d='M12 29l5 7M25 24l0 10M37 24l4 8M47 13l5 8' stroke='#c9c1ad' stroke-width='1.8'/>`],
  gun: [0.56, `<path d='M4 18h53v11H36q0 10-9 9h-5l-4 16H5l5-23q-6-2-6-8z' fill='#a3adb8' ${S}/><path d='M9 32h12l-4 21H6z' fill='#9a6236' ${S}/><path d='M24 29v5q0 3 4 3' fill='none' ${T}/>`],
  money: [0.52, `<path d='M5 22l45-10 9 26-45 12z' fill='#7fb562' ${S}/><path d='M14 26l32-7 6 16-32 8z' fill='#a9d38e' ${T}/><circle cx='33' cy='31' r='6' fill='#7fb562' ${T}/>`],
  meat: [0.52, `<path d='M6 30Q8 11 28 13q10-6 22 2 12 9 5 21-7 9-17 5-3 12-15 12Q5 51 6 30z' fill='#c9564e' ${S}/><path d='M13 32q3-13 16-12' fill='none' stroke='#f3b9ae' stroke-width='4' stroke-linecap='round'/><circle cx='42' cy='26' r='5.5' fill='#fbeee2' ${T}/>`],
  patties: [0.6, `<g fill='#8a5536' ${S}><ellipse cx='21' cy='23' rx='17' ry='12'/><ellipse cx='42' cy='42' rx='17' ry='12'/></g><path d='M12 21l16-5M14 28l16-5M33 40l16-5M35 47l16-5' stroke='#5a321c' stroke-width='2.5' stroke-linecap='round'/>`],
  bread: [0.56, BREAD],
  croissant: [0.42, CROISSANT],
  burger: [0.6, `${DISH}<path d='M12 38h40v4q-2 7-10 7H22q-8 0-10-7z' fill='#d99a4e' ${S}/><path d='M10 36h44v5H10z' fill='#6b3d22' ${T}/><path d='M9 32q5 5 9 1 5 5 9 0 5 5 10 0 5 5 9 0 5 4 9-1v4H9z' fill='#86bb55' ${T}/><path d='M11 31Q12 12 32 12t21 19z' fill='#e5a95a' ${S}/><path d='M23 20l3 1M33 17l3 1M41 23l3 1' stroke='#fdf0cf' stroke-width='2.5' stroke-linecap='round'/>`],
  hotdog: [0.5, `<path d='M5 32q0-12 14-13h27q13 1 13 13t-13 14H19Q5 44 5 32z' fill='#e5b066' ${S}/><path d='M4 32q0-6 7-6h42q7 0 7 6t-7 6H11q-7 0-7-6z' fill='#b8492f' ${S}/><path d='M12 33q5-5 9 0t9 0 9 0 11-1' fill='none' stroke='#f6d04d' stroke-width='3' stroke-linecap='round'/>`],
  sauces: [0.48, `<path d='M17 5l4 11q8 3 8 11v28H7V27q0-8 6-11z' fill='#f2c537' ${S}/><path d='M45 9l4 11q8 3 8 11v28H34V31q0-8 7-11z' fill='#cf3a30' ${S}/>`],
  pizza: [0.7, `<circle cx='32' cy='32' r='28' fill='#dba24c' ${S}/><circle cx='32' cy='32' r='22.5' fill='#f4cf6a'/><g fill='#c4453a' ${T}><circle cx='23' cy='21' r='5'/><circle cx='42' cy='23' r='5'/><circle cx='32' cy='34' r='5'/><circle cx='19' cy='39' r='5'/><circle cx='43' cy='43' r='5'/></g>`],
  pizzaslice: [0.56, `${DISH}<path d='M12 24q15-14 34-9L30 48z' fill='#f4cf6a' ${S}/><path d='M12 24q15-14 34-9' fill='none' stroke='#3b2f29' stroke-width='8' stroke-linecap='round'/><path d='M12 24q15-14 34-9' fill='none' stroke='#d59a45' stroke-width='4.5' stroke-linecap='round'/><circle cx='27' cy='27' r='4' fill='#c4453a' ${T}/><circle cx='32' cy='37' r='3.5' fill='#c4453a' ${T}/>`],
  cake: [0.56, `<path d='M5 24v18q3 14 27 14t27-14V24z' fill='#f3b8cb' ${S}/><path d='M5 24q5 13 11 4 6 12 13 4 6 10 12 1 7 8 11-1 4 4 7-8z' fill='#fff4f6' ${T}/><ellipse cx='32' cy='23' rx='27' ry='13' fill='#fff4f6' ${S}/><g fill='#cf3a4e' ${T}><circle cx='32' cy='14' r='4'/><circle cx='15' cy='22' r='4'/><circle cx='49' cy='22' r='4'/><circle cx='32' cy='31' r='4'/></g>`],
  cakeslice: [0.46, `<path d='M6 30L54 16v26L8 52z' fill='#f3c98f' ${S}/><path d='M7 40l47-12' stroke='#cf5a70' stroke-width='5'/><path d='M6 30Q24 8 54 16z' fill='#fff4f6' ${S}/><circle cx='38' cy='15' r='5' fill='#cf3a4e' ${T}/>`],
  tart: [0.42, `<ellipse cx='32' cy='33' rx='28' ry='23' fill='#e5b066' ${S}/><ellipse cx='32' cy='32' rx='18' ry='14' fill='var(--c)' ${T}/><path d='M22 28q4-5 11-5' fill='none' stroke='#fff' stroke-opacity='.6' stroke-width='3' stroke-linecap='round'/>`, '#c93040'],
  rollingpin: [0.6, `<path d='M4 38l56-14' stroke='#3b2f29' stroke-width='9' stroke-linecap='round'/><path d='M4 38l56-14' stroke='#a8763f' stroke-width='4.5' stroke-linecap='round'/><path d='M13 29l34-8 4 13-34 9z' fill='#dcae74' ${S}/>`],
  knife: [0.54, `<path d='M4 26l37-3 1 15q-26 6-38-12z' fill='#dfe5ea' ${S}/><path d='M41 24l17 1q4 5 0 10l-16 1z' fill='#7a4a2c' ${S}/>`],
  can: [0.42, `<g transform='translate(32 31) scale(1.45)'>${CAN}</g>`, '#5d8fbd'],
  cans: [0.62, many([[17, 24], [40, 20], [27, 45], [50, 42]], CAN), '#5d8fbd'],
  pan: [0.56, `<path d='M8 20v24q3 11 24 11t24-11V20z' fill='#6b7682' ${S}/><path d='M8 28H3v8h5M56 28h5v8h-5' fill='none' ${S}/><ellipse cx='32' cy='20' rx='24' ry='10' fill='#93a0ad' ${S}/><ellipse cx='32' cy='21' rx='18' ry='6.5' fill='#3d454e' ${T}/>`],
  candle: [0.58, `<ellipse cx='32' cy='53' rx='22' ry='8' fill='#d8b454' ${S}/><path d='M26 25h12v27H26z' fill='#fbf6e4' ${S}/><path d='M32 24q-9-6 0-21 9 15 0 21z' fill='#f7a437' ${S}/><path d='M32 22q-4-3 0-10 4 7 0 10z' fill='#fde489'/>`],
  jug: [0.56, `<path d='M42 20q15 0 11 13t-14 13' fill='none' stroke='#3b2f29' stroke-width='7'/><path d='M42 20q15 0 11 13t-14 13' fill='none' stroke='#5b84bd' stroke-width='3'/><path d='M19 5h19l-2 13q11 7 10 21-1 19-17 19T11 39q0-14 10-21z' fill='#5b84bd' ${S}/><path d='M13 34h32' stroke='#dfe9f5' stroke-width='3.5'/>`],
  sweater: [0.6, `<path d='M7 16q4-7 13-8h24q9 1 13 8v34q0 6-6 6H13q-6 0-6-6z' fill='var(--c)' ${S}/><ellipse cx='32' cy='16' rx='13' ry='7' fill='#0003' ${S}/><path d='M8 32h48M8 44h48' ${T}/>`, '#c4708e'],
  phone: [0.46, `<g transform='rotate(18 32 32)'><rect x='17' y='5' width='30' height='54' rx='6' fill='#e7ebef' ${S}/><rect x='21.5' y='12' width='21' height='38' rx='1.5' fill='#5f8fb8' ${T}/><path d='M28 55h8' ${T}/></g>`],
  tablet: [0.54, `<rect x='4' y='11' width='56' height='42' rx='6' fill='#e7ebef' ${S}/><rect x='10' y='17' width='44' height='30' rx='1.5' fill='#5f8fb8' ${T}/><path d='M16 38l14-15' stroke='#cfe3f3' stroke-width='4' stroke-linecap='round'/>`],
  hammer: [0.56, `<path d='M13 55L38 24' stroke='#3b2f29' stroke-width='11' stroke-linecap='round'/><path d='M13 55L38 24' stroke='#c08a52' stroke-width='6' stroke-linecap='round'/><path d='M24 14q8-9 18-3l16 14-9 10-9-7-7 3z' fill='#aab3bd' ${S}/>`],
  wrench: [0.56, `<path d='M50 5q-8-2-13 4t-3 13L10 44q-6 4-2 10t11 1l22-25q8 3 14-3t3-13l-9 8-8-7z' fill='#bcc5ce' ${S}/>`],
  trowel: [0.6, `<path d='M58 32L30 18q-6 14 0 28z' fill='#cfd6dd' ${S}/><path d='M30 32H22' stroke='#3b2f29' stroke-width='6'/><path d='M4 27h18v10H4z' fill='#b0743c' ${S}/>`],
  microscope: [0.6, `<path d='M10 53h42v7H10z' fill='#7d6b9a' ${S}/><path d='M38 20q17 8 10 32H34q14-9 5-21z' fill='#b9a5d6' ${S}/><path d='M12 41h23v6H12z' fill='#7d6b9a' ${S}/><path d='M26 5l13 5-9 28-13-5z' fill='#b9a5d6' ${S}/><path d='M27 2l14 5-2 6-14-5z' fill='#5b4c74' ${S}/>`],
  rose: [0.5, `<path d='M27 32Q16 40 7 57' fill='none' stroke='#3b2f29' stroke-width='6' stroke-linecap='round'/><path d='M27 32Q16 40 7 57' fill='none' stroke='#5f9a4a' stroke-width='3' stroke-linecap='round'/><path d='M17 41q-13-6-11-15 13 1 11 15zM17 44q4 11 16 8-4-11-16-8z' fill='#6fae55' ${T}/><path d='M25 20q0-14 16-15 17 1 17 17-1 15-17 15-15-2-16-17z' fill='#d33a4c' ${S}/><path d='M34 21q1-8 9-7 7 3 4 10-6 5-10 0M29 27q8 8 20 4' fill='none' stroke='#7e1a28' stroke-width='2.2' stroke-linecap='round'/>`],
  roses: [0.56, `<path d='M20 27L36 58M44 30L36 58M33 18l3 40' stroke='#4f8a3d' stroke-width='3.5' stroke-linecap='round'/><g fill='#d33a4c' ${S}><circle cx='17' cy='25' r='11'/><circle cx='47' cy='27' r='11'/><circle cx='32' cy='14' r='11'/></g><g fill='none' stroke='#7e1a28' stroke-width='2' stroke-linecap='round'><path d='M13 25q2-5 7-3t-1 7M43 27q2-5 7-3t-1 7M28 14q2-5 7-3t-1 7'/></g>`],
  cornflowers: [0.52, `<path d='M19 24L34 59M46 26L34 59M33 17l1 42' stroke='#4f8a3d' stroke-width='3.5' stroke-linecap='round'/>${many([[17, 21], [47, 23], [32, 13]], `<path d='M0 0L-11-4-6-11 0-6 6-11 11-4 8 7 0 5-8 7z' fill='#5fa9e0' ${S}/><circle r='3' fill='#2f5f94'/>`)}`],
  carrots: [0.6, many([[30, 14], [34, 32], [30, 50]], `<path d='M14-6Q-4-9-26 0-4 9 14 6z' fill='#ec8a35' ${S}/><path d='M14 0l14-6M14 0h15M14 0l14 6' stroke='#4f8a3d' stroke-width='3.5' stroke-linecap='round'/>`)],
  potatoes: [0.6, `<g fill='#d3aa6a' ${S}><ellipse cx='19' cy='20' rx='14' ry='10'/><ellipse cx='45' cy='26' rx='14' ry='10'/><ellipse cx='27' cy='45' rx='15' ry='11'/></g><g fill='#8f6a35'><circle cx='15' cy='18' r='1.6'/><circle cx='23' cy='22' r='1.6'/><circle cx='43' cy='24' r='1.6'/><circle cx='50' cy='28' r='1.6'/><circle cx='24' cy='43' r='1.6'/><circle cx='32' cy='48' r='1.6'/></g>`],
  tomatoes: [0.6, many([[18, 20], [45, 22], [31, 45]], `<circle r='12' fill='#d6453a' ${S}/><path d='M0-8l-6-2 4 5-3 4 5-3 5 3-3-4 4-5z' fill='#5f9a4a' ${T}/>`)],
  bananas: [0.56, `<path d='M12 12q-1 26 20 34t27-8q-16 3-25-5T20 9z' fill='#f4d04a' ${S}/><path d='M16 11q3 21 18 29t24-1M12 12l1-6 7-1v4z' fill='#8a6a2a' fill-opacity='0' ${T}/>`],
  gems: [0.5, many([[17, 22, 0, 1], [46, 26, 12, 1]], `<path d='M-12-3l6-8H6l6 8L0 12z' fill='var(--c)' ${S}/><path d='M-12-3h24M-4-3L0 12 4-3' fill='none' ${T}/>`) + many([[31, 47]], `<path d='M-12-3l6-8H6l6 8L0 12z' fill='#7fc98a' ${S}/><path d='M-12-3h24M-4-3L0 12 4-3' fill='none' ${T}/>`), '#df5a78'],
  nuggets: [0.44, `<path d='M6 30l7-14 17-5 11 12-6 16-18 4z' fill='#f2c84b' ${S}/><path d='M36 48l5-9 12-1 6 10-7 9-12-1z' fill='#e8b830' ${S}/><path d='M15 22l10-5' stroke='#fff6c8' stroke-width='3.5' stroke-linecap='round'/>`],
  scissors: [0.54, `<path d='M25 38L52 8M39 38L14 8' stroke='#3b2f29' stroke-width='8' stroke-linecap='round'/><path d='M25 38L52 8M39 38L14 8' stroke='#ced6de' stroke-width='4' stroke-linecap='round'/><g fill='none'><g stroke='#3b2f29' stroke-width='9'><circle cx='19' cy='47' r='8'/><circle cx='45' cy='47' r='8'/></g><g stroke='#c4574a' stroke-width='4.5'><circle cx='19' cy='47' r='8'/><circle cx='45' cy='47' r='8'/></g></g>`],
  handcuffs: [0.58, `<path d='M26 26l12 12' stroke='#3b2f29' stroke-width='7' stroke-dasharray='5 2'/><g fill='none'><g stroke='#3b2f29' stroke-width='9'><circle cx='17' cy='21' r='12'/><circle cx='47' cy='43' r='12'/></g><g stroke='#cbd3db' stroke-width='4.5'><circle cx='17' cy='21' r='12'/><circle cx='47' cy='43' r='12'/></g></g>`],
  horseshoe: [0.48, `<path d='M17 54Q3 12 32 10t15 44' fill='none' stroke='#3b2f29' stroke-width='15' stroke-linecap='round'/><path d='M17 54Q3 12 32 10t15 44' fill='none' stroke='#d2705c' stroke-width='10' stroke-linecap='round'/><g fill='#3b2f29'><circle cx='13' cy='36' r='2'/><circle cx='19' cy='18' r='2'/><circle cx='45' cy='18' r='2'/><circle cx='51' cy='36' r='2'/></g>`],
  cheese: [0.56, `<path d='M6 32L44 12q13 4 14 17v23H6z' fill='#f2c94e' ${S}/><path d='M6 32h52' ${S}/><g fill='#d3a32f' ${T}><circle cx='19' cy='42' r='4.5'/><circle cx='38' cy='44' r='5.5'/><circle cx='43' cy='22' r='4'/></g>`],
  dimsum: [0.58, `<ellipse cx='32' cy='36' rx='29' ry='21' fill='#cfa35c' ${S}/><ellipse cx='32' cy='32' rx='25' ry='17' fill='#ecd5a2' ${T}/>${many([[21, 28], [41, 27], [31, 38]], `<path d='M-9 3q0-9 9-11 9 2 9 11-9 5-18 0z' fill='#fffaf0' ${S}/><path d='M0-8v5M-4-5l2 4M4-5L2-1' ${T}/>`)}`],
  washbowl: [0.56, `<path d='M5 24q2 28 27 30 25-2 27-30z' fill='#eef3f6' ${S}/><ellipse cx='32' cy='23' rx='27' ry='11' fill='#fff' ${S}/><ellipse cx='32' cy='24' rx='21' ry='7.5' fill='#8ec4e4' ${T}/>`],
  pawns: [0.5, many([[14, 30], [32, 24], [50, 34]], `<path d='M-8 16q0-11 5-14a7 7 0 1 1 6 0q5 3 5 14z' fill='var(--c)' ${S}/>`), '#e2a53a'],
  gamecards: [0.46, `<g ${S}><rect x='8' y='12' width='22' height='32' rx='3' fill='#f0b14a' transform='rotate(-14 19 28)'/><rect x='21' y='12' width='22' height='32' rx='3' fill='#7cbf6a'/><rect x='35' y='14' width='22' height='32' rx='3' fill='#d9708a' transform='rotate(14 46 30)'/></g>`],
};
export const TABLE_ITEMS = Object.keys(ITEMS);
export const hasItems = (o) => Array.isArray(o?.items) && o.items.some((it) => ITEMS[it?.what] && Array.isArray(it.at));

// The names of the things on the tables of a puzzle that can't be drawn (yet): a scan keeps them, so they appear by
// themselves once their drawing is added here.
export function missingItems(p) {
  const on = (p.objects || []).flatMap((o) => (Array.isArray(o.items) ? o.items : []));
  return [...new Set(on.filter((it) => it?.what && !ITEMS[it.what]).map((it) => String(it.label || it.what)))];
}

// The things on a table, for a drawing of 100 units per square whose top left square is (r0, c0). A thing on a square
// that no longer belongs to the table (changed in the editor) is left out.
export function itemsSvg(o, r0, c0) {
  const on = new Set((o.cells || []).map(([r, c]) => `${r},${c}`));
  return (o.items || []).map((it) => {
    const item = ITEMS[it?.what];
    const [r, c] = (Array.isArray(it?.at) ? it.at : []).map(Number);
    if (!item || !on.has(`${Math.floor(r)},${Math.floor(c)}`)) return '';
    const [size, art, base] = item;
    const color = /^#[0-9a-f]{6}$/i.test(it.color || '') ? it.color : base || '#999999';
    const k = (size * 100) / 64;
    return `<g transform='translate(${((c - c0) * 100 - 32 * k).toFixed(1)} ${((r - r0) * 100 - 32 * k).toFixed(1)}) scale(${k.toFixed(3)})'>${art.replace(/var\(--c\)/g, color)}</g>`;
  }).join('');
}
