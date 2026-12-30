# Puzzelformaat (JSON)

Een puzzel is één JSON-bestand. Voorbeeld: `GENERAL_EXAMPLE` in [`web/js/scan-example.js`](../web/js/scan-example.js)
(een kleine, zelfgemaakte puzzel; als bestand ook in [`templates/puzzle-repo/puzzles/`](../templates/puzzle-repo/puzzles)).
Zo'n bestand zet je in een eigen puzzelrepo: zie [eigen-puzzelrepo.md](eigen-puzzelrepo.md).
Coördinaten zijn `[rij, kolom]`, beginnend bij 0 linksboven.

| Veld | Betekenis |
|---|---|
| `id` | vaste, unieke naam van de puzzel, bv. `het-buitenhuis`. De voortgang hoort bij het `id`: verander het niet meer zodra iemand de puzzel speelt. Gebruik hem ook als bestandsnaam (`<id>.json`) |
| `format` | versie van het formaat: `1` |
| `title`, `intro`, `note`, `lang` | titel, ondertitel, extra regelkader, taal |
| `rows`, `cols` | rastergrootte (meestal N×N; niet-vierkant mag, bv. 5×6: dan min(rijen, kolommen) verdachten en blijven er lijnen leeg) |
| `regionMap` | `rows` strings van `cols` tekens: per vakje de id van het gebied. Dikke muren liggen tussen verschillende id's. Id's zijn hoofdletterongevoelig (`a` en `A` zijn hetzelfde gebied). Een `.` is geen vakje (gat in een onregelmatig bord); zet dan ook een `.` in `terrainMap`. |
| `terrainMap` + `terrainKey` | per vakje een teken voor de ondergrond, `terrainKey` vertaalt teken → naam (`grass`, `sand`, `water`, `boat`, `floor`, `tiles`, `carpet`, …). Geef een ondergrond nooit dezelfde naam als een objecttype. |
| `terrainColors` | optioneel: eigen kleur per ondergrondteken, bv. `{"g": "#8fc46a"}`, zodat het bord op de foto lijkt |
| `terrainLooks` | optioneel, alleen voor het uiterlijk: eigen vloerpatroon en tweede kleur per ondergrondteken, bv. `{"t": {"pattern": "diamond", "color2": "#c9a3d6"}}`. Patronen: `plain`, `tiles` (2×2 blokken), `checks` (4×4 blokjes), `diamond`, `dots`, `slabs`, `parquet`, `lattice`, `asphalt`, `planks`, `brick`, `stonewall`, `grass`, `water`, `rock`, `snow`, `field` (dichte sprietjes), `bricks` (liggende stenen), `blocks` (grote blokken), `stones` (platte keien), `pebbles` (kleine keien), `waves` (golvend zand), `ripples` (rimpels), `trellis` (dunne schuine ruitjes), `gleam` (glans), `spots` (stippen), `patches` (vlekken). Bij een tapijt is `color2` de kleur van de rand. Aanwijzingen kijken altijd naar de naam in `terrainKey`, nooit naar het patroon. Vakjes met hetzelfde tapijtteken die aan elkaar liggen zijn samen één tapijt met één rand eromheen; twee losse tapijten naast elkaar krijgen elk een eigen teken. |
| `terrainOccupiable` | optioneel, bv. `{"water": false}` als een hele ondergrond niet bezet mag worden |
| `regions` | `[{ id, name, kind, tags, labelCell, unlabeled }]`. `name: null` = onbekend (`???`). `kind`: `room`, `island`, `coast`, `water`, `boat`, … `tags`: extra soorten, bv. `["sea"]` of `["land"]`. `unlabeled: true` = gebied zonder gedrukt label. |
| `unknownNames` | kandidaatnamen voor de `???`-gebieden; de speler wijst ze toe door op het label te tikken |
| `synonyms` | woorden uit de aanwijzingen → ondergrond/object/soort, bv. `{"ton": "barrel"}` |
| `roles` | verborgen rollen, bv. `[{ "id": "bandit", "name": "bandiet", "count": 3 }]`: precies `count` (standaard 1) verdachten hebben die rol. Met `"among": [namen]` kan het alleen een van hen zijn |
| `rules` | regels die voor elke verdachte gelden, bv. "alle bandieten waren alleen met een niet-bandiet" |
| `objects` | `[{ type, label?, showLabel?, cells: [[r,c],…], occupiable }]`. `type` is een Engelse naam uit de iconenlijst (`OBJECT_TYPES` in `web/js/art.js`); Nederlandse woorden worden vertaald. Een `label` wordt alleen getoond met `showLabel: true`. Alleen voor het uiterlijk, ook optioneel: `icon` (een andere tekening, bv. `"icon": "armchair"` bij `"type": "chair"`; de lijst staat in `ICON_VARIANTS` in `art.js`; de aanwijzingen blijven naar `type` kijken), `color` (de hoofdkleur, zoals het tafelblad of de deken van een bed) en `color2` (de pot van een plant, de boeken in een kast), `standIn` (voor een voorwerp zonder eigen tekening: het type dat er het meest op lijkt, bv. `{"type": "telescope", "label": "telescoop", "standIn": "tv"}`; de editor meldt dat er een tekening ontbreekt) en `items` (spullen op een tafel, bv. `[{ "what": "mug", "at": [3.5, 2.5] }]`: `at` is het midden in vakken vanaf linksboven, de lijst staat in `web/js/table-items.js`; iets buiten de lijst, met eventueel een `label`, wordt niet getekend maar in de editor genoemd). |
| `suspects` | `[{ name, gender, victim?, clue, portrait?, constraints: [...] }]` — precies één `victim: true` |

