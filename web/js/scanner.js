// Photo -> puzzle JSON, using Claude's vision through the official Anthropic SDK.
// Runs entirely in the browser/app; the API key is stored locally by the user.

import { scanCheckAsync } from './analysis.js';
import { OBJECT_TYPES, TERRAIN_LIST } from './art.js';
import { TABLE_ITEMS } from './table-items.js';
import { chapterPrompt, applyChapters, CHAPTER_SCAN_PROMPT } from './chapters.js';
import { GENERAL_SCAN_EXAMPLE, exampleText } from './scan-example.js';
import { foldObjectColors, spreadObjectColors } from './object-colors.js';
import { boardFromPhoto } from './photo-grid.js';

// The SDK is bundled in web/vendor (npm run vendor:sdk). No code is loaded from elsewhere: the security
// policy (web/_headers) only allows this site's own scripts.
const SDK_LOCAL = '../vendor/anthropic-sdk.js';

async function makeClient(apiKey) {
  const { default: Anthropic } = await import(SDK_LOCAL);
  return new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
}

// Cheap check that the key works (no tokens used): look up the model.
export async function testApiKey(apiKey, model) {
  const client = await makeClient(apiKey);
  return client.models.retrieve(model || 'claude-opus-5-5');
}

const SYSTEM = `You convert photos of "Murdoku" puzzles (murder-mystery logic grid puzzles from books, magazines or print-outs) into an exact JSON description that a digital player app uses.

Murdoku rules (for your understanding):
- A grid of R rows × C columns (usually square, sometimes not, e.g. 5×6) is divided into areas (rooms, islands, coasts, water, boats…) separated by thick walls.
- There are min(R, C) characters. No row and no column holds more than one character. In a square grid every row and column holds exactly one; in a non-square grid some lines of the longer side stay empty.
- Characters may only stand on occupiable squares (never on trees, rocks, barrels, chests, tables, … unless the book says so).
- Each character has a clue. One character is the victim, who was alone in their area with exactly one other person: the murderer.
- "Beside / next to" ("naast") means orthogonally adjacent (not diagonal) AND in the same area. Being ON an object is not being beside it.
- Book glossary: "alone" ("alleen") = nobody else in the area, not even the victim; "together with X" ("samen met") = in the same area as X, maybe with others; "alone with X" ("alleen met") = only these two in the area; "in front of the door" ("voor de deur") = on one of the two squares on both sides of a door; "corner" ("hoek") = a square where two borders of its area meet (a wall or the grid edge above/below AND left/right of it) unless the clue says "corner of the grid" ("hoek van het raster"); "on the same diagonal as X"; "above X" / "left of X" = any row above / any column to the left, at any distance; "bottom-right of X" = below and to the right.
- "In/on an area" means standing on one of its squares. A boat or ship lies ON the water: someone on a ship is "at sea" ("op zee"), not "on land" ("aan land"). Coasts, beaches, islands and other ground are land.
- "First/last row/column" count from the top / left edge; "third row" = row 3 counted from the top (1-based).
- "The only one who …" means this character has the property and every other character does not.
- "X and Y were both … or both …" means X and Y share the property (both have it or both lack it).
- "The other … was empty" means nobody stands in that row/column.
- Clues never contain hidden information: every word in a clue must become a constraint. A puzzle always has exactly one solution.

Transcribe the puzzle with extreme care. Work square by square. Do NOT try to solve the puzzle or check whether it has a unique solution: the app runs its own solver on your JSON and reports problems back. Spend your reasoning only on reading the image correctly, and keep it short: go row by row once (area letters, terrain, objects), then read each clue once. Output ONE JSON object in a \`\`\`json code block, nothing after it. Write the JSON compact (no indentation, no spaces after : or ,), leave out fields that are empty or false, and leave out portraitBox when you cannot see a portrait. Schema:

{
  "format": 1,
  "title": string,                       // puzzle title incl. number if printed
  "intro": string,                       // subtitle / flavour text, may be ""
  "note": string,                        // any extra rule box / quote printed on the page (e.g. "There is 1 bandit. The bandit was a man."), else ""
  "lang": "nl" | "en" | ...,             // language of the printed text
  "rows": R, "cols": C,                  // count the squares carefully; the grid may be non-square
  "regionMap": [R strings of C chars],   // one char per square = area id (A-Z, a-z, 0-9; ids are case-insensitive, so never use "a" and "A" for two areas). Thick walls separate areas. A "." marks a spot that is not a square at all (a gap in an irregular board, outside the drawn rooms); use "." at the same place in terrainMap.
  "terrainMap": [R strings of C chars],  // one char per square = floor/terrain type, keys defined in terrainKey. Never give a terrain the same name as an object type or label (a floor of planks is "floor", not "table")
  "terrainKey": { "g": "grass", "s": "sand", "w": "water", "b": "boat", "f": "floor", "t": "brick", ... },   // values from the terrain list below
  "terrainColors": { "<terrainMap char>": "#rrggbb" },   // the colour of that ground as printed (see Terrain below); one entry per terrainMap char
  "terrainLooks": { "<terrainMap char>": { "pattern": "stonewall", "color2": "#rrggbb" } },   // optional: the printed pattern, only where it differs from the usual drawing of that ground (see Terrain)
  "terrainOccupiable": { "<terrain>": false }   // only if a whole terrain type can't be occupied (rare)
  "regions": [ { "id": "A", "name": "Kitchen" | null, "kind": "room"|"island"|"coast"|"water"|"boat"|"garden"|"outside"|..., "tags": ["sea"|"land"|...], "labelCell": [r,c], "unlabeled": bool } ],
  "unknownNames": [string],              // only when areas are labelled "???" and the page lists candidate names to deduce
  "roles": [ { "id": "bandit", "name": "bandiet", "gender": "m", "count": 1 } ],   // only when the page introduces a hidden role (e.g. "There are 3 bandits" = count 3); "gender" only when ALL holders have that gender; "among": [names] when the page says who it can be ("find out which of Anna, Bob and Carl is the …"). A class that is visible on the page (e.g. from the colour of the name plates) is {"id","name","members":[names]}; a role that goes with special squares is {"id","name","count","test":{constraint}} (see the chapters below)
  "chapters": ["<chapter id>"],          // the book chapters whose special rules apply (see below)
  "rules": [ <constraint> ],             // page-wide statements that hold for EVERY suspect (e.g. "All bandits were alone with someone who was not a bandit"); write them once here, not in every suspect; give each a "text" with the printed words of that statement
  "objects": [ { "type": "<object type from the list below>", "label": optional string, "cells": [[r,c],...], "occupiable": bool, "standIn": "<only for a thing without a drawing, see Objects>" } ],
  "objectColors": { "<icon, else type>": "#rrggbb" | ["#rrggbb", "#rrggbb"] },   // the printed colour of each kind of thing, once per kind (see Object colours)
  "legend": [ { "text": string } ],      // printed legend items, e.g. "Sand can be occupied"
  "synonyms": { "<word used in clues>": "<terrain or object type>" },
  "suspects": [ {
      "name": string, "gender": "m"|"f"|"x", "victim": bool,
      "clue": string,                    // the clue text exactly as printed, in the printed language. Mark the printed bold words with **…**
      "portraitBox": [x0,y0,x1,y1,imageIndex],   // box around this character's drawn portrait (head and shoulders, not the name or clue text), in PIXELS of that image (each image's size is given), x to the right, y down
      "portraitUp": "up"|"right"|"down"|"left",  // where the top of this character's head points IN THE PHOTO (the photo may be rotated: "right" when the head lies on its side with the top towards the right edge); the app turns the portrait upright
      "constraints": [ ... ]             // machine-readable version of the clue, see below. ALL must hold. Give each top-level constraint a "text": the words of the clue it encodes, copied exactly with their **…** (e.g. "Iemand zat in de **cel**."), so hints can quote that part
  } ]
}

Coordinates are [row, col], 0-based, row 0 = top, col 0 = left.

Grid size: count the rows and columns on the empty answer grid printed beside the picture when there is one (it is clean and flat); the picture itself is often curved or partly hidden. Boards are not always rectangles of rooms: when the answer grid has gaps (no squares between rooms), use "." there.

Areas: every printed area label (e.g. "KITCHEN", "WATER", "SLOEP A", "???") marks one area. Boats, ships, vehicles and other labelled outlined shapes are their own areas. If several areas show "???" give them name null and fill unknownNames. Use labelCell for the square where the label is printed. An area enclosed by thick walls without any printed label still is its own area: give it a descriptive name and "unlabeled": true. Water and boat/ship areas get "tags": ["sea"]; ground areas (coast, island, beach, land) get "tags": ["land"]. Trace every thick wall: two squares are in the same area only if no thick wall lies between them along some path.

Terrain: the floor/ground drawn in each square. Use ONLY these kinds (each has matching artwork): ${TERRAIN_LIST.join(', ')}. Pick the kind by the TEXTURE you see, not by the colour or by the room's name: floor = wooden planks (boards with seams); brick = a floor/ground drawn as a brick pattern (rows of staggered rectangles: very common for rooms in these books); stone = large flat stone slabs; cobbles = rounded cobblestones / cobbled street; tiles = smooth square tiles or a checkerboard; marble = veined marble; carpet = a rug (a rug is ALWAYS terrain "carpet", never an object, also when a chair, table or other object stands on it: give the rug's squares their own carpet char and colour, and put that object in "objects" as usual); stairs = steps; boat = a ship/boat deck; grass = lawn/meadow/forest ground; garden = grass with flowers; prairie = pale grassland/steppe with tufts; field = a field of crops in rows (wheat, papyrus…); marsh = swamp water with reeds; sand = beach/desert sand; dirt = bare earth; mud; path = gravel path; track = railway rails; rock = rocky ground/cliffs/mountain top; cave = cave floor; water (sea, river, lake, pool); ice; snow; lava; ash (burnt volcanic ground). Grass must be "grass" (not green stone), a brick floor must be "brick" (not "floor"), and so on.
Patterns: the kind in terrainKey says what the ground is (the clues use it); terrainLooks only says how it is drawn. Patterns: plain (no drawing at all), tiles (2×2 blocks per square), checks (4×4), diamond, dots (small diamonds on the tile corners), slabs (a frame in every square), parquet, lattice (thick diagonal bars), trellis (thin diagonal lines), planks, brick (upright bricks), bricks (lying bricks), stonewall (rough lying wall stones), blocks (two rows of big blocks), stones (irregular flat stones), pebbles (small round stones), grass (loose sprigs), field (dense short blades), waves (diagonal wavy stripes, as in sand), ripples (lying ripples in water), water (patches with light lines), gleam, spots, patches, asphalt. Usual drawing: floor = planks, brick = bricks, tiles = tiles, cobbles/rock/cave = stones, grass/prairie = grass, field = field, sand/snow = waves, water = water. color2 is the colour of the drawing itself; leave it out when it is just a shade of the ground.
Colours: give every terrainMap char its own colour in terrainColors, as the page prints it (the books colour rooms: cream bricks in one room, purple bricks in the next, red planks in a saloon; royal rooms are often purple). Correct for the photo's lighting (a warm lamp makes everything yellow/orange; judge against the white page) and give the clean, slightly light printed colour. Areas with the same texture but a different colour get different terrainMap chars (e.g. "f" = cream bricks, "p" = purple bricks, both "brick"). Compare every area with the other areas of the same texture: the books usually tint each room differently even when the brick or plank pattern is the same (a light pinkish brick post office, a mid-grey barber's and a dark brown cell side by side), and the photo's uneven light makes those differences look smaller than they are. Reuse a terrain char for another area only when its ground really is the same colour; when in doubt, give the area its own char and colour. Keep one char per area unless the ground inside it visibly changes (a rug, a path, a strip of water).

Objects: pictured things on squares. "type" is one of these English names (each has a drawn icon): ${OBJECT_TYPES.join(', ')}. Pick the closest match (e.g. a sack → "bag", a wardrobe → "cabinet", a buffalo → "bison", a campfire → "fire", a trough or dish → "bowl"); never use the printed language for "type". Only when a thing is really something else than everything in this list (a telescope, a globe) invent no match: give its own plain English name as "type" (singular, the same name for every one of them), the printed language's word for it as "label", and as "standIn" the type from the list that looks most like it (leave "standIn" out when nothing does); in constraints and synonyms use that English name. The app then tells the user that a drawing is missing. Every seat for one person is "type":"chair": a wooden chair with an open back (you see the floor between its posts) as it is, a padded armchair with a closed, rounded back with "icon":"armchair" added. More things come in several drawings: keep the plain "type" and add an "icon" when the picture is the other kind: a tree → "pine" (fir), "palm" or "baretree" (dead, no leaves); a shrub → "flower" (with flowers), "berrybush", "agave" (long pointed leaves) or "hydrangea"; a statue → "falconstatue" or "jackalstatue"; a chest → "openchest"; a safe with its door open → "opensafe"; a wagon → "coveredwagon" or "minecart"; a cannon seen from the side → "sidecannon"; a pile of papyrus rolls → "scrolls"; a bed with a fur hide → "furbed"; a round table → "roundtable". Small things lying on a table or counter (a mug, papers) are decoration, never objects of their own: list them on the table as "items":[{"what":"mug","at":[row,col]}], "at" being the middle of the thing in squares counted from the board's top left corner (0-based, so [3.5,2.5] is the middle of the square in row index 3, column index 2). "what" is one of: ${TABLE_ITEMS.join(', ')}. A thing that is clearly recognisable but not in this list: give its own plain English name as "what" and the printed language's word as "label" ({"what":"chessboard","label":"schaakbord","at":[3.5,2.5]}); the app tells the user that its drawing is missing. Leave out everything that is small or unclear: never guess, and never describe a vague shape. A closed cardboard box is "box", a wooden one with planks "crate"; a round open cauldron is "pot". Otherwise only set "label" when a word is printed on/next to the object in the picture. A multi-square object (bed, table, desk, counter, sofa, bench, bookshelf, cabinet, piano, bath, stove, wagon) is ONE object that lists every square it covers; furniture is not always a rectangle (an L-shaped table or counter covers e.g. [[4,1],[4,2],[4,3],[5,3]]), so look where its outline really goes. occupiable: whether a person can be on it. Usually chairs, armchairs, beds, sofas, benches, rafts, boats and rideable animals (horse, donkey — e.g. "sat on a horse") ARE occupiable; tables, cabinets, stoves, plants, trees, shrubs, rocks, barrels, baskets, bags, other animals, chests, boxes, statues ARE NOT. If a clue says someone was ON/IN an object, that object must be occupiable. If the page has an empty answer grid, its darker/shaded squares are exactly the non-occupiable ones, rounded boxes mark occupiable objects/boats, and its thick lines repeat the area walls: use it to verify both.
Object colours: give in objectColors every kind of thing on the board its main printed colour, once per kind (the same kind has one colour in the whole puzzle). The key is the "icon" when the object has one, else its "type". It is the colour of the seat of a chair, the top of a table or desk, the blanket of a bed, the leaves of a plant or tree, the wood of a cabinet, the coat of an animal. Two colours for: plant [leaves, pot], bookshelf [wood, books], flower and berrybush [leaves, flowers or berries]. Correct for the photo's lighting as for the ground, and never take the colour of the outline, a shadow or the ground beside it. Leave out doors, windows, marked squares, fire, blood, gold and dynamite.
A door drawn in a wall between two squares is {"type":"door","between":true,"cells":[[r,c],[r2,c2]],"occupiable":true} listing exactly the two squares on both sides of that wall (they stay free to stand on). A door is always one square wide: even a wide swing door (saloon doors) that looks centred on a grid line belongs to the one square it overlaps most on each side, never to four squares. A window drawn on a thick line (a white bar) is {"type":"window","between":true,"cells":[[r,c],[r2,c2]],"occupiable":true} with the two squares on both sides; on the outer edge of the board list its one square plus "side":"t"|"b"|"l"|"r" (doors in the outer edge too). "In front of a window" = {"type":"beside","what":"window"}. A thing drawn on the crossing point of four squares (e.g. a cat, never a door) is {"type":"<type>","between":true,"cells":[the 4 squares],"occupiable":true}. Squares that are only marked (a coloured frame or a symbol on an otherwise free square, as in some book chapters) are {"type":"mark","label":"<name>","color":"<css colour>","icon":"<object type of the symbol>","cells":[...],"occupiable":true}; {"type":"on","what":"<label>"} tests standing on one.

Constraint types (use the terrain/object type names you defined; region refs are area ids or names):
  {"type":"on","what":"<terrain|object type|object label>"}        standing on/in it ("sat in a chair", "was in the water", "on a boat")
  {"type":"only","what":"..."}                                     the only person on that terrain/object
  {"type":"beside","what":"<object/terrain>"}  or  {"type":"beside","person":"<name>"}   adjacent + same area; add "n":2 or "min":2 for "beside (at least) two <things>" (counts different objects, not squares); add "dir":"west" (or a list) for "directly to the left of a <thing>"
  {"type":"sharedBeside","what":"tv","person":"<name>"}            beside the very same tv as that person ("someone else was beside the same tv" = {"type":"count","min":1,"test":{"type":"sharedBeside","what":"tv","person":"@self"}})
  {"type":"besideArea","region":"<area>"} / {"type":"besideArea","empty":true}   against a wall with that area (or: an area with nobody in it) on the other side
  {"type":"in","region":"<area id or name>"} / {"type":"notIn","region":...}
  {"type":"inKind","kind":"island"}                                in any area of that kind
  {"type":"corner","of":"area"} (a corner of the person's area, see glossary: the usual meaning of "hoek") {"type":"corner"} (one of the four grid corners: "hoek van het raster") {"type":"edge"} {"type":"wall"} (on a square touching a wall: the grid edge or a thick wall between areas; "not beside a wall" = {"type":"not","of":{"type":"wall"}}) {"type":"row","n":1-based} {"type":"col","n":1-based}
  {"type":"dir","dir":"north|south|east|west|northeast|northwest|southeast|southwest","person":"<name>"}  (or "what" instead of person) — strictly in that direction, any distance
  {"type":"diagonal","person":"<name>"}                             on the same diagonal line as that person
  {"type":"isVictim"}                                              this suspect is the victim (only needed inside rules)
  {"type":"sameRow","person":...} {"type":"sameCol","person":...} ({"type":"sameRow","what":"cactus"} = "in zijn/haar rij stond een cactus"; add "area":"same" or "other" when that thing stood in the same / another area) {"type":"with","person":...} (same area)
  {"type":"alone"}                                                 nobody else in their area
  {"type":"only","test":{<any constraint>}}                        this person satisfies test and nobody else does, e.g. "the only one beside a barrel" = {"type":"only","test":{"type":"beside","what":"barrel"}}
  {"type":"same","person":"<name>","test":{...}}                  both or neither satisfy test, e.g. "he and Dalika were both at sea or both on land" = {"type":"same","person":"Dalika","test":{"type":"inKind","kind":"sea"}}
  {"type":"differ","person":"<name>","test":{...}}                exactly one of the two satisfies test
  {"type":"emptyRow","n":1-based} {"type":"emptyCol","n":1-based} nobody in that row/column
  {"type":"emptyAreas","n":4}                                  exactly n areas are empty ("there was no empty room" = n 0); goes in "rules". Add "regions":[ids] when only those areas count ("exactly two fitting rooms were empty")
  {"type":"diffAreas","regions":[ids]}                         no two of these areas (all areas without "regions") held the same number of people; goes in "rules"
  {"type":"offset","person":"<name>","dr":6}  /  {"type":"offset","person":"<name>","dc":-3}
                                                                   my row minus their row is dr / my column minus theirs is dc. "exactly six rows below X" = dr 6; "exactly three columns left of X" = dc -3
  {"type":"company","n":3,"gender":"m"}                            exactly n OTHER people in my area (all of that gender when given). "alone with three men" = n 3, gender "m"
  {"type":"gender","is":"m"}                                       this person is a man ("f" woman)
  {"type":"isRole","role":"bandit"}                                this person has the hidden role; "not the bandit" = {"type":"not","of":{"type":"isRole","role":"bandit"}}
  {"type":"count","role":"bandit","n":2,"test":{...}}             how many OTHER suspects (only holders of "role" when given; leave "role" out for everybody) satisfy test; use "min"/"max" instead of "n" for at least/at most. Inside test, "@self" is the suspect the clue belongs to: "above two bandits" = {"type":"count","role":"bandit","n":2,"test":{"type":"dir","dir":"south","person":"@self"}}; "at least one other person sat on a horse" = {"type":"count","min":1,"test":{"type":"on","what":"horse"}}; "not together with a bandit" = {"type":"count","role":"bandit","n":0,"test":{"type":"with","person":"@self"}}. A count never looks at the suspect himself, so when the clue also rules HIM out as a holder ("the bandit was not in his area": then he can't be the bandit either), add {"type":"not","of":{"type":"isRole","role":"bandit"}} next to the count.
  Rule "every bandit was alone with a non-bandit" = "rules": [{"type":"any","of":[{"type":"not","of":{"type":"isRole","role":"bandit"}},{"type":"all","of":[{"type":"company","n":1},{"type":"count","role":"bandit","n":0,"test":{"type":"with","person":"@self"}}]}]}].
  Any "person" field may be "@<role id>" (only for a role held by ONE suspect) (e.g. "@bandit") meaning whoever has that role: "the bandit was not in his area" = {"type":"not","of":{"type":"with","person":"@bandit"}}; "six rows below the bandit" = {"type":"offset","person":"@bandit","dr":6}.
  "Above/below/left/right of" without "exactly"/"directly" = {"type":"dir",...}; "top-left of" (linksboven) = "northwest".
  gender: set every suspect's gender from the picture, pronouns (he/hij, she/zij) and names; it matters for clues about men/women and roles.
  {"type":"any","of":[...]} {"type":"all","of":[...]} {"type":"not","of":{...}}
  "inKind" kind "sea" matches water and boat/ship areas (and tags "sea"); kind "land" matches every non-sea area.
  Example: "Was in the first or last column. The other one was empty." = {"type":"any","of":[{"type":"all","of":[{"type":"col","n":1},{"type":"emptyCol","n":C}]},{"type":"all","of":[{"type":"col","n":C},{"type":"emptyCol","n":1}]}]}
Use ONLY these constraint types; never invent others. Every part of every clue must be encoded.
More clue patterns from the books (copy the shape):
  "Exactly one row above her was someone in the fountain" = {"type":"count","min":1,"test":{"type":"all","of":[{"type":"in","region":"<fountain>"},{"type":"offset","person":"@self","dr":-1}]}}   (inside a count, offset compares the OTHER person with @self: dr -1 = one row above me, dc 1 = one column right of me)
  "Exactly one column left of him sat a man in a boat" = {"type":"count","min":1,"test":{"type":"all","of":[{"type":"gender","is":"m"},{"type":"inKind","kind":"boat"},{"type":"offset","person":"@self","dc":-1}]}}
  "Was one row above an empty row" = {"type":"any","of":[{"type":"all","of":[{"type":"row","n":1},{"type":"emptyRow","n":2}]}, … one pair per row …]}
  "He or Freek was at sea" (at least one) = {"type":"any","of":[<test>,{"type":"differ","person":"Freek","test":<test>}]}
  "Was the only man who sat on a chair" = {"type":"all","of":[{"type":"on","what":"chair"},{"type":"count","n":0,"test":{"type":"all","of":[{"type":"gender","is":"m"},{"type":"on","what":"chair"}]}}]}
  "Was in one of the three corridors" = {"type":"any","of":[{"type":"in","region":"A"},{"type":"in","region":"B"},{"type":"in","region":"C"}]}
  "Beside a <thing> square" (a marked square of a chapter) = {"type":"beside","what":"<mark label>"}
  Page rules: "Only men can be in the king's chamber" = "rules":[{"type":"any","of":[{"type":"notIn","region":"<id>"},{"type":"gender","is":"m"}]}]; "No area was empty" = "rules":[{"type":"all","of":[for every area id X: {"type":"any","of":[{"type":"in","region":"X"},{"type":"count","min":1,"test":{"type":"in","region":"X"}}]}]}]
  A clue may name furniture by a general word: "tafel"/"table" covers every table-like top the picture shows (desk, counter, stall, dining table); then give those objects type "table" so the clue matches them all.
A page can combine several chapters (e.g. bandits + nobles + Anubis/Ra squares in one puzzle): list every chapter whose symbols or rule boxes appear.
The victim's "alone with the murderer" is implied by victim:true (no constraint needed).

Here is a complete, correct example for one puzzle:
`;

