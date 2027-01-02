# Murdoku Scanner

Maak een foto of upload een scan van een **Murdoku**-puzzel (uit een boek, tijdschrift of print) en speel hem als
digitale puzzel, met dezelfde bediening als de online speler op murdoku.com:

- **spelen:** kies een verdachte, **tik** op een vakje voor een potloodnotitie en **houd een vakje ingedrukt** om hem
  neer te zetten. Rij en kolom krijgen dan vanzelf X'en. Verder een X-gereedschap (ook slepend), een gum (vasthouden
  wist alles), ongedaan maken en opnieuw;
- **hints** die eerst alleen een duwtje geven en pas op verzoek concreter worden, en die eerst een foute notitie of
  X aanwijzen;
- **indienen** met controle, en daarna "de moordenaar is …";
- gebieden zonder naam op de foto (`???`) benoem je zelf door op het label te tikken;
- timer, donkere modus, Nederlands en Engels, en **profielen** voor iedere speler, elk met een eigen voortgang;
- **synchroniseren**: je puzzels, voortgang en profielen gelijk op al je apparaten, via een geheime gist op je eigen
  GitHub-account.

De puzzels uit het Murdoku-boek zitten **niet** in deze repo: die vallen onder het auteursrecht van de makers.
Zonder puzzels krijg je een zelfgemaakte voorbeeldpuzzel, en scan je of voer je zelf puzzels in. Een vaste
verzameling puzzels voor iedereen die je app gebruikt, zet je in een **puzzelrepo**: een aparte, privé GitHub-repo
met alleen puzzelbestanden. Die kun je zelf maken met je eigen puzzels (zie
[docs/eigen-puzzelrepo.md](docs/eigen-puzzelrepo.md)), of je krijgt toegang tot die van iemand anders.

> Murdoku Scanner is een **onofficiële** hulp-app, gemaakt door een liefhebber. Hij is niet gemaakt door en niet
> verbonden aan de makers of de uitgever van Murdoku, en niet door hen goedgekeurd. De naam Murdoku, de puzzels en
> de teksten uit het boek zijn van hen. De MIT-licentie ([LICENSE](LICENSE)) geldt alleen voor de code in deze repo.

<p align="center">
  <img src="docs/img/home.png" width="230" alt="Startscherm">
  <img src="docs/img/play.png" width="230" alt="Een puzzel spelen">
  <img src="docs/img/hint.png" width="230" alt="Een hint">
</p>

## Voordat je begint

Wil je de app zelf gebruiken? Dan krijg je je **eigen** Murdoku-app, met je eigen puzzels, voortgang en profielen.
Er wordt niets gedeeld met de maker, en andersom. Je kunt het op twee manieren opzetten:

