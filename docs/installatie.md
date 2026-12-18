# Murdoku Scanner zelf werkend krijgen

Deze handleiding is voor wie de app zelf wil gebruiken. Je krijgt je **eigen** Murdoku-app, met je eigen
puzzels, voortgang en profielen. Niets ervan wordt gedeeld met de maker van de app, en andersom.

Spelen kost niets. Foto's scannen kan gratis via je eigen Claude-app (met een Claude-abonnement), of automatisch
via de API van Anthropic, met je eigen sleutel: dan betaal je een klein bedrag per scan.

> **Liever hulp?** Open de map in [Claude Code](https://claude.com/claude-code) en vraag *"help me deze app werkend
> te krijgen"*. Claude kent deze handleiding (via `CLAUDE.md`), vraagt eerst wat je wilt en loopt dan met je door
> de stappen die je nodig hebt. Zie ook [Aan de slag met Claude](../README.md#aan-de-slag-met-claude) in de README.

---

## Wat zit er in de repo, en wat regel je zelf?

**In de repo (klaar voor gebruik):**

| Onderdeel | Waar |
|---|---|
| De hele app: spelen, hints, editor, foto's scannen | `web/` (gewone HTML/CSS/JavaScript, geen build nodig) |
| De synchronisatie tussen je apparaten (via een geheime GitHub-gist) | `web/js/sync.js`, en voor de website `functions/api/gh` |
| Beveiliging van de website (welke sites de app mag aanspreken) | `web/_headers` |
| De Android-app (Capacitor) en het bouwscript | `android/`, `scripts/build-android.ps1` |
| Een iOS-build via GitHub Actions (voor AltStore) | `.github/workflows/ios-release.yml` |

**Niet in de repo: de puzzels uit het boek.** Die vallen onder het auteursrecht van de makers. Zonder puzzels
krijg je een zelfgemaakte voorbeeldpuzzel, en scan je of voer je zelf puzzels in. Die gaan met de synchronisatie
mee naar je andere apparaten.

Een vaste verzameling puzzels voor iedereen die je app gebruikt, zet je in een **puzzelrepo**: een aparte, privé
GitHub-repo met alleen puzzelbestanden, waaruit Cloudflare je site bouwt. Wat dat is, wanneer je er een wilt en hoe
je zelf een maakt, staat in [eigen-puzzelrepo.md](eigen-puzzelrepo.md). Heb je toegang gekregen tot de puzzelrepo
van iemand anders (bijvoorbeeld die met de puzzels uit het boek)? Volg dan de README van die repo in plaats van
stap 1 en 2 hieronder; de rest (stap 3 tot en met 6) is hetzelfde.

**Wat je zelf regelt (staat bewust niet in de repo):**

| Wat | Waarvoor | Verplicht? | Stap |
|---|---|---|---|
| Een eigen fork van de repo op GitHub | Je eigen site bouwen, en zelf bepalen wanneer je bijwerkt | Ja, voor de website | 1 |
| Een Cloudflare-account met Pages en Access | De app online, alleen voor wie jij toelaat | Aanrader | 2 |
| Een GitHub-token met alleen gist-rechten | Puzzels en voortgang gelijk houden op al je apparaten | Nee | 3 |
| Profielen | Meerdere spelers op één app, ieder met eigen voortgang | Ja, maar het is één tik | 4 |
| Een Claude-abonnement, of een Anthropic API-sleutel | Foto's van puzzels scannen | Nee, alleen om te scannen | 6 |

Sleutels en tokens komen **nooit** in de repo. Ze blijven op je apparaat (in de browser of de app) of als geheim
bij Cloudflare. Zet ze dus ook nooit zelf in een bestand dat je commit.

> **Puzzels die niet van jou zijn alleen achter een inlog.** Zet je puzzels uit een puzzelrepo op je site, zoals
> die uit het boek, zet die site dan altijd achter de inlog uit stap 2, en houd je puzzelrepo **Private**. Delen
> met een paar vrienden is iets anders dan publiceren.

---

## Stap 1. Een eigen fork van de repo

Cloudflare moet aan een repo van **jezelf** gekoppeld worden. Je hebt een gratis GitHub-account nodig.

1. Open de repo op GitHub en klik rechtsboven op **Fork** → **Create fork**.
2. Je hebt nu een eigen kopie, bijvoorbeeld `https://github.com/<jouw-naam>/murdoku-app`.

**Bijwerken naar de nieuwste versie:** een fork werkt zichzelf **niet** bij. GitHub laat zien hoeveel versies je
achterloopt. Wil je bijwerken, klik dan in je fork op **Sync fork → Update branch**. Je site werkt zichzelf daarna
vanzelf bij. Heb je zelf iets aangepast, dan worden jouw wijzigingen en die van de maker samengevoegd.

Wil je ook op je computer met de code werken? Haal je fork dan binnen met [Git](https://git-scm.com):

```
git clone https://github.com/<jouw-naam>/murdoku-app.git
```

## Stap 2. De app online zetten (Cloudflare Pages + Access)

Zo open je de app op elk apparaat (computer, iPad, iPhone, Android) via een adres als
`https://murdoku-xyz.pages.dev`. Alleen e-mailadressen die jij toestaat komen erin.

Volg [cloudflare-hosting.md](cloudflare-hosting.md). Het komt neer op:

1. Een gratis Cloudflare-account maken.
2. Een **Pages**-project koppelen aan **je fork** uit stap 1, met build command `npm run vendor:sdk`, output map
   `web` en de variabele `NODE_VERSION` = `22`. Let op: **Create application** opent eerst de route voor
   *Workers*. Klik daar helemaal onderaan op **Continue to Pages**. Cloudflare noemt dat "legacy", maar het is wat
   de app nodig heeft.
3. **Direct daarna** de inlog ervoor zetten met **Zero Trust → Access**, met je eigen e-mailadres (en dat van
   je huisgenoten). Zonder deze stap is je site openbaar.
4. Aanrader: het GitHub-token uit stap 3 als geheim `GIST_TOKEN` bij de site zetten, **vóór je de site de eerste
   keer gebruikt**. Dan synchroniseert de website vanzelf en hoef je in de browser niets in te vullen. Een geheim
   werkt pas na een nieuwe build (Deployments → ⋯ → Retry deployment).

Wil je de app niet online zetten? Dan kun je hem ook alleen op je eigen computer draaien (stap 5), of alleen de
Android-app gebruiken.

## Stap 3. Synchroniseren tussen je apparaten (GitHub-gist)

De app kan je puzzels, voortgang en profielen gelijk houden op al je apparaten. Dat gaat via een **geheime gist**
op je eigen GitHub-account. **Die gist hoef je niet zelf te maken**: de app maakt hem de eerste keer zelf aan
(beschrijving "Murdoku Scanner sync") en vindt hem daarna op elk apparaat terug.

Je hebt alleen een token nodig:

1. GitHub → je profielfoto → **Settings** → **Developer settings** → **Personal access tokens** →
   **Fine-grained tokens** → **Generate new token**.
2. Naam: `murdoku`. Expiration: bijvoorbeeld 1 jaar.
3. Bij **Permissions** → **Account permissions** → **Gists**: **Read and write**. Verder niets aanzetten.
4. **Generate token** en kopieer het. Je ziet het **maar één keer**: bewaar het meteen in je wachtwoordmanager.
   Je hebt hetzelfde token later nodig op elk nieuw apparaat of bij een nieuwe site, en ook Cloudflare laat een
   opgeslagen geheim nooit meer zien.
5. Vul het in:
   - **Website met `GIST_TOKEN`** (stap 2, punt 4): in de browser niets meer doen.
   - **Website zonder `GIST_TOKEN`, of alleen lokaal:** op elk apparaat ⚙ **Instellingen** → **Synchroniseren
     (GitHub-token)** → token plakken → **Opslaan**.
   - **Android-app en iOS-app:** altijd zelf invullen, op dezelfde plek. Die gebruiken de website niet.

Gebruik op al je apparaten hetzelfde token. Gebruik **niet** het token van iemand anders: dan zie je hun puzzels en
voortgang, en zij de jouwe. Klik ook nooit op **Regenerate token** bij een token dat je al gebruikt: dan werkt de
oude waarde nergens meer. Kwijt? Maak dan een nieuw token en zet dat overal waar het oude stond.

> **Zet synchroniseren aan vóór je gaat spelen,** zeker als je op meer dan één apparaat speelt. Zonder token ziet
> een nieuw apparaat je profielen van je andere apparaten niet. Maak je dan opnieuw een profiel met je naam aan,
> dan heb je even twee profielen met die naam, elk met een deel van je voortgang. De app voegt ze bij de volgende
> synchronisatie wel vanzelf samen, maar zonder omweg is het overzichtelijker.

Wat er wel en niet meegaat:
- **Wel:** puzzels die je gescand of ingevoerd hebt, voortgang per profiel, profielen, hoofdstukken.
- **Niet:** je API-sleutel, het token zelf, en de originele foto's van scans.

## Stap 4. Profielen

Een profiel is een speler. Iedere speler heeft eigen voortgang, eigen tijden en een eigen lijst "recent geopend".
De puzzels zelf zijn voor iedereen hetzelfde.

- **De eerste keer** dat je de app opent, vraagt hij **"Wie speelt er?"**.
  - **Speel je al op een ander apparaat?** Wacht een paar tellen tot je profielen binnen zijn ("Profielen ophalen…")
    en kies je eigen naam. Staat er dat synchroniseren nog niet aan staat, tik dan eerst op **Synchroniseren
    instellen** en vul je token in (stap 3).
  - **Ben je nieuw?** Typ je naam en tik op **+ Profiel toevoegen**.
- **Twee profielen met dezelfde naam** (op twee apparaten gemaakt voordat synchroniseren aan stond) voegt de app bij
  de synchronisatie vanzelf samen. Per puzzel blijft de nieuwste voortgang staan. Verschillen de namen net (bijv.
  "Bart" en "Bart H"), hernoem er dan één naar precies dezelfde naam als de andere.
- **Meer spelers:** tik op de knop met je naam (👤) linksboven op het startscherm. Daar kun je profielen toevoegen, hernoemen
  en verwijderen, en wisselen wie er speelt.
- Het gekozen profiel geldt per apparaat. Met synchroniseren (stap 3) staan dezelfde profielen op al je apparaten,
  dus op een nieuw apparaat kies je gewoon je naam.

## Stap 5. Op je apparaten

**Computer of iPad/iPhone, via de website (stap 2):**
1. Open je adres en log in met de code die je per e-mail krijgt.
2. Installeer als app:
   - **Edge:** ⋯ → Apps → "Deze site als app installeren". **Chrome:** het installatie-icoon in de adresbalk.
   - **iPhone/iPad (Safari):** Deel-knop → **Zet op beginscherm**. Speel vanaf het beginscherm: daar wist Safari je
     gegevens niet.

**Android-app:** bouw de APK zelf (hieronder), of vraag hem aan iemand die hem al gebouwd heeft: hetzelfde bestand
werkt op elke Android-telefoon. Staat er een [puzzelrepo](eigen-puzzelrepo.md) naast de repo, dan zitten de puzzels
daaruit meteen in de app; anders alleen de voorbeeldpuzzel. Zelf bouwen:
1. Installeer [Node.js](https://nodejs.org) (versie 22 of nieuwer) en
   [Android Studio](https://developer.android.com/studio). Open Android Studio één keer, zodat hij de Android SDK
   downloadt.
2. In PowerShell, in de map van de repo:

   ```powershell
   .\scripts\build-android.ps1
   ```

   Het script zoekt Node, Java en de SDK zelf op en zegt wat er ontbreekt. De APK komt **naast** de repo terecht:
   `..\builds\android\murdoku-scanner-debug.apk`.
3. Zet de APK op je telefoon en open hem. Je moet dan "installeren uit onbekende bron" toestaan.

Op een Mac: `./scripts/build-android.sh`.

**Alleen op je eigen computer, zonder website:** installeer Node.js en start de app met

```powershell
.\scripts\serve.ps1
```

Op een Mac: `./scripts/serve.sh`. De app opent op http://localhost:8765.

**iPhone als losse app (zonder Mac):** zie het stuk "iOS-app" in de [README](../README.md). Die versie is **niet echt
getest**. Gebruik op iPhone en iPad liever de website op het beginscherm: die is getest en werkt als een app.

## Stap 6. Foto's scannen

Een foto van een puzzel (uit een boek, tijdschrift of print) wordt door Claude, het AI-model van Anthropic, omgezet
naar een speelbare puzzel. Wil je niet scannen, sla deze stap dan over: al het andere werkt zonder.

Je begint altijd hetzelfde: **📷 Foto maken** of **🖼️ Foto / scan uploaden** (meerdere foto's mag, bijvoorbeeld de
linker- en rechterpagina) → **Analyseren** → kies het hoofdstuk. De eerste keer vraagt de app daarna hoe je wilt
analyseren. Er zijn twee manieren:

| | **Via de Claude-app** (standaard) | **Via de API** |
|---|---|---|
| Kosten | Gratis, binnen je Claude-abonnement | Per scan; de app laat vooraf het maximum zien (Opus op Normaal: ca. $0,91, meestal minder) |
| Nodig | Een Claude-abonnement en de Claude-app of claude.ai | Een eigen Anthropic API-sleutel, met tegoed |
| Hoe | Je deelt de foto's met de Claude-app en plakt het antwoord terug | Automatisch, in ongeveer een minuut |

Laat **Onthoud deze keuze** aan, dan vraagt de app het niet meer. Wijzigen kan altijd bij ⚙ **Instellingen** →
**Analyseren via**.

**Via de Claude-app:**
1. Open in de Claude-app (op je telefoon, of claude.ai op je computer) eerst een **nieuw gesprek**.
2. Tik in Murdoku Scanner op **📤 Deel met Claude** en kies de Claude-app. Je foto's, een uitsnede van het bord en
   de instructie gaan in één keer mee; je hoeft niets te typen. Kies Opus als je dat hebt, en verstuur het.
   Lukt delen niet (vaak op een laptop), sla dan de afbeeldingen op en kopieer de instructie naar claude.ai.
3. Kopieer het antwoord van Claude, plak het terug in Murdoku Scanner en tik op **Verder**.
4. Vindt de app nog fouten, dan kopieer je de foutmelding naar hetzelfde gesprek en plak je de verbetering van
   Claude weer terug.

**Via de API** heb je een eigen sleutel nodig. Die maak je één keer:
1. Maak een account op https://console.anthropic.com. Dat is een ander account dan je Claude-abonnement.
2. **Billing:** zet er wat tegoed op. Je betaalt per gebruik.
3. **Settings → Limits:** stel een maandlimiet in. Lekt je sleutel ooit uit, dan blijft de schade beperkt.
4. **API keys → Create key**, en kopieer de sleutel.
5. In de app: ⚙ **Instellingen** → **Anthropic API-sleutel** → plakken → **Testen** → **Opslaan**.

De sleutel blijft op dat ene apparaat en gaat alleen naar `api.anthropic.com`. Hij wordt **niet** gesynchroniseerd:
vul hem alleen in op de apparaten waarmee je via de API wilt scannen. Kies je de API zonder sleutel, dan vraagt de
app er zelf om.

**Daarna, bij allebei:** de app vraagt de naam van de puzzel (al ingevuld zoals op de foto) en opent hem in de
**editor**. Die controleert of de puzzel precies één oplossing heeft. Klopt er iets niet, verbeter het dan daar en
tik op **Controleren**. Daarna **▶ Spelen**. Meer over scannen staat in [de README](../README.md#fotos-scannen).

---

## Als er iets misgaat

| Probleem | Oplossing |
|---|---|
| De site toont geen inlogscherm in een privévenster | Access staat nog niet goed (stap 2). Zet dat eerst goed: tot dan is de site openbaar. |
| Synchroniseren werkt niet | Klopt het token, en heeft het **Gists: Read and write**? Is het niet verlopen? Bij een website met `GIST_TOKEN`: na het instellen opnieuw bouwen (Deployments → ⋯ → Retry deployment). |
| Mijn profielen staan niet op een nieuw apparaat | Synchroniseren staat daar nog niet aan (stap 3). Maak liever geen nieuw profiel met je naam; gebeurt het toch, dan voegt de app ze later samen (stap 4). |
| Ik zie de puzzels van iemand anders | Je gebruikt hun token of hun site. Maak een eigen token (stap 3). |
| Het bouwscript zegt "Niet gevonden" | Installeer wat genoemd wordt (stap 5) en open een nieuw PowerShell-venster. |
| "Scripts zijn uitgeschakeld" in PowerShell | Eenmalig: `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` |
| Delen met de Claude-app lukt niet | Op een laptop kan dat vaak niet: sla de afbeeldingen op en kopieer de instructie naar claude.ai. Open in de Claude-app eerst een nieuw gesprek, anders komt alles in het gesprek dat openstaat. |
| Scannen via de API geeft een fout over de sleutel | Test hem opnieuw in Instellingen. Staat er tegoed op je Anthropic-account? Of scan gratis via de Claude-app. |
| Token of sleutel misschien uitgelekt | Trek hem in (GitHub → Developer settings, of Anthropic Console → API keys), maak een nieuwe en vul die opnieuw in. |