export async function prepareImage(file, maxSide = 2000) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej(new Error('Kan afbeelding niet lezen'));
      i.src = url;
    });
    // the board close-up is cut from a sharper copy than the photo that is sent (at most 3200 px: memory on phones)
    const big = drawScaled(img, 3200);
    const canvas = drawScaled(big, maxSide);
    enhance(canvas);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
    return addBoard({ canvas, dataUrl, base64: dataUrl.split(',')[1] }, big);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function drawScaled(src, maxSide) {
  const w = src.naturalWidth || src.width, h = src.naturalHeight || src.height;
  const scale = Math.min(1, maxSide / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  canvas.getContext('2d').drawImage(src, 0, 0, canvas.width, canvas.height);
  return canvas;
}

// The board cut out of the photo and straightened (photo-grid.js): an extra, sharp close-up for Claude. Never
// fails the scan: no board found (or any error) = no close-up, and the photo alone is used.
function addBoard(img, source) {
  try {
    const found = boardFromPhoto(source.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, source.width, source.height), 1600);
    if (found) {
      const { board } = found;
      const c = document.createElement('canvas');
      c.width = board.width;
      c.height = board.height;
      c.getContext('2d').putImageData(new ImageData(board.data, board.width, board.height), 0, 0);
      enhance(c);
      const dataUrl = c.toDataURL('image/jpeg', 0.9);
      img.board = { canvas: c, dataUrl, base64: dataUrl.split(',')[1] };
    }
  } catch (e) {
    console.warn('board close-up', e);
  }
  return img;
}