- **Met Claude:** open de map in [Claude Code](https://claude.com/claude-code) en vraag *"help me deze app werkend
  te krijgen"*. Claude laat eerst dit overzicht zien, vraagt wat je wilt en loopt dan met je door de stappen. Zie
  [Aan de slag met Claude](#aan-de-slag-met-claude).
- **Zelf:** volg [docs/installatie.md](docs/installatie.md), stap voor stap. Alles wat hieronder bij *Claude* staat,
  doe je dan zelf. Voor de website heb je alleen je browser nodig; lokaal spelen en de
  Android-app vragen een paar commando's in een terminal. Programmeren hoeft niet.

Heb je toegang gekregen tot een **puzzelrepo**, zoals die met de puzzels uit het boek? Begin dan bij de README van
die repo. Die vervangt stap 1 en 2, en je hebt geen fork van deze code nodig.

### Wat wil je?

Je hoeft niet alles te doen: kies wat je wilt, en sla de rest over.

| Je wilt… | Dan heb je nodig | Stappen in [installatie.md](docs/installatie.md) |
|---|---|---|
| alleen spelen op deze computer | [Node.js](https://nodejs.org) 22 of nieuwer | [Snel starten](#snel-starten-web), meer niet |
| spelen op je telefoon, tablet of andere computer | een GitHub- en een Cloudflare-account (allebei gratis) | 1, 2 en 5 |
| op meerdere apparaten met dezelfde voortgang | een GitHub-token met alleen gist-rechten | 3, **voordat** je op een tweede apparaat begint |
| je eigen gescande puzzels op al je apparaten | een fork van deze repo, Cloudflare, het GitHub-token en iets om mee te scannen (zie hieronder). Een puzzelrepo is **niet** nodig: je puzzels gaan mee met de synchronisatie (de originele foto's niet) | 1, 2, 3, 5 en 6 |
| met meerdere spelers | niets: profielen zitten in de app | 4 |
| de Android-app | [Android Studio](https://developer.android.com/studio) en Node.js op je computer | 5 |
| puzzels of hoofdstukken scannen van een foto | **gratis:** een Claude-abonnement met de Claude-app. **Of betaald:** een API-sleutel van [console.anthropic.com](https://console.anthropic.com), maximaal zo'n $0,90 per puzzel | 6 |

### Wie doet wat?

| | Jij | Claude (of jijzelf, zonder Claude) |
|---|---|---|
| **GitHub** | account maken, op **Fork** klikken, een token maken | de fork naar je computer halen |
| **Cloudflare** | account maken, de site aanmaken en de inlog ervoor zetten (Claude zegt waar je moet klikken) | controleren of de site echt achter de inlog zit |
| **Synchroniseren** | het token invullen in de app, of als geheim bij Cloudflare | - |
| **Android** | Android Studio installeren, de APK op je telefoon zetten | de APK bouwen |
| **Lokaal spelen** | - | de app starten |
| **Spelen** | je naam kiezen bij "Wie speelt er?" | - |
| **Scannen** | foto maken; de foto's delen met je Claude-app en het antwoord terugplakken, of je API-sleutel invullen | - |

Sleutels en tokens vul je **altijd zelf** in, in de app of bij Cloudflare. Claude vraagt er nooit om en zet ze
nergens neer. Zet ze ook zelf nooit in een bestand in de repo.

## Drie versies

Er is één codebase (`web/`, gewone HTML/CSS/JavaScript zonder build-stap). Daaruit komen drie versies van de app,
die er hetzelfde uitzien en hetzelfde werken:

| Versie | Voor | Hoe je hem krijgt | Status |
|---|---|---|---|
| **Website** (Cloudflare) | elk apparaat: Windows, Mac, iPhone, iPad, Android | een eigen adres als `https://murdoku-xyz.pages.dev`, achter een inlog. In de browser, of als app op je beginscherm of in je Startmenu (PWA). | ✅ getest en in gebruik, ook op iPhone en iPad via Safari → **Zet op beginscherm** |
| **Android-app** | Android-telefoons en -tablets | een APK-bestand, gebouwd met `scripts/build-android.ps1` (Capacitor) | ✅ getest en in gebruik |
| **iOS-app** | iPhone en iPad, als losse app | een niet-ondertekende IPA uit GitHub Actions, te installeren met AltStore of SideStore, of zelf bouwen op een Mac met Xcode | ⚠️ **niet echt getest.** Hij bouwt, maar is nauwelijks op een iPhone gebruikt. |

**Welke kies je?**
- **iPhone of iPad:** de **website** op je beginscherm. Die werkt als een app en is getest. De iOS-app is alleen
  interessant als je per se een losse app wilt, en vraagt AltStore en elke 7 dagen opnieuw ondertekenen.
- **Android:** de **Android-app**, of de website; allebei getest.
- **Computer:** de **website**, of helemaal lokaal met `scripts/serve.ps1` (zie [Snel starten](#snel-starten-web)).

Met synchroniseren (een GitHub-token, zie [docs/installatie.md](docs/installatie.md), stap 3) gebruik je ze door
elkaar: je voortgang op de telefoon-app staat dan ook op de website, en andersom.

## Zo ziet het eruit

| | |
|---|---|
| <img src="docs/img/home.png" width="260" alt="Startscherm"> | **Startscherm.** Bovenaan wie er speelt (👤, tik erop om te wisselen), de taal, donkere modus en ⚙ Instellingen. Met **Foto maken** of **Foto / scan uploaden** zet je een nieuwe puzzel om. **Regels** legt het spel en de hoofdstukregels uit; onder **Meer** importeer je een JSON-bestand of voer je zelf een puzzel in. Onder **Recent geopend** staan de puzzels waar je mee bezig bent, daaronder alle puzzels per hoofdstuk, met hoeveel je er al hebt opgelost. |
| <img src="docs/img/play.png" width="260" alt="Speelscherm"> | **Spelen.** Kies een verdachte onder het bord en **tik** op een vakje voor een notitie (de letter), of **houd vast** om hem neer te zetten. Rij en kolom van wie je neerzet krijgen vanzelf X'en. Met **Kruisje** zet je zelf X'en (ook slepend), met **Wissen** haal je dingen weg (vasthouden wist alles). Met **Indienen** controleer je je oplossing; onder **⋯** vind je de uitleg, de editor en opnieuw beginnen. Langs het bord staan de rij- en kolomnummers, waar de hints naar verwijzen. Rechtsboven loopt de tijd. |
| <img src="docs/img/hint.png" width="260" alt="Hint"> | **Hints.** Een hint geeft eerst alleen een duwtje in de goede richting. Met **Volgende** wordt hij stap voor stap concreter: waar je moet kijken en dan de hele redenering. Aan het eind voert de knop uit wat de hint oplevert: iemand neerzetten, notities wissen of maken, of kruisjes zetten. Klopt er iets niet in je notities of op het bord, dan wijst de hint dat eerst aan. Het venster kun je verslepen en groter maken. |
| <img src="docs/img/editor.png" width="260" alt="Editor"> | **Editor.** Na het scannen opent de puzzel hier. De app controleert meteen of de puzzel precies één oplossing heeft. Zo niet, dan verbeter je gebieden, ondergrond, objecten, verdachten of aanwijzingen en controleer je opnieuw. Ramen en deuren zet je met **Muur** in de wand tussen twee gebieden of aan de buitenrand. |
| <img src="docs/img/settings.png" width="260" alt="Instellingen"> | **Instellingen.** Hoe je speelt (automatische X'en, timer), en hoe je scant: **via de Claude-app** (gratis) of **via de API**, met je eigen **Anthropic API-sleutel**, model en grondigheid. Onderaan het **GitHub-token** om te synchroniseren (op een website met `GIST_TOKEN` is dat niet nodig). Sleutel en token blijven op dit apparaat. |
| <img src="docs/img/play-dark.png" width="260" alt="Donkere modus"> | **Donkere modus**, voor 's avonds. |

Alle screenshots tonen een zelfgemaakte voorbeeldpuzzel, niet een puzzel uit het boek. Op een computer of tablet
staan de verdachten, het bord en het gereedschap naast elkaar:

<p align="center"><img src="docs/img/desktop.png" width="760" alt="Speelscherm op een computer"></p>

## Hoe werkt het?

**De app zelf** draait helemaal in je browser of in de Android-app. Er is geen server die meedenkt: de oplosser,
de controle op precies één oplossing en de hints worden op je eigen apparaat uitgerekend. De puzzels zijn gewone
bestanden (uit een [puzzelrepo](docs/eigen-puzzelrepo.md), of door jezelf gescand), en je voortgang staat in de opslag van je browser of
app. Daardoor werkt spelen ook zonder internet.

**Een foto scannen** doet Claude: die beschrijft de puzzel als JSON (het raster, de gebieden, de objecten, de
verdachten en hun aanwijzingen), en de app controleert daarna of de puzzel klopt. Dat kan op twee manieren (zie
[Foto's scannen](#fotos-scannen)):
- **via de Claude-app** (standaard, gratis met je Claude-abonnement): je deelt de foto's met je eigen Claude-app
  (claude.ai, of de app op je telefoon), en plakt het antwoord terug in Murdoku Scanner;
- **via de API** (automatisch, betaald per scan): de app stuurt de foto met **jouw eigen** Anthropic-sleutel
  rechtstreeks van je apparaat naar `api.anthropic.com`.

**Synchroniseren** houdt je puzzels, voortgang en profielen gelijk op al je apparaten. Dat gaat via één geheime
**gist** op je eigen GitHub-account: een privébestand dat de app zelf aanmaakt en bijwerkt.

**De website op Cloudflare** maakt de app bereikbaar op elk apparaat via een adres als
`https://murdoku-xyz.pages.dev`, zonder dat je eigen computer aan hoeft te staan:

```mermaid
flowchart LR
  subgraph apparaat["Jouw apparaat (browser of app)"]
    A["Murdoku-app<br/>spelen, hints, editor<br/>voortgang + sleutel lokaal"]
  end
  subgraph cf["Cloudflare (gratis)"]
    L["Access<br/>inlog met code per e-mail"]
    P["Pages<br/>de app-bestanden"]
    F["Functie /api/gh<br/>met GIST_TOKEN als geheim"]
  end
  G["GitHub: de code<br/>deze repo of je fork"]
  Z["GitHub: de puzzels<br/>privérepo, optioneel"]
  S["GitHub-gist<br/>synchronisatie"]
  subgraph claude["Claude, om een foto te scannen (kies er één)"]
    CA["Claude-app of claude.ai<br/>gratis, met je abonnement"]
    C["Claude API<br/>api.anthropic.com<br/>betaald per scan"]
  end
  G -- "code" --> P
  Z -- "puzzels" --> P
  A -- "openen" --> L --> P
  A -- "synchroniseren (website)" --> L --> F --> S
  A -- "synchroniseren (Android-app, eigen token)" --> S
  A -- "via de Claude-app: foto delen,<br/>antwoord terugplakken" --> CA
  A -- "via de API: automatisch,<br/>met je eigen sleutel" --> C
```

- **Pages** bouwt de site. Zonder puzzelrepo bouwt hij uit je fork van de code, en zet elke push naar `main` binnen
  een paar minuten een nieuwe versie online. Met de puzzelrepo bouwt hij uit die repo: `build.sh` haalt de code er
  zelf bij. Een push naar de puzzels bouwt dan vanzelf; een nieuwe versie van de code komt mee bij de volgende
  build (**Retry deployment**, of automatisch met een deploy hook, zie [docs/eigen-puzzelrepo.md](docs/eigen-puzzelrepo.md)). De app haalt
  een nieuwe versie vanzelf op zodra hij online is (offline gebruikt hij de laatst bewaarde versie).
- **Access** zet een inlog voor de site: alleen e-mailadressen die jij toestaat krijgen een code. Die is nodig
  voor de synchronisatie via de site, en verplicht als je de puzzels uit het boek op je site zet.
- **De functie `/api/gh`** synchroniseert voor de website. Het GitHub-token staat als geheim bij Cloudflare en
  komt nooit in een browser. De functie werkt alleen achter de inlog, en alleen voor gists. De Android-app gebruikt
  Cloudflare niet: die praat rechtstreeks met GitHub, met het token dat je in de app zelf invult.
- **Scannen gaat nooit via Cloudflare.** Via de Claude-app deel je de foto zelf met je eigen Claude-app, en plak
  je het antwoord terug: daar is geen sleutel voor nodig. Via de API gaat de foto met je API-sleutel rechtstreeks
  van je apparaat naar Anthropic; die sleutel blijft op je apparaat.

Waar staat wat:

| Wat | Waar | Gaat naar |
|---|---|---|
| De app | deze GitHub-repo, Cloudflare Pages | iedereen die door de inlog komt |
| Een vaste verzameling puzzels (optioneel) | een privé-puzzelrepo, Cloudflare Pages | alleen wie door de inlog komt |
| Je voortgang, profielen, gescande puzzels | je apparaat | je eigen gist, als je synchroniseert |
| Anthropic API-sleutel (alleen voor scannen via de API) | alleen je apparaat | alleen `api.anthropic.com` |
| GitHub-token | je apparaat, of als geheim bij Cloudflare | alleen GitHub |

## Aan de slag met Claude

In plaats van zelf alle stappen te volgen, kun je het ook aan **Claude Code** vragen. In de repo staat een
`CLAUDE.md` die Claude vertelt hoe de app in elkaar zit en hoe je hem werkend krijgt. Claude leest die vanzelf.

Wat je nodig hebt: een Claude-abonnement en [Claude Code](https://claude.com/claude-code), in de Claude-app voor
Windows of Mac (tabblad **Code**) of in een terminal.

1. Kopieer de repo naar je computer (Claude kan dat ook voor je doen als je hem het adres geeft).
2. Open die map in Claude Code.
3. Vraag bijvoorbeeld: *"Help me deze app werkend te krijgen."*

Claude laat eerst zien wat je nodig hebt (het overzicht in [Voordat je begint](#voordat-je-begint)) en vraagt wat
je wilt, want daarvan hangt af welke stappen nodig zijn. Zo kan dat gaan (een voorbeeld,
ingekort):

> **Jij:** Help me deze app werkend te krijgen.
>
> **Claude:** Leuk! Eerst even wat je wilt, dan sla ik over wat je niet nodig hebt:
> 1. Op welke apparaten wil je spelen: alleen deze computer, of ook je telefoon of tablet?
> 2. Wil je je voortgang op die apparaten gelijk houden?
> 3. Wil je zelf puzzels uit het boek scannen met een foto?
>
> **Jij:** Op mijn iPhone en laptop, gelijk houden graag, en scannen hoeft niet.
>
> **Claude:** Dan zetten we de app online met Cloudflare, achter een inlog, met synchronisatie. Scannen slaan we
> over. Stap 1 is een eigen fork van de repo op GitHub: klik op de pagina van de
> repo op **Fork**. Hoe heet je GitHub-account?
>
> **Jij:** sanne-v, de fork staat er
>
> **Claude:** Mooi. Nu Cloudflare: maak een gratis account op dash.cloudflare.com en ga naar Workers & Pages →
> **Create application**. Je komt dan bij *Workers*: klik helemaal onderaan op **Continue to Pages**, dan
> **Import an existing Git repository**, en kies `sanne-v/murdoku-app`. Vul in: build command
> `npm run vendor:sdk`, output map `web` … Zeg het als de site online staat, dan zetten we meteen de inlog ervoor,
> en daarna het token voor synchroniseren, nog vóór je de eerste keer gaat spelen.

Claude doet zelf wat op je computer kan: de repo binnenhalen, de app lokaal starten, de Android-app bouwen. Wat
een account vraagt (aanmelden bij GitHub, Cloudflare of Anthropic, tokens en sleutels maken, betalen) doe je zelf
in je browser. Claude zegt precies waar je moet klikken. **Claude vraagt nooit om je sleutel of token en zet die
nergens neer**: die vul je zelf in, in de app of bij Cloudflare.

Daarna kun je Claude ook vragen om de app aan te passen, bijvoorbeeld *"maak de hints korter"* of *"voeg een
puzzel toe uit deze JSON"*.

## Ontwikkelomgeving

Nodig: Node.js 22+, en voor de Android-app ook Java 21 en de Android SDK (beide zitten in Android Studio).
De scripts laden ze via `scripts/dev-env.ps1`: dat gebruikt een eigen `..\tools\env.ps1` naast de repo als die er
is (bv. met portable versies), en anders wat er geïnstalleerd is. `npm install` gaat de eerste keer vanzelf.

### Waar de puzzels vandaan komen

Een vaste verzameling puzzels (`index.json`, de puzzels en eventueel `chapters.json` met hoofdstukregels) staat in
een aparte, privé puzzelrepo ([docs/eigen-puzzelrepo.md](docs/eigen-puzzelrepo.md); een begin staat in
`templates/puzzle-repo/`). Alle scripts (`serve`, `build-android`, `build-web`, `build-ios.sh`) zoeken ze via
`scripts/puzzles.mjs`, in deze volgorde:

1. de map in de variabele `MURDOKU_PUZZLES`;
2. `web/puzzles` in deze repo;
3. de puzzelrepo naast deze repo: `../murdoku-puzzles/puzzles`.

`node scripts/puzzles.mjs` laat zien welke map gebruikt wordt. Zonder puzzels werkt de app ook: je krijgt dan een
zelfgemaakte voorbeeldpuzzel, en scannen of zelf invoeren werkt gewoon.

## Snel starten (web)

```powershell
.\scripts\serve.ps1
```

Open daarna http://localhost:8765 (Mac: `./scripts/serve.sh` of `node scripts/serve.mjs`).
In Chrome/Edge kun je via het installatie-icoon in de adresbalk de web-app als losse app installeren.

Online zetten zonder lokale server, alleen toegankelijk voor wie jij kiest: zie [docs/cloudflare-hosting.md](docs/cloudflare-hosting.md).

## Foto's scannen

Het omzetten van een foto naar een puzzel doet Claude (vision), op een van twee manieren. De eerste keer dat je op
**Analyseren** tikt, vraagt de app welke je wilt:
- **Via de Claude-app** (standaard): gratis met je Claude-abonnement. Je deelt de foto's met de Claude-app en plakt
  het antwoord terug (zie hieronder).
- **Via de API**: automatisch, in ongeveer een minuut, betaald per scan met je eigen API-sleutel. De app laat zien wat
  een scan maximaal kost met het gekozen model en de gekozen instelling (Opus 5.5 op Normaal: maximaal ca. $0,91,
  meestal minder).

**Onthoud deze keuze** staat standaard aan, dan vraagt de app het daarna niet meer. Wijzigen kan bij ⚙ **Instellingen**
→ **Analyseren via** (ook: **Elke keer vragen**).

Voor de API vul je eenmalig je Anthropic API-sleutel in via ⚙ **Instellingen** → **Anthropic API-sleutel** →
**Testen** (kies je de API zonder sleutel, dan vraagt de app er zelf om). De sleutel blijft alleen op het apparaat
(localStorage) en gaat alleen naar `api.anthropic.com`, via de officiële Anthropic SDK (meegebundeld in `web/vendor`,
aan te maken met `npm run vendor:sdk`). Standaardmodel: Claude Opus 5.5.

Werkwijze:
1. **📷 Foto maken** of **🖼️ Foto / scan uploaden** (je kunt meerdere foto's toevoegen, bijv. linker- en
   rechterpagina). In de Android-app kan het ook vanuit een andere app, zoals Google Foto's: Delen → Murdoku.
2. **Analyseren** – kies het hoofdstuk; via de API opent de puzzel na ±1 minuut in de **editor**, via de Claude-app
   na het terugplakken.
3. De editor controleert direct of de puzzel precies één oplossing heeft. Klopt er iets niet, corrigeer dan gebieden,
   ondergrond, objecten, verdachten of regels (of plak JSON in het JSON-tabblad) en klik **Controleren**.
4. **▶ Spelen**.

**Het voorbeeld dat Claude meekrijgt.** Bij elke scan stuurt de app één uitgewerkte puzzel mee als voorbeeld van het
formaat ([`web/js/scan-example.js`](web/js/scan-example.js)). Kies je bij het scannen een hoofdstuk, dan is dat de
kleinste goedgekeurde puzzel uit dat hoofdstuk, zodat Claude ziet hoe de speciale dingen van dat hoofdstuk
(edelen, bandieten, taakvakken…) genoteerd worden. Zelf gescande puzzels tellen mee zodra ze precies één oplossing
hebben, dus ook een nieuw hoofdstuk krijgt vanaf zijn eerste afgemaakte puzzel een eigen voorbeeld. Zonder
hoofdstuk, of als er nog geen geschikte puzzel is, gaat een klein zelfgemaakt voorbeeld mee. Het is altijd maar één
voorbeeld, en niet groter dan het vroegere vaste voorbeeld, dus een scan wordt er niet duurder van.

**De uitsnede van het raster.** Voordat een foto naar Claude gaat, zoekt de app zelf de dikke rand van het speelbord,
knipt het bord uit en trekt het recht, ook als de bladzijde bol staat ([`web/js/photo-grid.js`](web/js/photo-grid.js),
gewone beeldbewerking zonder AI). Claude krijgt die scherpe uitsnede naast de foto. Op een 12×12-bord is een vakje
in de foto maar zo'n 45 pixels breed, in de uitsnede ruim twee keer zo veel. Getest op 78 foto's: in 58 vond de app het
bord, en elke gevonden uitsnede was het hele bord. Wordt het bord niet gevonden, dan gaat alleen de foto mee. Een
scan kost door de uitsnede een paar cent meer. Het tellen van rijen, kolommen en muren is ook geprobeerd, maar dat
zat er te vaak één naast om het Claude als vast gegeven mee te geven.

**Analyseren via de Claude-app.** Dan leest je eigen Claude-app (claude.ai, of de Claude-app op je telefoon) de foto, op je abonnement:
1. **📤 Deel met Claude** stuurt alles in één keer naar de Claude-app: je foto's, de uitsnede van het raster en de
   instructie als tekstbestand. Je verstuurt het daar, zonder iets te typen. Kies Opus als je dat hebt. Delen komt in
   het gesprek dat in de Claude-app openstaat, dus open daar eerst een nieuw gesprek. Lukt delen niet (op een
   laptop), dan sla je de afbeeldingen op en kopieer je de instructie naar claude.ai.
   Bovenin staat welk hoofdstuk je koos, met **wijzigen**; **← Terug** brengt je terug naar je foto's.
2. Je plakt het JSON-antwoord terug in de app en tikt op **Verder**. De solver controleert het. Vindt hij problemen,
   dan kopieer je de foutmelding naar hetzelfde gesprek en plak je Claudes verbetering weer terug, net als de
   herstelronde van een gewone scan.

**Een hoofdstuk inscannen.** Onder **📖 Regels** fotografeer je de uitlegpagina('s) van een nieuw hoofdstuk. Ook dat
kan via de Claude-app (gratis, op dezelfde manier: delen, versturen, het JSON-antwoord terugplakken) of via de API
(met je sleutel; maximaal zo'n $0,40 per hoofdstuk). De keuze is dezelfde als bij puzzels scannen.

**De naam van een gescande puzzel.** Voordat een scan wordt opgeslagen, vraagt de app de naam. Die staat al ingevuld
zoals hij op de foto staat. Elke naam is uniek: scan je een puzzel die je al hebt, dan geef je hem een andere naam,
bijvoorbeeld met (2) erachter.

Zonder te scannen kun je een puzzel ook zelf invoeren (**✏️ Zelf invoeren**) of een JSON-bestand importeren.
Het formaat staat in [docs/puzzle-format.md](docs/puzzle-format.md).

## Android-app (Capacitor)

`android/` is het native project (bronbestanden staan in git). Bouwen — **alle output komt buiten de repo**:

```powershell
.\scripts\build-android.ps1
```

Resultaat: `..\builds\android\murdoku-scanner-debug.apk`. Installeren met de telefoon via USB (USB-foutopsporing aan):
`adb install -r ..\builds\android\murdoku-scanner-debug.apk`, of kopieer de APK naar de telefoon en open hem.
App-iconen opnieuw maken: `python scripts/make-android-icons.py`.

## iOS-app

> ⚠️ Niet echt getest: de build werkt, maar de app is nauwelijks op een iPhone gebruikt. Op iPhone en iPad is de
> website op je beginscherm de geteste weg.

**Zonder Mac**, met GitHub Actions:
1. Start de workflow **iOS release** zelf: Actions → iOS release → Run workflow (of push een tag als `v1.0.1`).
   Hij bouwt op een macOS-runner een niet-ondertekende `MurdokuScanner.ipa` en zet die in een release
   `v<versie uit package.json>`. De stappen staan in `scripts/build-ios.sh`.
2. Download de IPA op je iPhone of iPad en open hem in AltStore of SideStore. Die ondertekenen hem met je eigen
   Apple ID; dat is 7 dagen geldig en AltStore ververst het.
3. Vul in ⚙ Instellingen hetzelfde GitHub-token in als op je andere apparaten.

Uit deze repo komt een app met alleen de voorbeeldpuzzel. Wil je de puzzels uit een puzzelrepo erin, start dan de
workflow in die puzzelrepo: die bouwt de app mét de puzzels (in een privérepo tellen macOS-minuten wel 10× mee).

Op een Mac met Xcode: `npm install`, `npm run ios:setup`, daarna `npm run ios:open` en in Xcode op je iPhone draaien.

Web-build (kopie + zip buiten de repo): `.\scripts\build-web.ps1`.

## Projectstructuur

```
web/                    de app (statische bestanden, geen build-stap)
  index.html, css/, icons/, manifest.webmanifest, sw.js (offline werken)
  js/app.js             opstarten en welk scherm er staat
  js/home.js            beginscherm
  js/game.js            speelscherm (bediening zoals murdoku.com)
  js/solver.js          regels en oplosser (precies één oplossing, indienen)
  js/explain.js         de hints bedenken
  js/hint-text.js       de hints in woorden
  js/editor.js          puzzel-editor, ook voor de correctie na een scan
  js/scan-screen.js     scherm om te scannen
  js/chapter-screens.js hoofdstukken kiezen, maken en bekijken
  js/settings-dialogs.js instellingen, API-sleutel en profielen
  js/scanner.js         foto -> puzzel-JSON (Claude vision, via de API of de Claude-app)
  js/photo-grid.js      zoekt het bord in een foto en trekt het recht
  js/object-colors.js   de kleur per soort voorwerp, zoals een scan die geeft
  js/scan-example.js    het ene voorbeeld dat bij een scan meegaat
  js/storage.js         opslag op het apparaat (puzzels, voortgang per profiel, instellingen)
  js/sync.js            synchroniseren met de gist
  js/chapters.js        hoofdstukregels (de gegevens zelf staan bij de puzzels)
  js/i18n.js            alle teksten, Nederlands en Engels
  js/state.js, nav.js, model.js, board.js, thumbs.js, art.js, ui.js, tutorial.js, …
  puzzles/              niet in de repo: de puzzels uit de puzzelrepo (zie scripts/puzzles.mjs)
functions/api/gh/       Cloudflare-functie: synchroniseren via de site, met het token als geheim
docs/
  installatie.md        zelf werkend krijgen, stap voor stap
  eigen-puzzelrepo.md   wat een puzzelrepo is, en er zelf een maken
  cloudflare-hosting.md online zetten achter een inlog
  puzzle-format.md      het puzzelformaat
  img/                  screenshots voor deze README
scripts/                lokaal draaien en bouwen (output naar ../builds); dev-env.ps1 zoekt de tools
android/                native Android-project (Capacitor)
templates/puzzle-repo/  het begin van een eigen puzzelrepo (build.sh, iOS-workflow, voorbeeldpuzzel)
.github/workflows/      iOS release, en Update site (bouwt de site opnieuw na een push)
capacitor.config.json   instellingen voor de Android- en iOS-app
CLAUDE.md               uitleg voor Claude Code (opzetten en aan de code werken)
```

## Licentie

De code valt onder de [MIT-licentie](LICENSE): je mag hem gebruiken, aanpassen en verder verspreiden, zolang de
licentietekst erbij blijft. Die licentie geldt alleen voor de code in deze repo. De Murdoku-puzzels, de regels
uit het boek en de naam Murdoku zijn van de makers, en vallen er niet onder.
