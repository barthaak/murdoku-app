# De web-app online zetten achter een inlog (Cloudflare Pages + Access)

Je opent de app daarna vanaf elk apparaat (laptop, iPad, een andere computer), zonder lokale server, ook als je
eigen laptop uit staat. Alleen e-mailadressen die jij toestaat komen erin. De synchronisatie werkt zoals nu.

Wat waar staat:
- **Op de site:** alleen de app (en de puzzels, als je de puzzelrepo gebruikt), achter de inlog.
- **Per apparaat, in de browser:** je API-sleutel en je voortgang. Die gaan nooit naar Cloudflare.
- **Bij de site, als geheim (optioneel, stap 3b):** het GitHub-token voor de synchronisatie. Dan hoef je het in de
  webversie nergens in te vullen. De apps (Android, iOS) gebruiken nog wel hun eigen token.
- **In je geheime GitHub-gist:** de synchronisatie, net als nu.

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
4. **Aanrader, Anthropic Console:** stel een maandlimiet in (Settings → Limits). Mocht je API-sleutel ooit
   uitlekken, dan blijft de schade beperkt.

## 2. De site laten bouwen vanuit je repo

1. Ga in Cloudflare naar **Workers & Pages** → **Create** → tab **Pages** → **Connect to Git**
   (of "Import an existing Git repository").
2. Koppel GitHub. Kies bij de GitHub-app **Only select repositories** en selecteer alleen
   je eigen fork van de repo (zie [installatie.md](installatie.md), stap 1). Gebruik je de puzzelrepo, kies dan
   je kopie daarvan, met de instellingen uit de README van die repo. Cloudflare krijgt dan alleen
   leestoegang tot deze ene repo.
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

> Zet stap 3 hieronder **meteen** daarna aan. Tot dat moment is de site openbaar.

## 3. De inlog ervoor zetten (Cloudflare Access)

1. Ga in het Cloudflare-dashboard naar **Zero Trust**.
   - De eerste keer kies je een teamnaam (maakt niet uit welke) en het **Free**-abonnement (tot 50 gebruikers).
   - Cloudflare kan daarbij om een betaalmethode vragen, ook voor het gratis abonnement. Er wordt niets afgeschreven.
2. **Access → Applications → Add an application → Self-hosted.**
   - Application name: `Murdoku`.
   - Session duration: `1 month` (zo lang blijf je ingelogd per apparaat).
   - Application domain: `<naam>.pages.dev`.
   - Voeg met "Add domain" ook `*.<naam>.pages.dev` toe. Dat dekt de testversies die Cloudflare per push maakt.
3. **Policy toevoegen:**
   - Policy name: `Alleen ik`, Action: **Allow**.
   - Include → **Emails** → jouw e-mailadres(sen). Wil je later iemand toegang geven, dan voeg je hier een adres toe.
4. **Login methods:** laat **One-time PIN** aan. Je krijgt dan per inlog een code per e-mail.
5. Opslaan.

> Let op: de knop "Enable access policy" in de Pages-instellingen beschermt alleen de testversies en **niet** het
> hoofdadres. Maak de applicatie daarom zelf aan zoals hierboven.

### Icoon en manifest vrijgeven (voor installeren als app)

Browsers halen het app-icoon soms op zonder inlog-cookie. Dan krijg je geen icoon, of installeren mislukt.
Geef alleen die bestanden vrij. Er staat niets in dat beschermd hoeft te worden:

1. **Add an application → Self-hosted**, naam `Murdoku icoon`.
2. Domeinen:
   - `<naam>.pages.dev` met path `icons/*`
   - nog een regel `<naam>.pages.dev` met path `manifest.webmanifest`
3. Policy: Action **Bypass**, Include **Everyone**.

## 3b. Synchroniseren zonder token in de browser (aanrader)

De site kan het GitHub-token zelf bewaren. De functie `functions/api/gh` voegt het dan toe aan de
synchronisatie. Het token komt nooit in een browser en alleen wie door de inlog komt kan synchroniseren.

1. **Maak een token met alleen gist-rechten.** Ga op GitHub naar Settings → Developer settings →
   **Fine-grained tokens** → Generate new token.
   - Expiration: naar wens, bijvoorbeeld 1 jaar.
   - Permissions → Account permissions → **Gists: Read and write**. Verder niets.
2. **Zet het token bij de site.** In Cloudflare: Workers & Pages → je project → **Settings** →
   **Variables and Secrets** → Add.
   - Type: **Secret**.
   - Variable name: `GIST_TOKEN`.
   - Value: het token.
   - Environment: **Production** (en eventueel Preview).
3. **Opnieuw uitrollen.** Deployments → bij de laatste: ⋯ → **Retry deployment**, of push iets naar `main`.
   Een geheim werkt pas na een nieuwe uitrol.
4. **Controleren.** Open de webversie, ⚙ Instellingen. Bij "Synchroniseren" staat dan geen tokenveld meer, alleen
   de knop en "✔ Gesynchroniseerd (...)".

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
- **Android:** gewoon de bestaande app. Die heeft de site niet nodig.

Daarna op elk nieuw apparaat:
1. Met stap 3b hoef je niets in te vullen: je puzzels en voortgang komen vanzelf binnen. Zonder stap 3b:
   ⚙ Instellingen → **GitHub-token** invullen.
2. Wil je op dat apparaat ook foto's scannen, vul dan ook de **API-sleutel** in.

## Als er iets misgaat

- **Inlog verlopen** (na een maand): de app vraagt opnieuw om je e-mail. Synchroniseren werkt intussen gewoon,
  want dat gaat rechtstreeks naar GitHub.
- **Token mogelijk gelekt:**
  1. GitHub → Settings → Developer settings → trek het token in.
  2. Maak een nieuw token met alleen het recht **gist**.
  3. Vul het in op je apparaten en/of zet het als `GIST_TOKEN` bij de site (stap 3b).
- **Iemand de toegang weer afnemen:** haal het adres weg uit de policy, en trek bij Zero Trust → My Team → Users
  de sessie in.
- **Site uit de lucht halen:** Workers & Pages → project → Settings → Delete project.
