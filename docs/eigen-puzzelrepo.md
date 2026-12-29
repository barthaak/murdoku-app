# Een eigen puzzelrepo

De app in deze repo bevat **geen puzzels**, op één zelfgemaakte voorbeeldpuzzel na. Puzzels krijg je op twee
manieren:

1. **Zelf scannen of invoeren, in de app.** Die puzzels staan op je apparaat en gaan via de synchronisatie (je
   GitHub-gist) naar je andere apparaten. Daar heb je geen puzzelrepo voor nodig.
2. **Uit een puzzelrepo.** Dat is een aparte, **privé** GitHub-repo met een vaste verzameling puzzelbestanden. De app
   laadt die puzzels bij het opstarten, voor iedereen die de app gebruikt, op elk apparaat, zonder dat iemand ze
   hoeft te scannen.

In de rest van de documentatie heet zo'n repo "de puzzelrepo". Er bestaat er een met de puzzels uit het
Murdoku-boek, die de maker van deze app alleen deelt met mensen die de maker kent. Die zit **niet** in deze openbare repo, omdat de
puzzels onder het auteursrecht van de makers van het boek vallen. Heb je die niet, dan kun je zelf een puzzelrepo
maken, met je eigen puzzels.

## Heb je er een nodig?

| Je wilt… | Puzzelrepo nodig? |
|---|---|
| Spelen, zelf puzzels scannen, op al je eigen apparaten | Nee: synchroniseren is genoeg (zie [installatie.md](installatie.md), stap 3) |
| Een vaste verzameling puzzels voor je hele huishouden, ook voor wie een eigen token of geen sync heeft | Ja |
| Puzzels delen met vrienden, die zelf de app online zetten | Ja: je geeft hen toegang tot je puzzelrepo |
| De puzzels in de Android- of iOS-app inbouwen, zodat ze er meteen in zitten | Ja |
| Je gescande puzzels bewaren met hun geschiedenis, los van je gist | Ja |

## Wat erin staat

```
mijn-puzzelrepo/
  puzzles/
    index.json                 de lijst met puzzels die de app laadt, in deze volgorde
    <id>.json                  één bestand per puzzel
    <id>/                      optioneel: de portretten van de verdachten van die puzzel (jpg)
    chapters.json              optioneel: hoofdstukken met eigen regels, en de algemene spelregels
  build.sh                     bouwt de website: haalt de code van de app op en zet de puzzels erin
  .github/workflows/ios-release.yml   optioneel: bouwt de iOS-app mét deze puzzels
  .gitignore
```

- **`index.json`** is `{ "puzzles": ["eerste.json", "tweede.json"] }`. Alleen puzzels die hier staan, laadt de app.
  Optioneel: `"revised": <tijd in ms>`. Een kopie die iemand vóór dat moment in de app bewerkte, verbergt de puzzel uit
  de repo dan niet meer (zolang de gebieden en de verdachten gelijk zijn). Zet het op nu (`node -p "Date.now()"`) als je
  bewerkingen van spelers in de repo hebt verwerkt.
- **Een puzzelbestand** heeft het formaat uit [puzzle-format.md](puzzle-format.md). Houd het `id` gelijk zodra
  mensen ermee spelen: de voortgang hoort bij het `id`.
- **Portretten** mogen in het puzzelbestand zelf staan (zo komen ze uit de app), of als los bestand, met in het
  puzzelbestand `"portrait": "puzzles/<id>/naam.jpg"`.
- **`chapters.json`** heb je meestal niet nodig: zonder dit bestand werkt alles, alleen zonder hoofdstukregels
  vanuit de repo. Eigen hoofdstukken maak je ook gewoon in de app (**＋ Nieuw hoofdstuk**); die gaan mee met de
  synchronisatie. Het formaat staat in [`web/js/chapters.js`](../web/js/chapters.js) (`setBookChapters`).

## Een puzzelrepo maken

Een kant-en-klaar begin staat in deze repo, in [`templates/puzzle-repo/`](../templates/puzzle-repo): `build.sh`,
de iOS-workflow, een `.gitignore` en een `puzzles/`-map met de voorbeeldpuzzel.

1. **Maak op GitHub een nieuwe, lege repo:** + → **New repository**, bijvoorbeeld `murdoku-puzzles`. Zet hem op
   **Private** en vink niets aan (geen README, geen licentie).
2. **Zet het sjabloon erin.** In een terminal, in de map waar deze repo staat (dus `murdoku-app/` ligt in die map):

   ```
   cp -r murdoku-app/templates/puzzle-repo murdoku-puzzles
   cd murdoku-puzzles
   git init -b main
   git add -A
   git commit -m "Mijn puzzels"
   git remote add origin https://github.com/<jouw-naam>/murdoku-puzzles.git
   git push -u origin main
   ```

   Op Windows in PowerShell is de eerste regel `Copy-Item -Recurse murdoku-app\templates\puzzle-repo murdoku-puzzles`.
   Noem de map **`murdoku-puzzles`** en zet hem **naast** `murdoku-app`: dan vinden de scripts van de app hem
   vanzelf (zie hieronder).