// Auto-levels for dim photos (evening light, shadows): stretch brightness between the 1st and 99th percentile
// and lift dark mid-tones. Bright, well-exposed scans are left almost untouched.
function enhance(canvas) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const { width: w, height: h } = canvas;
  const data = ctx.getImageData(0, 0, w, h);
  const px = data.data;
  const hist = new Uint32Array(256);
  const step = Math.max(1, Math.floor((w * h) / 200000)) * 4;
  let n = 0;
  for (let i = 0; i < px.length; i += step) {
    hist[(px[i] * 77 + px[i + 1] * 150 + px[i + 2] * 29) >> 8]++;
    n++;
  }
  const pct = (q) => {
    let acc = 0;
    for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= n * q) return v; }
    return 255;
  };
  const lo = pct(0.01);
  const hi = pct(0.99);
  const mid = pct(0.5);
  if (hi - lo < 40) return; // nearly uniform image: nothing sensible to stretch
  const scale = 255 / (hi - lo);
  const stretchedMid = Math.min(1, Math.max(0, (mid - lo) * scale / 255));
  // gamma that moves the median towards ~0.55 (only brightens, never darkens)
  const gamma = stretchedMid > 0.05 && stretchedMid < 0.55 ? Math.log(0.55) / Math.log(stretchedMid) : 1;
  if (lo < 8 && hi > 247 && gamma > 0.95) return; // already well exposed
  const lut = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++) {
    const x = Math.min(1, Math.max(0, (v - lo) * scale / 255));
    lut[v] = Math.round(255 * Math.pow(x, gamma));
  }
  for (let i = 0; i < px.length; i += 4) {
    px[i] = lut[px[i]];
    px[i + 1] = lut[px[i + 1]];
    px[i + 2] = lut[px[i + 2]];
  }
  ctx.putImageData(data, 0, 0);
}

