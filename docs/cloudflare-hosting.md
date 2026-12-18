# De web-app online zetten achter een inlog (Cloudflare Pages + Access)

Je opent de app daarna vanaf elk apparaat (laptop, iPad, een andere computer), zonder lokale server, ook als je
eigen laptop uit staat. Alleen e-mailadressen die jij toestaat komen erin. Synchroniseren tussen je apparaten werkt
er ook mee, eventueel zonder dat je in de browser een token hoeft in te vullen (stap 3b).

Wat waar staat:
- **Op de site:** alleen de app (en de puzzels, als je een [puzzelrepo](eigen-puzzelrepo.md) gebruikt), achter de inlog.
- **Per apparaat, in de browser:** je voortgang, en je API-sleutel als je via de API scant. De sleutel gaat nooit
  naar Cloudflare.
- **Bij de site, als geheim (optioneel, stap 3b):** het GitHub-token voor de synchronisatie. Dan hoef je het in de
  webversie nergens in te vullen, en loopt de synchronisatie van de website via een functie op je site. De apps
  (Android, iOS) gebruiken altijd hun eigen token en praten rechtstreeks met GitHub.
- **In je geheime GitHub-gist:** je puzzels, voortgang en profielen, voor de synchronisatie.

Wat de app zelf al regelt (in de repo):
- **`web/_headers`:** een beveiligingsregel (Content-Security-Policy). De pagina laadt alleen code van de eigen site
  en praat alleen met Anthropic en GitHub. Zoekmachines krijgen het verzoek de site niet op te nemen.
- **`web/sw.js`:** de app werkt offline. Een verlopen inlog wordt nooit als "de app" bewaard.
- **`index.html`:** het manifest wordt met de inlog-cookie opgehaald, zodat installeren als app werkt.

---

## 1. Accounts beveiligen (eenmalig)

1. **GitHub:** zet tweestapsverificatie aan (Settings → Password and authentication).
2. **Cloudflare:** maak een gratis account op https://dash.cloudflare.com/sign-up en zet daar ook
   tweestapsverificatie aan (My Profile → Authentication).
3. **E-mail:** zet tweestapsverificatie aan op het e-mailadres waarmee je straks inlogt. Dat adres is de sleutel
   tot de site.
4. **Scan je via de API, in de Anthropic Console:** stel een maandlimiet in (Settings → Limits). Mocht je
   API-sleutel ooit uitlekken, dan blijft de schade beperkt. Scan je via de Claude-app, dan heb je dit niet nodig.

## 2. De site laten bouwen vanuit je repo

1. Ga in Cloudflare naar **Workers & Pages** → **Create application**. Je komt dan in de route voor *Workers*:
   klik helemaal onderaan op **Continue to Pages** ("Need to use the legacy Pages workflow?") → **Import an
   existing Git repository** → **Get started**. Cloudflare noemt Pages "legacy", maar het werkt gewoon, en de
   synchronisatie via de site (`functions/`) werkt alleen met Pages. Zie je een scherm "Select a repository" met
   onderaan "Clone a public repository via Git URL", dan zit je nog in de Workers-route.
2. Koppel GitHub. Kies bij de GitHub-app **Only select repositories** en selecteer alleen
   je eigen fork van de repo (zie [installatie.md](installatie.md), stap 1). Cloudflare krijgt dan alleen
   leestoegang tot deze ene repo. Staat de app er al (je gebruikt Cloudflare al voor iets anders), voeg de repo dan
   toe via GitHub → Settings → Applications → Installed GitHub Apps → Cloudflare Workers and Pages → Configure.
   Gebruik je een puzzelrepo ([eigen-puzzelrepo.md](eigen-puzzelrepo.md)), kies dan die repo, en vul hieronder als
   build command `bash build.sh` en als output map `site` in.
3. Kies de repo en vul in:

   | Instelling | Waarde |
   |---|---|
   | Project name | iets wat niet direct te raden is, bv. `murdoku-` + een paar letters. Dit wordt het adres `<naam>.pages.dev` |
   | Production branch | `main` |
   | Framework preset | `None` |
   | Build command | `npm run vendor:sdk` |
   | Build output directory | `web` |
   | Environment variable | `NODE_VERSION` = `22` |