3. **Wijst je site naar een eigen fork van de code?** Zet dan in `build.sh` bij `CODE_REPO` het adres van je fork, of
   zet later bij Cloudflare de variabele `CODE_REPO`. Zonder fork gebruikt hij de openbare code van deze repo.

Liever zonder terminal? Maak de lege repo, en sleep op GitHub de bestanden uit `templates/puzzle-repo/` in de repo
via **Add file → Upload files**. Let op: de map `.github` en het bestand `.gitignore` zijn op sommige computers
verborgen.

## Een puzzel toevoegen

1. Open de puzzel in de app en kies **Bewerken** → tabblad **JSON** → **JSON downloaden**. Je krijgt `<id>.json`,
   met de portretten erin.
2. Zet het bestand in `puzzles/` en zet de bestandsnaam in `puzzles/index.json`, op de plek waar je hem in de lijst
   wilt.
3. Haal de voorbeeldpuzzel weg als je die niet meer wilt: het bestand, en de regel in `index.json`.
4. Commit en push. Een site die vanuit de repo bouwt, staat na een paar minuten bij.

Je eigen exemplaar op je apparaat blijft gewoon bestaan en gaat voor: met hetzelfde `id` zie je de puzzel één keer,
en je voortgang blijft staan.

## De puzzelrepo gebruiken

**Op je eigen computer.** Staat de puzzelrepo naast deze repo, als `murdoku-puzzles/`, dan gebruiken
`scripts/serve.ps1` (lokaal spelen), `scripts/build-android.ps1` (de Android-app) en de andere scripts de puzzels
daaruit. Staat hij ergens anders, zet dan de variabele `MURDOKU_PUZZLES` op zijn map `puzzles`. Controleren welke
map gebruikt wordt: `node scripts/puzzles.mjs`.

**Als website.** Volg [cloudflare-hosting.md](cloudflare-hosting.md), met drie verschillen:

| | Zonder puzzelrepo | Met puzzelrepo |
|---|---|---|
| De repo die je aan Cloudflare koppelt | je fork van deze code | **je puzzelrepo** |
| Build command | `npm run vendor:sdk` | **`bash build.sh`** |
| Build output directory | `web` | **`site`** |

`build.sh` haalt bij elke build de nieuwste code op, zet je puzzels erin en levert de map `site/` af, plus de
functie voor synchroniseren. Een push naar je puzzelrepo bouwt de site vanzelf opnieuw. Een nieuwe versie van de
code komt mee bij de volgende build: klik bij je Pages-project op **Deployments → ⋯ → Retry deployment**. Beheer je
zelf een fork van de code, dan kan dat automatisch met een deploy hook:
1. Bij je Pages-project: **Settings → Build → Deploy Hooks → +**, voor branch `main`. Kopieer het adres. Behandel
   het als een wachtwoord: wie het heeft, kan je site laten bouwen.
2. In je fork van de code: **Settings → Secrets and variables → Actions → New repository secret**, naam
   `CLOUDFLARE_DEPLOY_HOOK`, en als waarde dat adres.
3. Voortaan start de workflow **Update site** na elke push naar `main` van je fork een nieuwe build van je site.

Zet je site **altijd achter de inlog** (Cloudflare Access) als er puzzels op staan die niet van jou zijn.

**In de iOS-app.** Start in je puzzelrepo de workflow **iOS release** (Actions → iOS release → Run workflow). Die
bouwt de app mét je puzzels en zet hem in een release van je puzzelrepo. Let op: in een privérepo tellen de
macOS-minuten van GitHub 10× mee, en de gratis minuten zijn beperkt.

## Delen met anderen

- **Toegang geven:** in je puzzelrepo **Settings → Collaborators → Add people**. Die persoon kan de repo dan lezen.
- **Wat de ander doet:** een eigen privékopie maken (een lege privérepo, en dan `git clone` van jouw repo en
  `git push` naar de eigen repo), en die aan een eigen Cloudflare-account koppelen zoals hierboven. Cloudflare moet
  aan een repo van die persoon zelf hangen.
- **Nieuwe puzzels doorgeven:** jij pusht naar je eigen repo. De ander haalt ze op met `git pull upstream main` en
  `git push origin main`, met jouw repo als `upstream`. Jouw push verandert nooit vanzelf iets
  bij de ander.
- **Houd de repo privé** als er puzzels in staan die je niet zelf gemaakt hebt, zoals puzzels uit een boek of
  tijdschrift. Deel hem dan alleen met mensen die je kent.