function extractJson(text) {
  const m = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = m ? m[1] : text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1);
  return JSON.parse(body);
}

// The checked answer made into a puzzle: colours on the objects, portraits cut out of the photos.
function finishScan(puzzle, images) {
  return cropPortraits(spreadObjectColors(puzzle), images);
}

function cropPortraits(puzzle, images) {
  for (const s of puzzle.suspects || []) {
    const b = s.portraitBox;
    if (!Array.isArray(b) || b.length < 4) continue;
    const img = images[b[4] || 0];
    if (!img) continue;
    const { canvas } = img;
    // pixel box; a box outside the photo is a misread, better no portrait than a wrong one
    const [x0, y0] = [Math.max(0, b[0]), Math.max(0, b[1])];
    const [x1, y1] = [Math.min(canvas.width, b[2]), Math.min(canvas.height, b[3])];
    const w = x1 - x0;
    const h = y1 - y0;
    if (w < 16 || h < 16 || b[2] > canvas.width * 1.05 || b[3] > canvas.height * 1.05) { delete s.portraitBox; continue; }
    const side = Math.max(w, h);
    const out = document.createElement('canvas');
    out.width = out.height = 160;
    const ctx = out.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 160, 160);
    // a photo taken sideways or upside down: turn the portrait so the head is on top
    const turn = { right: -90, left: 90, down: 180 }[String(s.portraitUp || '').toLowerCase()] || 0;
    ctx.translate(80, 80);
    ctx.rotate((turn * Math.PI) / 180);
    ctx.drawImage(canvas, x0 + w / 2 - side / 2, y0 + h / 2 - side / 2, side, side, -80, -80, 160, 160);
    delete s.portraitUp;
    s.portrait = out.toDataURL('image/jpeg', 0.8);
    delete s.portraitBox;
  }
  return puzzle;
}