4. Klik **Save and Deploy**. Na een minuut of twee staat de site op `https://<naam>.pages.dev`.
   Elke push naar `main` zet daarna vanzelf een nieuwe versie online.

> Zet stap 3 hieronder **meteen** daarna aan. Tot dat moment is de site openbaar. Wil je helemaal niets
> openbaar hebben, ook niet even: vul bij de eerste keer als build command `exit 1` in. Die build mislukt bewust.
> Zet dan eerst Access (stap 3) en `GIST_TOKEN` (stap 3b), vervang daarna het build command door het echte en
> klik bij Deployments op ⋯ → **Retry deployment**. Gebruik je een puzzelrepo met puzzels die niet van jou zijn,
> doe het dan zeker zo.

## 3. De inlog ervoor zetten (Cloudflare Access)

1. Ga in het Cloudflare-dashboard naar **Zero Trust**.
   - De eerste keer kies je een teamnaam (maakt niet uit welke) en het **Free**-abonnement (tot 50 gebruikers).
   - Cloudflare kan daarbij om een betaalmethode vragen, ook voor het gratis abonnement. Er wordt niets afgeschreven.
2. **Access → Applications → Add an application** (soms heet het **Create new application**) **→ Self-hosted.**
   - Application name: `Murdoku`.
   - Session duration: `1 month` (zo lang blijf je ingelogd per apparaat).
   - Bij **Destinations** → **Public hostnames**: subdomain leeg met domain `<naam>.pages.dev`, en een tweede regel
     met subdomain `*` en hetzelfde domain. Die dekt de testversies die Cloudflare per push maakt.
   - Heb je al een Access-applicatie voor een andere Murdoku-site, dan kun je ook daar deze twee regels bij zetten.
3. **Policy toevoegen:**
   - Policy name: `Alleen ik`, Action: **Allow**.
   - Include → **Emails** → jouw e-mailadres(sen). Wil je later iemand toegang geven, dan voeg je hier een adres toe.
4. **Login methods:** laat **One-time PIN** aan. Je krijgt dan per inlog een code per e-mail.
5. Opslaan.

> Let op: de knop "Enable access policy" in de Pages-instellingen beschermt alleen de testversies en **niet** het
> hoofdadres. Maak de applicatie daarom zelf aan zoals hierboven.

### Optioneel: icoon en manifest vrijgeven (voor installeren als app)

Meestal is dit niet nodig: de app haalt het icoon op met je inlog. Krijg je toch geen icoon op je beginscherm, of
mislukt installeren als app, geef dan alleen die bestanden vrij. Er staat niets in dat beschermd hoeft te worden:

1. **Add an application → Self-hosted**, naam `Murdoku icoon`.
2. Bij **Destinations** twee regels:
   - domain `<naam>.pages.dev` met path `icons/*`
   - domain `<naam>.pages.dev` met path `manifest.webmanifest`
3. Policy: Action **Bypass**, Include **Everyone**.

## 3b. Synchroniseren zonder token in de browser (aanrader, vóór je de site gebruikt)

De site kan het GitHub-token zelf bewaren. De functie `functions/api/gh` voegt het dan toe aan de
synchronisatie. Het token komt nooit in een browser en alleen wie door de inlog komt kan synchroniseren.

1. **Een token met alleen gist-rechten.** Heb je er al een voor Murdoku (in je wachtwoordmanager), gebruik dan
   datzelfde. Anders: GitHub → Settings → Developer settings → **Fine-grained tokens** → Generate new token. GitHub
   laat het maar één keer zien: bewaar het meteen.
   - Expiration: naar wens, bijvoorbeeld 1 jaar.
   - Permissions → Account permissions → **Gists: Read and write**. Verder niets.
2. **Zet het token bij de site.** In Cloudflare: Workers & Pages → je project → **Settings** →
   **Variables and Secrets** → Add.
   - Type: **Secret**.
   - Variable name: `GIST_TOKEN`.
   - Value: het token.
   - Environment: **Production** (en eventueel Preview).