In `clue` worden `**vetgedrukte**` woorden vet getoond. `portrait` is een pad (`puzzles/...jpg`) of data-URL.

## Regels (`constraints`)

Alle regels van een verdachte moeten gelden. `what` verwijst naar een ondergrond, objecttype of objectlabel;
`region` naar een gebieds-id of -naam (ook de onbekende namen).
Elke regel mag een `text` hebben: de woorden uit de aanwijzing die hij weergeeft (bv. `"Iemand zat in de **cel**."`).
De hints citeren dan precies dat stuk. Zonder `text` citeren ze de bijbehorende zin (als de aanwijzing evenveel
zinnen als regels heeft), anders de hele aanwijzing.

| Regel | Betekenis |
|---|---|
| `{"type":"on","what":"chair"}` | staat op/in (zat op een stoel, in het water, op een schip) |
| `{"type":"only","what":"sand"}` | de enige op … |
| `{"type":"beside","what":"tree"}` | naast een object: direct links/rechts/boven/onder **en** in hetzelfde gebied. Met `"n":2` / `"min":2`: naast (minstens) twee verschillende objecten. Met `"dir":"west"` (of een lijst): alleen direct links/… ervan. `"what":"window"` = voor een raam |
| `{"type":"sharedBeside","what":"tv","person":"X"}` | naast precies hetzelfde object als X |
| `{"type":"besideArea","region":"Keuken"}` | naast een muur met dat gebied aan de andere kant; met `"empty":true`: een gebied waar niemand was |
| `{"type":"beside","person":"Anna"}` | naast een persoon (zelfde gebied) |
| `{"type":"in","region":"Keuken"}` / `notIn` | in (niet in) een gebied |
| `{"type":"inKind","kind":"island"}` | in een gebied van die soort of tag (op een eiland, in een kamer). `sea` = water- en boot/schipgebieden (een schip ligt op zee), `land` = alle andere |
| `{"type":"corner"}`, `{"type":"edge"}` | hoek / rand van het raster |
| `{"type":"corner","of":"area"}` | hoek van het eigen gebied (waar twee grenzen van het gebied samenkomen) |
| `{"type":"diagonal","person":"X"}` | op dezelfde diagonale lijn als X |
| `{"type":"isVictim"}` | is het slachtoffer (voor hoofdstukregels) |
| `{"type":"row","n":1}`, `{"type":"col","n":3}` | in rij/kolom n (1 = eerste) |
| `{"type":"dir","dir":"north","person":"Bob"}` | ten noorden/zuiden/oosten/westen (of `northeast`, …) van een persoon of object (`what`) |
| `{"type":"sameRow"/"sameCol","person":"Bob"}` | zelfde rij / kolom; met `"what":"cactus"`: er staat zo'n object in mijn rij / kolom (`"area":"same"` / `"other"`: in hetzelfde / een ander gebied) |
| `{"type":"with","person":"Bob"}` | in hetzelfde gebied als |
| `{"type":"alone"}` | alleen in zijn/haar gebied |
| `{"type":"only","test":{…}}` | de enige die aan `test` voldoet (bv. de enige naast een ton) |
| `{"type":"same","person":"Bob","test":{…}}` / `differ` | allebei wel of allebei niet / precies één van beiden |
| `{"type":"emptyRow","n":2}`, `{"type":"emptyCol","n":6}` | niemand in die rij / kolom |
| `{"type":"emptyAreas","n":4}` | precies n gebieden zijn leeg (bij `rules`; 0 = geen leeg gebied); met `"regions":[…]` tellen alleen die gebieden |
| `{"type":"diffAreas","regions":[…]}` | in geen twee van deze gebieden (zonder `regions`: alle) waren evenveel personen (bij `rules`) |
| `{"type":"offset","person":"Bob","dr":6}` / `"dc":-3` | precies 6 rijen onder / 3 kolommen links van |
| `{"type":"company","n":3,"gender":"m"}` | precies n anderen in mijn gebied (allemaal van dat geslacht) |
| `{"type":"gender","is":"m"}`, `{"type":"isRole","role":"bandit"}` | is een man / heeft de rol |
| `{"type":"wall"}` | staat naast een muur (rand van het raster of dikke muur tussen gebieden) |
| `{"type":"count","role":"bandit","n":2,"test":{…}}` | zoveel ándere verdachten (alleen rolhouders als `role` gegeven is) voldoen aan `test`; ook `min`/`max`; in `test` is `"@self"` de verdachte zelf |
| `{"type":"any","of":[…]}`, `{"type":"all","of":[…]}`, `{"type":"not","of":{…}}` | of / en / niet |