function imageContent(images, { boards = true } = {}) {
  const content = [];
  images.forEach((img, i) => {
    content.push({ type: 'text', text: `Image ${i} (${img.canvas.width}×${img.canvas.height} px):` });
    content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: img.base64 } });
  });
  if (boards) {
    let n = images.length;
    images.forEach((img, i) => {
      if (!img.board) return;
      content.push({ type: 'text', text: `Image ${n++} (${img.board.canvas.width}×${img.board.canvas.height} px): ${closeUpNote(i, images.length)}` });
      content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: img.board.base64 } });
    });
  }
  return content;
}

// what Claude is told about a board close-up (also in the prompt for the Claude app)
function closeUpNote(i, photos) {
  return `the puzzle grid of image ${i}, cut out along its thick outer frame and straightened by the app (plain image processing, no AI). Use this close-up to count rows and columns and to read the walls, terrain and objects. Name labels that stick out over the frame can be cut off here, so read names and clues in the photo${photos > 1 ? 's' : ''}, and give every portraitBox in pixels of a photo (image ${photos > 1 ? `0–${photos - 1}` : '0'}), never of a close-up. If the close-up does not show one whole board, ignore it.`;
}

// Photo(s) -> puzzle JSON.
export async function scanPuzzle(images, opts = {}) {
  const content = imageContent(images);
  content.push({
    type: 'text',
    text: 'Transcribe this Murdoku puzzle into the JSON format. Double-check the grid size, every area wall, every object position and every clue before answering.',
  });
  const puzzle = await converse(content, opts);
  return finishScan(puzzle, images);
}