3. **Opnieuw bouwen.** Deployments → bij de laatste: ⋯ → **Retry deployment**, of push iets naar `main`.
   Een geheim werkt pas na een nieuwe build.
4. **Controleren.** Open de webversie, ⚙ Instellingen. Bij "Synchroniseren" staat dan geen tokenveld meer, alleen
   de knop en "✔ Gesynchroniseerd (...)".

Doe dit **vóór je de site de eerste keer gebruikt**, zeker als je al op een ander apparaat speelt. Zonder token ziet
de site je profielen van je andere apparaten niet, en maak je er misschien een tweede profiel met je naam (de app
voegt die later wel samen, maar het is overzichtelijker zonder). Heb je al een token voor Murdoku, gebruik dan
datzelfde; klik nooit op **Regenerate token** bij een token dat je al gebruikt.

Let op: iedereen die je in de inlog-policy toelaat, synchroniseert dan met dezelfde gist. Ze zien dezelfde
puzzels en profielen.

## 4. Controleren

1. Open `https://<naam>.pages.dev` in een **privévenster**. Je hoort een Cloudflare-inlogscherm te zien en
   geen app.
2. Vul een ander e-mailadres in: daar komt geen code op aan.
3. Vul je eigen adres in, voer de code in: de app opent.

## 5. Op je apparaten

- **Windows (Edge of Chrome):**
  1. Open het adres en log in.
  2. Installeer: Edge via ⋯ → Apps → "Deze site als app installeren"; Chrome via het installatie-icoon in de
     adresbalk.
  3. Je krijgt een eigen venster en een icoon in het Startmenu.
- **iPad / iPhone (Safari):**
  1. Open het adres en log in.
  2. Deel-knop → **Zet op beginscherm**. Gebruik de app vanaf het beginscherm: daar wist Safari je gegevens niet.
- **Android:** de Android-app ([installatie.md](installatie.md), stap 5), of de website in Chrome. De app heeft
  de site niet nodig.

Daarna op elk nieuw apparaat:
1. **"Wie speelt er?":** wacht een paar tellen tot je profielen binnen zijn, en kies je eigen naam.
2. **Synchroniseren:** met stap 3b hoef je op de website niets in te vullen. Zonder stap 3b, en in de Android- en
   iOS-app: ⚙ Instellingen → **Synchroniseren (GitHub-token)** invullen.
3. **Scannen:** via de Claude-app hoef je niets in te stellen. Wil je op dat apparaat via de API scannen, vul dan
   ook de **API-sleutel** in.

Verhuis je naar een nieuw adres (een nieuw Pages-project), dan begint elke browser daar leeg: browsers bewaren
gegevens per adres. Je puzzels, voortgang en profielen komen terug via de synchronisatie; de API-sleutel vul je
opnieuw in, en de app op je beginscherm installeer je opnieuw. Een bestaand project kun je niet aan een andere repo
koppelen (alleen **Disconnect**, en daarna kan het niet meer vanuit GitHub bouwen): maak dan een nieuw project.

## Als er iets misgaat

- **Inlog verlopen** (na een maand): de app vraagt opnieuw om je e-mail. Spelen werkt intussen gewoon. Met stap 3b
  wacht de synchronisatie van de website tot je weer ingelogd bent; zonder 3b gaat die rechtstreeks naar GitHub en
  werkt hij gewoon door.
- **Token mogelijk gelekt:**
  1. GitHub → Settings → Developer settings → trek het token in.
  2. Maak een nieuw token met alleen **Gists: Read and write**.
  3. Vul het in op je apparaten en/of zet het als `GIST_TOKEN` bij de site (stap 3b).
- **Iemand de toegang weer afnemen:** haal het adres weg uit de policy, en trek bij Zero Trust → My Team → Users
  de sessie in.
- **Geen inlogscherm in een privévenster:** Access dekt het adres nog niet. Controleer de twee regels bij
  Destinations (stap 3). Tot dat goed staat, is de site openbaar.
- **De website toont je profielen niet:** er is nog geen `GIST_TOKEN`, of er is daarna niet opnieuw gebouwd (stap 3b).
- **Site uit de lucht halen:** Workers & Pages → project → Settings → helemaal onderaan Delete project.