Elk `person`-veld mag `"@bandit"` zijn: wie de rol heeft (de oplosser probeert alle mogelijkheden).

Vaste spelregels (niet als regel opgeven): hoogstens één persoon per rij en kolom, alleen op bezetbare vakjes, en het slachtoffer
was alleen in zijn gebied met precies één ander: de moordenaar.

De oplosser in `web/js/solver.js` probeert alle plaatsingen (en alle naamtoewijzingen voor `???`-gebieden) en meldt in de
editor of er precies één oplossing is. Die oplossing wordt gebruikt voor hints en om in te dienen.


## Hoofdstukken, rollen en markeringen

- `chapters`: ids van hoofdstukken waarvan de speciale regels gelden: hoofdstukken uit `chapters.json` van een
  [puzzelrepo](eigen-puzzelrepo.md), of die je in de app zelf gemaakt hebt (gebruikt door `web/js/chapters.js`).
  Kent de app een hoofdstuk niet (nog niet gesynchroniseerd, of verwijderd), dan gelden de regels die al in
  `chapterRules` in het bestand staan. De app kopieert
  hun regels naar `chapterRules` (gelden voor elke verdachte, net als `rules`) en vult rollen aan met de hoofdstuk-sjablonen.
- `unknownTheme`: wat de scanner niet kon plaatsen (onbekend thema of onbekende speciale vakken).
- Rollen: `{"id","name","count"}` = verborgen rol; `{"id","name","members":[namen]}` = zichtbare klasse
  (bv. edele/dorpeling/ridder); `{"id","name","count","test":{...}}` = rol die precies hoort bij wie aan de test voldoet
  (bv. een taak bij taakvakken); precies `count` verdachten voldoen eraan.
- Objecten: `{"type":"mark","label","color","icon","cells"}` = markering op vrije vakken (taakvak, Anubis-/Ra-vak);
  `{"on","what":"<label>"}` test erop staan. `{"between":true,"cells":[...]}` = ding op de lijn tussen vakken
  (deur in een muur: altijd precies 2 aangrenzende vakken, één vak breed — een deur met 4 vakken wordt bij het laden teruggebracht tot het paar aan weerszijden van de muur; kat op een kruispunt: 4 vakken; een raam (`window`) net als een deur, en aan de buitenrand met één vak en `"side":"t|b|l|r"`); die vakken blijven vrij en gelden als "naast" het ding.