// Re-check a puzzle the user already corrected by hand: keep their fixes, redo everything else carefully.
export async function recheckPuzzle(images, current, opts = {}) {
  const slim = JSON.parse(JSON.stringify(foldObjectColors(current)));
  for (const k of ['id', 'builtin', 'overridesBuiltin', 'updatedAt', 'chapterRules']) delete slim[k];
  slim.suspects = (slim.suspects || []).map(({ portrait, ...s }) => s);
  const content = imageContent(images);
  content.push({
    type: 'text',
    text: `Below is an earlier transcription of this puzzle. The user has corrected parts of it by hand (for example area walls), so treat the grid size, regionMap and region names as verified: only change them when the image clearly proves them wrong. Re-check everything else against the image(s) with great care: terrain (kind by texture, and a printed colour per terrain char in terrainColors), every object (position, type from the icon list, occupiable; keep the icon, items and standIn that are there and right), the colour per kind in objectColors, region kinds/tags, roles, the note, and above all every clue: encode each part of each clue with the allowed constraint types. Then output the complete corrected JSON (give every suspect a portraitBox in pixels; the earlier portraits may be cut out wrongly).

\`\`\`json
${JSON.stringify(slim, null, 1)}
\`\`\``,
  });
  const puzzle = await converse(content, opts);
  puzzle.objectColors = { ...slim.objectColors, ...puzzle.objectColors };
  // keep the portraits we already have
  const old = new Map((current.suspects || []).map((s) => [String(s.name || '').toLowerCase(), s.portrait]));
  for (const s of puzzle.suspects || []) {
    // a freshly located portrait wins; otherwise keep the one we had
    const pic = old.get(String(s.name || '').toLowerCase());
    if (pic && !Array.isArray(s.portraitBox)) s.portrait = pic;
  }
  return finishScan(puzzle, images);
}

// One conversation: transcribe, then let the solver check the result; on no/multiple solutions the findings go back to
// the model for a fix (MAX_REPAIRS rounds).
// opts: { apiKey, model, effort, signal, onProgress({ round, phase: 'wait'|'thinking'|'writing', thinking, text }) }
const SCAN_CHECK_MS = 20000;

// example: the worked example to show (raw puzzle JSON, see scan-example.js); without one the general example.
async function converse(content, { apiKey, model, effort, signal, onProgress, onCost, chapters = [], chosenChapters = null, example = null }) {
  if (!apiKey) throw new Error('Geen API-sleutel');
  const client = await makeClient(apiKey);
  // cache the system prompt + photos: repair rounds then re-read them at a fraction of the price
  const cached = content.map((b, i) => (i === content.length - 1 ? { ...b, cache_control: { type: 'ephemeral' } } : b));
  const messages = [{ role: 'user', content: cached }];
  const system = SYSTEM + '```json\n' + exampleText(example || GENERAL_SCAN_EXAMPLE) + '\n```' + chapterPrompt(chapters, chosenChapters);
  let puzzle = null;
  const level = effort || 'medium';
  // "Zuinig" never pays for a repair round; otherwise one cheap round (low effort, only the changed fields)
  const repairs = level === 'low' ? 0 : MAX_REPAIRS;
  const cost = { usd: 0, input: 0, output: 0 };
  for (let round = 0; round <= repairs; round++) {
    const prog = { round, phase: 'wait', thinking: 0, text: 0 };
    onProgress?.({ ...prog });
    const stream = client.beta.messages.stream({
      model: model || 'claude-opus-5-5',
      // output tokens are the expensive part: a transcription needs a few thousand, the rest is thinking.
      // A hard cap keeps a single scan affordable; the stop button ends billing earlier.
      max_tokens: round ? REPAIR_BUDGET : OUTPUT_BUDGET[level] || 24000,
      // summarized thinking streams while the model reasons, so the app can show it is still busy
      thinking: { type: 'adaptive', display: 'summarized' },
      output_config: { effort: round ? 'low' : level },
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system,
      messages,
    }, { signal });
    stream.on('thinking', (delta) => {
      prog.phase = 'thinking';
      prog.thinking += delta.length;
      onProgress?.({ ...prog });
    });
    stream.on('text', (delta) => {
      prog.phase = 'writing';
      prog.text += delta.length;
      onProgress?.({ ...prog });
    });
    let msg;
    try {
      msg = await stream.finalMessage();
    } catch (e) {
      // a failed repair round still leaves the earlier transcription usable
      if (puzzle && !signal?.aborted) break;
      throw e;
    } finally {
      const u = (await stream.finalMessage().catch(() => null))?.usage || stream.currentMessage?.usage;
      if (u) { addCost(cost, u, model); onCost?.({ ...cost }); }
    }
    if (msg.stop_reason === 'refusal') throw new Error('Het model weigerde dit verzoek.');
    if (msg.stop_reason === 'max_tokens') {
      if (puzzle) break;
      throw new Error('Claude had niet genoeg ruimte om het antwoord af te maken. Probeer het opnieuw met één scherpe foto, of kies "Zuinig" scannen in Instellingen.');
    }
    const text = msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n');
    let candidate;
    try {
      candidate = extractJson(text);
      // a repair answer only holds the fields that changed
      if (puzzle && round) candidate = { ...puzzle, ...candidate };
    } catch (e) {
      if (!puzzle && round === repairs) throw e;
      messages.push({ role: 'assistant', content: msg.content });
      messages.push({ role: 'user', content: `Your JSON could not be parsed (${e.message}). Output the corrected JSON again.` });
      continue;
    }
    // the solver runs in a worker with a time limit: a wrong transcription can make it search for very long, and on
    // the main thread that froze the whole app. Out of time = no feedback, the transcription is kept as it is.
    // the rules of the recognised chapters are part of the puzzle: the solver check must see them
    applyChapters(candidate, chapters);
    const feedback = await scanCheckAsync(candidate, SCAN_CHECK_MS);
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    // keep an earlier answer that at least loads when the repair broke it
    if (!(puzzle && feedback && feedback.loadError)) puzzle = candidate;
    if (!feedback || round === repairs) break;
    messages.push({ role: 'assistant', content: msg.content });
    messages.push({
      role: 'user',
      content: repairText(feedback),
    });
  }
  return puzzle;
}

// Rebuild a prepared image from a stored data URL.
export async function imageFromDataUrl(dataUrl) {
  const img = await new Promise((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = () => rej(new Error('Kan afbeelding niet lezen'));
    i.src = dataUrl;
  });
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  canvas.getContext('2d').drawImage(img, 0, 0);
  return addBoard({ canvas, dataUrl, base64: dataUrl.split(',')[1] }, canvas);
}

// what the model gets back when the solver finds problems (also copied for the Claude app)
export function repairText(feedback) {
  return `I ran the solver on your JSON. Problems:\n- ${feedback.join('\n- ')}\n\nA real Murdoku has exactly one solution, so the transcription is wrong somewhere. Look at the image(s) again: recount rows/columns, retrace every thick wall, recheck objects and which squares are occupiable, and re-read every clue (each word must be encoded, only the allowed constraint types). Keep your reasoning short. Then output ONE compact JSON object holding ONLY the top-level fields you change, each one complete (for example {"regionMap":[...],"objects":[...]}; a change to one suspect means the whole "suspects" array). Output {} when you find nothing to change.`;
}

// ---- Free: scanning through the user's own Claude app (claude.ai or the Claude mobile app, on their own
// subscription, no API key). The app makes the same instructions as an API scan into one text, the user pastes it
// into a new chat with the photos and close-ups attached, and pastes Claude's answer back here. The solver check
// and the repair round work as in an API scan, with the user carrying the texts back and forth.

// The images to attach, in this order: the photos, then the close-ups. { name, dataUrl, width, height }
export function appScanFiles(images) {
  const photos = images.map((img, i) => ({ name: `murdoku-foto-${i + 1}.jpg`, dataUrl: img.dataUrl, width: img.canvas.width, height: img.canvas.height }));
  const boards = images.flatMap((img, i) => (img.board ? [{ name: `murdoku-raster-${i + 1}.jpg`, dataUrl: img.board.dataUrl, width: img.board.canvas.width, height: img.board.canvas.height, of: i }] : []));
  return [...photos, ...boards];
}

// The whole instruction as one text to paste.
export function appScanPrompt(images, { chapters = [], chosenChapters = null, example = null } = {}) {
  const files = appScanFiles(images);
  const list = files.map((f, k) => `Image ${k} = ${f.name} (${f.width}×${f.height} px)${f.of === undefined ? ': a photo of the puzzle.' : `: ${closeUpNote(f.of, images.length)}`}`);
  // (the first line is the task: the Claude app may get only the attachments, without a message)
  return 'TASK: transcribe the attached Murdoku puzzle photos into the JSON format described below, and answer with that JSON.\n\n'
    + SYSTEM + '```json\n' + exampleText(example || GENERAL_SCAN_EXAMPLE) + '\n```' + chapterPrompt(chapters, chosenChapters)
    + `\n\n---\n\nThe attached images, in this order:\n${list.join('\n')}\nIf the names of the images are not shown to you: the photos show the whole page(s), a close-up shows only the straightened grid. The chat may show you the images smaller: still give every portraitBox in pixels of the sizes stated here.\n\n`
    + 'Transcribe this Murdoku puzzle into the JSON format. Double-check the grid size, every area wall, every object position and every clue before answering.';
}

// Claude's pasted answer: the puzzle (merged into `previous` when it is a repair answer holding only the changed
// fields) and the solver's findings (null = exactly one solution). Throws when there is no readable JSON.
export async function checkAppAnswer(text, { chapters = [], previous = null } = {}) {
  let puzzle = extractJson(text);
  if (previous) puzzle = { ...previous, ...puzzle };
  applyChapters(puzzle, chapters);
  const feedback = await scanCheckAsync(puzzle, SCAN_CHECK_MS);
  return { puzzle, feedback };
}

// The same for an answer from the Claude app (which stays as it is, for a next repair).
export function finishAppScan(puzzle, images) {
  return finishScan(JSON.parse(JSON.stringify(puzzle)), images);
}

const MAX_REPAIRS = 1;
const OUTPUT_BUDGET = { low: 16000, medium: 24000, high: 32000 };
const REPAIR_BUDGET = 12000;

// $ per million tokens: [input, output, cache write (5 min), cache read]
const PRICES = { 'claude-opus-5-5': [4, 20, 5, 0.2], 'claude-sonnet-5-5': [2, 10, 2.5, 0.1], 'claude-fable-5-2': [8, 40, 10, 0.2] };

// The most one API scan can cost, in $: both rounds writing their full output budget (that is the cap, see
// OUTPUT_BUDGET/REPAIR_BUDGET), plus a generous estimate of the input: instructions and worked example (~12k
// tokens), each image at most ~2.5k tokens, and the repair round reading it all again from the cache along with the
// first answer. A real scan usually costs well below this.
export function maxScanCost({ model, effort, imageCount = 2 } = {}) {
  const [pi, po, pw, pr] = PRICES[model] || PRICES['claude-opus-5-5'];
  const level = effort || 'medium';
  const first = OUTPUT_BUDGET[level] || OUTPUT_BUDGET.medium;
  const input = 12000 + imageCount * 2500;
  let usd = input * pw + first * po;
  if (level !== 'low') usd += MAX_REPAIRS * (input * pr + first * pi + 1000 * pi + REPAIR_BUDGET * po);
  return usd / 1e6;
}
// The most one chapter scan (API) can cost: one round with its full output budget.
export function maxChapterCost({ model, imageCount = 2 } = {}) {
  const [, po, pw] = PRICES[model] || PRICES['claude-opus-5-5'];
  return ((10000 + imageCount * 2500) * pw + 16000 * po) / 1e6;
}
function addCost(cost, u, model) {
  const [pi, po, pw, pr] = PRICES[model] || PRICES['claude-opus-5-5'];
  const inTok = (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0);
  cost.input += inTok;
  cost.output += u.output_tokens || 0;
  cost.usd += ((u.input_tokens || 0) * pi + (u.output_tokens || 0) * po + (u.cache_creation_input_tokens || 0) * pw + (u.cache_read_input_tokens || 0) * pr) / 1e6;
}

// null when the puzzle is well-formed with exactly one solution, else a list of findings for the model.

// Photo(s) of a chapter's introduction page(s) -> chapter definition (see chapters.js).
export async function scanChapter(images, { apiKey, model, signal, onProgress, onCost }) {
  if (!apiKey) throw new Error('Geen API-sleutel');
  const client = await makeClient(apiKey);
  const content = imageContent(images, { boards: false });
  content.push({ type: 'text', text: 'Turn this chapter introduction into the chapter JSON.' });
  const prog = { round: 0, phase: 'wait', thinking: 0, text: 0 };
  onProgress?.({ ...prog });
  const stream = client.beta.messages.stream({
    model: model || 'claude-opus-5-5',
    max_tokens: 16000,
    thinking: { type: 'adaptive', display: 'summarized' },
    output_config: { effort: 'medium' },
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    // the puzzle format explained, without the trailing example announcement
    system: CHAPTER_SYSTEM(),
    messages: [{ role: 'user', content }],
  }, { signal });
  stream.on('thinking', (d) => { prog.phase = 'thinking'; prog.thinking += d.length; onProgress?.({ ...prog }); });
  stream.on('text', (d) => { prog.phase = 'writing'; prog.text += d.length; onProgress?.({ ...prog }); });
  const cost = { usd: 0, input: 0, output: 0 };
  let msg;
  try {
    msg = await stream.finalMessage();
  } finally {
    const u = (await stream.finalMessage().catch(() => null))?.usage || stream.currentMessage?.usage;
    if (u) { addCost(cost, u, model); onCost?.({ ...cost }); }
  }
  if (msg.stop_reason === 'refusal') throw new Error('Het model weigerde dit verzoek.');
  return chapterFromText(msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n'));
}

// the instructions for reading a chapter introduction (API scan and Claude app alike)
const CHAPTER_SYSTEM = () => SYSTEM.replace(/Here is a complete, correct example[^\n]*\n?$/, '') + '\n\n' + CHAPTER_SCAN_PROMPT;

// The same chapter scan through the user's own Claude app: one text with the whole instruction, the photos attached.
export function appChapterPrompt(images) {
  const list = images.map((img, k) => `Image ${k} = murdoku-hoofdstuk-${k + 1}.jpg (${img.canvas.width}×${img.canvas.height} px)`);
  return 'TASK: turn the attached photos of a Murdoku chapter introduction into the chapter JSON described below, and answer with that JSON.\n\n'
    + CHAPTER_SYSTEM() + `\n\n---\n\nThe attached images, in this order:\n${list.join('\n')}\n\nTurn this chapter introduction into the chapter JSON.`;
}
export function appChapterFiles(images) {
  return images.map((img, i) => ({ name: `murdoku-hoofdstuk-${i + 1}.jpg`, dataUrl: img.dataUrl }));
}

// Claude's answer (API or pasted from the Claude app) -> a chapter definition. Throws when there is no chapter JSON.
export function chapterFromText(text) {
  const ch = extractJson(text);
  if (!ch || typeof ch !== 'object' || Array.isArray(ch) || !(ch.title || ch.rules || ch.summary)) throw new Error('no chapter');
  ch.id = String(ch.id || ch.title || 'hoofdstuk').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'hoofdstuk';
  for (const k of ['summary', 'occupiable', 'notOccupiable', 'rules', 'roles']) if (!Array.isArray(ch[k])) ch[k] = [];
  return ch;
}
